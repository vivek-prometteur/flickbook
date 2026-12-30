// Shared by the test stack, the Playwright config and the specs. Its own ports, database and Redis
// databases, so it can run next to `npm run dev`. Needs only `docker compose up -d`.
export const WEB_PORT = 5273;
export const API_PORT = 4100;
export const GATEWAY_PORT = 4199;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const GATEWAY_URL = `http://127.0.0.1:${GATEWAY_PORT}`;

export const ADMIN = { email: 'admin@e2e.test', password: 'e2e-admin-password-1' };
export const PASSWORD = 'e2e-user-password-1';

export const RAZORPAY_KEY_SECRET = 'e2e-only-razorpay-key-secret';

export const backendEnv = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'error',
  PORT: String(API_PORT),
  DATABASE_URL: 'postgres://flickbook:flickbook@localhost:5434/flickbook_e2e',
  REDIS_CACHE_URL: 'redis://localhost:6380/5',
  REDIS_QUEUE_URL: 'redis://localhost:6381/5',
  CORS_ORIGINS: WEB_URL,
  JWT_ACCESS_SECRET: 'e2e-only-secret-e2e-only-secret-000000',
  CSRF_SECRET: 'e2e-only-csrf-secret-e2e-only-csrf-000',
  RAZORPAY_KEY_ID: 'rzp_test_e2e',
  RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: 'e2e-only-razorpay-webhook-secret',
  RAZORPAY_API_BASE_URL: GATEWAY_URL,
  REFUND_PROCESS_EVERY_MS: '1000',
  // Nothing listens there: no email leaves the tests. Sending is covered in the backend's tests.
  SMTP_URL: 'smtp://127.0.0.1:2599',
  E2E_ADMIN_EMAIL: ADMIN.email,
  E2E_ADMIN_PASSWORD: ADMIN.password,
};
