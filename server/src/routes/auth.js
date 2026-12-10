import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/index.js';
import { CITIES } from '../db/data.js';
import { config } from '../config.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { isValidE164, normalizeE164 } from '../lib/phone.js';
import {
  signToken,
  setSessionCookie,
  clearSessionCookie,
  setCsrfCookie,
  clearCsrfCookie,
  setAuthHintCookie,
  clearAuthHintCookie,
  requireAuth,
} from '../lib/auth.js';
import {
  isGoogleConfigured,
  createState,
  createPkcePair,
  buildAuthUrl,
  exchangeCode,
  verifyGoogleIdToken,
  setOAuthCookie,
  clearOAuthCookie,
  readOAuthCookie,
  statesMatch,
  resolveReturnOrigin,
  resolveCallbackUrl,
  clientErrorRedirect,
} from '../lib/google.js';
import { asyncHandler, badRequest, conflict, unauthorized, notFound } from '../lib/errors.js';
import { validateBody } from '../lib/validate.js';

const router = Router();

const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Password is too long')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/[0-9]/, 'Include at least one number');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: passwordSchema,
  role: z.enum(['contractor', 'supplier']),
  phone: z
    .string()
    .trim()
    .max(32)
    .refine((value) => !value || isValidE164(value), 'Enter a valid phone number with country code')
    .optional()
    .or(z.literal('')),
  city: z.string().trim().min(2, 'Select your city').max(60),
  companyName: z.string().trim().max(120).optional().or(z.literal('')),
  gstin: z.string().trim().max(20).optional().or(z.literal('')),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

function publicUser(row, extra = {}) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    phone: row.phone,
    // Verification is derived from the database timestamp only — the client can
    // never assert it. A changed (unverified) number clears the timestamp, so
    // this flips back to false automatically.
    phoneVerified: Boolean(row.phone_verified_at),
    phoneVerifiedAt: row.phone_verified_at ?? null,
    city: row.city,
    companyName: row.company_name,
    status: row.status,
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
    ...extra,
  };
}

/**
 * Resolve the BuildPrice account behind a verified Google profile.
 *
 *  1. A known Google subject is authoritative — return that account as-is.
 *  2. Otherwise, if a local account already exists for the (Google-verified)
 *     email, link the two by storing the subject. The existing role — including
 *     SUPPLIER or ADMIN — is deliberately left untouched.
 *  3. Otherwise create a fresh account with the CONTRACTOR default role.
 *
 * The unique index on `google_sub` (and on lower(email)) makes duplicates
 * impossible even under concurrent first sign-ins, which we recover from.
 */
async function findOrCreateGoogleUser(profile) {
  const sub = String(profile.sub);
  const email = String(profile.email).trim().toLowerCase();
  const name =
    String(profile.name || profile.given_name || email.split('@')[0]).trim().slice(0, 80) ||
    'BuildPrice user';

  const known = await db.one('SELECT * FROM users WHERE google_sub = $1', [sub]);
  if (known) return known;

  const byEmail = await db.one('SELECT * FROM users WHERE lower(email) = $1', [email]);
  if (byEmail) {
    if (byEmail.status !== 'active') return byEmail;
    if (byEmail.google_sub && byEmail.google_sub !== sub) {
      throw new Error('Existing account is already linked to a different Google identity');
    }
    return db.one('UPDATE users SET google_sub = $1 WHERE id = $2 RETURNING *', [sub, byEmail.id]);
  }

  // Google-only accounts get a random, unusable password hash so password login
  // can never succeed for them (the column is NOT NULL).
  const placeholder = await hashPassword(randomBytes(32).toString('hex'));
  try {
    return await db.one(
      `INSERT INTO users (name, email, password_hash, role, google_sub)
       VALUES ($1, $2, $3, 'contractor', $4) RETURNING *`,
      [name, email, placeholder, sub],
    );
  } catch (err) {
    if (err.code === '23505') {
      const raced =
        (await db.one('SELECT * FROM users WHERE google_sub = $1', [sub])) ||
        (await db.one('SELECT * FROM users WHERE lower(email) = $1', [email]));
      if (raced) {
        if (raced.google_sub && raced.google_sub !== sub) {
          throw new Error('Existing account is already linked to a different Google identity');
        }
        if (!raced.google_sub && raced.status === 'active') {
          return db.one(
            'UPDATE users SET google_sub = $1 WHERE id = $2 AND google_sub IS NULL RETURNING *',
            [sub, raced.id],
          );
        }
        return raced;
      }
    }
    throw err;
  }
}

