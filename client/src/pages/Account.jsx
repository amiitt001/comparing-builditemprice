import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../api';
import { useAuth } from '../context/AuthContext';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import { Avatar, Badge, Field } from '../components/ui';
import PhoneVerification from '../components/PhoneVerification';
import {
  ArrowRight,
  BookmarkIcon,
  BuildingIcon,
  CheckIcon,
  MailIcon,
  ShieldIcon,
  UserIcon,
} from '../components/Icons';
import { formatDate, formatNumber, roleLabel } from '../lib/format';

const homeFor = (role) => (role === 'admin' ? '/admin' : role === 'supplier' ? '/supplier' : '/dashboard');

export default function Account() {
  const { user, refresh } = useAuth();
  const { cities } = useAppData();
  const { success, error: toastError } = useToast();

  const [profile, setProfile] = useState({ name: '', phone: '', city: '', companyName: '' });
  const [profileErrors, setProfileErrors] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);

  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (!user) return;
    setProfile({
      name: user.name || '',
      phone: user.phone || '',
      city: user.city || '',
      companyName: user.companyName || '',
    });
  }, [user]);

  const saveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileErrors({});
    try {
      await authApi.updateProfile(profile);
      await refresh();
      success('Account details updated.');
    } catch (err) {
      setProfileErrors({ ...(err.details || {}), form: err.message });
      toastError(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    if (passwords.newPassword !== passwords.confirm) {
      setPasswordErrors({ confirm: 'Passwords do not match' });
      return;
    }
    setSavingPassword(true);
    setPasswordErrors({});
    try {
      await authApi.changePassword({
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      await refresh();
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' });
      success('Password changed. Use the new password next time you sign in.');
    } catch (err) {
      setPasswordErrors({ ...(err.details || {}), form: err.message });
      toastError(err.message);
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="page account-page">
      <div className="page-head">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <span className="is-current">Account settings</span>
          </nav>
          <div className="page-head__row">
            <div>
              <p className="eyebrow">Your BuildPrice account</p>
              <h1>Account settings</h1>
              <p>Keep your contact details current so suppliers and contractors can reach you.</p>
            </div>
            <div className="page-head__tools">
              <Link to={homeFor(user?.role)} className="btn btn--primary btn--sm">
                Back to {user?.role === 'supplier' ? 'studio' : user?.role === 'admin' ? 'admin panel' : 'dashboard'}
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="container">
        {user?.mustChangePassword && (
          <div className="alert alert--error" role="alert">
            Your administrator account is using a one-time password. Change it below before
            accessing the admin panel.
          </div>
        )}
        {user && !user.mustChangePassword && (!user.city || !user.phone) && (
          <div className="alert alert--info" role="status">
            Complete your profile: {!user.city ? 'select your city' : ''}
            {!user.city && !user.phone ? ' and ' : ''}
            {!user.phone ? 'add and verify your mobile number' : ''} so suppliers can quote for your site.
          </div>
        )}
      </div>

      <div className="container page account-layout">
        <aside className="account-side">
          <div className="account-card">
            <Avatar name={user?.name} size={64} />
            <h2>{user?.name}</h2>
            <p>{user?.email}</p>
            <Badge tone={user?.role === 'admin' ? 'amber' : user?.role === 'supplier' ? 'ink' : 'green'} dot>
              {roleLabel[user?.role] || 'Member'}
            </Badge>
            <div className="account-card__stats">
              <div>
                <strong>{formatNumber(user?.bookmarks || 0)}</strong>
                <span>Saved suppliers</span>
              </div>
              <div>
                <strong>{formatNumber(user?.openInquiries || 0)}</strong>
                <span>Open inquiries</span>
              </div>
            </div>
            <div className="account-card__meta">
              <span>Member since {formatDate(user?.createdAt, { month: 'long', year: 'numeric' })}</span>
              <span className="account-card__status">
                <CheckIcon size={13} /> Account {user?.status || 'active'}
              </span>
            </div>
          </div>

          <div className="side-card side-card--soft">
            <ShieldIcon size={20} />
            <h3>Security</h3>
            <p>
              BuildPrice uses scrypt password hashing and signed session tokens. Use a unique password
              you do not reuse on other sites.
            </p>
          </div>

          {user?.role === 'supplier' && (
            <div className="side-card side-card--cta">
              <BuildingIcon size={20} />
              <h3>Business profile</h3>
              <p>Your public catalogue, verification details and delivery radius live in the supplier studio.</p>
              <Link to="/supplier" className="btn btn--primary btn--block btn--sm">
                Open supplier studio
              </Link>
            </div>
          )}

          {user?.role === 'contractor' && (
            <div className="side-card side-card--cta">
              <BookmarkIcon size={20} />
              <h3>Saved suppliers</h3>
              <p>Your shortlist, quote threads and price movements are on the contractor dashboard.</p>
              <Link to="/dashboard" className="btn btn--primary btn--block btn--sm">
                Open dashboard
              </Link>
            </div>
          )}
        </aside>

        <div className="account-main">
          <form className="panel form-stack" onSubmit={saveProfile}>
            <div className="panel__head">
              <div>
                <h2>Personal details</h2>
                <p className="muted">Used on inquiries and your public profile</p>
              </div>
              <UserIcon size={18} />
            </div>

            {profileErrors.form && <div className="alert alert--error" role="alert">{profileErrors.form}</div>}

            <div className="grid-2">
              <Field label="Full name" htmlFor="ac-name" error={profileErrors.name} required>
                <input
                  id="ac-name"
                  autoComplete="name"
                  value={profile.name}
                  onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </Field>
              <Field label="Phone number" htmlFor="ac-phone" error={profileErrors.phone} hint="Changing this clears any existing verification — confirm the new number below.">
                <input
                  id="ac-phone"
                  type="tel"
                  autoComplete="tel"
                  value={profile.phone}
                  onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))}
                />
              </Field>
            </div>

            <div className="grid-2">
              <Field label="City" htmlFor="ac-city" error={profileErrors.city}>
                <select
                  id="ac-city"
                  value={profile.city}
                  onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                >
                  <option value="">Select your city</option>
                  {cities.map((c) => (
                    <option key={c.city} value={c.city}>{c.city}, {c.state}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Company / firm"
                htmlFor="ac-company"
                error={profileErrors.companyName}
                hint={user?.role === 'supplier' ? 'Change your public business name in the supplier studio.' : 'Optional'}
              >
                <input
                  id="ac-company"
                  autoComplete="organization"
                  value={profile.companyName}
                  onChange={(e) => setProfile((p) => ({ ...p, companyName: e.target.value }))}
                  disabled={user?.role === 'supplier'}
                />
              </Field>
            </div>

            <Field label="Email address" htmlFor="ac-email" hint="Email is your sign-in identity and cannot be changed here.">
              <input id="ac-email" type="email" value={user?.email || ''} readOnly disabled />
            </Field>

            <div className="form-actions">
              <button type="submit" className="btn btn--primary" disabled={savingProfile}>
                {savingProfile ? 'Saving…' : 'Save details'}
              </button>
            </div>
          </form>

          <PhoneVerification
            value={user?.phone || ''}
            verified={Boolean(user?.phoneVerified)}
            verifiedAt={user?.phoneVerifiedAt}
          />

          <form className="panel form-stack" onSubmit={savePassword}>
            <div className="panel__head">
              <div>
                <h2>Change password</h2>
                <p className="muted">At least 8 characters, with a letter and a number</p>
              </div>
              <ShieldIcon size={18} />
            </div>

            {user?.hasPassword === false ? (
              <p className="form-note">
                This account signs in with Google and does not have a local password. Use Continue with Google on the sign-in page.
              </p>
            ) : (
              <>
                {passwordErrors.form && <div className="alert alert--error" role="alert">{passwordErrors.form}</div>}

                <Field label="Current password" htmlFor="ac-current" error={passwordErrors.currentPassword} required>
                  <input
                    id="ac-current"
                    type="password"
                    autoComplete="current-password"
                    value={passwords.currentPassword}
                    onChange={(e) => setPasswords((p) => ({ ...p, currentPassword: e.target.value }))}
                    required
                  />
                </Field>

                <div className="grid-2">
                  <Field
                    label="New password"
                    htmlFor="ac-new"
                    error={passwordErrors.newPassword}
                    hint="Use a mix of letters, numbers and symbols."
                    required
                  >
                    <input
                      id="ac-new"
                      type="password"
                      autoComplete="new-password"
                      value={passwords.newPassword}
                      onChange={(e) => setPasswords((p) => ({ ...p, newPassword: e.target.value }))}
                      required
                    />
                  </Field>
                  <Field label="Confirm new password" htmlFor="ac-confirm" error={passwordErrors.confirm} required>
                    <input
                      id="ac-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={passwords.confirm}
                      onChange={(e) => setPasswords((p) => ({ ...p, confirm: e.target.value }))}
                      required
                    />
                  </Field>
                </div>

                <div className="form-actions">
                  <button type="submit" className="btn btn--secondary" disabled={savingPassword}>
                    {savingPassword ? 'Updating…' : 'Update password'}
                  </button>
                </div>
                <p className="form-note">
                  Signed up with Google without setting a password? You can continue signing in with Google.
                </p>
              </>
            )}
          </form>

          <div className="panel account-help">
            <MailIcon size={20} />
            <div>
              <h3>Need help with your account?</h3>
              <p>
                Write to <a href="mailto:support@buildprice.in">support@buildprice.in</a> with your
                registered email. For supplier verification, include your GSTIN.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
