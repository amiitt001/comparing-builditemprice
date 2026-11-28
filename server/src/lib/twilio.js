import twilio from 'twilio';
import { config } from '../config.js';
import { HttpError } from './errors.js';

/**
 * Twilio Verify (SMS OTP) helper.
 *
 * Sends and checks one-time codes through Twilio's Verify service. Twilio owns
 * the OTP lifecycle — generation, delivery, expiry and attempt limits — so no
 * code is ever stored (or logged) by BuildPrice, and there is no plaintext OTP
 * table to leak. The caller only records the verification result on the account.
 *
 * Authentication uses an API Key (SID + secret) scoped to the account, plus the
 * Account SID and the Verify Service SID. Every value is read from the backend
 * environment and never returned to a client or written to a log.
 */

/**
 * Tests replace the real client with a fake so no network call to Twilio is
 * made. The seam exists only so the route behaviour (validation, cooldown,
 * success/failure handling, DB updates) can be exercised deterministically.
 */
let injectedClient = null;

/** @internal test-only seam — never called from application code. */
export function __setTwilioClientForTests(client) {
  injectedClient = client;
}

/** True when every Twilio credential needed to use Verify is present. */
export function isTwilioConfigured() {
  const { accountSid, apiKey, apiSecret, verifyServiceSid } = config.twilio;
  return Boolean(accountSid && apiKey && apiSecret && verifyServiceSid);
}

function client() {
  if (injectedClient) return injectedClient;
  // API Key SID/secret as the credential pair, with the Account SID supplied
  // separately — the recommended way to authenticate a scoped Twilio API Key.
  return twilio(config.twilio.apiKey, config.twilio.apiSecret, {
    accountSid: config.twilio.accountSid,
  });
}

function verifyService() {
  return client().verify.v2.services(config.twilio.verifyServiceSid);
}

// Twilio Verify error codes worth explaining to a person, mapped to a safe
// HTTP error. Anything unrecognised becomes a generic 502 so a provider or
// account detail can never leak to the browser.
const TWILIO_ERRORS = {
  21608: [
    400,
    'This number is not verified on the Twilio trial account. Add it under Verified Caller IDs in Twilio, or upgrade the account to message any number.',
  ],
  21211: [400, "That mobile number doesn't look valid. Check the number and try again."],
  60200: [400, "That mobile number doesn't look valid. Check the number and try again."],
  21408: [400, 'SMS to this country is not enabled on the Twilio account.'],
  21610: [400, 'This number has opted out of messages from this sender.'],
  60202: [400, 'Too many incorrect codes. Request a new code and try again.'],
  60203: [429, 'Too many codes requested for this number. Please try again later.'],
  20404: [400, 'This code has expired. Request a new one.'],
  20003: [502, 'The SMS provider rejected our credentials. Please contact support.'],
};

function toHttpError(err, phase) {
  const mapped = TWILIO_ERRORS[Number(err?.code)];
  if (mapped) return new HttpError(mapped[0], mapped[1]);
  const fallback =
    phase === 'send'
      ? "We couldn't send the verification code right now. Please try again."
      : "We couldn't verify that code right now. Please try again.";
  return new HttpError(502, fallback);
}

/** Ask Twilio to text a one-time code to `phone` (already E.164). */
export async function sendOtp(phone) {
  try {
    const verification = await verifyService().verifications.create({ to: phone, channel: 'sms' });
    // Only the non-sensitive status is surfaced; `sid` is Twilio's own id and is
    // never returned to the client. No OTP is present in this response.
    return { status: verification.status, channel: verification.channel };
  } catch (err) {
    throw toHttpError(err, 'send');
  }
}

/**
 * Check a code against the verification Twilio is holding for `phone`.
 * Returns `{ approved: boolean }`; Twilio returns `status: 'approved'` only for
 * a correct, unexpired code and `'pending'` otherwise.
 */
export async function verifyOtp(phone, code) {
  try {
    const check = await verifyService().verificationChecks.create({ to: phone, code });
    return { approved: check.status === 'approved', status: check.status };
  } catch (err) {
    throw toHttpError(err, 'check');
  }
}
