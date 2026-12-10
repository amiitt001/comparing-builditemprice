import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi, useDebounced } from '../hooks/useApi';
import { useAppData } from '../context/AppDataContext';
import { useLocation } from '../context/LocationContext';
import CitySelect from '../components/CitySelect';
import LocationBar from '../components/LocationBar';
import NearbySuppliers from '../components/NearbySuppliers';
import { Avatar, Badge, EmptyState, ErrorState, Pagination, Rating, Spinner, VerifiedTick } from '../components/ui';
import { formatNumber, timeAgo } from '../lib/format';
import { ArrowRight, MailIcon, PinIcon, SearchIcon, ShieldIcon } from '../components/Icons';

export default function Suppliers() {
  const [params, setParams] = useSearchParams();
  const { categories, city, setCity } = useAppData();
  const { active: locationActive } = useLocation();

  const search = params.get('search') || '';
  const urlCity = params.get('city') || '';
  const activeCity = urlCity || city;
  const verified = params.get('verified') || '';
  const pincode = params.get('pincode') || '';
  const nearby = params.get('nearby') === '1';
  const rawPage = Number(params.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const sort = params.get('sort') || 'rating';

  const [term, setTerm] = useState(search);
  const [nearbyCategory, setNearbyCategory] = useState('');
  const debounced = useDebounced(term, 350);

  const update = (changes, { resetPage = true } = {}) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => {
      if (!v) next.delete(k);
      else next.set(k, v);
    });
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  const clearAll = () => {
    setParams(new URLSearchParams(), { replace: true });
    setCity('');
    setTerm('');
  };

  useEffect(() => {
    if (search !== term) setTerm(search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (debounced !== search) update({ search: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const qs = new URLSearchParams();
  if (search) qs.set('search', search);
  if (activeCity) qs.set('city', activeCity);
  if (verified) qs.set('verified', verified);
  if (pincode) qs.set('pincode', pincode);
  qs.set('sort', sort);
  qs.set('page', String(page));
  qs.set('limit', '12');

  const { data, loading, error, refetch } = useApi(`/suppliers?${qs.toString()}`, { deps: [qs.toString()] });

  return (
    <div className="page">
      <div className="page-head">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <span className="is-current">Suppliers</span>
          </nav>
          <div className="page-head__row">
            <div>
              <h1>{nearby ? 'Suppliers near you' : 'Supplier directory'}</h1>
              <p>
                {nearby
                  ? 'Suppliers sorted by distance from your detected location — with the materials and prices they have in stock.'
                  : `${formatNumber(data?.meta?.total ?? 0)} dealers, stockists and manufacturers${
                      activeCity ? ` in ${activeCity}` : ' across India'
                    } — with live shelf rates and stock.`}
              </p>
            </div>
            <div className="page-head__tools">
              <CitySelect
                className="city-select--lg"
                value={activeCity}
                onChange={(value) => {
                  setCity(value);
                  update({ city: value });
                }}
              />
              <Link to="/register?role=supplier" className="btn btn--dark btn--sm">
                List your business
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="container page">
        {nearby ? (
          <>
            <LocationBar onPincode={(pin) => update({ pincode: pin, nearby: '' })} />
            <div className="chip-row">
              <button
                type="button"
                className={`chip${!nearbyCategory ? ' is-active' : ''}`}
                onClick={() => setNearbyCategory('')}
              >
                All materials
              </button>
              {categories.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  className={`chip${nearbyCategory === c.name ? ' is-active' : ''}`}
                  onClick={() => setNearbyCategory(c.name)}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <NearbySuppliers limit={12} category={nearbyCategory} />
            <button type="button" className="text-link" onClick={() => update({ nearby: '' })}>
              Browse the full directory instead <ArrowRight size={14} />
            </button>
          </>
        ) : (
          <>
            {locationActive && (
              <div className="dash-nearby">
                <NearbySuppliers limit={3} showViewAll />
              </div>
            )}

            <div className="directory-bar">
              <div className="input-icon directory-bar__search">
                <SearchIcon size={17} />
                <input
                  type="search"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder="Search by supplier, city or speciality"
                  aria-label="Search suppliers"
                />
              </div>

              {pincode && (
                <button
                  type="button"
                  className="chip is-active"
                  onClick={() => update({ pincode: '' })}
                  title="Clear PIN code filter"
                >
                  PIN {pincode} ✕
                </button>
              )}

              <div className="segmented segmented--light">
                <button
                  type="button"
                  className={!verified ? 'is-active' : ''}
                  onClick={() => update({ verified: '' })}
                >
                  All suppliers
                </button>
                <button
                  type="button"
                  className={verified === 'true' ? 'is-active' : ''}
                  onClick={() => update({ verified: 'true' })}
                >
                  Verified only
                </button>
              </div>

              <label className="select-inline">
                <span>Sort</span>
                <select value={sort} onChange={(e) => update({ sort: e.target.value })}>
                  <option value="rating">Highest rated</option>
                  <option value="listings">Most listings</option>
                  <option value="distance">Nearest first</option>
                  <option value="name">Name A–Z</option>
                </select>
              </label>
            </div>

            {error ? (
              <ErrorState error={error} onRetry={refetch} />
            ) : loading && !data ? (
              <div className="scard-grid">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="scard scard--skeleton">
                    <div className="skeleton skeleton--avatar" />
                    <div className="skeleton skeleton--text" />
                    <div className="skeleton skeleton--text skeleton--short" />
                  </div>
                ))}
              </div>
            ) : !data?.data?.length ? (
              <EmptyState
                title="No suppliers found"
                body="Try clearing the verified filter, widening your PIN code or searching a nearby city."
                action={
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={clearAll}
                  >
                    Reset filters
                  </button>
                }
              />
            ) : (
              <>
                <div className="scard-grid">
                  {data.data.map((s) => (
                    <article key={s.id} className="scard">
                      <div className="scard__top">
                        <Avatar name={s.companyName} size={48} tone="ink" />
                        <div className="scard__id">
                          <Link to={`/suppliers/${s.id}`} className="scard__name">
                            {s.companyName}
                          </Link>
                          <div className="scard__sub">
                            <Rating value={s.rating} count={s.reviewCount} compact />
                            <span>·</span>
                            <span>{s.reviewCount} reviews</span>
                            {s.verified && <VerifiedTick />}
                          </div>
                        </div>
                      </div>

                      <p className="scard__desc">{s.description}</p>

                      <div className="scard__facts">
                        <span>
                          <PinIcon size={14} /> {s.city}, {s.state}
                          {s.distanceKm != null ? ` · ${s.distanceKm} km` : ''}
                        </span>
                        <span>
                          <ShieldIcon size={14} /> {s.category}
                        </span>
                      </div>

                      <div className="scard__stats">
                        <div>
                          <strong>{s.listingCount}</strong>
                          <span>materials listed</span>
                        </div>
                        <div>
                          <strong>{s.yearsInBusiness} yrs</strong>
                          <span>in business</span>
                        </div>
                        <div>
                          <strong>{s.deliveryRadiusKm} km</strong>
                          <span>delivery radius</span>
                        </div>
                      </div>

                      <div className="scard__foot">
                        <span className="muted">Updated {timeAgo(s.lastUpdate)}</span>
                        <div className="scard__actions">
                          {s.verified && <Badge tone="green">Verified</Badge>}
                          <Link to={`/suppliers/${s.id}`} className="btn btn--secondary btn--sm">
                            Profile
                          </Link>
                          <Link to={`/suppliers/${s.id}#catalogue`} className="btn btn--primary btn--sm">
                            <MailIcon size={14} /> Catalogue
                          </Link>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                <Pagination meta={data.meta} onPage={(p) => update({ page: String(p) }, { resetPage: false })} />
              </>
            )}

            <div className="directory-note">
              <ShieldIcon size={18} />
              <p>
                <strong>Verified</strong> suppliers have had their GSTIN, address and contact details reviewed by
                the BuildPrice team. Rates are still supplier-reported — always confirm freight before ordering.
              </p>
              <Link to="/register?role=supplier" className="text-link">
                Get your business verified <ArrowRight size={14} />
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
