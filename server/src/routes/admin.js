import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { asyncHandler, badRequest, notFound } from '../lib/errors.js';
import { requireRole } from '../lib/auth.js';
import { validateBody } from '../lib/validate.js';
import { round1 } from '../lib/geo.js';

const router = Router();
router.use(requireRole('admin'));

router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const stats = await db.one(`
      SELECT
        (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM users WHERE role = 'contractor') AS contractors,
        (SELECT count(*)::int FROM users WHERE role = 'supplier') AS supplier_users,
        (SELECT count(*)::int FROM users WHERE status = 'suspended') AS suspended,
        (SELECT count(*)::int FROM suppliers) AS suppliers,
        (SELECT count(*)::int FROM suppliers WHERE verified) AS verified,
        (SELECT count(*)::int FROM suppliers WHERE NOT verified) AS pending,
        (SELECT count(*)::int FROM materials) AS materials,
        (SELECT count(*)::int FROM listings) AS listings,
        (SELECT count(*)::int FROM listings WHERE stock_status = 'out_of_stock') AS out_of_stock,
        (SELECT count(*)::int FROM inquiries) AS inquiries,
        (SELECT count(*)::int FROM inquiries WHERE status = 'open') AS open_inquiries,
        (SELECT count(*)::int FROM comparisons) AS comparisons,
        (SELECT count(*)::int FROM comparisons WHERE created_at > now() - interval '7 days') AS comparisons_7d,
        (SELECT count(*)::int FROM comparisons WHERE created_at > now() - interval '14 days'
           AND created_at <= now() - interval '7 days') AS comparisons_prev_7d,
        (SELECT count(*)::int FROM price_history WHERE recorded_at > now() - interval '7 days') AS updates_7d,
        (SELECT count(*)::int FROM price_history WHERE recorded_at > now() - interval '14 days'
           AND recorded_at <= now() - interval '7 days') AS updates_prev_7d,
        (SELECT count(DISTINCT supplier_id)::int FROM listings
           WHERE updated_at > now() - interval '7 days') AS active_suppliers_7d,
        (SELECT avg(EXTRACT(EPOCH FROM (responded_at - created_at)) / 3600)::float8
           FROM inquiries WHERE responded_at IS NOT NULL) AS avg_response_hours
    `);

    const comparisonSeries = await db.many(`
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
             (SELECT count(*)::int FROM comparisons c
               WHERE c.created_at >= d.day AND c.created_at < d.day + interval '1 day') AS count
      FROM generate_series(
        date_trunc('day', now()) - interval '13 days',
        date_trunc('day', now()),
        interval '1 day'
      ) AS d(day)
      ORDER BY day
    `);

    const topMaterials = await db.many(`
      SELECT m.id, m.name, m.slug, m.category, m.unit, count(c.id)::int AS comparisons
      FROM materials m
      JOIN comparisons c ON c.material_id = m.id
      WHERE c.created_at > now() - interval '30 days'
      GROUP BY m.id
      ORDER BY comparisons DESC
      LIMIT 6
    `);

    const cityDemand = await db.many(`
      SELECT COALESCE(c.city, 'Unspecified') AS city, count(*)::int AS comparisons
      FROM comparisons c
      WHERE c.created_at > now() - interval '30 days'
      GROUP BY c.city
      ORDER BY comparisons DESC
      LIMIT 8
    `);

    const recentUpdates = await db.many(`
      SELECT ph.id, ph.price::float8 AS price, ph.recorded_at AS at,
             m.name AS material_name, m.slug AS material_slug, m.unit,
             s.id AS supplier_id, s.company_name, s.city
      FROM price_history ph
      JOIN listings l ON l.id = ph.listing_id
      JOIN materials m ON m.id = l.material_id
      JOIN suppliers s ON s.id = l.supplier_id
      ORDER BY ph.recorded_at DESC
      LIMIT 12
    `);

    const pendingSuppliers = await db.many(`
      SELECT s.id, s.company_name, s.city, s.state, s.category, s.gstin, s.phone, s.email,
             s.created_at, s.rating, count(l.id)::int AS listings
      FROM suppliers s LEFT JOIN listings l ON l.supplier_id = s.id
      WHERE NOT s.verified
      GROUP BY s.id
      ORDER BY s.created_at DESC
      LIMIT 8
    `);

    const categoryCoverage = await db.many(`
      SELECT m.category,
             count(DISTINCT m.id)::int AS materials,
             count(l.id)::int AS listings,
             (SELECT avg(price)::float8 FROM listings x
               JOIN materials mm ON mm.id = x.material_id
               WHERE mm.category = m.category) AS avg_price
      FROM materials m
      LEFT JOIN listings l ON l.material_id = m.id
      GROUP BY m.category
      ORDER BY m.category
    `);

    res.json({
      data: {
        kpis: {
          users: stats.users,
          contractors: stats.contractors,
          supplierUsers: stats.supplier_users,
          suspended: stats.suspended,
          suppliers: stats.suppliers,
          verifiedSuppliers: stats.verified,
          pendingVerification: stats.pending,
          materials: stats.materials,
          listings: stats.listings,
          outOfStock: stats.out_of_stock,
          inquiries: stats.inquiries,
          openInquiries: stats.open_inquiries,
          comparisons: stats.comparisons,
          comparisons7d: stats.comparisons_7d,
          comparisonsGrowthPct:
            stats.comparisons_prev_7d > 0
              ? round1(((stats.comparisons_7d - stats.comparisons_prev_7d) / stats.comparisons_prev_7d) * 100)
              : null,
          priceUpdates7d: stats.updates_7d,
          priceUpdateGrowthPct:
            stats.updates_prev_7d > 0
              ? round1(((stats.updates_7d - stats.updates_prev_7d) / stats.updates_prev_7d) * 100)
              : null,
          activeSuppliers7d: stats.active_suppliers_7d,
          avgResponseHours: stats.avg_response_hours == null ? null : round1(stats.avg_response_hours),
        },
        comparisonSeries,
        topMaterials,
        cityDemand,
        recentUpdates: recentUpdates.map((u) => ({
          id: u.id,
          price: u.price,
          at: u.at,
          materialName: u.material_name,
          materialSlug: u.material_slug,
          unit: u.unit,
          supplierId: u.supplier_id,
          supplierName: u.company_name,
          city: u.city,
        })),
        pendingSuppliers: pendingSuppliers.map((s) => ({
          id: s.id,
          companyName: s.company_name,
          city: s.city,
          state: s.state,
          category: s.category,
          gstin: s.gstin,
          phone: s.phone,
          email: s.email,
          createdAt: s.created_at,
          rating: Number(s.rating),
          listings: s.listings,
        })),
        categoryCoverage: categoryCoverage.map((c) => ({
          category: c.category,
          materials: c.materials,
          listings: c.listings,
          avgPrice: c.avg_price == null ? null : round1(c.avg_price),
        })),
      },
    });
  }),
);

