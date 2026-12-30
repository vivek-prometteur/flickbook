// Sends the due notifications (S10-04; spec §3.8, 12.6.5, 12.7.17; CLAUDE.md §4.3). Runs in the
// worker, often. Like the outbox publisher: claim (attempt counted) → send with no transaction
// open → record. Nothing here writes to a booking, payment or refund, so a failing mail server
// can never change one.
//
// At least once: a worker that dies between the mail server's OK and our record sends that email
// again when the lease ends.
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { raiseAlert } from '../../shared/alerts/alerts.js';
import { MailError, SEND_TIMEOUT_MS, sendMail } from '../../shared/mail/mailer.js';
import * as usersService from '../users/users.service.js';
import * as notificationsRepository from './notifications.repository.js';
import { renderNotification } from './notifications.templates.js';

// Must be above the longest attempt, or a slow email would be claimed twice.
const LEASE_MS = SEND_TIMEOUT_MS + 30000;
const MAX_BACKOFF_MS = 3600000;
// A run stops claiming after this long; the next run continues. Keeps worker shutdown quick.
const RUN_BUDGET_MS = 5000;

/** Alert name (S12-05). */
export const NOTIFICATION_FAILED_ALERT = 'NOTIFICATION_FAILED';

/** Wait after failed attempt `attempts` (1, 2, …): base, doubled each time, capped. */
export function backoffMs(attempts) {
  return Math.min(env.NOTIFICATION_BACKOFF_MS * 2 ** (attempts - 1), MAX_BACKOFF_MS);
}

/** @returns {Promise<boolean>} false: skipped, it is no longer true or the account was deleted */
async function deliver(notification) {
  const user = await usersService.findById(notification.userId);
  if (!user) return false; // D14: no address any more
  const email = await renderNotification(notification, user);
  if (!email) return false;
  await sendMail({ id: notification.id, to: user.email, ...email });
  return true;
}

/** Records a failed attempt; FAILED (with an alert) when it was the last one. */
async function recordFailure(notification, error) {
  const final = notification.attempts >= env.NOTIFICATION_MAX_ATTEMPTS;
  const recorded = final
    ? await notificationsRepository.markFailed(notification, error.message)
    : await notificationsRepository.scheduleRetry(notification, {
        error: error.message,
        delayMs: backoffMs(notification.attempts),
      });
  if (!recorded) return;
  const { id: notificationId, type, attempts } = notification;
  const fields = { err: error, notificationId, type, attempts };
  if (final) raiseAlert(logger, NOTIFICATION_FAILED_ALERT, fields, 'Email given up');
  else logger.warn(fields, 'Email not sent; will retry');
}

/**
 * Sends due notifications until none is left or RUN_BUDGET_MS has passed. One bad email does not
 * stop the others; an unavailable mail server ends the run, so they keep their attempts.
 * @returns {Promise<{ sent: number, skipped: number, failed: number }>} failed = failed attempts
 */
export async function sendDueNotifications() {
  const counts = { sent: 0, skipped: 0, failed: 0 };
  const stopAt = Date.now() + RUN_BUDGET_MS;
  while (Date.now() < stopAt) {
    const notification = await notificationsRepository.claimNext({ leaseMs: LEASE_MS });
    if (!notification) break;
    try {
      // Only after a crash during the last attempt: do not start one more.
      if (notification.attempts > env.NOTIFICATION_MAX_ATTEMPTS) {
        throw new Error('The worker stopped during the last attempt');
      }
      if (!(await deliver(notification))) {
        await notificationsRepository.markSkipped(notification, 'No longer true');
        counts.skipped += 1;
        continue;
      }
    } catch (error) {
      counts.failed += 1;
      await recordFailure(notification, error);
      if (error instanceof MailError && error.serverUnavailable) break;
      continue;
    }
    await notificationsRepository.markSent(notification);
    counts.sent += 1;
  }
  return counts;
}
