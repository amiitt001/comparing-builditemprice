import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { config } from './config.js';
import { db, initDb } from './db/index.js';
import { seed } from './db/seed.js';
import { attachUser, ensureCsrfCookie, csrfProtection } from './lib/auth.js';
import { notFoundHandler, errorHandler } from './middleware/error.js';

import authRoutes from './routes/auth.js';
import phoneRoutes from './routes/phone.js';
import materialRoutes from './routes/materials.js';
import supplierRoutes from './routes/suppliers.js';
import supplierPortalRoutes from './routes/supplier.js';
import bookmarkRoutes from './routes/bookmarks.js';
import inquiryRoutes from './routes/inquiries.js';
import comparisonRoutes from './routes/comparisons.js';
import adminRoutes from './routes/admin.js';
import metaRoutes from './routes/meta.js';
import dashboardRoutes from './routes/dashboard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

/**
 * Only origins we explicitly trust may make credentialed requests. The caller's
 * own origin is reflected back (never `*`, which browsers reject alongside
 * credentials). Outside production any localhost port is also accepted so the
 * Vite dev server keeps working if it falls back to another port.
 */
function isAllowedOrigin(origin) {
  if (!origin) return true; // non-browser clients (curl, server-to-server, tests)
  const allowed = config.clientOrigins;
  if (allowed.includes('*') || allowed.includes(origin)) return true;
  if (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

app.use(
  helmet({
    contentSecurityPolicy: false, // the API only serves JSON; the SPA sets its own headers
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
app.use(
  cors({
    origin(origin, callback) {
      return callback(null, isAllowedOrigin(origin));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
// Authentication and CSRF only matter for API traffic; scoping them to /api keeps
// static SPA assets from triggering a session lookup per file.
app.use('/api', attachUser);
app.use('/api', ensureCsrfCookie);

// Strip sensitive query strings from the access log: nearby search carries
// precise coordinates, and the Google callback carries single-use OAuth codes
// and state values. Everything else is logged unchanged.
const REDACTED_QUERY_PATHS = ['/api/suppliers/nearby', '/api/auth/google/callback'];
morgan.token('url', (req) => {
  const url = req.originalUrl || req.url || '';
  const [pathname] = url.split('?');
  if (pathname && REDACTED_QUERY_PATHS.some((p) => pathname.startsWith(p))) {
    return `${pathname}?[redacted]`;
  }
  return url;
});
app.use(morgan(config.isProd ? 'combined' : 'dev'));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { message: 'Too many requests. Please slow down for a moment.' } },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: { message: 'Too many attempts. Try again in 15 minutes.' } },
});

app.get('/api/health', async (_req, res) => {
  try {
    const ok = await db.scalar('SELECT 1 AS ok');
    res.json({
      data: {
        status: 'ok',
        database: db.kind,
        check: ok,
        uptimeSeconds: Math.round(process.uptime()),
        version: '1.0.0',
      },
    });
  } catch (err) {
    res.status(503).json({ error: { message: 'Database unavailable' } });
  }
});

app.use('/api', apiLimiter);
app.use('/api', csrfProtection);
// Phone verification is mounted before the generic /api/auth limiter: OTP sends
// are throttled per account by a dedicated SMS guard (see routes/phone.js)
// rather than the coarse, IP-based auth limiter, which would otherwise count
// ordinary "wrong code" attempts against the sign-in budget.
app.use('/api/auth/phone', phoneRoutes);
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/supplier', supplierPortalRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/comparisons', comparisonRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Serve the built SPA when it exists (single-service deployments: Render, Railway…).
const clientDist = path.resolve(__dirname, '../../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist, { maxAge: '1h', index: false }));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use('/api', notFoundHandler);
app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  await initDb();
  console.log(`[db] connected using ${db.kind}`);

  if (config.autoSeed) {
    const count = await db.scalar('SELECT count(*)::int AS c FROM suppliers');
    if (Number(count) === 0) {
      console.log('[seed] empty database detected — loading demo catalogue…');
      await seed();
    }
  }

  const server = app.listen(config.port, () => {
    console.log(`[api] BuildPrice listening on http://localhost:${config.port} (${config.env})`);
  });

  const shutdown = async (signal) => {
    console.log(`[api] ${signal} received — shutting down`);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  start().catch((err) => {
    console.error('[api] failed to start:', err);
    process.exit(1);
  });
}

export { start };
export default app;
