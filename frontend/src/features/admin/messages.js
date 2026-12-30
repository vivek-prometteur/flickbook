// Admin error messages by API error code (docs/design/openapi.yaml).
export const ADMIN_MESSAGES = {
  NOT_FOUND: 'It no longer exists. Go back and reload the list.',
  MOVIE_ALREADY_EXISTS:
    'A movie with this title, language and release date already exists (it may be archived).',
  MOVIE_ARCHIVED: 'The movie is archived. Unarchive it first.',
  CITY_ALREADY_EXISTS: 'This city already exists in this state.',
  CITY_NOT_FOUND: 'That city no longer exists.',
  CITY_HAS_THEATRES: 'Delete the theatres in this city first.',
  THEATRE_ALREADY_EXISTS: 'A theatre with this name already exists in this city.',
  THEATRE_NOT_FOUND: 'That theatre no longer exists.',
  THEATRE_HAS_DEPENDENTS:
    'Delete the screens of this theatre and move its staff to another one first.',
  SCREEN_ALREADY_EXISTS: 'A screen with this name already exists in this theatre.',
  SCREEN_HAS_DEPENDENTS: 'This screen has shows and cannot be deleted.',
  SCREEN_NOT_FOUND: 'That screen no longer exists.',
  MOVIE_NOT_FOUND: 'That movie no longer exists.',
  SHOW_NOT_FOUND: 'That show no longer exists. Reload the list.',
  SHOW_OVERLAP:
    'The screen is busy then: it overlaps another show (including the cleaning gap after each show).',
  SHOW_START_TOO_SOON: 'Too soon: a show must start after the booking cutoff from now.',
  SHOW_BEFORE_RELEASE: 'The movie is not released yet on that date.',
  SHOW_VERSION_CONFLICT:
    'Someone else changed this show. Cancel, then try again on the fresh list.',
  SHOW_NOT_EDITABLE: 'Booking for this show has closed, so it can no longer be rescheduled.',
  SHOW_NOT_CANCELLABLE: 'This show has already started or ended, so it cannot be cancelled.',
  BOOKING_NOT_FOUND: 'That booking does not exist.',
  BOOKING_NOT_CONFIRMED:
    'This booking is already cancelled, or its show is (then it is refunded by itself).',
  PAYMENT_NOT_FOUND: 'That payment does not exist.',
  PAYMENT_STATE_CONFLICT: 'This payment no longer waits for a person. Reload the page.',
  REFUND_NOT_FOUND: 'That refund does not exist.',
  REFUND_NOT_RETRYABLE:
    'This refund cannot be sent again. If Razorpay accepted it before, refund it by hand on the Razorpay Dashboard; it is noticed here by itself.',
  RESOURCE_BUSY: 'The system is busy. Please try again in a moment.',
  LAYOUT_HAS_ACTIVE_SEATS:
    'An upcoming show has seats held or booked, so the layout cannot change now.',
  QUEUE_UNAVAILABLE: 'The job queue cannot be reached right now. Try again shortly.',
  SHOW_PRICE_MISSING:
    'An upcoming show has no price for a seat category in the new layout. Cancel that show or wait until it starts.',
};
