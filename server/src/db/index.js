import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';
import { SUPABASE_PROD_CA_2021 } from './supabaseCa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');
const SERVER_DIR = path.resolve(__dirname, '..', '..');

/**
 * Build the TLS options for node-postgres. Certificate verification is always
 * enabled. `DATABASE_SSL_CA` may contain a PEM certificate or a path to one when
 * the provider's CA is not trusted by the host's system store.
 */
export function postgresSslOptions(configuredCa = config.databaseSslCa) {
  if (!config.databaseSsl) return undefined;
  const configured = String(configuredCa || '').trim();
  if (!configured) return { rejectUnauthorized: true };
  let pem;
  if (configured.includes('-----BEGIN CERTIFICATE-----')) {
    pem = configured.replace(/\\n/g, '\n');
  } else {
    const serverRelative = path.resolve(SERVER_DIR, configured);
    const rootRelative = path.resolve(SERVER_DIR, '..', configured);
    const caPath = existsSync(serverRelative)
      ? serverRelative
      : existsSync(rootRelative)
        ? rootRelative
        : null;
    if (caPath) {
      pem = readFileSync(caPath, 'utf8');
    } else if (path.basename(configured) === 'supabase-prod-ca-2021.crt') {
      pem = SUPABASE_PROD_CA_2021;
    } else {
      pem = readFileSync(serverRelative, 'utf8');
    }
  }
  return { rejectUnauthorized: true, ca: pem };
}

/**
 * A connection string can carry `sslmode=no-verify`, which node-postgres would
 * translate into `rejectUnauthorized: false`. When we manage TLS explicitly,
 * remove those parameters so the URL cannot weaken the connection policy.
 */
export function postgresConnectionString(raw = config.databaseUrl) {
  if (!config.databaseSsl || !raw) return raw;
  try {
    const url = new URL(raw);
    for (const key of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey']) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return raw;
  }
}

/**
 * One tiny data layer with two interchangeable engines:
 *
 *  - DATABASE_URL set  -> node-postgres Pool (Neon, Supabase, RDS, Render, local Postgres)
 *  - DATABASE_URL empty -> PGlite, a full PostgreSQL 17 build compiled to WASM that
 *                          persists to disk. Same SQL, zero install, perfect for demo runs.
 */

let engine;

// Production must use a real PostgreSQL connection (Supabase/Render/…). The
// PGlite engine is a local-development convenience and must never silently back
// a production deployment: on a serverless host its filesystem is read-only and
// on any host it would quietly fork the dataset from the managed database.
if (config.isProd && !config.databaseUrl) {
  throw new Error('DATABASE_URL must be set in production; the local PGlite engine is not allowed.');
}

if (config.databaseUrl) {
  const pool = new pg.Pool({
    connectionString: postgresConnectionString(),
    ssl: postgresSslOptions(),
    max: Number(process.env.PG_POOL_MAX || (config.isVercel ? 3 : 10)),
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));

  engine = {
    kind: 'postgres',
    async query(text, params = []) {
      return pool.query(text, params);
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn((text, params = []) => client.query(text, params));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
} else {
  const dataDir = path.isAbsolute(config.pgliteDataDir)
    ? config.pgliteDataDir
    : path.join(process.cwd(), config.pgliteDataDir);

  // PGlite's Node FS shim only creates the leaf directory, so make the tree first.
  await mkdir(dataDir, { recursive: true });

  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite(dataDir);
  let txQueue = Promise.resolve();

  engine = {
    kind: 'pglite',
    async query(text, params = []) {
      return lite.query(text, params);
    },
    async exec(sql) {
      await lite.exec(sql);
    },
    async transaction(fn) {
      // PGlite shares one connection in-process, so serialize transactions to
      // avoid overlapping BEGIN/COMMIT statements under concurrent requests.
      const run = txQueue.then(async () => {
        await lite.exec('BEGIN');
        try {
          const result = await fn((text, params = []) => lite.query(text, params));
          await lite.exec('COMMIT');
          return result;
        } catch (err) {
          await lite.exec('ROLLBACK');
          throw err;
        }
      });
      txQueue = run.catch(() => {});
      return run;
    },
    async close() {
      await lite.close();
    },
  };
}

export const db = {
  kind: engine.kind,
  query: (text, params) => engine.query(text, params),
  exec: (sql) => engine.exec(sql),

  async many(text, params) {
    const { rows } = await engine.query(text, params);
    return rows;
  },

  async one(text, params) {
    const { rows } = await engine.query(text, params);
    return rows[0] || null;
  },

  async scalar(text, params) {
    const row = await db.one(text, params);
    return row ? Object.values(row)[0] : null;
  },

  /** Run a set of statements inside a transaction. Callback receives a query fn. */
  async transaction(fn) {
    if (engine.transaction) return engine.transaction(fn);
    await engine.exec('BEGIN');
    try {
      const result = await fn(engine.query);
      await engine.exec('COMMIT');
      return result;
    } catch (err) {
      await engine.exec('ROLLBACK');
      throw err;
    }
  },

  async migrate() {
    const schema = await readFile(SCHEMA_PATH, 'utf8');
    await engine.exec(schema);
  },

  close: () => engine.close(),
};

export async function initDb() {
  await db.migrate();
  return db;
}
