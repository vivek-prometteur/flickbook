// Messages for reservation error codes (S5-03 to S5-07), shown via errorMessage().
export const reservationMessages = {
  SEATS_UNAVAILABLE:
    'Some of the seats you picked were just taken. The map is updated; pick again.',
  SEAT_NOT_FOUND: 'Some of the seats you picked are no longer on sale. Pick again.',
  SHOW_NOT_BOOKABLE: 'Booking for this show has closed.',
  SHOW_NOT_FOUND: 'This show is no longer available.',
  RESERVATION_LIMIT_REACHED:
    'You already hold seats for other shows. Finish or release one of those holds first.',
  RESERVATION_NOT_FOUND: 'This hold no longer exists.',
  RESERVATION_STATE_CONFLICT: 'This hold is already booked and cannot be released.',
  IDEMPOTENCY_REQUEST_IN_PROGRESS: 'Your request is still being processed. Please wait.',
  RESOURCE_BUSY: 'Seats are busy right now. Please try again in a moment.',
};
