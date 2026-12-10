import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';
import { asyncHandler, badRequest, HttpError, notFound } from '../lib/errors.js';
import { validateBody } from '../lib/validate.js';
import { normalizeE164 } from '../lib/phone.js';
import { isTwilioConfigured, sendOtp, verifyOtp } from '../lib/twilio.js';

/**
 * Phone verification (Twilio Verify SMS OTP).
 *
 * Mounted at /api/auth/phone and guarded by the same session middleware as the
 * rest of the API. Twilio generates, delivers, expires and checks the 6-digit
 * code; this module never sees, stores or logs the code itself. The
 * `phone_otp_requests` table keeps only non-sensitive lifecycle metadata so the
 * BuildPrice policy (5-minute expiry, 30–60s resend cooldown, max five incorrect
 * attempts, one-time use) is enforced by our own API on every instance.
 */

const router = Router();

const TTL_MS = config.otp.expirySeconds * 1000;
const RESEND_COOLDOWN_MS = config.otp.resendCooldownSeconds * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = config.otp.maxSendsPerHour;
const MAX_VERIFY_ATTEMPTS = config.otp.maxVerifyAttempts;

/** @internal test-only seam — removes OTP request metadata between checks. */
export async function __resetPhoneGuardForTests() {
  await db.query('DELETE FROM phone_otp_requests');
  await db.query('DELETE FROM phone_otp_send_log');
}

function cutoff(ms) {
  return new Date(Date.now() - ms).toISOString();
}

/**
 * Cooldown and hourly cap are checked across both the signed-in account and the
 * destination number, so rotating numbers cannot bypass the throttle and several
 * accounts cannot use the same endpoint to spam one person.
 */
async function assertSendAllowed(userId, phone) {
  const latest = await db.one(
    `SELECT sent_at FROM phone_otp_send_log
      WHERE user_id = $1 OR phone = $2
      ORDER BY sent_at DESC LIMIT 1`,
    [userId, phone],
  );
  if (latest?.sent_at) {
    const elapsed = Date.now() - new Date(latest.sent_at).getTime();
    if (elapsed < RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new HttpError(429, `Please wait ${retryAfterSeconds}s before requesting another code.`, {
        retryAfterSeconds,
      });
    }
  }

  const recent = Number(
    await db.scalar(
      `SELECT count(*)::int AS c FROM phone_otp_send_log
        WHERE (user_id = $1 OR phone = $2) AND sent_at >= $3`,
      [userId, phone, cutoff(SEND_WINDOW_MS)],
    ),
  );
  if (recent >= MAX_SENDS_PER_WINDOW) {
    throw new HttpError(429, 'Too many verification codes requested. Please try again later.');
  }
}

/** Record a send only after the provider accepts it, so a rejected send is retryable. */
async function recordSend(userId, phone) {
  await db.transaction(async (query) => {
    await query(
      `INSERT INTO phone_otp_requests (user_id, phone, sent_at, attempts, verified_at)
       VALUES ($1, $2, now(), 0, NULL)
       ON CONFLICT (user_id, phone) DO UPDATE
         SET sent_at = now(), attempts = 0, verified_at = NULL`,
      [userId, phone],
    );
    await query('INSERT INTO phone_otp_send_log (user_id, phone) VALUES ($1, $2)', [userId, phone]);
  });
}

function loadRequest(userId, phone) {
  return db.one(
    `SELECT id, sent_at, attempts, verified_at FROM phone_otp_requests
      WHERE user_id = $1 AND phone = $2`,
    [userId, phone],
  );
}

function assertRequestVerifiable(request) {
  if (!request?.sent_at) {
    throw badRequest('Request a verification code first.', { code: 'Request a code first' });
  }
  if (request.verified_at) {
    throw badRequest('That code has already been used. Request a new code.', {
      code: 'Code already used',
    });
  }
  if (Date.now() - new Date(request.sent_at).getTime() > TTL_MS) {
    throw badRequest('That code has expired. Request a new one.', { code: 'Expired code' });
  }
  if (Number(request.attempts) >= MAX_VERIFY_ATTEMPTS) {
    throw new HttpError(
      429,
      'Too many incorrect attempts. Request a new code and try again.',
      { code: 'Too many attempts' },
    );
  }
}

function requireConfigured() {
  if (!isTwilioConfigured()) {
    throw new HttpError(503, 'Phone verification is not available on this server right now.');
  }
}

// Country dial code is optional; when omitted the number must carry its own `+`.
const countryCodeSchema = z
  .string()
  .trim()
  .regex(/^\+\d{1,4}$/, 'Choose a country code')
  .optional()
  .or(z.literal(''));

