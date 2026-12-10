import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Field, Modal } from './ui';
import PhoneVerification from './PhoneVerification';
import { unitLabel } from '../lib/format';
import { isValidIndianMobile, normalizeIndianMobile } from '../lib/phone';

// Server field names that map to a visible input in this form.
const FIELD_KEYS = ['quantity', 'contactPhone', 'message'];
const PHONE_MESSAGE = 'Enter a valid 10-digit Indian mobile number, e.g. +91 98765 43210';

/**
 * Client-side mirror of the inquiry rules so obvious mistakes are caught before a
 * round-trip. The API re-validates everything, so this is purely faster feedback.
 */
function validate(form) {
  const errors = {};

  const quantity = String(form.quantity ?? '').trim();
  if (quantity !== '') {
    const value = Number(quantity);
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      errors.quantity = 'Enter a whole number';
    } else if (value < 1) {
      errors.quantity = 'Quantity must be at least 1';
    } else if (value > 1_000_000) {
      errors.quantity = 'Quantity looks too large';
    }
  }

  const phone = String(form.contactPhone ?? '').trim();
  if (!phone) errors.contactPhone = 'Enter a contact phone number';
  else if (!isValidIndianMobile(phone)) errors.contactPhone = PHONE_MESSAGE;

  const message = String(form.message ?? '').trim();
  if (!message) errors.message = 'Add a message for the supplier';
  else if (message.length < 10) errors.message = 'Add a little more detail (at least 10 characters)';

  return errors;
}

/**
 * Turn an API error into field errors. Anything the form cannot attach to a
 * visible input (for example a stale `supplierId`) becomes a form-level alert,
 * so the user never sees a vague "check the highlighted fields" with nothing
 * highlighted.
 */
function mapServerErrors(err) {
  const details = err?.details || {};
  const next = {};
  let formError = '';

  for (const [key, message] of Object.entries(details)) {
    if (FIELD_KEYS.includes(key)) next[key] = message;
    else formError = formError || message;
  }

  if (!Object.keys(next).length && !formError) {
    formError = err?.message || 'Could not send your inquiry. Please try again.';
  }
  if (formError) next.form = formError;
  return next;
}

