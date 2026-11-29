import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

// Destructive actions target one newly created disposable account, through the
// actual local API only. No production origin, account, database or media calls.
const loopback = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
function localUrl(raw, pathname, label) {
  const url = new URL(raw);
  assert.ok(['http:', 'https:'].includes(url.protocol) && loopback.has(url.hostname.toLowerCase()), `${label} must use loopback.`);
  assert.ok(!url.username && !url.password && !url.search && !url.hash);
  assert.equal(url.pathname.replace(/\/$/, ''), pathname);
  return url.origin + pathname;
}
const base = localUrl(process.env.DELETION_TEST_WEB_URL || 'http://localhost:3013', '', 'DELETION_TEST_WEB_URL');
const api = localUrl(process.env.DELETION_TEST_API_URL || 'http://127.0.0.1:4001/api/v1', '/api/v1', 'DELETION_TEST_API_URL');

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(api + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}

test('account deletion: public instructions, explicit password/ack, retry, actual deletion and session revocation', { timeout: 120_000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const unexpected = [], pageErrors = [], deletionRequests = [];
  let identity, observer, accepted = false;
  try {
    await context.addInitScript(() => { if (location.protocol.startsWith('http') && !localStorage.getItem('livestar-locale')) localStorage.setItem('livestar-locale', 'en'); });
    await context.route('**/*', route => {
      const current = new URL(route.request().url());
      if (['http:', 'https:'].includes(current.protocol) && !loopback.has(current.hostname.toLowerCase())) {
        unexpected.push(current.origin);
        return route.abort('blockedbyclient');
      }
      if (/\/(?:token|activate|host-token)(?:\/|$)/.test(current.pathname)) {
        unexpected.push('media endpoint');
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    await context.routeWebSocket(/.*/, socket => { unexpected.push('WebSocket'); socket.close(); });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('request', item => {
      if (item.method() === 'DELETE' && new URL(item.url()).pathname === '/api/v1/users/me') {
        deletionRequests.push({ authenticated: /^Bearer /i.test(item.headers().authorization || ''), json: item.headers()['content-type']?.includes('application/json') });
      }
    });

    await page.goto(base + '/account-deletion');
    await expect(page.getByRole('heading', { name: 'Request deletion of your LiveStar account', exact: true })).toBeVisible();
    await expect(page.getByTestId('account-deletion-sign-in')).toHaveAttribute('href', '/login?returnTo=%2Faccount-deletion');
    await expect(page.getByTestId('account-deletion-form')).toHaveCount(0);
    await expect(page.getByText('Records that remain', { exact: true })).toBeVisible();
    assert.equal(deletionRequests.length, 0, 'Public GET must never request deletion.');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Public information fits mobile width.');
    await page.goto(base + '/privacy');
    await expect(page.getByRole('link', { name: 'Account deletion details and request', exact: true })).toHaveAttribute('href', '/account-deletion');

    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    identity = { email: `deletion-browser-${suffix}@integration.invalid`, username: `delweb_${suffix}`, password: `DeletionBrowser_${suffix}!` };
    await page.goto(base + '/register');
    await page.locator('input[name="displayName"]').fill('Disposable deletion test');
    await page.locator('input[name="username"]').fill(identity.username);
    await page.locator('input[name="email"]').fill(identity.email);
    await page.locator('input[name="password"]').fill(identity.password);
    await page.locator('input[name="birthDate"]').fill('1990-01-01');
    await page.locator('input[name="accept"]').check();
    const registration = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/register') && response.request().method() === 'POST');
    await page.locator('button[type="submit"]').click();
    assert.equal((await registration).status(), 201);
    await expect(page).not.toHaveURL(/\/register$/);
    const separateSession = await request('/auth/mobile/login', { method: 'POST', body: { email: identity.email, password: identity.password } });
    assert.equal(separateSession.status, 200);
    observer = separateSession.data;
    assert.ok(observer.accessToken);

    await page.goto(base + '/settings');
    await page.getByRole('link', { name: 'Request account deletion', exact: true }).click();
    await expect(page).toHaveURL(base + '/account-deletion');
    const form = page.getByTestId('account-deletion-form');
    await expect(form).toBeVisible();
    await expect(page.getByTestId('account-deletion-sign-in')).toHaveCount(0);
    assert.equal(deletionRequests.length, 0, 'Opening the signed-in page must not delete an account.');
    await page.getByTestId('account-deletion-submit').click();
    assert.equal(await form.evaluate(node => node.checkValidity()), false);
    assert.equal(deletionRequests.length, 0, 'Empty password must not send deletion.');
    await form.locator('input[name="password"]').fill(identity.password);
    await page.getByTestId('account-deletion-submit').click();
    assert.equal(await form.evaluate(node => node.checkValidity()), false);
    assert.equal(deletionRequests.length, 0, 'Missing consequence acknowledgement must not send deletion.');

    await form.locator('input[name="password"]').fill('DeliberatelyIncorrectPassword!');
    await form.locator('input[name="acknowledge"]').check();
    await page.getByTestId('account-deletion-submit').click();
    await expect(form.getByRole('alert')).toContainText('password could not be confirmed');
    await expect(page.getByTestId('account-deletion-submit')).toBeEnabled();
    await expect(form).toBeVisible();
    assert.equal((await request('/users/me', { token: observer.accessToken })).status, 200, 'Wrong password must retain account access.');

    await form.locator('input[name="password"]').fill(identity.password);
    const deleting = page.waitForResponse(response => response.url().endsWith('/api/v1/users/me') && response.request().method() === 'DELETE' && response.status() === 202);
    await page.getByTestId('account-deletion-submit').click();
    assert.equal((await deleting).status(), 202);
    accepted = true;
    await expect(page.getByTestId('account-deletion-accepted')).toContainText('was accepted');
    await expect(form).toHaveCount(0);
    assert.equal(await page.evaluate(() => localStorage.getItem('livestar-session-present')), null);
    assert.ok(deletionRequests.length >= 2 && deletionRequests.every(item => item.authenticated && item.json), 'Deletion must use existing authenticated JSON API requests.');
    assert.equal((await request('/users/me', { token: observer.accessToken })).status, 401, 'Other sessions must be revoked.');
    assert.equal((await request(`/users/${identity.username}`)).status, 404, 'Previous public profile must be unavailable.');
    assert.equal((await request('/auth/mobile/login', { method: 'POST', body: { email: identity.email, password: identity.password } })).status, 401, 'Old credentials must no longer sign in.');
    await page.reload();
    await expect(page.getByTestId('account-deletion-sign-in')).toBeVisible();
    await expect(page.getByTestId('account-deletion-form')).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 780 });
    await page.evaluate(() => localStorage.setItem('livestar-locale', 'ar'));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'طلب حذف حساب LiveStar', exact: true })).toBeVisible();
    await expect(page.getByTestId('account-deletion-sign-in')).toHaveText('تسجيل الدخول لطلب الحذف');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.ok(await page.getByTestId('account-deletion-page').evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Arabic deletion content fits its card at a narrow mobile viewport.');
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(unexpected, []);
  } finally {
    // A failed UI assertion must not leave an active disposable fixture account.
    if (identity && observer?.accessToken && !accepted) await request('/users/me', { method: 'DELETE', token: observer.accessToken, body: { password: identity.password } });
    await context.close();
    await browser.close();
  }
});
