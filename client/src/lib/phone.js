/**
 * Indian phone helpers for the browser.
 *
 * This is a deliberate mirror of `server/src/lib/phone.js` so the frontend and
 * backend validate and normalise identically: a number typed as `98765 43210`,
 * `+91-98765-43210` or `09876543210` is accepted and sent as `+919876543210`.
 * The API re-validates and re-normalises, so this only improves feedback — it
 * never replaces server-side validation.
 */

const FORMATTING = /[\s\-().]/g;
const MOBILE = /^[6-9]\d{9}$/;

/** Reduce any common Indian format to its 10-digit national number, or null. */
export function toNationalNumber(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim().replace(FORMATTING, '');
  if (!value) return null;
  if (value.startsWith('+')) value = value.slice(1);
  if (!/^\d+$/.test(value)) return null;
  if (value.length > 10 && value.startsWith('91')) value = value.slice(2);
  else if (value.length > 10 && value.startsWith('0')) value = value.slice(1);
  return /^\d{10}$/.test(value) ? value : null;
}

/** True for a valid 10-digit Indian mobile number, optionally +91-prefixed. */
export function isValidIndianMobile(input) {
  const national = toNationalNumber(input);
  return Boolean(national) && MOBILE.test(national);
}

/** Normalise a valid Indian mobile to E.164, or return null when invalid. */
export function normalizeIndianMobile(input) {
  const national = toNationalNumber(input);
  if (!national || !MOBILE.test(national)) return null;
  return `+91${national}`;
}

// --------------------------------------------------------------- countries
// Mirrors the server list so the OTP form validates exactly what the API will
// accept. India is the default and keeps the strict mobile rule above.
export const PHONE_COUNTRIES = [
  { code: 'IN', dial: '+91', name: 'India', national: /^[6-9]\d{9}$/ },
  { code: 'AE', dial: '+971', name: 'United Arab Emirates', national: /^5\d{8}$/ },
  { code: 'SA', dial: '+966', name: 'Saudi Arabia', national: /^5\d{8}$/ },
  { code: 'SG', dial: '+65', name: 'Singapore', national: /^[89]\d{7}$/ },
  { code: 'GB', dial: '+44', name: 'United Kingdom', national: /^7\d{9}$/ },
  { code: 'US', dial: '+1', name: 'United States', national: /^\d{10}$/ },
];

export const DEFAULT_COUNTRY = PHONE_COUNTRIES[0];

const DIALS_BY_LENGTH = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);

function countryByDial(dial) {
  return PHONE_COUNTRIES.find((c) => c.dial === dial) || null;
}

function matchDial(value) {
  return DIALS_BY_LENGTH.find((c) => value.startsWith(c.dial)) || null;
}

/**
 * Normalise any supported number to E.164. An explicit leading `+` decides the
 * country; otherwise `dial` (default `+91`) does. The API re-normalises, so this
 * only powers faster, clearer feedback in the browser.
 */
export function normalizeE164(input, dial = DEFAULT_COUNTRY.dial) {
  if (typeof input !== 'string') return null;
  let value = input.trim().replace(FORMATTING, '');
  if (!value) return null;

  if (value.startsWith('+')) {
    const country = matchDial(value);
    if (!country) return null;
    const national = value.slice(country.dial.length);
    return country.national.test(national) ? `${country.dial}${national}` : null;
  }

  if (!/^\d+$/.test(value)) return null;
  const country = countryByDial(dial) || DEFAULT_COUNTRY;
  const dialDigits = country.dial.slice(1);
  if (value.startsWith('0') && country.national.test(value.slice(1))) {
    value = value.slice(1);
  } else if (!country.national.test(value) && value.startsWith(dialDigits)) {
    value = value.slice(dialDigits.length);
  }
  return country.national.test(value) ? `${country.dial}${value}` : null;
}

/** True when the input is a supported number, optionally scoped to a dial code. */
export function isValidE164(input, dial) {
  return normalizeE164(input, dial) !== null;
}
