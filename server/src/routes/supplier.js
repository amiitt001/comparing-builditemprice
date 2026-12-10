import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { CITIES } from '../db/data.js';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { requireRole } from '../lib/auth.js';
import { requireId, validateBody } from '../lib/validate.js';
import { percentChange, round1 } from '../lib/geo.js';

const router = Router();
// The supplier studio is for supplier accounts only. Admins have their own
// /api/admin surface; previously admin was nominally allowed here but every
// handler 404'd on the missing supplier profile. Contractor/other roles get a
// clean 403 from requireRole instead.
router.use(requireRole('supplier'));

async function currentSupplier(req) {
  const supplier = await db.one('SELECT * FROM suppliers WHERE user_id = $1', [req.auth.userId]);
  if (!supplier) throw notFound('Finish your supplier profile before managing listings');
  return supplier;
}

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);

    const listings = await db.many(
      `SELECT l.id AS listing_id, l.price::float8 AS price, l.stock_status, l.min_order_qty,
              l.delivery_available, l.notes, l.updated_at, l.created_at,
              m.id AS material_id, m.name, m.slug, m.category, m.brand, m.unit, m.unit_note, m.accent,
              (SELECT avg(ph.price)::float8 FROM price_history ph WHERE ph.listing_id = l.id) AS prev_avg,
              (SELECT avg(x.price)::float8 FROM listings x WHERE x.material_id = l.material_id) AS market_avg,
              (SELECT ph.price::float8 FROM price_history ph
                WHERE ph.listing_id = l.id AND ph.recorded_at < now() - interval '7 days'
                ORDER BY ph.recorded_at DESC LIMIT 1) AS prev_price
       FROM listings l
       JOIN materials m ON m.id = l.material_id
       WHERE l.supplier_id = $1
       ORDER BY m.category, m.name`,
      [supplier.id],
    );

    const inquiries = await db.many(
      `SELECT i.*, u.name AS contractor_name, u.company_name AS contractor_company,
              m.name AS material_name, m.unit AS material_unit
       FROM inquiries i
       JOIN users u ON u.id = i.user_id
       LEFT JOIN materials m ON m.id = i.material_id
       WHERE i.supplier_id = $1
       ORDER BY (i.status = 'open') DESC, i.created_at DESC
       LIMIT 6`,
      [supplier.id],
    );

    const updates7d = await db.scalar(
      `SELECT count(*)::int AS c FROM price_history ph
       JOIN listings l ON l.id = ph.listing_id
       WHERE l.supplier_id = $1 AND ph.recorded_at > now() - interval '7 days'`,
      [supplier.id],
    );

    const inquiryStats = await db.one(
      `SELECT
         count(*) FILTER (WHERE status = 'open')::int AS open,
         count(*) FILTER (WHERE status = 'responded')::int AS responded,
         count(*)::int AS total,
         avg(EXTRACT(EPOCH FROM (responded_at - created_at)) / 3600)
           FILTER (WHERE responded_at IS NOT NULL)::float8 AS avg_hours
       FROM inquiries WHERE supplier_id = $1`,
      [supplier.id],
    );

    const enriched = listings.map((l) => ({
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
      marketAvg: l.market_avg == null ? null : round1(l.market_avg),
      vsMarketPct:
        l.market_avg && Number(l.market_avg) > 0
          ? round1(((l.price - Number(l.market_avg)) / Number(l.market_avg)) * 100)
          : null,
      priceChangePct: percentChange(l.price, l.prev_price),
      stockStatus: l.stock_status,
      minOrderQty: l.min_order_qty,
      deliveryAvailable: l.delivery_available,
      notes: l.notes,
      updatedAt: l.updated_at,
    }));

    const pricedAbove = enriched.filter((l) => (l.vsMarketPct ?? 0) > 3).length;
    const missingImages = enriched.filter((l) => !l.notes).length;

    res.json({
      data: {
        supplier: {
          id: supplier.id,
          companyName: supplier.company_name,
          description: supplier.description,
          city: supplier.city,
          state: supplier.state,
          category: supplier.category,
          verified: supplier.verified,
          rating: Number(supplier.rating),
          reviewCount: supplier.review_count,
          phone: supplier.phone,
          email: supplier.email,
          website: supplier.website,
          gstin: supplier.gstin,
          address: supplier.address,
          pincode: supplier.pincode,
          deliveryRadiusKm: supplier.delivery_radius_km,
          lat: supplier.lat == null ? null : Number(supplier.lat),
          lng: supplier.lng == null ? null : Number(supplier.lng),
          coordsVerified: supplier.coords_verified,
          locationUpdatedAt: supplier.location_updated_at,
        },
        kpis: {
          listingCount: listings.length,
          inStock: listings.filter((l) => l.stock_status === 'in_stock').length,
          lowStock: listings.filter((l) => l.stock_status === 'low_stock').length,
          outOfStock: listings.filter((l) => l.stock_status === 'out_of_stock').length,
          openInquiries: inquiryStats.open,
          respondedInquiries: inquiryStats.responded,
          totalInquiries: inquiryStats.total,
          avgResponseHours: inquiryStats.avg_hours == null ? null : round1(inquiryStats.avg_hours),
          priceUpdates7d: updates7d,
          pricedAboveMarket: pricedAbove,
          openItems: missingImages,
        },
        listings: enriched,
        inquiries: inquiries.map((i) => ({
          id: i.id,
          message: i.message,
          quantity: i.quantity,
          status: i.status,
          response: i.response,
          createdAt: i.created_at,
          respondedAt: i.responded_at,
          materialName: i.material_name,
          materialUnit: i.material_unit,
          contractorName: i.contractor_name,
          contractorCompany: i.contractor_company,
          contactPhone: i.contact_phone,
        })),
      },
    });
  }),
);

