/**
 * Inspect and safely retire accounts created by the old demo seed.
 *
 *   npm run demo:retire            # read-only report (default)
 *   npm run demo:retire -- --disable
 *
 * --disable suspends the known demo accounts and revokes their sessions. It does
 * NOT delete rows, so audit history and foreign keys stay intact. The command
 * refuses to proceed if doing so would leave the database with no active admin:
 * bootstrap a real administrator first.
 */
import { db, initDb } from '../src/db/index.js';

const LEGACY_DEMO_EMAILS = [
  'admin@buildprice.in',
  'contractor@buildprice.in',
  'supplier@buildprice.in',
  ...[1, 2, 3, 4, 5, 6].map((n) => `partner${n}@buildprice.in`),
];
const disable = process.argv.includes('--disable');

const placeholders = LEGACY_DEMO_EMAILS.map((_, i) => `$${i + 1}`).join(', ');
const lowerEmails = LEGACY_DEMO_EMAILS.map((email) => email.toLowerCase());

let dbReady = true;
try {
  await initDb();

  const rows = await db.many(
    `SELECT id, email, role, status
       FROM users
      WHERE lower(email) IN (${placeholders})
      ORDER BY email`,
    lowerEmails,
  );

  console.log('=== Legacy demo account inspection ===');
  if (!rows.length) {
    console.log('No known demo accounts were found. Nothing to do.');
  } else {
    for (const row of rows) {
      console.log(`- ${row.email}  role=${row.role}  status=${row.status}`);
    }
  }

  if (!rows.length) {
    // Nothing else to do.
  } else if (!disable) {
    console.log('');
    console.log('No changes made (read-only).');
    console.log('To suspend these accounts and revoke their sessions, run:');
    console.log('  npm run demo:retire -- --disable');
    console.log('Create a real admin first with:');
    console.log('  ADMIN_EMAIL=you@example.in npm run admin:bootstrap');
  } else {
    const demoAdminIds = rows.filter((row) => row.role === 'admin').map((row) => row.id);
    const otherActiveAdmins = await db.scalar(
      `SELECT count(*)::int AS n
         FROM users
        WHERE role = 'admin'
          AND status = 'active'
          AND lower(email) NOT IN (${placeholders})`,
      lowerEmails,
    );

    if (demoAdminIds.length && Number(otherActiveAdmins) === 0) {
      console.error('');
      console.error(
        'Refusing to disable the demo administrator: it is the only active admin. Bootstrap a real admin first with "npm run admin:bootstrap".',
      );
      process.exitCode = 1;
    } else {
      for (const row of rows) {
        await db.query(
          `UPDATE users
              SET status = 'suspended',
                  session_version = session_version + 1
            WHERE id = $1`,
          [row.id],
        );
      }
      console.log('');
      console.log(
        `Suspended ${rows.length} legacy demo account(s) and revoked their sessions. No users were deleted.`,
      );
    }
  }
} catch (err) {
  console.error(`[demo:retire] ${err.message}`);
  process.exitCode = 1;
} finally {
  if (dbReady) await db.close().catch(() => {});
}
