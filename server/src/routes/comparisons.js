import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { asyncHandler } from '../lib/errors.js';
import { validateBody } from '../lib/validate.js';

const router = Router();

const schema = z.object({
  materialSlug: z.string().trim().min(1).max(120),
  city: z.string().trim().max(60).optional().or(z.literal('')),
});

/**
 * Comparison views are the core engagement signal, so the comparison page logs
 * one event per view. Never blocks the UI: failures are swallowed.
 */
router.post(
  '/',
  validateBody(schema),
  asyncHandler(async (req, res) => {
    const material = await db.one('SELECT id FROM materials WHERE slug = $1', [req.body.materialSlug]);

    if (material) {
      await db.query('INSERT INTO comparisons (user_id, material_id, city) VALUES ($1, $2, $3)', [
        req.auth?.userId || null,
        material.id,
        req.body.city || null,
      ]);
    }

    res.status(201).json({ data: { ok: true } });
  }),
);

export default router;