router.get(
  '/materials',
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    const rows = await db.many(
      `SELECT m.id, m.name, m.slug, m.category, m.brand, m.unit, m.unit_note, m.specification, m.accent,
              l.id AS listing_id, l.price::float8 AS price, l.stock_status
       FROM materials m
       LEFT JOIN listings l ON l.material_id = m.id AND l.supplier_id = $1
       ORDER BY m.category, m.name`,
      [supplier.id],
    );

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
        accent: r.accent,
        listed: r.listing_id != null,
        price: r.price,
        stockStatus: r.stock_status,
      })),
    });
  }),
);

const locationSchema = z
  .object({
    lat: z.coerce.number().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90').optional(),
    lng: z.coerce.number().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180').optional(),
    city: z.string().trim().max(60).optional().or(z.literal('')),
    pincode: z.string().trim().max(10).optional().or(z.literal('')),
    confirm: z.boolean().optional(),
    clear: z.boolean().optional(),
  })
  .refine((b) => b.clear || b.confirm || (b.lat !== undefined && b.lng !== undefined) || Boolean(b.city), {
    message: 'Share your coordinates, pick a city, or confirm your saved location',
  })
  .refine((b) => (b.lat === undefined) === (b.lng === undefined), {
    message: 'Latitude and longitude must be provided together',
  });

function serializeLocation(supplier) {
  return {
    lat: supplier.lat == null ? null : Number(supplier.lat),
    lng: supplier.lng == null ? null : Number(supplier.lng),
    coordsVerified: supplier.coords_verified,
    locationUpdatedAt: supplier.location_updated_at,
    city: supplier.city,
    state: supplier.state,
    pincode: supplier.pincode,
    address: supplier.address,
    deliveryRadiusKm: supplier.delivery_radius_km,
  };
}

router.get(
  '/location',
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    res.json({ data: { location: serializeLocation(supplier) } });
  }),
);

