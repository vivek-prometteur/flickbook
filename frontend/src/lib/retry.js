import { getErrorCode } from './axios';

const TRANSIENT = ['NETWORK_ERROR', 'TIMEOUT', 'RESOURCE_BUSY', 'IDEMPOTENCY_REQUEST_IN_PROGRESS'];

/**
 * React Query `retry` for mutations that are safe to repeat: only a lost or failed answer is
 * retried, twice at most, and with the same variables, so with the same Idempotency-Key (R3).
 */
export function retryTransient(count, error) {
  const status = error?.response?.status ?? 0;
  return count < 2 && (TRANSIENT.includes(getErrorCode(error)) || status >= 500);
}
