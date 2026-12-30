// The state of the system in numbers (S12-05; spec §4.5): for the admin page and the health monitor.
import { getPoolStats } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { getHttpMetrics } from '../../shared/metrics/httpMetrics.js';
import { getQueue, QueueNames } from '../../shared/queue/queues.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';
import * as monitoringRepository from './monitoring.repository.js';

const READ_TIMEOUT_MS = 5000;
// The jobs settle nearly everything within minutes; what is older needs a person.
const SETTLE_SECONDS = 3600;

/** Seconds past the time this job should have started. */
function overdueSeconds(job) {
  if (!job) return 0;
  // A job that has run before (retry, moved back) waits from then on.
  const dueAt =
    (job.processedOn ?? job.timestamp) + (job.delay || (job.processedOn ? 0 : job.opts.delay) || 0);
  return Math.max(0, Math.round((Date.now() - dueAt) / 1000));
}

async function readQueue(name) {
  const queue = getQueue(name);
  const [counts, schedulers, [waiting], [delayed]] = await Promise.all([
    queue.getJobCounts('wait', 'active', 'delayed', 'failed'),
    queue.getJobSchedulersCount(),
    queue.getJobs(['wait'], 0, 0, true),
    queue.getJobs(['delayed'], 0, 0, true),
  ]);
  return {
    name,
    waiting: counts.wait,
    active: counts.active,
    delayed: counts.delayed,
    failed: counts.failed,
    schedulers,
    overdueSeconds: Math.max(overdueSeconds(waiting), overdueSeconds(delayed)),
  };
}

/** The result, or null (with a warning in the log) when it cannot be read in time. */
async function readOrNull(promise, label) {
  try {
    return await withTimeout(promise, READ_TIMEOUT_MS, label);
  } catch (error) {
    logger.warn({ err: error, part: label }, 'Monitoring could not read a part');
    return null;
  }
}

/** Shared by all processes; a part that cannot be read is null, the other one still comes. */
export async function getSystemStats() {
  const [database, queues] = await Promise.all([
    readOrNull(monitoringRepository.getStats({ settleSeconds: SETTLE_SECONDS }), 'database'),
    readOrNull(Promise.all(Object.values(QueueNames).map(readQueue)), 'queues'),
  ]);
  return { database, queues };
}

/** For the admin page. `http` and `pool` are those of the API process that answers. */
export async function getOverview() {
  return { http: getHttpMetrics(), pool: getPoolStats(), ...(await getSystemStats()) };
}
