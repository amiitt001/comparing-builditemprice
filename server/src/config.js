import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `dotenv/config` resolves `.env` from process.cwd(). Starting the API from the
// monorepo root (`node server/src/index.js`) therefore silently ignored
// `server/.env`, which made Twilio look unconfigured and returned 503 from every
// OTP endpoint. Load the file relative to this module so `npm start` (workspace
// cwd = server/) and a direct node invocation behave identically. dotenv never
// overrides variables already provided by the environment or the test runner.
const serverDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(serverDir, '.env') });

const bool = (v, fallback = false) =>
  v === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());

const hostedVercel = ['production', 'preview'].includes(process.env.VERCEL_ENV);
const isProd = process.env.NODE_ENV === 'production' || hostedVercel;

/**
 * Resolve the session-signing secret.
 *
 * Production must provide a strong, explicitly configured secret and fails fast
 * otherwise. Development/test get an ephemeral random secret when none is set so
 * the app still boots, but there is no shared public fallback that could be used
 * to forge sessions. The value is never logged.
 */
const WEAK_JWT_SECRETS = new Set([
  'dev-only-insecure-secret-change-me',
  'change-me-to-a-long-random-string',
  'test-only-secret',
]);
function isStrongJwtSecret(value) {
  return (
    typeof value === 'string' &&
    value.length >= 32 &&
    !WEAK_JWT_SECRETS.has(value) &&
    !/(change[-_ ]?me|dev[-_ ]?only|insecure|example|placeholder)/i.test(value)
  );
}
function resolveJwtSecret() {
  const supplied = (process.env.JWT_SECRET || '').trim();
  if (isProd) {
    if (!isStrongJwtSecret(supplied)) {
      throw new Error(
        'JWT_SECRET must be set to a random value of at least 32 characters in production.',
      );
    }
    return supplied;
  }
  if (!supplied) {
    console.warn(
      '[warn] JWT_SECRET is not set; using an ephemeral development secret. Sessions will not survive a server restart.',
    );
    return randomBytes(48).toString('base64url');
  }
  if (!isStrongJwtSecret(supplied)) {
    console.warn(
      '[warn] JWT_SECRET is shorter than 32 characters or looks like a placeholder. Use a strong random value before deployment.',
    );
  }
  return supplied;
}
const jwtSecret = resolveJwtSecret();

/** Parse a compact duration ('30s', '15m', '12h', '7d') into milliseconds. */
function durationMs(value, fallback) {
  const match = /^(\d+)\s*([smhd])$/i.exec(String(value || '').trim());
  if (!match) return fallback;
  const unit = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2].toLowerCase()];
  return Number(match[1]) * unit;
}

/** Read a bounded integer so a typo cannot silently weaken the OTP policy. */
function boundedInt(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function normalizeOrigin(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed === '*' && !isProd) return trimmed;
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (url.hostname.includes('*') || url.username || url.password || url.pathname !== '/' ||
      url.search || url.hash || (hostedVercel && url.protocol !== 'https:')) {
    throw new Error('Expected an exact browser origin for CORS or OAuth. Hosted Vercel origins require HTTPS.');
  }
  return url.origin;
}

const vercelOrigins = [
  process.env.VERCEL_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL,
]
  .map(normalizeOrigin)
  .filter((origin) => origin && origin !== '*');

const explicitOrigins = (process.env.CLIENT_ORIGIN || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

const defaultClientOrigins = explicitOrigins.length
  ? explicitOrigins
  : vercelOrigins.length
    ? vercelOrigins
    : isProd ? [] : ['http://localhost:5173'];

const clientOrigins = [...new Set([...defaultClientOrigins, ...vercelOrigins])];

const canonicalVercelHost =
  process.env.VERCEL_ENV === 'production'
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    : process.env.VERCEL_URL;

// SameSite=None is only accepted by browsers on HTTPS responses, so selecting it
// forces the Secure flag on regardless of how COOKIE_SECURE is configured.
const cookieSameSite = (process.env.COOKIE_SAME_SITE || (isProd && !hostedVercel ? 'none' : 'lax')).toLowerCase();

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd,
  isVercel: Boolean(process.env.VERCEL),
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  // TLS is mandatory on hosted Vercel and defaults to on in production. Self-hosted
  // containers talking to an internal Docker Postgres network may explicitly opt out.
  databaseSsl: hostedVercel ? true : bool(process.env.DATABASE_SSL, isProd),
  // Optional PEM certificate (or path to one) for managed Postgres providers
  // whose CA is not in the system trust store. TLS verification is always on.
  databaseSslCa: process.env.DATABASE_SSL_CA || '',
  jwtSecret,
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
  cookieSecure:
    hostedVercel ||
    cookieSameSite === 'none' ||
    (process.env.COOKIE_SECURE !== undefined ? bool(process.env.COOKIE_SECURE, isProd) : isProd),
  clientOrigins,
  // Canonical browser origin the API redirects back to after an OAuth round-trip.
  // Never `*` (which is meaningless as a redirect target); fall back to Vercel's
  // deployment origin when hosted on Vercel, or the dev origin locally.
  clientUrl: (() => {
    const first = normalizeOrigin(
      (process.env.CLIENT_URL || process.env.CLIENT_ORIGIN || '').split(',')[0],
    );
    if (first && first !== '*') return first;
    return normalizeOrigin(canonicalVercelHost) || (isProd ? '' : 'http://localhost:5173');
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
  // OTP policy enforced by BuildPrice. Twilio owns code generation, delivery and
  // its own expiry/attempt limits; these bounds are what our API accepts and how
  // often it will ask Twilio to send. A 30–60s resend cooldown and five failed
  // attempts are hard requirements, so out-of-range env values are clamped.
  otp: {
    expirySeconds: boundedInt(process.env.OTP_EXPIRY_SECONDS, 300, 60, 600),
    resendCooldownSeconds:
      boundedInt(process.env.OTP_RESEND_COOLDOWN_MS, 30_000, 30_000, 60_000) / 1000,
    maxSendsPerHour: boundedInt(process.env.OTP_MAX_SENDS_PER_HOUR, 8, 1, 100),
    maxVerifyAttempts: boundedInt(process.env.OTP_MAX_VERIFY_ATTEMPTS, 5, 1, 20),
  },
  // Demo seeding is opt-in and never allowed in production. An explicit
  // AUTO_SEED=true in a production environment is a configuration error, not a
  // request we silently ignore, so the deploy fails closed.
  autoSeed: (() => {
    const requested = bool(process.env.AUTO_SEED, false);
    if (isProd && requested) {
      throw new Error(
        'AUTO_SEED must not be enabled in production. Use the admin bootstrap script instead.',
      );
    }
    return requested;
  })(),
  pgliteDataDir: process.env.PGLITE_DATA_DIR || '.data/pg',
  // Development-only demo account password. There is deliberately no default;
  // `npm run seed` asks for an explicit value. Production never reaches this.
  seedPassword: process.env.SEED_PASSWORD || '',
};
