import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createSocket } from '@/lib/socket';

const SEAT_EVENTS = ['seat:reserved', 'seat:released', 'seat:booked'];
const JOIN_TIMEOUT_MS = 5000;

/** The seat map with one seat event applied. */
function withSeatEvent(seatMap, { seatIds, status, version }) {
  const changed = new Set(seatIds);
  return {
    ...seatMap,
    version,
    seats: seatMap.seats.map((seat) => (changed.has(seat.seatId) ? { ...seat, status } : seat)),
  };
}

/**
 * Keeps a show's seat map current while the page is open (S10-03; CLAUDE.md §4.8). The API stays
 * the source of truth; events are hints. Each carries the show's next number, and the map says
 * which number it includes:
 * - already included → ignored;
 * - exactly the next → applied to the cached map, no request;
 * - anything else, so some were missed → the map is fetched again.
 * Every connect and reconnect joins the room first and then fetches the map, so nothing can fall
 * in between.
 * @param {string} showId
 * @param {{ enabled: boolean, seatMap: import('@tanstack/react-query').UseQueryResult }} options
 *   enabled: signed in (the server refuses others)
 */
export function useLiveSeatMap(showId, { enabled, seatMap }) {
  const queryClient = useQueryClient();
  const latestVersion = useRef(0); // highest number heard of for this show
  const { data, dataUpdatedAt } = seatMap;

  const refetchSeatMap = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['shows', 'seats', showId] }),
    [queryClient, showId],
  );

  useEffect(() => {
    if (!enabled) return undefined;
    latestVersion.current = 0;
    const seatMapKey = ['shows', 'seats', showId];
    const { socket, close } = createSocket();

    const refetchShow = () =>
      queryClient.invalidateQueries({ queryKey: ['shows', 'detail', showId] });

    socket.on('connect', () => {
      socket.timeout(JOIN_TIMEOUT_MS).emit('show:join', { showId }, (error, answer) => {
        if (error) {
          // No answer in time: start over with a new connection.
          if (socket.connected) socket.disconnect().connect();
          return;
        }
        if (!answer.ok) return;
        refetchSeatMap();
        refetchShow();
      });
    });

    for (const name of SEAT_EVENTS) {
      socket.on(name, (event) => {
        if (event.showId !== showId) return;
        latestVersion.current = Math.max(latestVersion.current, event.version);
        const state = queryClient.getQueryState(seatMapKey);
        // The answer on its way may be older or newer than this event: judged when it is here,
        // in the effect below.
        if (!state?.data || state.fetchStatus !== 'idle') return;
        if (event.version <= state.data.version) return;
        if (event.version === state.data.version + 1) {
          queryClient.setQueryData(seatMapKey, withSeatEvent(state.data, event));
        } else {
          refetchSeatMap();
        }
      });
    }

    socket.on('show:cancelled', (event) => {
      if (event.showId !== showId) return;
      refetchSeatMap();
      refetchShow();
    });

    socket.connect();
    return close;
  }, [enabled, showId, queryClient, refetchSeatMap]);

  // A map that arrived while events were coming in can already be behind them.
  useEffect(() => {
    if (enabled && data && data.version < latestVersion.current) refetchSeatMap();
  }, [enabled, data, dataUpdatedAt, refetchSeatMap]);
}
