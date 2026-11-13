import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Field, Modal } from './ui';
import { unitLabel } from '../lib/format';

export default function InquiryModal({ open, onClose, supplier, material = null, onSent }) {
  const { user, isAuthenticated } = useAuth();
  const { success, error: toastError } = useToast();
  const [form, setForm] = useState({
    quantity: '',
    contactPhone: user?.phone || '',
    message: material
      ? `I would like a quote for ${material.name}. Please share your best delivered rate and availability.`
      : '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setErrors({});
      setForm((f) => ({
        ...f,
        contactPhone: f.contactPhone || user?.phone || '',
        message:
          f.message ||
          (material
            ? `I would like a quote for ${material.name}. Please share your best delivered rate and availability.`
            : ''),
      }));
    }
  }, [open, material, user]);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await post('/inquiries', {
        supplierId: supplier.id,
        materialId: material?.id || null,
        quantity: form.quantity ? Number(form.quantity) : undefined,
        message: form.message,
        contactPhone: form.contactPhone,
      });
      success(`Inquiry sent to ${supplier.companyName}. They usually reply within a day.`);
      onClose?.();
      onSent?.();
    } catch (err) {
      setErrors(err.details || {});
      toastError(err.message);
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
            <button type="submit" form="inquiry-form" className="btn btn--primary" disabled={saving}>
              {saving ? 'Sending…' : 'Send inquiry'}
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
        <form id="inquiry-form" className="form-stack" onSubmit={submit}>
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
