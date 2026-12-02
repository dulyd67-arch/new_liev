import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeAvatarSource, safeCoverSource } from '../src/lib/profiles';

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

test('cover sources allow only bounded raster images and the owned cover route', () => {
  const owned = '/api/v1/users/example/cover?v=revision_1';
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(safeCoverSource(owned), owned);
  assert.equal(safeCoverSource(image), image);
  for (const value of [
    'https://attacker.invalid/cover.png', '//attacker.invalid/cover.png',
    'javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj4=',
    '/api/v1/users/example/avatar', '/api/v1/users/../example/cover',
    '/api/v1/users/example/cover?redirect=https://attacker.invalid',
    '/api/v1/users/example/cover?v=revision_1&extra=1',
    '/api/v1/users/example/cover\r\nInjected: value',
    'data:image/png;base64,' + 'A'.repeat(80_000),
    'data:image/jpeg;base64,' + btoa('<script>alert(1)</script>'),
    image + '=',
  ]) assert.equal(safeCoverSource(value), undefined, value.slice(0, 80));
});
