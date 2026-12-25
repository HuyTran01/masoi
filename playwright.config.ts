import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const e2ePort = process.env.E2E_PORT ?? '3000';
// A throwaway admin password for the local test server (feedback.spec signs in to /admin).
process.env.ADMIN_PASSWORD ||= randomUUID();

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
    // Only a script that started the server itself says so: otherwise whatever holds the port is somebody else's.
    reuseExistingServer: Boolean(process.env.E2E_REUSE),
    timeout: 120_000,
    // Its own data folder. On the default one, a dev server running elsewhere loads this run's rooms, plays them out
    // by the clock and pays their ELO a second time.
    env: { DATA_DIR: process.env.DATA_DIR ?? mkdtempSync(join(tmpdir(), 'masoi-e2e-')) },
  },
});
