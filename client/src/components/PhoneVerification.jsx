import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { phoneApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Badge, Field } from './ui';
import { CheckIcon, PhoneIcon, ShieldIcon } from './Icons';
import { classNames } from '../lib/format';
import { DEFAULT_COUNTRY, PHONE_COUNTRIES, normalizeE164 } from '../lib/phone';

const CODE_LENGTH = 6;

function formatVerifiedAt(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Phone verification (Twilio Verify SMS OTP).
 *
 * One component drives every entry point — the Account panel, the post-signup
 * step and the request-a-quote modal. It only ever *displays* the verification
 * state the server reports; the verified/unverified decision is made from the
 * `phone_verified_at` timestamp the API returns, never from local state. The
 * OTP itself is handled entirely by Twilio and never reaches the browser.
 *
 * `variant="panel"` wraps the content in the standard `.panel` card; `inline`
 * drops the card so it can sit inside another surface (a modal or auth card).
 */
export default function PhoneVerification({
  value = '',
  verified = false,
  verifiedAt = null,
  variant = 'panel',
  title = 'Phone verification',
  description = 'Verify your mobile number so suppliers know your inquiries are genuine.',
  onVerified,
  className,
}) {
  const { setUser } = useAuth();
  const countryId = useId();
  const phoneId = useId();
  const codeId = useId();

  const [dial, setDial] = useState(DEFAULT_COUNTRY.dial);
  const [phone, setPhone] = useState(value || '');
  const [code, setCode] = useState('');
  // enter -> verify -> done
  const [stage, setStage] = useState(verified ? 'done' : 'enter');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [resendIn, setResendIn] = useState(0);

  // Mirror the account's number into the field until the person starts typing.
  useEffect(() => {
    if (stage === 'enter' && value) setPhone(value);
  }, [value, stage]);

  // Follow the authoritative server state when it changes (e.g. after refresh).
  useEffect(() => {
    setStage((current) => {
      if (verified) return 'done';
      return current === 'done' ? 'enter' : current;
    });
  }, [verified]);

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const id = setInterval(() => setResendIn((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => clearInterval(id);
  }, [resendIn]);

  const e164 = useMemo(() => normalizeE164(phone, dial), [phone, dial]);
  const displayNumber = value || e164 || phone;

  const send = useCallback(async () => {
    setErrors({});
    setNotice('');
    if (!e164) {
      setErrors({ phone: 'Enter a valid mobile number for the selected country.' });
      return;
    }
    setSending(true);
    try {
      const data = await phoneApi.sendOtp({ phone: e164, countryCode: dial });
      setStage('verify');
      setCode('');
      const cooldown = Number(data?.resendAfterSeconds);
      setResendIn(Number.isFinite(cooldown) && cooldown > 0 ? cooldown : 30);
      setNotice(`We sent a ${CODE_LENGTH}-digit code to ${data?.phone || e164}.`);
    } catch (err) {
      setErrors({ ...(err.details || {}), form: err.message });
    } finally {
      setSending(false);
    }
  }, [dial, e164]);

  const verify = useCallback(async () => {
    setErrors({});
    if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) {
      setErrors({ code: `Enter the ${CODE_LENGTH}-digit code from the SMS` });
      return;
    }
    setVerifying(true);
    try {
      const data = await phoneApi.verifyOtp({ phone: e164, countryCode: dial, code });
      // The verify response is the server's authoritative confirmation. Merge
      // it into the session user immediately instead of relying on a follow-up
      // /me request; a transient refresh failure must not hide a successful
      // verification or leave the inquiry gate closed until a reload.
      setUser((current) =>
        current
          ? {
              ...current,
              phone: data?.phone || e164,
              phoneVerified: true,
              phoneVerifiedAt: data?.phoneVerifiedAt ?? current.phoneVerifiedAt,
            }
          : current,
      );
      setStage('done');
      setNotice('');
      onVerified?.(data);
    } catch (err) {
      setErrors({ ...(err.details || {}), form: err.message });
    } finally {
      setVerifying(false);
    }
  }, [code, dial, e164, onVerified, setUser]);

  const changeNumber = useCallback(() => {
    setStage('enter');
    setCode('');
    setErrors({});
    setNotice('');
    setResendIn(0);
    setPhone(value || '');
  }, [value]);

  const showSuccess = stage === 'done' && verified;

  const body = showSuccess ? (
    <div className="phone-verify__success">
      <div className="phone-verify__success-main">
        <span className="phone-verify__success-icon" aria-hidden="true">
          <ShieldIcon size={22} filled />
        </span>
        <div>
          <strong>Phone verified</strong>
          <span>{displayNumber}</span>
          {formatVerifiedAt(verifiedAt) && <small>Verified on {formatVerifiedAt(verifiedAt)}</small>}
        </div>
      </div>
      <button type="button" className="btn btn--ghost btn--sm" onClick={changeNumber}>
        Change number
      </button>
    </div>
  ) : (
    <div className="phone-verify__form">
      {errors.form && (
        <div className="alert alert--error" role="alert">
          {errors.form}
        </div>
      )}
      {notice && !errors.form && (
        <div className="phone-verify__notice" role="status">
          <CheckIcon size={14} /> {notice}
        </div>
      )}

      <div className="phone-verify__row">
        <Field label="Country" htmlFor={countryId} className="phone-verify__country">
          <select
            id={countryId}
            value={dial}
            onChange={(e) => setDial(e.target.value)}
            disabled={stage === 'verify'}
          >
            {PHONE_COUNTRIES.map((c) => (
              <option key={c.code} value={c.dial}>
                {c.name} ({c.dial})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mobile number" htmlFor={phoneId} error={errors.phone} className="phone-verify__number">
          <input
            id={phoneId}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="98765 43210"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={stage === 'verify'}
          />
        </Field>
      </div>

      {stage === 'enter' ? (
        <div className="phone-verify__actions">
          <button type="button" className="btn btn--primary" onClick={send} disabled={sending}>
            {sending ? 'Sending…' : 'Send OTP'}
          </button>
          <span className="phone-verify__hint">We&apos;ll text a {CODE_LENGTH}-digit code. Standard SMS rates apply.</span>
        </div>
      ) : (
        <>
          <Field
            label={`Enter the ${CODE_LENGTH}-digit code`}
            htmlFor={codeId}
            error={errors.code}
            hint={e164 ? `Sent to ${e164}` : undefined}
          >
            <input
              id={codeId}
              className="phone-verify__code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={CODE_LENGTH}
              placeholder="••••••"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  verify();
                }
              }}
            />
          </Field>

          <div className="phone-verify__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={verify}
              disabled={verifying || code.length !== CODE_LENGTH}
            >
              {verifying ? 'Verifying…' : 'Verify'}
            </button>
            <button type="button" className="btn btn--ghost" onClick={send} disabled={sending || resendIn > 0}>
              {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
            </button>
            <button
              type="button"
              className="text-link phone-verify__change"
              onClick={changeNumber}
              disabled={verifying}
            >
              Use a different number
            </button>
          </div>
        </>
      )}
    </div>
  );

  const head = (
    <header className="phone-verify__head">
      <span className="phone-verify__icon" aria-hidden="true">
        <PhoneIcon size={18} />
      </span>
      <div className="phone-verify__titles">
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      {showSuccess && (
        <Badge tone="green" className="phone-verify__badge">
          <CheckIcon size={12} /> Verified
        </Badge>
      )}
    </header>
  );

  if (variant === 'inline') {
    return (
      <div className={classNames('phone-verify', 'phone-verify--inline', className)}>
        {head}
        {body}
      </div>
    );
  }

  return (
    <section className={classNames('panel', 'phone-verify', className)}>
      {head}
      {body}
    </section>
  );
}
