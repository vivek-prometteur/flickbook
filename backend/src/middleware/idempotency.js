// Idempotency-Key handling for retryable creation requests (S5-05, R3; spec 12.3.12, 12.7.12).
// Put after authenticate and validate(): the key is per user and the fingerprint is taken from
// the validated body and, on routes that have them, path parameters (S9-02): the same key sent for
// another booking is a different request, never a replay.
//
// The key is claimed before the handler runs and the response is stored before it is sent, so
// a retry that arrives after the client saw nothing (timeout, dropped connection) gets the same
// answer. Stored: every response below 500 (201, and business refusals such as 409 — same
// request, same answer). A 5xx releases the key so the retry runs again.
//
// Known gap: the outcome is stored right after the business transaction commits, not inside it.
// If the process dies between the two, the key stays IN_PROGRESS until it expires and retries
// with it get 409; a retry with a new key is then held back by the business rules (for
// reservations, D4: SHOW_RESERVATION_EXISTS).
import * as idempotencyService from '../modules/idempotency/idempotency.service.js';
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const REPLAYED_HEADER = 'Idempotent-Replayed';

// 1–255 visible ASCII characters; clients should send a fresh UUID v4 per logical request.
const KEY_PATTERN = /^[\x21-\x7E]{1,255}$/;

/**
 * @param {string} scope Operation name, unique per route, e.g. 'reservations:create'.
 * @returns {import('express').RequestHandler}
 */
export function idempotency(scope) {
  return async function idempotencyMiddleware(req, res, next) {
    const key = req.get(IDEMPOTENCY_HEADER);
    if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
      return next(
        new AppError({
          code: ErrorCodes.IDEMPOTENCY_KEY_INVALID,
          status: 400,
          message: `Send an ${IDEMPOTENCY_HEADER} header (a new UUID for each new request)`,
        }),
      );
    }
    if (!req.auth?.userId) {
      return next(new Error(`idempotency("${scope}") needs authenticate before it`));
    }

    const started = await idempotencyService.begin({
      scope,
      userId: req.auth.userId,
      key,
      body: req.valid?.params
        ? { params: req.valid.params, body: req.valid.body }
        : req.valid?.body,
    });
    if ('replay' in started) {
      res.set(REPLAYED_HEADER, 'true');
      return res.status(started.replay.status).json(started.replay.body);
    }

    const sendJson = res.json.bind(res);
    let recorded = false;
    res.json = (payload) => {
      if (recorded) return sendJson(payload);
      recorded = true;
      const save =
        res.statusCode >= 500
          ? idempotencyService.release(started.id)
          : idempotencyService.complete(started.id, res.statusCode, payload);
      save
        .catch((error) => req.log?.error({ err: error }, 'Idempotency outcome not stored'))
        .finally(() => sendJson(payload));
      return res;
    };
    return next();
  };
}
