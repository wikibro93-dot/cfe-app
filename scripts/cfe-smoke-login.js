// Live login-page smoke test for GitHub Actions.
// Loads the PRODUCTION login page (no sign-in — no credentials in CI) and
// fails if the page cannot load, the CSP blocks the Google script Firebase
// Auth needs, or the console shows a CSP/auth error.
// Run: node scripts/smoke-login.js
// Exit 0 = pass, exit 1 = fail (prints the reason).
const { chromium } = require('playwright');

const LOGIN_URL = process.env.SMOKE_LOGIN_URL || 'https://cfe-app-xi.vercel.app/login';

(async () => {
  const failures = [];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => consoleErrors.push('PAGEERROR: ' + String(e).slice(0, 300)));
  let csp = null;
  let status = null;
  page.on('response', (r) => {
    if (r.url() === LOGIN_URL && csp === null) {
      csp = r.headers()['content-security-policy'] || '';
      status = r.status();
    }
  });
  try {
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  } catch (e) {
    console.log('FAIL: could not load login page:', String(e).slice(0, 200));
    await browser.close();
    process.exit(1);
  }
  await page.waitForTimeout(8000);

  if (status !== 200) failures.push(`login page returned HTTP ${status}, expected 200`);
  if (!csp) {
    failures.push('no Content-Security-Policy header on the login page');
  } else if (!csp.includes('https://apis.google.com')) {
    failures.push('CSP script-src does not allow https://apis.google.com (Firebase Auth sign-in will fail)');
  }
  const cspErrors = consoleErrors.filter((t) => /Content Security Policy|apis\.google\.com/i.test(t));
  if (cspErrors.length > 0) failures.push('console CSP errors: ' + JSON.stringify(cspErrors.slice(0, 3)));
  const googleButton = await page.getByText('Continue with Google', { exact: false }).count();
  if (googleButton === 0) failures.push('"Continue with Google" button not found on the login page');

  await browser.close();
  if (failures.length > 0) {
    console.log('SMOKE FAIL (' + failures.length + '):');
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('SMOKE PASS: login page 200, CSP allows apis.google.com, no CSP console errors, Google button present.');
  process.exit(0);
})().catch((e) => {
  console.error('SMOKE FAIL: runner error:', String(e).slice(0, 300));
  process.exit(1);
});
