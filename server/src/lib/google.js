import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { config, isAllowedRedirectOrigin } from '../config.js';

/**
 * Google OAuth 2.0 / OpenID Connect helper.
 *
 * Implements the Authorization Code flow with PKCE on top of the official,
 * maintained `google-auth-library`. Nothing here introduces a second auth
 * system: the callback simply resolves (or creates) a BuildPrice user and hands
 * that row back to the caller, which issues the normal session cookie.
 *
 * The `state` value, PKCE `code_verifier`, validated return origin, and the
 * `redirect_uri` used for the flow are kept in a short-lived, HttpOnly, signed
 * cookie instead of server memory so the flow stays stateless and works across
 * multiple API instances. The cookie is scoped to the callback path and
 * consumed (and cleared) exactly once.
 */

const OAUTH_COOKIE_PATH = '/api/auth/google';
const OAUTH_TTL_MS = 10 * 60 * 1000;
const OAUTH_PURPOSE = 'google-oauth';
const SCOPES = ['openid', 'email', 'profile'];

/**
 * Tests replace the real client with a fake so no network call to Google is
 * made. The injection point exists only so the OAuth flow itself (state, PKCE,
 * cookie handling, account linking) can be exercised deterministically.
 */
let injectedClient = null;
let cachedClient = null;
let cachedClientKey = '';

/** @internal test-only seam — never called from application code. */
export function __setGoogleClientForTests(client) {
  injectedClient = client;
}

/** True when Google OAuth credentials and at least one callback URL are available. */
export function isGoogleConfigured() {
  const { clientId, clientSecret, callbackUrl } = config.google;
  return Boolean(clientId && clientSecret && callbackUrl);
}

function client() {
  if (injectedClient) return injectedClient;
  const key = `${config.google.clientId}:${config.google.clientSecret}:${config.google.callbackUrl}`;
  if (!cachedClient || cachedClientKey !== key) {
    cachedClient = new OAuth2Client({
      clientId: config.google.clientId,
      clientSecret: config.google.clientSecret,
      redirectUri: config.google.callbackUrl,
    });
    cachedClientKey = key;
  }
  return cachedClient;
}

function extractOriginHeader(raw) {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : '';
  } catch {
    return '';
  }
}

/**
 * Determine the safe SPA origin to redirect back to after Google OAuth.
 * Only explicitly allowed browser origins (CORS allowlist or dev local origins)
 * are accepted; everything else falls back to `config.clientUrl`.
 */
export function resolveReturnOrigin(req) {
  const candidates = [
    extractOriginHeader(req.get('origin')),
    extractOriginHeader(req.get('referer')),
  ].filter(Boolean);
  for (const origin of candidates) {
    if (isAllowedRedirectOrigin(origin)) return origin;
  }
  return config.clientUrl;
}

/**
 * Select the `redirect_uri` for this OAuth flow. When multiple callback URLs
 * are configured, match the caller's allowed origin first, then the request's
 * host origin if allowed, and otherwise fall back to the primary callback URL.
 */
export function resolveCallbackUrl(req, returnOrigin = '') {
  const urls = config.google.callbackUrls;
  if (!urls.length) return '';
  if (urls.length === 1 && process.env.GOOGLE_CALLBACK_URL?.trim()) {
    return urls[0];
  }
  const host = req.get('host');
  const requestOrigin = host ? extractOriginHeader(`${req.protocol}://${host}`) : '';
  const preferredOrigins = [returnOrigin, isAllowedRedirectOrigin(requestOrigin) ? requestOrigin : ''].filter(Boolean);
  for (const origin of preferredOrigins) {
    const matched = urls.find((candidate) => extractOriginHeader(candidate) === origin);
    if (matched) return matched;
  }
  if (!process.env.GOOGLE_CALLBACK_URL?.trim()) {
    const dynamicOrigin = preferredOrigins[0];
    if (dynamicOrigin) return `${dynamicOrigin}/api/auth/google/callback`;
  }
  return urls[0];
}

