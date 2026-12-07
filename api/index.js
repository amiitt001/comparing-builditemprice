import app from '../server/src/app.js';

/**
 * Vercel Serverless Function entry point.
 *
 * The Express app is exported as a request handler. Schema initialisation is
 * intentionally NOT run here — run it once via `npm run db:init` against the
 * production database before the first deployment.
 */
export default app;
