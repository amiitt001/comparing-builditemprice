import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { del, patch, post } from '../api';
import { useApi } from '../hooks/useApi';
import { useGeolocation } from '../hooks/useGeolocation';
import { useAppData } from '../context/AppDataContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import MaterialArt from '../components/MaterialArt';
import {
  Avatar,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  Modal,
  PriceDelta,
  Rating,
  StatCard,
  StockPill,
  Tabs,
  VerifiedTick,
} from '../components/ui';
import {
  ArrowRight,
  BoxIcon,
  ChartIcon,
  CheckIcon,
  EditIcon,
  LocateIcon,
  MailIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
  TrendIcon,
  TrashIcon,
  TruckIcon,
} from '../components/Icons';
import { formatDateTime, formatNumber, formatPrice, perUnit, timeAgo, unitLabel } from '../lib/format';

const STOCK_OPTIONS = [
  { value: 'in_stock', label: 'In stock' },
  { value: 'low_stock', label: 'Low stock' },
  { value: 'out_of_stock', label: 'Out of stock' },
];

const blankEditor = {
  mode: 'add',
  id: null,
  materialId: '',
  name: '',
  unit: '',
  price: '',
  stockStatus: 'in_stock',
  minOrderQty: '1',
  deliveryAvailable: true,
  notes: '',
};

