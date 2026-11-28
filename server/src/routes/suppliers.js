import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { CITIES } from '../db/data.js';
import { asyncHandler, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { haversineKm, round1 } from '../lib/geo.js';

const router = Router();

const listQuery = z.object({
  search: z.string().trim().max(80).optional().default(''),
  city: z.string().trim().max(60).optional().default(''),
  category: z.string().trim().max(60).optional().default(''),
  pincode: z.string().trim().max(10).optional().default(''),
  verified: z.enum(['true', 'false']).optional(),
  sort: z.enum(['rating', 'name', 'listings', 'distance']).optional().default('rating'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(48).optional().default(12),
});

const nearbyQuery = z.object({
  lat: z.coerce.number().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
  lng: z.coerce.number().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180'),
  radiusKm: z.coerce
    .number()
    .min(1, 'Radius must be between 1 and 500 km')
    .max(500, 'Radius must be between 1 and 500 km')
    .optional()
    .default(10),
  category: z.string().trim().max(60).optional().default(''),
  material: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(48).optional().default(12),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = parse(listQuery, req.query, 'Invalid filter values');
    const params = [];
    const conditions = ['1 = 1'];

    if (q.search) {
      params.push(`%${q.search}%`);
      const p = `$${params.length}`;
      conditions.push(`(s.company_name ILIKE ${p} OR s.city ILIKE ${p} OR s.category ILIKE ${p} OR s.description ILIKE ${p})`);
    }
    if (q.city) {
      params.push(q.city);
      conditions.push(`s.city = $${params.length}`);
    }
    if (q.category) {
      params.push(q.category);
      conditions.push(`s.category = $${params.length}`);
    }
    if (q.pincode) {
      // Manual fallback for customers without GPS: match suppliers by PIN code
      // (prefix match so a partial code still narrows the list).
      params.push(`${q.pincode}%`);
      conditions.push(`s.pincode LIKE $${params.length}`);
    }
    if (q.verified) {
      params.push(q.verified === 'true');
      conditions.push(`s.verified = $${params.length}`);
    }

    const sortSql = {
      rating: 's.rating DESC, s.review_count DESC',
      name: 's.company_name ASC',
      listings: 'listing_count DESC, s.rating DESC',
      distance: 's.city ASC, s.rating DESC',
    }[q.sort];

    const where = `WHERE ${conditions.join(' AND ')}`;
    const filterParams = [...params];

    // "Nearest first" only has meaning once we know where the buyer is.
    const origin = q.city ? CITIES.find((c) => c.city.toLowerCase() === q.city.toLowerCase()) : null;
    let orderBy = sortSql;
    if (q.sort === 'distance' && origin) {
      params.push(origin.lat, origin.lng);
      const latParam = `$${params.length - 1}`;
      const lngParam = `$${params.length}`;
      orderBy = `(6371 * acos(least(1, greatest(-1,
        sin(radians(${latParam})) * sin(radians(s.lat)) +
        cos(radians(${latParam})) * cos(radians(s.lat)) *
        cos(radians(s.lng) - radians(${lngParam}))
      )))) ASC, s.rating DESC`;
    }

    const listParams = [...params, q.limit, (q.page - 1) * q.limit];

    const rows = await db.many(
      `SELECT s.id, s.company_name, s.description, s.city, s.state, s.category, s.rating,
              s.review_count, s.verified, s.years_in_business, s.delivery_radius_km, s.lat, s.lng,
              s.phone, s.address, count(l.id)::int AS listing_count,
              max(l.updated_at) AS last_update
       FROM suppliers s
       LEFT JOIN listings l ON l.supplier_id = s.id
       ${where}
       GROUP BY s.id
       ORDER BY ${orderBy}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const total = await db.scalar(`SELECT count(*)::int AS total FROM suppliers s ${where}`, filterParams);

    res.json({
      data: rows.map((r) => {
        const distance = origin ? haversineKm(origin, { lat: r.lat, lng: r.lng }) : null;
        return {
          id: r.id,
          companyName: r.company_name,
          description: r.description,
          city: r.city,
          state: r.state,
          category: r.category,
          rating: Number(r.rating),
          reviewCount: r.review_count,
          verified: r.verified,
          yearsInBusiness: r.years_in_business,
          deliveryRadiusKm: r.delivery_radius_km,
          phone: r.phone,
          address: r.address,
          listingCount: r.listing_count,
          lastUpdate: r.last_update,
          distanceKm: distance == null ? null : round1(distance),
        };
      }),
      meta: {
        total,
        page: q.page,
        limit: q.limit,
        pages: Math.max(1, Math.ceil(total / q.limit)),
        sort: q.sort,
      },
    });
  }),
);

router.get(
  '/nearby',
  asyncHandler(async (req, res) => {
    const q = parse(nearbyQuery, req.query, 'Invalid location or radius');

    // Distance (km) from the customer to each supplier, computed with the
    // Haversine great-circle formula. The argument to acos is clamped to
    // [-1, 1] so floating point drift can never raise a domain error.
    const distanceExpr = `(6371 * acos(least(1, greatest(-1,
      sin(radians($1)) * sin(radians(s.lat)) +
      cos(radians($1)) * cos(radians(s.lat)) * cos(radians(s.lng) - radians($2))
    ))))`;

    const params = [q.lat, q.lng];
    const conditions = [
      // Only suppliers whose coordinates have been confirmed by the supplier
      // appear in distance-based results. Never inferred or fabricated.
      's.coords_verified = true',
      's.lat IS NOT NULL',
      's.lng IS NOT NULL',
    ];

    // Optional category / material filters restrict suppliers to those that
    // actually stock a matching, orderable listing.
    const listingFilter = [];
    if (q.category) {
      params.push(q.category);
      listingFilter.push(`m.category = $${params.length}`);
    }
    if (q.material) {
      params.push(`%${q.material}%`);
      listingFilter.push(`(m.name ILIKE $${params.length} OR m.slug ILIKE $${params.length})`);
    }
    if (listingFilter.length) {
      conditions.push(
        `EXISTS (SELECT 1 FROM listings l JOIN materials m ON m.id = l.material_id
                  WHERE l.supplier_id = s.id AND l.stock_status <> 'out_of_stock'
                    AND ${listingFilter.join(' AND ')})`,
      );
    }

    params.push(q.radiusKm);
    const radiusParam = `$${params.length}`;
    const where = `WHERE ${conditions.join(' AND ')} AND ${distanceExpr} <= ${radiusParam}`;

    const listParams = [...params, q.limit, (q.page - 1) * q.limit];
    const rows = await db.many(
      `SELECT s.id, s.company_name, s.description, s.city, s.state, s.category, s.rating,
              s.review_count, s.verified, s.years_in_business, s.delivery_radius_km,
              s.address, s.phone, s.coords_verified,
              ${distanceExpr} AS distance_km
       FROM suppliers s
       ${where}
       ORDER BY distance_km ASC, s.rating DESC, s.id ASC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const total = await db.scalar(`SELECT count(*)::int AS total FROM suppliers s ${where}`, params);

    // Available (orderable) listings and prices for the suppliers on this page.
    const bySupplier = new Map();
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      const lp = [];
      const idList = ids.map((id) => {
        lp.push(id);
        return `$${lp.length}`;
      });
      const lc = [`l.supplier_id IN (${idList.join(', ')})`, `l.stock_status <> 'out_of_stock'`];
      if (q.category) {
        lp.push(q.category);
        lc.push(`m.category = $${lp.length}`);
      }
      if (q.material) {
        lp.push(`%${q.material}%`);
        lc.push(`(m.name ILIKE $${lp.length} OR m.slug ILIKE $${lp.length})`);
      }
      const listingRows = await db.many(
        `SELECT l.supplier_id, l.id AS listing_id, l.price::float8 AS price, l.stock_status,
                l.min_order_qty, l.delivery_available, l.updated_at,
                m.id AS material_id, m.name, m.slug, m.category, m.unit, m.accent
         FROM listings l
         JOIN materials m ON m.id = l.material_id
         WHERE ${lc.join(' AND ')}
         ORDER BY l.supplier_id, l.price ASC`,
        lp,
      );
      for (const l of listingRows) {
        if (!bySupplier.has(l.supplier_id)) bySupplier.set(l.supplier_id, []);
        bySupplier.get(l.supplier_id).push(l);
      }
    }

    res.json({
      data: rows.map((r) => {
        const all = bySupplier.get(r.id) || [];
        const lowest = all.length ? Math.min(...all.map((l) => Number(l.price))) : null;
        return {
          id: r.id,
          companyName: r.company_name,
          description: r.description,
          city: r.city,
          state: r.state,
          address: r.address,
          category: r.category,
          phone: r.phone,
          rating: Number(r.rating),
          reviewCount: r.review_count,
          verified: r.verified,
          yearsInBusiness: r.years_in_business,
          deliveryRadiusKm: r.delivery_radius_km,
          coordsVerified: r.coords_verified,
          distanceKm: round1(Number(r.distance_km)),
          listingCount: all.length,
          lowestPrice: lowest,
          materials: all.slice(0, 8).map((l) => ({
            listingId: l.listing_id,
            materialId: l.material_id,
            name: l.name,
            slug: l.slug,
            category: l.category,
            unit: l.unit,
            accent: l.accent,
            price: l.price,
            stockStatus: l.stock_status,
            minOrderQty: l.min_order_qty,
            deliveryAvailable: l.delivery_available,
            updatedAt: l.updated_at,
          })),
        };
      }),
      meta: {
        total,
        page: q.page,
        limit: q.limit,
        pages: Math.max(1, Math.ceil(total / q.limit)),
        radiusKm: q.radiusKm,
        origin: { lat: q.lat, lng: q.lng },
        sort: 'distance',
        filters: { category: q.category || null, material: q.material || null },
      },
    });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw notFound('Supplier not found');

    const supplier = await db.one(
      `SELECT s.*, u.name AS owner_name
       FROM suppliers s LEFT JOIN users u ON u.id = s.user_id
       WHERE s.id = $1`,
      [id],
    );
    if (!supplier) throw notFound('Supplier not found');

    const listings = await db.many(
      `SELECT l.id AS listing_id, l.price::float8 AS price, l.stock_status, l.min_order_qty,
              l.delivery_available, l.notes, l.updated_at,
              m.id AS material_id, m.name, m.slug, m.category, m.brand, m.unit, m.unit_note, m.accent,
              (SELECT avg(ph.price)::float8 FROM price_history ph WHERE ph.listing_id = l.id) AS avg_price,
              (SELECT ph.price::float8 FROM price_history ph
                 WHERE ph.listing_id = l.id AND ph.recorded_at < now() - interval '4 days'
                 ORDER BY ph.recorded_at DESC LIMIT 1) AS prev_price
       FROM listings l
       JOIN materials m ON m.id = l.material_id
       WHERE l.supplier_id = $1
       ORDER BY m.category, m.name`,
      [id],
    );

    let bookmarked = false;
    if (req.auth) {
      const bm = await db.one('SELECT 1 AS x FROM bookmarks WHERE user_id = $1 AND supplier_id = $2', [
        req.auth.userId,
        id,
      ]);
      bookmarked = Boolean(bm);
    }

    const stats = {
      listingCount: listings.length,
      inStock: listings.filter((l) => l.stock_status === 'in_stock').length,
      categories: [...new Set(listings.map((l) => l.category))],
      lastUpdate: listings.reduce(
        (acc, l) => (!acc || new Date(l.updated_at) > new Date(acc) ? l.updated_at : acc),
        null,
      ),
      inquiryCount: await db.scalar('SELECT count(*)::int AS c FROM inquiries WHERE supplier_id = $1', [id]),
    };

    res.json({
      data: {
        supplier: {
          id: supplier.id,
          companyName: supplier.company_name,
          description: supplier.description,
          address: supplier.address,
          city: supplier.city,
          state: supplier.state,
          pincode: supplier.pincode,
          phone: supplier.phone,
          email: supplier.email,
          website: supplier.website,
          category: supplier.category,
          gstin: supplier.gstin,
          rating: Number(supplier.rating),
          reviewCount: supplier.review_count,
          verified: supplier.verified,
          verifiedAt: supplier.verified_at,
          yearsInBusiness: supplier.years_in_business,
          deliveryRadiusKm: supplier.delivery_radius_km,
          memberSince: supplier.created_at,
          ownerName: supplier.owner_name,
        },
        listings: listings.map((l) => ({
          listingId: l.listing_id,
          materialId: l.material_id,
          name: l.name,
          slug: l.slug,
          category: l.category,
          brand: l.brand,
          unit: l.unit,
          unitNote: l.unit_note,
          accent: l.accent,
          price: l.price,
          avgPrice: l.avg_price == null ? null : round1(l.avg_price),
          stockStatus: l.stock_status,
          minOrderQty: l.min_order_qty,
          deliveryAvailable: l.delivery_available,
          notes: l.notes,
          updatedAt: l.updated_at,
          priceChangePct:
            l.prev_price && Number(l.prev_price) !== 0
              ? round1(((Number(l.price) - Number(l.prev_price)) / Number(l.prev_price)) * 100)
              : null,
        })),
        stats,
        bookmarked,
      },
    });
  }),
);

export default router;
