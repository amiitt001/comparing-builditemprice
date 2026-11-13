import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

/**
 * One tiny data layer with two interchangeable engines:
 *
 *  - DATABASE_URL set  -> node-postgres Pool (Neon, Supabase, RDS, Render, local Postgres)
 *  - DATABASE_URL empty -> PGlite, a full PostgreSQL 17 build compiled to WASM that
 *                          persists to disk. Same SQL, zero install, perfect for demo runs.
 */

let engine;

if (config.databaseUrl) {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: Number(process.env.PG_POOL_MAX || 10),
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

  engine = {
    kind: 'pglite',
    async query(text, params = []) {
      return lite.query(text, params);
    },
    async exec(sql) {
      await lite.exec(sql);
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