export default function SupplierStudio() {
  const { user } = useAuth();
  const { cities } = useAppData();
  const { success, error: toastError } = useToast();

  const dashboard = useApi('/supplier/dashboard');
  const materials = useApi('/supplier/materials');
  const { data, loading, error, refetch } = dashboard;

  const [tab, setTab] = useState('overview');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [replying, setReplying] = useState(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const supplier = data?.supplier;
  const listings = data?.listings || [];
  const inquiries = data?.inquiries || [];
  const kpis = data?.kpis;

  const [profile, setProfile] = useState(null);

  useEffect(() => {
    if (!supplier) return;
    setProfile({
      companyName: supplier.companyName || '',
      description: supplier.description || '',
      category: supplier.category || '',
      phone: supplier.phone || '',
      email: supplier.email || '',
      website: supplier.website || '',
      address: supplier.address || '',
      city: supplier.city || '',
      pincode: supplier.pincode || '',
      gstin: supplier.gstin || '',
      deliveryRadiusKm: String(supplier.deliveryRadiusKm ?? 25),
    });
  }, [supplier]);

  const geo = useGeolocation();
  const [locationBusy, setLocationBusy] = useState(false);
  const geoHandled = useRef(false);

  const saveSupplierLocation = async (payload, message) => {
    setLocationBusy(true);
    try {
      await patch('/supplier/location', payload);
      success(message);
      refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setLocationBusy(false);
    }
  };

  // Persist the coordinates once the browser reports them, then clear them from
  // component state — the supplier's location of record lives in the database.
  useEffect(() => {
    if (geo.status !== 'success' || !geo.coords) {
      geoHandled.current = false;
      return;
    }
    if (geoHandled.current) return;
    geoHandled.current = true;
    (async () => {
      setLocationBusy(true);
      try {
        await patch('/supplier/location', { lat: geo.coords.lat, lng: geo.coords.lng });
        success('Business location saved and confirmed for nearby search.');
        refetch();
      } catch (err) {
        toastError(err.message);
      } finally {
        setLocationBusy(false);
        geo.reset();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.status, geo.coords]);

  const categories = useMemo(() => [...new Set(listings.map((l) => l.category))], [listings]);
  const unlisted = useMemo(() => (materials.data || []).filter((m) => !m.listed), [materials.data]);

  const visibleListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listings.filter(
      (l) =>
        (category === 'all' || l.category === category) &&
        (!q || l.name.toLowerCase().includes(q) || (l.brand || '').toLowerCase().includes(q)),
    );
  }, [listings, category, search]);

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'catalogue', label: 'Catalogue', count: listings.length },
    { id: 'inquiries', label: 'Inquiries', count: kpis?.openInquiries },
    { id: 'profile', label: 'Business profile' },
  ];

  const openAdd = () => setEditor({ ...blankEditor });
  const openEdit = (l) =>
    setEditor({
      mode: 'edit',
      id: l.listingId,
      materialId: String(l.materialId),
      name: l.name,
      unit: l.unit,
      price: String(l.price),
      stockStatus: l.stockStatus,
      minOrderQty: String(l.minOrderQty),
      deliveryAvailable: l.deliveryAvailable,
      notes: l.notes || '',
    });

  const saveListing = async (e) => {
    e.preventDefault();
    if (!editor) return;
    setSaving(true);
    try {
      const payload = {
        price: Number(editor.price),
        stockStatus: editor.stockStatus,
        minOrderQty: Number(editor.minOrderQty),
        deliveryAvailable: editor.deliveryAvailable,
        notes: editor.notes,
      };
      if (editor.mode === 'add') {
        await post('/supplier/listings', { materialId: Number(editor.materialId), ...payload });
        success('Material listed. Contractors can compare your rate now.');
      } else {
        await patch(`/supplier/listings/${editor.id}`, payload);
        success(editor.mode === 'edit' ? 'Listing updated with a fresh timestamp.' : 'Listing saved.');
      }
      setEditor(null);
      refetch();
      materials.refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const removeListing = async (listing) => {
    if (!window.confirm(`Remove ${listing.name} from your catalogue?`)) return;
    setBusy(true);
    try {
      await del(`/supplier/listings/${listing.listingId}`);
      success('Listing removed from your catalogue.');
      refetch();
      materials.refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await patch('/supplier/profile', {
        ...profile,
        deliveryRadiusKm: Number(profile.deliveryRadiusKm) || 25,
      });
      success('Business profile updated.');
      refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openReply = (inquiry) => {
    setReplying(inquiry);
    setReply(inquiry.response || '');
  };

  const submitReply = async (e) => {
    e.preventDefault();
    if (!replying) return;
    setSaving(true);
    try {
      await patch(`/inquiries/${replying.id}/respond`, { response: reply });
      success('Reply sent.');
      setReplying(null);
      setReply('');
      refetch();
    } catch (err) {
      toastError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="container page">
        <ErrorState error={error} onRetry={refetch} title="Could not load your studio" />
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="container page">
        <LoadingBlock rows={5} />
      </div>
    );
  }

  return (
    <div className="page studio-page">
      <section className="studio-head">
        <div className="container">
          <div className="studio-head__inner">
            <Avatar name={supplier?.companyName || user?.name} size={68} tone="ink" />
            <div className="studio-head__copy">
              <div className="studio-head__chips">
                <Badge tone="ink">Supplier studio</Badge>
                {supplier?.verified ? (
                  <Badge tone="green" dot>Verified business</Badge>
                ) : (
                  <Badge tone="amber" dot>Verification pending</Badge>
                )}
                <Badge tone="outline">{supplier?.category}</Badge>
              </div>
              <h1>{supplier?.companyName}</h1>
              <div className="studio-head__meta">
                <Rating value={supplier?.rating} count={supplier?.reviewCount} />
                <span className="dot-sep" />
                <span>{supplier?.city}, {supplier?.state}</span>
                <span className="dot-sep" />
                <span>{kpis?.listingCount || 0} live listings</span>
                <span className="dot-sep" />
                <span>{kpis?.avgResponseHours != null ? `${kpis.avgResponseHours} hr avg reply` : 'No replies yet'}</span>
              </div>
            </div>
            <div className="studio-head__actions">
              <button type="button" className="btn btn--primary" onClick={openAdd}>
                <PlusIcon size={16} /> Add material
              </button>
              <Link to="/inquiries" className="btn btn--secondary">
                <MailIcon size={16} /> Inbox
                {kpis?.openInquiries ? <span className="btn__count">{kpis.openInquiries}</span> : null}
              </Link>
            </div>
          </div>

          <div className="studio-tabs">
            <Tabs tabs={tabs} active={tab} onChange={setTab} ariaLabel="Supplier studio sections" />
          </div>
        </div>
      </section>

      <div className="container page">
        {tab === 'overview' && (
          <>
            <div className="stat-grid">
              <StatCard
                label="Live listings"
                value={formatNumber(kpis?.listingCount || 0)}
                hint={`${kpis?.inStock || 0} in stock · ${kpis?.lowStock || 0} low`}
                icon={<BoxIcon size={18} />}
              />
              <StatCard
                label="Open inquiries"
                value={formatNumber(kpis?.openInquiries || 0)}
                hint={`${kpis?.totalInquiries || 0} received in total`}
                icon={<MailIcon size={18} />}
                tone={kpis?.openInquiries ? 'accent' : 'default'}
              />
              <StatCard
                label="Rates updated · 7 days"
                value={formatNumber(kpis?.priceUpdates7d || 0)}
                hint="price changes in your history"
                icon={<TrendIcon size={18} />}
              />
              <StatCard
                label="Avg. response time"
                value={kpis?.avgResponseHours != null ? `${kpis.avgResponseHours}h` : '—'}
                hint="across responded inquiries"
                icon={<SparkIcon size={18} />}
              />
            </div>

            <div className="dash-grid">
              <section className="panel">
                <div className="panel__head">
                  <div>
                    <h2>Recent inquiries</h2>
                    <p className="muted">The newest quote requests from contractors</p>
                  </div>
                  <button type="button" className="text-link" onClick={() => setTab('inquiries')}>
                    View all <ArrowRight size={14} />
                  </button>
                </div>

                {!inquiries.length ? (
                  <EmptyState
                    title="No inquiries yet"
                    body="A complete catalogue with current rates is the fastest way to get your first quote request."
                    action={
                      <button type="button" className="btn btn--primary btn--sm" onClick={openAdd}>
                        Add a material
                      </button>
                    }
                    icon={<MailIcon size={22} />}
                  />
                ) : (
                  <ul className="inquiry-mini">
                    {inquiries.slice(0, 4).map((i) => (
                      <li key={i.id}>
                        <div className="inquiry-mini__top">
                          <strong>{i.contractorCompany || i.contractorName}</strong>
                          <Badge tone={i.status === 'open' ? 'amber' : i.status === 'responded' ? 'green' : 'neutral'} dot>
                            {i.status === 'open' ? 'Awaiting reply' : i.status === 'responded' ? 'Responded' : 'Closed'}
                          </Badge>
                        </div>
                        <p>
                          {i.materialName || 'General inquiry'}
                          {i.quantity ? ` · ${formatNumber(i.quantity)} ${unitLabel(i.materialUnit)}` : ''}
                        </p>
                        <span className="inquiry-mini__time">{timeAgo(i.createdAt)} · {i.contactPhone}</span>
                        {i.response && <p className="inquiry-mini__reply">“{i.response}”</p>}
                        {i.status !== 'closed' && (
                          <button type="button" className="text-link" onClick={() => openReply(i)}>
                            {i.response ? 'Update reply' : 'Reply with a quote'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="panel">
                <div className="panel__head">
                  <div>
                    <h2>Rate positioning</h2>
                    <p className="muted">How your prices compare with the market average</p>
                  </div>
                  <ChartIcon size={18} />
                </div>

                {!listings.length ? (
                  <EmptyState title="No rates to compare" body="Add your first material to see market positioning." />
                ) : (
                  <div className="mover-list">
                    {[...listings]
                      .sort((a, b) => Math.abs(b.vsMarketPct ?? 0) - Math.abs(a.vsMarketPct ?? 0))
                      .slice(0, 6)
                      .map((l) => (
                        <button
                          key={l.listingId}
                          type="button"
                          className="mover-row mover-row--button"
                          onClick={() => openEdit(l)}
                        >
                          <span className="mover-row__dot" data-accent={l.accent} />
                          <div className="mover-row__name">
                            <strong>{l.name}</strong>
                            <span>
                              You {formatPrice(l.price)} · market {l.marketAvg ? formatPrice(l.marketAvg) : '—'}
                            </span>
                          </div>
                          <PriceDelta value={l.vsMarketPct} />
                        </button>
                      ))}
                  </div>
                )}
                <div className="panel__foot-note">
                  A green number means you are cheaper than the market average — usually the fastest way to win the quote.
                </div>
              </section>
            </div>

            <div className="studio-actions">
              <div className="studio-action">
                <BoxIcon size={20} />
                <div>
                  <h3>{kpis?.pricedAboveMarket || 0} rates above market</h3>
                  <p>Review these listings before a contractor compares you against cheaper quotes.</p>
                </div>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setTab('catalogue')}>
                  Review rates
                </button>
              </div>
              <div className="studio-action">
                <TruckIcon size={20} />
                <div>
                  <h3>{supplier?.deliveryRadiusKm || 0} km delivery radius</h3>
                  <p>Contractors filter by distance. Widen your radius if your fleet can cover more.</p>
                </div>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setTab('profile')}>
                  Edit profile
                </button>
              </div>
              <div className="studio-action">
                <ShieldIcon size={20} />
                <div>
                  <h3>{supplier?.verified ? 'Verified supplier' : 'Awaiting verification'}</h3>
                  <p>
                    {supplier?.verified
                      ? 'Your GSTIN and address are verified. Keep contact details current.'
                      : 'Make sure your GSTIN and address are complete so the admin team can verify you.'}
                  </p>
                </div>
                <Link to="/account" className="btn btn--secondary btn--sm">
                  Account
                </Link>
              </div>
            </div>
          </>
        )}

        {tab === 'catalogue' && (
          <section className="panel">
            <div className="panel__head panel__head--wrap">
              <div>
                <h2>Price catalogue</h2>
                <p className="muted">
                  {listings.length} materials · {kpis?.inStock || 0} in stock · rates are public immediately
                </p>
              </div>
              <div className="panel__head-actions">
                <div className="input-icon input-icon--sm">
                  <SearchIcon size={15} />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search catalogue"
                    aria-label="Search your catalogue"
                  />
                </div>
                <button type="button" className="btn btn--primary btn--sm" onClick={openAdd}>
                  <PlusIcon size={15} /> Add material
                </button>
              </div>
            </div>

            <div className="chip-row chip-row--tight">
              <button type="button" className={`chip${category === 'all' ? ' is-active' : ''}`} onClick={() => setCategory('all')}>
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

            {!visibleListings.length ? (
              <EmptyState
                title={listings.length ? 'No materials in this view' : 'Your catalogue is empty'}
                body={listings.length ? 'Try another category or clear the search.' : 'Add your first material to go live in comparisons.'}
                action={
                  !listings.length ? (
                    <button type="button" className="btn btn--primary btn--sm" onClick={openAdd}>
                      Add material
                    </button>
                  ) : null
                }
              />
            ) : (
              <div className="price-table-wrap">
                <table className="price-table price-table--studio">
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th>Your rate</th>
                      <th>Market avg</th>
                      <th>Position</th>
                      <th>Stock</th>
                      <th>MOQ</th>
                      <th>Updated</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleListings.map((l) => (
                      <tr key={l.listingId}>
                        <td>
                          <div className="pt-material">
                            <MaterialArt accent={l.accent} slug={l.slug} className="art--thumb-sm" label={l.name} />
                            <div>
                              <Link to={`/materials/${l.slug}`}>{l.name}</Link>
                              <span>{l.brand ? `${l.brand} · ` : ''}{unitLabel(l.unit)}</span>
                            </div>
                          </div>
                        </td>
                        <td className="num">
                          <strong>{formatPrice(l.price)}</strong>
                          <span className="pt-unit">{perUnit(l.unit)}</span>
                        </td>
                        <td className="num">{l.marketAvg ? formatPrice(l.marketAvg) : '—'}</td>
                        <td>
                          {l.vsMarketPct == null ? (
                            <span className="muted">—</span>
                          ) : (
                            <PriceDelta value={l.vsMarketPct} />
                          )}
                        </td>
                        <td><StockPill status={l.stockStatus} /></td>
                        <td className="num">{formatNumber(l.minOrderQty)}</td>
                        <td><span className="last-updated">{timeAgo(l.updatedAt)}</span></td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn icon-btn--sm"
                              onClick={() => openEdit(l)}
                              aria-label={`Edit ${l.name}`}
                              title="Edit rate"
                            >
                              <EditIcon size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn--sm icon-btn--danger"
                              onClick={() => removeListing(l)}
                              disabled={busy}
                              aria-label={`Remove ${l.name}`}
                              title="Remove listing"
                            >
                              <TrashIcon size={15} />
                            </button>
                          </div>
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
                Every price change creates a timestamped history entry and updates your public listing
                instantly. Keep notes short and factual — they appear beside your rate.
              </p>
            </div>
          </section>
        )}

        {tab === 'inquiries' && (
          <section className="panel">
            <div className="panel__head">
              <div>
                <h2>Inquiry inbox</h2>
                <p className="muted">
                  {kpis?.openInquiries || 0} awaiting reply · {kpis?.respondedInquiries || 0} responded over time
                </p>
              </div>
              <Link to="/inquiries" className="btn btn--secondary btn--sm">
                Open full inbox <ArrowRight size={14} />
              </Link>
            </div>

            {!inquiries.length ? (
              <EmptyState
                title="No inquiries yet"
                body="Contractors will reach out here once they compare your catalogue."
                icon={<MailIcon size={22} />}
              />
            ) : (
              <div className="inbox-list">
                {inquiries.map((i) => (
                  <article key={i.id} className="inbox-card inbox-card--studio">
                    <div className="inbox-card__top">
                      <Avatar name={i.contractorCompany || i.contractorName} size={40} tone="ink" />
                      <div className="inbox-card__who">
                        <strong>{i.contractorCompany || i.contractorName}</strong>
                        <span>{i.contractorName} · {i.contactPhone}</span>
                      </div>
                      <Badge tone={i.status === 'open' ? 'amber' : i.status === 'responded' ? 'green' : 'neutral'} dot>
                        {i.status === 'open' ? 'Awaiting reply' : i.status === 'responded' ? 'Responded' : 'Closed'}
                      </Badge>
                      <span className="inbox-card__time">{timeAgo(i.createdAt)}</span>
                    </div>
                    <div className="inbox-card__subject">
                      <span className="inbox-card__material">{i.materialName || 'General inquiry'}</span>
                      {i.quantity ? (
                        <span className="inbox-card__qty">{formatNumber(i.quantity)} {unitLabel(i.materialUnit)}</span>
                      ) : null}
                    </div>
                    <p className="inbox-card__message">{i.message}</p>
                    {i.response && (
                      <div className="inbox-card__reply">
                        <span className="inbox-card__reply-label"><CheckIcon size={13} /> Your response</span>
                        <p>{i.response}</p>
                      </div>
                    )}
                    <div className="inbox-card__actions">
                      {i.status !== 'closed' && (
                        <button type="button" className="btn btn--primary btn--sm" onClick={() => openReply(i)}>
                          <MailIcon size={14} /> {i.response ? 'Update reply' : 'Reply with a quote'}
                        </button>
                      )}
                      <span className="muted">Received {formatDateTime(i.createdAt)}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'profile' && (
          <div className="studio-profile">
            <form className="panel form-stack" onSubmit={saveProfile}>
              <div className="panel__head">
                <div>
                  <h2>Business profile</h2>
                  <p className="muted">This is what contractors see on your public page</p>
                </div>
                <Badge tone={supplier?.verified ? 'green' : 'amber'} dot>
                  {supplier?.verified ? 'Verified' : 'Pending verification'}
                </Badge>
              </div>

              <div className="grid-2">
                <Field label="Business name" htmlFor="sp-name" required>
                  <input
                    id="sp-name"
                    value={profile?.companyName || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, companyName: e.target.value }))}
                    required
                  />
                </Field>
                <Field label="Speciality" htmlFor="sp-category" hint="e.g. Cement & Steel, Full-line Building Materials">
                  <input
                    id="sp-category"
                    value={profile?.category || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, category: e.target.value }))}
                  />
                </Field>
              </div>

              <Field label="About your business" htmlFor="sp-description" hint="Shown under your company name. Keep it specific and factual.">
                <textarea
                  id="sp-description"
                  rows="4"
                  maxLength={600}
                  value={profile?.description || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, description: e.target.value }))}
                />
              </Field>

              <div className="grid-2">
                <Field label="Phone" htmlFor="sp-phone">
                  <input
                    id="sp-phone"
                    type="tel"
                    value={profile?.phone || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))}
                  />
                </Field>
                <Field label="Email" htmlFor="sp-email">
                  <input
                    id="sp-email"
                    type="email"
                    value={profile?.email || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="grid-2">
                <Field label="Website" htmlFor="sp-website">
                  <input
                    id="sp-website"
                    placeholder="https://"
                    value={profile?.website || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, website: e.target.value }))}
                  />
                </Field>
                <Field label="GSTIN" htmlFor="sp-gstin" hint="Required before verification is approved.">
                  <input
                    id="sp-gstin"
                    maxLength={20}
                    value={profile?.gstin || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                  />
                </Field>
              </div>

              <Field label="Yard / shop address" htmlFor="sp-address">
                <input
                  id="sp-address"
                  value={profile?.address || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, address: e.target.value }))}
                />
              </Field>

              <div className="grid-3">
                <Field label="City" htmlFor="sp-city">
                  <select
                    id="sp-city"
                    value={profile?.city || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                  >
                    <option value="">Select city</option>
                    {cities.map((c) => (
                      <option key={c.city} value={c.city}>{c.city}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Pincode" htmlFor="sp-pin">
                  <input
                    id="sp-pin"
                    maxLength={10}
                    value={profile?.pincode || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, pincode: e.target.value }))}
                  />
                </Field>
                <Field label="Delivery radius (km)" htmlFor="sp-radius">
                  <input
                    id="sp-radius"
                    type="number"
                    min="1"
                    max="500"
                    value={profile?.deliveryRadiusKm || ''}
                    onChange={(e) => setProfile((p) => ({ ...p, deliveryRadiusKm: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn--primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save profile'}
                </button>
                <Link to={`/suppliers/${supplier?.id}`} className="btn btn--ghost">
                  Preview public profile <ArrowRight size={15} />
                </Link>
              </div>
            </form>

            <aside className="studio-profile__side">
              <div className="side-card">
                <h3>Business location</h3>
                {supplier?.lat != null && supplier?.lng != null ? (
                  <>
                    <p className="muted">
                      <LocateIcon size={14} /> {Number(supplier.lat).toFixed(4)},{' '}
                      {Number(supplier.lng).toFixed(4)}
                    </p>
                    <p className="muted">
                      {supplier.city}
                      {supplier.state ? `, ${supplier.state}` : ''}
                    </p>
                    <Badge tone={supplier.coordsVerified ? 'green' : 'amber'} dot>
                      {supplier.coordsVerified ? 'Confirmed for nearby search' : 'Not yet confirmed'}
                    </Badge>
                  </>
                ) : (
                  <p className="muted">
                    No coordinates saved yet. Add them so contractors can find you by distance.
                  </p>
                )}

                {supplier?.locationUpdatedAt && (
                  <p className="muted">Updated {timeAgo(supplier.locationUpdatedAt)}</p>
                )}

                {geo.error && <p className="field__error">{geo.error}</p>}

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => geo.detect()}
                    disabled={geo.status === 'locating' || locationBusy}
                  >
                    <LocateIcon size={15} />
                    {geo.status === 'locating' ? 'Detecting…' : 'Use my current location'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => saveSupplierLocation({ city: supplier?.city }, 'Location set to your city centre.')}
                    disabled={!supplier?.city || locationBusy}
                  >
                    Use city centre
                  </button>
                  {supplier?.lat != null && !supplier?.coordsVerified && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => saveSupplierLocation({ confirm: true }, 'Location confirmed.')}
                      disabled={locationBusy}
                    >
                      Confirm saved
                    </button>
                  )}
                  {(supplier?.lat != null || supplier?.coordsVerified) && (
                    <button
                      type="button"
                      className="btn btn--danger-ghost btn--sm"
                      onClick={() => saveSupplierLocation({ clear: true }, 'Location removed from nearby search.')}
                      disabled={locationBusy}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="side-card__note">
                  Only confirmed coordinates appear in nearby search — we never guess your location.
                </p>
              </div>

              <div className="side-card side-card--soft">
                <ShieldIcon size={20} />
                <h3>Verification checklist</h3>
                <ul className="mini-checks">
                  <li><CheckIcon size={14} /> GSTIN added</li>
                  <li><CheckIcon size={14} /> Address and pincode complete</li>
                  <li><CheckIcon size={14} /> Working phone and email</li>
                  <li><CheckIcon size={14} /> At least 5 materials listed</li>
                </ul>
                <p className="side-card__note">
                  The BuildPrice admin team reviews new suppliers within 2 working days.
                </p>
              </div>
              <div className="side-card">
                <h3>Account owner</h3>
                <p className="muted">{user?.name}</p>
                <p className="muted">{user?.email}</p>
                <Link to="/account" className="text-link">
                  Manage sign-in details <ArrowRight size={13} />
                </Link>
              </div>
            </aside>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(editor)}
        onClose={() => setEditor(null)}
        eyebrow={editor?.mode === 'add' ? 'New listing' : 'Edit listing'}
        title={editor?.mode === 'add' ? 'Add a material to your catalogue' : editor?.name}
        footer={
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setEditor(null)}>
              Cancel
            </button>
            <button type="submit" form="listing-form" className="btn btn--primary" disabled={saving}>
              {saving ? 'Saving…' : editor?.mode === 'add' ? 'Publish listing' : 'Save rate'}
            </button>
          </div>
        }
      >
        {editor && (
          <form id="listing-form" className="form-stack" onSubmit={saveListing}>
            {editor.mode === 'add' ? (
              <Field label="Material" htmlFor="listing-material" required hint="Only materials you do not already list are shown.">
                <select
                  id="listing-material"
                  value={editor.materialId}
                  onChange={(e) => {
                    const m = unlisted.find((x) => String(x.id) === e.target.value);
                    setEditor((prev) => ({
                      ...prev,
                      materialId: e.target.value,
                      name: m?.name || '',
                      unit: m?.unit || '',
                    }));
                  }}
                  required
                  data-autofocus
                >
                  <option value="">Select a material</option>
                  {unlisted.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {m.category}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <div className="inquiry-context">
                <div>
                  <span>Material</span>
                  <strong>{editor.name}</strong>
                  <small>{unitLabel(editor.unit)} · {editor.name.includes('Cement') ? 'cement' : 'listed material'}</small>
                </div>
                <div>
                  <span>Price history</span>
                  <strong>{formatPrice(editor.price)}</strong>
                  <small>current public rate</small>
                </div>
              </div>
            )}

            <div className="grid-2">
              <Field label="Rate per unit (₹)" htmlFor="listing-price" required>
                <input
                  id="listing-price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={editor.price}
                  onChange={(e) => setEditor((p) => ({ ...p, price: e.target.value }))}
                  required
                />
              </Field>
              <Field label="Stock status" htmlFor="listing-stock" required>
                <select
                  id="listing-stock"
                  value={editor.stockStatus}
                  onChange={(e) => setEditor((p) => ({ ...p, stockStatus: e.target.value }))}
                >
                  {STOCK_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid-2">
              <Field label="Minimum order quantity" htmlFor="listing-moq" required>
                <input
                  id="listing-moq"
                  type="number"
                  min="1"
                  value={editor.minOrderQty}
                  onChange={(e) => setEditor((p) => ({ ...p, minOrderQty: e.target.value }))}
                  required
                />
              </Field>
              <label className="checkbox checkbox--tile">
                <input
                  type="checkbox"
                  checked={editor.deliveryAvailable}
                  onChange={(e) => setEditor((p) => ({ ...p, deliveryAvailable: e.target.checked }))}
                />
                <span>
                  <strong>Delivery available</strong>
                  <small>Contractors can request delivery to site</small>
                </span>
              </label>
            </div>

            <Field label="Listing note" htmlFor="listing-notes" hint="Optional. e.g. “Ex-yard, GST extra. Unloading included.”">
              <input
                id="listing-notes"
                maxLength={200}
                value={editor.notes}
                onChange={(e) => setEditor((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Short note shown beside your price"
              />
            </Field>

            <p className="form-note">
              Publishing a new rate updates the public comparison immediately and records a history entry.
            </p>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(replying)}
        onClose={() => setReplying(null)}
        eyebrow="Inquiry reply"
        title={`Reply to ${replying?.contractorCompany || replying?.contractorName || 'contractor'}`}
        footer={
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setReplying(null)}>Cancel</button>
            <button type="submit" form="studio-reply" className="btn btn--primary" disabled={saving || reply.trim().length < 2}>
              {saving ? 'Sending…' : 'Send reply'}
            </button>
          </div>
        }
      >
        <form id="studio-reply" className="form-stack" onSubmit={submitReply}>
          <div className="inquiry-context">
            <div>
              <span>Material</span>
              <strong>{replying?.materialName || 'General inquiry'}</strong>
              <small>
                {replying?.quantity
                  ? `${formatNumber(replying.quantity)} ${unitLabel(replying.materialUnit)} requested`
                  : 'Quantity not specified'}
              </small>
            </div>
            <div>
              <span>Contact</span>
              <strong>{replying?.contactPhone || '—'}</strong>
              <small>{replying?.contractorName}</small>
            </div>
          </div>
          <Field label="Your quote" htmlFor="studio-reply-message" required hint="Include rate, GST, freight and delivery timeline.">
            <textarea
              id="studio-reply-message"
              rows="6"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              data-autofocus
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
