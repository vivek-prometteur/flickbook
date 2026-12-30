import { defineConfig, devices } from '@playwright/test';
import { WEB_URL } from './e2e/settings.js';

// End-to-end tests (S11-09): `docker compose up -d`, once `npx playwright install chromium`, then
// `npm run test:e2e -w frontend`.
export default defineConfig({
  testDir: './e2e',
  // They share one database; helpers.js gives each worker its own show.
  fullyParallel: true,
  workers: 2,
  timeout: 60 * 1000,
  expect: { timeout: 15 * 1000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL: WEB_URL, locale: 'en-IN', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    // The customer's way through on a phone (S11-08).
    { name: 'mobile', use: devices['Pixel 7'], testMatch: 'customer.spec.js' },
  ],
  webServer: {
    command: 'node e2e/stack.js',
    url: `${WEB_URL}/health/ready`, // through the frontend's proxy, so both are up
    timeout: 120 * 1000,
    reuseExistingServer: false,
    stdout: 'pipe',
  },
});
