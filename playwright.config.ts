import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e', timeout: 45_000, fullyParallel: false, retries: 0,
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(process.env.HACX_E2E_WEBKIT === '1' ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }] : []),
  ],
  webServer: [
    { command: 'node scripts/hn-fixture.mjs', url: 'http://127.0.0.1:4179', reuseExistingServer: false },
    { command: 'HACX_E2E=1 HACX_HN_FIXTURE_URL=http://127.0.0.1:4179 npm run dev -- --host 127.0.0.1 --port 5173', url: 'http://127.0.0.1:5173', reuseExistingServer: false, timeout: 120_000 },
  ],
});
