import * as authService from './auth.service.js';

export async function register(req, res) {
  const result = await authService.register(req.valid.body);
  res.status(201).json({ data: result });
}

export async function login(req, res) {
  const result = await authService.login(req.valid.body);
  // Tokens must never be cached by the browser or a proxy.
  res.set('Cache-Control', 'no-store');
  res.json({ data: result });
}
