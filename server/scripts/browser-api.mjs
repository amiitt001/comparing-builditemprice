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
process.env.JWT_SECRET = 'browser-test-only-secret';
process.env.AUTO_SEED = 'true';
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
await start();
console.log(`[browser-api] ready on http://127.0.0.1:${PORT} (isolated PGlite)`);
