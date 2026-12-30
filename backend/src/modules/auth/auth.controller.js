import { ErrorCodes } from '../../shared/errors/AppError.js';
import * as authService from './auth.service.js';
import { clearSessionCookies, readRefreshCookie, setSessionCookies } from './sessionCookies.js';

export async function register(req, res) {
  const result = await authService.register(req.valid.body);
  res.status(201).json({ data: result });
}

export async function login(req, res) {
  const { body, refresh } = await authService.login(req.valid.body);
  setSessionCookies(res, refresh.token, refresh.expiresAt);
  // Tokens must never be cached by the browser or a proxy.
  res.set('Cache-Control', 'no-store');
  res.json({ data: body });
}

export async function refresh(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const { body, refresh: next } = await authService.refresh(readRefreshCookie(req), {
      requestId: req.id,
    });
    setSessionCookies(res, next.token, next.expiresAt);
    res.json({ data: body });
  } catch (error) {
    // A dead session: drop the cookies so the browser stops sending them.
    if (error.code === ErrorCodes.INVALID_REFRESH_TOKEN) clearSessionCookies(res);
    throw error;
  }
}

export async function logout(req, res) {
  await authService.logout(readRefreshCookie(req));
  clearSessionCookies(res);
  res.set('Cache-Control', 'no-store');
  res.status(204).end();
}

export async function deleteMe(req, res) {
  await authService.deleteAccount({
    userId: req.auth.userId,
    password: req.valid.body.password,
    requestId: req.id,
  });
  clearSessionCookies(res);
  res.set('Cache-Control', 'no-store');
  res.status(204).end();
}

export async function me(req, res) {
  const result = await authService.getCurrentUser(req.auth.userId);
  res.set('Cache-Control', 'no-store');
  res.json({ data: result });
}
