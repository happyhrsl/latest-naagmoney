import { defineConfig } from '@playwright/test';

// Playwright config — e2e browser tests.
// Requires the dev server running: bash start-dev-daemon.sh
// Run: bunx playwright test

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /.*\.e2e\.ts$/,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:3000',
    headless: true,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
  ],
  // Don't start a dev server — we use the already-running one.
  // If the server is down, the test fails fast (navigation error).
  webServer: undefined,
});
