import axios from 'axios';

/**
 * Centralised HTTP layer for BuildPrice.
 *
 * Authentication rides on a secure, HttpOnly session cookie (`bp_session`) that
 * the browser attaches automatically. No token is kept in JavaScript-readable
 * storage, so an XSS bug cannot steal the session. State-changing requests echo
 * the double-submit CSRF cookie (`bp_csrf`) in the `x-csrf-token` header, which
 * the server requires for any cookie-authenticated write.
 *
 * - One Axios instance with the API base URL from Vite env.
 * - Response interceptor: normalises errors into ApiError, handles 401s.
 * - Keeps the paginated `{ data, meta }` envelope used by list pages.
 *
 * `client/src/api.js` re-exports this module so existing imports keep working.
 */

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const CSRF_COOKIE = 'bp_csrf';
const CSRF_HEADER = 'x-csrf-token';
const AUTH_HINT_COOKIE = 'bp_auth';
const SAFE_METHODS = new Set(['get', 'head', 'options']);

export const API_BASE = BASE;

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details || {};
  }
}

export const http = axios.create({
  baseURL: `${BASE}/api`,
  withCredentials: true,
  headers: { accept: 'application/json' },
});

function readCookie(name) {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * True when the server has signalled that a session cookie may exist. The hint
 * is non-sensitive (the real session is HttpOnly and verified server-side), but
 * it lets us avoid a guaranteed 401 /auth/me probe for signed-out visitors.
 */
export function hasAuthHint() {
  return readCookie(AUTH_HINT_COOKIE) === '1';
}

/** Drop the hint after the server rejects the session, so the next load skips the probe. */
export function clearAuthHint() {
  if (typeof document === 'undefined') return;
  document.cookie = `${AUTH_HINT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

// ------------------------------------------------------------------ request
// Attach the CSRF token to any request that can mutate state. The cookie is
// issued at login and refreshed by the server for active sessions.
http.interceptors.request.use((config) => {
  const method = (config.method || 'get').toLowerCase();
  if (!SAFE_METHODS.has(method)) {
    const csrf = readCookie(CSRF_COOKIE);
    if (csrf) config.headers[CSRF_HEADER] = csrf;
  }
  return config;
});

// ----------------------------------------------------------------- response
http.interceptors.response.use(
  (response) => response,
  (error) => {
    // Preserve cancellation semantics for useApi (AbortController).
    if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
      const canceled = new Error('Request canceled');
      canceled.name = 'AbortError';
      return Promise.reject(canceled);
    }

    if (!error.response) {
      return Promise.reject(
        new ApiError('Cannot reach the server. Check your connection and try again.', 0),
      );
    }

    const { status, data, config } = error.response;

    // An expired/invalid session should drop local auth state, not just fail one
    // page. Login/register opt out with `skipAuth` so a bad password stays local.
    if (status === 401 && !config?.skipAuth && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('buildprice:unauthorized'));
    }

    // A dead/upstream-failed API is often answered by the dev proxy with an
    // HTML page instead of our JSON envelope. Never show the raw body (or the
    // opaque "Request failed (500)") to the person filling in a form.
    const payload = data && typeof data === 'object' ? data : null;
    const message =
      payload?.error?.message ||
      (status >= 500
        ? 'The service is temporarily unavailable. Please try again in a moment.'
        : `Request failed (${status})`);
    return Promise.reject(new ApiError(message, status, payload?.error?.details));
  },
);

function unwrap(response) {
  if (response.status === 204) return null;
  const payload = response.data;
  // Paginated endpoints return { data, meta }. Keep that envelope so list pages
  // can render pagination; simple endpoints are unwrapped to their data payload.
  if (payload && payload.meta) return payload;
  return payload?.data ?? payload;
}

export async function api(path, { method = 'GET', body, auth = true, signal } = {}) {
  const config = { url: path, method, signal, skipAuth: !auth };
  if (body !== undefined) config.data = body;
  const response = await http.request(config);
  return unwrap(response);
}

export const get = (path, opts) => api(path, { ...opts, method: 'GET' });
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
export const patch = (path, body, opts) => api(path, { ...opts, method: 'PATCH', body });
export const del = (path, opts) => api(path, { ...opts, method: 'DELETE' });

/** Authenticated binary download (CSV reports). Returns a Blob. */
export async function download(path) {
  const response = await http.get(path, { responseType: 'blob' });
  return response.data;
}

export function toQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const authApi = {
  login: (body) => post('/auth/login', body, { auth: false }),
  register: (body) => post('/auth/register', body, { auth: false }),
  // The bootstrap probe handles its own 401; it must not fire the global
  // "session expired" event while the user is simply signed out.
  me: () => get('/auth/me', { auth: false }),
  logout: () => post('/auth/logout', {}),
  updateProfile: (body) => patch('/auth/me', body),
  changePassword: (body) => patch('/auth/password', body),
  // Which third-party sign-in providers the server has configured.
  providers: () => get('/auth/providers', { auth: false }),
};

/**
 * Phone verification (Twilio Verify SMS OTP). Every call rides the normal
 * session cookie + CSRF header; the server decides the outcome and only ever
 * reports the verification state it has stored itself.
 */
export const phoneApi = {
  sendOtp: (body) => post('/auth/phone/send-otp', body),
  verifyOtp: (body) => post('/auth/phone/verify-otp', body),
  status: () => get('/auth/phone/status'),
};

/**
 * Absolute URL that starts the Google OAuth redirect. The browser performs a
 * full-page navigation (not XHR) so the server can 302 to Google; the callback
 * returns to the SPA and the session cookie is restored there. No token is ever
 * carried in the URL.
 */
export function googleAuthUrl() {
  return `${BASE}/api/auth/google`;
}
