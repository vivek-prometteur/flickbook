import { getErrorCode } from './axios';

// Messages every feature can show. Features pass their own map for their codes.
const COMMON_MESSAGES = {
  RATE_LIMITED: 'Too many attempts. Please wait a few minutes and try again.',
  FORBIDDEN: 'This request was refused. Reload the page and try again.',
  CSRF_FAILED: 'This request was refused. Reload the page and try again.',
  UNAUTHENTICATED: 'Your session has ended. Sign in again.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  TIMEOUT: 'The server took too long to answer. Please try again.',
};

const FALLBACK_MESSAGE = 'Something went wrong. Please try again.';

/** Field details of a VALIDATION_ERROR, as one readable line. */
function validationSummary(error) {
  const details = error?.response?.data?.error?.details ?? [];
  if (details.length === 0) return null;
  return details.map(({ path, message }) => (path ? `${path}: ${message}` : message)).join('; ');
}

/**
 * A message for a failed request, chosen by the stable error code (never the server's text).
 * @param {unknown} error Axios error.
 * @param {Record<string, string>} [messages] The feature's messages by code.
 */
export function errorMessage(error, messages = {}) {
  const code = getErrorCode(error);
  if (code === 'VALIDATION_ERROR') return validationSummary(error) ?? FALLBACK_MESSAGE;
  return messages[code] ?? COMMON_MESSAGES[code] ?? FALLBACK_MESSAGE;
}

/**
 * Puts a failed request onto a react-hook-form form: VALIDATION_ERROR details go next to their
 * fields; anything else (or details for fields the form does not have) becomes one form-level
 * message in errors.root.server.
 * @param {unknown} error Axios error.
 * @param {import('react-hook-form').UseFormSetError<any>} setError
 * @param {string[]} fields Form field names that can receive server messages.
 * @param {Record<string, string>} [messages] The feature's messages by code.
 */
export function applyServerError(error, setError, fields, messages = {}) {
  const code = getErrorCode(error);

  if (code === 'VALIDATION_ERROR') {
    const details = error.response.data.error.details ?? [];
    const placed = details.filter(({ path }) => fields.includes(path));
    placed.forEach(({ path, message }) => setError(path, { type: 'server', message }));
    if (placed.length === details.length && placed.length > 0) return;
  }

  setError('root.server', { type: code, message: errorMessage(error, messages) });
}
