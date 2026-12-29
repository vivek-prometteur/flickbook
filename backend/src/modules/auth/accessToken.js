import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

const ISSUER = 'flickbook';
const AUDIENCE = 'flickbook-api';

/**
 * Signs a short-lived access token (D13). The client keeps it in memory only and sends it as
 * `Authorization: Bearer <token>`. Checked by the authenticate() middleware.
 * @param {{ id: string, role: string }} user
 */
export function signAccessToken(user) {
  const token = jwt.sign({ role: user.role }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: user.id,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  });
  return { accessToken: token, expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
}

/**
 * Verifies signature, algorithm, issuer, audience and expiry. Throws (jsonwebtoken errors) when
 * any check fails. The algorithm is pinned so a token signed with "none" or RS256 is rejected.
 * @param {string} token
 * @returns {{ userId: string, role: string, expiresAt: number }} expiresAt in epoch ms
 */
export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  return { userId: payload.sub, role: payload.role, expiresAt: payload.exp * 1000 };
}
