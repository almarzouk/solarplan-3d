import { defineConfig, devices } from '@playwright/test';

// The API (with a worker) and the web app are started here unless they already run (local dev).
// CI migrates and seeds a fresh database first (see .github/workflows/ci.yml).
const CI = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3880',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'off',
    actionTimeout: 20_000,
    viewport: { width: 1360, height: 850 },
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], // WebGL without a graphics card
      ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 850 } } }],
  webServer: [
    { command: 'uv run uvicorn app.main:app --port 8880', cwd: '../api', url: 'http://localhost:8880/api/health', reuseExistingServer: !CI, timeout: 60_000 },
    { command: 'node scripts/serve-standalone.mjs', url: 'http://localhost:3880', reuseExistingServer: !CI, timeout: 120_000 },
  ],
});
