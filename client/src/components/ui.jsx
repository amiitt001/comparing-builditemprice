import { useEffect, useId, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckIcon,
  ChevronLeft,
  ChevronRight,
  CloseIcon,
  InfoIcon,
  ShieldIcon,
  StarIcon,
} from './Icons';
import { classNames, compactNumber, initials, timeAgo } from '../lib/format';

export function Spinner({ label = 'Loading' }) {
  return (
    <span className="spinner" role="status" aria-label={label}>
      <span className="spinner__ring" />
    </span>
  );
}

export function LoadingBlock({ label = 'Loading…', rows = 3 }) {
  return (
    <div className="loading-block" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton skeleton--row" style={{ animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}

export function Badge({ tone = 'neutral', children, dot = false, className }) {
  return (
    <span className={classNames('badge', `badge--${tone}`, className)}>
      {dot && <span className="badge__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function VerifiedTick({ label = 'Verified supplier', showLabel = false }) {
  return (
    <span className="verified" title={label}>
      <ShieldIcon size={showLabel ? 15 : 14} filled />
      {showLabel && <span>{label}</span>}
    </span>
  );
}

export function Rating({ value, count, compact = false }) {
  const rating = Number(value) || 0;
  return (
    <span className={classNames('rating', compact && 'rating--compact')} title={`${rating.toFixed(1)} out of 5`}>
      <StarIcon size={14} filled />
      <strong>{rating.toFixed(1)}</strong>
      {count !== undefined && count !== null && !compact && (
        <span className="rating__count">({compactNumber(count)})</span>
      )}
    </span>
  );
}

export function PriceDelta({ value, suffix = '%' }) {
  if (value === null || value === undefined) return null;
  const up = Number(value) > 0;
  const flat = Number(value) === 0;
  return (
    <span className={classNames('delta', up ? 'delta--up' : flat ? 'delta--flat' : 'delta--down')}>
      {flat ? '—' : up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
      {Math.abs(Number(value)).toFixed(1)}
      {suffix}
    </span>
  );
}

export function EmptyState({ title, body, action, icon }) {
  return (
    <div className="empty">
      <div className="empty__icon" aria-hidden="true">
        {icon || <InfoIcon size={22} />}
      </div>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = 'Could not load this page' }) {
  return (
    <div className="empty empty--error">
      <div className="empty__icon" aria-hidden="true">
        !
      </div>
      <h3>{title}</h3>
      <p>{error?.message || 'Something went wrong.'}</p>
      {onRetry && (
        <button type="button" className="btn btn--secondary" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.pages <= 1) return null;
  const { page, pages } = meta;

  const numbers = [];
  const start = Math.max(1, Math.min(page - 1, pages - 2));
  for (let i = start; i <= Math.min(pages, start + 2); i += 1) numbers.push(i);

  return (
    <nav className="pagination" aria-label="Pagination">
      <button
        type="button"
        className="pagination__btn"
        onClick={() => onPage(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
      >
        <ChevronLeft size={16} />
      </button>
      {start > 1 && (
        <>
          <button type="button" className="pagination__btn" onClick={() => onPage(1)}>
            1
          </button>
          {start > 2 && <span className="pagination__gap">…</span>}
        </>
      )}
      {numbers.map((n) => (
        <button
          key={n}
          type="button"
          className={classNames('pagination__btn', n === page && 'is-active')}
          onClick={() => onPage(n)}
          aria-current={n === page ? 'page' : undefined}
        >
          {n}
        </button>
      ))}
      {start + 2 < pages && (
        <>
          {start + 3 < pages && <span className="pagination__gap">…</span>}
          <button type="button" className="pagination__btn" onClick={() => onPage(pages)}>
            {pages}
          </button>
        </>
      )}
      <button
        type="button"
        className="pagination__btn"
        onClick={() => onPage(page + 1)}
        disabled={page >= pages}
        aria-label="Next page"
      >
        <ChevronRight size={16} />
      </button>
    </nav>
  );
}

export function Modal({ open, onClose, title, eyebrow, children, footer, size = 'md' }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setTimeout(() => dialogRef.current?.querySelector('[data-autofocus]')?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        className={classNames('modal__dialog', `modal__dialog--${size}`)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={dialogRef}
      >
        <header className="modal__head">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2 id={titleId}>{title}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <CloseIcon size={18} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label, htmlFor, error, hint, children, className }) {
  return (
    <div className={classNames('field', error && 'field--error', className)}>
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <p className="field__error">{error}</p> : hint ? <p className="field__hint">{hint}</p> : null}
    </div>
  );
}

export function Avatar({ name, size = 44, tone = 'amber' }) {
  return (
    <span
      className={classNames('avatar', `avatar--${tone}`)}
      style={{ width: size, height: size, fontSize: Math.max(12, size * 0.34) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function StatCard({ label, value, hint, icon, tone = 'default', delta }) {
  return (
    <div className={classNames('stat', `stat--${tone}`)}>
      <div className="stat__top">
        <span className="stat__label">{label}</span>
        {icon && <span className="stat__icon">{icon}</span>}
      </div>
      <div className="stat__value">{value}</div>
      <div className="stat__foot">
        {delta}
        {hint && <span className="stat__hint">{hint}</span>}
      </div>
    </div>
  );
}

export function Sparkline({ values = [], width = 132, height = 40, tone = 'amber', showArea = true }) {
  const gradientId = useId().replace(/:/g, '');
  const clean = values.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (clean.length < 2) return <div className="sparkline sparkline--empty" style={{ width, height }} />;

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const stepX = width / (clean.length - 1);
  const points = clean.map((v, i) => [i * stepX, height - 4 - ((v - min) / span) * (height - 8)]);
  const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const last = points[points.length - 1];

  return (
    <svg className={classNames('sparkline', `sparkline--${tone}`)} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <linearGradient id={`sg-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {showArea && <path d={area} fill={`url(#sg-${gradientId})`} />}
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill="currentColor" />
    </svg>
  );
}

export function Tabs({ tabs, active, onChange, ariaLabel = 'Sections' }) {
  return (
    <div className="tabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className={classNames('tabs__btn', active === tab.id && 'is-active')}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count !== undefined && <span className="tabs__count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function DataRow({ label, children }) {
  return (
    <div className="data-row">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

export function LastUpdated({ at }) {
  if (!at) return null;
  return (
    <span className="last-updated" title={new Date(at).toLocaleString('en-IN')}>
      Updated {timeAgo(at)}
    </span>
  );
}

export function StockPill({ status }) {
  const map = {
    in_stock: { tone: 'green', label: 'In stock' },
    low_stock: { tone: 'amber', label: 'Low stock' },
    out_of_stock: { tone: 'red', label: 'Out of stock' },
  };
  const s = map[status] || map.in_stock;
  return (
    <Badge tone={s.tone} dot>
      {s.label}
    </Badge>
  );
}

export function TrustNote({ children }) {
  return (
    <p className="trust-note">
      <CheckIcon size={14} /> {children}
    </p>
  );
}