const sendSchema = z.object({
  phone: z
    .string({ required_error: 'Enter your mobile number', invalid_type_error: 'Enter your mobile number' })
    .trim()
    .min(6, 'Enter a valid mobile number')
    .max(24, 'Enter a valid mobile number'),
  countryCode: countryCodeSchema,
});

const verifySchema = z.object({
  phone: z
    .string({ required_error: 'Enter your mobile number', invalid_type_error: 'Enter your mobile number' })
    .trim()
    .min(6, 'Enter a valid mobile number')
    .max(24, 'Enter a valid mobile number'),
  countryCode: countryCodeSchema,
  code: z
    .string({ required_error: 'Enter the code we sent you', invalid_type_error: 'Enter the code we sent you' })
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from the SMS'),
});

/** Turn a raw number + dial code into E.164 or fail with a field-level message. */
function toE164(body) {
  const e164 = normalizeE164(body.phone, body.countryCode || undefined);
  if (!e164) {
    throw badRequest('Enter a valid mobile number', {
      phone: 'Enter a valid mobile number, e.g. +91 98765 43210',
    });
  }
  return e164;
}

// Every route below requires an existing, active session.
router.use(requireAuth);

/**
 * Current verification state, read from the database — never from the client.
 * The SPA uses this on load so a tampered local flag can never show a false
 * "verified" badge.
 */
router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const user = await db.one('SELECT phone, phone_verified_at FROM users WHERE id = $1', [
      req.auth.userId,
    ]);
    if (!user) throw notFound('Account not found');
    res.json({
      data: {
        phone: user.phone,
        phoneVerified: Boolean(user.phone_verified_at),
        phoneVerifiedAt: user.phone_verified_at ?? null,
        configured: isTwilioConfigured(),
        expiresInSeconds: config.otp.expirySeconds,
        resendAfterSeconds: config.otp.resendCooldownSeconds,
        maxVerifyAttempts: config.otp.maxVerifyAttempts,
      },
    });
  }),
);

/** Send (or resend) a 6-digit SMS code to a validated number. */
router.post(
  '/send-otp',
  validateBody(sendSchema),
  asyncHandler(async (req, res) => {
    requireConfigured();
    const phone = toE164(req.body);

    await assertSendAllowed(req.auth.userId, phone);
    const result = await sendOtp(phone);
    await recordSend(req.auth.userId, phone);

    // Only non-sensitive provider status is surfaced; no OTP or verification SID
    // is ever present in the response, and morgan never logs request bodies.
    res.json({
      data: {
        phone,
        channel: 'sms',
        status: result.status,
        expiresInSeconds: config.otp.expirySeconds,
        resendAfterSeconds: config.otp.resendCooldownSeconds,
        maxVerifyAttempts: config.otp.maxVerifyAttempts,
      },
    });
  }),
);

/**
 * Verify a code. The provider decides whether the code is correct; our own
 * request record decides whether it is still eligible (not expired, not used,
 * under the attempt cap). Only an eligible + approved check writes the account.
 */
router.post(
  '/verify-otp',
  validateBody(verifySchema),
  asyncHandler(async (req, res) => {
    requireConfigured();
    const phone = toE164(req.body);
    const request = await loadRequest(req.auth.userId, phone);

    assertRequestVerifiable(request);

    const result = await verifyOtp(phone, req.body.code);
    if (!result.approved) {
      await db.query('UPDATE phone_otp_requests SET attempts = attempts + 1 WHERE id = $1', [
        request.id,
      ]);
      if (result.status === 'expired') {
        throw badRequest('That code has expired. Request a new one.', { code: 'Expired code' });
      }
      throw badRequest('That code is incorrect. Check the code and try again.', {
        code: 'Incorrect code',
      });
    }

    // Consume the request atomically inside a transaction *before* the profile
    // write: a concurrent second submission of the same code sees verified_at
    // already set and is rejected even if the provider momentarily accepts it.
    const user = await db.transaction(async (query) => {
      const consumed = await query(
        'UPDATE phone_otp_requests SET verified_at = now() WHERE id = $1 AND verified_at IS NULL RETURNING id',
        [request.id],
      );
      if (!consumed.rows[0]) {
        throw badRequest('That code has already been used. Request a new code.', {
          code: 'Code already used',
        });
      }
      const updated = await query(
        `UPDATE users SET phone = $1, phone_verified_at = now()
         WHERE id = $2 RETURNING phone, phone_verified_at`,
        [phone, req.auth.userId],
      );
      return updated.rows[0] || null;
    });
    if (!user) throw notFound('Account not found');

    res.json({
      data: {
        phone: user.phone,
        phoneVerified: true,
        phoneVerifiedAt: user.phone_verified_at,
      },
    });
  }),
);

export default router;
