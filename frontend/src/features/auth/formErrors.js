import { applyServerError as applyServerErrorWith } from '@/lib/formErrors';

const MESSAGES = {
  INVALID_CREDENTIALS: 'Incorrect email or password.',
  EMAIL_ALREADY_REGISTERED: 'An account with this email already exists. Try signing in.',
};

/**
 * Puts a failed auth request onto a react-hook-form form (see lib/formErrors).
 * @param {unknown} error Axios error.
 * @param {import('react-hook-form').UseFormSetError<any>} setError
 * @param {string[]} fields Form field names that can receive server messages.
 */
export function applyServerError(error, setError, fields) {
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
