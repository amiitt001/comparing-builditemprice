import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { CITIES } from '../db/data.js';
import { asyncHandler, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { haversineKm, median, percentChange, round1 } from '../lib/geo.js';

const router = Router();

const listQuery = z.object({
  search: z.string().trim().max(80).optional().default(''),
  category: z.string().trim().max(60).optional().default(''),
  city: z.string().trim().max(60).optional().default(''),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z
    .enum(['price_low', 'price_high', 'name', 'updated', 'popular', 'savings'])
    .optional()
    .default('popular'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(48).optional().default(9),
});

const detailQuery = z.object({
  city: z.string().trim().max(60).optional().default(''),
  sort: z.enum(['price', 'rating', 'distance', 'updated']).optional().default('price'),
  stock: z.enum(['all', 'in_stock']).optional().default('all'),
});

const SORT_SQL = {
  price_low: 'a.lowest_price ASC NULLS LAST',
  price_high: 'a.lowest_price DESC NULLS LAST',
  name: 'm.name ASC',
  updated: 'a.last_updated DESC NULLS LAST',
  popular: 'a.offer_count DESC, m.name ASC',
  savings: '(a.highest_price - a.lowest_price) DESC NULLS LAST',
};

function baseCte(cityParam) {
  return `
    WITH offer_base AS (
      SELECT l.id AS listing_id, l.material_id, l.price, l.updated_at,
             s.id AS supplier_id, s.company_name, s.city AS supplier_city, s.rating, s.verified
      FROM listings l
      JOIN suppliers s ON s.id = l.supplier_id
      WHERE l.stock_status <> 'out_of_stock'
        AND (${cityParam}::text IS NULL OR s.city = ${cityParam}::text)
    ),
    agg AS (
      SELECT material_id,
             min(price)::float8 AS lowest_price,
             max(price)::float8 AS highest_price,
             avg(price)::float8 AS avg_price,
             count(*)::int AS offer_count,
             count(DISTINCT supplier_id)::int AS supplier_count,
             max(updated_at) AS last_updated
      FROM offer_base
      GROUP BY material_id
    ),
    lowest AS (
      SELECT DISTINCT ON (material_id)
             material_id, supplier_id, company_name, supplier_city, rating, verified, price::float8 AS price
      FROM offer_base
      ORDER BY material_id, price ASC, rating DESC
    ),
    trend AS (
      SELECT l.material_id,
             avg(ph.price) FILTER (WHERE ph.recorded_at > now() - interval '10 days')::float8 AS recent,
             avg(ph.price) FILTER (
               WHERE ph.recorded_at <= now() - interval '10 days'
                 AND ph.recorded_at > now() - interval '50 days'
             )::float8 AS prior
      FROM price_history ph
      JOIN listings l ON l.id = ph.listing_id
      JOIN suppliers s ON s.id = l.supplier_id
      WHERE (${cityParam}::text IS NULL OR s.city = ${cityParam}::text)
      GROUP BY l.material_id
    )
  `;
}

const SELECT_BODY = `
  SELECT m.id, m.name, m.slug, m.category, m.brand, m.unit, m.unit_note, m.specification,
         m.description, m.accent,
         a.lowest_price, a.highest_price, a.avg_price, a.offer_count, a.supplier_count, a.last_updated,
         lo.supplier_id AS lowest_supplier_id, lo.company_name AS lowest_supplier_name,
         lo.supplier_city AS lowest_supplier_city, lo.rating AS lowest_supplier_rating,
         lo.verified AS lowest_supplier_verified,
         t.recent, t.prior
  FROM materials m
  JOIN agg a ON a.material_id = m.id
  JOIN lowest lo ON lo.material_id = m.id
  LEFT JOIN trend t ON t.material_id = m.id
`;

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = parse(listQuery, req.query, 'Invalid filter values');
    const params = [];
    const conditions = [];

    const cityName = q.city || null;
    params.push(cityName);
    const cityParam = `$${params.length}`;

    if (q.search) {
      for (const token of q.search.split(/\s+/).filter(Boolean).slice(0, 4)) {
        params.push(`%${token}%`);
        const p = `$${params.length}`;
        conditions.push(
          `(m.name ILIKE ${p} OR m.brand ILIKE ${p} OR m.category ILIKE ${p} OR m.specification ILIKE ${p})`,
        );
      }
    }

    if (q.category) {
      params.push(q.category);
      conditions.push(`m.category = $${params.length}`);
    }

    if (q.minPrice !== undefined) {
      params.push(q.minPrice);
      conditions.push(`a.lowest_price >= $${params.length}`);
    }
    if (q.maxPrice !== undefined) {
      params.push(q.maxPrice);
      conditions.push(`a.lowest_price <= $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const cte = baseCte(cityParam);
    const sort = SORT_SQL[q.sort] || SORT_SQL.popular;

    const listParams = [...params, q.limit, (q.page - 1) * q.limit];
    const rows = await db.many(
      `${cte} ${SELECT_BODY} ${where} ORDER BY ${sort} LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const total = await db.scalar(`${cte} SELECT count(*)::int AS total FROM (${SELECT_BODY} ${where}) x`, params);

    res.json({
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        category: r.category,
        brand: r.brand,
        unit: r.unit,
        unitNote: r.unit_note,
        specification: r.specification,
        description: r.description,
        accent: r.accent,
        offerCount: r.offer_count,
        supplierCount: r.supplier_count,
        lowestPrice: r.lowest_price,
        highestPrice: r.highest_price,
        avgPrice: r.avg_price == null ? null : round1(r.avg_price),
        lastUpdated: r.last_updated,
        priceChangePct: percentChange(r.recent, r.prior),
        lowestSupplier: r.lowest_supplier_id
          ? {
              id: r.lowest_supplier_id,
              companyName: r.lowest_supplier_name,
              city: r.lowest_supplier_city,
              rating: Number(r.lowest_supplier_rating),
              verified: r.lowest_supplier_verified,
            }
          : null,
      })),
      meta: {
        total,
        page: q.page,
        limit: q.limit,
        pages: Math.max(1, Math.ceil(total / q.limit)),
        city: cityName,
        sort: q.sort,
      },
    });
  }),
);

