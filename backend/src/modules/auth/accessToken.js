import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

const ISSUER = 'flickbook';
const AUDIENCE = 'flickbook-api';

/**
 * Signs a short-lived access token (D13). The client keeps it in memory only and sends it as
 * `Authorization: Bearer <token>`. Verification is added with authenticate() in S2-06.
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
