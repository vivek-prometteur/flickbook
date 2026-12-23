import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getErrorCode } from '@/lib/axios';
import { serverNow } from '@/lib/serverClock';
import { createReservation, getReservation, releaseReservation } from '../api/reservationsApi';
import { useCountdown } from './useCountdown';

// Query keys owned by the shows feature; refetched when a hold changes what the map shows.
const seatMapKey = (showId) => ['shows', 'seats', showId];
const showKey = (showId) => ['shows', 'detail', showId];
const reservationKey = (reservationId) => ['reservations', reservationId];

// Only a lost or failed answer may be retried, and with the same Idempotency-Key (R3).
const TRANSIENT = ['NETWORK_ERROR', 'TIMEOUT', 'RESOURCE_BUSY', 'IDEMPOTENCY_REQUEST_IN_PROGRESS'];
function retryTransient(count, error) {
  const status = error?.response?.status ?? 0;
  return count < 2 && (TRANSIENT.includes(getErrorCode(error)) || status >= 500);
}

// While a hold sits at 0:00 but the server still says ACTIVE (clocks a moment apart), ask again.
const EXPIRY_POLL_MS = 2000;

/**
 * Seat selection and the server hold for one show (S6-07). The three seat states stay apart
 * (CLAUDE.md §3): `selectedSeatIds` is local UI only; `reservation` is the server's hold with
 * its own `expiresAt`; booked seats come only from the seat map. The countdown runs on the
 * server clock (lib/serverClock).
 * @param {string} showId
 */
export function useShowReservation(showId) {
  const queryClient = useQueryClient();
  const [selectedSeatIds, setSelectedSeatIds] = useState(() => new Set());
  const [reservationId, setReservationId] = useState(null);

  const reservationQuery = useQuery({
    queryKey: reservationKey(reservationId),
    queryFn: () => getReservation(reservationId),
    enabled: reservationId !== null,
    refetchInterval: (query) => {
      const hold = query.state.data;
      return hold?.status === 'ACTIVE' && Date.parse(hold.expiresAt) <= serverNow()
        ? EXPIRY_POLL_MS
        : false;
    },
  });
  const reservation = reservationId ? (reservationQuery.data ?? null) : null;
  const msLeft = useCountdown(reservation?.status === 'ACTIVE' ? reservation.expiresAt : null);
  const isActive = reservation?.status === 'ACTIVE' && msLeft > 0;
  const hasEnded = reservation !== null && !isActive;

  const refreshSeatMap = () => queryClient.invalidateQueries({ queryKey: seatMapKey(showId) });

  // When the clock reaches 0, ask the server (it reports the hold EXPIRED at once, S5-08) and
  // refresh the map, where the seats are free again.
  const timedOut = reservation?.status === 'ACTIVE' && msLeft === 0;
  useEffect(() => {
    if (!timedOut) return;
    queryClient.invalidateQueries({ queryKey: reservationKey(reservationId) });
    queryClient.invalidateQueries({ queryKey: seatMapKey(showId) });
  }, [timedOut, reservationId, showId, queryClient]);

  const reserve = useMutation({
    // One key per attempt, created by `hold()`; react-query retries reuse the same variables.
    mutationFn: createReservation,
    retry: retryTransient,
    onSuccess: (hold) => {
      queryClient.setQueryData(reservationKey(hold.id), hold);
      setReservationId(hold.id);
      setSelectedSeatIds(new Set());
      refreshSeatMap();
    },
    onError: (error) => {
      const code = getErrorCode(error);
      const details = error?.response?.data?.error?.details;
      if (error?.response?.status === 409 || code === 'SEAT_NOT_FOUND') refreshSeatMap();
      if (code === 'SEATS_UNAVAILABLE' || code === 'SEAT_NOT_FOUND') {
        const gone = new Set(details?.seatIds ?? []);
        setSelectedSeatIds((current) => new Set([...current].filter((id) => !gone.has(id))));
      }
      if (code === 'SHOW_NOT_BOOKABLE') {
        queryClient.invalidateQueries({ queryKey: showKey(showId) });
      }
      // A live hold for this show already exists (another tab, or before a reload): resume it.
      if (code === 'SHOW_RESERVATION_EXISTS' && details?.reservationId) {
        setSelectedSeatIds(new Set());
        setReservationId(details.reservationId);
      }
    },
  });

  const release = useMutation({
    mutationFn: releaseReservation,
    retry: retryTransient,
    onSuccess: (_, releasedId) => {
      queryClient.removeQueries({ queryKey: reservationKey(releasedId) });
      setReservationId(null);
      refreshSeatMap();
    },
  });

  function toggleSeat(seatId) {
    reserve.reset();
    setSelectedSeatIds((current) => {
      const next = new Set(current);
      if (!next.delete(seatId)) next.add(seatId);
      return next;
    });
  }

  /** @param {string[]} seatIds The picked seats that the map still shows as available. */
  function hold(seatIds) {
    reserve.mutate({ showId, seatIds, idempotencyKey: crypto.randomUUID() });
  }

  /** After a hold ended (expired or cancelled elsewhere): back to picking seats. */
  function startOver() {
    queryClient.removeQueries({ queryKey: reservationKey(reservationId) });
    setReservationId(null);
    reserve.reset();
    release.reset();
    refreshSeatMap();
  }

  return {
    selectedSeatIds,
    toggleSeat,
    clearSelection: () => setSelectedSeatIds(new Set()),
    hold,
    reserve,
    reservationId,
    reservation,
    reservationQuery,
    msLeft,
    isActive,
    hasEnded,
    release: () => release.mutate(reservationId),
    releaseMutation: release,
    startOver,
  };
}
