/**
 * Stable, machine-readable error codes. Clients branch on `code`, never on `message`.
 * Add new codes here (and to docs/design/openapi.yaml) as modules need them.
 */
export const ErrorCodes = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_JSON: 'INVALID_JSON',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  NOT_FOUND: 'NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  // Auth
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  CSRF_FAILED: 'CSRF_FAILED',
  FORBIDDEN: 'FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  // Users (admin)
  CANNOT_CHANGE_OWN_ROLE: 'CANNOT_CHANGE_OWN_ROLE',
  // Movies (admin)
  MOVIE_ALREADY_EXISTS: 'MOVIE_ALREADY_EXISTS',
  MOVIE_ARCHIVED: 'MOVIE_ARCHIVED',
  // Cities and theatres (admin)
  CITY_ALREADY_EXISTS: 'CITY_ALREADY_EXISTS',
  CITY_NOT_FOUND: 'CITY_NOT_FOUND',
  CITY_HAS_THEATRES: 'CITY_HAS_THEATRES',
  THEATRE_ALREADY_EXISTS: 'THEATRE_ALREADY_EXISTS',
  THEATRE_HAS_DEPENDENTS: 'THEATRE_HAS_DEPENDENTS',
  THEATRE_HAS_SHOWS: 'THEATRE_HAS_SHOWS',
  // Screens (admin)
  THEATRE_NOT_FOUND: 'THEATRE_NOT_FOUND',
  SCREEN_ALREADY_EXISTS: 'SCREEN_ALREADY_EXISTS',
  SCREEN_HAS_DEPENDENTS: 'SCREEN_HAS_DEPENDENTS',
  LAYOUT_HAS_ACTIVE_SEATS: 'LAYOUT_HAS_ACTIVE_SEATS',
  SHOW_PRICE_MISSING: 'SHOW_PRICE_MISSING',
  // Shows (admin)
  MOVIE_NOT_FOUND: 'MOVIE_NOT_FOUND',
  SCREEN_NOT_FOUND: 'SCREEN_NOT_FOUND',
  SHOW_START_TOO_SOON: 'SHOW_START_TOO_SOON',
  SHOW_BEFORE_RELEASE: 'SHOW_BEFORE_RELEASE',
  SHOW_OVERLAP: 'SHOW_OVERLAP',
  SHOW_NOT_FOUND: 'SHOW_NOT_FOUND',
  SHOW_VERSION_CONFLICT: 'SHOW_VERSION_CONFLICT',
  SHOW_NOT_EDITABLE: 'SHOW_NOT_EDITABLE',
  // Reservations
  RESERVATION_STATE_CONFLICT: 'RESERVATION_STATE_CONFLICT',
  SHOW_NOT_BOOKABLE: 'SHOW_NOT_BOOKABLE',
  SEAT_NOT_FOUND: 'SEAT_NOT_FOUND',
  SEATS_UNAVAILABLE: 'SEATS_UNAVAILABLE',
  SHOW_RESERVATION_EXISTS: 'SHOW_RESERVATION_EXISTS',
  RESERVATION_LIMIT_REACHED: 'RESERVATION_LIMIT_REACHED',
  RESERVATION_NOT_FOUND: 'RESERVATION_NOT_FOUND',
  // Payments
  PAYMENT_STATE_CONFLICT: 'PAYMENT_STATE_CONFLICT',
  RESERVATION_NOT_ACTIVE: 'RESERVATION_NOT_ACTIVE',
  RESERVATION_EXPIRING_SOON: 'RESERVATION_EXPIRING_SOON',
  PAYMENT_IN_PROGRESS: 'PAYMENT_IN_PROGRESS',
  PAYMENT_GATEWAY_ERROR: 'PAYMENT_GATEWAY_ERROR',
  PAYMENT_GATEWAY_UNAVAILABLE: 'PAYMENT_GATEWAY_UNAVAILABLE',
  PAYMENT_NOT_FOUND: 'PAYMENT_NOT_FOUND',
  PAYMENT_SIGNATURE_INVALID: 'PAYMENT_SIGNATURE_INVALID',
  WEBHOOK_SIGNATURE_INVALID: 'WEBHOOK_SIGNATURE_INVALID',
  // Bookings
  BOOKING_NOT_FOUND: 'BOOKING_NOT_FOUND',
  BOOKING_CANCELLATION_CLOSED: 'BOOKING_CANCELLATION_CLOSED',
  // Idempotency
  IDEMPOTENCY_KEY_INVALID: 'IDEMPOTENCY_KEY_INVALID',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  IDEMPOTENCY_REQUEST_IN_PROGRESS: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
  // Lock contention (S5-06)
  RESOURCE_BUSY: 'RESOURCE_BUSY',
  // Background jobs (S6-01)
  QUEUE_UNAVAILABLE: 'QUEUE_UNAVAILABLE',
});

/** An expected error whose code, status and message are safe to send to the client. */
export class AppError extends Error {
  /**
   * @param {object} params
   * @param {string} params.code    One of ErrorCodes.
   * @param {number} params.status  HTTP status.
   * @param {string} params.message Client-safe message.
   * @param {unknown} [params.details] Client-safe structured details (e.g. field errors).
   * @param {unknown} [params.cause] Underlying error, logged but never sent.
   * @param {number} [params.retryAfterSeconds] Sent as the Retry-After header.
   */
  constructor({ code, status, message, details, cause, retryAfterSeconds }) {
    super(message, { cause });
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  static notFound(message = 'Resource not found') {
    return new AppError({ code: ErrorCodes.NOT_FOUND, status: 404, message });
  }
}
