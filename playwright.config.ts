import { defineConfig } from '@playwright/test';

const e2ePort = process.env.E2E_PORT ?? '3000';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  // Each test runs several WebGL browsers; parallel files starve each other.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${e2ePort}`,
    // Local runs keep only screenshots: a failed 3D test left over 1 GB of trace and video, and recording slows it.
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    screenshot: 'only-on-failure',
    video: process.env.CI ? 'retain-on-failure' : 'off',
  },
  webServer: {
    command: `PORT=${e2ePort} npm run dev`,
    url: `http://127.0.0.1:${e2ePort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
