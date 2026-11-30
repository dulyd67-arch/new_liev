import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

// UI acceptance uses real disposable local accounts. The only intercepted API
// response is an explicit transient-failure scenario; no stream/member balances
// or successful product responses are fabricated.
const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
function localUrl(value, protocols, name) {
  const url = new URL(value);
  assert.ok(protocols.includes(url.protocol) && loopback.has(url.hostname.toLowerCase()), `${name} must use loopback.`);
  const database = protocols.includes('postgres:') || protocols.includes('postgresql:');
  assert.ok(!url.hash);
  if (!database) assert.ok(!url.username && !url.password && !url.search);
  return url;
}
const migration = localUrl(process.env.DATABASE_MIGRATION_URL, ['postgres:', 'postgresql:'], 'DATABASE_MIGRATION_URL');
const runtime = localUrl(process.env.DATABASE_URL, ['postgres:', 'postgresql:'], 'DATABASE_URL');
assert.match(decodeURIComponent(migration.pathname), /(?:^|[_-])test(?:$|[_-])/i);
assert.equal(runtime.pathname, migration.pathname);
assert.equal(runtime.port, migration.port);
assert.equal(decodeURIComponent(runtime.username), 'livestar_app');
const web = localUrl(process.env.UPGRADE_TEST_WEB_URL || 'http://localhost:3000', ['http:', 'https:'], 'UPGRADE_TEST_WEB_URL');
const api = localUrl(process.env.UPGRADE_TEST_API_URL || 'http://127.0.0.1:4001/api/v1', ['http:', 'https:'], 'UPGRADE_TEST_API_URL');
assert.equal(web.pathname.replace(/\/$/, ''), '');
assert.equal(api.pathname.replace(/\/$/, ''), '/api/v1');
const base = web.origin;
const apiBase = api.origin + '/api/v1';
const directory = resolve('artifacts/product-upgrade-20261129');

