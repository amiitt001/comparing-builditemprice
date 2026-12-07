/**
 * Self-contained test runner.
 *
 *   npm test            (from the project root or server/)
 *
 * Boots the API in-process against an isolated PGlite database, runs the
 * end-to-end smoke suite over real HTTP, then tears everything down.
 * No manually started server or external database required.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TEST_PORT || 4100);
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_DATA_DIR = path.resolve(serverDir, process.env.TEST_PGLITE_DATA_DIR || '.data/test-pg');

// Must be set before any app module imports config.js (which reads env eagerly).
process.env.NODE_ENV = 'test';
process.env.PORT = String(PORT);
process.env.PGLITE_DATA_DIR = process.env.TEST_PGLITE_DATA_DIR || '.data/test-pg';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-only-secret-7f4c2a9e1b8d6f3a5c0e2d4b6a8f1c3e';
process.env.AUTO_SEED = 'true';
process.env.SEED_PASSWORD = process.env.SEED_PASSWORD || 'Demo@12345';
process.env.CLIENT_ORIGIN = '*';
// Fake (non-secret) Google credentials so the OAuth routes are exercised. The
// smoke suite swaps the real Google client for an in-process fake, so no request
// ever reaches Google — these values are never sent anywhere.
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'test-google-client-secret';
process.env.GOOGLE_CALLBACK_URL = `http://127.0.0.1:${PORT}/api/auth/google/callback`;
process.env.CLIENT_URL = 'http://localhost:5173';
// Fake (non-secret) Twilio credentials so the phone-verification routes are
// exercised. The smoke suite swaps the real Twilio client for an in-process
// fake, so no SMS is sent and no request reaches Twilio — these values are never
// transmitted anywhere. Set *before* config.js loads so server/.env cannot
// restore the real credentials into the test process.
process.env.TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || 'ACtest0000000000000000000000000000';
process.env.TWILIO_API_KEY = process.env.TWILIO_API_KEY || 'SKtest0000000000000000000000000000';
process.env.TWILIO_API_SECRET = process.env.TWILIO_API_SECRET || 'test-twilio-api-secret';
process.env.TWILIO_VERIFY_SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID || 'VAtest0000000000000000000000000000';
// Marks that this process also hosts the API, so the smoke suite's in-process
// Google fake actually reaches the server (see tests/smoke.mjs).
process.env.BP_INPROCESS_TESTS = '1';
// Force the isolated PGlite engine. Keep the key *present* (empty) rather than
// deleting it: config.js imports 'dotenv/config', which would otherwise restore
// DATABASE_URL from server/.env and silently run the suite against the real
// database. dotenv does not override an already-present variable.
process.env.DATABASE_URL = '';

// Start from a clean database so an interrupted previous run cannot leave a
// half-written PGlite directory behind for the next run.
await rm(TEST_DATA_DIR, { recursive: true, force: true });
process.env.PGLITE_DATA_DIR = TEST_DATA_DIR;

// PGlite resolves its directory against cwd — pin it to the server package.
process.chdir(serverDir);

let server;
let db;

try {
  const { start } = await import('../src/index.js');
  const dbModule = await import('../src/db/index.js');
  const { runSmoke } = await import('./smoke.mjs');

  db = dbModule.db;
  server = await start({ host: '127.0.0.1' });

  // The demo seed intentionally creates no administrator. Create the dedicated
  // test admin explicitly, with a known test-only password and no forced change.
  const { hashPassword } = await import('../src/lib/password.js');
  const adminEmail = 'admin@buildprice.in';
  const adminPassword = 'Admin@12345';
  const existingAdmin = await db.one('SELECT id FROM users WHERE lower(email) = lower($1)', [
    adminEmail,
  ]);
  if (existingAdmin) {
    await db.query(
      `UPDATE users
          SET password_hash = $1, role = 'admin', status = 'active',
              must_change_password = false, session_version = session_version + 1
        WHERE id = $2`,
      [await hashPassword(adminPassword), existingAdmin.id],
    );
  } else {
    await db.query(
      `INSERT INTO users (name, email, password_hash, role, must_change_password, status)
       VALUES ($1, $2, $3, 'admin', false, 'active')`,
      ['Test Administrator', adminEmail, await hashPassword(adminPassword)],
    );
  }

  // Wait until the listener is actually accepting connections.
  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
  });

  const { fail, pass } = await runSmoke(BASE);

  console.log(`\nTest run complete: ${pass} passed, ${fail} failed.\n`);
  await shutdown();
  process.exit(fail ? 1 : 0);
} catch (err) {
  console.error('\nTest runner failed:', err);
  await shutdown();
  process.exit(1);
}

async function shutdown() {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = undefined;
  }
  if (db) {
    try {
      await db.close();
    } catch {
      /* already closed */
    }
    db = undefined;
  }
}
