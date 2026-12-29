// Socket.IO on the API process (S10-01; spec §10.4; CLAUDE.md §4.8; R24).
// - WebSocket only: long polling would need sticky sessions with more than one API instance.
// - Handshake: a valid access token in `auth.token`; otherwise connect_error with
//   data.code UNAUTHENTICATED. When the token expires the socket is closed, and the client
//   connects again with a fresh one.
// - Clients may only join and leave rooms of shows the public API shows them. Everything sent to
//   the rooms comes from the outbox (showBroadcaster.js); nothing is emitted here.
import { Server } from 'socket.io';
import { z } from 'zod';
import { verifyAccessToken } from '../modules/auth/accessToken.js';
import { getPublicShow } from '../modules/shows/shows.service.js';
import { AppError, ErrorCodes } from '../shared/errors/AppError.js';
import { createClusterAdapter } from './redisAdapter.js';
import { showRoom } from './showRooms.js';

/** Shows one socket can watch at once; a page needs one. */
export const MAX_SHOWS_PER_SOCKET = 5;

const showSchema = z.object({ showId: z.uuid() });

function parseShowId(message) {
  const result = showSchema.safeParse(message);
  if (result.success) return result.data.showId;
  throw new AppError({
    code: ErrorCodes.VALIDATION_ERROR,
    status: 400,
    message: 'showId must be a UUID',
  });
}

function authenticate(socket, next) {
  try {
    socket.data.auth = verifyAccessToken(socket.handshake.auth?.token);
  } catch {
    const error = new Error('Authentication required');
    error.data = { code: ErrorCodes.UNAUTHENTICATED };
    return next(error);
  }
  return next();
}

/** Runs a handler and answers through the client's callback: { ok } or { ok, error }. */
function answering(logger, handler) {
  return async (message, reply) => {
    const answer = typeof reply === 'function' ? reply : () => {};
    try {
      await handler(message);
      answer({ ok: true });
    } catch (error) {
      if (error instanceof AppError) {
        answer({ ok: false, error: { code: error.code, message: error.message } });
        return;
      }
      logger.error({ err: error }, 'Socket message failed');
      answer({
        ok: false,
        error: { code: ErrorCodes.INTERNAL_ERROR, message: 'Something went wrong' },
      });
    }
  };
}

function handleConnection(socket, logger) {
  const untilExpiry = socket.data.auth.expiresAt - Date.now();
  const expiry = setTimeout(() => socket.disconnect(true), untilExpiry);
  socket.on('disconnect', () => clearTimeout(expiry));

  // Counted before the lookup, so parallel joins cannot pass the limit.
  const watching = new Set();

  socket.on(
    'show:join',
    answering(logger, async (message) => {
      const showId = parseShowId(message);
      if (watching.has(showId)) return;
      if (watching.size >= MAX_SHOWS_PER_SOCKET) {
        throw new AppError({
          code: ErrorCodes.TOO_MANY_SHOWS_WATCHED,
          status: 409,
          message: `One connection can watch ${MAX_SHOWS_PER_SOCKET} shows`,
        });
      }
      watching.add(showId);
      try {
        await getPublicShow(showId);
      } catch (error) {
        watching.delete(showId);
        throw error;
      }
      // It may have left or disconnected during the lookup.
      if (socket.connected && watching.has(showId)) await socket.join(showRoom(showId));
    }),
  );

  socket.on(
    'show:leave',
    answering(logger, async (message) => {
      const showId = parseShowId(message);
      watching.delete(showId);
      await socket.leave(showRoom(showId));
    }),
  );
}

/**
 * @param {{ httpServer: import('node:http').Server, logger: import('pino').Logger }} params
 * @returns {{ close: () => void }} close drops this process's clients, who reconnect elsewhere
 */
export function startSocketServer({ httpServer, logger }) {
  const { adapter, close: closeAdapter } = createClusterAdapter(logger);
  const io = new Server(httpServer, {
    adapter,
    transports: ['websocket'],
    serveClient: false,
    maxHttpBufferSize: 10_000, // clients only ever send a show id
  });
  io.use(authenticate);
  io.on('connection', (socket) => handleConnection(socket, logger));

  return {
    close() {
      // Not io.close(), which also closes the HTTP server, nor io.disconnectSockets(), which
      // would disconnect the clients of every other API instance too.
      io.engine.close();
      closeAdapter();
    },
  };
}
