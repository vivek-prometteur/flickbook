// Alert when the database connection pool stays exhausted (S12-06, spec 12.6.16).
import { raiseAlert } from '../alerts/alerts.js';

/** Alert name (S12-05). */
export const POOL_EXHAUSTED_ALERT = 'DB_POOL_EXHAUSTED';

const CHECK_EVERY_MS = 1000;
// Work waiting for a connection this many checks in a row; a short burst is normal.
const ALERT_AFTER_CHECKS = 3;
// While it lasts, the alert is repeated this often.
const REPEAT_AFTER_MS = 60000;

/**
 * Checks the pool every second. Logs one error with the alert once callers have been waiting for
 * a connection for about 3 seconds, again every minute while that lasts, and one info line when
 * it is over. Never keeps the process alive.
 * @param {object} params
 * @param {import('pino').Logger} params.logger
 * @param {() => { max: number, size: number, using: number, waiting: number }} params.getStats
 * @returns {() => void} stops it
 */
export function startPoolMonitor({ logger, getStats }) {
  let checksWaiting = 0;
  let alertedAt;

  const timer = setInterval(() => {
    const pool = getStats();
    if (pool.waiting === 0) {
      if (alertedAt !== undefined) logger.info({ pool }, 'Database pool has recovered');
      checksWaiting = 0;
      alertedAt = undefined;
      return;
    }
    checksWaiting += 1;
    if (checksWaiting < ALERT_AFTER_CHECKS) return;
    if (alertedAt !== undefined && Date.now() - alertedAt < REPEAT_AFTER_MS) return;
    alertedAt = Date.now();
    raiseAlert(
      logger,
      POOL_EXHAUSTED_ALERT,
      { pool },
      'Database pool exhausted: work is waiting for a connection',
    );
  }, CHECK_EVERY_MS);
  timer.unref();

  return () => clearInterval(timer);
}
