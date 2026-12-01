import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';

// Deliberately refuses production URLs: this regression creates a local
// cross-origin parent document to exercise the browser's framing decision.
const target = new URL(process.env.WEB_SECURITY_TEST_URL || 'http://127.0.0.1:3010');
assert.ok(target.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
assert.ok(target.pathname === '/' && !target.search && !target.hash && !target.username && !target.password);
const origin = target.origin;
let browser;
let attacker;
let attackerOrigin;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  attacker = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><title>Local framing regression</title><iframe src="${origin}/login" onload="this.dataset.loaded='1'"></iframe>`);
  });
  await new Promise(resolve => attacker.listen(0, '127.0.0.1', resolve));
  attackerOrigin = `http://127.0.0.1:${attacker.address().port}`;
});

after(async () => {
  await browser?.close();
  if (attacker) await new Promise(resolve => attacker.close(resolve));
});

test('all application documents carry framing, referrer and feature restrictions', { timeout: 90_000 }, async () => {
  const context = await browser.newContext();
  try {
    for (const path of ['/', '/login', '/go-live', '/admin', '/reset-password', '/security-audit-missing-page']) {
      const response = await context.request.get(origin + path, { timeout: 45_000 });
      assert.equal(response.status(), path.endsWith('missing-page') ? 404 : 200, path);
      const headers = response.headers();
      assert.match(headers['content-security-policy'], /(?:^|;\s*)frame-ancestors 'none'(?:;|$)/, path);
      assert.match(headers['content-security-policy'], /(?:^|;\s*)object-src 'none'(?:;|$)/, path);
      assert.equal(headers['x-frame-options'], 'DENY', path);
      assert.equal(headers['x-content-type-options'], 'nosniff', path);
      assert.equal(headers['referrer-policy'], 'no-referrer', path);
      assert.match(headers['permissions-policy'], /camera=\(self\), microphone=\(self\)/, path);
      assert.match(headers['permissions-policy'], /payment=\(\)/, path);
    }
  } finally { await context.close(); }
});

test('the browser refuses a cross-origin parent framing the login page', { timeout: 45_000 }, async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const securityMessages = [];
    page.on('console', message => {
      if (/frame-ancestors|X-Frame-Options/i.test(message.text())) securityMessages.push(message.text());
    });
    await page.goto(attackerOrigin, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('iframe')?.dataset.loaded === '1');
    assert.ok(securityMessages.length > 0, 'Chromium must report the enforced framing restriction.');
    assert.ok(!page.frames().some(frame => frame.url() === origin + '/login'), 'The login document must not execute in the parent frame.');
  } finally { await context.close(); }
});

test('same-origin navigation still hydrates and retains camera and microphone policy', { timeout: 60_000 }, async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    await page.goto(origin, { waitUntil: 'networkidle', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="home-discovery"]').length === 1);
    assert.match(await page.locator('#home-title').innerText(), /مساحة/);
    await page.getByRole('button', { name: 'Switch to English', exact: true }).click();
    assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
    const permitted = await page.evaluate(() => ['camera', 'microphone'].every(feature => document.featurePolicy.allowsFeature(feature)));
    assert.equal(permitted, true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('untrusted stream and creator text cannot become executable markup', { timeout: 45_000 }, async () => {
  const context = await browser.newContext();
  const payload = '<img src=x onerror="window.__webAuditScriptExecuted=true">';
  try {
    await context.route('**/api/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{
      id: '00000000-0000-4000-8000-000000000001', title: payload, category: 'chat', status: 'LIVE',
      creator: { id: '00000000-0000-4000-8000-000000000002', username: 'audit_fixture', displayName: payload },
      viewerCount: 0, mediaAvailable: true, publisherConnected: true, startedAt: null, endedAt: null,
    }] }) }));
    const page = await context.newPage();
    await page.goto(origin);
    const card = page.getByTestId('home-stream-card');
    await expect(card).toBeVisible();
    assert.equal(await card.locator('h3').innerText(), payload);
    assert.equal(await card.locator('p').innerText(), payload);
    assert.equal(await card.locator('img, script').count(), 0);
    assert.equal(await page.evaluate(() => window.__webAuditScriptExecuted), undefined);
  } finally { await context.close(); }
});

test('a login returnTo cannot redirect to an attacker origin or executable scheme', { timeout: 90_000 }, async () => {
  for (const returnTo of ['https://attacker.invalid/', '//attacker.invalid/', 'javascript:window.__webAuditScriptExecuted=true']) {
    const context = await browser.newContext();
    try {
      await context.route('**/api/v1/**', route => {
        const path = new URL(route.request().url()).pathname;
        const fixture = path === '/api/v1/auth/login' ? { accessToken: 'local-ui-fixture-only', expiresIn: 60 }
          : path === '/api/v1/users/me' ? { id: 'fixture', email: 'fixture@example.invalid', status: 'ACTIVE', emailVerifiedAt: null, profile: { username: 'audit_fixture', displayName: 'Local fixture', locale: 'en' }, roles: [] }
            : path === '/api/v1/auth/me' ? { userId: 'fixture', sessionId: 'fixture', familyId: 'fixture', roles: ['USER'], permissions: [] }
              : path === '/api/v1/platform' ? { emailEnabled: false } : { items: [] };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) });
      });
      const page = await context.newPage();
      await page.goto(origin + '/login?returnTo=' + encodeURIComponent(returnTo));
      await page.locator('input[name="email"]').fill('fixture@example.invalid');
      await page.locator('input[name="password"]').fill('LocalUiFixtureOnly123!');
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL(origin + '/');
      assert.equal(new URL(page.url()).origin, origin);
      assert.equal(await page.evaluate(() => window.__webAuditScriptExecuted), undefined);
    } finally { await context.close(); }
  }
});