router.get(
  '/:slug',
  asyncHandler(async (req, res) => {
    const { slug } = req.params;
    const q = parse(detailQuery, req.query, 'Invalid filter values');

    const material = await db.one('SELECT * FROM materials WHERE slug = $1', [slug]);
    if (!material) throw notFound('That material could not be found');

    const city = q.city ? CITIES.find((c) => c.city.toLowerCase() === q.city.toLowerCase()) : null;
    const cityName = city?.city || null;

    const offerRows = await db.many(
      `SELECT l.id AS listing_id, l.price::float8 AS price, l.stock_status, l.min_order_qty,
              l.delivery_available, l.notes, l.updated_at,
              s.id AS supplier_id, s.company_name, s.city, s.state, s.rating, s.review_count,
              s.verified, s.years_in_business, s.delivery_radius_km, s.lat, s.lng,
              (SELECT ph.price::float8 FROM price_history ph
                WHERE ph.listing_id = l.id AND ph.recorded_at < now() - interval '4 days'
                ORDER BY ph.recorded_at DESC LIMIT 1) AS prev_price
       FROM listings l
       JOIN suppliers s ON s.id = l.supplier_id
       WHERE l.material_id = $1
         AND ($2::text IS NULL OR s.city = $2::text)
         AND ($3::text = 'all' OR l.stock_status <> 'out_of_stock')
       ORDER BY l.price ASC`,
      [material.id, cityName, q.stock],
    );

    const inStockPrices = offerRows
      .filter((o) => o.stock_status !== 'out_of_stock')
      .map((o) => Number(o.price));

    const lowest = inStockPrices.length ? Math.min(...inStockPrices) : null;
    const highest = inStockPrices.length ? Math.max(...inStockPrices) : null;
    const average = inStockPrices.length
      ? inStockPrices.reduce((a, b) => a + b, 0) / inStockPrices.length
      : null;

    const offers = offerRows.map((o) => {
      const distance = city ? haversineKm(city, { lat: o.lat, lng: o.lng }) : null;
      return {
        listingId: o.listing_id,
        supplierId: o.supplier_id,
        companyName: o.company_name,
        city: o.city,
        state: o.state,
        rating: Number(o.rating),
        reviewCount: o.review_count,
        verified: o.verified,
        yearsInBusiness: o.years_in_business,
        deliveryRadiusKm: o.delivery_radius_km,
        price: o.price,
        prevPrice: o.prev_price,
        priceChangePct: percentChange(o.price, o.prev_price),
        stockStatus: o.stock_status,
        minOrderQty: o.min_order_qty,
        deliveryAvailable: o.delivery_available,
        notes: o.notes,
        updatedAt: o.updated_at,
        distanceKm: distance == null ? null : round1(distance),
        isLowest: lowest != null && Number(o.price) === lowest && o.stock_status !== 'out_of_stock',
      };
    });

    offers.sort((a, b) => {
      switch (q.sort) {
        case 'rating':
          return b.rating - a.rating || a.price - b.price;
        case 'distance':
          return (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || a.price - b.price;
        case 'updated':
          return new Date(b.updatedAt) - new Date(a.updatedAt);
        default:
          return a.price - b.price;
      }
    });

    const trendRows = await db.many(
      `SELECT date_trunc('week', ph.recorded_at) AS bucket,
              avg(ph.price)::float8 AS avg_price,
              min(ph.price)::float8 AS min_price,
              max(ph.price)::float8 AS max_price,
              count(*)::int AS samples
       FROM price_history ph
       JOIN listings l ON l.id = ph.listing_id
       JOIN suppliers s ON s.id = l.supplier_id
       WHERE l.material_id = $1
         AND ($2::text IS NULL OR s.city = $2::text)
       GROUP BY bucket
       ORDER BY bucket ASC`,
      [material.id, cityName],
    );

    const latestTrend = trendRows[trendRows.length - 1];
    const firstTrend = trendRows[0];

    const citiesWithStock = await db.many(
      `SELECT s.city, count(*)::int AS suppliers, min(l.price)::float8 AS lowest_price
       FROM listings l JOIN suppliers s ON s.id = l.supplier_id
       WHERE l.material_id = $1 AND l.stock_status <> 'out_of_stock'
       GROUP BY s.city ORDER BY s.city`,
      [material.id],
    );

    res.json({
      data: {
        material: {
          id: material.id,
          name: material.name,
          slug: material.slug,
          category: material.category,
          brand: material.brand,
          unit: material.unit,
          unitNote: material.unit_note,
          specification: material.specification,
          description: material.description,
          accent: material.accent,
        },
        offers,
        stats: {
          supplierCount: offers.filter((o) => o.stockStatus !== 'out_of_stock').length,
          lowestPrice: lowest,
          highestPrice: highest,
          averagePrice: average == null ? null : round1(average),
          medianPrice: median(inStockPrices),
          spread: lowest != null && highest != null ? round1(highest - lowest) : null,
          savingPct:
            average && lowest != null && average > 0
              ? round1(((average - lowest) / average) * 100)
              : null,
          lastUpdated: offers.length
            ? offers.map((o) => o.updatedAt).sort((a, b) => new Date(b) - new Date(a))[0]
            : null,
          trendPct: latestTrend ? percentChange(latestTrend.avg_price, firstTrend?.avg_price) : null,
        },
        trend: trendRows.map((t) => ({
          week: t.bucket,
          avgPrice: t.avg_price == null ? null : round1(t.avg_price),
          minPrice: t.min_price == null ? null : round1(t.min_price),
          maxPrice: t.max_price == null ? null : round1(t.max_price),
          samples: t.samples,
        })),
        cities: citiesWithStock.map((c) => ({
          city: c.city,
          suppliers: c.suppliers,
          lowestPrice: c.lowest_price,
        })),
        filters: { city: cityName, sort: q.sort, stock: q.stock },
      },
    });
  }),
);

export default router;
