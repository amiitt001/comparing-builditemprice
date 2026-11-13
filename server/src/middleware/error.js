import { HttpError } from '../lib/errors.js';

export const notFoundHandler = (req, res) => {
  res.status(404).json({ error: { message: `No route matches ${req.method} ${req.originalUrl}` } });
};

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: { message: err.message, details: err.details },
    });
  }

  // Postgres constraint violations we can explain nicely.
  if (['23505', '23514', '23503', '22001'].includes(err.code)) {
    return res.status(400).json({
      error: {
        message: 'That value could not be saved. Please check the form and try again.',
        details: { _: err.detail || err.message },
      },
    });
  }

  console.error('[error]', err);
  return res.status(500).json({ error: { message: 'Something went wrong on our side. Please try again.' } });
};
