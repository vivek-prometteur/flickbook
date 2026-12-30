// Validates process.env once at boot. An invalid config stops the process before it serves traffic.
import { IANAZone } from 'luxon';
import { z } from 'zod';

const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.url(),
  // Connections of one process. All API and worker processes together must stay below the
  // server's max_connections, with some left for migrations and people.
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  // Limits that give connections back (S12-06): longest wait for a free (or new) connection, then
  // 503 RESOURCE_BUSY; longest single statement; longest a transaction may sit idle before
  // PostgreSQL ends it and frees its locks.
  DB_POOL_ACQUIRE_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(15000),
  // API requests one process handles at the same time; more get 503 RESOURCE_BUSY at once.
  // Health checks and the Razorpay webhook do not count.
  API_MAX_CONCURRENT_REQUESTS: z.coerce.number().int().min(1).max(10000).default(100),

  // Separate instances (R19): the cache may evict keys, the queue must not.
  REDIS_CACHE_URL: z.url(),
  REDIS_QUEUE_URL: z.url(),

  CORS_ORIGINS: csv,

  // Access tokens (D13): short-lived JWTs held in browser memory only.
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  // Refresh tokens (D13): 7 days, rotated on every use.
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  // CSRF (R18): key for the signed double-submit token, HMAC(CSRF_SECRET, refresh token).
  CSRF_SECRET: z.string().min(32, 'CSRF_SECRET must be at least 32 characters'),
  // Tickets (S11-01): key the QR tokens are made with. Optional outside production, where it is
  // then derived from JWT_ACCESS_SECRET. Changing it replaces every QR code: an old one stops
  // working once its customer opens the ticket again.
  TICKET_TOKEN_SECRET: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined)
    .pipe(z.string().min(32, 'TICKET_TOKEN_SECRET must be at least 32 characters').optional()),
  // Domain for the readable fb_csrf cookie, e.g. "flickbook.in" so app.<domain> can read a
  // cookie set by api.<domain>. Empty = host-only (fine for localhost, where ports share cookies).
  COOKIE_DOMAIN: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined),

  // Auth rate limits (S2-07), all over one window. Account limits are keyed by email.
  AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  AUTH_LOGIN_IP_LIMIT: z.coerce.number().int().positive().default(20),
  // Counts failed logins only, so a user who signs in normally is never blocked.
  AUTH_LOGIN_ACCOUNT_LIMIT: z.coerce.number().int().positive().default(10),
  AUTH_REGISTER_IP_LIMIT: z.coerce.number().int().positive().default(10),
  AUTH_REGISTER_ACCOUNT_LIMIT: z.coerce.number().int().positive().default(5),
  AUTH_REFRESH_IP_LIMIT: z.coerce.number().int().positive().default(60),

  // Catalogue (S3-01): a movie is UPCOMING until its release_date starts in this zone (D16 en-IN).
  CATALOGUE_TIMEZONE: z
    .string()
    .default('Asia/Kolkata')
    .refine((zone) => IANAZone.isValidZone(zone), 'CATALOGUE_TIMEZONE must be an IANA zone'),
  // Catalogue cache (S3-06): longest time a public read can be stale if an invalidation fails.
  CATALOGUE_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(86400).default(300),

  // Shows (S4). D2: booking closes this many minutes before start; a new show must start at
  // least this far ahead (owner-approved 2026-12-17). D15: cleaning buffer after each show,
  // stored in shows.blocked_until; changing it affects new or rescheduled shows only.
  BOOKING_CUTOFF_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
  SHOW_CLEANING_BUFFER_MINUTES: z.coerce.number().int().min(0).max(240).default(20),

  // D7 (S9-02): a customer may cancel a booking until this many minutes before the show starts.
  BOOKING_CANCELLATION_CUTOFF_MINUTES: z.coerce.number().int().min(0).max(43200).default(240),

  // Reservations (S5). D1: a seat hold lasts this many minutes, no extension.
  RESERVATION_HOLD_MINUTES: z.coerce.number().int().min(1).max(60).default(8),
  // D3: seats in one reservation. D4: holds a user may have ACTIVE (not past expires_at) at
  // once, per show and overall.
  RESERVATION_MAX_SEATS: z.coerce.number().int().min(1).max(50).default(10),
  RESERVATION_MAX_ACTIVE_PER_SHOW: z.coerce.number().int().min(1).max(10).default(1),
  RESERVATION_MAX_ACTIVE_TOTAL: z.coerce.number().int().min(1).max(20).default(2),
  // Abuse guard on POST /reservations (R17, spec 12.7): attempts per user per window, every
  // attempt counted (successes and refusals).
  RESERVATION_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  RESERVATION_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),

  // Row-lock handling (S5-06, CLAUDE.md §4.2): longest wait for one lock in a seat-claiming
  // transaction, then up to DB_LOCK_RETRY_MAX whole-transaction retries (40P01/55P03 only) with
  // random waits of 0..base*2^n ms.
  DB_LOCK_TIMEOUT_MS: z.coerce.number().int().min(50).max(30000).default(2000),
  DB_LOCK_RETRY_MAX: z.coerce.number().int().min(0).max(3).default(3),
  DB_LOCK_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(1).max(1000).default(50),

  // Idempotency keys (S5-05, R3): how long a key and its stored response are kept.
  IDEMPOTENCY_KEY_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),

  // Background jobs (S6-01, R6). A failing job is retried QUEUE_JOB_ATTEMPTS times in all, with
  // exponential waits starting at QUEUE_JOB_BACKOFF_MS; then it stays in the failed set (shown
  // in the admin failed-job view) for QUEUE_FAILED_JOB_RETENTION_DAYS.
  QUEUE_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  QUEUE_JOB_BACKOFF_MS: z.coerce.number().int().min(100).max(600000).default(2000),
  QUEUE_FAILED_JOB_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  // Longest an API request waits to enqueue a job (e.g. the S6-02 expiry job) before giving up;
  // the request still succeeds and the sweeper catches up (S6-06).
  QUEUE_ENQUEUE_TIMEOUT_MS: z.coerce.number().int().min(50).max(10000).default(1000),
  // Jobs one worker process runs at the same time, per queue.
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  // Expiry sweeper (S6-04): runs every RESERVATION_SWEEP_EVERY_MS, expires at most
  // RESERVATION_SWEEP_BATCH_SIZE holds per transaction (≤ 500, sprint plan) and at most
  // RESERVATION_SWEEP_MAX_BATCHES batches per run; the next run continues.
  RESERVATION_SWEEP_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(60000),
  RESERVATION_SWEEP_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(500),
  RESERVATION_SWEEP_MAX_BATCHES: z.coerce.number().int().min(1).max(100).default(20),
  // Show lifecycle job (S6-05): how often ended SCHEDULED shows are marked COMPLETED.
  SHOW_LIFECYCLE_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(300000),
  // Cancelled shows (S9-05): how often their remaining holds and bookings are ended and refunded.
  SHOW_CANCELLATION_EVERY_MS: z.coerce.number().int().min(1000).max(600000).default(10000),

  // Outbox publisher (S8-05): how often it looks for due events; attempts in all before an event
  // is FAILED; first retry wait (doubles each time, at most 10 minutes).
  OUTBOX_PUBLISH_EVERY_MS: z.coerce.number().int().min(500).max(60000).default(2000),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(10),
  OUTBOX_BACKOFF_MS: z.coerce.number().int().min(100).max(600000).default(2000),

  // Email (S10-04, R13). Optional outside production: without it mail goes to the local Mailpit
  // (smtp://localhost:1025). Credentials go in the URL: smtps://user:password@host:465.
  SMTP_URL: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined)
    .pipe(z.url({ protocol: /^smtps?$/ }).optional()),
  MAIL_FROM: z.string().trim().min(1).default('FlickBook <no-reply@flickbook.test>'),
  // Longest wait for each step of talking to the mail server.
  SMTP_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(10000),
  // Notification sender: how often it looks for due emails; attempts in all before one is FAILED;
  // first retry wait (doubles each time, at most 1 hour). The defaults keep trying for ~3 hours.
  NOTIFICATION_SEND_EVERY_MS: z.coerce.number().int().min(500).max(600000).default(5000),
  NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(10),
  NOTIFICATION_BACKOFF_MS: z.coerce.number().int().min(100).max(3600000).default(30000),

  // Alerts for the people who run this (S12-05): one address, best a group's; required in
  // production. Without it alerts are only logged. Each process sends at most one alert email per
  // ALERT_EMAIL_EVERY_MS; what happens in between is in the next one.
  ALERT_EMAIL_TO: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined)
    .pipe(z.email().optional()),
  ALERT_EMAIL_EVERY_MS: z.coerce.number().int().min(10000).max(86400000).default(600000),

  // Cleanup (S12-08): how often expired idempotency keys and old notifications are deleted, and
  // how long a finished (sent, failed or skipped) notification is kept. The minimum of 7 days
  // keeps its dedupe key far longer than an outbox event is retried.
  CLEANUP_EVERY_MS: z.coerce.number().int().min(60000).max(86400000).default(3600000),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(7).max(3650).default(90),

  // Payments (S7). Razorpay TEST keys only: a live key is refused (real-money payments are out
  // of scope before a security/compliance review, CLAUDE.md §2). Optional outside production:
  // without them POST /payments/orders answers 503 and writes nothing.
  RAZORPAY_KEY_ID: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined)
    .refine(
      (value) => value === undefined || value.startsWith('rzp_test_'),
      'RAZORPAY_KEY_ID must be a test key (rzp_test_…); live keys are not allowed in v1',
    ),
  RAZORPAY_KEY_SECRET: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined),
  // Secret set on the Razorpay Dashboard webhook (S7-06); its own value, not the key secret.
  // Optional outside production: without it the webhook answers 503 and stores nothing.
  RAZORPAY_WEBHOOK_SECRET: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined),
  // Webhooks whose processing failed are retried by the re-drive job up to this many times.
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(10),
  // How often the re-drive job looks for stored webhooks that were not processed.
  WEBHOOK_REDRIVE_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(60000),
  // Reconciliation (S8-06): how often it runs; how old an unresolved payment must be before
  // Razorpay is asked (well above RAZORPAY_TIMEOUT_MS, below the D1 hold so a paid hold can still
  // be booked); payments per run; hours before an unpaid payment of an ended hold is closed.
  PAYMENT_RECONCILE_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(60000),
  PAYMENT_RECONCILE_AFTER_MS: z.coerce.number().int().min(60000).max(3600000).default(120000),
  PAYMENT_RECONCILE_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
  PAYMENT_CLOSE_AFTER_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  // Refund worker (S9-03): how often it looks for refunds to send; attempts in all before a person
  // must look (REQUIRES_RECONCILIATION); first retry wait (doubles each time, at most 6 hours).
  // The defaults keep trying for about 8 hours.
  REFUND_PROCESS_EVERY_MS: z.coerce.number().int().min(1000).max(3600000).default(10000),
  REFUND_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(10),
  REFUND_BACKOFF_MS: z.coerce.number().int().min(100).max(3600000).default(60000),
  // Refund reconciliation (S9-04): how often it runs; how long an accepted refund, or one waiting
  // for a person, stays unchanged before Razorpay is asked (doubles per check, at most 6 hours).
  REFUND_RECONCILE_EVERY_MS: z.coerce.number().int().min(10000).max(3600000).default(60000),
  REFUND_RECONCILE_AFTER_MS: z.coerce.number().int().min(60000).max(86400000).default(300000),
  // Tests only: another server that plays Razorpay (the Playwright stack, S11-09).
  RAZORPAY_API_BASE_URL: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined)
    .pipe(z.url().optional()),
  // Longest wait for one Razorpay API call; after it the outcome is unknown (never FAILED).
  RAZORPAY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(10000),
  // D9: flat convenience fee per ticket, in paise (₹30, owner-approved 2026-12-23). GST deferred.
  CONVENIENCE_FEE_PAISE_PER_TICKET: z.coerce.number().int().min(0).max(100000).default(3000),
  // D6: a payment can start only while at least this many seconds of the hold are left.
  PAYMENT_MIN_HOLD_SECONDS: z.coerce.number().int().min(0).max(600).default(60),
  // POST /payments/orders attempts per user per window (protects the gateway quota).
  PAYMENT_ORDER_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  PAYMENT_ORDER_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),
  // POST /payments/verify calls per user per window (each valid one reads the gateway).
  PAYMENT_VERIFY_RATE_LIMIT: z.coerce.number().int().positive().default(30),
  PAYMENT_VERIFY_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),

  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
});

