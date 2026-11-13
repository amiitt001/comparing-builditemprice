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
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret';
process.env.AUTO_SEED = 'true';
process.env.CLIENT_ORIGIN = '*';
delete process.env.DATABASE_URL;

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
  server = await start();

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
