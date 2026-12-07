/**
 * Playwright browser smoke suite for BuildPrice.
 *
 * Prerequisites (both are plain local dev processes):
 *   - API:     node server/scripts/browser-api.mjs      -> http://localhost:4000
 *   - SPA:     npm run dev -w client                    -> http://localhost:5173
 *
 * Run:        node scripts/browser-smoke.mjs            (from client/)
 *
 * The API process uses an isolated PGlite database and fake OAuth/Twilio
 * credentials. No production data, real SMS or real Google account is used.
 */
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BROWSER_BASE_URL || 'http://localhost:5173';
const API = process.env.BROWSER_API_URL || 'http://localhost:4000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const executablePath = process.env.BROWSER_EXECUTABLE || [
  EDGE, CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((candidate) => existsSync(candidate));

const results = { pass: 0, fail: 0, failures: [] };
const telemetry = { consoleErrors: [], pageErrors: [], badResponses: [] };
let label = 'startup';

async function check(name, fn) {
  label = name;
  try {
    await fn();
    results.pass += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.fail += 1;
    results.failures.push(`${name} -> ${err.message}`);
    console.log(`FAIL  ${name} -> ${err.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-IN' });
const page = await context.newPage();

page.on('console', (msg) => {
  if (msg.type() === 'error') telemetry.consoleErrors.push(`[${label}] ${msg.text()}`);
});
page.on('pageerror', (err) => telemetry.pageErrors.push(`[${label}] ${err.message}`));
page.on('response', (res) => {
  if (res.status() >= 400) {
    let path = res.url();
    try { path = new URL(res.url()).pathname; } catch { /* keep raw */ }
    telemetry.badResponses.push(`[${label}] ${res.status()} ${path}`);
  }
});

async function go(path) {
  const res = await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 25000 });
  assert(res && res.ok(), `GET ${path} -> ${res?.status()}`);
  await page.waitForTimeout(450);
}

async function login(email, password) {
  await go('/login');
  await submitLogin(email, password);
}

async function submitLogin(email, password) {
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
}

async function logout() {
  await page.locator('.user-menu__trigger').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 12000 });
}

// Discover live test data from the isolated API so the suite is not tied to
// particular seed values.
const apiRes = await fetch(`${API}/api/materials?limit=1`);
const materialPayload = await apiRes.json();
const slug = materialPayload?.data?.[0]?.slug || 'river-sand-fine-grade';
const supplierRes = await fetch(`${API}/api/suppliers?limit=1`);
const supplierPayload = await supplierRes.json();
const supplierId = supplierPayload?.data?.[0]?.id || 1;

try {
  await check('guest: landing page renders its primary content', async () => {
    await go('/');
    const h1 = page.locator('main h1').first();
    await h1.waitFor({ state: 'visible', timeout: 12000 });
    const text = await h1.innerText();
    assert(text.trim().length > 10, `unexpected heading: ${text}`);
  });

  await check('guest: material catalogue renders cards', async () => {
    await go('/materials');
    await page.locator('main .mcard').first().waitFor({ state: 'visible', timeout: 12000 });
    assert((await page.locator('main .mcard').count()) > 0, 'no material cards rendered');
  });

  await check('guest: catalogue search filters results', async () => {
    await go('/materials');
    await page.getByLabel('Search materials').fill('sand');
    await page.waitForURL(/search=sand/, { timeout: 12000 });
    await page.waitForTimeout(700);
    assert((await page.locator('main .mcard').count()) > 0, 'search returned no cards');
  });

  await check('guest: Clear all resets both the URL and shared city filter', async () => {
    await go('/materials?city=Mumbai');
    await page.getByRole('button', { name: 'Clear all' }).click();
    await page.waitForTimeout(600);
    assert(!page.url().includes('city='), `city query param persisted: ${page.url()}`);
    const selected = await page.locator('.city-select--lg select').inputValue();
    assert(!selected, `shared city selector still set to ${selected}`);
  });

  await check('guest: header city picker overrides a URL city filter', async () => {
    await go('/materials?city=Mumbai');
    await page.locator('#header-city').selectOption('Bengaluru');
    await page.waitForURL(/city=Bengaluru/, { timeout: 12000 });
    await page.waitForTimeout(500);
    assert((await page.locator('main .mcard').count()) > 0, 'city switch left an empty catalogue');
  });

  await check('guest: material comparison page renders', async () => {
    await go(`/materials/${slug}`);
    const body = await page.locator('main').innerText();
    assert(body.trim().length > 180, `comparison page looks empty (${body.length} chars)`);
  });

  await check('guest: supplier directory renders profiles', async () => {
    await go('/suppliers');
    const cards = page.locator('main a[href^="/suppliers/"]');
    await cards.first().waitFor({ state: 'visible', timeout: 12000 });
    assert((await cards.count()) > 0, 'no supplier links rendered');
  });

  await check('guest: supplier profile renders price catalogue', async () => {
    await go(`/suppliers/${supplierId}`);
    const body = await page.locator('main').innerText();
    assert(body.includes('Price catalogue'), 'price catalogue section missing');
  });

  await check('guest: protected dashboard redirects to sign in', async () => {
    await go('/dashboard');
    await page.waitForURL((url) => url.pathname === '/login', { timeout: 12000 });
  });

  await check('auth: contractor signs in and lands on the dashboard', async () => {
    await login('contractor@buildprice.in', 'Demo@12345');
    await page.waitForURL((url) => url.pathname === '/dashboard', { timeout: 15000 });
    assert(await page.locator('.user-menu__name').isVisible(), 'user menu not rendered after login');
  });

  await check('auth: cookie session survives a full page reload', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    assert(new URL(page.url()).pathname === '/dashboard', `unexpected URL after reload: ${page.url()}`);
    assert(await page.locator('.user-menu__name').isVisible(), 'user menu missing after reload');
  });

  await check('contractor: inquiry modal enforces the phone-verification gate', async () => {
    await go(`/suppliers/${supplierId}`);
    await page.getByRole('button', { name: 'Send inquiry' }).first().click();
    const gated = page.getByRole('button', { name: 'Verify phone to send' });
    await gated.waitFor({ state: 'visible', timeout: 12000 });
    assert(await gated.isDisabled(), 'inquiry submit is not disabled for an unverified account');
    assert((await page.getByText(/Verify your phone/).count()) > 0, 'verification prompt missing');
  });

  await check('contractor: supplier bookmark toggles', async () => {
    await go(`/suppliers/${supplierId}`);
    const btn = page.getByRole('button', { name: /Save supplier|Saved/ });
    const before = (await btn.innerText()).trim();
    await btn.click();
    await page.waitForTimeout(900);
    const after = (await btn.innerText()).trim();
    assert(before !== after, `bookmark label unchanged: ${before}`);
  });

  await check('contractor: dashboard PIN search navigates to filtered suppliers', async () => {
    await go('/dashboard');
    await page.getByLabel('PIN code').fill('560001');
    await page.getByRole('button', { name: 'Search' }).click();
    await page.waitForURL(/pincode=560001/, { timeout: 12000 });
    assert((await page.getByText(/PIN 560001/).count()) > 0, 'PIN filter chip is missing');
  });

  await check('auth: UI sign out clears the session', async () => {
    await logout();
    await go('/dashboard');
    await page.waitForURL((url) => url.pathname === '/login', { timeout: 12000 });
  });

  await check('auth: sign-in preserves a hash deep link', async () => {
    await go('/dashboard#saved');
    await page.waitForURL((url) => url.pathname === '/login', { timeout: 12000 });
    await submitLogin('contractor@buildprice.in', 'Demo@12345');
    await page.waitForURL((url) => url.pathname === '/dashboard' && url.hash === '#saved', { timeout: 15000 });
    const saved = page.locator('#saved');
    await saved.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(1200);
    const top = await saved.evaluate((el) => el.getBoundingClientRect().top);
    assert(top < 500, `saved section was not scrolled into view (top=${Math.round(top)})`);
    await logout();
  });

  await check('auth: supplier signs in and the studio loads', async () => {
    await login('supplier@buildprice.in', 'Demo@12345');
    await page.waitForURL((url) => url.pathname === '/supplier', { timeout: 15000 });
    await page.locator('main').getByText('Supplier studio').first().waitFor({ state: 'visible', timeout: 15000 });
    const body = await page.locator('main').innerText();
    assert(/studio|listing|catalogue/i.test(body), 'supplier studio content missing');
  });

  await check('auth: admin signs in and the panel loads', async () => {
    await logout();
    await login('admin@buildprice.in', 'Admin@12345');
    await page.waitForURL((url) => url.pathname === '/admin', { timeout: 15000 });
    await page.getByText('Operations console').first().waitFor({ state: 'visible', timeout: 15000 });
    const body = await page.locator('main').innerText();
    assert(/overview|users|materials/i.test(body), 'admin panel content missing');
  });

  await check('admin: section tabs switch without an overview error', async () => {
    await page.getByRole('tab', { name: 'Users' }).click();
    await page.waitForTimeout(700);
    assert((await page.locator('main .admin-table').count()) > 0, 'users table did not render');
    await page.getByRole('tab', { name: 'Materials' }).click();
    await page.waitForTimeout(700);
    assert((await page.locator('main .admin-table').count()) > 0, 'materials table did not render');
  });

  await check('admin: verifying a supplier removes it from the pending queue', async () => {
    await page.getByRole('tab', { name: 'Overview' }).click();
    await page.waitForTimeout(600);
    const firstRow = page.locator('.admin-list__row').first();
    await firstRow.waitFor({ state: 'visible', timeout: 12000 });
    const name = (await firstRow.locator('.admin-list__body a').innerText()).trim();
    await firstRow.getByRole('button', { name: 'Verify' }).click();
    await page.waitForFunction(
      (company) => ![...document.querySelectorAll('.admin-list__row .admin-list__body a')]
        .some((a) => a.textContent.trim() === company),
      name,
      { timeout: 15000 },
    );
  });

  await check('location: mocked GPS detection drives nearby supplier search', async () => {
    await logout();
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
    await go('/');
    await page.locator('.nearby-btn--head').click();
    await page.waitForURL(
      (url) => url.pathname === '/suppliers' && url.searchParams.get('nearby') === '1',
      { timeout: 12000 },
    );
    const section = page.locator('section.nearby');
    await section.waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('.ncard__distance').first().waitFor({ state: 'visible', timeout: 15000 });
    assert((await page.locator('.ncard').count()) > 0, 'no nearby suppliers returned');
  });

  await check('supplier: listing editor opens with the required fields', async () => {
    await login('supplier@buildprice.in', 'Demo@12345');
    await page.waitForURL((url) => url.pathname === '/supplier', { timeout: 15000 });
    await page.getByRole('button', { name: 'Add material' }).first().click();
    await page.locator('#listing-material').waitFor({ state: 'visible', timeout: 12000 });
    await page.locator('#listing-price').waitFor({ state: 'visible', timeout: 12000 });
    assert(
      await page.getByRole('button', { name: 'Publish listing' }).isVisible(),
      'publish action missing from the listing editor',
    );
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await check('responsive: mobile navigation opens without horizontal overflow', async () => {
    await logout();
    await page.setViewportSize({ width: 390, height: 844 });
    await go('/');
    await page.getByRole('button', { name: 'Toggle navigation' }).click();
    assert(await page.locator('.mobile-nav').isVisible(), 'mobile navigation did not open');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(overflow <= 2, `horizontal overflow of ${overflow}px at 390px viewport`);
  });

  await check('browser: no uncaught JavaScript errors', async () => {
    assert(telemetry.pageErrors.length === 0, telemetry.pageErrors.join(' | '));
  });
} finally {
  const uniqueBad = [...new Set(telemetry.badResponses)];
  const uniqueConsole = [...new Set(telemetry.consoleErrors)];
  console.log(`\nBrowser run: ${results.pass} passed, ${results.fail} failed`);
  console.log(`Console errors (${uniqueConsole.length}): ${uniqueConsole.slice(0, 12).join(' | ') || 'none'}`);
  console.log(`HTTP >=400 responses (${uniqueBad.length}): ${uniqueBad.slice(0, 20).join(' | ') || 'none'}`);
  if (results.failures.length) console.log(`Failures:\n- ${results.failures.join('\n- ')}`);
  await browser.close();
  process.exit(results.fail ? 1 : 0);
}
