import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against both outputs: the hosted build (vite preview) and the single-file
 * build opened from file://. Every host other than the app's own is blocked (tests/e2e/fixtures.ts).
 *
 * PW_CHROME_PATH lets a machine without Playwright's own Chromium use an installed Chrome.
 */
const chromePath = process.env.PW_CHROME_PATH;
const chromiumLaunch = {
  // Software WebGL in headless Chromium.
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  ...(chromePath ? { executablePath: chromePath } : {}),
};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  // The single-file app is tested as deployed: on a static server, next to its test-parts/ folder
  // (site/, made by the build). The hosted build is tested only with E2E_TARGET=hosted.
  webServer:
    process.env.E2E_TARGET === 'hosted'
      ? { command: 'npx vite preview --outDir dist --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI }
      : { command: 'node scripts/serve-static.mjs site 4174', url: 'http://127.0.0.1:4174/PortableParts.ppart.html', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: chromiumLaunch } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'], launchOptions: chromiumLaunch } },
  ],
});
