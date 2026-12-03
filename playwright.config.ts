import { defineConfig, devices } from '@playwright/test';

const fixturePort = process.env.HACX_E2E_FIXTURE_PORT || '4179';
const appPort = process.env.HACX_E2E_APP_PORT || '5173';

export default defineConfig({
  testDir: './tests/e2e', timeout: 45_000, fullyParallel: false, retries: 0,
  use: {
    baseURL: `http://127.0.0.1:${appPort}`, trace: 'retain-on-failure',
    // The logged-out start screen is covered by r31-start-screen.spec.ts; other journeys start past it.
    storageState: { cookies: [], origins: [{ origin: `http://127.0.0.1:${appPort}`, localStorage: [{ name: 'hacx-start-seen', value: 'true' }] }] },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(process.env.HACX_E2E_WEBKIT === '1' ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }] : []),
  ],
  webServer: [
    { command: `HN_FIXTURE_PORT=${fixturePort} node scripts/hn-fixture.mjs`, url: `http://127.0.0.1:${fixturePort}`, reuseExistingServer: false },
    { command: `HACX_E2E=1 HACX_HN_FIXTURE_URL=http://127.0.0.1:${fixturePort} npm run dev -- --host 127.0.0.1 --port ${appPort}`, url: `http://127.0.0.1:${appPort}`, reuseExistingServer: false, timeout: 120_000 },
  ],
});
