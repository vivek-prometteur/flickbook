// When the numbers of monitoring.service.js mean trouble (S12-05). Each rule gives the alert's
// message and fields, or null when all is well. A rule that cannot tell is left out of the result.

const OVERDUE_SECONDS = 5 * 60;
const HTTP_MIN_ERRORS = 20;
const HTTP_ERROR_SHARE = 0.05;
const HTTP_MIN_REQUESTS = 50;
const HTTP_SLOW_P95_MS = 2500;
const PAYMENT_MIN_FAILURES = 5;

const when = (condition, message, fields) => (condition ? { message, fields } : null);

/**
 * About the whole system: the same whichever API process looks.
 * @param {{ database: object | null, queues: object[] | null }} snapshot null = cannot be read
 */
export function checkSystem({ database, queues }) {
  return {
    DATABASE_UNAVAILABLE: when(!database, 'PostgreSQL cannot be read', {}),
    QUEUE_REDIS_UNAVAILABLE: when(!queues, 'The queue Redis cannot be read', {}),
    ...(queues && checkQueues(queues)),
    ...(database && checkDatabaseStats(database)),
  };
}

function checkQueues(queues) {
  const late = queues.filter((queue) => queue.overdueSeconds > OVERDUE_SECONDS);
  return {
    QUEUE_BACKLOG: when(late.length > 0, 'Jobs are not run in time: is the worker running?', {
      overdueSeconds: Object.fromEntries(late.map((queue) => [queue.name, queue.overdueSeconds])),
    }),
    // Redis lost its data: the periodic jobs come back when the worker is restarted.
    SCHEDULED_JOBS_MISSING: when(
      queues.every((queue) => queue.schedulers === 0),
      'No periodic jobs are registered: restart the worker',
      {},
    ),
  };
}

function checkDatabaseStats({ outbox, notifications, needPerson, paymentsLastHour }) {
  const { SUCCEEDED = 0, FAILED = 0, REQUIRES_RECONCILIATION = 0 } = paymentsLastHour;
  const failures = FAILED + REQUIRES_RECONCILIATION;
  return {
    EVENT_BACKLOG: when(
      Math.max(outbox.overdueSeconds, notifications.overdueSeconds) > OVERDUE_SECONDS,
      'Events or emails are not sent in time',
      { outbox, notifications },
    ),
    MONEY_NEEDS_A_PERSON: when(
      needPerson.payments + needPerson.refunds > 0,
      'Payments or refunds wait for a person (admin, Reconciliation queue)',
      needPerson,
    ),
    PAYMENTS_FAILING: when(
      failures >= PAYMENT_MIN_FAILURES && failures > SUCCEEDED,
      'Most payments of the last hour failed',
      paymentsLastHour,
    ),
  };
}

/** About this API process only. @param {object} http getHttpMetrics of the last minutes */
export function checkHttp({ requests, serverErrors, p95Ms, minutes }) {
  return {
    HTTP_ERRORS: when(
      serverErrors >= HTTP_MIN_ERRORS && serverErrors >= requests * HTTP_ERROR_SHARE,
      'Many requests fail with a server error',
      { requests, serverErrors, minutes },
    ),
    HTTP_SLOW: when(
      requests >= HTTP_MIN_REQUESTS && p95Ms > HTTP_SLOW_P95_MS,
      'Requests are slow',
      { requests, p95Ms, minutes },
    ),
  };
}
