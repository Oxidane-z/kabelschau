import { defineConfig } from '@playwright/test'

// Browser checks of the editor as it is published: the production build, served locally. Each test gets a browser context of its own, so nothing
// here can touch the drafts a developer keeps in their everyday browser.
// PW_CHANNEL=chrome uses an installed Chrome instead of Playwright's own Chromium.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://localhost:5175',
    channel: process.env.PW_CHANNEL || undefined,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    // the offline cache would answer requests that tests route; offline.e2e.ts turns it on
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 5175 --strictPort',
    url: 'http://localhost:5175',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
