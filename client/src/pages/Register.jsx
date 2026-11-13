import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import Logo from '../components/Logo';
import { Field } from '../components/ui';
import { ArrowRight, BuildingIcon, CheckIcon, CompareIcon, StarIcon } from '../components/Icons';

const strength = (password) => {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return score;
};

export default function Register() {
  const { register, user } = useAuth();
  const { cities } = useAppData();
  const { success } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initialRole = params.get('role') === 'supplier' ? 'supplier' : 'contractor';

  const [role, setRole] = useState(initialRole);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    city: '',
    companyName: '',
    gstin: '',
    terms: false,
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) navigate(user.role === 'supplier' ? '/supplier' : '/dashboard', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    if (!form.terms) {
      setErrors({ terms: 'Please accept the terms to continue' });
      return;
    }
    setSaving(true);
    try {
      const created = await register({
        name: form.name,
        email: form.email,
        password: form.password,
        role,
        phone: form.phone,
        city: form.city,
        companyName: form.companyName,
        gstin: role === 'supplier' ? form.gstin : '',
      });
      success(
        role === 'supplier'
          ? 'Supplier account created. Add your first material rate to go live.'
          : 'Account created. Start comparing rates.',
      );
      navigate(created.role === 'supplier' ? '/supplier' : '/dashboard', { replace: true });
    } catch (err) {
      setErrors({ ...(err.details || {}), form: err.message });
    } finally {
      setSaving(false);
    }
  };

  const pwScore = strength(form.password);

  return (
    <div className="auth auth--register">
      <aside className="auth__aside">
        <div className="auth__aside-inner">
          <Logo variant="light" />
          <div className="auth__pitch">
            <p className="eyebrow eyebrow--light">Join BuildPrice</p>
            <h1>{role === 'supplier' ? 'Put your yard on every builder’s shortlist.' : 'Stop calling ten dealers for one rate.'}</h1>
            <p>
              {role === 'supplier'
                ? 'Publish your catalogue, update rates in seconds and receive structured inquiries instead of missed calls.'
                : 'Compare verified local rates, save trusted suppliers and keep every quote in one place.'}
            </p>
            <ul className="auth__points">
              {(role === 'supplier'
                ? [
                    'Free verified supplier listing',
                    'Catalogue and stock management',
                    'Inquiry inbox with response tracking',
                  ]
                : [
                    'Live rates from verified suppliers',
                    'Save suppliers and revisit their catalogue',
                    'Track price movement before you commit',
                  ]
              ).map((point) => (
                <li key={point}>
                  <CheckIcon size={16} /> {point}
                </li>
              ))}
            </ul>
          </div>
          <div className="auth__aside-foot">
            <StarIcon size={17} filled />
            <span>72 suppliers · 1,050 live rates · 12 cities</span>
          </div>
        </div>
      </aside>

      <main className="auth__main">
        <div className="auth__card auth__card--wide">
          <p className="eyebrow">Create account</p>
          <h2>Start with your role</h2>

          <div className="role-switch" role="tablist" aria-label="Account type">
            <button
              type="button"
              role="tab"
              aria-selected={role === 'contractor'}
              className={role === 'contractor' ? 'is-active' : ''}
              onClick={() => setRole('contractor')}
            >
              <CompareIcon size={18} />
              <span>
                <strong>Contractor / Builder</strong>
                <small>Compare rates and request quotes</small>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'supplier'}
              className={role === 'supplier' ? 'is-active' : ''}
              onClick={() => setRole('supplier')}
            >
              <BuildingIcon size={18} />
              <span>
                <strong>Supplier / Dealer</strong>
                <small>List your catalogue and receive inquiries</small>
              </span>
            </button>
          </div>

          <form className="form-stack" onSubmit={submit} noValidate>
            {errors.form && <div className="alert alert--error">{errors.form}</div>}

            <div className="grid-2">
              <Field label="Full name" htmlFor="reg-name" error={errors.name} required>
                <input
                  id="reg-name"
                  autoComplete="name"
                  placeholder="Ravi Kumar"
                  value={form.name}
                  onChange={set('name')}
                  required
                />
              </Field>
              <Field label="Phone number" htmlFor="reg-phone" error={errors.phone}>
                <input
                  id="reg-phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+91 98765 43210"
                  value={form.phone}
                  onChange={set('phone')}
                />
              </Field>
            </div>

            <Field label="Email address" htmlFor="reg-email" error={errors.email} required>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                placeholder="you@company.in"
                value={form.email}
                onChange={set('email')}
                required
              />
            </Field>

            <div className="grid-2">
              <Field label={role === 'supplier' ? 'Business name' : 'Company (optional)'} htmlFor="reg-company" error={errors.companyName}>
                <input
                  id="reg-company"
                  autoComplete="organization"
                  placeholder={role === 'supplier' ? 'Sri Balaji Building Materials' : 'RK Constructions'}
                  value={form.companyName}
                  onChange={set('companyName')}
                />
              </Field>
              <Field label="City" htmlFor="reg-city" error={errors.city} required>
                <select id="reg-city" value={form.city} onChange={set('city')} required>
                  <option value="">Select your city</option>
                  {cities.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.city}, {c.state}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {role === 'supplier' && (
              <Field
                label="GSTIN"
                htmlFor="reg-gstin"
                error={errors.gstin}
                hint="Required for verification. You can add it later from your studio."
              >
                <input
                  id="reg-gstin"
                  placeholder="29ABCDE1234F1Z5"
                  value={form.gstin}
                  onChange={set('gstin')}
                  maxLength={20}
                />
              </Field>
            )}

            <Field
              label="Password"
              htmlFor="reg-password"
              error={errors.password}
              hint="At least 8 characters, with a letter and a number."
              required
            >
              <input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                placeholder="Create a strong password"
                value={form.password}
                onChange={set('password')}
                required
              />
              {form.password && (
                <div className="pw-meter" aria-hidden="true">
                  {[1, 2, 3, 4].map((i) => (
                    <span key={i} className={i <= pwScore ? 'is-on' : ''} data-score={pwScore} />
                  ))}
                </div>
              )}
            </Field>

            <label className={`checkbox${errors.terms ? ' is-error' : ''}`}>
              <input type="checkbox" checked={form.terms} onChange={set('terms')} />
              <span>
                I agree to the platform terms and understand that supplier rates are indicative until
                confirmed on an invoice.
              </span>
            </label>
            {errors.terms && <p className="field__error">{errors.terms}</p>}

            <button type="submit" className="btn btn--primary btn--block btn--lg" disabled={saving}>
              {saving ? 'Creating account…' : role === 'supplier' ? 'Create supplier account' : 'Create account'}
              {!saving && <ArrowRight size={17} />}
            </button>
          </form>

          <p className="auth__switch">
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
