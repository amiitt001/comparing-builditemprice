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

  // body-parser and similar middleware attach their own 4xx status. Honour it
  // instead of turning a malformed request into an opaque 500.
  const status = err.status || err.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return res.status(status).json({
      error: { message: status === 400 ? 'Malformed request body' : err.message },
    });
  }

  // Postgres constraint violations. Log non-sensitive shape information for
  // operators, but never forward SQL text, constraint names or row values to the
  // client: they can disclose schema details and user data.
  if (['23505', '23514', '23503', '22001'].includes(err.code)) {
    console.error('[db] constraint violation', {
      code: err.code,
      constraint: err.constraint,
      table: err.table,
    });
    return res.status(400).json({
      error: {
        message: 'That value could not be saved. Please check the form and try again.',
      },
    });
  }

  console.error('[error]', err);
  return res.status(500).json({ error: { message: 'Something went wrong on our side. Please try again.' } });
};
