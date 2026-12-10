import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { useAppData } from '../context/AppDataContext';
import { useAuth } from '../context/AuthContext';
import MaterialCard from '../components/MaterialCard';
import MaterialArt from '../components/MaterialArt';
import CitySelect from '../components/CitySelect';
import { Badge, PriceDelta } from '../components/ui';
import { compactNumber, formatNumber, formatPrice, perUnit } from '../lib/format';
import {
  ArrowRight,
  CheckIcon,
  ChevronRight,
  CompareIcon,
  PinIcon,
  SearchIcon,
  ShieldIcon,
  TrendIcon,
  TruckIcon,
} from '../components/Icons';

const STEPS = [
  {
    title: 'Search a material',
    body: 'Cement, TMT steel, bricks, sand, RMC, tiles — 33 tracked categories with the exact unit and grade.',
    icon: <SearchIcon size={20} />,
  },
  {
    title: 'Compare live quotes',
    body: 'Every verified supplier in your city, ranked by real dealer rates, stock and delivery radius.',
    icon: <CompareIcon size={20} />,
  },
  {
    title: 'Request a quote',
    body: 'Send your quantity and site details in one click. Suppliers reply with a final delivered rate.',
    icon: <TruckIcon size={20} />,
  },
];

export default function Landing() {
  const navigate = useNavigate();
  const { stats, categories, loading: metaLoading, city, setCity } = useAppData();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [heroCity, setHeroCity] = useState(city || '');

  useEffect(() => {
    setHeroCity(city || '');
  }, [city]);

  const homeFor = (role) => (role === 'admin' ? '/admin' : role === 'supplier' ? '/supplier' : '/dashboard');

  const { data: trending, loading } = useApi(
    `/materials?sort=popular&limit=6${city ? `&city=${encodeURIComponent(city)}` : ''}`,
    { deps: [city] },
  );

  const submit = (e) => {
    e.preventDefault();
    setCity(heroCity);
    const params = new URLSearchParams();
    if (query.trim()) params.set('search', query.trim());
    if (heroCity) params.set('city', heroCity);
    navigate(`/materials${params.toString() ? `?${params}` : ''}`);
  };

  const board = (trending?.data || []).slice(0, 4);

  return (
    <div className="landing">
      <section className="hero">
        <div className="hero__bg" aria-hidden="true" />
        <div className="container hero__inner">
          <div className="hero__copy">
            <p className="eyebrow eyebrow--light">
              <span className="pulse-dot" /> Live dealer rates · {formatNumber(stats?.cities || 12)} Indian cities
            </p>
            <h1>
              Know the rate
              <br />
              before you <em>commit.</em>
            </h1>
            <p className="hero__lede">
              BuildPrice puts verified cement, steel, brick, sand and RMC prices from local suppliers
              side by side — so every purchase order starts from a number you can defend.
            </p>

            <form className="hero-search" onSubmit={submit} role="search">
              <div className="hero-search__field">
                <SearchIcon size={18} />
                <input
                  type="search"
                  placeholder="Search cement, TMT 12 mm, M-Sand…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search construction materials"
                />
              </div>
              <div className="hero-search__city">
                <CitySelect id="hero-city" value={heroCity} onChange={setHeroCity} includeAll={false} />
              </div>
              <button type="submit" className="btn btn--primary hero-search__submit">
                Compare rates
              </button>
            </form>

            <div className="hero__quick">
              <span>Popular:</span>
              {['UltraTech OPC 53', 'TMT Fe500D 12 mm', 'M-Sand', 'AAC blocks'].map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => navigate(`/materials?search=${encodeURIComponent(term)}`)}
                >
                  {term}
                </button>
              ))}
            </div>

            <ul className="hero__proof">
              <li>
                <CheckIcon size={15} /> {compactNumber(stats?.materials || 33)} tracked materials
              </li>
              <li>
                <CheckIcon size={15} /> {formatNumber(stats?.verifiedSuppliers || 0)} verified suppliers
              </li>
              <li>
                <CheckIcon size={15} /> {formatNumber(stats?.recentUpdates || 0)} rate updates this week
              </li>
            </ul>
          </div>

          <div className="rate-board">
            <div className="rate-board__head">
              <div>
                <span className="rate-board__live">
                  <span className="pulse-dot" /> Live rate board
                </span>
                <h2>{city || 'All-India'} dealer rates</h2>
              </div>
              <Badge tone="amber">Today</Badge>
            </div>

            <div className="rate-board__list">
              {loading && !board.length
                ? Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="rate-row rate-row--skeleton">
                      <div className="skeleton skeleton--art" />
                      <div className="skeleton skeleton--text" />
                      <div className="skeleton skeleton--price" />
                    </div>
                  ))
                : board.map((m) => (
                    <Link
                      key={m.id}
                      to={`/materials/${m.slug}${city ? `?city=${encodeURIComponent(city)}` : ''}`}
                      className="rate-row"
                    >
                      <MaterialArt accent={m.accent} slug={m.slug} className="art--thumb" label={m.name} />
                      <div className="rate-row__body">
                        <strong>{m.name}</strong>
                        <span>
                          {m.supplierCount} supplier{m.supplierCount === 1 ? '' : 's'}
                          {m.lowestSupplier?.city ? ` · ${m.lowestSupplier.city}` : ''}
                        </span>
                      </div>
                      <div className="rate-row__price">
                        <strong>{formatPrice(m.lowestPrice)}</strong>
                        <span>{perUnit(m.unit)}</span>
                      </div>
                      <PriceDelta value={m.priceChangePct} />
                    </Link>
                  ))}
            </div>

            <div className="rate-board__foot">
              <span>
                <ShieldIcon size={15} /> Supplier-reported, timestamped
              </span>
              <Link to="/materials">
                View all rates <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="stat-band">
        <div className="container stat-band__inner">
          {[
            { value: stats?.suppliers, label: 'Local suppliers listed' },
            { value: stats?.listings, label: 'Live price points' },
            { value: stats?.comparisons, label: 'Comparisons run' },
            { value: stats?.inquiries, label: 'Quotes requested' },
          ].map((s) => (
            <div key={s.label} className="stat-band__item">
              <strong>{metaLoading ? '—' : formatNumber(s.value || 0)}</strong>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="section__head">
          <div>
            <p className="eyebrow">Browse the market</p>
            <h2>Every core material, one rate sheet</h2>
          </div>
          <Link to="/materials" className="btn btn--ghost btn--sm">
            All materials <ChevronRight size={16} />
          </Link>
        </div>

        <div className="category-rail">
          {(categories.length ? categories : Array.from({ length: 8 })).map((c, i) =>
            c?.name ? (
              <Link key={c.name} to={`/materials?category=${encodeURIComponent(c.name)}`} className="category-chip">
                <span className="category-chip__label">{c.name}</span>
                <span className="category-chip__count">{c.materials} materials</span>
                <ChevronRight size={15} />
              </Link>
            ) : (
              <div key={i} className="category-chip category-chip--skeleton" />
            ),
          )}
        </div>
      </section>

      <section className="section section--paper">
        <div className="container">
          <div className="section__head">
            <div>
              <p className="eyebrow">Most compared this month</p>
              <h2>Where builders are saving right now</h2>
            </div>
            <div className="section__head-side">
              <CitySelect className="city-select--inline" />
            </div>
          </div>

          <div className="mcard-grid">
            {loading && !trending ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="mcard mcard--skeleton">
                  <div className="skeleton skeleton--art" />
                  <div className="skeleton skeleton--text" />
                  <div className="skeleton skeleton--text skeleton--short" />
                </div>
              ))
            ) : (
              (trending?.data || []).slice(0, 6).map((m) => <MaterialCard key={m.id} material={m} city={city} />)
            )}
          </div>
        </div>
      </section>

      <section className="section container" id="how-it-works">
        <div className="section__head">
          <div>
            <p className="eyebrow">How it works</p>
            <h2>Three steps from enquiry to purchase order</h2>
          </div>
        </div>
        <div className="steps">
          {STEPS.map((step, i) => (
            <article key={step.title} className="step">
              <span className="step__num">0{i + 1}</span>
              <span className="step__icon">{step.icon}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="split">
          <div className="split__copy">
            <p className="eyebrow">For contractors</p>
            <h2>A dashboard built around your next pour</h2>
            <p>
              Save the suppliers you trust, keep every quote in one thread, and watch which materials
              are drifting before it hits your budget. No spreadsheets, no missed callbacks.
            </p>
            <ul className="checklist">
              <li><CheckIcon size={16} /> Bookmark suppliers and revisit their live catalogue</li>
              <li><CheckIcon size={16} /> Compare up to 30+ quotes for the same grade and unit</li>
              <li><CheckIcon size={16} /> Track rate movement over the last ten weeks</li>
            </ul>
            <div className="split__actions">
              <Link to={user ? homeFor(user.role) : '/register'} className="btn btn--dark">
                {user
                  ? user.role === 'supplier'
                    ? 'Open supplier studio'
                    : user.role === 'admin'
                      ? 'Open admin panel'
                      : 'Open dashboard'
                  : 'Create contractor account'}{' '}
                <ArrowRight size={16} />
              </Link>
              <Link to="/materials" className="btn btn--ghost">
                Explore rates
              </Link>
            </div>
          </div>

          <div className="split__panel">
            <div className="mini-panel">
              <div className="mini-panel__head">
                <span>Rate movement · 10 weeks</span>
                <TrendIcon size={16} />
              </div>
              <div className="mini-panel__rows">
                {(trending?.data || []).slice(0, 4).map((m) => (
                  <div key={m.id} className="mini-row">
                    <span className="mini-row__dot" data-accent={m.accent} />
                    <span className="mini-row__name">{m.name}</span>
                    <PriceDelta value={m.priceChangePct} />
                    <strong>{formatPrice(m.lowestPrice)}</strong>
                  </div>
                ))}
              </div>
              <div className="mini-panel__note">
                <PinIcon size={14} /> Rates shown for {city || 'all cities'} · updated by suppliers
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container">
        <div className="supplier-cta">
          <div>
            <p className="eyebrow eyebrow--light">For suppliers &amp; dealers</p>
            <h2>Your yard rates, in front of every builder in the city.</h2>
            <p>
              Publish your catalogue once, update prices in seconds, and receive structured inquiries
              instead of unanswered phone calls. Verification is free.
            </p>
          </div>
          <div className="supplier-cta__actions">
            <Link to="/register?role=supplier" className="btn btn--primary">
              List your business <ArrowRight size={16} />
            </Link>
            <Link to="/suppliers" className="btn btn--outline-light">
              See the directory
            </Link>
          </div>
        </div>
      </section>

      <section className="section container">
        <div className="trust-row">
          <div className="trust-card">
            <ShieldIcon size={22} />
            <h3>Verified suppliers</h3>
            <p>GSTIN and contact details reviewed by the BuildPrice admin team before a verified badge is issued.</p>
          </div>
          <div className="trust-card">
            <TrendIcon size={22} />
            <h3>Timestamped pricing</h3>
            <p>Every quote carries a last-updated time and a 10-week history, so you know how fresh the number is.</p>
          </div>
          <div className="trust-card">
            <TruckIcon size={22} />
            <h3>Delivery-aware</h3>
            <p>Distance from your city, delivery radius and minimum order quantity are shown on every listing.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
