import { defineConfig, devices } from '@playwright/test';
import 'dotenv/config'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: process.env.PLAYWRIGHT_INTEGRATION === 'true' ? './tests/integration/global-setup.ts' : undefined,
  globalTeardown: process.env.PLAYWRIGHT_INTEGRATION === 'true' ? './tests/integration/global-teardown.ts' : undefined,
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI || process.env.PLAYWRIGHT_INTEGRATION === "true" ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: process.env.CI ? 'blob' : 'html',
  /* Default timeout per test (random-walk stress tests need more time) */
  timeout: 240_000,

  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL: 'http://localhost:5173',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',

    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },

  /* Configure projects for major browsers */
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },

    {
      name: 'integration',
      retries: 0,
      fullyParallel: false,
      testDir: './tests/integration',
      use: {
        baseURL: process.env.FRONTEND_BASE_URL ?? 'http://localhost:5174',
        actionTimeout: 30_000,
        navigationTimeout: 30_000,
      },
    },

    {
      name: 'chromium',
      // Deactivated legacy specs inherited from the full-stack-fastapi-template:
      // they drive the old username/password UI (email/password form test-ids,
      // sign-up, mailcatcher-based password reset, user-settings, the removed
      // /items page) against a live template backend. Plains replaced that UI
      // with NOMAD/Keycloak SSO and removed the routes, so these fail for
      // reasons that no longer apply. Auth flows are covered by
      // plains-auth.spec.ts; admin/user flows would need rewriting against the
      // current app if ever revived.
      testIgnore: [
        // The real-stack suite belongs to the 'integration' project only —
        // without this the chromium (mocked) project re-collects it and fails
        // whenever the docker test stack isn't running.
        'integration/**',
        'login.spec.ts',
        'sign-up.spec.ts',
        'reset-password.spec.ts',
        'user-settings.spec.ts',
        'admin.spec.ts',
        'items.spec.ts',
      ],
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['setup'],
    },

    // {
    //   name: 'firefox',
    //   use: {
    //     ...devices['Desktop Firefox'],
    //     storageState: 'playwright/.auth/user.json',
    //   },
    //   dependencies: ['setup'],
    // },

    // {
    //   name: 'webkit',
    //   use: {
    //     ...devices['Desktop Safari'],
    //     storageState: 'playwright/.auth/user.json',
    //   },
    //   dependencies: ['setup'],
    // },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: process.env.PLAYWRIGHT_INTEGRATION === 'true' ? undefined : {
    command: 'bun run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
  },
});
