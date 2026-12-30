// Watches the system and raises alerts (S12-05; spec 12.6.8, 12.6.10, 12.6.13). It runs in the API
// processes, not as a job: a job could not report that the worker or its Redis is down. That the
// API itself is down is for the host to notice, through /health/ready.
import { randomUUID } from 'node:crypto';
import { getPoolStats } from '../../config/database.js';
import { redisCache } from '../../config/redis.js';
import { announceRecovery, raiseAlert } from '../../shared/alerts/alerts.js';
import { getHttpMetrics } from '../../shared/metrics/httpMetrics.js';
import { checkHttp, checkSystem } from './monitoring.rules.js';
import { getSystemStats } from './monitoring.service.js';

const CHECK_EVERY_MS = 60000;
const HTTP_WINDOW_MINUTES = 5;
// A condition must hold this many checks in a row: a restart or a short hiccup is no alert.
const ALERT_AFTER_CHECKS = 2;
const REPEAT_AFTER_MS = 6 * 3600 * 1000;

const LEADER_KEY = 'monitoring:leader';
const LEADER_SECONDS = 150;

/**
 * Turns rule results, check after check, into one alert, reminders and one recovery. A rule missing
 * from the results could not tell this time, so its state stays as it was.
 */
export function createConditionTracker(logger) {
  const conditions = new Map(); // alert name → { checks, alertedAt }
  return {
    update(results) {
      for (const [name, problem] of Object.entries(results)) {
        const state = conditions.get(name) ?? { checks: 0 };
        if (problem) {
          state.checks += 1;
          conditions.set(name, state);
          const due =
            state.alertedAt === undefined
              ? state.checks >= ALERT_AFTER_CHECKS
              : Date.now() - state.alertedAt >= REPEAT_AFTER_MS;
          if (!due) continue;
          state.alertedAt = Date.now();
          raiseAlert(logger, name, problem.fields, problem.message);
        } else {
          if (state.alertedAt !== undefined) announceRecovery(logger, name);
          conditions.delete(name);
        }
      }
    },
    reset: () => conditions.clear(),
  };
}

/**
 * Of several API processes one watches the shared system, or every alert would come several times.
 * Without the cache Redis all of them do: better twice than never.
 */
async function isLeader(id) {
  try {
    if (await redisCache.set(LEADER_KEY, id, 'EX', LEADER_SECONDS, 'NX')) return true;
    if ((await redisCache.get(LEADER_KEY)) !== id) return false;
    await redisCache.expire(LEADER_KEY, LEADER_SECONDS);
    return true;
  } catch {
    return true;
  }
}

/**
 * Checks every minute, and logs this process's numbers of that minute if it had any requests.
 * @param {{ logger: import('pino').Logger, everyMs?: number }} params
 * @returns {() => void} stops it
 */
export function startHealthMonitor({ logger, everyMs = CHECK_EVERY_MS }) {
  const id = randomUUID();
  const http = createConditionTracker(logger);
  const system = createConditionTracker(logger);
  let running = false;

  async function check() {
    const { routes: _routes, ...lastMinute } = getHttpMetrics(1);
    if (lastMinute.requests > 0) {
      logger.info({ metrics: { http: lastMinute, pool: getPoolStats() } }, 'Metrics');
    }
    http.update(checkHttp(getHttpMetrics(HTTP_WINDOW_MINUTES)));
    if (await isLeader(id)) system.update(checkSystem(await getSystemStats()));
    else system.reset();
  }

  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await check();
    } catch (error) {
      logger.error({ err: error }, 'Health check failed');
    } finally {
      running = false;
    }
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