router.patch(
  '/location',
  validateBody(locationSchema),
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    const b = req.body;

    let lat = supplier.lat == null ? null : Number(supplier.lat);
    let lng = supplier.lng == null ? null : Number(supplier.lng);
    let verified = supplier.coords_verified;
    let city = null;
    let state = null;

    if (b.clear) {
      // Remove the location entirely — the supplier drops out of nearby search.
      lat = null;
      lng = null;
      verified = false;
    } else if (b.lat !== undefined && b.lng !== undefined) {
      // Supplier-confirmed precise coordinates.
      lat = b.lat;
      lng = b.lng;
      verified = true;
    } else if (b.city) {
      // City-level fallback: use the published centroid, never an invented point.
      const meta = CITIES.find((c) => c.city.toLowerCase() === b.city.toLowerCase());
      if (!meta) throw badRequest('Unknown city. Choose a city from the list or share your coordinates.');
      lat = meta.lat;
      lng = meta.lng;
      verified = true;
      city = meta.city;
      state = meta.state;
    } else if (b.confirm) {
      if (lat == null || lng == null) throw badRequest('Save your coordinates before confirming them.');
      verified = true;
    }

    const updated = await db.one(
      `UPDATE suppliers
          SET lat = $1, lng = $2, coords_verified = $3,
              city = COALESCE($4, city), state = COALESCE($5, state),
              pincode = COALESCE(NULLIF($6, ''), pincode),
              location_updated_at = now()
        WHERE id = $7 RETURNING *`,
      [lat, lng, verified, city, state, b.pincode || '', supplier.id],
    );

    res.json({ data: { location: serializeLocation(updated) } });
  }),
);

const listingSchema = z.object({
  materialId: z.coerce.number().int().positive(),
  price: z.coerce.number().positive('Enter a price greater than zero').max(10_000_000),
  stockStatus: z.enum(['in_stock', 'low_stock', 'out_of_stock']).default('in_stock'),
  minOrderQty: z.coerce.number().int().min(1).max(1_000_000).default(1),
  deliveryAvailable: z.coerce.boolean().default(true),
  notes: z.string().trim().max(200).optional().or(z.literal('')),
});

