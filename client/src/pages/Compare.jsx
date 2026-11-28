import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { post } from '../api';
import { useApi } from '../hooks/useApi';
import { useAppData } from '../context/AppDataContext';
import { useAuth } from '../context/AuthContext';
import MaterialArt from '../components/MaterialArt';
import CitySelect from '../components/CitySelect';
import InquiryModal from '../components/InquiryModal';
import { Badge, ErrorState, LastUpdated, PriceDelta, Rating, StockPill, VerifiedTick } from '../components/ui';
import {
  ArrowRight,
  BookmarkIcon,
  CheckIcon,
  CompareIcon,
  MailIcon,
  PinIcon,
  ShieldIcon,
  SparkIcon,
  TrendIcon,
  TruckIcon,
} from '../components/Icons';
import { formatDate, formatNumber, formatPrice, perUnit, timeAgo, unitLabel } from '../lib/format';

const SORTS = [
  { id: 'price', label: 'Lowest price' },
  { id: 'rating', label: 'Best rated' },
  { id: 'distance', label: 'Nearest' },
  { id: 'updated', label: 'Freshest rate' },
];

function shortPrice(v) {
  if (v === null || v === undefined) return '—';
  if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
  if (v >= 1000) return `₹${(v / 1000).toFixed(1)}k`;
  return `₹${Math.round(v)}`;
}

