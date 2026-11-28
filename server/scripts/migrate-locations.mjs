/**
 * Additive location migration for BuildPrice.
 *
 *   node scripts/migrate-locations.mjs            # apply (schema + backfill)
 *   node scripts/migrate-locations.mjs --dry-run  # report only, change nothing
 *
 * Brings an existing database up to the smart-location schema:
 *   1. adds suppliers.coords_verified / location_updated_at and makes the
 *      existing lat/lng columns nullable (all idempotent, via schema.sql),
 *   2. marks suppliers that already have coordinates as confirmed so they keep
 *      appearing in distance-based search.
 *
 * It never invents coordinates and never deletes or rewrites a supplier's
 * stored lat/lng. Safe to run repeatedly. Never prints DATABASE_URL, passwords
 * or JWT secrets.
 */
import 'dotenv/config';
import { config } from '../src/config.js';
import { db } from '../src/db/index.js';

const dryRun = process.argv.includes('--dry-run');

function summary(label, value) {
  console.log(`  ${label.padEnd(34)} ${value}`);
}

try {
  console.log(`\nBuildPrice location migration → ${db.kind}${dryRun ? ' (dry run)' : ''}\n`);

  if (!dryRun) {
    await db.migrate();
    console.log('[1/2] schema applied (additive, IF NOT EXISTS only)');
  } else {
    console.log('[1/2] schema step skipped (dry run)');
  }

  const total = await db.scalar('SELECT count(*)::int AS c FROM suppliers');
  const withCoords = await db.scalar(
    'SELECT count(*)::int AS c FROM suppliers WHERE lat IS NOT NULL AND lng IS NOT NULL',
  );
  const unconfirmed = await db.scalar(
    `SELECT count(*)::int AS c FROM suppliers
      WHERE lat IS NOT NULL AND lng IS NOT NULL AND coords_verified = false`,
  );

  summary('suppliers total', total);
  summary('suppliers with coordinates', withCoords);
  summary('coordinates pending confirmation', unconfirmed);

  if (dryRun) {
    console.log('\n[2/2] backfill skipped (dry run). Re-run without --dry-run to apply.\n');
  } else {
    const updated = await db.scalar(
      `UPDATE suppliers
          SET coords_verified = true,
              location_updated_at = COALESCE(location_updated_at, created_at)
        WHERE lat IS NOT NULL AND lng IS NOT NULL AND coords_verified = false
        RETURNING 1`,
    );
    // db.scalar only returns the first row, so recount for an accurate number.
    const confirmed = await db.scalar(
      'SELECT count(*)::int AS c FROM suppliers WHERE coords_verified = true',
    );
    summary('rows confirmed by this run', updated == null ? 0 : unconfirmed);
    summary('suppliers now confirmed', confirmed);    console.log('\n[2/2] backfill complete. Existing coordinates preserved.\n');
  }

  await db.close();
  process.exit(0);
} catch (err) {
  console.error('\nLocation migration failed:', err.message);
  try {
    await db.close();
  } catch {
    /* already closed */
  }
  process.exit(1);
}
