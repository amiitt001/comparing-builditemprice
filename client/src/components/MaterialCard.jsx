import { Link } from 'react-router-dom';
import MaterialArt from './MaterialArt';
import { Badge, LastUpdated, PriceDelta, VerifiedTick } from './ui';
import { formatPrice, perUnit, unitLabel } from '../lib/format';
import { ArrowRight, CompareIcon } from './Icons';

export default function MaterialCard({ material, city }) {
  const query = city ? `?city=${encodeURIComponent(city)}` : '';
  return (
    <article className="mcard">
      <Link to={`/materials/${material.slug}${query}`} className="mcard__visual" aria-label={`Compare ${material.name}`}>
        <MaterialArt accent={material.accent} slug={material.slug} label={material.name} />
        {material.priceChangePct !== null && material.priceChangePct !== undefined && (
          <span className="mcard__delta">
            <PriceDelta value={material.priceChangePct} />
          </span>
        )}
        <span className="mcard__category">{material.category}</span>
      </Link>

      <div className="mcard__body">
        <div className="mcard__head">
          <Link to={`/materials/${material.slug}${query}`} className="mcard__title">
            {material.name}
          </Link>
          <p className="mcard__spec">{material.specification}</p>
        </div>

        <div className="mcard__price">
          <div>
            <span className="mcard__from">from</span>
            <strong>{formatPrice(material.lowestPrice)}</strong>
            <span className="mcard__unit">{perUnit(material.unit)}</span>
          </div>
          {material.highestPrice && material.highestPrice > material.lowestPrice && (
            <span className="mcard__spread" title="Highest live quote">
              up to {formatPrice(material.highestPrice)}
            </span>
          )}
        </div>

        <div className="mcard__meta">
          <Badge tone="neutral">
            <CompareIcon size={13} /> {material.supplierCount} supplier{material.supplierCount === 1 ? '' : 's'}
          </Badge>
          {material.lowestSupplier?.verified && <VerifiedTick showLabel />}
        </div>

        <div className="mcard__foot">
          <div className="mcard__seller">
            {material.lowestSupplier ? (
              <>
                <span className="mcard__seller-name">{material.lowestSupplier.companyName}</span>
                <span className="mcard__seller-city">
                  {material.lowestSupplier.city} · best rate
                </span>
              </>
            ) : (
              <span className="mcard__seller-city">No live quotes right now</span>
            )}
            <LastUpdated at={material.lastUpdated} />
          </div>
          <Link to={`/materials/${material.slug}${query}`} className="btn btn--dark btn--sm">
            Compare <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </article>
  );
}
