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
  if (appError.status >= 500) {
    (req.log ?? console).error({ err: appError.cause ?? appError }, 'Request failed');
  }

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