/** Rules across variables, checked after envSchema. */
const configSchema = envSchema.superRefine((config, ctx) => {
  if (Boolean(config.RAZORPAY_KEY_ID) !== Boolean(config.RAZORPAY_KEY_SECRET)) {
    ctx.addIssue({
      code: 'custom',
      path: ['RAZORPAY_KEY_SECRET'],
      message: 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET together',
    });
  }
  if (config.NODE_ENV === 'production' && !config.RAZORPAY_KEY_ID) {
    ctx.addIssue({
      code: 'custom',
      path: ['RAZORPAY_KEY_ID'],
      message: 'Razorpay keys are required in production',
    });
  }
  if (config.NODE_ENV === 'production' && config.RAZORPAY_API_BASE_URL) {
    ctx.addIssue({
      code: 'custom',
      path: ['RAZORPAY_API_BASE_URL'],
      message: 'Only for tests; must not be set in production',
    });
  }
  if (config.NODE_ENV === 'production' && !config.TICKET_TOKEN_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['TICKET_TOKEN_SECRET'],
      message: 'The ticket token secret is required in production',
    });
  }
  if (config.NODE_ENV === 'production' && !config.SMTP_URL) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_URL'],
      message: 'A mail server is required in production',
    });
  }
  if (config.NODE_ENV === 'production' && !config.ALERT_EMAIL_TO) {
    ctx.addIssue({
      code: 'custom',
      path: ['ALERT_EMAIL_TO'],
      message: 'An address for alerts is required in production',
    });
  }
  if (config.NODE_ENV === 'production' && !config.RAZORPAY_WEBHOOK_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['RAZORPAY_WEBHOOK_SECRET'],
      message: 'The Razorpay webhook secret is required in production',
    });
  }
});

/**
 * Parses an env-like object. Returns the typed config or throws an Error listing every problem.
 * @param {Record<string, string | undefined>} source
 */
export function parseEnv(source) {
  const result = configSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return Object.freeze(result.data);
}

function loadEnv() {
  try {
    return parseEnv(process.env);
  } catch (error) {
    // The logger depends on this config, so report directly and fail fast.
    console.error(error.message);
    process.exit(1);
  }
}

export const env = loadEnv();