async function request(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(apiBase + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}

test('product UI: responsive bilingual routes, real account/wallet/profile state and recoverable discovery', { timeout: 300_000 }, async () => {
  mkdirSync(directory, { recursive: true });
  const report = { localOnly: true, passed: false, checks: [], responsiveRoutes: [], screenshots: [], cleanup: [], startedAt: new Date().toISOString() };
  const accounts = [], contexts = [], pageErrors = [], forbiddenRequests = [];
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  let phase = 'setup';
  const stage = value => { phase = value; console.log(JSON.stringify({ phase })); };
  const record = name => { report.checks.push(name); console.log(JSON.stringify({ check: name, passed: true })); };
  async function context(locale, viewport = { width: 390, height: 740 }) {
    const result = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    contexts.push(result);
    result.setDefaultTimeout(20_000);
    await result.addInitScript(locale => {
      try {
        if (location.protocol.startsWith('http') && !localStorage.getItem('livestar-locale')) localStorage.setItem('livestar-locale', locale);
      } catch { /* Storage-denial coverage must not fail in the test harness. */ }
    }, locale);
    await result.route('**/*', route => {
      const url = new URL(route.request().url());
      if (['http:', 'https:'].includes(url.protocol) && !loopback.has(url.hostname.toLowerCase())) {
        forbiddenRequests.push(url.origin);
        return route.abort('blockedbyclient');
      }
      if (/\/(?:token|activate|host-token)(?:\/|$)/.test(url.pathname)) {
        forbiddenRequests.push('Unexpected media endpoint: ' + url.pathname);
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    await result.routeWebSocket(/.*/, socket => { forbiddenRequests.push('Unexpected WebSocket'); socket.close(); });
    result.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)));
    return result;
  }
  async function fits(page, label) {
    const result = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      return {
        width, scroll: document.documentElement.scrollWidth,
        offenders: [...document.querySelectorAll('body *')].filter(node => {
          const box = node.getBoundingClientRect();
          return box.width > 0 && (box.left < -1 || box.right > width + 1);
        }).slice(0, 6).map(node => ({ tag: node.tagName, class: typeof node.className === 'string' ? node.className : '', text: node.textContent?.slice(0, 70) })),
      };
    });
    assert.ok(result.scroll <= result.width + 1, `${label}: ${JSON.stringify(result)}`);
  }
  async function shot(page, name, fullPage = true) {
    await page.screenshot({ path: resolve(directory, name), fullPage });
    report.screenshots.push(name);
  }
  async function open(page, route, locale) {
    await page.goto(base + route);
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    await expect(page.locator('main').first()).toBeVisible();
  }
  async function register(page) {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const identity = { email: `upgrade-browser-${suffix}@integration.invalid`, username: `upweb_${suffix}`, password: `UpgradeBrowser_${suffix}!` };
    // Save the identity before registration so a partial UI failure can still
    // clean up by logging in through its independent local MOBILE transport.
    const account = { identity }; accounts.push(account);
    await page.goto(base + '/register');
    await page.locator('input[name="displayName"]').fill('اختبار قبول المنتج');
    await page.locator('input[name="username"]').fill(identity.username);
    await page.locator('input[name="email"]').fill(identity.email);
    await page.locator('input[name="password"]').fill(identity.password);
    await page.locator('input[name="birthDate"]').fill('1990-01-01');
    await page.locator('input[name="accept"]').check();
    const registration = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/register') && response.request().method() === 'POST');
    await page.locator('button[type="submit"]').click();
    assert.equal((await registration).status(), 201);
    await expect(page).not.toHaveURL(/\/register$/);
    const observer = await request('/auth/mobile/login', { method: 'POST', body: { email: identity.email, password: identity.password } });
    assert.equal(observer.status, 200);
    account.session = observer.data;
    return account;
  }
  try {
    stage('transient discovery error and actual API retry');
    const retryContext = await context('en');
    let failNextStreamRequest = true;
    await retryContext.route('**/api/v1/streams**', async route => {
      if (new URL(route.request().url()).pathname !== '/api/v1/streams') return route.continue();
      if (!failNextStreamRequest) return route.continue();
      failNextStreamRequest = false;
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Explicit local transient-failure test.' }) });
    });
    const retryPage = await retryContext.newPage();
    await open(retryPage, '/', 'en');
    const error = retryPage.getByTestId('home-error');
    await expect(error).toBeVisible();
    const retried = retryPage.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/streams' && response.status() === 200);
    await error.getByRole('button').click();
    await retried;
    await expect(error).toHaveCount(0);
    await expect(retryPage.getByTestId('home-discovery')).toBeVisible();
    await fits(retryPage, 'Recovered discovery');
    record('Discovery displays an injected transient failure and retries against the actual API.');

    stage('search and category requests');
    const query = `no_matching_upgrade_${randomUUID().slice(0, 8)}`;
    await retryPage.getByTestId('home-search').fill(query);
    const searching = retryPage.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/streams' && new URL(response.url()).searchParams.get('query') === query && response.status() === 200);
    await retryPage.getByRole('search').locator('button[type="submit"]').click();
    await searching;
    await expect(retryPage.getByTestId('home-empty')).toBeVisible();
    const filtered = retryPage.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/streams' && new URL(response.url()).searchParams.get('category') === 'music' && response.status() === 200);
    await retryPage.locator('button[data-category="music"]').click();
    await filtered;
    await expect(retryPage.locator('button[data-category="music"]')).toHaveAttribute('aria-pressed', 'true');
    await retryPage.getByTestId('home-empty').getByRole('button').click();
    await expect(retryPage.getByTestId('home-search')).toHaveValue('');
    await expect(retryPage.locator('button[data-category=""]')).toHaveAttribute('aria-pressed', 'true');
    record('Search and category filters use real API parameters, and clearing restores the directory.');

    stage('responsive anonymous routes in both directions');
    const widths = [320, 390, 768, 1440];
    const routes = ['/', '/login', '/register', '/privacy', '/account-deletion', '/wallet', '/go-live', '/admin'];
    for (const locale of ['ar', 'en']) {
      const anonymous = await context(locale);
      const page = await anonymous.newPage();
      for (const width of widths) {
        await page.setViewportSize({ width, height: width <= 390 ? 640 : 1000 });
        for (const route of routes) {
          await open(page, route, locale);
          if (route === '/') {
            // Streaming SSR briefly contains a hidden copy until hydration
            // commits it. Require one settled instance rather than selecting
            // an arbitrary duplicate or hiding an actual duplicate-page bug.
            await expect(page.getByTestId('home-discovery')).toHaveCount(1);
            await expect(page.getByTestId('home-discovery')).toBeVisible();
            await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
            assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
            const motion = await page.evaluate(() => [...document.querySelectorAll('body *')].some(node => {
              const style = getComputedStyle(node);
              return (style.animationName !== 'none' && style.animationDuration.split(',').some(value => parseFloat(value) > .01))
                || style.transitionDuration.split(',').some(value => parseFloat(value) > .01);
            }));
            assert.equal(motion, false, 'Reduced-motion preference must suppress prolonged CSS animation and transitions.');
          }
          if (route === '/account-deletion') await expect(page.getByTestId('account-deletion-sign-in')).toBeVisible();
          await fits(page, `${locale} ${width}px ${route}`);
          report.responsiveRoutes.push({ locale, width, route, passed: true });
          const navigation = page.getByTestId('home-mobile-navigation');
          if (width <= 390 && await navigation.isVisible()) {
            for (const link of await navigation.getByRole('link').all()) {
              const box = await link.boundingBox();
              assert.ok(box && box.width >= 44 && box.height >= 44, 'Mobile navigation needs a 44px pointer target.');
            }
          }
          if (route === '/' && [320, 1440].includes(width)) await shot(page, `discovery-${locale}-${width}.png`);
          if (route === '/' && width === 320) await shot(page, `discovery-${locale}-320-viewport.png`, false);
        }
      }
      await anonymous.close();
    }
    record('64 anonymous route/width/locale combinations fit 320–1440px, including reduced-height WebView-like viewports.');

    stage('real ordinary account, profile and wallet');
    const memberContext = await context('en', { width: 320, height: 640 });
    const member = await memberContext.newPage();
    const account = await register(member);
    await member.goto(base + '/profile');
    await expect(member).toHaveURL(new RegExp(`/u/${account.identity.username}$`));
    await expect(member.getByTestId('profile-edit')).toBeVisible();
    await member.getByTestId('profile-edit').click();
    await member.getByTestId('profile-edit-name').fill('LiveStar acceptance member');
    const saving = member.waitForResponse(response => response.url().endsWith('/api/v1/users/me') && response.request().method() === 'PATCH');
    await member.getByTestId('profile-save').click();
    assert.equal((await saving).status(), 200);
    await expect(member.getByTestId('profile-name')).toHaveText('LiveStar acceptance member');
    await fits(member, 'Signed-in 320px profile');
    await shot(member, 'profile-en-320.png');
    await shot(member, 'profile-en-320-viewport.png', false);
    await member.goto(base + '/wallet');
    await expect(member.getByTestId('wallet-balance')).toContainText('0');
    await expect(member.getByTestId('wallet-claim')).toBeEnabled();
    const claim = member.waitForResponse(response => response.url().endsWith('/api/v1/wallet/claim') && response.request().method() === 'POST');
    await member.getByTestId('wallet-claim').click();
    assert.equal((await claim).status(), 200);
    await expect(member.getByTestId('wallet-balance')).toContainText('100');
    await expect(member.getByTestId('wallet-history')).toContainText('100');
    await member.reload();
    await expect(member.getByTestId('wallet-claim')).toBeDisabled();
    await expect(member.getByTestId('wallet-balance')).toContainText('100');
    const actualWallet = await request('/wallet', { token: account.session.accessToken });
    assert.equal(actualWallet.status, 200); assert.equal(actualWallet.data.balance, '100');
    await fits(member, 'Signed-in 320px wallet');
    await shot(member, 'wallet-en-320.png');
    await shot(member, 'wallet-en-320-viewport.png', false);
    record('An ordinary member registers, edits a persistent profile and claims exactly 100 promotional DU once.');

    stage('gift-catalog outage does not hide wallet activity');
    let failCatalog = true;
    await memberContext.route('**/api/v1/gifts', route => failCatalog
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Explicit local catalog-failure test.' }) })
      : route.continue());
    await member.reload();
    await expect(member.getByTestId('wallet-balance')).toContainText('100');
    await expect(member.getByTestId('wallet-history')).toContainText('100');
    await expect(member.getByTestId('wallet-catalog-error')).toBeVisible();
    failCatalog = false;
    const catalogReload = member.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/gifts' && response.status() === 200);
    await member.getByTestId('wallet-catalog-error').getByRole('button').click();
    const recoveredCatalog = await (await catalogReload).json();
    assert.ok(recoveredCatalog.items.length > 0);
    await expect(member.getByTestId('wallet-catalog-error')).toHaveCount(0);
    await expect(member.getByRole('heading', { name: recoveredCatalog.items[0].nameEn, exact: true })).toBeVisible();
    record('A gift-catalog failure leaves actual wallet balance/activity visible and catalog retry recovers from the real API.');

    stage('transient refresh preserves the session and offers recovery');
    let failNextRefresh = true;
    await memberContext.route('**/api/v1/auth/refresh', route => {
      if (!failNextRefresh) return route.continue();
      failNextRefresh = false;
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Explicit local refresh-recovery test.' }) });
    });
    await member.reload();
    const unavailableHeading = member.getByRole('heading', { name: 'We couldn’t reach your account', exact: true });
    await expect(unavailableHeading).toBeVisible();
    assert.equal(await member.evaluate(() => localStorage.getItem('livestar-session-present')), '1');
    const recovering = member.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/refresh' && response.status() === 200);
    await member.getByRole('alert').filter({ has: unavailableHeading }).getByRole('button', { name: 'Try again', exact: true }).click();
    await recovering;
    await expect(member.getByTestId('wallet-balance')).toContainText('100');
    await expect(unavailableHeading).toHaveCount(0);
    record('A transient refresh failure preserves the session marker and recovers through the real refresh cookie without re-login.');

    stage('identity failure after successful refresh retries without losing the session');
    let failNextIdentity = true;
    await memberContext.route('**/api/v1/users/me', route => {
      if (route.request().method() !== 'GET' || !failNextIdentity) return route.continue();
      failNextIdentity = false;
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Explicit local identity-recovery test.' }) });
    });
    await member.reload();
    await expect(unavailableHeading).toBeVisible();
    assert.equal(await member.evaluate(() => localStorage.getItem('livestar-session-present')), '1');
    const recoveringIdentity = member.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/users/me' && response.status() === 200);
    await member.getByRole('alert').filter({ has: unavailableHeading }).getByRole('button', { name: 'Try again', exact: true }).click();
    await recoveringIdentity;
    await expect(member.getByTestId('wallet-balance')).toContainText('100');
    await expect(unavailableHeading).toHaveCount(0);
    record('An identity outage after a successful refresh retries the identity read and restores the actual wallet without re-login.');

    stage('denied browser storage still permits current-page use and login');
    const restrictedContext = await context('ar', { width: 320, height: 640 });
    await restrictedContext.addInitScript(() => {
      for (const name of ['getItem', 'setItem', 'removeItem']) Object.defineProperty(Storage.prototype, name, {
        configurable: true,
        value() { throw new DOMException('Explicit test storage denial.', 'SecurityError'); },
      });
    });
    const restricted = await restrictedContext.newPage();
    await open(restricted, '/', 'ar');
    await expect(restricted.getByTestId('home-discovery')).toBeVisible();
    assert.equal(await restricted.evaluate(() => {
      try { localStorage.getItem('test'); return false; } catch { return true; }
    }), true);
    await restricted.getByRole('button', { name: 'Switch to English', exact: true }).click();
    await expect(restricted.locator('html')).toHaveAttribute('dir', 'ltr');
    await restricted.locator('a[href="/login"]:visible').first().click();
    await restricted.locator('input[name="email"]').fill(account.identity.email);
    await restricted.locator('input[name="password"]').fill(account.identity.password);
    const loggingIn = restricted.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/login' && response.request().method() === 'POST');
    await restricted.locator('button[type="submit"]').click();
    assert.equal((await loggingIn).status(), 200);
    await expect(restricted).not.toHaveURL(/\/login$/);
    await restricted.locator('a[href="/wallet"]:visible').first().click();
    await expect(restricted.getByTestId('wallet-balance')).toContainText('100');
    await expect(restricted.locator('html')).toHaveAttribute('dir', 'ltr');
    await fits(restricted, 'Denied-storage current-page wallet');
    record('Denied localStorage does not crash anonymous navigation, in-memory locale selection or authenticated current-page wallet access.');

    stage('administrator authorization');
    const adminRequests = [];
    member.on('request', item => { if (new URL(item.url()).pathname.startsWith('/api/v1/admin/')) adminRequests.push(item.url()); });
    await member.goto(base + '/admin');
    await expect(member.getByTestId('admin-dashboard')).toHaveCount(0);
    await fits(member, 'Ordinary member denied admin');
    assert.deepEqual(adminRequests, [], 'The unauthorized UI must not request private administrator data.');
    assert.equal((await request('/admin/overview', { token: account.session.accessToken })).status, 403);
    record('Ordinary users cannot mount the administrator interface or read its protected API.');

    stage('failed sign-out remains visible and successful retry revokes the web session');
    let failNextSignout = true;
    await memberContext.route('**/api/v1/auth/logout', route => {
      if (!failNextSignout) return route.continue();
      failNextSignout = false;
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Explicit local sign-out-recovery test.' }) });
    });
    const failedSignout = member.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/logout' && response.status() === 503);
    await member.getByRole('button', { name: 'Sign out', exact: true }).click();
    await failedSignout;
    await expect(member.getByTestId('logout-error')).toContainText('Couldn’t sign out.');
    await expect(member).toHaveURL(base + '/admin');
    await expect(member.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    assert.equal(await member.evaluate(() => localStorage.getItem('livestar-session-present')), '1');
    await member.getByRole('button', { name: 'التبديل إلى العربية', exact: true }).click();
    await expect(member.getByTestId('logout-error')).toContainText('تعذّر تسجيل الخروج.');
    await fits(member, 'Arabic failed sign-out notice');
    await shot(member, 'logout-retry-ar-320-viewport.png', false);
    const realSignout = member.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/logout' && response.status() === 204);
    await member.getByTestId('logout-error').getByRole('button', { name: 'إعادة المحاولة', exact: true }).click();
    await realSignout;
    await expect(member.getByTestId('home-discovery')).toBeVisible();
    await expect(member.getByTestId('logout-error')).toHaveCount(0);
    await expect(member.getByRole('button', { name: 'تسجيل الخروج', exact: true })).toHaveCount(0);
    assert.equal(await member.evaluate(() => localStorage.getItem('livestar-session-present')), null);
    assert.equal((await request('/users/me', { token: account.session.accessToken })).status, 200, 'Independent MOBILE cleanup session must survive web sign-out.');
    record('Failed sign-out preserves the account/page/marker with localized retry; real204 retry signs out only that web session.');

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(forbiddenRequests, []);
    report.passed = true;
  } catch (error) {
    report.failure = { phase, message: error.message };
    throw error;
  } finally {
    for (const account of accounts) {
      let token = account.session?.accessToken;
      if (!token) {
        const login = await request('/auth/mobile/login', { method: 'POST', body: { email: account.identity.email, password: account.identity.password } });
        if (login.status === 200) token = login.data.accessToken;
      }
      if (token) {
        const deletion = await request('/users/me', { token, method: 'DELETE', body: { password: account.identity.password } });
        report.cleanup.push({ kind: 'disposable-account', deletionStatus: deletion.status, passed: deletion.status === 202 });
      }
    }
    report.pageErrors = pageErrors;
    report.forbiddenRequests = forbiddenRequests;
    report.finishedAt = new Date().toISOString();
    writeFileSync(resolve(directory, 'responsive-browser-result.json'), JSON.stringify(report, null, 2) + '\n');
    await browser.close();
  }
});
