/**
 * Sanitized database check for BuildPrice.
 *
 *   node scripts/db-check.mjs            # connect + inspect only (read-only)
 *   node scripts/db-check.mjs --apply    # also apply schema.sql (IF NOT EXISTS only)
 *
 * Never prints DATABASE_URL/DIRECT_URL, passwords or JWT secrets. Uses the same
 * config and data layer as the server (server/src/db/index.js), no new deps.
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../src/config.js';
import { db, postgresConnectionString, postgresSslOptions } from '../src/db/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, '..', 'src', 'db', 'schema.sql');
const apply = process.argv.includes('--apply');

const EXPECTED_TABLES = [
  'users',
  'suppliers',
  'materials',
  'listings',
  'price_history',
  'bookmarks',
  'inquiries',
  'comparisons',
  'phone_otp_requests',
  'phone_otp_send_log',
];

function secrets() {
  const values = [process.env.DATABASE_URL, process.env.DIRECT_URL].filter(Boolean);
  const passwords = [];
  for (const raw of values) {
    try {
      const u = new URL(raw);
      if (u.password) passwords.push(decodeURIComponent(u.password), u.password);
    } catch {
      /* ignore malformed URLs */
    }
  }
  return { urls: values, passwords };
}

const { urls, passwords } = secrets();

function redact(text) {
  let out = String(text ?? '');
  for (const url of urls) out = out.split(url).join('[redacted-url]');
  for (const pw of passwords) if (pw) out = out.split(pw).join('[redacted]');
  return out;
}

function poolerType(u) {
  if (/\.pooler\.supabase\.com$/i.test(u.hostname)) {
    return u.port === '6543' ? 'transaction' : 'session';
  }
  if (/^db\..*\.supabase\.co$/i.test(u.hostname)) return 'direct';
  return 'custom/other';
}

function describeUrl(name) {
  const raw = process.env[name];
  if (!raw) return `${name}: not set`;
  try {
    const u = new URL(raw);
    const passLen = decodeURIComponent(u.password || '').length;
    return [
      `${name}: scheme=${u.protocol.replace(':', '')}`,
      'host=MASKED',
      `port=${u.port || '(default)'}`,
      `db=${u.pathname.replace(/^\//, '')}`,
      'user=MASKED',
      `password=MASKED(${passLen} chars)`,
      `params=${u.search || '(none)'}`,
      `pooler=${poolerType(u)}`,
    ].join(' ');
  } catch {
    return `${name}: present but not a valid connection URL`;
  }
}

function boolLabel(v) {
  return v === true ? 'true' : v === false ? 'false' : String(v);
}

async function main() {
  console.log('=== BuildPrice database check ===');
  console.log(`engine selected: ${db.kind}`);
  console.log(describeUrl('DATABASE_URL'));
  console.log(describeUrl('DIRECT_URL'));
  console.log(`NODE_ENV: ${config.env}`);
  console.log(`DATABASE_SSL (effective): ${boolLabel(config.databaseSsl)}`);
  console.log(`AUTO_SEED: ${boolLabel(config.autoSeed)}`);
  console.log(`JWT_SECRET: ${process.env.JWT_SECRET ? 'set (masked)' : 'not set (ephemeral dev secret)'}`);
  console.log(`SEED_PASSWORD: ${process.env.SEED_PASSWORD ? 'set (masked)' : 'not set (dev seeding requires it)'}`);
  console.log(`DATABASE_SSL_CA: ${config.databaseSslCa ? 'configured' : 'not set (system trust store)'}`);
  console.log('');

  try {
    const info = await db.one(
      `SELECT current_database() AS database,
              current_user AS "user",
              (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl,
              version() AS version`
    );
    console.log('connection: OK');
    console.log(`database: ${info.database}`);
    console.log('user: MASKED');
    console.log(`server: ${String(info.version).split(',')[0]}`);
    console.log(`ssl in use: ${boolLabel(info.ssl)}`);

    const probe = await db.scalar('SELECT 1 AS ok');
    console.log(`query probe: ${probe === 1 ? 'OK' : 'unexpected result'}`);
  } catch (err) {
    console.error('connection: FAILED');
    console.error(`reason: ${redact(err.message)}`);
    await db.close().catch(() => {});
    process.exitCode = 1;
    return;
  }

  if (apply) {
    console.log('');
    console.log('applying server/src/db/schema.sql (CREATE ... IF NOT EXISTS only)...');
    const schema = await readFile(SCHEMA_PATH, 'utf8');
    if (/\b(DROP|TRUNCATE)\b/i.test(schema.replace(/--.*$/gm, ''))) {
      console.error('refusing to apply: schema contains DROP/TRUNCATE');
      await db.close().catch(() => {});
      process.exitCode = 1;
      return;
    }
    await db.migrate();
    console.log('schema applied: OK');
  }

  const tables = await db.many(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`
  );
  const names = tables.map((t) => t.table_name);
  console.log('');
  console.log(`tables in public (${names.length}): ${names.length ? names.join(', ') : '(none)'}`);

  const missing = EXPECTED_TABLES.filter((t) => !names.includes(t));
  console.log(`required tables present: ${EXPECTED_TABLES.length - missing.length}/${EXPECTED_TABLES.length}`);
  if (missing.length) console.log(`missing: ${missing.join(', ')}`);

  if (names.length) {
    const indexes = await db.many(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`
    );
    const fks = await db.scalar(
      `SELECT count(*)::int AS n
         FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'`
    );
    const checks = await db.scalar(
      `SELECT count(*)::int AS n
         FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND constraint_type = 'CHECK'`
    );
    console.log(`indexes in public (${indexes.length}): ${indexes.map((i) => i.indexname).join(', ')}`);
    console.log(`foreign keys: ${fks}`);
    console.log(`check constraints: ${checks}`);
  }

  if (names.length) {
    console.log('');
    console.log('row counts (read-only):');
    for (const name of names) {
      const safe = name.replace(/"/g, '""');
      try {
        const n = await db.scalar(`SELECT count(*)::int AS n FROM "${safe}"`);
        console.log(`  ${name}: ${n}`);
      } catch (err) {
        console.log(`  ${name}: unavailable (${redact(err.message)})`);
      }
    }
  }

  if (process.env.DIRECT_URL) {
    console.log('');
    console.log('DIRECT_URL check (informational — the app uses DATABASE_URL only):');
    const client = new pg.Client({
      connectionString: postgresConnectionString(process.env.DIRECT_URL),
      ssl: postgresSslOptions(),
    });
    try {
      await client.connect();
      const row = await client.query('SELECT current_database() AS database, current_user AS "user"');
      console.log(`  connection: OK (database=${row.rows[0].database}, user=MASKED)`);
    } catch (err) {
      console.log(`  connection: FAILED (${redact(err.message)})`);
    } finally {
      await client.end().catch(() => {});
    }
  }

  await db.close();

  if (!apply && missing.length) {
    console.log('');
    console.log('next: run "node scripts/db-check.mjs --apply" to create the missing tables.');
  }
}

main().catch(async (err) => {
  console.error(`check failed: ${redact(err.message)}`);
  await db.close().catch(() => {});
  process.exitCode = 1;
});
