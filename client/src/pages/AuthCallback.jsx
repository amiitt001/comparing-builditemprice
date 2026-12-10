import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { consumeOAuthRedirect } from '../components/GoogleButton';
import { Spinner } from '../components/ui';

const homeFor = (role) =>
  role === 'admin' ? '/admin' : role === 'supplier' ? '/supplier' : '/dashboard';

/**
 * Landing point after the server completes the Google round-trip. The session
 * cookie is already set by the API, so we unconditionally probe `/auth/me`
 * (bypassing the `bp_auth` hint cookie, which may live on a different API
 * origin) and send the user to their saved destination or role workspace.
 */
export default function AuthCallback() {
  const { refresh } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;

    const finish = async () => {
      const restored = await refresh({ force: true });
      if (!active) return;
      const from = consumeOAuthRedirect();
      if (restored) {
        const target = restored.mustChangePassword ? '/account' : from || homeFor(restored.role);
        navigate(target, { replace: true });
      } else {
        navigate('/login?error=google_failed', { replace: true });
      }
    };

    finish();
    return () => {
      active = false;
    };
    // Runs once on mount — this is the OAuth return page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="page-loader">
      <Spinner label="Completing sign-in" />
      <p>Finishing Google sign-in…</p>
    </div>
  );
}
