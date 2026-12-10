import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { del, post } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import MaterialArt from '../components/MaterialArt';
import InquiryModal from '../components/InquiryModal';
import {
  Avatar,
  Badge,
  DataRow,
  EmptyState,
  ErrorState,
  LastUpdated,
  Rating,
  Spinner,
  StockPill,
  VerifiedTick,
} from '../components/ui';
import {
  ArrowRight,
  BookmarkIcon,
  BuildingIcon,
  CheckIcon,
  ClockIcon,
  MailIcon,
  PhoneIcon,
  PinIcon,
  SearchIcon,
  ShieldIcon,
  TruckIcon,
} from '../components/Icons';
import { formatDate, formatPrice, perUnit, timeAgo, unitLabel } from '../lib/format';

export default function SupplierProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { success, error: toastError, info } = useToast();

  const { data, loading, error, refetch, setData } = useApi(`/suppliers/${id}`, { deps: [id] });
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [category, setCategory] = useState('all');
  const [catalogueSearch, setCatalogueSearch] = useState('');

  const supplier = data?.supplier;
  const listings = data?.listings || [];
  const categories = useMemo(() => [...new Set(listings.map((l) => l.category))], [listings]);

  const visible = useMemo(() => {
    const term = catalogueSearch.trim().toLowerCase();
    return listings.filter(
      (l) =>
        (category === 'all' || l.category === category) &&
        (!term || l.name.toLowerCase().includes(term) || (l.brand || '').toLowerCase().includes(term)),
    );
  }, [listings, category, catalogueSearch]);

  const toggleBookmark = async () => {
    if (!user) {
      info('Sign in to save suppliers to your dashboard.');
      navigate('/login', { state: { from: `/suppliers/${id}` } });
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      if (data.bookmarked) {
        await del(`/bookmarks/${id}`);
        setData({ ...data, bookmarked: false });
        success('Removed from saved suppliers.');
      } else {
        await post(`/bookmarks/${id}`);
        setData({ ...data, bookmarked: true });
        success('Saved to your dashboard.');
      }
    } catch (err) {
      toastError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="container page">
        <ErrorState error={error} onRetry={refetch} title="Supplier not found" />
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="container page">
        <div className="page-loader">
          <Spinner label="Loading supplier" />
          <p>Loading supplier catalogue…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head page-head--compact">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <Link to="/suppliers">Suppliers</Link>
            <span>/</span>
            <span className="is-current">{supplier?.companyName}</span>
          </nav>
        </div>
      </div>

      <section className="supplier-hero">
        <div className="container">
          <div className="supplier-hero__inner">
            <Avatar name={supplier?.companyName} size={72} tone="ink" />
            <div className="supplier-hero__copy">
              <div className="supplier-hero__chips">
                <Badge tone="ink">{supplier?.category}</Badge>
                {supplier?.verified ? (
                  <Badge tone="green" dot>
                    Verified supplier
                  </Badge>
                ) : (
                  <Badge tone="amber" dot>
                    Verification pending
                  </Badge>
                )}
              </div>
              <h1>{supplier?.companyName}</h1>
              <div className="supplier-hero__meta">
                <Rating value={supplier?.rating} count={supplier?.reviewCount} />
                <span className="dot-sep" />
                <span>
                  <PinIcon size={15} /> {supplier?.city}, {supplier?.state}
                </span>
                <span className="dot-sep" />
                <span>
                  <ClockIcon size={15} /> {supplier?.yearsInBusiness} years in business
                </span>
                <span className="dot-sep" />
                <span>
                  <TruckIcon size={15} /> {supplier?.deliveryRadiusKm} km delivery radius
                </span>
              </div>
              <p className="supplier-hero__desc">{supplier?.description}</p>
            </div>
            <div className="supplier-hero__actions">
              <button type="button" className="btn btn--primary" onClick={() => setModal({ material: null })}>
                <MailIcon size={16} /> Send inquiry
              </button>
              <button
                type="button"
                className={`btn btn--secondary${data?.bookmarked ? ' is-saved' : ''}`}
                onClick={toggleBookmark}
                disabled={saving}
                aria-pressed={Boolean(data?.bookmarked)}
              >
                <BookmarkIcon size={16} filled={Boolean(data?.bookmarked)} />
                {data?.bookmarked ? 'Saved' : 'Save supplier'}
              </button>
              {supplier?.phone && (
                <a href={`tel:${supplier.phone.replace(/\s/g, '')}`} className="btn btn--ghost">
                  <PhoneIcon size={16} /> Call
                </a>
              )}
            </div>
          </div>

          <div className="supplier-stats">
            <div>
              <strong>{data?.stats?.listingCount ?? 0}</strong>
              <span>Materials listed</span>
            </div>
            <div>
              <strong>{data?.stats?.inStock ?? 0}</strong>
              <span>In stock now</span>
            </div>
            <div>
              <strong>{categories.length}</strong>
              <span>Categories</span>
            </div>
            <div>
              <strong>{data?.stats?.inquiryCount ?? 0}</strong>
              <span>Inquiries handled</span>
            </div>
            <div>
              <strong>{timeAgo(data?.stats?.lastUpdate)}</strong>
              <span>Last catalogue update</span>
            </div>
          </div>
        </div>
      </section>

      <div className="container supplier-body" id="catalogue">
        <div className="supplier-main">
          <div className="supplier-main__head">
            <div>
              <h2>Price catalogue</h2>
              <p className="muted">
                {visible.length} of {listings.length} materials · rates per {unitLabel('bag')} equivalent in
                their own units
              </p>
            </div>
            <div className="input-icon input-icon--sm">
              <SearchIcon size={15} />
              <input
                type="search"
                placeholder="Search this catalogue"
                value={catalogueSearch}
                onChange={(e) => setCatalogueSearch(e.target.value)}
                aria-label="Search supplier catalogue"
              />
            </div>
          </div>

          <div className="chip-row">
            <button
              type="button"
              className={`chip${category === 'all' ? ' is-active' : ''}`}
              onClick={() => setCategory('all')}
            >
              All ({listings.length})
            </button>
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                className={`chip${category === c ? ' is-active' : ''}`}
                onClick={() => setCategory(c)}
              >
                {c} ({listings.filter((l) => l.category === c).length})
              </button>
            ))}
          </div>

          {!visible.length ? (
            <EmptyState title="No materials in this view" body="Try another category or clear the search." />
          ) : (
            <div className="price-table-wrap">
              <table className="price-table">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th>Rate</th>
                    <th>10-wk avg</th>
                    <th>Stock</th>
                    <th>Updated</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((l) => (
                    <tr key={l.listingId}>
                      <td>
                        <div className="pt-material">
                          <MaterialArt accent={l.accent} slug={l.slug} className="art--thumb-sm" label={l.name} />
                          <div>
                            <Link to={`/materials/${l.slug}?city=${encodeURIComponent(supplier.city)}`}>
                              {l.name}
                            </Link>
                            <span>
                              {l.brand ? `${l.brand} · ` : ''}
                              {unitLabel(l.unit)}
                              {l.notes ? ` · ${l.notes}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="num">
                        <strong>{formatPrice(l.price)}</strong>
                        <span className="pt-unit">{perUnit(l.unit)}</span>
                      </td>
                      <td className="num">
                        {l.avgPrice ? formatPrice(l.avgPrice) : '—'}
                        {l.priceChangePct != null && l.priceChangePct !== 0 && (
                          <span className={`pt-delta ${l.priceChangePct > 0 ? 'is-up' : 'is-down'}`}>
                            {l.priceChangePct > 0 ? '↑' : '↓'} {Math.abs(l.priceChangePct).toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td>
                        <StockPill status={l.stockStatus} />
                      </td>
                      <td>
                        <LastUpdated at={l.updatedAt} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => setModal({ material: l })}
                        >
                          Inquiry
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="supplier-main__note">
            <ShieldIcon size={17} />
            <p>
              Rates shown are supplier-reported for {supplier?.city}. Confirm freight, loading and GST
              treatment directly with the supplier before issuing a purchase order.
            </p>
          </div>
        </div>

        <aside className="supplier-side">
          <div className="side-card">
            <div className="side-card__head">
              <h3>Contact &amp; location</h3>
              <BuildingIcon size={17} />
            </div>
            <div className="data-rows">
              <DataRow label="Address">{supplier?.address || '—'}</DataRow>
              <DataRow label="City">{supplier?.city}, {supplier?.state}</DataRow>
              <DataRow label="Pincode">{supplier?.pincode || '—'}</DataRow>
              <DataRow label="Phone">
                {supplier?.phone ? <a href={`tel:${supplier.phone.replace(/\s/g, '')}`}>{supplier.phone}</a> : '—'}
              </DataRow>
              <DataRow label="Email">
                {supplier?.email ? <a href={`mailto:${supplier.email}`}>{supplier.email}</a> : '—'}
              </DataRow>
              <DataRow label="GSTIN">{supplier?.gstin || 'Not shared'}</DataRow>
              <DataRow label="Member since">{formatDate(supplier?.memberSince, { month: 'short', year: 'numeric' })}</DataRow>
            </div>
            {supplier?.phone && (
              <a href={`tel:${supplier.phone.replace(/\s/g, '')}`} className="btn btn--secondary btn--block btn--sm">
                <PhoneIcon size={15} /> Call supplier
              </a>
            )}
          </div>

          <div className="side-card side-card--soft">
            <CheckIcon size={20} />
            <h3>Verified details</h3>
            <ul className="mini-checks">
              <li><CheckIcon size={14} /> {supplier?.gstin ? 'GSTIN on record' : 'GSTIN not yet added'}</li>
              <li><CheckIcon size={14} /> Address reviewed</li>
              <li><CheckIcon size={14} /> {supplier?.reviewCount} contractor reviews</li>
              <li><CheckIcon size={14} /> {supplier?.yearsInBusiness} years in business</li>
            </ul>
            {!supplier?.verified && (
              <p className="side-card__note">
                This supplier is awaiting BuildPrice verification. Confirm GSTIN before large orders.
              </p>
            )}
          </div>

          <div className="side-card side-card--cta">
            <h3>Need a bulk quote?</h3>
            <p>Share quantities and site details. Suppliers reply directly with a delivered rate.</p>
            <button type="button" className="btn btn--primary btn--block" onClick={() => setModal({ material: null })}>
              Send inquiry <ArrowRight size={15} />
            </button>
            <Link to="/materials" className="text-link text-link--center">
              Compare other suppliers
            </Link>
          </div>
        </aside>
      </div>

      <InquiryModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        supplier={supplier}
        material={modal?.material || null}
      />
    </div>
  );
}
