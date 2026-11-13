import { Router } from 'express';
import { db } from '../db/index.js';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth } from '../lib/auth.js';
import { percentChange, round1 } from '../lib/geo.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.auth.userId;

    const stats = await db.one(
      `SELECT
         (SELECT count(*)::int FROM bookmarks WHERE user_id = $1) AS bookmarks,
         (SELECT count(*)::int FROM inquiries WHERE user_id = $1 AND status = 'open') AS open_inquiries,
         (SELECT count(*)::int FROM inquiries WHERE user_id = $1) AS inquiries,
         (SELECT count(*)::int FROM comparisons WHERE user_id = $1
            AND created_at > now() - interval '30 days') AS comparisons_30d,
         (SELECT count(*)::int FROM comparisons WHERE user_id = $1) AS comparisons_total
      `,
      [userId],
    );

    const savedSuppliers = await db.many(
      `SELECT s.id, s.company_name, s.city, s.state, s.category, s.rating, s.review_count,
              s.verified, s.phone,
              (SELECT count(*)::int FROM listings l WHERE l.supplier_id = s.id) AS listing_count,
              b.created_at AS saved_at
       FROM bookmarks b JOIN suppliers s ON s.id = b.supplier_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC
       LIMIT 5`,
      [userId],
    );

    const recentInquiries = await db.many(
      `SELECT i.id, i.status, i.created_at, i.message, i.response,
              s.id AS supplier_id, s.company_name, s.city,
              m.name AS material_name, m.unit AS material_unit
       FROM inquiries i
       JOIN suppliers s ON s.id = i.supplier_id
       LEFT JOIN materials m ON m.id = i.material_id
       WHERE i.user_id = $1
       ORDER BY i.created_at DESC
       LIMIT 5`,
      [userId],
    );

    // Materials with the widest gap between cheapest and costliest live quote.
    const spreads = await db.many(
      `SELECT m.id, m.name, m.slug, m.category, m.unit, m.unit_note, m.accent,
              min(l.price)::float8 AS lowest, max(l.price)::float8 AS highest,
              avg(l.price)::float8 AS average, count(*)::int AS suppliers
       FROM listings l JOIN materials m ON m.id = l.material_id
       WHERE l.stock_status <> 'out_of_stock'
       GROUP BY m.id
       HAVING count(*) >= 4
       ORDER BY ((max(l.price) - min(l.price)) / min(l.price)) DESC
       LIMIT 5`,
      [],
    );

    const movers = await db.many(
      `WITH recent AS (
         SELECT l.material_id,
                avg(ph.price) FILTER (WHERE ph.recorded_at > now() - interval '10 days')::float8 AS now_avg,
                avg(ph.price) FILTER (WHERE ph.recorded_at <= now() - interval '10 days'
                  AND ph.recorded_at > now() - interval '45 days')::float8 AS before_avg
         FROM price_history ph JOIN listings l ON l.id = ph.listing_id
         GROUP BY l.material_id
       )
       SELECT m.id, m.name, m.slug, m.category, m.unit, m.accent, r.now_avg, r.before_avg
       FROM recent r JOIN materials m ON m.id = r.material_id
       WHERE r.before_avg IS NOT NULL AND r.now_avg IS NOT NULL
       ORDER BY abs(r.now_avg - r.before_avg) / r.before_avg DESC
       LIMIT 5`,
    );

    const cityAgg = await db.one(
      `SELECT avg(price)::float8 AS avg_price, count(*)::int AS listings
       FROM listings WHERE stock_status <> 'out_of_stock'`,
    );

    res.json({
      data: {
        stats: {
          bookmarks: stats.bookmarks,
          openInquiries: stats.open_inquiries,
          inquiries: stats.inquiries,
          comparisons30d: stats.comparisons_30d,
          comparisonsTotal: stats.comparisons_total,
          marketplaceListings: cityAgg.listings,
          averageListingPrice: cityAgg.avg_price == null ? null : round1(cityAgg.avg_price),
        },
        savedSuppliers: savedSuppliers.map((s) => ({
          id: s.id,
          companyName: s.company_name,
          city: s.city,
          state: s.state,
          category: s.category,
          rating: Number(s.rating),
          reviewCount: s.review_count,
          verified: s.verified,
          phone: s.phone,
          listingCount: s.listing_count,
          savedAt: s.saved_at,
        })),
        recentInquiries: recentInquiries.map((i) => ({
          id: i.id,
          status: i.status,
          createdAt: i.created_at,
          message: i.message,
          response: i.response,
          supplier: { id: i.supplier_id, companyName: i.company_name, city: i.city },
          materialName: i.material_name,
          materialUnit: i.material_unit,
        })),
        biggestSpreads: spreads.map((s) => ({
          id: s.id,
          name: s.name,
          slug: s.slug,
          category: s.category,
          unit: s.unit,
          unitNote: s.unit_note,
          accent: s.accent,
          lowest: s.lowest,
          highest: s.highest,
          average: round1(s.average),
          suppliers: s.suppliers,
          spreadPct: s.lowest > 0 ? round1(((s.highest - s.lowest) / s.lowest) * 100) : null,
        })),
        movers: movers.map((m) => ({
          id: m.id,
          name: m.name,
          slug: m.slug,
          category: m.category,
          unit: m.unit,
          accent: m.accent,
          currentAvg: round1(m.now_avg),
          previousAvg: round1(m.before_avg),
          changePct: percentChange(m.now_avg, m.before_avg),
        })),
      },
    });
  }),
);

export default router;
