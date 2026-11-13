import { Router } from 'express';
import { db } from '../db/index.js';
import { CITIES } from '../db/data.js';
import { asyncHandler } from '../lib/errors.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const categories = await db.many(`
      SELECT m.category AS name, count(*)::int AS materials,
             (SELECT count(DISTINCT l.supplier_id)::int FROM listings l
               JOIN materials mm ON mm.id = l.material_id WHERE mm.category = m.category) AS suppliers
      FROM materials m
      GROUP BY m.category
      ORDER BY m.category
    `);

    const cityRows = await db.many(`
      SELECT city, state, count(*)::int AS suppliers, avg(rating)::float8 AS avg_rating
      FROM suppliers GROUP BY city, state ORDER BY suppliers DESC
    `);

    const cities = cityRows
      .map((c) => {
        const meta = CITIES.find((x) => x.city === c.city);
        return {
          city: c.city,
          state: c.state,
          suppliers: c.suppliers,
          avgRating: Math.round(c.avg_rating * 10) / 10,
          lat: meta?.lat ?? null,
          lng: meta?.lng ?? null,
        };
      })
      .sort((a, b) => a.city.localeCompare(b.city));

    const stats = await db.one(`
      SELECT
        (SELECT count(*)::int FROM suppliers) AS suppliers,
        (SELECT count(*)::int FROM suppliers WHERE verified) AS verified_suppliers,
        (SELECT count(*)::int FROM materials) AS materials,
        (SELECT count(*)::int FROM listings) AS listings,
        (SELECT count(DISTINCT city)::int FROM suppliers) AS cities,
        (SELECT count(*)::int FROM comparisons) AS comparisons,
        (SELECT count(*)::int FROM inquiries) AS inquiries,
        (SELECT max(updated_at) FROM listings) AS last_update,
        (SELECT count(*)::int FROM listings WHERE updated_at > now() - interval '7 days') AS recent_updates
    `);

    const priceRange = await db.one(`
      SELECT min(price)::float8 AS min_price, max(price)::float8 AS max_price FROM listings
    `);

    res.json({
      data: {
        categories: categories.map((c) => ({
          name: c.name,
          materials: c.materials,
          suppliers: c.suppliers,
        })),
        cities,
        stats: {
          suppliers: stats.suppliers,
          verifiedSuppliers: stats.verified_suppliers,
          materials: stats.materials,
          listings: stats.listings,
          cities: stats.cities,
          comparisons: stats.comparisons,
          inquiries: stats.inquiries,
          lastUpdate: stats.last_update,
          recentUpdates: stats.recent_updates,
          priceRange: { min: priceRange.min_price, max: priceRange.max_price },
        },
      },
    });
  }),
);

export default router;