export default function InquiryModal({ open, onClose, supplier, material = null, onSent }) {
  const { user, isAuthenticated, refresh } = useAuth();
  const { success } = useToast();
  const [form, setForm] = useState({
    quantity: '',
    contactPhone: user?.phone || '',
    message: material
      ? `I would like a quote for ${material.name}. Please share your best delivered rate and availability.`
      : '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // The supplier may arrive as a supplier record (`id`) or an offer (`supplierId`),
  // so accept either shape instead of silently dropping the id.
  const supplierId = supplier?.id ?? supplier?.supplierId ?? null;

  // `user.phoneVerified` is the account's `phone_verified_at` as reported by the
  // server (/me). The API independently re-checks it on POST /inquiries, so this
  // flag only drives the UI: an unverified account cannot even attempt a send.
  const accountVerified = Boolean(user?.phoneVerified);

  const contextKey = `${supplierId ?? ''}:${material?.id ?? ''}`;
  const lastContext = useRef(null);

  useEffect(() => {
    if (!open) {
      lastContext.current = null;
      return;
    }
    setErrors({});
    const contextChanged = lastContext.current !== contextKey;
    lastContext.current = contextKey;
    setForm((f) => ({
      quantity: contextChanged ? '' : f.quantity,
      contactPhone: f.contactPhone || user?.phone || '',
      message: contextChanged
        ? material
          ? `I would like a quote for ${material.name}. Please share your best delivered rate and availability.`
          : ''
        : f.message,
    }));
  }, [open, contextKey, material, user]);

  const update = (key) => (e) => {
    const { value } = e.target;
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((prev) => {
      if (!prev[key] && !prev.form) return prev;
      const next = { ...prev };
      delete next[key];
      delete next.form;
      return next;
    });
  };

  const submit = async (e) => {
    e.preventDefault();

    if (!accountVerified) {
      setErrors({ form: 'Verify your phone number before sending this inquiry.' });
      return;
    }

    if (!supplierId) {
      setErrors({ form: 'This quote request is missing a supplier. Please close and reopen the form.' });
      return;
    }

    const clientErrors = validate(form);
    if (Object.keys(clientErrors).length) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const quantity = String(form.quantity ?? '').trim();
      await post('/inquiries', {
        supplierId,
        materialId: material?.id ?? null,
        quantity: quantity === '' ? undefined : Number(quantity),
        message: form.message.trim(),
        contactPhone: normalizeIndianMobile(form.contactPhone),
      });
      success(`Inquiry sent to ${supplier.companyName}. They usually reply within a day.`);
      onClose?.();
      onSent?.();
    } catch (err) {
      // The API is the authority on verification. If it rejects with the phone
      // gate, re-sync from /me so the OTP panel appears even if our flag was stale.
      if (err?.status === 403 && err.details?.phone) {
        await refresh?.();
        setErrors({ form: err.message || 'Verify your phone number before sending this inquiry.' });
      } else {
        setErrors(mapServerErrors(err));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="Request a quote"
      title={`Contact ${supplier?.companyName || 'supplier'}`}
      footer={
        isAuthenticated ? (
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              form="inquiry-form"
              className="btn btn--primary"
              disabled={saving || !accountVerified}
            >
              {saving ? 'Sending…' : accountVerified ? 'Send inquiry' : 'Verify phone to send'}
            </button>
          </div>
        ) : (
          <div className="modal__actions">
            <Link to="/login" className="btn btn--primary">
              Sign in to send
            </Link>
          </div>
        )
      }
    >
      {!isAuthenticated ? (
        <div className="inquiry-guest">
          <p>
            Create a free contractor account to send inquiries, save suppliers and keep a history of
            every quote you request.
          </p>
          <Link to="/register" className="text-link">
            Create an account →
          </Link>
        </div>
      ) : (
        <form id="inquiry-form" className="form-stack" onSubmit={submit} noValidate>
          {errors.form && (
            <div className="alert alert--error" role="alert">
              {errors.form}
            </div>
          )}

          <div className="inquiry-context">
            <div>
              <span>Supplier</span>
              <strong>{supplier.companyName}</strong>
              <small>
                {supplier.city}
                {supplier.verified ? ' · Verified' : ''}
              </small>
            </div>
            {material && (
              <div>
                <span>Material</span>
                <strong>{material.name}</strong>
                <small>Quoted per {unitLabel(material.unit)}</small>
              </div>
            )}
          </div>

          <div className="grid-2">
            <Field label="Quantity required" htmlFor="inq-qty" error={errors.quantity} hint="Optional, in units">
              <input
                id="inq-qty"
                type="number"
                min="1"
                inputMode="numeric"
                placeholder={material ? `e.g. 100 ${unitLabel(material.unit)}s` : 'e.g. 100'}
                value={form.quantity}
                onChange={update('quantity')}
              />
            </Field>
            <Field label="Contact phone" htmlFor="inq-phone" error={errors.contactPhone} required>
              <input
                id="inq-phone"
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={form.contactPhone}
                onChange={update('contactPhone')}
                data-autofocus
              />
            </Field>
          </div>

          <div className="inquiry-verify">
            {accountVerified ? (
              <PhoneVerification
                variant="inline"
                value={user.phone}
                verified
                verifiedAt={user.phoneVerifiedAt}
              />
            ) : (
              <PhoneVerification
                variant="inline"
                value={form.contactPhone}
                verified={false}
                title="Verify your phone to send"
                description="Confirm your number with the one-time code we text you. Inquiries can only be sent from a verified account."
                onVerified={(data) => {
                  setForm((f) => ({ ...f, contactPhone: data?.phone || f.contactPhone }));
                }}
              />
            )}
            {!accountVerified && (
              <p className="form-note inquiry-verify__required">
                Your quantity, message and contact number stay exactly as they are while you verify.
              </p>
            )}
          </div>

          <Field
            label="Message"
            htmlFor="inq-message"
            error={errors.message}
            hint="Mention site location, delivery timeline and any grade requirements."
            required
          >
            <textarea
              id="inq-message"
              rows="5"
              value={form.message}
              onChange={update('message')}
              placeholder="Tell the supplier what you need…"
            />
          </Field>

          <p className="form-note">
            Your name, company and phone number are shared with this supplier so they can respond.
          </p>
        </form>
      )}
    </Modal>
  );
}
