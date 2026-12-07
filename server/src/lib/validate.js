import { z } from 'zod';
import { badRequest } from './errors.js';

function flatten(error) {
  const out = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Validate req.body against a zod schema and replace it with the parsed value. */
export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(badRequest('Please check the highlighted fields', flatten(parsed.error)));
    }
    req.body = parsed.data;
    next();
  };
}

/** Parse and validate any input, throwing a 400 with field-level details. */
export function parse(schema, data, message = 'Invalid request') {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw badRequest(message, flatten(parsed.error));
  return parsed.data;
}

export const idParam = z.coerce.number().int().positive();

/** Parse a positive integer route parameter, returning a clean 400 for junk. */
export function requireId(value, label = 'id') {
  const parsed = idParam.safeParse(value);
  if (!parsed.success) throw badRequest(`Invalid ${label}`);
  return parsed.data;
}
