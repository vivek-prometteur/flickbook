import axios from 'axios';

/**
 * The single HTTP client. Feature API functions import this; never create other instances.
 * withCredentials sends the HttpOnly refresh cookie (scoped to /api/v1/auth).
 * The access token header and single-flight refresh interceptor are added in Sprint 2 (S2-09).
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  withCredentials: true,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

/** Pulls the stable error code from the API error envelope, or a client-side fallback. */
export function getErrorCode(error) {
  if (error?.response?.data?.error?.code) return error.response.data.error.code;
  if (error?.code === 'ECONNABORTED') return 'TIMEOUT';
  if (error?.request && !error.response) return 'NETWORK_ERROR';
  return 'UNKNOWN_ERROR';
}
