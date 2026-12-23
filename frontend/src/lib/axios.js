import axios from 'axios';
import { recordServerTime } from './serverClock';

/**
 * The single HTTP client. Feature API functions import this; never create other instances.
 * withCredentials sends the HttpOnly refresh cookie (scoped to /api/v1/auth).
 *
 * Session handling (D13, R18):
 * - The access token lives only in this module's memory, never in storage.
 * - Every request carries `Authorization: Bearer <token>` when we have one.
 * - A 401 UNAUTHENTICATED on a normal request triggers one refresh, then one retry.
 * - Refresh is single-flight: concurrent 401s share one POST /auth/refresh. Across tabs the
 *   Web Locks API serializes refreshes, so two tabs never send the same refresh cookie (strict
 *   reuse detection would otherwise revoke the whole session).
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  withCredentials: true,
  timeout: 15000,
  // No default Content-Type: axios sets application/json for object bodies itself. Forcing it
  // makes a bodyless POST (refresh, logout) send the text "null", which express.json() rejects.
});

/** Pulls the stable error code from the API error envelope, or a client-side fallback. */
export function getErrorCode(error) {
  if (error?.response?.data?.error?.code) return error.response.data.error.code;
  if (error?.code === 'ECONNABORTED') return 'TIMEOUT';
  if (error?.request && !error.response) return 'NETWORK_ERROR';
  return 'UNKNOWN_ERROR';
}

// ---------------------------------------------------------------------------------------------
// Access token and session

const CSRF_COOKIE_NAME = 'fb_csrf';
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const REFRESH_LOCK_NAME = 'flickbook-auth-refresh';

// Auth endpoints answer 401 for their own reasons (bad password, dead refresh token); a 401
// from them must never start a refresh.
const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

let accessToken = null;
let refreshPromise = null;
const sessionEndListeners = new Set();

/** @param {string | null} token */
export function setAccessToken(token) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

/** Reads the readable CSRF cookie set next to the HttpOnly refresh cookie. */
export function readCsrfToken() {
  const prefix = `${CSRF_COOKIE_NAME}=`;
  const entry = document.cookie.split('; ').find((part) => part.startsWith(prefix));
  return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
}

/** True when the browser holds session cookies (both are set and cleared together). */
export function hasSessionCookie() {
  return readCsrfToken() !== null;
}

/** Headers for the cookie-authenticated auth endpoints (refresh, logout). */
export function csrfHeaders() {
  const token = readCsrfToken();
  return token ? { [CSRF_HEADER_NAME]: token } : {};
}

/**
 * Called when the session is gone (refresh rejected). AuthProvider subscribes to drop the user.
 * @param {() => void} listener
 * @returns {() => void} unsubscribe
 */
export function onSessionEnd(listener) {
  sessionEndListeners.add(listener);
  return () => sessionEndListeners.delete(listener);
}

function endSession() {
  accessToken = null;
  sessionEndListeners.forEach((listener) => listener());
}

async function postRefresh() {
  // Read the CSRF cookie inside the lock: another tab may have just rotated it.
  const { data } = await api.post('/auth/refresh', null, { headers: csrfHeaders() });
  return data.data;
}

function withRefreshLock(fn) {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(REFRESH_LOCK_NAME, fn);
  }
  return fn();
}

/**
 * Rotates the refresh cookie and stores the new access token. Single-flight: every caller
 * during one refresh gets the same promise.
 * Resolves with `{ accessToken, expiresIn, tokenType, user }`. Rejects with the axios error;
 * when the server rejects the session (401) the session-end listeners run first.
 */
export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = withRefreshLock(postRefresh)
      .then((session) => {
        accessToken = session.accessToken;
        return session;
      })
      .catch((error) => {
        // Only a definite "no valid session" ends it; a network blip keeps the cookies.
        if (error?.response?.status === 401) endSession();
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function isNoRefreshPath(url = '') {
  return NO_REFRESH_PATHS.some((path) => url.endsWith(path));
}

api.interceptors.request.use((config) => {
  if (accessToken && !config.headers.has('Authorization')) {
    config.headers.set('Authorization', `Bearer ${accessToken}`);
  }
  config.sentAt = Date.now(); // for the server clock offset
  return config;
});

// Server clock (S6-07): every response, success or error, carries X-Server-Time.
function trackServerTime(response) {
  if (response?.config?.sentAt) {
    recordServerTime(response.headers?.['x-server-time'], response.config.sentAt, Date.now());
  }
}

api.interceptors.response.use(
  (response) => {
    trackServerTime(response);
    return response;
  },
  (error) => {
    trackServerTime(error?.response);
    throw error;
  },
);

api.interceptors.response.use(undefined, async (error) => {
  const config = error?.config;
  const isExpiredAuth =
    error?.response?.status === 401 && getErrorCode(error) === 'UNAUTHENTICATED';

  if (!config || !isExpiredAuth || config._authRetried || isNoRefreshPath(config.url)) {
    throw error;
  }

  // Without session cookies a refresh cannot succeed; report the original 401.
  if (!hasSessionCookie()) {
    endSession();
    throw error;
  }

  let fresh;
  try {
    ({ accessToken: fresh } = await refreshSession());
  } catch (refreshError) {
    // Session gone: the caller sees its own 401. Network trouble: the caller sees that.
    throw refreshError?.response?.status === 401 ? error : refreshError;
  }
  config._authRetried = true;
  config.headers.set('Authorization', `Bearer ${fresh}`);
  return api.request(config);
});
