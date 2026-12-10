import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import Logo from '../components/Logo';
import GoogleButton, { googleErrorMessage } from '../components/GoogleButton';
import PhoneVerification from '../components/PhoneVerification';
import { Field } from '../components/ui';
import { ArrowRight, BuildingIcon, CheckIcon, CompareIcon, StarIcon } from '../components/Icons';
import { isValidE164, normalizeE164 } from '../lib/phone';

const strength = (password) => {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return score;
};

const homeFor = (role) =>
  role === 'admin' ? '/admin' : role === 'supplier' ? '/supplier' : '/dashboard';

export default function Register() {
  const { register, user } = useAuth();
  const { cities, citiesLoading, citiesError, reloadCities } = useAppData();
  const { success } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const from = location.state?.from;
  const oauthError = googleErrorMessage(params.get('error'));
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
  // After the account is created we offer to verify the mobile number entered
  // during signup, before sending the person to their dashboard. The OTP
  // endpoints require a session, so this is the earliest point it can happen.
  const [verifyStep, setVerifyStep] = useState(null);
  // Set the moment a submit begins so the "already signed in" redirect below can
  // never fire between `register()` setting the user and this component deciding
  // whether to show the verification step. Without it, React batching could send
  // a brand-new user straight to the dashboard and skip verification.
  const redirectBlocked = useRef(false);

  useEffect(() => {
    if (user && !redirectBlocked.current) navigate(from || homeFor(user.role), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const found = {};
    if (!form.name.trim()) found.name = 'Enter your full name';
    if (!form.email.trim()) found.email = 'Enter your email address';
    if (form.phone && !isValidE164(form.phone)) {
      found.phone = 'Enter a valid phone number with country code';
    }
    if (!form.city) found.city = 'Select your city';
    else if (!cities.some((c) => c.city.toLowerCase() === form.city.toLowerCase())) {
      found.city = 'Choose a city from the list';
    }
    if (
      form.password.length < 8 ||
      !/[A-Za-z]/.test(form.password) ||
      !/[0-9]/.test(form.password)
    ) {
      found.password = 'At least 8 characters, with a letter and a number';
    }
    if (role === 'supplier' && form.gstin.length > 20) {
      found.gstin = 'GSTIN must be 20 characters or fewer';
    }
    if (!form.terms) found.terms = 'Please accept the terms to continue';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    redirectBlocked.current = true; // this handler owns navigation from here on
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
      // If a valid mobile number was entered, hold the redirect and offer to
      // verify it. Otherwise go straight to the role home.
      if (form.phone && isValidE164(form.phone)) {
        setVerifyStep({ phone: normalizeE164(form.phone), role: created.role });
        return;
      }
      navigate(from || homeFor(created.role), { replace: true });
    } catch (err) {
      redirectBlocked.current = false;
      setErrors({ ...(err.details || {}), form: err.message });
    } finally {
      setSaving(false);
    }
  };

  const finishVerify = () => {
    const nextRole = verifyStep?.role || user?.role || 'contractor';
    setVerifyStep(null);
    navigate(from || homeFor(nextRole), { replace: true });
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
        {verifyStep ? (
          <div className="auth__card auth__card--wide">
            <p className="eyebrow">One last step</p>
            <h2>Verify your mobile number</h2>
            <p className="auth__verify-lead">
              We&apos;ll text a 6-digit code to <strong>{verifyStep.phone}</strong>. Verifying now
              means suppliers know your inquiries are genuine — you can also do this later from your
              account settings.
            </p>
            <PhoneVerification
              variant="inline"
              value={verifyStep.phone}
              verified={false}
              title="Confirm your number"
              description="Enter the code from the SMS to finish setting up your account."
              onVerified={finishVerify}
            />
            <button type="button" className="btn btn--ghost btn--block" onClick={finishVerify}>
              Skip for now
            </button>
          </div>
        ) : (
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
            {errors.form && <div className="alert alert--error" role="alert">{errors.form}</div>}
            {!errors.form && oauthError && <div className="alert alert--error" role="alert">{oauthError}</div>}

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
                <select
                  id="reg-city"
                  value={form.city}
                  onChange={set('city')}
                  disabled={citiesLoading || Boolean(citiesError) || !cities.length}
                  required
                >
                  <option value="">
                    {citiesLoading
                      ? 'Loading cities…'
                      : citiesError
                        ? 'Cities unavailable'
                        : cities.length
                          ? 'Select your city'
                          : 'No cities available'}
                  </option>
                  {cities.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.city}, {c.state}
                    </option>
                  ))}
                </select>
                {citiesError && (
                  <div className="field__error">
                    Could not load cities. {citiesError.message}{' '}
                    <button type="button" className="btn btn--ghost btn--sm" onClick={reloadCities}>
                      Retry
                    </button>
                  </div>
                )}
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

            <button
              type="submit"
              className="btn btn--primary btn--block btn--lg"
              disabled={saving || citiesLoading || Boolean(citiesError) || !cities.length}
            >
              {saving ? 'Creating account…' : role === 'supplier' ? 'Create supplier account' : 'Create account'}
              {!saving && <ArrowRight size={17} />}
            </button>
          </form>

          <GoogleButton
            label="Sign up with Google"
            from={from}
            note={
              role === 'supplier'
                ? 'Google sign-up creates a contractor account. To register a supplier business, complete the form above.'
                : ''
            }
          />

          <p className="auth__switch">
            Already have an account?{' '}
            <Link to="/login" state={from ? { from } : undefined}>
              Sign in
            </Link>
          </p>
        </div>
        )}
      </main>
    </div>
  );
}
