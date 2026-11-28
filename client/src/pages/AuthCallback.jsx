import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Spinner } from '../components/ui';

const homeFor = (role) =>
  role === 'admin' ? '/admin' : role === 'supplier' ? '/supplier' : '/dashboard';

/**
 * Landing point after the server completes the Google round-trip. The session
 * cookie is already set by the API, so we simply restore it, read the
 * authenticated user and send them to the right workspace for their role. If no
 * session can be restored, we fall back to the login page with an error.
 */
export default function AuthCallback() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;

    const finish = async () => {
      const restored = user || (await refresh());
      if (!active) return;
      if (restored) navigate(homeFor(restored.role), { replace: true });
      else navigate('/login?error=google_failed', { replace: true });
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