/** Cryptographically random `state` for CSRF protection of the OAuth round-trip. */
export function createState() {
  return randomBytes(24).toString('base64url');
}

/** PKCE verifier + S256 challenge. */
export function createPkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/** Build the Google consent URL for the given state and PKCE challenge. */
export function buildAuthUrl({ state, codeChallenge, redirectUri = config.google.callbackUrl }) {
  return client().generateAuthUrl({
    access_type: 'online',
    scope: SCOPES,
    state,
    prompt: 'select_account',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    redirect_uri: redirectUri,
  });
}

/** Exchange the authorization code (plus its PKCE verifier) for tokens. */
export async function exchangeCode(code, codeVerifier, redirectUri = config.google.callbackUrl) {
  const { tokens } = await client().getToken({
    code,
    codeVerifier,
    redirect_uri: redirectUri,
  });
  return tokens;
}

/**
 * Verify a Google ID token's signature, issuer, audience and expiry, then return
 * its claims. `verifyIdToken` fetches and caches Google's public keys and throws
 * on any failure, so a forged or expired token never reaches the caller.
 */
export async function verifyGoogleIdToken(idToken) {
  const ticket = await client().verifyIdToken({ idToken, audience: config.google.clientId });
  return ticket.getPayload();
}

// ------------------------------------------------------------- state cookie

export function setOAuthCookie(res, { state, codeVerifier, returnOrigin = '', redirectUri = '' }) {
  const token = jwt.sign(
    { state, codeVerifier, returnOrigin, redirectUri, purpose: OAUTH_PURPOSE },
    config.jwtSecret,
    {
      expiresIn: '10m',
      issuer: config.jwtIssuer,
    },
  );
  res.cookie(config.oauthCookieName, token, {
    httpOnly: true,
    // Lax (not None): the cookie must survive Google's top-level GET redirect
    // back to us but must never ride along on a cross-site POST.
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: OAUTH_COOKIE_PATH,
    maxAge: OAUTH_TTL_MS,
  });
}

export function clearOAuthCookie(res) {
  res.clearCookie(config.oauthCookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: OAUTH_COOKIE_PATH,
  });
}

/** Read and verify the signed OAuth cookie; returns null when absent/invalid. */
export function readOAuthCookie(req) {
  const raw = req.cookies?.[config.oauthCookieName];
  if (!raw) return null;
  try {
    const payload = jwt.verify(raw, config.jwtSecret, {
      algorithms: ['HS256'],
      issuer: config.jwtIssuer,
    });
    if (payload.purpose !== OAUTH_PURPOSE) return null;
    if (typeof payload.state !== 'string' || typeof payload.codeVerifier !== 'string') return null;
    const returnOrigin =
      typeof payload.returnOrigin === 'string' && isAllowedRedirectOrigin(payload.returnOrigin)
        ? payload.returnOrigin
        : config.clientUrl;
    const redirectUri =
      typeof payload.redirectUri === 'string' && payload.redirectUri
        ? payload.redirectUri
        : config.google.callbackUrl;
    return {
      state: payload.state,
      codeVerifier: payload.codeVerifier,
      returnOrigin,
      redirectUri,
    };
  } catch {
    return null;
  }
}

/** Constant-time comparison of two OAuth state values. */
export function statesMatch(a, b) {
  const bufA = Buffer.from(String(a ?? ''));
  const bufB = Buffer.from(String(b ?? ''));
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** A redirect back to the SPA with a machine-readable error code. */
export function clientErrorRedirect(res, code, returnOrigin = config.clientUrl) {
  clearOAuthCookie(res);
  const safeOrigin = returnOrigin && isAllowedRedirectOrigin(returnOrigin) ? returnOrigin : config.clientUrl;
  return res.redirect(302, `${safeOrigin}/login?error=${encodeURIComponent(code)}`);
}
