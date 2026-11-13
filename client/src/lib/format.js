const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

const inrCompact = new Intl.NumberFormat('en-IN', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const num = new Intl.NumberFormat('en-IN');

export const formatPrice = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return inr.format(Number(value));
};

export const formatNumber = (value) => {
  if (value === null || value === undefined) return '—';
  return num.format(Number(value));
};

export const compactNumber = (value) => {
  if (value === null || value === undefined) return '—';
  return inrCompact.format(Number(value));
};

export const UNIT_LABEL = {
  bag: 'bag',
  ton: 'tonne',
  piece: 'piece',
  brass: 'brass',
  cum: 'm³',
  sqft: 'sq ft',
  kg: 'kg',
  bucket: 'bucket',
  sheet: 'sheet',
};

export const unitLabel = (unit) => UNIT_LABEL[unit] || unit || 'unit';

export const perUnit = (unit) => `per ${unitLabel(unit)}`;

export function timeAgo(value) {
  if (!value) return '—';
  const date = new Date(value);
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (Number.isNaN(seconds)) return '—';
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  return `${Math.floor(months / 12)} yr ago`;
}

export function formatDate(value, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', opts);
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

export function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function classNames(...values) {
  return values.filter(Boolean).join(' ');
}

export const stockLabel = {
  in_stock: 'In stock',
  low_stock: 'Low stock',
  out_of_stock: 'Out of stock',
};

export const roleLabel = {
  contractor: 'Contractor',
  supplier: 'Supplier',
  admin: 'Administrator',
};

export function changeTone(value) {
  if (value === null || value === undefined || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

export function slugToTitle(slug = '') {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
