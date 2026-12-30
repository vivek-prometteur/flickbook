// Alerts for the people who run FlickBook (S12-05; spec 12.4.12, 12.6.13, 12.7.14). An alert is an
// error log line with a stable `alert` field and, once startAlertEmails has run, an email to
// ALERT_EMAIL_TO.
//
// Emails are sent straight from the process that raised the alert, not through the outbox or a
// queue: they must also work while PostgreSQL, Redis or the worker is the problem. Alerts are
// gathered into one email and at most one goes out per ALERT_EMAIL_EVERY_MS and process, so an
// outage cannot flood the mailbox. The log line is the lasting record: an email still waiting when
// the process crashes is lost.
import { randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { sendMail } from '../mail/mailer.js';
import { withTimeout } from '../utils/withTimeout.js';

const GATHER_MS = 10000;
const RETRY_MS = 60000;
// Shutdown waits this long for the last email.
const LAST_EMAIL_TIMEOUT_MS = 3000;
const MAX_EXAMPLES = 5;

/** @type {Map<string, { count: number, firstAt: Date, examples: string[] }>} by alert name */
const pending = new Map();
let mail; // { logger, service, gatherMs, everyMs } while emails are on
let timer;
let sending = false;
let nextEmailAt = 0;

function add(name, { count, firstAt, examples }) {
  const group = pending.get(name) ?? { count: 0, firstAt, examples: [] };
  group.count += count;
  if (firstAt < group.firstAt) group.firstAt = firstAt;
  group.examples = [...group.examples, ...examples].slice(0, MAX_EXAMPLES);
  pending.set(name, group);
}

function schedule(delayMs) {
  if (!mail || timer || sending || pending.size === 0) return;
  timer = setTimeout(send, Math.max(delayMs, nextEmailAt - Date.now()));
  timer.unref();
}

function compose(groups, service) {
  const names = [...groups.keys()];
  return {
    subject: `[FlickBook ${env.NODE_ENV}] ${names.join(', ')}`.slice(0, 200),
    text: [
      ...[...groups].flatMap(([name, { count, firstAt, examples }]) => [
        `${name}: ${count} time(s) since ${firstAt.toISOString()}`,
        ...examples.map((example) => `  - ${example}`),
        ...(count > examples.length
          ? [`  - and ${count - examples.length} more, see the logs`]
          : []),
        '',
      ]),
      `From the ${service} process. Search the logs for the "alert" field for everything recorded.`,
    ].join('\n'),
  };
}

async function send() {
  clearTimeout(timer);
  timer = undefined;
  if (!mail || sending || pending.size === 0) return;
  const { logger, service, everyMs, gatherMs } = mail;
  const groups = new Map(pending);
  pending.clear();
  sending = true;
  let retryMs = gatherMs;
  try {
    await sendMail({ id: randomUUID(), to: env.ALERT_EMAIL_TO, ...compose(groups, service) });
    nextEmailAt = Date.now() + everyMs;
  } catch (error) {
    for (const [name, group] of groups) add(name, group);
    retryMs = RETRY_MS;
    logger.warn({ err: error, alerts: [...groups.keys()] }, 'Alert email not sent; will retry');
  } finally {
    sending = false;
  }
  schedule(retryMs);
}

function email(name, message, { err: _err, ...fields }) {
  if (!mail) return;
  const details = Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : '';
  add(name, { count: 1, firstAt: new Date(), examples: [`${message}${details}`] });
  schedule(mail.gatherMs);
}

/**
 * Logs an alert and puts it into the next alert email. Call it after the commit it is about.
 * @param {{ error: Function }} logger
 * @param {string} name stable, e.g. 'PAYMENT_MISMATCH'
 * @param {object} fields ids and numbers only, no PII: they are emailed. `err` goes to the log only.
 * @param {string} message
 */
export function raiseAlert(logger, name, fields, message) {
  logger.error({ alert: name, ...fields }, message);
  email(name, message, fields);
}

/** Tells the same people that a condition they were alerted about is over. */
export function announceRecovery(logger, name) {
  logger.info({ recovered: name }, 'Alert condition is over');
  email(`${name} is over`, 'Back to normal', {});
}

/**
 * Turns alert emails on for this process. Without ALERT_EMAIL_TO alerts are only logged.
 * @param {{ logger: import('pino').Logger, service: string, gatherMs?: number,
 *   everyMs?: number }} params
 * @returns {{ close: () => Promise<void> }} close sends what is waiting, for a few seconds at most
 */
export function startAlertEmails({
  logger,
  service,
  gatherMs = GATHER_MS,
  everyMs = env.ALERT_EMAIL_EVERY_MS,
}) {
  if (!env.ALERT_EMAIL_TO) {
    logger.warn('ALERT_EMAIL_TO is not set: alerts are logged but not emailed');
    return { close: async () => {} };
  }
  mail = { logger, service, gatherMs, everyMs };
  return {
    close: async () => {
      await withTimeout(send(), LAST_EMAIL_TIMEOUT_MS, 'last alert email').catch(() => {});
      clearTimeout(timer);
      timer = undefined;
      mail = undefined;
    },
  };
}
