import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Logo from '../components/Logo';
import GoogleButton, { googleErrorMessage } from '../components/GoogleButton';
import { Field } from '../components/ui';
import { ArrowRight, CheckIcon, TrendIcon } from '../components/Icons';

const homeFor = (role) => (role === 'admin' ? '/admin' : role === 'supplier' ? '/supplier' : '/dashboard');

export default function Login() {
  const { login, user } = useAuth();
  const { success } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const from = location.state?.from;
  // A failed Google round-trip bounces back here with ?error=<code>.
  const oauthError = googleErrorMessage(new URLSearchParams(location.search).get('error'));

  useEffect(() => {
    if (user) navigate(from || homeFor(user.role), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const nextUser = await login(form);
      success(`Welcome back, ${nextUser.name.split(' ')[0]}.`);
      navigate(from || homeFor(nextUser.role), { replace: true });
    } catch (err) {
      setErrors({ ...(err.details || {}), form: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="auth">
      <aside className="auth__aside">
        <div className="auth__aside-inner">
          <Logo variant="light" />
          <div className="auth__pitch">
            <p className="eyebrow eyebrow--light">Procurement workspace</p>
            <h1>The rate sheet for every site you run.</h1>
            <p>
              One login for live supplier rates, saved suppliers and every quote you have requested.
            </p>
            <ul className="auth__points">
              <li><CheckIcon size={16} /> Compare 30+ quotes for the same grade</li>
              <li><CheckIcon size={16} /> Timestamped rates with 10-week history</li>
              <li><CheckIcon size={16} /> Verified suppliers across 12 cities</li>
            </ul>
          </div>
          <div className="auth__aside-foot">
            <TrendIcon size={17} />
            <span>Built for contractors, builders and material dealers across India.</span>
          </div>
        </div>
      </aside>

      <main className="auth__main">
        <div className="auth__card">
          <p className="eyebrow">Sign in</p>
          <h2>Welcome back</h2>
          <p className="auth__sub">Enter your details to open your BuildPrice workspace.</p>

          <form className="form-stack" onSubmit={submit} noValidate>
            {errors.form && <div className="alert alert--error" role="alert">{errors.form}</div>}
            {!errors.form && oauthError && <div className="alert alert--error" role="alert">{oauthError}</div>}

            <Field label="Email address" htmlFor="login-email" error={errors.email} required>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="you@company.in"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                required
              />
            </Field>

            <Field label="Password" htmlFor="login-password" error={errors.password} required>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="Your password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                required
              />
            </Field>

            <button type="submit" className="btn btn--primary btn--block btn--lg" disabled={saving}>
              {saving ? 'Signing in…' : 'Sign in'} {!saving && <ArrowRight size={17} />}
            </button>
          </form>

          <GoogleButton from={from} />

          <p className="auth__switch">
            New to BuildPrice?{' '}
            <Link to="/register" state={from ? { from } : undefined}>
              Create an account
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
