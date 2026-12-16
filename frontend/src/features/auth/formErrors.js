import { getErrorCode } from '@/lib/axios';

const MESSAGES = {
  INVALID_CREDENTIALS: 'Incorrect email or password.',
  EMAIL_ALREADY_REGISTERED: 'An account with this email already exists. Try signing in.',
  RATE_LIMITED: 'Too many attempts. Please wait a few minutes and try again.',
  FORBIDDEN: 'This request was refused. Reload the page and try again.',
  CSRF_FAILED: 'This request was refused. Reload the page and try again.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  TIMEOUT: 'The server took too long to answer. Please try again.',
};

/**
 * Puts a failed auth request onto a react-hook-form form: field errors from a
 * VALIDATION_ERROR go next to their fields; anything else becomes one form-level message.
 * @param {unknown} error Axios error.
 * @param {import('react-hook-form').UseFormSetError<any>} setError
 * @param {string[]} fields Form field names that can receive server messages.
 */
export function applyServerError(error, setError, fields) {
  const code = getErrorCode(error);

  if (code === 'VALIDATION_ERROR') {
    const details = error.response.data.error.details ?? [];
    let placed = false;
    for (const { path, message } of details) {
      if (fields.includes(path)) {
        setError(path, { type: 'server', message });
        placed = true;
      }
    }
    if (placed) return;
  }

  setError('root.server', {
    type: code,
    message: MESSAGES[code] ?? 'Something went wrong. Please try again.',
  });
}

/**
 * Only same-app paths are allowed as post-login targets, so a crafted
 * `/login?redirect=https://evil.example` link cannot send the user off-site.
 * @param {string | null} target
 */
export function safeRedirect(target, fallback = '/') {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) {
    return fallback;
  }
  return target;
}
