// The ticket token: what the QR code holds (S11-01, R4). It says nothing about the customer.
//
// token = HMAC-SHA256(server key, ticket id), and the ticket id is a random UUID v4: nobody
// without the key can guess or make one. Only its SHA-256 hash is stored, so a copy of the
// database cannot be turned into tickets. Unlike a random token it can be worked out again, so
// the same QR code can be shown any time (S11-02), and one saved or printed earlier stays good.
import { createHash, createHmac } from 'node:crypto';
import { env } from '../../config/env.js';

// Outside production the key may be left out; it is then derived from JWT_ACCESS_SECRET.
const key =
  env.TICKET_TOKEN_SECRET ??
  createHmac('sha256', env.JWT_ACCESS_SECRET).update('flickbook:ticket-token').digest();

/** @param {string} ticketId @returns {string} 43 URL-safe characters */
export function tokenOf(ticketId) {
  return createHmac('sha256', key).update(`ticket:${ticketId}`).digest('base64url');
}

/** @param {string} token @returns {string} hex, as stored in tickets.token_hash */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}
