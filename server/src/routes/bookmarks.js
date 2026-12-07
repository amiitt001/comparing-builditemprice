import { Router } from 'express';
import { db } from '../db/index.js';
import { asyncHandler, notFound } from '../lib/errors.js';
import { requireAuth } from '../lib/auth.js';
import { requireId } from '../lib/validate.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const rows = await db.many(
      `SELECT s.id, s.company_name, s.city, s.state, s.category, s.rating, s.review_count,
              s.verified, s.phone, s.address, b.created_at AS saved_at,
              (SELECT count(*)::int FROM listings l WHERE l.supplier_id = s.id) AS listing_count
       FROM bookmarks b
       JOIN suppliers s ON s.id = b.supplier_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC`,
      [req.auth.userId],
    );

    res.json({
      data: rows.map((r) => ({
        id: r.id,
        companyName: r.company_name,
        city: r.city,
        state: r.state,
        category: r.category,
        rating: Number(r.rating),
        reviewCount: r.review_count,
        verified: r.verified,
        phone: r.phone,
        address: r.address,
        savedAt: r.saved_at,
        listingCount: r.listing_count,
      })),
    });
  }),
);

router.post(
  '/:supplierId',
  asyncHandler(async (req, res) => {
    const supplierId = requireId(req.params.supplierId, 'supplier id');
    const supplier = await db.one('SELECT id FROM suppliers WHERE id = $1', [supplierId]);
    if (!supplier) throw notFound('Supplier not found');

    await db.query(
      'INSERT INTO bookmarks (user_id, supplier_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.auth.userId, supplierId],
    );
    res.status(201).json({ data: { bookmarked: true } });
  }),
);

router.delete(
  '/:supplierId',
  asyncHandler(async (req, res) => {
    await db.query('DELETE FROM bookmarks WHERE user_id = $1 AND supplier_id = $2', [
      req.auth.userId,
      requireId(req.params.supplierId, 'supplier id'),
    ]);
    res.json({ data: { bookmarked: false } });
  }),
);

export default router;
