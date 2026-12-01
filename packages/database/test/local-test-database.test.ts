import assert from 'node:assert/strict';
import test from 'node:test';
import { requireLocalTestDatabase } from './local-test-database';

test('fixture guard accepts explicit loopback PostgreSQL test databases', () => {
  for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
    const value = `postgresql://fixture:unused@${hostname}:55432/livestar_security_test?schema=public`;
    assert.equal(requireLocalTestDatabase(value), value);
  }
  assert.equal(requireLocalTestDatabase('postgres://localhost/test'), 'postgres://localhost/test');
});

test('fixture guard rejects remote hosts even when the database name contains test', () => {
  for (const hostname of ['db.example.invalid', 'localhost.example.invalid', '192.0.2.10', '127.0.0.2']) {
    assert.throws(() => requireLocalTestDatabase(`postgresql://${hostname}/livestar_test`));
  }
});

test('fixture guard rejects pg query overrides, non-test databases and ambiguous URLs', () => {
  for (const value of [
    undefined, '', 'not-a-url', 'https://localhost/livestar_test', 'postgresql://localhost/livestar',
    'postgresql://localhost/contest', 'postgresql://localhost/', 'postgresql://localhost/%2Ftest',
    'postgresql://localhost/test?host=db.example.invalid', 'postgresql://localhost/test?hostaddr=192.0.2.10',
    'postgresql://localhost/test?database=livestar', 'postgresql://localhost/test?options=-c%20search_path%3Dprivate',
    'postgresql://localhost/test?schema=private', 'postgresql://localhost/test#ignored',
  ]) assert.throws(() => requireLocalTestDatabase(value));
});

test('fixture guard errors do not disclose credentials or connection strings', () => {
  const credential = 'unique-fixture-redaction-sentinel';
  assert.throws(() => requireLocalTestDatabase(`postgresql://operator:${credential}@db.example.invalid/livestar_test`), error => {
    assert.ok(error instanceof Error);
    assert.ok(!error.message.includes(credential));
    assert.ok(!error.message.includes('db.example.invalid'));
    return true;
  });
});
