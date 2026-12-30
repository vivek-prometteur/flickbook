import { api, csrfHeaders } from '@/lib/axios';

/** @returns {Promise<{ user: object }>} The account is created but not signed in. */
export async function register(values) {
  const { data } = await api.post('/auth/register', values);
  return data.data;
}

/** @returns {Promise<{ accessToken: string, expiresIn: number, tokenType: string, user: object }>} */
export async function login(values) {
  const { data } = await api.post('/auth/login', values);
  return data.data;
}

/** Deletes the signed-in customer's account (S11-07); the server ends every session. */
export async function deleteAccount(password) {
  await api.delete('/auth/me', { data: { password } });
}

/** Revokes the refresh-token family behind the cookie. Always 204 on the server. */
export async function logout() {
  await api.post('/auth/logout', null, { headers: csrfHeaders() });
}
