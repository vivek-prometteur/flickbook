import { UnrecoverableError, Worker } from 'bullmq';
import { raiseAlert } from '../alerts/alerts.js';
import { QUEUE_PREFIX, queueConnection } from './queues.js';

/**
 * Starts one BullMQ Worker per queue in `handlers` (worker process only).
 *
 * `handlers` maps queue name → { [jobName]: async (job, { logger, token }) => result }. A job whose
 * name has no handler fails at once without retries, so a typo or a job left over from an old
 * deploy shows up in the failed-job view instead of retrying for nothing.
 *
 * Handlers must be idempotent: BullMQ delivers at least once (a stalled job is run again), and
 * the same job may be retried after a partial failure. Database state decides what to do.
 *
 * @param {object} params
 * @param {import('pino').Logger} params.logger
 * @param {Record<string, Record<string, (job: import('bullmq').Job, ctx: { logger: import('pino').Logger, token?: string }) => Promise<unknown>>>} params.handlers
 * @param {number} params.concurrency Jobs one worker runs at the same time.
 * @returns {{ workers: Worker[], close: () => Promise<void> }}
 */
export function startWorkers({ logger, handlers, concurrency }) {
  const workers = Object.entries(handlers).map(([queueName, byJobName]) => {
    const queueLogger = logger.child({ queue: queueName });

    const worker = new Worker(
      queueName,
      async (job, token) => {
        const handler = byJobName[job.name];
        if (!handler) {
          throw new UnrecoverableError(`No handler for job "${job.name}" on queue "${queueName}"`);
        }
        // Job data is never logged here; a handler logs only the ids it needs (never PII).
        // `token` is the job's lock token, needed for job.moveToDelayed() (S6-03).
        return handler(job, {
          logger: queueLogger.child({ jobId: job.id, jobName: job.name }),
          token,
        });
      },
      {
        connection: queueConnection(),
        prefix: QUEUE_PREFIX,
        concurrency,
      },
    );

    worker.on('failed', (job, error) => {
      const attempts = job?.opts?.attempts ?? 1;
      const final = !job || job.attemptsMade >= attempts || error instanceof UnrecoverableError;
      const fields = {
        err: error,
        queue: queueName,
        jobId: job?.id,
        jobName: job?.name,
        attemptsMade: job?.attemptsMade,
      };
      if (final) raiseAlert(queueLogger, 'JOB_FAILED', fields, 'Job failed permanently');
      else queueLogger.warn(fields, 'Job failed; will retry');
    });
    worker.on('error', (error) => queueLogger.warn({ err: error }, 'Worker error'));
    worker.on('stalled', (jobId) => queueLogger.warn({ jobId }, 'Job stalled; it will run again'));

    return worker;
  });

  logger.info({ queues: Object.keys(handlers), concurrency }, 'Queue workers started');

  return {
    workers,
    // Stops taking new jobs and waits for running ones (bounded by the shutdown timeout).
    close: async () => {
      await Promise.allSettled(workers.map((worker) => worker.close()));
    },
  };
}
