import path from 'node:path';
import { fileURLToPath } from 'node:url';

import app from './app.js';
import { config } from './config.js';
import { db, initDb } from './db/index.js';
import { seed } from './db/seed.js';

async function start({ host = process.env.API_HOST } = {}) {
  await initDb();
  console.log(`[db] connected using ${db.kind}`);

  if (config.autoSeed) {
    const count = await db.scalar('SELECT count(*)::int AS c FROM suppliers');
    if (Number(count) === 0) {
      console.log('[seed] empty database detected — loading demo catalogue…');
      await seed();
    }
  }

  const server = app.listen(config.port, host, () => {
    console.log(`[api] BuildPrice listening on http://localhost:${config.port} (${config.env})`);
  });

  const shutdown = async (signal) => {
    console.log(`[api] ${signal} received — shutting down`);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  start().catch((err) => {
    console.error('[api] failed to start:', err);
    process.exit(1);
  });
}

export { start };
export default app;
