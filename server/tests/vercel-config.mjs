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
