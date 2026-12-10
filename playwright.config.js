// Flow tests: the real app in a browser, against a local copy of the server
// and a fresh, empty local database. Run with: npm run test:e2e
import { defineConfig } from '@playwright/test';

const PORT = 8799;
const chrome = process.env.CHROME_PATH; // optional: use an installed Chrome instead of Playwright's

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.js',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:' + PORT,
    trace: 'retain-on-failure',
    launchOptions: chrome ? { executablePath: chrome } : {}
  },
  webServer: {
    // Fresh database every run, password-reset emails kept locally (DEV_MAIL=1)
    command: 'rm -rf .wrangler/e2e && npx wrangler dev --local --port ' + PORT + ' --var DEV_MAIL:1 --persist-to .wrangler/e2e',
    url: 'http://localhost:' + PORT + '/',
    reuseExistingServer: false,
    timeout: 120000,
    stdout: process.env.CI ? 'pipe' : 'ignore', // server logs in the GitHub run
    env: { WRANGLER_SEND_METRICS: 'false' }
  }
});
