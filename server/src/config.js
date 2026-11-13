import 'dotenv/config';

const bool = (v, fallback = false) =>
  v === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: bool(process.env.DATABASE_SSL, process.env.NODE_ENV === 'production'),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: 'bp_session',
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  autoSeed: bool(process.env.AUTO_SEED, true),
  pgliteDataDir: process.env.PGLITE_DATA_DIR || '.data/pg',
  seedPassword: process.env.SEED_PASSWORD || 'Demo@12345',
};

if (config.isProd && config.jwtSecret === 'dev-only-insecure-secret-change-me') {
  console.warn('[warn] JWT_SECRET is not set. Set it before exposing this server publicly.');
}
