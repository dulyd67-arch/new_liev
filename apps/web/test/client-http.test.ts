import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { ApiError, requestJson } from '../src/lib/client-http';

// Real loopback HTTP, including a stalled response body, exercises cancellation
// without contacting any application account, provider or production service.
const server = createServer((request, response) => {
  const route = request.url;
  if (route === '/headers-never-arrive') return;
  if (route === '/body-stalls') {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.write('{"incomplete":');
    return;
  }
  if (route === '/empty') { response.writeHead(204); response.end(); return; }
  if (route === '/unauthorized' || route === '/unavailable') {
    response.writeHead(route === '/unauthorized' ? 401 : 503, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ message: 'Fixture rejection.' }));
    return;
  }
  if (route === '/html-error') {
    response.writeHead(502, { 'Content-Type': 'text/html' }); response.end('<p>Proxy unavailable</p>'); return;
  }
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ available: true }));
});

let origin: string;
before(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test('successful JSON and bodyless responses are supported', async () => {
  assert.deepEqual(await requestJson(origin), { available: true });
  assert.equal(await requestJson(origin + '/empty'), undefined);
});

test('temporary unavailability stays distinguishable from invalid credentials', async () => {
  for (const [path, status] of [['/unauthorized', 401], ['/unavailable', 503]] as const) {
    await assert.rejects(requestJson(origin + path), error => error instanceof ApiError
      && error.status === status && error.message === 'Fixture rejection.');
  }
});

test('non-JSON proxy failures retain their HTTP status', async () => {
  await assert.rejects(requestJson(origin + '/html-error'), error => error instanceof ApiError
    && error.status === 502 && !error.message.includes('<p>'));
});

test('the deadline also aborts a connection that never sends response headers', async () => {
  await assert.rejects(requestJson(origin + '/headers-never-arrive', {}, 60), error => error instanceof Error
    && ['AbortError', 'TimeoutError'].includes(error.name));
});

test('a stalled JSON body cannot outlive the request deadline', async () => {
  await assert.rejects(requestJson(origin + '/body-stalls', {}, 60), error => error instanceof Error
    && ['AbortError', 'TimeoutError'].includes(error.name));
});

test('navigation or unmount cancellation interrupts a pending request', async () => {
  const controller = new AbortController();
  const pending = requestJson(origin + '/headers-never-arrive', { signal: controller.signal }, 5000);
  controller.abort();
  await assert.rejects(pending, error => error instanceof Error && error.name === 'AbortError');
});

test('already cancelled callers never resume a request', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(requestJson(origin, { signal: controller.signal }), error => error instanceof Error
    && error.name === 'AbortError');
});
