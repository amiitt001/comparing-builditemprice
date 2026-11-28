import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config.js';

/**
 * Google OAuth 2.0 / OpenID Connect helper.
 *
 * Implements the Authorization Code flow with PKCE on top of the official,
 * maintained `google-auth-library`. Nothing here introduces a second auth
 * system: the callback simply resolves (or creates) a BuildPrice user and hands
 * that row back to the caller, which issues the normal session cookie.
 *
 * The `state` value and the PKCE `code_verifier` are kept in a short-lived,
 * HttpOnly, signed cookie instead of server memory so the flow stays stateless
 * and works across multiple API instances. The cookie is scoped to the callback
 * path and consumed (and cleared) exactly once.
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

/** @internal test-only seam — never called from application code. */
export function __setGoogleClientForTests(client) {
  injectedClient = client;
}

/** True when all three Google credentials are configured. */
export function isGoogleConfigured() {
  const { clientId, clientSecret, callbackUrl } = config.google;
  return Boolean(clientId && clientSecret && callbackUrl);
}

function client() {
  if (injectedClient) return injectedClient;
  return new OAuth2Client({
    clientId: config.google.clientId,
    clientSecret: config.google.clientSecret,
    redirectUri: config.google.callbackUrl,
  });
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
export function buildAuthUrl({ state, codeChallenge }) {
  return client().generateAuthUrl({
    access_type: 'online',
    scope: SCOPES,
    state,
    prompt: 'select_account',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    redirect_uri: config.google.callbackUrl,
  });
}

/** Exchange the authorization code (plus its PKCE verifier) for tokens. */
export async function exchangeCode(code, codeVerifier) {
  const { tokens } = await client().getToken({
    code,
    codeVerifier,
    redirect_uri: config.google.callbackUrl,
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

export function setOAuthCookie(res, { state, codeVerifier }) {
  const token = jwt.sign({ state, codeVerifier, purpose: OAUTH_PURPOSE }, config.jwtSecret, {
    expiresIn: '10m',
    issuer: config.jwtIssuer,
  });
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
    return { state: payload.state, codeVerifier: payload.codeVerifier };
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
export function clientErrorRedirect(res, code) {
  clearOAuthCookie(res);
  return res.redirect(302, `${config.clientUrl}/login?error=${encodeURIComponent(code)}`);
}
