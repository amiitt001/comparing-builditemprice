import jwt from 'jsonwebtoken';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from '../lib/errors.js';

/** Cookie flags shared by the session cookie and the CSRF cookie. */
function baseCookieOptions() {
  return {
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionMaxAgeMs,
  };
}

/**
 * Sign a session JWT. `ver` mirrors the user's `session_version` so a token can
 * be revoked server-side (logout / password change) without keeping a session
 * table: bump the column and every previously issued token stops verifying.
 */
export function signToken(user) {
  return jwt.sign(
    { sub: String(user.id), role: user.role, ver: Number(user.session_version ?? 0) },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, issuer: config.jwtIssuer },
  );
}

export function setSessionCookie(res, token) {
  res.cookie(config.cookieName, token, { ...baseCookieOptions(), httpOnly: true });
}

export function clearSessionCookie(res) {
  res.clearCookie(config.cookieName, {
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
    path: '/',
    httpOnly: true,
  });
}

// ------------------------------------------------------------------------ CSRF
// Double-submit cookie pattern: a random token lives in a JS-readable cookie and
// must be echoed back in a request header on state-changing requests. A cross
// site attacker can neither read the cookie nor set the custom header, so a
// forged request is rejected even though the browser attaches the session cookie.

export function generateCsrfToken() {
  return randomBytes(24).toString('base64url');
}

export function setCsrfCookie(res, token = generateCsrfToken()) {
  res.cookie(config.csrfCookieName, token, { ...baseCookieOptions(), httpOnly: false });
  return token;
}

export function clearCsrfCookie(res) {
  res.clearCookie(config.csrfCookieName, {
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
    path: '/',
    httpOnly: false,
  });
}

// ------------------------------------------------------------------- auth hint
// A deliberately non-sensitive flag the browser (and therefore the SPA) can read
// to know a session cookie may exist. It grants nothing on its own — the server
// always verifies the signed session cookie — but it lets the client skip the
// guaranteed 401 /auth/me probe for signed-out visitors.
export function setAuthHintCookie(res) {
  res.cookie(config.authHintCookieName, '1', { ...baseCookieOptions(), httpOnly: false });
}

export function clearAuthHintCookie(res) {
  res.clearCookie(config.authHintCookieName, {
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
    path: '/',
    httpOnly: false,
  });
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// Endpoints that establish a session before one exists (login/register) or
// hand out the CSRF token itself. Logout is deliberately NOT exempt: it bumps
// the user's session_version and revokes every session, so it must carry the
// same double-submit token as any other cookie-authenticated write.
const CSRF_EXEMPT = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/csrf',
]);

/** Keep the CSRF cookie and auth hint in sync with an active cookie session. */
export function ensureCsrfCookie(req, res, next) {
  if (req.auth?.fromCookie) {
    if (!req.cookies?.[config.csrfCookieName]) setCsrfCookie(res);
    if (req.cookies?.[config.authHintCookieName] !== '1') setAuthHintCookie(res);
  }
  next();
}

/**
 * Reject state-changing requests that ride on the session cookie without the
 * matching CSRF token. Bearer-token callers are exempt because a cross-site
 * attacker cannot attach an Authorization header.
 */
export function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (CSRF_EXEMPT.has((req.originalUrl || req.url || '').split('?')[0])) return next();
  if (!req.auth || req.auth.fromCookie !== true) return next();

  const cookie = req.cookies?.[config.csrfCookieName];
  const header = req.get(config.csrfHeader) || (req.body && req.body._csrf);
  if (!cookie || !header || !safeEqual(cookie, header)) {
    return next(
      new HttpError(403, 'Your session could not be verified. Please refresh the page and try again.'),
    );
  }
  return next();
}

// ------------------------------------------------------------------------ auth
function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return { token: header.slice(7).trim(), fromCookie: false };
  }
  const cookie = req.cookies?.[config.cookieName];
  return cookie ? { token: cookie, fromCookie: true } : { token: null, fromCookie: false };
}

async function verifySession(token, fromCookie) {
  const payload = jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    issuer: config.jwtIssuer,
  });
  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) return null;

  // Server-side session checks: the account must still be active and the
  // token's session version must match the user's current one. This is what
  // makes logout and suspension take effect immediately.
  const user = await db.one(
    'SELECT id, role, status, session_version, must_change_password FROM users WHERE id = $1',
    [userId],
  );
  if (!user || user.status !== 'active') return null;
  if (Number(payload.ver ?? 0) !== Number(user.session_version ?? 0)) return null;

  return {
    userId: user.id,
    role: user.role,
    mustChangePassword: Boolean(user.must_change_password),
    fromCookie,
  };
}

export async function attachUser(req, _res, next) {
  const { token, fromCookie } = readToken(req);
  const candidates = [];
  if (token) candidates.push({ token, fromCookie });
  // A stale Authorization header must not hide a still-valid session cookie.
  const cookie = req.cookies?.[config.cookieName];
  if (cookie && cookie !== token) candidates.push({ token: cookie, fromCookie: true });
  if (!candidates.length) return next();

  for (const candidate of candidates) {
    try {
      const auth = await verifySession(candidate.token, candidate.fromCookie);
      if (auth) {
        req.auth = auth;
        return next();
      }
    } catch {
      // Try the next credential source before giving up.
    }
  }
  req.auth = null;
  return next();
}

export function requireAuth(req, _res, next) {
  if (!req.auth) return next(new HttpError(401, 'Please sign in to continue'));
  return next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.auth) return next(new HttpError(401, 'Please sign in to continue'));
    if (!roles.includes(req.auth.role)) {
      return next(new HttpError(403, 'You do not have access to this resource'));
    }
    return next();
  };
}

/**
 * Block privileged routes until a bootstrapped administrator has replaced the
 * one-time password. The auth endpoints remain reachable so the account page can
 * complete the change; every admin API is gated here.
 */
export function requirePasswordChanged(req, _res, next) {
  if (!req.auth?.mustChangePassword) return next();
  return next(
    new HttpError(403, 'Change your password before accessing the admin panel.', {
      code: 'password_change_required',
    }),
  );
}
