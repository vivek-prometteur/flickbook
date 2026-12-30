import { ConnectionError } from 'sequelize';
import { raiseAlert } from '../shared/alerts/alerts.js';
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

/** Turns unknown errors into a client-safe AppError. Stack traces never leave the server. */
export function toAppError(error) {
  if (error instanceof AppError) return error;

  // Errors raised by express.json() / body-parser carry a `type` field.
  if (error?.type === 'entity.parse.failed') {
    return new AppError({
      code: ErrorCodes.INVALID_JSON,
      status: 400,
      message: 'Request body is not valid JSON',
      cause: error,
    });
  }
  if (error?.type === 'entity.too.large') {
    return new AppError({
      code: ErrorCodes.PAYLOAD_TOO_LARGE,
      status: 413,
      message: 'Request body is too large',
      cause: error,
    });
  }

  // No connection to PostgreSQL: the pool is exhausted or the server is unreachable (S12-06).
  if (error instanceof ConnectionError) {
    return new AppError({
      code: ErrorCodes.RESOURCE_BUSY,
      status: 503,
      message: 'The service is busy; please try again in a moment',
      cause: error,
      retryAfterSeconds: 1,
    });
  }

  return new AppError({
    code: ErrorCodes.INTERNAL_ERROR,
    status: 500,
    message: 'An unexpected error occurred',
    cause: error,
  });
}

export function notFoundHandler(req, res, next) {
  next(AppError.notFound(`Route ${req.method} ${req.path} not found`));
}

/** Final Express error middleware. Response shape: { error: { code, message, details?, requestId } } */
export function errorHandler(error, req, res, next) {
  // Response already streaming: let Express close the connection.
  if (res.headersSent) return next(error);

  const appError = toAppError(error);

  // 4xx responses are already logged by pino-http; only unexpected failures need the stack.
  const log = req.log ?? console;
  const err = appError.cause ?? appError;
  if (appError.status === 500) {
    // Nobody expected this one: a bug (spec 12.7.14).
    raiseAlert(log, 'UNEXPECTED_ERROR', { err, requestId: req.id }, 'Request failed');
  } else if (appError.status > 500) {
    log.error({ err }, 'Request failed');
  }
  if (appError.status === 409) res.locals.conflictCode = appError.code; // httpMetrics.js

  if (appError.retryAfterSeconds !== undefined) {
    res.set('Retry-After', String(appError.retryAfterSeconds));
  }
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined && { details: appError.details }),
      requestId: req.id,
    },
  });
}
