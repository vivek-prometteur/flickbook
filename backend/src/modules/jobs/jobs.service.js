import { getQueue } from '../../shared/queue/queues.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';

// An admin page must not hang while the queue Redis is down.
const QUEUE_READ_TIMEOUT_MS = 3000;

function toFailedJob(queueName, job) {
  return {
    id: job.id,
    queue: queueName,
    name: job.name,
    // Job data holds ids only (never personal data), so it is safe to show to an admin.
    data: job.data,
    failedReason: job.failedReason,
    attemptsMade: job.attemptsMade,
    maxAttempts: job.opts?.attempts ?? 1,
    createdAt: new Date(job.timestamp).toISOString(),
    failedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
  };
}

/**
 * Jobs that used up all their attempts (or failed unrecoverably), newest first. Read-only:
 * retrying or removing them is not part of v1.
 * @param {{ queue: string, limit: number, offset: number }} params
 */
export async function listFailedJobs({ queue: queueName, limit, offset }) {
  const queue = getQueue(queueName);
  try {
    const [total, jobs] = await withTimeout(
      Promise.all([queue.getFailedCount(), queue.getFailed(offset, offset + limit - 1)]),
      QUEUE_READ_TIMEOUT_MS,
      'failed-job read',
    );
    return {
      // A job can be removed between the two reads; getFailed then returns a gap.
      jobs: jobs.filter(Boolean).map((job) => toFailedJob(queueName, job)),
      total,
      limit,
      offset,
    };
  } catch (error) {
    throw new AppError({
      code: ErrorCodes.QUEUE_UNAVAILABLE,
      status: 503,
      message: 'The job queue is unavailable. Try again shortly.',
      cause: error,
    });
  }
}
