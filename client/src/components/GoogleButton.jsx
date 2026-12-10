import { useEffect, useState } from 'react';
import { authApi, googleAuthUrl } from '../api';
import { GoogleIcon } from './Icons';

/**
 * Human-readable messages for the error codes the API appends when it bounces
 * a Google sign-in back to /login. Keep in sync with `clientErrorRedirect`.
 */
const GOOGLE_ERRORS = {
  google_disabled: 'Google sign-in is not available right now. Please use your email and password.',
  google_denied: 'Google sign-in was cancelled.',
  google_state: 'Your sign-in session expired. Please start again.',
  google_token: 'Google could not verify your identity. Please try again.',
  google_email: 'Your Google account has no email address to sign in with.',
  google_email_unverified: 'Please verify your email with Google before continuing.',
  google_suspended: 'This account has been suspended. Please contact support.',
  google_failed: 'Google sign-in failed. Please try again or use your email and password.',
};

export function googleErrorMessage(code) {
  if (!code) return null;
  return GOOGLE_ERRORS[code] || GOOGLE_ERRORS.google_failed;
}

const OAUTH_FROM_KEY = 'bp_oauth_from';

function sanitizeRedirectPath(value) {
  if (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/login') &&
    !value.startsWith('/register') &&
    !value.startsWith('/auth/callback')
  ) {
    return value;
  }
  return null;
}

export function saveOAuthRedirect(from) {
  try {
    const safe = sanitizeRedirectPath(from);
    if (safe) sessionStorage.setItem(OAUTH_FROM_KEY, safe);
    else sessionStorage.removeItem(OAUTH_FROM_KEY);
  } catch {
    /* ignore storage failures */
  }
}

export function consumeOAuthRedirect() {
  try {
    const raw = sessionStorage.getItem(OAUTH_FROM_KEY);
    sessionStorage.removeItem(OAUTH_FROM_KEY);
    return sanitizeRedirectPath(raw);
  } catch {
    return null;
  }
}

/**
 * "Continue with Google" button. It is a plain full-page link to the API's
 * `/api/auth/google` endpoint (which then 302s to Google), so no token ever
 * touches JavaScript or the URL. Rendered only when the server reports the
 * provider is configured, so an unconfigured deployment shows nothing.
 */
export default function GoogleButton({ label = 'Continue with Google', from = null, note = '' }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    authApi
      .providers()
      .then((data) => {
        if (active) setEnabled(Boolean(data?.google));
      })
      .catch(() => {
        if (active) setEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!enabled) return null;

  return (
    <div className="auth-oauth">
      <div className="auth-divider" role="separator" aria-orientation="horizontal">
        <span>or</span>
      </div>
      <a
        className="btn btn--secondary btn--block btn--lg auth-google"
        href={googleAuthUrl()}
        onClick={() => saveOAuthRedirect(from)}
      >
        <GoogleIcon size={18} />
        {label}
      </a>
      {note && <p className="auth-oauth__note">{note}</p>}
    </div>
  );
}
