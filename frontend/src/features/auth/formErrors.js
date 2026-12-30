import { getErrorCode } from '@/lib/axios';
import { applyServerError as applyServerErrorWith } from '@/lib/formErrors';

const MESSAGES = {
  INVALID_CREDENTIALS: 'Incorrect email or password.',
  EMAIL_ALREADY_REGISTERED: 'An account with this email already exists. Try signing in.',
};

/**
 * Puts a failed auth request onto a react-hook-form form (see lib/formErrors). A taken email goes
 * next to its field.
 * @param {unknown} error Axios error.
 * @param {import('react-hook-form').UseFormSetError<any>} setError
 * @param {string[]} fields Form field names that can receive server messages.
 */
export function applyServerError(error, setError, fields) {
  if (getErrorCode(error) === 'EMAIL_ALREADY_REGISTERED') {
    const message = MESSAGES.EMAIL_ALREADY_REGISTERED;
    setError('email', { type: 'server', message }, { shouldFocus: true });
    return;
  }
  applyServerErrorWith(error, setError, fields, MESSAGES);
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
