/**
 * One-time schema initialisation for managed PostgreSQL (Supabase, Render, …).
 *
 * Serverless deployments (Vercel) have no startup hook, and running migrations on
 * every function invocation is explicitly avoided. Run this script once after
 * provisioning the database and after deploying schema changes:
 *
 *   npm run db:init
 *
 * The shell (or `server/.env`) must provide the production `DATABASE_URL` and,
 * for managed providers, `DATABASE_SSL=true`. The script refuses to fall back to
 * the local PGlite engine so a missing variable cannot initialise the wrong
 * database.
 *
 * `schema.sql` is idempotent (`CREATE TABLE IF NOT EXISTS` / additive `ALTER`
 * statements) and never truncates or drops existing data.
 */
import { config } from '../src/config.js';

if (!config.databaseUrl) {
  console.error(
    '[db] DATABASE_URL is required for db:init. Refusing to initialise the local PGlite database; ' +
      'point DATABASE_URL at the production PostgreSQL database first.',
  );
  process.exit(1);
}

const { db, initDb } = await import('../src/db/index.js');

let exitCode = 0;

try {
  await initDb();
  console.log(`[db] schema ensured using ${db.kind}`);
} catch (err) {
  exitCode = 1;
  console.error('[db] schema initialisation failed:', err?.message || 'unknown error');
} finally {
  try {
    await db.close();
  } catch {
    // Ignore shutdown errors; the exit code above already reflects the result.
  }
}

process.exitCode = exitCode;
