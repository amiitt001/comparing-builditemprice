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
    'This number is not approved for the Twilio Verify trial. Add it as a verified recipient in Twilio Console → Verify → Try out Verify → Send a verification → To, or upgrade the Twilio account.',
  ],
  21211: [400, "That mobile number doesn't look valid. Check the number and try again."],
  60200: [400, "That mobile number doesn't look valid. Check the number and try again."],
  21408: [400, 'SMS to this country is not enabled on the Twilio account.'],
  21610: [400, 'This number has opted out of messages from this sender.'],
  21614: [400, "That mobile number can't receive SMS messages. Check the number and try again."],
  21612: [400, "That phone number can't be reached by SMS right now. Check the number and try again."],
  60202: [400, 'Too many incorrect codes. Request a new code and try again.'],
  60203: [429, 'Too many codes requested for this number. Please try again later.'],
  60212: [429, 'Too many verification requests are in progress for this number. Please wait a moment and try again.'],
  60410: [429, 'Too many verification attempts were made for this number. Please wait a while and try again.'],
  60229: [429, 'Too many verification attempts were made for this number. Please wait a while and try again.'],
  60605: [400, 'SMS verification is not available for this number or region on the configured Twilio account.'],
  60204: [502, "The SMS verification service is misconfigured. Please contact support."],
  20003: [502, 'The SMS provider rejected our credentials. Please contact support.'],
};

function sanitizeProviderMessage(value) {
  return String(value ?? '')
    .replace(/\b(?:AC|SK|VA)[0-9a-f]{32}\b/gi, '[redacted-sid]')
    .replace(/\+?\d[\d()\-\s]{6,}\d/g, '[redacted-phone]')
    .replace(/[A-Za-z0-9_\-]{32,}/g, '[redacted-token]')
    .slice(0, 240);
}

function logTwilioError(err, phase) {
  // Diagnostic log for operators only. Never log OTP codes, tokens, secrets,
  // full phone numbers, or request bodies. The message is sanitized defensively.
  const code = err?.code ?? null;
  const status = err?.status ?? err?.statusCode ?? null;
  const name = err?.name || 'Error';
  const message = sanitizeProviderMessage(err?.message);
  const moreInfo = sanitizeProviderMessage(err?.moreInfo);
  console.error('[twilio][verify] request failed', {
    phase,
    code,
    status,
    name,
    message,
    moreInfo,
  });
}

function toHttpError(err, phase) {
  const code = Number(err?.code);
  logTwilioError(err, phase);
  // Twilio uses 20404 for "resource not found". On a verification check that
  // means the code is no longer available (expired/never issued), but on a send
  // it means the Verify Service or another resource is missing. Never tell a
  // person their code expired when no code was sent.
  if (code === 20404 && phase === 'check') {
    return new HttpError(400, 'This code has expired. Request a new one.');
  }
  const mapped = TWILIO_ERRORS[code];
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
    // Twilio Verify generates, stores and expires the OTP; BuildPrice never
    // generates, persists or logs the code. The service's configured name/SMS
    // template is used (customFriendlyName is intentionally omitted because some
    // Verify services reject it with error 60204).
    const verification = await verifyService().verifications.create({
      to: phone,
      channel: 'sms',
    });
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
