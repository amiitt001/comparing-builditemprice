import 'dotenv/config';

const bool = (v, fallback = false) =>
  v === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());

const isProd = process.env.NODE_ENV === 'production';

/** Parse a compact duration ('30s', '15m', '12h', '7d') into milliseconds. */
function durationMs(value, fallback) {
  const match = /^(\d+)\s*([smhd])$/i.exec(String(value || '').trim());
  if (!match) return fallback;
  const unit = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2].toLowerCase()];
  return Number(match[1]) * unit;
}

// SameSite=None is only accepted by browsers on HTTPS responses, so selecting it
// forces the Secure flag on regardless of how COOKIE_SECURE is configured.
const cookieSameSite = (process.env.COOKIE_SAME_SITE || (isProd ? 'none' : 'lax')).toLowerCase();

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: bool(process.env.DATABASE_SSL, isProd),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  jwtIssuer: process.env.JWT_ISSUER || 'buildprice',
  sessionMaxAgeMs: durationMs(process.env.JWT_EXPIRES_IN || '7d', 7 * 86_400_000),
  cookieName: process.env.COOKIE_NAME || 'bp_session',
  // Double-submit CSRF cookie (readable by JS) + the header that must echo it.
  csrfCookieName: 'bp_csrf',
  csrfHeader: 'x-csrf-token',
  // Non-sensitive, JS-readable hint so the SPA knows a session cookie *may*
  // exist and only then calls /auth/me (avoids a guaranteed 401 for guests).
  authHintCookieName: 'bp_auth',
  // Short-lived, HttpOnly cookie that carries the Google OAuth `state` and PKCE
  // `code_verifier` between the redirect to Google and the callback. Scoped to
  // the callback path so it is only ever sent to the endpoint that consumes it.
  oauthCookieName: 'bp_oauth',
  cookieSameSite,
  cookieSecure: cookieSameSite === 'none' ? true : bool(process.env.COOKIE_SECURE, isProd),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Canonical browser origin the API redirects back to after an OAuth round-trip.
  // Never `*` (which is meaningless as a redirect target); fall back to the dev
  // origin when only a wildcard CORS origin is configured.
  clientUrl: (() => {
    const first = (process.env.CLIENT_URL || process.env.CLIENT_ORIGIN || '')
      .split(',')[0]
      .trim();
    return !first || first === '*' ? 'http://localhost:5173' : first;
  })(),
  // Google OAuth 2.0 / OpenID Connect. Values are read from the environment and
  // never logged or returned to clients; `google` routes are only enabled when
  // all three are present.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || '',
  },
  // Twilio Verify (SMS OTP). Credentials are read from the backend environment
  // only and never logged or returned to clients. Authentication uses an API Key
  // (SID + secret) scoped to the account rather than the account auth token, and
  // the Verify Service SID selects the OTP service. When any value is missing the
  // phone endpoints report themselves unavailable instead of failing obscurely.
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    apiKey: process.env.TWILIO_API_KEY || '',
    apiSecret: process.env.TWILIO_API_SECRET || '',
    verifyServiceSid: process.env.TWILIO_VERIFY_SERVICE_SID || '',
  },
  autoSeed: bool(process.env.AUTO_SEED, true),
  pgliteDataDir: process.env.PGLITE_DATA_DIR || '.data/pg',
  seedPassword: process.env.SEED_PASSWORD || 'Demo@12345',
};

if (config.isProd && config.jwtSecret === 'dev-only-insecure-secret-change-me') {
  console.warn('[warn] JWT_SECRET is not set. Set it before exposing this server publicly.');
}
