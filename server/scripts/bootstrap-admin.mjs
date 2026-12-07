/**
 * Explicit first-run administrator bootstrap.
 *
 *   ADMIN_EMAIL=you@example.in npm run admin:bootstrap
 *   ADMIN_EMAIL=you@example.in npm run admin:bootstrap -- --reset
 *
 * Generates a cryptographically random one-time password, creates (or rotates)
 * a single admin account, marks it `must_change_password`, and prints the
 * credential once. The account cannot use admin APIs until the password has
 * been changed from /account.
 *
 * This script never deletes users. Use it before retiring a known demo admin.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { db, initDb } from '../src/db/index.js';
import { hashPassword } from '../src/lib/password.js';

const args = new Set(process.argv.slice(2));
const reset = args.has('--reset');
const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const name = String(process.env.ADMIN_NAME || 'BuildPrice Administrator').trim().slice(0, 80);

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Set ADMIN_EMAIL to a valid email address before running this script.');
  process.exit(1);
}

/** A high-entropy password that satisfies the API password policy. */
function generateOneTimePassword() {
  return `Bp-${randomBytes(24).toString('base64url')}-${randomInt(1000, 10000)}`;
}

let dbReady = true;
try {
  await initDb();

  const existing = await db.one(
    'SELECT id, role, status FROM users WHERE lower(email) = lower($1)',
    [email],
  );

  const password = generateOneTimePassword();
  const passwordHash = await hashPassword(password);

  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error('That email belongs to a non-admin account. Choose a different email.');
    }
    if (!reset) {
      throw new Error(
        'An admin with that email already exists. Re-run with --reset to rotate its password without deleting the user.',
      );
    }
    await db.query(
      `UPDATE users
          SET password_hash = $1,
              must_change_password = true,
              session_version = session_version + 1,
              status = 'active'
        WHERE id = $2`,
      [passwordHash, existing.id],
    );
    console.log('[admin] one-time password rotated for existing admin account.');
  } else {
    await db.query(
      `INSERT INTO users (name, email, password_hash, role, must_change_password, status)
       VALUES ($1, $2, $3, 'admin', true, 'active')`,
      [name, email, passwordHash],
    );
    console.log('[admin] admin account created.');
  }

  console.log('');
  console.log(`Email:    ${email}`);
  console.log(`Password: ${password}`);
  console.log('');
  console.log('This password is shown once. Sign in and change it immediately at /account.');
  console.log('Admin APIs remain locked until the password has been changed.');
} catch (err) {
  console.error(`[admin] ${err.message}`);
  process.exitCode = 1;
} finally {
  if (dbReady) await db.close().catch(() => {});
}
