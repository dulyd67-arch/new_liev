import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeAvatarSource } from '../src/lib/profiles';

test('avatar sources cannot load attacker origins or active documents', () => {
  for (const value of [
    'https://attacker.invalid/avatar.png', '//attacker.invalid/avatar.png',
    'javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj4=',
    '/api/v1/users/../../admin/avatar', '/api/v1/users/example/avatar?redirect=https://attacker.invalid',
    '/api/v1/users/example/avatar\r\nInjected: value',
  ]) assert.equal(safeAvatarSource(value), undefined, value.slice(0, 80));
});

test('avatar sources require bounded canonical image bytes or the owned route', () => {
  assert.equal(safeAvatarSource('/api/v1/users/example/avatar?v=revision_1'), '/api/v1/users/example/avatar?v=revision_1');
  assert.equal(safeAvatarSource('data:image/png;base64,' + 'A'.repeat(80_000)), undefined);
  assert.equal(safeAvatarSource('data:image/jpeg;base64,' + btoa('<script>alert(1)</script>')), undefined);
  assert.equal(safeAvatarSource('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
});
