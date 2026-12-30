import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

/**
 * Handles at most `max` requests at a time in this process (S12-06, spec 12.6.16) and answers
 * 503 RESOURCE_BUSY at once to the rest. Under overload that keeps the queue for database
 * connections short, so the accepted requests finish instead of all of them timing out together.
 * Nothing has run for a refused request, so it is safe to send again.
 * @param {number} max
 * @returns {import('express').RequestHandler}
 */
export function limitConcurrency(max) {
  let active = 0;
  return function limitConcurrencyMiddleware(req, res, next) {
    if (active >= max) {
      return next(
        new AppError({
          code: ErrorCodes.RESOURCE_BUSY,
          status: 503,
          message: 'The service is busy; please try again in a moment',
          retryAfterSeconds: 1,
        }),
      );
    }
    active += 1;
    // 'close' comes exactly once, also when the client gives up before the answer.
    res.once('close', () => {
      active -= 1;
    });
    return next();
  };
}
