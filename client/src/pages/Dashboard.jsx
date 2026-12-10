import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useAppData } from '../context/AppDataContext';
import { useLocation } from '../context/LocationContext';
import LocationBar from '../components/LocationBar';
import NearbySuppliers from '../components/NearbySuppliers';
import {
  Avatar,
  Badge,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PriceDelta,
  Rating,
  StatCard,
  VerifiedTick,
} from '../components/ui';
import {
  ArrowRight,
  BookmarkIcon,
  ChartIcon,
  CompareIcon,
  MailIcon,
  PinIcon,
  SparkIcon,
  TrendIcon,
} from '../components/Icons';
import { formatNumber, formatPrice, timeAgo, unitLabel } from '../lib/format';

export default function Dashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { city } = useAppData();
  const { active: locationActive } = useLocation();
  const { data, loading, error, refetch } = useApi('/dashboard', { deps: [] });

  const stats = data?.stats;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page dashboard">
      <div className="container">
        <div className="dash-head">
          <div>
            <p className="eyebrow">Contractor workspace</p>
            <h1>
              {greeting}, {user?.name.split(' ')[0]}.
            </h1>
            <p className="dash-head__sub">
              {city ? `Rates reflect ${city}. ` : ''}Here is what moved since your last visit.
            </p>
          </div>
          <div className="dash-head__actions">
            <Link to="/materials" className="btn btn--primary">
              <CompareIcon size={16} /> Compare materials
            </Link>
            <Link to="/inquiries" className="btn btn--secondary">
              <MailIcon size={16} /> My inquiries
            </Link>
          </div>
        </div>

        {user && (!user.city || !user.phone) && (
          <div className="dash-onboarding" role="region" aria-label="Complete your profile">
            <div>
              <strong>Finish setting up your profile</strong>
              <p>
                {!user.city && !user.phone
                  ? 'Add your city and mobile number so suppliers can send accurate local quotes.'
                  : !user.city
                    ? 'Select your city so local rates and nearby suppliers match your site.'
                    : 'Add and verify your mobile number before sending quote inquiries.'}
              </p>
            </div>
            <Link to="/account" className="btn btn--primary btn--sm">
              Complete profile <ArrowRight size={15} />
            </Link>
          </div>
        )}

        {error ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : loading && !data ? (
          <LoadingBlock rows={4} />
        ) : (
          <>
            <div className="stat-grid">
              <StatCard
                label="Saved suppliers"
                value={formatNumber(stats?.bookmarks ?? 0)}
                hint="in your shortlist"
                icon={<BookmarkIcon size={18} />}
              />
              <StatCard
                label="Open inquiries"
                value={formatNumber(stats?.openInquiries ?? 0)}
                hint={`${formatNumber(stats?.inquiries ?? 0)} total requested`}
                icon={<MailIcon size={18} />}
              />
              <StatCard
                label="Comparisons · 30 days"
                value={formatNumber(stats?.comparisons30d ?? 0)}
                hint="materials reviewed"
                icon={<ChartIcon size={18} />}
              />
              <StatCard
                label="Marketplace"
                value={formatNumber(stats?.marketplaceListings ?? 0)}
                hint="live quotes to compare"
                icon={<SparkIcon size={18} />}
              />
            </div>

            <div className="dash-nearby">
              <LocationBar
                heading="Suppliers near you"
                hint="Detect your location to see the closest yards and the rates they have in stock."
                onPincode={(pin) => navigate(`/suppliers?pincode=${encodeURIComponent(pin)}`)}
              />
              {locationActive && <NearbySuppliers limit={3} showViewAll />}
            </div>

            <div className="dash-grid">
              <section className="panel" id="saved">
                <div className="panel__head">
                  <div>
                    <h2>Saved suppliers</h2>
                    <p className="muted">Your shortlist for repeat orders</p>
                  </div>
                  <Link to="/suppliers" className="text-link">
                    Find more <ArrowRight size={14} />
                  </Link>
                </div>

                {!data?.savedSuppliers?.length ? (
                  <EmptyState
                    title="No saved suppliers yet"
                    body="Save suppliers from their profile page to keep their rates and contacts one click away."
                    action={
                      <Link to="/suppliers" className="btn btn--primary btn--sm">
                        Browse the directory
                      </Link>
                    }
                    icon={<BookmarkIcon size={22} />}
                  />
                ) : (
                  <div className="saved-list">
                    {data.savedSuppliers.map((s) => (
                      <Link key={s.id} to={`/suppliers/${s.id}`} className="saved-row">
                        <Avatar name={s.companyName} size={42} tone="ink" />
                        <div className="saved-row__body">
                          <strong>
                            {s.companyName} {s.verified && <VerifiedTick />}
                          </strong>
                          <span>
                            <PinIcon size={13} /> {s.city} · {s.listingCount} materials
                          </span>
                        </div>
                        <Rating value={s.rating} count={s.reviewCount} compact />
                        <ArrowRight size={16} className="saved-row__arrow" />
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel__head">
                  <div>
                    <h2>Recent inquiries</h2>
                    <p className="muted">Quotes you requested from suppliers</p>
                  </div>
                  <Link to="/inquiries" className="text-link">
                    View all <ArrowRight size={14} />
                  </Link>
                </div>

                {!data?.recentInquiries?.length ? (
                  <EmptyState
                    title="No inquiries yet"
                    body="Open a material comparison and request a quote from the best-priced supplier."
                    action={
                      <Link to="/materials" className="btn btn--primary btn--sm">
                        Compare a material
                      </Link>
                    }
                    icon={<MailIcon size={22} />}
                  />
                ) : (
                  <ul className="inquiry-mini">
                    {data.recentInquiries.map((i) => (
                      <li key={i.id}>
                        <div className="inquiry-mini__top">
                          <Link to={`/suppliers/${i.supplier.id}`}>{i.supplier.companyName}</Link>
                          <Badge
                            tone={i.status === 'open' ? 'amber' : i.status === 'responded' ? 'green' : 'neutral'}
                            dot
                          >
                            {i.status === 'open' ? 'Awaiting reply' : i.status === 'responded' ? 'Responded' : 'Closed'}
                          </Badge>
                        </div>
                        <p>
                          {i.materialName || 'General inquiry'} · {i.supplier.city}
                        </p>
                        <span className="inquiry-mini__time">{timeAgo(i.createdAt)}</span>
                        {i.response && <p className="inquiry-mini__reply">“{i.response}”</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <div className="dash-grid dash-grid--reverse">
              <section className="panel">
                <div className="panel__head">
                  <div>
                    <h2>Biggest price spread</h2>
                    <p className="muted">Same grade, very different quotes</p>
                  </div>
                  <Badge tone="amber">Opportunity</Badge>
                </div>

                <div className="spread-list">
                  {(data?.biggestSpreads || []).map((m) => (
                    <Link key={m.id} to={`/materials/${m.slug}${city ? `?city=${encodeURIComponent(city)}` : ''}`} className="spread-row">
                      <div className="spread-row__name">
                        <strong>{m.name}</strong>
                        <span>
                          {m.suppliers} suppliers · per {unitLabel(m.unit)}
                        </span>
                      </div>
                      <div className="spread-row__prices">
                        <span>{formatPrice(m.lowest)}</span>
                        <div className="spread-bar" aria-hidden="true">
                          <i style={{ width: `${Math.min(100, Math.max(8, (m.spreadPct / 40) * 100))}%` }} />
                        </div>
                        <span>{formatPrice(m.highest)}</span>
                      </div>
                      <Badge tone="green">{m.spreadPct?.toFixed(0)}% gap</Badge>
                    </Link>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel__head">
                  <div>
                    <h2>Rate movement</h2>
                    <p className="muted">Average quote vs the previous month</p>
                  </div>
                  <TrendIcon size={18} />
                </div>

                <div className="mover-list">
                  {(data?.movers || []).map((m) => (
                    <Link
                      key={m.id}
                      to={`/materials/${m.slug}${city ? `?city=${encodeURIComponent(city)}` : ''}`}
                      className="mover-row"
                    >
                      <span className="mover-row__dot" data-accent={m.accent} />
                      <div className="mover-row__name">
                        <strong>{m.name}</strong>
                        <span>
                          {formatPrice(m.previousAvg)} → {formatPrice(m.currentAvg)}
                        </span>
                      </div>
                      <PriceDelta value={m.changePct} />
                    </Link>
                  ))}
                </div>
                <div className="panel__foot-note">
                  A negative number means materials are getting cheaper — a good time to lock a quote.
                </div>
              </section>
            </div>

            <div className="dash-cta">
              <div>
                <h2>Planning the next slab?</h2>
                <p>Compare today’s cement and steel rates across {city || 'your city'} before you call a dealer.</p>
              </div>
              <Link to="/materials?category=Cement" className="btn btn--primary">
                Start comparing <ArrowRight size={16} />
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
