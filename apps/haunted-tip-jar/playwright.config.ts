import { defineConfig, devices } from '@playwright/test';

/**
 * E2E_BROWSERS=firefox,webkit adds those engines for the demo path only. Off by default, so `pnpm e2e` and CI
 * run Chromium alone; the cross-browser result is recorded in the README.
 */
const extra = (process.env['E2E_BROWSERS'] ?? '').split(',').filter((b): b is 'firefox' | 'webkit' => b === 'firefox' || b === 'webkit');
const engines = { firefox: devices['Desktop Firefox'], webkit: devices['Desktop Safari'] };

// Runs against the production build served by `vite preview` (Requirement 10.3).
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4174', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...extra.map((b) => ({ name: b, testMatch: /demo\.spec\.ts$/, timeout: 240_000, use: { ...engines[b] } })),
  ],
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: 'http://localhost:4174',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
