import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:4173/beautify/';

// Tests run against the production build (`npm run build` first). Chrome must be installed;
// Firefox and WebKit come from `npx playwright install firefox webkit`.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: url, trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: { command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort', url, reuseExistingServer: false },
});
