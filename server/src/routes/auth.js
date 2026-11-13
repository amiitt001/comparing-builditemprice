import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { CITIES } from '../db/data.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken, setSessionCookie, clearSessionCookie, requireAuth } from '../lib/auth.js';
import { asyncHandler, badRequest, conflict, unauthorized, notFound } from '../lib/errors.js';
import { validateBody } from '../lib/validate.js';

const router = Router();

const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Password is too long')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/[0-9]/, 'Include at least one number');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: passwordSchema,
  role: z.enum(['contractor', 'supplier']),
  phone: z.string().trim().min(10, 'Enter a valid phone number').max(20).optional().or(z.literal('')),
  city: z.string().trim().min(2, 'Select your city').max(60),
  companyName: z.string().trim().max(120).optional().or(z.literal('')),
  gstin: z.string().trim().max(20).optional().or(z.literal('')),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

function publicUser(row, extra = {}) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    phone: row.phone,
    city: row.city,
    companyName: row.company_name,
    status: row.status,
    createdAt: row.created_at,
    ...extra,
  };
}

router.post(
  '/register',
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, email, password, role, phone, city, companyName, gstin } = req.body;

    const existing = await db.one('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (existing) throw conflict('An account with this email already exists. Try signing in instead.');

    const passwordHash = await hashPassword(password);
    const cityMeta = CITIES.find((c) => c.city.toLowerCase() === city.toLowerCase());

    const user = await db.one(
      `INSERT INTO users (name, email, password_hash, role, phone, city, company_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [name, email, passwordHash, role, phone || null, cityMeta?.city || city, companyName || null],
    );

    let supplierId = null;
    if (role === 'supplier') {
      const supplier = await db.one(
        `INSERT INTO suppliers
           (user_id, company_name, description, city, state, phone, email, category, gstin,
            lat, lng, verified, years_in_business, delivery_radius_km)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Full-line Building Materials', $8, $9, $10, false, 1, 25)
         RETURNING id`,
        [
          user.id,
          companyName || `${name} Materials`,
          'New supplier on BuildPrice. Catalogue is being updated.',
          cityMeta?.city || city,
          cityMeta?.state || '',
          phone || null,
          email,
          gstin || null,
          cityMeta?.lat || 20.5937,
          cityMeta?.lng || 78.9629,
        ],
      );
      supplierId = supplier.id;
    }

    const token = signToken(user);
    setSessionCookie(res, token);

    res.status(201).json({
      data: { token, user: publicUser(user, { supplierId }) },
    });
  }),
);

router.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const user = await db.one('SELECT * FROM users WHERE lower(email) = $1', [email]);
    if (!user) throw unauthorized('Incorrect email or password');

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) throw unauthorized('Incorrect email or password');
    if (user.status !== 'active') throw unauthorized('This account has been suspended. Contact support.');

    let supplierId = null;
    if (user.role === 'supplier') {
      const supplier = await db.one('SELECT id FROM suppliers WHERE user_id = $1', [user.id]);
      supplierId = supplier?.id || null;
    }

    const token = signToken(user);
    setSessionCookie(res, token);

    res.json({ data: { token, user: publicUser(user, { supplierId }) } });
  }),
);

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ data: { ok: true } });
});

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await db.one('SELECT * FROM users WHERE id = $1', [req.auth.userId]);
    if (!user) throw notFound('Account not found');

    const extras = {};
    if (user.role === 'supplier') {
      const supplier = await db.one(
        'SELECT id, company_name, verified, city, rating FROM suppliers WHERE user_id = $1',
        [user.id],
      );
      extras.supplier = supplier
        ? {
            id: supplier.id,
            companyName: supplier.company_name,
            verified: supplier.verified,
            city: supplier.city,
            rating: Number(supplier.rating),
          }
        : null;
    }
    const bookmarks = await db.scalar(
      'SELECT count(*)::int AS c FROM bookmarks WHERE user_id = $1',
      [user.id],
    );
    const openInquiries = await db.scalar(
      `SELECT count(*)::int AS c FROM inquiries
       WHERE status <> 'closed' AND (user_id = $1 OR supplier_id IN (SELECT id FROM suppliers WHERE user_id = $1))`,
      [user.id],
    );

    res.json({ data: { user: publicUser(user, { ...extras, bookmarks, openInquiries }) } });
  }),
);

const profileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  city: z.string().trim().max(60).optional().or(z.literal('')),
  companyName: z.string().trim().max(120).optional().or(z.literal('')),
});

router.patch(
  '/me',
  requireAuth,
  validateBody(profileSchema),
  asyncHandler(async (req, res) => {
    const { name, phone, city, companyName } = req.body;
    const user = await db.one(
      `UPDATE users SET name = $1, phone = $2, city = COALESCE(NULLIF($3, ''), city),
        company_name = COALESCE(NULLIF($4, ''), company_name)
       WHERE id = $5 RETURNING *`,
      [name, phone || null, city || '', companyName || '', req.auth.userId],
    );
    if (!user) throw notFound('Account not found');
    res.json({ data: { user: publicUser(user) } });
  }),
);

router.patch(
  '/password',
  requireAuth,
  validateBody(z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema })),
  asyncHandler(async (req, res) => {
    const user = await db.one('SELECT * FROM users WHERE id = $1', [req.auth.userId]);
    if (!user) throw notFound('Account not found');
    const ok = await verifyPassword(req.body.currentPassword, user.password_hash);
    if (!ok) throw badRequest('Current password is incorrect', { currentPassword: 'Incorrect password' });
    if (req.body.currentPassword === req.body.newPassword) {
      throw badRequest('Choose a password you have not used before', {
        newPassword: 'New password must be different',
      });
    }
    const hash = await hashPassword(req.body.newPassword);
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
    res.json({ data: { ok: true } });
  }),
);

export default router;