function TrendChart({ points }) {
  const width = 560;
  const height = 210;
  const pad = { top: 16, right: 14, bottom: 30, left: 52 };

  const clean = (points || []).filter((p) => p.avgPrice != null);
  if (clean.length < 2) {
    return (
      <div className="trend-empty">
        <TrendIcon size={22} />
        <p>Not enough price history yet. Weekly averages appear after two updates.</p>
      </div>
    );
  }

  const values = clean.flatMap((p) => [p.minPrice ?? p.avgPrice, p.maxPrice ?? p.avgPrice, p.avgPrice]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const x = (i) => pad.left + (i / (clean.length - 1)) * innerW;
  const y = (v) => pad.top + innerH - ((v - min) / span) * innerH;

  const avgLine = clean.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.avgPrice).toFixed(1)}`).join(' ');
  const bandTop = clean.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.maxPrice ?? p.avgPrice).toFixed(1)}`).join(' ');
  const bandBottom = [...clean]
    .reverse()
    .map((p, idx) => {
      const i = clean.length - 1 - idx;
      return `L${x(i).toFixed(1)},${y(p.minPrice ?? p.avgPrice).toFixed(1)}`;
    })
    .join(' ');
  const area = `${avgLine} L${x(clean.length - 1)},${height - pad.bottom} L${pad.left},${height - pad.bottom} Z`;

  const ticks = [max, min + span / 2, min];
  const step = Math.ceil(clean.length / 6);

  return (
    <svg className="trend" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Average price trend over recent weeks">
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="trend__grid" />
          <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" className="trend__label">
            {shortPrice(t)}
          </text>
        </g>
      ))}
      <path d={`${bandTop} ${bandBottom} Z`} className="trend__band" />
      <path d={area} className="trend__area" />
      <path d={avgLine} className="trend__line" />
      {clean.map((p, i) => (
        <g key={p.week || i}>
          {i === clean.length - 1 && <circle cx={x(i)} cy={y(p.avgPrice)} r="4" className="trend__dot" />}
          {(i % step === 0 || i === clean.length - 1) && (
            <text x={x(i)} y={height - 8} textAnchor="middle" className="trend__label">
              {formatDate(p.week, { day: 'numeric', month: 'short' })}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

export default function Compare() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const { city, setCity } = useAppData();
  const { user } = useAuth();

  const urlCity = params.get('city') || city || '';
  const sort = params.get('sort') || 'price';
  const stock = params.get('stock') || 'all';

  const [modalSupplier, setModalSupplier] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const logged = useRef(new Set());

  const query = `/materials/${slug}?sort=${sort}&stock=${stock}${urlCity ? `&city=${encodeURIComponent(urlCity)}` : ''}`;
  const { data, loading, error, refetch } = useApi(query, { deps: [slug, urlCity, sort, stock] });

  useEffect(() => {
    if (urlCity && urlCity !== city) setCity(urlCity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCity]);

  useEffect(() => {
    if (!data) return;
    const key = `${slug}:${urlCity}`;
    if (logged.current.has(key)) return;
    logged.current.add(key);
    post('/comparisons', { materialSlug: slug, city: urlCity }, { auth: Boolean(user) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, slug, urlCity]);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => {
      if (!v) next.delete(k);
      else next.set(k, v);
    });
    setParams(next, { replace: true });
  };

  const offers = data?.offers || [];
  const material = data?.material;
  const statsData = data?.stats;
  const visibleOffers = useMemo(() => {
    if (!expanded) return offers.slice(0, 8);
    return offers;
  }, [offers, expanded]);

  const lowestOffer = offers.find((o) => o.isLowest);

  if (error) {
    return (
      <div className="container page">
        <ErrorState error={error} onRetry={refetch} title="Could not load this material" />
      </div>
    );
  }

  return (
    <div className="page compare-page">
      <div className="page-head page-head--compact">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <Link to="/materials">Materials</Link>
            {material && (
              <>
                <span>/</span>
                <span className="is-current">{material.name}</span>
              </>
            )}
          </nav>
        </div>
      </div>

      {loading && !data ? (
        <div className="container page">
          <div className="compare-skeleton">
            <div className="skeleton skeleton--hero" />
            <div className="skeleton skeleton--text" />
            <div className="skeleton skeleton--text skeleton--short" />
          </div>
        </div>
      ) : (
        <>
          <section className="compare-head">
            <div className="container">
              <div className="compare-head__main">
                <MaterialArt accent={material?.accent} slug={material?.slug} className="art--hero" label={material?.name} />
                <div className="compare-head__copy">
                  <div className="compare-head__chips">
                    <Badge tone="ink">{material?.category}</Badge>
                    {material?.brand && <Badge tone="neutral">{material.brand}</Badge>}
                    <Badge tone="outline">{material?.specification}</Badge>
                  </div>
                  <h1>{material?.name}</h1>
                  <p>{material?.description}</p>
                  <div className="compare-head__meta">
                    <span>
                      <PinIcon size={15} /> {urlCity || 'All cities'}
                    </span>
                    <span>
                      <CompareIcon size={15} /> {statsData?.supplierCount} live quotes
                    </span>
                    <span>
                      <CheckIcon size={15} /> Unit: {unitLabel(material?.unit)}
                    </span>
                  </div>
                </div>
                <div className="compare-head__side">
                  <CitySelect
                    className="city-select--lg"
                    value={urlCity}
                    onChange={(value) => {
                      setCity(value);
                      update({ city: value });
                    }}
                  />
                  <span className="compare-head__updated">
                    Last update {statsData?.lastUpdated ? timeAgo(statsData.lastUpdated) : '—'}
                  </span>
                </div>
              </div>

              <div className="price-strip">
                <div className="price-strip__item price-strip__item--best">
                  <span>Lowest live rate</span>
                  <strong>{formatPrice(statsData?.lowestPrice)}</strong>
                  <small>{perUnit(material?.unit)}</small>
                </div>
                <div className="price-strip__item">
                  <span>Market average</span>
                  <strong>{formatPrice(statsData?.averagePrice)}</strong>
                  <small>across {statsData?.supplierCount} suppliers</small>
                </div>
                <div className="price-strip__item">
                  <span>Highest quote</span>
                  <strong>{formatPrice(statsData?.highestPrice)}</strong>
                  <small>spread of {formatPrice(statsData?.spread)}</small>
                </div>
                <div className="price-strip__item">
                  <span>Save vs average</span>
                  <strong className="is-green">
                    {statsData?.savingPct != null ? `${statsData.savingPct}%` : '—'}
                  </strong>
                  <small>by choosing the lowest quote</small>
                </div>
                <div className="price-strip__item">
                  <span>10-week trend</span>
                  <strong className={statsData?.trendPct > 0 ? 'is-red' : 'is-green'}>
                    <PriceDelta value={statsData?.trendPct} suffix="%" />
                  </strong>
                  <small>average quoted rate</small>
                </div>
              </div>
            </div>
          </section>

          <div className="container compare-body">
            <div className="compare-main">
              <div className="compare-toolbar">
                <div className="compare-toolbar__left">
                  <h2>Supplier quotes</h2>
                  <span className="muted">
                    {offers.length} quote{offers.length === 1 ? '' : 's'}
                    {urlCity ? ` in ${urlCity}` : ' across India'}
                  </span>
                </div>
                <div className="compare-toolbar__right">
                  <div className="segmented" role="tablist" aria-label="Sort quotes">
                    {SORTS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={sort === s.id}
                        className={sort === s.id ? 'is-active' : ''}
                        onClick={() => update({ sort: s.id })}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={stock === 'in_stock'}
                      onChange={(e) => update({ stock: e.target.checked ? 'in_stock' : '' })}
                    />
                    <span className="switch__track" aria-hidden="true" />
                    In stock only
                  </label>
                </div>
              </div>

              <div className="offer-list">
                {visibleOffers.map((offer, index) => {
                  const vsLowest =
                    statsData?.lowestPrice && offer.price > statsData.lowestPrice
                      ? offer.price - statsData.lowestPrice
                      : 0;
                  const vsLowestPct =
                    statsData?.lowestPrice && offer.price > statsData.lowestPrice
                      ? ((offer.price - statsData.lowestPrice) / statsData.lowestPrice) * 100
                      : 0;

                  return (
                    <article key={offer.listingId} className={`offer${offer.isLowest ? ' offer--best' : ''}`}>
                      <div className="offer__rank">
                        {offer.isLowest ? <SparkIcon size={18} /> : <span>{String(index + 1).padStart(2, '0')}</span>}
                      </div>

                      <div className="offer__supplier">
                        <div className="offer__name-row">
                          <Link to={`/suppliers/${offer.supplierId}`} className="offer__name">
                            {offer.companyName}
                          </Link>
                          {offer.verified && <VerifiedTick />}
                          {offer.isLowest && <Badge tone="green">Lowest price</Badge>}
                        </div>
                        <div className="offer__meta">
                          <Rating value={offer.rating} count={offer.reviewCount} compact />
                          <span className="offer__dot" />
                          <span>
                            <PinIcon size={13} /> {offer.city}
                            {offer.distanceKm != null ? ` · ${offer.distanceKm} km` : ''}
                          </span>
                          <span className="offer__dot" />
                          <span>{offer.yearsInBusiness} yrs in trade</span>
                        </div>
                        <div className="offer__tags">
                          <StockPill status={offer.stockStatus} />
                          {offer.deliveryAvailable && (
                            <Badge tone="neutral">
                              <TruckIcon size={13} /> Delivery
                            </Badge>
                          )}
                          <Badge tone="outline">Min {offer.minOrderQty} {unitLabel(material?.unit)}</Badge>
                          <LastUpdated at={offer.updatedAt} />
                        </div>
                        {offer.notes && <p className="offer__notes">“{offer.notes}”</p>}
                      </div>

                      <div className="offer__price">
                        <strong>{formatPrice(offer.price)}</strong>
                        <span>{perUnit(material?.unit)}</span>
                        <div className="offer__price-meta">
                          <PriceDelta value={offer.priceChangePct} />
                          {vsLowest > 0 && (
                            <span className="offer__gap">
                              +{formatPrice(vsLowest)} · {vsLowestPct.toFixed(1)}% above lowest
                            </span>
                          )}
                          {offer.isLowest && <span className="offer__gap is-good">Best available rate</span>}
                        </div>
                      </div>

                      <div className="offer__actions">
                        <Link to={`/suppliers/${offer.supplierId}`} className="btn btn--secondary btn--sm">
                          Profile
                        </Link>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => setModalSupplier(offer)}
                        >
                          <MailIcon size={15} /> Inquiry
                        </button>
                      </div>
                    </article>
                  );
                })}

                {!offers.length && (
                  <div className="empty">
                    <div className="empty__icon">!</div>
                    <h3>No live quotes for this filter</h3>
                    <p>Try another city, or switch off “in stock only”.</p>
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => update({ city: '', stock: '' })}>
                      Show all cities
                    </button>
                  </div>
                )}

                {offers.length > 8 && (
                  <button type="button" className="btn btn--ghost btn--block" onClick={() => setExpanded((v) => !v)}>
                    {expanded ? 'Show fewer quotes' : `Show all ${offers.length} quotes`}
                  </button>
                )}
              </div>
            </div>

            <aside className="compare-side">
              <div className="side-card">
                <div className="side-card__head">
                  <h3>10-week price trend</h3>
                  <span className="muted">Avg / range</span>
                </div>
                <TrendChart points={data?.trend} />
                <div className="trend-legend">
                  <span><i className="legend-line" /> Average quote</span>
                  <span><i className="legend-band" /> Min–max range</span>
                </div>
              </div>

              {lowestOffer && (
                <div className="side-card side-card--highlight">
                  <div className="side-card__head">
                    <h3>Best rate right now</h3>
                    <SparkIcon size={18} />
                  </div>
                  <p className="best-supplier">{lowestOffer.companyName}</p>
                  <div className="best-price">
                    <strong>{formatPrice(lowestOffer.price)}</strong>
                    <span>{perUnit(material?.unit)}</span>
                  </div>
                  <p className="side-card__note">
                    {lowestOffer.city}
                    {lowestOffer.distanceKm != null ? ` · ${lowestOffer.distanceKm} km away` : ''} · updated{' '}
                    {timeAgo(lowestOffer.updatedAt)}
                  </p>
                  <div className="side-card__actions">
                    <button
                      type="button"
                      className="btn btn--primary btn--block"
                      onClick={() => setModalSupplier(lowestOffer)}
                    >
                      <MailIcon size={15} /> Request this quote
                    </button>
                    <Link to={`/suppliers/${lowestOffer.supplierId}`} className="btn btn--ghost btn--block btn--sm">
                      View supplier catalogue
                    </Link>
                  </div>
                </div>
              )}

              <div className="side-card">
                <div className="side-card__head">
                  <h3>City-wise lowest</h3>
                  <PinIcon size={16} />
                </div>
                <ul className="city-prices">
                  {(data?.cities || []).slice(0, 8).map((c) => (
                    <li key={c.city}>
                      <button
                        type="button"
                        className={c.city === urlCity ? 'is-active' : ''}
                        onClick={() => {
                          setCity(c.city);
                          update({ city: c.city });
                        }}
                      >
                        <span>{c.city}</span>
                        <strong>{formatPrice(c.lowestPrice)}</strong>
                        <small>{c.suppliers} suppliers</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="side-card side-card--soft">
                <ShieldIcon size={20} />
                <h3>How to read these rates</h3>
                <p>
                  Prices are dealer-reported, ex-yard and GST-inclusive unless the supplier notes otherwise.
                  Freight, loading and unloading may be extra — confirm in your inquiry.
                </p>
              </div>
            </aside>
          </div>

          <div className="container">
            <div className="compare-foot-note">
              <BookmarkIcon size={16} />
              <span>
                Save suppliers you trust from their profile page. Your saved list lives in the{' '}
                <Link to={user ? '/dashboard#saved' : '/login'}>contractor dashboard</Link>.
              </span>
            </div>
          </div>
        </>
      )}

      <InquiryModal
        open={Boolean(modalSupplier)}
        onClose={() => setModalSupplier(null)}
        // `modalSupplier` is an offer row, which carries `supplierId` rather than
        // `id`; map it to the supplier shape the modal expects.
        supplier={modalSupplier ? { ...modalSupplier, id: modalSupplier.supplierId } : { id: 0, companyName: '' }}
        material={material ? { ...material, id: material.id } : null}
        onSent={refetch}
      />
    </div>
  );
}
