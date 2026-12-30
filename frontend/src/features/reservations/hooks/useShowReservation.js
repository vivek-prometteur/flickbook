import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getErrorCode } from '@/lib/axios';
import { retryTransient } from '@/lib/retry';
import { serverNow } from '@/lib/serverClock';
import { newUuid } from '@/lib/uuid';
import {
  createReservation,
  getLiveReservation,
  getReservation,
  releaseReservation,
} from '../api/reservationsApi';
import { useCountdown } from './useCountdown';

// Query keys owned by the shows feature; refetched when a hold changes what the map shows.
const seatMapKey = (showId) => ['shows', 'seats', showId];
const showKey = (showId) => ['shows', 'detail', showId];
const reservationKey = (reservationId) => ['reservations', reservationId];

// While a hold sits at 0:00 but the server still says ACTIVE (clocks a moment apart), ask again.
const EXPIRY_POLL_MS = 2000;

/**
 * Seat selection and the server hold for one show (S6-07). The three seat states stay apart
 * (CLAUDE.md §3): `selectedSeatIds` is local UI only; `reservation` is the server's hold with
 * its own `expiresAt`; booked seats come only from the seat map. The countdown runs on the
 * server clock (lib/serverClock).
 * @param {string} showId
 * @param {{ isCustomer: boolean }} options isCustomer: signed in as a customer, who may have a hold.
 */
export function useShowReservation(showId, { isCustomer }) {
  const queryClient = useQueryClient();
  const [selectedSeatIds, setSelectedSeatIds] = useState(() => new Set());
  const [reservationId, setReservationId] = useState(null);

  // A hold made before a reload or a new sign-in: looked up once each time the page opens, before
  // anything can be picked. If that fails, trying to hold seats still finds it (see `reserve`).
  const { isLoading: isRestoring } = useQuery({
    queryKey: ['reservations', 'live', showId],
    queryFn: async () => {
      const hold = await getLiveReservation(showId);
      if (hold) {
        queryClient.setQueryData(reservationKey(hold.id), hold);
        setReservationId(hold.id);
      }
      return hold !== null;
    },
    enabled: isCustomer,
    retry: 1,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
  });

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
    // Picks that someone else took meanwhile are dropped here, and with them the notice about them.
    const seats = queryClient.getQueryData(seatMapKey(showId))?.seats ?? [];
    const available = seats.filter((seat) => seat.status === 'AVAILABLE');
    setSelectedSeatIds((current) => {
      const next = new Set(available.map((seat) => seat.seatId).filter((id) => current.has(id)));
      if (!next.delete(seatId)) next.add(seatId);
      return next;
    });
  }

  /** @param {string[]} seatIds The picked seats that the map still shows as available. */
  function hold(seatIds) {
    reserve.mutate({ showId, seatIds, idempotencyKey: newUuid() });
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
    isRestoring,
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
