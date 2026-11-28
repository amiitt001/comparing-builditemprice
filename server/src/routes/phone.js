import { Router } from 'express';
import { z } from 'zod';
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
 * rest of the API. Nothing here introduces a second auth system: a signed-in
 * account proves ownership of a mobile number, and only a Twilio `approved`
 * result ever writes `phone` / `phone_verified_at`.
 */

const router = Router();

// One SMS every 30 seconds per account, and no more than 8 in an hour. Twilio
// Verify enforces its own limits too; this stops a signed-in account from being
// used to spam a number with texts (which costs money and can get the sender
// blocked). Kept in memory: a single-instance deployment needs no shared store,
// and no OTP or phone number is persisted here.
const RESEND_COOLDOWN_MS = Number(process.env.OTP_RESEND_COOLDOWN_MS || 30_000);
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = Number(process.env.OTP_MAX_SENDS_PER_HOUR || 8);
const VERIFY_WINDOW_MS = 15 * 60 * 1000;
const MAX_VERIFY_ATTEMPTS = Number(process.env.OTP_MAX_VERIFY_ATTEMPTS || 10);

const guard = new Map(); // userId -> { lastSend, sends: number[], verifies: number[] }

/** @internal test-only seam — clears the throttle so checks are deterministic. */
export function __resetPhoneGuardForTests() {
  guard.clear();
}

function stateFor(userId) {
  let entry = guard.get(userId);
  if (!entry) {
    entry = { lastSend: 0, sends: [], verifies: [] };
    guard.set(userId, entry);
  }
  return entry;
}

function assertSendAllowed(userId) {
  const now = Date.now();
  const entry = stateFor(userId);
  if (entry.lastSend && now - entry.lastSend < RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.ceil((RESEND_COOLDOWN_MS - (now - entry.lastSend)) / 1000);
    throw new HttpError(429, `Please wait ${retryAfterSeconds}s before requesting another code.`, {
      retryAfterSeconds,
    });
  }
  const recent = entry.sends.filter((t) => now - t < SEND_WINDOW_MS);
  if (recent.length >= MAX_SENDS_PER_WINDOW) {
    throw new HttpError(429, 'Too many verification codes requested. Please try again later.');
  }
}

/** Record a send only after Twilio accepts it, so a rejected send is retryable. */
function recordSend(userId) {
  const now = Date.now();
  const entry = stateFor(userId);
  entry.lastSend = now;
  entry.sends = entry.sends.filter((t) => now - t < SEND_WINDOW_MS);
  entry.sends.push(now);
}

function assertVerifyAllowed(userId) {
  const now = Date.now();
  const entry = stateFor(userId);
  entry.verifies = entry.verifies.filter((t) => now - t < VERIFY_WINDOW_MS);
  if (entry.verifies.length >= MAX_VERIFY_ATTEMPTS) {
    throw new HttpError(429, 'Too many verification attempts. Please request a new code and try again.');
  }
}

function recordVerifyAttempt(userId) {
  stateFor(userId).verifies.push(Date.now());
}

function clearVerifyAttempts(userId) {
  stateFor(userId).verifies = [];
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

    assertSendAllowed(req.auth.userId);
    const result = await sendOtp(phone);
    recordSend(req.auth.userId);

    res.json({
      data: {
        phone,
        channel: 'sms',
        status: result.status,
        expiresInSeconds: 600,
        resendAfterSeconds: Math.ceil(RESEND_COOLDOWN_MS / 1000),
      },
    });
  }),
);

/**
 * Verify a code. The account's phone and `phone_verified_at` are written only
 * when Twilio reports the check as approved — a wrong or expired code leaves the
 * row untouched.
 */
router.post(
  '/verify-otp',
  validateBody(verifySchema),
  asyncHandler(async (req, res) => {
    requireConfigured();
    const phone = toE164(req.body);

    assertVerifyAllowed(req.auth.userId);
    recordVerifyAttempt(req.auth.userId);

    const result = await verifyOtp(phone, req.body.code);
    if (!result.approved) {
      throw badRequest('That code is incorrect or has expired. Check the code and try again.', {
        code: 'Incorrect or expired code',
      });
    }

    const user = await db.one(
      `UPDATE users SET phone = $1, phone_verified_at = now()
       WHERE id = $2 RETURNING phone, phone_verified_at`,
      [phone, req.auth.userId],
    );
    if (!user) throw notFound('Account not found');
    clearVerifyAttempts(req.auth.userId);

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
