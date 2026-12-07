/**
 * Isolated PGlite-backed API for automated browser smoke tests.
 *
 * THIS IS TEST INFRASTRUCTURE — never use it in production. It forces the
 * embedded database and fake OAuth/Twilio credentials before config.js loads,
 * so a real DATABASE_URL from server/.env can never be picked up by accident.
 *
 *   node scripts/browser-api.mjs        (from server/)
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.BROWSER_API_PORT || 4000);
const DATA_DIR = path.resolve(serverDir, process.env.BROWSER_PGLITE_DIR || '.data/browser-pg');

process.env.NODE_ENV = 'development';
process.env.PORT = String(PORT);
process.env.PGLITE_DATA_DIR = DATA_DIR;
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'browser-test-only-secret-7f4c2a9e1b8d6f3a5c0e2d4b6a8f1c3e';
process.env.AUTO_SEED = 'true';
// Test fixture only: the isolated PGlite database is deleted on every start.
process.env.SEED_PASSWORD = process.env.SEED_PASSWORD || 'Demo@12345';
process.env.CLIENT_ORIGIN = '*';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.COOKIE_SAME_SITE = 'lax';
process.env.COOKIE_SECURE = 'false';

// Fake credentials: no real Google or Twilio request is ever made by this process.
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.GOOGLE_CALLBACK_URL = `http://127.0.0.1:${PORT}/api/auth/google/callback`;
process.env.TWILIO_ACCOUNT_SID = 'ACtest0000000000000000000000000000';
process.env.TWILIO_API_KEY = 'SKtest0000000000000000000000000000';
process.env.TWILIO_API_SECRET = 'test-twilio-api-secret';
process.env.TWILIO_VERIFY_SERVICE_SID = 'VAtest0000000000000000000000000000';

// Keep the key present-but-empty; dotenv does not override existing variables.
process.env.DATABASE_URL = '';

await rm(DATA_DIR, { recursive: true, force: true });
process.chdir(serverDir);

const { start } = await import('../src/index.js');
await start({ host: '127.0.0.1' });

// The development seed no longer creates an administrator. Browser fixtures need
// one, so create a dedicated test-only admin in the disposable PGlite database.
const { db } = await import('../src/db/index.js');
const { hashPassword } = await import('../src/lib/password.js');
const adminEmail = 'admin@buildprice.in';
const existing = await db.one('SELECT id FROM users WHERE lower(email) = lower($1)', [adminEmail]);
const passwordHash = await hashPassword('Admin@12345');
if (existing) {
  await db.query(
    `UPDATE users
        SET password_hash = $1, role = 'admin', status = 'active',
            must_change_password = false, session_version = session_version + 1
      WHERE id = $2`,
    [passwordHash, existing.id],
  );
} else {
  await db.query(
    `INSERT INTO users (name, email, password_hash, role, must_change_password, status)
     VALUES ('Browser Test Admin', $1, $2, 'admin', false, 'active')`,
    [adminEmail, passwordHash],
  );
}

console.log(`[browser-api] ready on http://127.0.0.1:${PORT} (isolated PGlite)`);