const usersQuery = z.object({
  role: z.enum(['contractor', 'supplier', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  search: z.string().trim().max(80).optional().default(''),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = usersQuery.parse(req.query);
    const params = [];
    const conditions = ['1 = 1'];

    if (q.role) {
      params.push(q.role);
      conditions.push(`u.role = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      conditions.push(`u.status = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.company_name ILIKE $${params.length})`);
    }

    params.push(q.limit);

    const rows = await db.many(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.city, u.company_name, u.status, u.created_at,
              s.id AS supplier_id, s.verified AS supplier_verified,
              (SELECT count(*)::int FROM inquiries i WHERE i.user_id = u.id) AS inquiries_sent
       FROM users u
       LEFT JOIN suppliers s ON s.user_id = u.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.created_at DESC
       LIMIT $${params.length}`,
      params,
    );

    res.json({
      data: rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        phone: u.phone,
        city: u.city,
        companyName: u.company_name,
        status: u.status,
        createdAt: u.created_at,
        supplierId: u.supplier_id,
        supplierVerified: u.supplier_verified,
        inquiriesSent: u.inquiries_sent,
      })),
    });
  }),
);

router.patch(
  '/users/:id/status',
  validateBody(z.object({ status: z.enum(['active', 'suspended']) })),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (id === req.auth.userId) throw badRequest('You cannot change the status of your own account');

    const user = await db.one(
      'UPDATE users SET status = $1 WHERE id = $2 RETURNING id, name, status',
      [req.body.status, id],
    );
    if (!user) throw notFound('User not found');
    res.json({ data: { user } });
  }),
);

