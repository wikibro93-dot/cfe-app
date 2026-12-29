import { defineConfig } from "@playwright/test";

/**
 * Playwright end-to-end tests for the Community Food Exchange.
 *
 * What runs here: the real app (production build, `npm start`) against a
 * throwaway Postgres, driven by a real browser. Auth is a minted `cfe_token`
 * cookie for seeded test users — Google sign-in is never automated and no
 * production data is ever touched (see tests/e2e/global-setup.ts for the
 * database guard). No Vercel deploy is involved.
 *
 * Run locally: start a local Postgres, set DATABASE_URL + JWT_SECRET, then
 *   npx playwright test
 * In CI the .github/workflows/e2e.yml job does all of this.
 */
const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Serial: the suite shares one throwaway database and the API rate limit
  // is 30 writes/minute per IP, so parallel workers would both race the
  // data and risk 429s.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // Local runs only: this VM reaches the internet through an egress
    // proxy that intercepts TLS with its own CA, which Chromium does not
    // trust — without this, every external request from the browser
    // (Cloudinary uploads, map tiles) fails with ERR_CERT_AUTHORITY_INVALID
    // and the post flow can never complete. CI runners have direct
    // internet and never set this. Opt in with E2E_IGNORE_HTTPS_ERRORS=1.
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === "1",
  },
  webServer: {
    command: "npm start",
    url: `${BASE_URL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // The app marks the auth cookie Secure only when NODE_ENV is
      // production. Over plain http://localhost a Secure cookie is never
      // sent back, so sign-in (and the logout cookie-clear) cannot work in
      // tests. Running the test server with NODE_ENV=test keeps the cookie
      // non-Secure over http. Production (Vercel) always runs production.
      NODE_ENV: "test",
      PORT: "3000",
    },
  },
});
