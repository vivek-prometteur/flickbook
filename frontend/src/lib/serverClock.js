/**
 * The server's clock as seen from this device (S6-07, spec §8: server-authoritative countdown).
 * Every API response carries X-Server-Time (epoch ms, taken when the server received the
 * request); the axios client reports it here with the time the request was sent and the time
 * the answer came back. The server read its clock somewhere in between, so the middle of that
 * round trip is the best local match, and the error is at most half the round trip.
 * Until the first response arrives the offset is 0 (the device clock).
 */

let offsetMs = 0;

/**
 * @param {string | undefined} header X-Server-Time value.
 * @param {number} sentAt Date.now() when the request was sent.
 * @param {number} receivedAt Date.now() when the response arrived.
 */
export function recordServerTime(header, sentAt, receivedAt) {
  const serverTime = Number(header);
  if (!header || !Number.isFinite(serverTime) || !(sentAt <= receivedAt)) return;
  offsetMs = serverTime - (sentAt + receivedAt) / 2;
}

/** Current server time in epoch milliseconds. */
export function serverNow() {
  return Date.now() + offsetMs;
}
