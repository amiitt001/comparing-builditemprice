export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message = 'Invalid request', details) => new HttpError(400, message, details);
export const unauthorized = (message = 'Please sign in to continue') => new HttpError(401, message);
export const forbidden = (message = 'You do not have access to this resource', details) =>
  new HttpError(403, message, details);
export const notFound = (message = 'Not found') => new HttpError(404, message);
export const conflict = (message = 'Resource already exists') => new HttpError(409, message);

/** Wrap async route handlers so rejected promises reach the error middleware. */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
