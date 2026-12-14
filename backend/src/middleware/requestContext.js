import { randomUUID } from 'node:crypto';

// Accept a caller's correlation ID only if it is short and plain, so it cannot inject into logs.
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Assigns req.id (from X-Request-Id when safe, otherwise a new UUID) and echoes it back. */
export function requestContext(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}
