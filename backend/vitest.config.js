import { defineConfig } from 'vitest/config';

// Test env points at the docker-compose test services (and the CI service containers, which
// use the same ports). Redis DB 1 keeps test keys apart from local development keys.
// Overrides use a TEST_ prefix on purpose: a DATABASE_URL in the shell must never send the
// tests (which revert every migration) to the development database.
const testEnv = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? 'postgres://flickbook:flickbook@localhost:5434/flickbook_test',
  REDIS_CACHE_URL: process.env.TEST_REDIS_CACHE_URL ?? 'redis://localhost:6380/1',
  REDIS_QUEUE_URL: process.env.TEST_REDIS_QUEUE_URL ?? 'redis://localhost:6381/1',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-only-secret-test-only-secret-0000',
  CSRF_SECRET: 'test-only-csrf-secret-test-only-csrf-0000',
  // Fake Razorpay values: payment tests sign with them and stub the calls to Razorpay.
  RAZORPAY_KEY_ID: 'rzp_test_vitest',
  RAZORPAY_KEY_SECRET: 'test-only-razorpay-key-secret',
  RAZORPAY_WEBHOOK_SECRET: 'test-only-razorpay-webhook-secret',
  // The notification tests run their own small mail server on this port; waits are short.
  SMTP_URL: 'smtp://127.0.0.1:2526',
  SMTP_TIMEOUT_MS: '500',
  NOTIFICATION_MAX_ATTEMPTS: '3',
  NOTIFICATION_BACKOFF_MS: '1000',
  // High enough that suites logging in many times from one IP are never limited; rate-limit
  // tests set their own low limits.
  AUTH_LOGIN_IP_LIMIT: '10000',
  AUTH_LOGIN_ACCOUNT_LIMIT: '10000',
  AUTH_REGISTER_IP_LIMIT: '10000',
  AUTH_REGISTER_ACCOUNT_LIMIT: '10000',
  AUTH_REFRESH_IP_LIMIT: '10000',
  // The concurrency suite (S5-09) runs 50 transactions at once; with the default pool of 10 they
  // would queue for a connection instead of contending for the row lock.
  DB_POOL_MAX: '60',
};

export default defineConfig({
  test: {
    env: testEnv,
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.js'] },
      },
      {
        // Real PostgreSQL and Redis. Files run one at a time because they share one database.
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.js'],
          fileParallelism: false,
          testTimeout: 20000,
          hookTimeout: 30000,
        },
      },
    ],
  },
});
