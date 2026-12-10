import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { asyncHandler, badRequest, conflict, notFound } from '../lib/errors.js';
import { requirePasswordChanged, requireRole } from '../lib/auth.js';
import { parse, requireId, validateBody } from '../lib/validate.js';
import { round1 } from '../lib/geo.js';

const router = Router();
router.use(requireRole('admin'), requirePasswordChanged);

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
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = parse(usersQuery, req.query);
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

    const where = conditions.join(' AND ');

    const total = await db.scalar(
      `SELECT count(*)::int AS c FROM users u WHERE ${where}`,
      params,
    );

    const offset = (q.page - 1) * q.limit;
    const pageParams = [...params, q.limit, offset];
    const limitIdx = pageParams.length - 1;
    const offsetIdx = pageParams.length;

    const rows = await db.many(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.city, u.company_name, u.status, u.created_at,
              s.id AS supplier_id, s.verified AS supplier_verified,
              (SELECT count(*)::int FROM inquiries i WHERE i.user_id = u.id) AS inquiries_sent
       FROM users u
       LEFT JOIN suppliers s ON s.user_id = u.id
       WHERE ${where}
       ORDER BY u.created_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      pageParams,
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
      meta: {
        total,
        page: q.page,
        limit: q.limit,
        pages: Math.max(1, Math.ceil(total / q.limit)),
      },
    });
  }),
);

router.patch(
  '/users/:id/status',
  validateBody(z.object({ status: z.enum(['active', 'suspended']) })),
  asyncHandler(async (req, res) => {
    const id = requireId(req.params.id, 'user id');
    if (id === req.auth.userId) throw badRequest('You cannot change the status of your own account');

    if (req.body.status === 'suspended') {
      const target = await db.one('SELECT id, role, status FROM users WHERE id = $1', [id]);
      if (!target) throw notFound('User not found');
      // Never let the marketplace lock itself out of administration.
      if (target.role === 'admin' && target.status === 'active') {
        const activeAdmins = await db.scalar(
          "SELECT count(*)::int AS c FROM users WHERE role = 'admin' AND status = 'active'",
        );
        if (activeAdmins <= 1) {
          throw badRequest('At least one active admin is required. Promote another admin first.');
        }
      }
    }

    const user = await db.one(
      `UPDATE users
          SET status = $1,
              session_version = CASE WHEN $1 = 'suspended' THEN session_version + 1 ELSE session_version END
        WHERE id = $2 RETURNING id, name, status`,
      [req.body.status, id],
    );
    if (!user) throw notFound('User not found');
    res.json({ data: { user } });
  }),
);

// ----------------------------------------------------------- materials (admin)
// Admin-only catalogue management. Materials are the shared spine of the
// marketplace (listings and price history hang off them), so creation and
// updates validate input and keep the slug unique, while deletion refuses to
// silently cascade a whole supplier catalogue unless explicitly forced.

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Coerce :id to a positive integer or 404, so bad URLs never reach SQL. */
function materialId(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw notFound('Material not found');
  return id;
}

const materialFields = z.object({
  name: z.string().trim().min(2, 'Enter a material name').max(120),
  category: z.string().trim().min(2, 'Choose a category').max(80),
  brand: z.string().trim().max(80).optional().or(z.literal('')),
  unit: z.string().trim().min(1, 'Enter a unit (e.g. bag, tonne)').max(30),
  unitNote: z.string().trim().max(80).optional().or(z.literal('')),
  specification: z.string().trim().max(400).optional().or(z.literal('')),
  description: z.string().trim().max(1200).optional().or(z.literal('')),
  accent: z.string().trim().max(20).optional().or(z.literal('')),
  slug: z.string().trim().max(140).optional().or(z.literal('')),
});

const materialCreateSchema = materialFields;
const materialUpdateSchema = materialFields.partial();