router.post(
  '/listings',
  validateBody(listingSchema),
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    const { materialId, price, stockStatus, minOrderQty, deliveryAvailable, notes } = req.body;

    const material = await db.one('SELECT id FROM materials WHERE id = $1', [materialId]);
    if (!material) throw notFound('Material not found');

    const existing = await db.one(
      'SELECT id FROM listings WHERE supplier_id = $1 AND material_id = $2',
      [supplier.id, materialId],
    );
    if (existing) throw conflict('You already list this material. Edit the existing price instead.');

    let listing;
    try {
      listing = await db.transaction(async (query) => {
        const created = (
          await query(
            `INSERT INTO listings (supplier_id, material_id, price, stock_status, min_order_qty, delivery_available, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [supplier.id, materialId, price, stockStatus, minOrderQty, deliveryAvailable, notes || null],
          )
        ).rows[0];
        await query('INSERT INTO price_history (listing_id, price) VALUES ($1, $2)', [created.id, price]);
        return created;
      });
    } catch (err) {
      if (err.code === '23505') {
        throw conflict('You already list this material. Edit the existing price instead.');
      }
      throw err;
    }

    res.status(201).json({ data: { listing: { id: listing.id, price: Number(listing.price) } } });
  }),
);

const updateSchema = listingSchema.partial().omit({ materialId: true });

router.patch(
  '/listings/:id',
  validateBody(updateSchema),
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    const listingId = requireId(req.params.id, 'listing id');

    const listing = await db.one('SELECT * FROM listings WHERE id = $1', [listingId]);
    if (!listing) throw notFound('Listing not found');
    if (listing.supplier_id !== supplier.id) {
      throw forbidden('This listing belongs to another supplier');
    }
    if (Object.keys(req.body).length === 0) throw badRequest('Nothing to update');

    const next = {
      price: req.body.price ?? Number(listing.price),
      stockStatus: req.body.stockStatus ?? listing.stock_status,
      minOrderQty: req.body.minOrderQty ?? listing.min_order_qty,
      deliveryAvailable: req.body.deliveryAvailable ?? listing.delivery_available,
      notes: req.body.notes ?? listing.notes,
    };

    const priceChanged = Number(listing.price) !== Number(next.price);
    const updated = await db.transaction(async (query) => {
      const row = (
        await query(
          `UPDATE listings
           SET price = $1, stock_status = $2, min_order_qty = $3, delivery_available = $4,
               notes = $5, updated_at = now()
           WHERE id = $6 RETURNING *`,
          [next.price, next.stockStatus, next.minOrderQty, next.deliveryAvailable, next.notes || null, listingId],
        )
      ).rows[0];
      if (priceChanged) {
        await query('INSERT INTO price_history (listing_id, price) VALUES ($1, $2)', [listingId, next.price]);
      }
      return row;
    });

    res.json({
      data: {
        listing: {
          id: updated.id,
          price: Number(updated.price),
          stockStatus: updated.stock_status,
          updatedAt: updated.updated_at,
          priceChanged,
        },
      },
    });
  }),
);

router.delete(
  '/listings/:id',
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    const listing = await db.one('SELECT id, supplier_id FROM listings WHERE id = $1', [
      requireId(req.params.id, 'listing id'),
    ]);
    if (!listing) throw notFound('Listing not found');
    if (listing.supplier_id !== supplier.id) {
      throw forbidden('This listing belongs to another supplier');
    }
    await db.query('DELETE FROM listings WHERE id = $1', [listing.id]);
    res.json({ data: { deleted: true } });
  }),
);

const profileSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(600).optional().or(z.literal('')),
  category: z.string().trim().max(80).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  website: z.string().trim().max(120).optional().or(z.literal('')),
  address: z.string().trim().max(200).optional().or(z.literal('')),
  city: z.string().trim().max(60).optional().or(z.literal('')),
  pincode: z.string().trim().max(10).optional().or(z.literal('')),
  gstin: z.string().trim().max(20).optional().or(z.literal('')),
  deliveryRadiusKm: z.coerce.number().int().min(1).max(500).optional(),
});

router.patch(
  '/profile',
  validateBody(profileSchema),
  asyncHandler(async (req, res) => {
    const supplier = await currentSupplier(req);
    const b = req.body;
    const cityMeta = b.city ? CITIES.find((c) => c.city.toLowerCase() === b.city.toLowerCase()) : null;
    if (b.city && !cityMeta) {
      throw badRequest('Choose a city from the list', { city: 'Choose a city from the list' });
    }
    // A city change replaces precise coordinates with the city centroid, so the
    // old "verified" flag must be dropped or nearby search would use a point the
    // supplier never confirmed.
    const cityChanged = Boolean(
      cityMeta && String(supplier.city || '').toLowerCase() !== cityMeta.city.toLowerCase(),
    );
    const coordsVerified = cityChanged ? false : supplier.coords_verified;

    const updated = await db.transaction(async (query) => {
      const row = (
        await query(
          `UPDATE suppliers SET
             company_name = $1,
             description = COALESCE(NULLIF($2, ''), description),
             category = COALESCE(NULLIF($3, ''), category),
             phone = COALESCE(NULLIF($4, ''), phone),
             email = COALESCE(NULLIF($5, ''), email),
             website = COALESCE(NULLIF($6, ''), website),
             address = COALESCE(NULLIF($7, ''), address),
             city = COALESCE($8, city),
             state = COALESCE($9, state),
             pincode = COALESCE(NULLIF($10, ''), pincode),
             gstin = COALESCE(NULLIF($11, ''), gstin),
             delivery_radius_km = COALESCE($12, delivery_radius_km),
             lat = COALESCE($13, lat),
             lng = COALESCE($14, lng),
             coords_verified = $15,
             location_updated_at = CASE WHEN $16 THEN now() ELSE location_updated_at END
           WHERE id = $17
           RETURNING *`,
          [
            b.companyName,
            b.description || '',
            b.category || '',
            b.phone || '',
            b.email || '',
            b.website || '',
            b.address || '',
            cityMeta?.city || null,
            cityMeta?.state || null,
            b.pincode || '',
            b.gstin || '',
            b.deliveryRadiusKm ?? null,
            cityMeta?.lat ?? null,
            cityMeta?.lng ?? null,
            coordsVerified,
            cityChanged,
            supplier.id,
          ],
        )
      ).rows[0];
      await query('UPDATE users SET company_name = $1 WHERE id = $2', [b.companyName, supplier.user_id]);
      return row;
    });

    res.json({
      data: {
        supplier: {
          id: updated.id,
          companyName: updated.company_name,
          city: updated.city,
          verified: updated.verified,
        },
      },
    });
  }),
);

export default router;
