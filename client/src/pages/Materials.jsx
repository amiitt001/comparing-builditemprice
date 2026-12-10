import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApi, useDebounced } from '../hooks/useApi';
import { useAppData } from '../context/AppDataContext';
import { useLocation } from '../context/LocationContext';
import MaterialCard from '../components/MaterialCard';
import CitySelect from '../components/CitySelect';
import LocationBar from '../components/LocationBar';
import { EmptyState, ErrorState, Pagination, Spinner } from '../components/ui';
import { formatNumber } from '../lib/format';
import { nearestCity } from '../lib/geo';
import { CloseIcon, FilterIcon, SearchIcon } from '../components/Icons';

const SORTS = [
  { value: 'popular', label: 'Most compared' },
  { value: 'price_low', label: 'Lowest price first' },
  { value: 'price_high', label: 'Highest price first' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'savings', label: 'Biggest price spread' },
  { value: 'name', label: 'Name A–Z' },
];

export default function Materials() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { categories, cities, city, setCity, stats } = useAppData();
  const { coords } = useLocation();

  const search = params.get('search') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'popular';
  const rawPage = Number(params.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const minPrice = params.get('minPrice') || '';
  const maxPrice = params.get('maxPrice') || '';
  const urlCity = params.get('city') || '';

  const activeCity = urlCity || city;

  const [term, setTerm] = useState(search);
  const debouncedTerm = useDebounced(term, 350);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [priceDraft, setPriceDraft] = useState({ min: minPrice, max: maxPrice });

  useEffect(() => {
    if (urlCity && urlCity !== city) setCity(urlCity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCity]);

  useEffect(() => {
    if (search !== term) setTerm(search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    setPriceDraft({ min: minPrice, max: maxPrice });
  }, [minPrice, maxPrice]);

  useEffect(() => {
    if (!filtersOpen) return undefined;
    document.body.classList.add('has-drawer');
    const onKey = (e) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('has-drawer');
      document.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen]);

  const update = (changes, { resetPage = true } = {}) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, value);
    });
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  // A detected location is mapped to the closest city we price in, so the list
  // shows local rates. The coordinates stay in memory; only the city is stored.
  useEffect(() => {
    if (!coords) return;
    const nearest = nearestCity(cities, coords);
    if (nearest && nearest.city !== (urlCity || city)) {
      setCity(nearest.city);
      update({ city: nearest.city });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coords?.lat, coords?.lng, cities]);

  useEffect(() => {
    if (debouncedTerm === search) return;
    update({ search: debouncedTerm });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedTerm]);

  const query = useMemo(() => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (category) qs.set('category', category);
    if (activeCity) qs.set('city', activeCity);
    if (minPrice) qs.set('minPrice', minPrice);
    if (maxPrice) qs.set('maxPrice', maxPrice);
    qs.set('sort', sort);
    qs.set('page', String(page));
    qs.set('limit', '9');
    return `/materials?${qs.toString()}`;
  }, [search, category, activeCity, minPrice, maxPrice, sort, page]);

  const { data, loading, error, refetch } = useApi(query, {
    deps: [query],
  });

  const hasFilters = Boolean(search || category || minPrice || maxPrice || urlCity || activeCity);

  const clearAll = () => {
    setParams(new URLSearchParams(), { replace: true });
    // The city also lives in the shared app state (header selector and the
    // sidebar filter both write it), so clearing only the URL would leave the
    // list filtered. Reset both sources of truth.
    setCity('');
    setTerm('');
    setPriceDraft({ min: '', max: '' });
  };

  const applyPrice = (e) => {
    e.preventDefault();
    update({ minPrice: priceDraft.min, maxPrice: priceDraft.max });
  };

  return (
    <div className="page page--listing">
      <div className="page-head">
        <div className="container">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <span className="is-current">Materials</span>
          </nav>
          <div className="page-head__row">
            <div>
              <h1>Compare material prices</h1>
              <p>
                {formatNumber(data?.meta?.total ?? stats?.materials ?? 0)} materials ·{' '}
                {formatNumber(stats?.listings ?? 0)} live quotes from verified local suppliers
                {activeCity ? ` in ${activeCity}` : ''}.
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
            </div>
          </div>
        </div>
      </div>

      <div className="container listing">
        {filtersOpen && (
          <button
            type="button"
            className="filters-backdrop"
            aria-label="Close filters"
            onClick={() => setFiltersOpen(false)}
          />
        )}
        <aside className={`filters${filtersOpen ? ' is-open' : ''}`} aria-label="Filters">
          <div className="filters__head">
            <h2>Filters</h2>
            <div className="filters__head-actions">
              {hasFilters && (
                <button type="button" className="text-btn" onClick={clearAll}>
                  Clear all
                </button>
              )}
              <button
                type="button"
                className="icon-btn filters__close"
                onClick={() => setFiltersOpen(false)}
                aria-label="Close filters"
              >
                <CloseIcon size={18} />
              </button>
            </div>
          </div>

          <div className="filter-group">
            <h3>Search</h3>
            <div className="input-icon">
              <SearchIcon size={16} />
              <input
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Material or brand"
                aria-label="Search materials"
              />
            </div>
          </div>

          <div className="filter-group">
            <h3>Category</h3>
            <div className="filter-list">
              <button
                type="button"
                className={`filter-option${!category ? ' is-active' : ''}`}
                onClick={() => update({ category: '' })}
              >
                All materials
                <span>{stats?.materials ?? 0}</span>
              </button>
              {categories.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  className={`filter-option${category === c.name ? ' is-active' : ''}`}
                  onClick={() => update({ category: c.name })}
                >
                  {c.name}
                  <span>{c.materials}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="filter-group">
            <h3>Price per unit (₹)</h3>
            <form className="price-range" onSubmit={applyPrice}>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                placeholder="Min"
                value={priceDraft.min}
                onChange={(e) => setPriceDraft((p) => ({ ...p, min: e.target.value }))}
                aria-label="Minimum price"
              />
              <span>to</span>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                placeholder="Max"
                value={priceDraft.max}
                onChange={(e) => setPriceDraft((p) => ({ ...p, max: e.target.value }))}
                aria-label="Maximum price"
              />
              <button type="submit" className="btn btn--secondary btn--sm">
                Apply
              </button>
            </form>
            <p className="filter-hint">Filters the lowest live quote for each material.</p>
          </div>

          <div className="filter-group">
            <h3>City</h3>
            <div className="filter-list filter-list--scroll">
              <button
                type="button"
                className={`filter-option${!activeCity ? ' is-active' : ''}`}
                onClick={() => {
                  setCity('');
                  update({ city: '' });
                }}
              >
                All cities
              </button>
              {cities.map((c) => (
                <button
                  key={c.city}
                  type="button"
                  className={`filter-option${activeCity === c.city ? ' is-active' : ''}`}
                  onClick={() => {
                    setCity(c.city);
                    update({ city: c.city });
                  }}
                >
                  {c.city}
                  <span>{c.suppliers}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <div className="listing__main">
          <LocationBar
            heading="Show prices near you"
            hint="Detect your location and we'll switch to rates from the closest city."
            onPincode={(pin) => navigate(`/suppliers?pincode=${encodeURIComponent(pin)}`)}
          />

          <div className="listing__bar">
            <button
              type="button"
              className="btn btn--secondary btn--sm filters-toggle"
              onClick={() => setFiltersOpen(true)}
            >
              <FilterIcon size={16} /> Filters
            </button>
            <div className="listing__count">
              {loading ? (
                <span className="inline-loading">
                  <Spinner label="Loading materials" /> Updating rates…
                </span>
              ) : (
                <span>
                  <strong>{formatNumber(data?.meta?.total || 0)}</strong> results
                  {activeCity ? ` in ${activeCity}` : ''}
                </span>
              )}
            </div>
            <label className="select-inline">
              <span>Sort by</span>
              <select value={sort} onChange={(e) => update({ sort: e.target.value })}>
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : loading && !data ? (
            <div className="mcard-grid">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="mcard mcard--skeleton">
                  <div className="skeleton skeleton--art" />
                  <div className="skeleton skeleton--text" />
                  <div className="skeleton skeleton--text skeleton--short" />
                </div>
              ))}
            </div>
          ) : !data?.data?.length ? (
            <EmptyState
              title="No materials match these filters"
              body="Try a broader search term, a different city, or clear the price range."
              action={
                <button type="button" className="btn btn--primary btn--sm" onClick={clearAll}>
                  Clear filters
                </button>
              }
            />
          ) : (
            <>
              <div className="mcard-grid">
                {data.data.map((material) => (
                  <MaterialCard key={material.id} material={material} city={activeCity} />
                ))}
              </div>
              <Pagination meta={data.meta} onPage={(p) => update({ page: String(p) }, { resetPage: false })} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
