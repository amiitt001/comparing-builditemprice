import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { useLocation } from '../context/LocationContext';
import MaterialArt from './MaterialArt';
import { Avatar, Badge, EmptyState, ErrorState, Pagination, Rating, VerifiedTick } from './ui';
import { ArrowRight, LocateIcon, PinIcon } from './Icons';
import { formatPrice, perUnit } from '../lib/format';

/**
 * Nearby supplier results. Reads the in-memory location + radius from
 * LocationContext and queries GET /api/suppliers/nearby. Renders supplier name,
 * business location, distance, available materials with prices and a profile
 * link — nearest first.
 */
export default function NearbySuppliers({
  category = '',
  material = '',
  limit = 6,
  title = 'Nearest suppliers',
  subtitle = 'Confirmed locations, sorted by distance from you',
  showViewAll = false,
  onLocated,
}) {
  const { coords, radiusKm } = useLocation();
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [coords?.lat, coords?.lng, radiusKm, category, material]);

  const path = useMemo(() => {
    if (!coords) return null;
    const qs = new URLSearchParams();
    qs.set('lat', String(coords.lat));
    qs.set('lng', String(coords.lng));
    qs.set('radiusKm', String(radiusKm));
    if (category) qs.set('category', category);
    if (material) qs.set('material', material);
    qs.set('page', String(page));
    qs.set('limit', String(limit));
    return `/suppliers/nearby?${qs.toString()}`;
  }, [coords, radiusKm, category, material, page, limit]);

  const { data, loading, error, refetch } = useApi(path, { deps: [path] });

  if (!coords) {
    return (
      <EmptyState
        icon={<LocateIcon size={22} />}
        title="Set your location to see nearby suppliers"
        body="Use “Detect my location” or pick a city to sort suppliers by distance."
      />
    );
  }

  if (error) {
    return <ErrorState error={error} onRetry={refetch} title="Could not load nearby suppliers" />;
  }

  const rows = data?.data || [];

  return (
    <section className="nearby" aria-label={title}>
      <div className="nearby__head">
        <div>
          <h2>{title}</h2>
          <p className="muted">{subtitle} · within {radiusKm} km</p>
        </div>
        {showViewAll && (
          <Link to="/suppliers?nearby=1" className="text-link">
            View all nearby <ArrowRight size={14} />
          </Link>
        )}
      </div>

      {loading && !data ? (
        <div className="nearby__list">
          {Array.from({ length: Math.min(limit, 3) }).map((_, i) => (
            <div key={i} className="ncard ncard--skeleton">
              <div className="skeleton skeleton--avatar" />
              <div className="skeleton skeleton--text" />
              <div className="skeleton skeleton--text skeleton--short" />
            </div>
          ))}
        </div>
      ) : !rows.length ? (
        <EmptyState
          icon={<LocateIcon size={22} />}
          title={`No suppliers within ${radiusKm} km`}
          body="Try a wider search radius, or search by city or PIN code."
        />
      ) : (
        <>
          <div className="nearby__list">
            {rows.map((s) => (
              <article key={s.id} className="ncard">
                <div className="ncard__top">
                  <Avatar name={s.companyName} size={46} tone="ink" />
                  <div className="ncard__id">
                    <Link to={`/suppliers/${s.id}`} className="ncard__name">
                      {s.companyName} {s.verified && <VerifiedTick />}
                    </Link>
                    <div className="ncard__sub">
                      <Rating value={s.rating} count={s.reviewCount} compact />
                      <span className="dot-sep" />
                      <span>
                        <PinIcon size={13} /> {s.city}, {s.state}
                      </span>
                    </div>
                  </div>
                  <span className="ncard__distance">
                    <strong>{s.distanceKm}</strong>
                    <small>km away</small>
                  </span>
                </div>

                {s.materials.length > 0 && (
                  <ul className="ncard__materials">
                    {s.materials.map((m) => (
                      <li key={m.listingId}>
                        <Link to={`/materials/${m.slug}`} className="ncard__material">
                          <MaterialArt accent={m.accent} slug={m.slug} className="art--thumb-xs" label={m.name} />
                          <span className="ncard__material-name">{m.name}</span>
                          <span className="ncard__material-price">
                            <strong>{formatPrice(m.price)}</strong>
                            <small>{perUnit(m.unit)}</small>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="ncard__foot">
                  <span className="muted">
                    {s.listingCount} material{s.listingCount === 1 ? '' : 's'} in stock
                    {s.lowestPrice != null ? ` · from ${formatPrice(s.lowestPrice)}` : ''}
                  </span>
                  <div className="ncard__actions">
                    {s.verified && <Badge tone="green">Verified</Badge>}
                    <Link to={`/suppliers/${s.id}`} className="btn btn--secondary btn--sm">
                      Profile
                    </Link>
                    <Link to={`/suppliers/${s.id}#catalogue`} className="btn btn--primary btn--sm">
                      View rates
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}

      <p className="nearby__note">
        <PinIcon size={14} /> Distances are straight-line estimates from your location. Only suppliers
        with a confirmed business location are shown.
      </p>
    </section>
  );
}
