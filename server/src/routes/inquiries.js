import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { asyncHandler, forbidden, notFound } from '../lib/errors.js';
import { requireAuth } from '../lib/auth.js';
import { validateBody } from '../lib/validate.js';

const router = Router();

const createSchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  materialId: z.coerce.number().int().positive().nullable().optional(),
  quantity: z.coerce.number().int().min(1).max(1_000_000).optional(),
  message: z.string().trim().min(10, 'Add a little more detail (at least 10 characters)').max(1200),
  contactPhone: z.string().trim().min(10, 'Enter a reachable phone number').max(20),
});

async function loadInquiry(id) {
  const inquiry = await db.one(
    `SELECT i.*, s.user_id AS supplier_user_id FROM inquiries i
     JOIN suppliers s ON s.id = i.supplier_id WHERE i.id = $1`,
    [id],
  );
  if (!inquiry) throw notFound('Inquiry not found');
  return inquiry;
}

router.use(requireAuth);

router.post(
  '/',
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const { supplierId, materialId, quantity, message, contactPhone } = req.body;

    const supplier = await db.one('SELECT id, company_name FROM suppliers WHERE id = $1', [supplierId]);
    if (!supplier) throw notFound('Supplier not found');

    if (materialId) {
      const material = await db.one('SELECT id FROM materials WHERE id = $1', [materialId]);
      if (!material) throw notFound('Material not found');
    }

    const inquiry = await db.one(
      `INSERT INTO inquiries (material_id, supplier_id, user_id, quantity, message, contact_phone)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [materialId || null, supplierId, req.auth.userId, quantity || null, message, contactPhone],
    );

    res.status(201).json({
      data: {
        inquiry: {
          id: inquiry.id,
          supplierId,
          supplierName: supplier.company_name,
          status: inquiry.status,
          createdAt: inquiry.created_at,
        },
      },
    });
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const box = String(req.query.box || 'auto');
    let where = '';
    const params = [];

    if (req.auth.role === 'admin') {
      where = '1 = 1';
    } else if (req.auth.role === 'supplier') {
      params.push(req.auth.userId);
      where = `s.user_id = $${params.length}`;
      if (box === 'sent') where = `i.user_id = $${params.length}`;
    } else {
      params.push(req.auth.userId);
      where = `i.user_id = $${params.length}`;
    }

    const rows = await db.many(
      `SELECT i.id, i.quantity, i.message, i.contact_phone, i.status, i.response, i.responded_at, i.created_at,
              m.name AS material_name, m.slug AS material_slug, m.unit AS material_unit,
              s.id AS supplier_id, s.company_name, s.city AS supplier_city, s.phone AS supplier_phone,
              u.name AS contractor_name, u.email AS contractor_email, u.phone AS contractor_phone,
              u.company_name AS contractor_company
       FROM inquiries i
       JOIN suppliers s ON s.id = i.supplier_id
       JOIN users u ON u.id = i.user_id
       LEFT JOIN materials m ON m.id = i.material_id
       WHERE ${where}
       ORDER BY (i.status = 'open') DESC, i.created_at DESC
       LIMIT 100`,
      params,
    );

    res.json({
      data: rows.map((r) => ({
        id: r.id,
        quantity: r.quantity,
        message: r.message,
        contactPhone: r.contact_phone,
        status: r.status,
        response: r.response,
        respondedAt: r.responded_at,
        createdAt: r.created_at,
        material: r.material_name
          ? { name: r.material_name, slug: r.material_slug, unit: r.material_unit }
          : null,
        supplier: { id: r.supplier_id, companyName: r.company_name, city: r.supplier_city, phone: r.supplier_phone },
        contractor: {
          name: r.contractor_name,
          email: r.contractor_email,
          phone: r.contractor_phone,
          companyName: r.contractor_company,
        },
      })),
    });
  }),
);

const respondSchema = z.object({
  response: z.string().trim().min(2, 'Write a reply').max(1200),
});

router.patch(
  '/:id/respond',
  validateBody(respondSchema),
  asyncHandler(async (req, res) => {
    const inquiry = await loadInquiry(Number(req.params.id));
    if (req.auth.role !== 'admin' && inquiry.supplier_user_id !== req.auth.userId) {
      throw forbidden('Only the supplier can reply to this inquiry');
    }

    const updated = await db.one(
      `UPDATE inquiries SET response = $1, status = 'responded', responded_at = now()
       WHERE id = $2 RETURNING *`,
      [req.body.response, inquiry.id],
    );

    res.json({
      data: {
        inquiry: {
          id: updated.id,
          status: updated.status,
          response: updated.response,
          respondedAt: updated.responded_at,
        },
      },
    });
  }),
);

router.patch(
  '/:id/close',
  asyncHandler(async (req, res) => {
    const inquiry = await loadInquiry(Number(req.params.id));
    const isOwner = inquiry.user_id === req.auth.userId;
    const isSupplier = inquiry.supplier_user_id === req.auth.userId;
    if (!isOwner && !isSupplier && req.auth.role !== 'admin') {
      throw forbidden('You cannot close this inquiry');
    }

    const updated = await db.one(
      `UPDATE inquiries SET status = 'closed' WHERE id = $1 RETURNING id, status`,
      [inquiry.id],
    );
    res.json({ data: { inquiry: updated } });
  }),
);

export default router;