router.get(
  '/suppliers',
  asyncHandler(async (req, res) => {
    const verified = String(req.query.verified || '');
    const search = String(req.query.search || '').trim();
    const params = [];
    const conditions = ['1 = 1'];

    if (verified === 'true' || verified === 'false') {
      params.push(verified === 'true');
      conditions.push(`s.verified = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(s.company_name ILIKE $${params.length} OR s.city ILIKE $${params.length})`);
    }

    const rows = await db.many(
      `SELECT s.*, u.name AS owner_name, u.email AS owner_email, u.status AS owner_status,
              count(l.id)::int AS listing_count,
              (SELECT count(*)::int FROM price_history ph JOIN listings ll ON ll.id = ph.listing_id
                WHERE ll.supplier_id = s.id AND ph.recorded_at > now() - interval '7 days') AS updates_7d
       FROM suppliers s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN listings l ON l.supplier_id = s.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY s.id, u.name, u.email, u.status
       ORDER BY s.verified ASC, s.created_at DESC
       LIMIT 200`,
      params,
    );

    res.json({
      data: rows.map((s) => ({
        id: s.id,
        companyName: s.company_name,
        city: s.city,
        state: s.state,
        category: s.category,
        gstin: s.gstin,
        phone: s.phone,
        email: s.email,
        rating: Number(s.rating),
        reviewCount: s.review_count,
        verified: s.verified,
        verifiedAt: s.verified_at,
        yearsInBusiness: s.years_in_business,
        createdAt: s.created_at,
        ownerName: s.owner_name,
        ownerEmail: s.owner_email,
        ownerStatus: s.owner_status,
        listingCount: s.listing_count,
        updates7d: s.updates_7d,
      })),
    });
  }),
);

router.patch(
  '/suppliers/:id/verify',
  validateBody(z.object({ verified: z.boolean() })),
  asyncHandler(async (req, res) => {
    const supplier = await db.one(
      `UPDATE suppliers SET verified = $1, verified_at = CASE WHEN $1 THEN now() ELSE NULL END
       WHERE id = $2 RETURNING id, company_name, verified, verified_at`,
      [req.body.verified, Number(req.params.id)],
    );
    if (!supplier) throw notFound('Supplier not found');
    res.json({ data: { supplier } });
  }),
);

router.get(
  '/price-updates',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const rows = await db.many(
      `SELECT ph.id, ph.price::float8 AS price, ph.recorded_at AS at,
              m.name AS material_name, m.slug AS material_slug, m.unit,
              s.id AS supplier_id, s.company_name, s.city,
              lag(ph.price) OVER (PARTITION BY ph.listing_id ORDER BY ph.recorded_at)::float8 AS prev_price
       FROM price_history ph
       JOIN listings l ON l.id = ph.listing_id
       JOIN materials m ON m.id = l.material_id
       JOIN suppliers s ON s.id = l.supplier_id
       ORDER BY ph.recorded_at DESC
       LIMIT $1`,
      [limit],
    );

    res.json({
      data: rows.map((r) => ({
        id: r.id,
        price: r.price,
        prevPrice: r.prev_price,
        changePct:
          r.prev_price && Number(r.prev_price) > 0
            ? round1(((r.price - Number(r.prev_price)) / Number(r.prev_price)) * 100)
            : null,
        at: r.at,
        materialName: r.material_name,
        materialSlug: r.material_slug,
        unit: r.unit,
        supplierId: r.supplier_id,
        supplierName: r.company_name,
        city: r.city,
      })),
    });
  }),
);

router.get(
  '/report.csv',
  asyncHandler(async (_req, res) => {
    const rows = await db.many(
      `SELECT m.category, m.name AS material, m.brand, m.unit, s.company_name AS supplier,
              s.city, s.state, s.verified, l.price::float8 AS price, l.stock_status, l.updated_at
       FROM listings l
       JOIN materials m ON m.id = l.material_id
       JOIN suppliers s ON s.id = l.supplier_id
       ORDER BY m.category, m.name, l.price`,
    );

    const header = ['Category', 'Material', 'Brand', 'Unit', 'Supplier', 'City', 'State', 'Verified', 'Price (INR)', 'Stock', 'Last Updated'];
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [header.join(','), ...rows.map((r) => [
      r.category, r.material, r.brand, r.unit, r.supplier, r.city, r.state,
      r.verified ? 'Yes' : 'No', r.price, r.stock_status, new Date(r.updated_at).toISOString(),
    ].map(escape).join(','))].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="buildprice-listing-report.csv"');
    res.send(csv);
  }),
);

export default router;
