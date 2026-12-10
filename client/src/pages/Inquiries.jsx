import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { patch } from '../api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Avatar,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  Modal,
  StatCard,
  Tabs,
} from '../components/ui';
import {
  ArrowRight,
  BoxIcon,
  CheckIcon,
  MailIcon,
  PhoneIcon,
  PinIcon,
  SearchIcon,
  ShieldIcon,
} from '../components/Icons';
import { formatDateTime, formatNumber, timeAgo, unitLabel } from '../lib/format';

const STATUS = {
  open: { tone: 'amber', label: 'Awaiting reply' },
  responded: { tone: 'green', label: 'Responded' },
  closed: { tone: 'neutral', label: 'Closed' },
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Awaiting reply' },
  { id: 'responded', label: 'Responded' },
  { id: 'closed', label: 'Closed' },
];

export default function Inquiries() {
  const { user } = useAuth();
  const { success, error: toastError } = useToast();

  const isSupplier = user?.role === 'supplier';
  const isAdmin = user?.role === 'admin';

  const [box, setBox] = useState(isSupplier ? 'received' : isAdmin ? 'all' : 'sent');
  const [status, setStatus] = useState('all');
  const [term, setTerm] = useState('');
  const [replying, setReplying] = useState(null);
  const [reply, setReply] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const path = box === 'sent' && isSupplier ? '/inquiries?box=sent' : '/inquiries';
  const { data, loading, error, refetch, setData } = useApi(path, { deps: [box] });

  const items = data || [];

  const tabs = useMemo(() => {
    if (isAdmin) return [{ id: 'all', label: 'All inquiries', count: items.length }];
    if (isSupplier) {
      return [
        { id: 'received', label: 'Received', count: items.filter((i) => i.status === 'open').length },
        { id: 'sent', label: 'Sent', count: box === 'sent' ? items.length : undefined },
      ];
    }
    return [{ id: 'sent', label: 'My inquiries', count: items.length }];
  }, [isAdmin, isSupplier, items, box]);

  const counts = useMemo(
    () => ({
      all: items.length,
      open: items.filter((i) => i.status === 'open').length,
      responded: items.filter((i) => i.status === 'responded').length,
      closed: items.filter((i) => i.status === 'closed').length,
    }),
    [items],
  );

  const visible = useMemo(() => {
    const q = term.trim().toLowerCase();
    return items.filter((i) => {
      if (status !== 'all' && i.status !== status) return false;
      if (!q) return true;
      return [i.material?.name, i.supplier?.companyName, i.contractor?.name, i.contractor?.companyName, i.message]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [items, status, term]);

  const updateLocal = (id, changes) => setData(items.map((i) => (i.id === id ? { ...i, ...changes } : i)));

  const openReply = (inquiry) => {
    setReplying(inquiry);
    setReply(inquiry.response || '');
  };

  const submitReply = async (e) => {
    e.preventDefault();
    if (!replying) return;
    setSaving(true);
    try {
      const result = await patch(`/inquiries/${replying.id}/respond`, { response: reply });
      updateLocal(replying.id, {
        status: result.inquiry.status,
        response: result.inquiry.response,
        respondedAt: result.inquiry.respondedAt,
      });
      success(`Reply sent to ${replying.contractor?.name || 'the contractor'}.`);
      setReplying(null);
      setReply('');
    } catch (err) {
      toastError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const closeInquiry = async (inquiry) => {
    if (!window.confirm('Close this inquiry? The conversation stays in your history.')) return;
    setBusyId(inquiry.id);
    try {
      const result = await patch(`/inquiries/${inquiry.id}/close`);
      updateLocal(inquiry.id, { status: result.inquiry.status });
      success('Inquiry closed.');
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const heading = isAdmin ? 'Inquiry desk' : isSupplier ? 'Inquiry inbox' : 'My inquiries';

  return (
    <div className="page inbox-page">
      <div className="page-head">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <span className="is-current">{heading}</span>
          </nav>
          <div className="page-head__row">
            <div>
              <p className="eyebrow">Quote requests</p>
              <h1>{heading}</h1>
              <p>
                {isSupplier
                  ? 'Every quote request sent to your business, with the contractor’s site details and contact number.'
                  : isAdmin
                    ? 'Every inquiry on the marketplace, so support can step in when a conversation stalls.'
                    : 'Quotes you have requested from suppliers, with their responses in one thread.'}
              </p>
            </div>
            <div className="page-head__tools">
              <Link to="/materials" className="btn btn--primary btn--sm">
                <SearchIcon size={15} /> Find materials
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="container page">
        <div className="stat-grid stat-grid--four">
          <StatCard label="Total inquiries" value={formatNumber(counts.all)} hint="in this inbox" icon={<MailIcon size={18} />} />
          <StatCard
            label="Awaiting reply"
            value={formatNumber(counts.open)}
            hint={isSupplier ? 'respond to win the order' : 'supplier response pending'}
            icon={<BoxIcon size={18} />}
            tone={counts.open > 0 ? 'accent' : 'default'}
          />
          <StatCard
            label="Responded"
            value={formatNumber(counts.responded)}
            hint="quotes received back"
            icon={<CheckIcon size={18} />}
          />
          <StatCard label="Closed" value={formatNumber(counts.closed)} hint="archived conversations" icon={<ShieldIcon size={18} />} />
        </div>

        <div className="inbox-layout">
          <section className="panel inbox-panel">
            <div className="inbox-toolbar">
              {tabs.length > 1 ? (
                <Tabs tabs={tabs} active={box} onChange={setBox} ariaLabel="Inquiry mailbox" />
              ) : (
                <h2 className="inbox-panel__title">{tabs[0]?.label}</h2>
              )}

              <div className="inbox-toolbar__right">
                <div className="input-icon input-icon--sm">
                  <SearchIcon size={15} />
                  <input
                    type="search"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    placeholder="Search inquiries"
                    aria-label="Search inquiries"
                  />
                </div>
              </div>
            </div>

            <div className="chip-row chip-row--tight">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip${status === f.id ? ' is-active' : ''}`}
                  onClick={() => setStatus(f.id)}
                >
                  {f.label} ({counts[f.id]})
                </button>
              ))}
            </div>

            {error ? (
              <ErrorState error={error} onRetry={refetch} title="Could not load inquiries" />
            ) : loading && !data ? (
              <LoadingBlock rows={4} />
            ) : !visible.length ? (
              <EmptyState
                title={items.length ? 'No inquiries in this filter' : isSupplier ? 'No inquiries yet' : 'No quote requests yet'}
                body={
                  items.length
                    ? 'Try a different status or clear the search.'
                    : isSupplier
                      ? 'Keep your catalogue and rates fresh — contractors are more likely to request a quote from complete listings.'
                      : 'Open a material comparison and request a quote from the best-priced supplier.'
                }
                action={
                  !items.length && !isSupplier ? (
                    <Link to="/materials" className="btn btn--primary btn--sm">
                      Compare materials
                    </Link>
                  ) : isSupplier ? (
                    <Link to="/supplier" className="btn btn--secondary btn--sm">
                      Open supplier studio
                    </Link>
                  ) : null
                }
                icon={<MailIcon size={22} />}
              />
            ) : (
              <div className="inbox-list">
                {visible.map((inquiry) => {
                  const meta = STATUS[inquiry.status] || STATUS.open;
                  const showContractor = (isSupplier && box !== 'sent') || isAdmin;
                  const title = showContractor
                    ? inquiry.contractor?.companyName || inquiry.contractor?.name
                    : inquiry.supplier?.companyName;
                  const subtitle = showContractor
                    ? inquiry.contractor?.name
                    : `${inquiry.supplier?.city} · supplier`;

                  return (
                    <article key={inquiry.id} className={`inbox-card inbox-card--${inquiry.status}`}>
                      <div className="inbox-card__top">
                        <Avatar name={title || 'Inquiry'} size={44} tone={showContractor ? 'ink' : 'amber'} />
                        <div className="inbox-card__who">
                          <strong>{title || 'Unknown contact'}</strong>
                          <span>{subtitle}</span>
                        </div>
                        <Badge tone={meta.tone} dot>
                          {meta.label}
                        </Badge>
                        <span className="inbox-card__time" title={formatDateTime(inquiry.createdAt)}>
                          {timeAgo(inquiry.createdAt)}
                        </span>
                      </div>

                      <div className="inbox-card__subject">
                        <span className="inbox-card__material">
                          {inquiry.material ? (
                            <Link to={`/materials/${inquiry.material.slug}`}>{inquiry.material.name}</Link>
                          ) : (
                            'General inquiry'
                          )}
                        </span>
                        {inquiry.quantity ? (
                          <span className="inbox-card__qty">
                            {formatNumber(inquiry.quantity)} {unitLabel(inquiry.material?.unit)}
                          </span>
                        ) : null}
                        {!showContractor && inquiry.supplier ? (
                          <Link to={`/suppliers/${inquiry.supplier.id}`} className="text-link">
                            Supplier profile <ArrowRight size={13} />
                          </Link>
                        ) : null}
                      </div>

                      <p className="inbox-card__message">{inquiry.message}</p>

                      <div className="inbox-card__contacts">
                        <span>
                          <PhoneIcon size={13} />
                          <a href={`tel:${(inquiry.contactPhone || '').replace(/\s/g, '')}`}>
                            {inquiry.contactPhone || 'No phone shared'}
                          </a>
                        </span>
                        <span>
                          <PinIcon size={13} /> {inquiry.supplier?.city}
                        </span>
                        {showContractor && inquiry.contractor?.email && (
                          <span>
                            <MailIcon size={13} /> <a href={`mailto:${inquiry.contractor.email}`}>{inquiry.contractor.email}</a>
                          </span>
                        )}
                        {!showContractor && inquiry.supplier?.phone && (
                          <span>
                            <PhoneIcon size={13} /> {inquiry.supplier.phone}
                          </span>
                        )}
                      </div>

                      {inquiry.response && (
                        <div className="inbox-card__reply">
                          <span className="inbox-card__reply-label">
                            <CheckIcon size={13} /> {showContractor ? 'Your response' : 'Supplier response'}
                            {inquiry.respondedAt ? ` · ${timeAgo(inquiry.respondedAt)}` : ''}
                          </span>
                          <p>{inquiry.response}</p>
                        </div>
                      )}

                      <div className="inbox-card__actions">
                        {showContractor && inquiry.status !== 'closed' && (
                          <button type="button" className="btn btn--primary btn--sm" onClick={() => openReply(inquiry)}>
                            <MailIcon size={14} /> {inquiry.response ? 'Update reply' : 'Reply with a quote'}
                          </button>
                        )}
                        {inquiry.status !== 'closed' && (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => closeInquiry(inquiry)}
                            disabled={busyId === inquiry.id}
                          >
                            {busyId === inquiry.id ? 'Closing…' : 'Close inquiry'}
                          </button>
                        )}
                        {inquiry.material && (
                          <Link to={`/materials/${inquiry.material.slug}`} className="text-link">
                            View market rate <ArrowRight size={13} />
                          </Link>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="inbox-side">
            <div className="side-card side-card--highlight">
              <div className="side-card__head">
                <h3>{isSupplier ? 'Win more quotes' : 'How inquiries work'}</h3>
                <MailIcon size={17} />
              </div>
              {isSupplier ? (
                <ul className="mini-checks">
                  <li><CheckIcon size={14} /> Reply within a day — faster quotes convert 3× better</li>
                  <li><CheckIcon size={14} /> Include GST, freight and delivery in your response</li>
                  <li><CheckIcon size={14} /> Keep stock status current so buyers trust your rate</li>
                </ul>
              ) : (
                <ul className="mini-checks">
                  <li><CheckIcon size={14} /> Suppliers see your name, phone and site requirement</li>
                  <li><CheckIcon size={14} /> Their reply lands in this thread and your dashboard</li>
                  <li><CheckIcon size={14} /> Close the inquiry once you have issued a purchase order</li>
                </ul>
              )}
              <Link to={isSupplier ? '/supplier' : '/materials'} className="btn btn--secondary btn--block btn--sm">
                {isSupplier ? 'Manage catalogue' : 'Compare another material'} <ArrowRight size={14} />
              </Link>
            </div>

            <div className="side-card side-card--soft">
              <ShieldIcon size={20} />
              <h3>Safe procurement</h3>
              <p>
                Never pay a full advance before verifying GSTIN and the delivery challan. BuildPrice
                keeps conversations on record but does not process payments.
              </p>
            </div>
          </aside>
        </div>
      </div>

      <Modal
        open={Boolean(replying)}
        onClose={() => setReplying(null)}
        eyebrow="Supplier response"
        title={`Reply to ${replying?.contractor?.companyName || replying?.contractor?.name || 'contractor'}`}
        footer={
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setReplying(null)}>
              Cancel
            </button>
            <button type="submit" form="reply-form" className="btn btn--primary" disabled={saving || reply.trim().length < 2}>
              {saving ? 'Sending…' : 'Send reply'}
            </button>
          </div>
        }
      >
        <form id="reply-form" className="form-stack" onSubmit={submitReply}>
          <div className="inquiry-context">
            <div>
              <span>Material</span>
              <strong>{replying?.material?.name || 'General inquiry'}</strong>
              <small>
                {replying?.quantity
                  ? `${formatNumber(replying.quantity)} ${unitLabel(replying?.material?.unit)} requested`
                  : 'Quantity not specified'}
              </small>
            </div>
            <div>
              <span>Contact</span>
              <strong>{replying?.contactPhone || '—'}</strong>
              <small>{replying?.supplier?.city}</small>
            </div>
          </div>

          <Field
            label="Your quote / reply"
            htmlFor="reply-message"
            hint="Share rate, GST treatment, freight, delivery timeline and order minimum."
            required
          >
            <textarea
              id="reply-message"
              rows="6"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder={`e.g. We can supply ${replying?.quantity || 'the required quantity'} at ₹… including GST, delivered within 48 hours.`}
              data-autofocus
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
