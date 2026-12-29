import { io } from 'socket.io-client';
import { api, getAccessToken, getErrorCode, refreshSession } from './axios';

/**
 * A Socket.IO connection to the API (S10-03), not connected yet. WebSocket only, like the server.
 * It reconnects by itself, with these two cases added, both about the access token (it lives 15
 * minutes, D13):
 * - refused as UNAUTHENTICATED: refresh the session once, then connect again;
 * - closed by the server, because the token expired: connect again (socket.io does not).
 * A session that cannot be refreshed leaves it closed; the page works on without live updates.
 */
export function createSocket() {
  const socket = io(new URL(api.defaults.baseURL, window.location.origin).origin, {
    autoConnect: false,
    multiplex: false,
    transports: ['websocket'],
    auth: (send) => send({ token: getAccessToken() }), // read again on every connect
  });

  let refreshed = false;
  let stopped = false;
  socket.on('connect', () => {
    refreshed = false;
  });
  socket.on('connect_error', async (error) => {
    if (error.data?.code !== 'UNAUTHENTICATED' || refreshed) return;
    refreshed = true;
    try {
      await refreshSession();
    } catch (refreshError) {
      // The session is over. After network trouble try the whole thing again a little later.
      if (getErrorCode(refreshError) !== 'NETWORK_ERROR') return;
      refreshed = false;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    if (!stopped) socket.connect();
  });
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') socket.connect();
  });

  return {
    socket,
    close() {
      stopped = true;
      socket.disconnect();
    },
  };
}
