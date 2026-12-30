import { api } from '@/lib/axios';

// Customer seat holds (S5-03, S5-07). The server decides availability, prices and expiry.

/**
 * Holds seats. `idempotencyKey` is one UUID per hold attempt: a retry of the same attempt must
 * send the same key, so it can never create a second hold (R3).
 * @param {{ showId: string, seatIds: string[], idempotencyKey: string }} params
 */
export async function createReservation({ showId, seatIds, idempotencyKey }) {
  const { data } = await api.post(
    '/reservations',
    { showId, seatIds },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return data.data.reservation;
}

export async function getReservation(reservationId) {
  const { data } = await api.get(`/reservations/${reservationId}`);
  return data.data.reservation;
}

/** The caller's live hold for a show, or null. */
export async function getLiveReservation(showId) {
  const { data } = await api.get('/reservations', { params: { showId } });
  return data.data.reservations[0] ?? null;
}

/** Ends the hold. Idempotent on the server, so a retry is safe. */
export async function releaseReservation(reservationId) {
  await api.delete(`/reservations/${reservationId}`);
}
