import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

// This test file runs in its own process. Pin inputs before config loads dotenv.
Object.assign(process.env, {
  NODE_ENV: 'development',
  VERCEL_ENV: 'preview',
  VERCEL_URL: 'preview.example.org',
  VERCEL_BRANCH_URL: 'branch.example.org',
  VERCEL_PROJECT_PRODUCTION_URL: 'production.example.org',
  CLIENT_ORIGIN: '',
  CLIENT_URL: '',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/buildprice',
  DATABASE_SSL: 'true',
  JWT_SECRET: randomBytes(48).toString('hex'),
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: '',
  AUTO_SEED: 'false',
});

test('a Vercel preview uses secure cookies and its own deployment origins', async () => {
  const { config } = await import('../src/config.js');
  assert.equal(config.isProd, true);
  assert.equal(config.cookieSecure, true);
  assert.equal(config.cookieSameSite, 'lax');
  assert.equal(config.clientUrl, 'https://preview.example.org');
  assert.deepEqual(config.clientOrigins, ['https://preview.example.org', 'https://branch.example.org']);
});

test('hosted credentialed CORS accepts only configured HTTPS origins', async () => {
  for (const [index, origin] of ['*', 'https://*.example.org', 'http://example.org', 'https://example.org/path'].entries()) {
    process.env.CLIENT_ORIGIN = origin;
    await assert.rejects(import(`../src/config.js?invalid=${index}`), /exact browser origin/);
  }
  process.env.CLIENT_ORIGIN = 'https://buildprice.example.org';
  const { config } = await import('../src/config.js?custom');
  assert.ok(config.clientOrigins.includes(process.env.CLIENT_ORIGIN));
});

test('bundled Supabase CA matches the PEM file on disk and works without filesystem cert', async () => {
  const { readFileSync } = await import('node:fs');
  const { SUPABASE_PROD_CA_2021 } = await import('../src/db/supabaseCa.js');
  const { db, postgresSslOptions } = await import('../src/db/index.js');
  try {
    const diskPem = readFileSync(new URL('../certs/supabase-prod-ca-2021.crt', import.meta.url), 'utf8');
    assert.equal(SUPABASE_PROD_CA_2021.trim(), diskPem.trim());
    const ssl = postgresSslOptions('/nonexistent/supabase-prod-ca-2021.crt');
    assert.deepEqual(ssl, { rejectUnauthorized: true, ca: SUPABASE_PROD_CA_2021 });
  } finally {
    await db.close();
  }
});

test('Google OAuth derives a safe Vercel callback URL when omitted and supports multi-origin callbacks', async () => {
  process.env.CLIENT_ORIGIN = '';
  process.env.CLIENT_URL = '';
  process.env.GOOGLE_CLIENT_ID = 'id.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'secret';
  process.env.GOOGLE_CALLBACK_URL = '';

  const derived = await import('../src/config.js?google-derived');
  assert.equal(derived.config.google.callbackUrl, 'https://preview.example.org/api/auth/google/callback');
  assert.equal(derived.isAllowedRedirectOrigin('https://branch.example.org'), true);
  assert.equal(derived.isAllowedRedirectOrigin('http://branch.example.org'), false);
  assert.equal(derived.isAllowedRedirectOrigin('*'), false);

  process.env.GOOGLE_CALLBACK_URL =
    'https://preview.example.org/api/auth/google/callback, https://branch.example.org/api/auth/google/callback';
  const multi = await import('../src/config.js?google-multi');
  assert.deepEqual(multi.config.google.callbackUrls, [
    'https://preview.example.org/api/auth/google/callback',
    'https://branch.example.org/api/auth/google/callback',
  ]);

  process.env.GOOGLE_CALLBACK_URL = 'http://insecure.example.org/api/auth/google/callback';
  const insecure = await import('../src/config.js?google-insecure');
  assert.equal(insecure.config.google.callbackUrl, '');
});