const materialsQuery = z.object({
  search: z.string().trim().max(80).optional().default(''),
  category: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

function serializeMaterial(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category: row.category,
    brand: row.brand,
    unit: row.unit,
    unitNote: row.unit_note,
    specification: row.specification,
    description: row.description,
    accent: row.accent,
    createdAt: row.created_at,
    ...(row.listings !== undefined ? { listings: row.listings } : {}),
  };
}

/** Build a slug that is unique across materials, suffixing -2, -3, … if needed. */
async function uniqueMaterialSlug(base, excludeId = null) {
  const root = slugify(base) || `material-${Date.now()}`;
  let candidate = root;
  for (let n = 2; n < 500; n += 1) {
    const row = await db.one(
      excludeId
        ? 'SELECT id FROM materials WHERE slug = $1 AND id <> $2'
        : 'SELECT id FROM materials WHERE slug = $1',
      excludeId ? [candidate, excludeId] : [candidate],
    );
    if (!row) return candidate;
    candidate = `${root}-${n}`;
  }
  return `${root}-${Date.now()}`;
}

router.get(
  '/materials',
  asyncHandler(async (req, res) => {
    const q = parse(materialsQuery, req.query);
    const params = [];
    const conditions = ['1 = 1'];

    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(
        `(m.name ILIKE $${params.length} OR m.brand ILIKE $${params.length} OR m.slug ILIKE $${params.length})`,
      );
    }
    if (q.category) {
      params.push(q.category);
      conditions.push(`m.category = $${params.length}`);
    }

    const where = conditions.join(' AND ');
    const total = await db.scalar(
      `SELECT count(*)::int AS c FROM materials m WHERE ${where}`,
      params,
    );

    const offset = (q.page - 1) * q.limit;
    const pageParams = [...params, q.limit, offset];
    const limitIdx = pageParams.length - 1;
    const offsetIdx = pageParams.length;

    const rows = await db.many(
      `SELECT m.*, (SELECT count(*)::int FROM listings l WHERE l.material_id = m.id) AS listings
       FROM materials m
       WHERE ${where}
       ORDER BY m.category, m.name
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      pageParams,
    );

    res.json({
      data: rows.map(serializeMaterial),
      meta: {
        total,
        page: q.page,
        limit: q.limit,
        pages: Math.max(1, Math.ceil(total / q.limit)),
      },
    });
  }),
);

router.get(
  '/materials/:id',
  asyncHandler(async (req, res) => {
    const material = await db.one(
      `SELECT m.*, (SELECT count(*)::int FROM listings l WHERE l.material_id = m.id) AS listings
       FROM materials m WHERE m.id = $1`,
      [materialId(req)],
    );
    if (!material) throw notFound('Material not found');
    res.json({ data: { material: serializeMaterial(material) } });
  }),
);

router.post(
  '/materials',
  validateBody(materialCreateSchema),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const slug = await uniqueMaterialSlug(b.slug || b.name);

    const material = await db.one(
      `INSERT INTO materials (name, slug, category, brand, unit, unit_note, specification, description, accent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        b.name,
        slug,
        b.category,
        b.brand || null,
        b.unit,
        b.unitNote || null,
        b.specification || null,
        b.description || null,
        b.accent || 'steel',
      ],
    );

    res.status(201).json({ data: { material: serializeMaterial(material) } });
  }),
);

router.patch(
  '/materials/:id',
  validateBody(materialUpdateSchema),
  asyncHandler(async (req, res) => {
    const id = materialId(req);
    const existing = await db.one('SELECT * FROM materials WHERE id = $1', [id]);
    if (!existing) throw notFound('Material not found');
    if (Object.keys(req.body).length === 0) throw badRequest('Nothing to update');

    const b = req.body;
    let slug = existing.slug;
    if (b.slug && b.slug !== existing.slug) {
      slug = await uniqueMaterialSlug(b.slug, id);
    } else if (!b.slug && b.name && b.name !== existing.name) {
      slug = await uniqueMaterialSlug(b.name, id);
    }

    const material = await db.one(
      `UPDATE materials SET name = $1, slug = $2, category = $3, brand = $4, unit = $5,
         unit_note = $6, specification = $7, description = $8, accent = $9
       WHERE id = $10 RETURNING *`,
      [
        b.name ?? existing.name,
        slug,
        b.category ?? existing.category,
        b.brand !== undefined ? b.brand || null : existing.brand,
        b.unit ?? existing.unit,
        b.unitNote !== undefined ? b.unitNote || null : existing.unit_note,
        b.specification !== undefined ? b.specification || null : existing.specification,
        b.description !== undefined ? b.description || null : existing.description,
        b.accent ?? existing.accent,
        id,
      ],
    );

    res.json({ data: { material: serializeMaterial(material) } });
  }),
);

router.delete(
  '/materials/:id',
  asyncHandler(async (req, res) => {
    const id = materialId(req);
    const material = await db.one('SELECT id, name FROM materials WHERE id = $1', [id]);
    if (!material) throw notFound('Material not found');

    const listings = await db.scalar(
      'SELECT count(*)::int AS c FROM listings WHERE material_id = $1',
      [id],
    );
    const force = String(req.query.force || '') === 'true';

    // listings (and their price history) cascade on delete, so require an
    // explicit force flag rather than destroying supplier catalogues by accident.
    if (listings > 0 && !force) {
      throw conflict(
        `This material is used by ${listings} supplier listing(s). Remove or reassign them first, or retry with force=true.`,
      );
    }

    await db.query('DELETE FROM materials WHERE id = $1', [id]);
    res.json({ data: { deleted: true, id, cascadedListings: listings } });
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
      [req.body.verified, requireId(req.params.id, 'supplier id')],
    );
    if (!supplier) throw notFound('Supplier not found');
    res.json({ data: { supplier } });
  }),
);

router.get(
  '/price-updates',
  asyncHandler(async (req, res) => {
    const requested = Number(req.query.limit);
    const limit = Number.isFinite(requested) && requested > 0
      ? Math.min(Math.floor(requested), 200)
      : 50;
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
    const escape = (v) => {
      const raw = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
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