router.post(
  '/register',
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, email, password, role, phone: rawPhone, city, companyName, gstin } = req.body;

    const existing = await db.one('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (existing) throw conflict('An account with this email already exists. Try signing in instead.');

    const passwordHash = await hashPassword(password);
    // Accept every city the dropdown can actually show: the seeded catalogue and
    // any extra city present in the live supplier data.
    const cityMeta =
      CITIES.find((c) => c.city.toLowerCase() === city.toLowerCase()) ||
      (await db.one(
        'SELECT city, state, lat, lng FROM suppliers WHERE lower(city) = lower($1) LIMIT 1',
        [city],
      ));
    if (!cityMeta) {
      throw badRequest('Choose a city from the list', { city: 'Choose a city from the list' });
    }
    // Store one canonical E.164 value so the phone-verification flow sees the
    // exact number the person typed, regardless of how it was formatted.
    const phone = rawPhone ? normalizeE164(rawPhone) : null;

    let user;
    let supplierId = null;
    try {
      ({ user, supplierId } = await db.transaction(async (query) => {
        const userRes = await query(
          `INSERT INTO users (name, email, password_hash, role, phone, city, company_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [name, email, passwordHash, role, phone, cityMeta?.city || city, companyName || null],
        );
        const createdUser = userRes.rows[0];
        let createdSupplierId = null;
        if (role === 'supplier') {
          const supplierRes = await query(
            `INSERT INTO suppliers
               (user_id, company_name, description, city, state, phone, email, category, gstin,
                lat, lng, verified, years_in_business, delivery_radius_km)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'Full-line Building Materials', $8, $9, $10, false, 1, 25)
             RETURNING id`,
            [
              createdUser.id,
              companyName || `${name} Materials`,
              'New supplier on BuildPrice. Catalogue is being updated.',
              cityMeta?.city || city,
              cityMeta?.state || '',
              phone || null,
              email,
              gstin || null,
              cityMeta?.lat || 20.5937,
              cityMeta?.lng || 78.9629,
            ],
          );
          createdSupplierId = supplierRes.rows[0].id;
        }
        return { user: createdUser, supplierId: createdSupplierId };
      }));
    } catch (err) {
      // A concurrent signup can win the race between the check above and the
      // insert. Report the same helpful 409 instead of a generic DB error.
      if (err.code === '23505') {
        throw conflict('An account with this email already exists. Try signing in instead.');
      }
      throw err;
    }

    // The browser session lives only in the HttpOnly cookie. JWT values are not
    // returned in JSON, so client-side code cannot accidentally persist them.
    setSessionCookie(res, signToken(user));
    setCsrfCookie(res);
    setAuthHintCookie(res);

    res.status(201).json({ data: { user: publicUser(user, { supplierId }) } });
  }),
);

router.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const user = await db.one('SELECT * FROM users WHERE lower(email) = $1', [email]);
    if (!user) throw unauthorized('Incorrect email or password');

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) throw unauthorized('Incorrect email or password');
    if (user.status !== 'active') throw unauthorized('This account has been suspended. Contact support.');

    let supplierId = null;
    if (user.role === 'supplier') {
      const supplier = await db.one('SELECT id FROM suppliers WHERE user_id = $1', [user.id]);
      supplierId = supplier?.id || null;
    }

    setSessionCookie(res, signToken(user));
    setCsrfCookie(res);
    setAuthHintCookie(res);

    res.json({ data: { user: publicUser(user, { supplierId }) } });
  }),
);

/**
 * Issue (or return) a CSRF token for the current browser. The cookie is
 * readable by JS so the SPA can echo it in the `x-csrf-token` header.
 */
router.get('/csrf', (req, res) => {
  const existing = req.cookies?.[config.csrfCookieName];
  const token = existing || setCsrfCookie(res);
  res.json({ data: { csrfToken: token } });
});

// --------------------------------------------------------------------- Google
// Third-party sign-in rides on the same session machinery as email/password:
// the callback issues the ordinary BuildPrice JWT in the ordinary HttpOnly
// cookie. No token is ever placed in a URL and no parallel auth system exists.

/** Which external providers are enabled (no secrets). Lets the SPA hide the button. */
router.get('/providers', (_req, res) => {
  res.json({ data: { google: isGoogleConfigured() } });
});

/**
 * Begin Google sign-in. Generate `state` (CSRF protection for the redirect) and
 * a PKCE verifier, stash both in a short-lived signed HttpOnly cookie, then send
 * the browser to Google's consent screen.
 */
router.get('/google', (req, res) => {
  const returnOrigin = resolveReturnOrigin(req);
  if (!isGoogleConfigured()) return clientErrorRedirect(res, 'google_disabled', returnOrigin);
  const redirectUri = resolveCallbackUrl(req, returnOrigin);
  if (!redirectUri) return clientErrorRedirect(res, 'google_disabled', returnOrigin);
  const state = createState();
  const { verifier, challenge } = createPkcePair();
  setOAuthCookie(res, { state, codeVerifier: verifier, returnOrigin, redirectUri });
  return res.redirect(302, buildAuthUrl({ state, codeChallenge: challenge, redirectUri }));
});

/**
 * Google redirects here after consent. Validate `state` against the signed
 * cookie, exchange the code (with its PKCE verifier), verify the ID token's
 * signature/issuer/audience/expiry, require a verified email, then resolve the
 * account and issue the standard session cookie.
 */
router.get(
  '/google/callback',
  asyncHandler(async (req, res) => {
    const stored = readOAuthCookie(req);
    const returnOrigin = stored?.returnOrigin || config.clientUrl;
    try {
      if (!isGoogleConfigured()) return clientErrorRedirect(res, 'google_disabled', returnOrigin);

      const { code, state, error } = req.query;
      if (error) return clientErrorRedirect(res, 'google_denied', returnOrigin);

      if (
        typeof code !== 'string' ||
        typeof state !== 'string' ||
        !code ||
        !state ||
        !stored ||
        !statesMatch(stored.state, state)
      ) {
        return clientErrorRedirect(res, 'google_state', returnOrigin);
      }

      const tokens = await exchangeCode(code, stored.codeVerifier, stored.redirectUri);
      if (!tokens?.id_token) return clientErrorRedirect(res, 'google_token', returnOrigin);

      const profile = await verifyGoogleIdToken(tokens.id_token);
      if (!profile?.sub) return clientErrorRedirect(res, 'google_token', returnOrigin);
      if (!profile.email) return clientErrorRedirect(res, 'google_email', returnOrigin);
      if (profile.email_verified !== true) {
        return clientErrorRedirect(res, 'google_email_unverified', returnOrigin);
      }

      const user = await findOrCreateGoogleUser(profile);
      if (!user || user.status !== 'active') return clientErrorRedirect(res, 'google_suspended', returnOrigin);

      setSessionCookie(res, signToken(user));
      setCsrfCookie(res);
      setAuthHintCookie(res);
      clearOAuthCookie(res);
      return res.redirect(302, `${returnOrigin}/auth/callback`);
    } catch (err) {
      // Never leak provider or internal detail to the browser; log for operators.
      console.error('[google] sign-in failed:', err.message);
      return clientErrorRedirect(res, 'google_failed', returnOrigin);
    }
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    // Revoke every outstanding token for this account, then clear the cookies.
    if (req.auth?.userId) {
      await db.query(
        'UPDATE users SET session_version = session_version + 1 WHERE id = $1',
        [req.auth.userId],
      );
    }
    clearSessionCookie(res);
    clearCsrfCookie(res);
    clearAuthHintCookie(res);
    res.json({ data: { ok: true } });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await db.one('SELECT * FROM users WHERE id = $1', [req.auth.userId]);
    if (!user) throw notFound('Account not found');

    const extras = {};
    if (user.role === 'supplier') {
      const supplier = await db.one(
        'SELECT id, company_name, verified, city, rating FROM suppliers WHERE user_id = $1',
        [user.id],
      );
      extras.supplier = supplier
        ? {
            id: supplier.id,
            companyName: supplier.company_name,
            verified: supplier.verified,
            city: supplier.city,
            rating: Number(supplier.rating),
          }
        : null;
    }
    const bookmarks = await db.scalar(
      'SELECT count(*)::int AS c FROM bookmarks WHERE user_id = $1',
      [user.id],
    );
    const openInquiries = await db.scalar(
      `SELECT count(*)::int AS c FROM inquiries
       WHERE status <> 'closed' AND (user_id = $1 OR supplier_id IN (SELECT id FROM suppliers WHERE user_id = $1))`,
      [user.id],
    );

    res.json({ data: { user: publicUser(user, { ...extras, bookmarks, openInquiries }) } });
  }),
);

const profileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z
    .string()
    .trim()
    .max(32)
    .refine((value) => !value || isValidE164(value), 'Enter a valid phone number with country code')
    .optional()
    .or(z.literal('')),
  city: z.string().trim().min(2).max(60).optional().or(z.literal('')),
  companyName: z.string().trim().max(120).optional().or(z.literal('')),
});

router.patch(
  '/me',
  requireAuth,
  validateBody(profileSchema),
  asyncHandler(async (req, res) => {
    const { name, phone, city, companyName } = req.body;
    // `phone` is optional. Only a request that actually supplies it may change
    // the stored number — otherwise a name/city-only edit would silently wipe
    // the number and any verification attached to it.
    const phoneProvided = phone !== undefined;
    let canonicalCity = city || '';
    if (city) {
      const cityMeta =
        CITIES.find((c) => c.city.toLowerCase() === city.toLowerCase()) ||
        (await db.one(
          'SELECT city FROM suppliers WHERE lower(city) = lower($1) LIMIT 1',
          [city],
        ));
      if (!cityMeta) {
        throw badRequest('Choose a city from the list', { city: 'Choose a city from the list' });
      }
      canonicalCity = cityMeta.city;
    }
    const normalizedPhone = phoneProvided && phone ? normalizeE164(phone) : null;
    // Editing the phone number invalidates any prior verification: a verified
    // number is only trustworthy while it stays the same. The CASE compares the
    // old row value with the incoming one, so an unrelated profile edit keeps
    // the existing verification.
    const user = await db.one(
      `UPDATE users SET name = $1,
        phone = CASE WHEN $6 THEN $2 ELSE phone END,
        phone_verified_at = CASE WHEN $6 AND phone IS DISTINCT FROM $2 THEN NULL ELSE phone_verified_at END,
        city = COALESCE(NULLIF($3, ''), city),
        company_name = COALESCE(NULLIF($4, ''), company_name)
       WHERE id = $5 RETURNING *`,
      [name, normalizedPhone, canonicalCity, companyName || '', req.auth.userId, phoneProvided],
    );
    if (!user) throw notFound('Account not found');
    res.json({ data: { user: publicUser(user) } });
  }),
);

router.patch(
  '/password',
  requireAuth,
  validateBody(z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema })),
  asyncHandler(async (req, res) => {
    const user = await db.one('SELECT * FROM users WHERE id = $1', [req.auth.userId]);
    if (!user) throw notFound('Account not found');
    const ok = await verifyPassword(req.body.currentPassword, user.password_hash);
    if (!ok) throw badRequest('Current password is incorrect', { currentPassword: 'Incorrect password' });
    if (req.body.currentPassword === req.body.newPassword) {
      throw badRequest('Choose a password you have not used before', {
        newPassword: 'New password must be different',
      });
    }
    const hash = await hashPassword(req.body.newPassword);
    // Changing the password revokes every session, then re-issues a fresh one so
    // the person who just changed it stays signed in.
    const updated = await db.one(
      `UPDATE users
          SET password_hash = $1,
              session_version = session_version + 1,
              must_change_password = false
        WHERE id = $2
        RETURNING id, role, session_version, must_change_password`,
      [hash, user.id],
    );
    setSessionCookie(res, signToken(updated));
    setCsrfCookie(res);
    setAuthHintCookie(res);
    res.json({ data: { ok: true, user: publicUser({ ...user, ...updated }) } });
  }),
);

export default router;
