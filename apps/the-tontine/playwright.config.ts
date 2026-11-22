import { defineConfig, devices } from '@playwright/test';

/** E2E_PORT moves the preview off 4173 when that port is busy (for example a preview left open by hand). */
const port = Number(process.env['E2E_PORT'] ?? 4173);

/**
 * E2E_BROWSERS=firefox,webkit adds those engines for the demo path only (desktop width). Off by default, so
 * `pnpm e2e` and CI run Chromium alone; the cross-browser result is recorded in the README.
 */
const extra = (process.env['E2E_BROWSERS'] ?? '').split(',').filter((b): b is 'firefox' | 'webkit' => b === 'firefox' || b === 'webkit');
const engines = { firefox: devices['Desktop Firefox'], webkit: devices['Desktop Safari'] };

/** The full demo path against the built app: `pnpm build` first, then `pnpm e2e` serves dist/ with vite preview. */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    ...extra.map((b) => ({ name: b, testMatch: /demo\.spec\.ts$/, timeout: 240_000, use: { ...engines[b] } })),
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
