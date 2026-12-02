import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/application';
import { AuthService } from '../src/auth/auth.service';
import { APP_CONFIG, parseEnvironment } from '../src/config';
import { DatabaseService } from '../src/database.service';
import { RedisService } from '../src/redis.service';
import { UsersService } from '../src/users/users.service';

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function boundedPhoto(): string {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
  const type = Buffer.from('tEXt');
  const padding = Buffer.from('note\0' + 'a'.repeat(46_000));
  const length = Buffer.alloc(4); length.writeUInt32BE(padding.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([type, padding])));
  const bytes = Buffer.concat([png.subarray(0, -12), length, type, padding, checksum, png.subarray(-12)]);
  return 'data:image/png;base64,' + bytes.toString('base64');
}

describe('bounded atomic profile media request', () => {
  let app: INestApplication;
  const updateProfile = vi.fn();
  const actor = { userId: '11111111-1111-4111-8111-111111111111', sessionId: '22222222-2222-4222-8222-222222222222', familyId: '33333333-3333-4333-8333-333333333333', roles: ['USER'], permissions: [] };
  beforeEach(async () => {
    updateProfile.mockReset().mockResolvedValue({ profile: { displayName: 'Fixture' } });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG).useValue(parseEnvironment({ DATABASE_URL: 'postgresql://test:test@localhost/test', REDIS_URL: 'redis://localhost:6379', NODE_ENV: 'test' }))
      .overrideProvider(DatabaseService).useValue({})
      .overrideProvider(RedisService).useValue({})
      .overrideProvider(AuthService).useValue({ authenticate: vi.fn().mockResolvedValue(actor) })
      .overrideProvider(UsersService).useValue({ updateProfile })
      .compile();
    app = module.createNestApplication({ logger: false }); configureApplication(app); await app.init();
  });
  afterEach(async () => { await app?.close(); });

  it('accepts both valid photos above the ordinary JSON limit in one authenticated edit', async () => {
    const avatarDataUrl = boundedPhoto();
    const body = { displayName: 'Fixture', avatarDataUrl, coverDataUrl: avatarDataUrl };
    expect(Buffer.byteLength(JSON.stringify(body))).toBeGreaterThan(100 * 1024);
    await request(app.getHttpServer()).patch('/api/v1/users/me').set('Authorization', 'Bearer fixture-token').send(body).expect(200);
    expect(updateProfile).toHaveBeenCalledOnce();
    expect(updateProfile).toHaveBeenCalledWith(actor.userId, expect.objectContaining(body));
  });

  it('refuses a profile edit over the bounded allowance before invoking the service', async () => {
    await request(app.getHttpServer()).patch('/api/v1/users/me').set('Authorization', 'Bearer fixture-token').send({ bio: 'x'.repeat(165 * 1024) }).expect(413);
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('keeps the normal limit on other routes', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/mobile/login').send({ password: 'x'.repeat(105 * 1024) }).expect(413);
    expect(updateProfile).not.toHaveBeenCalled();
  });
});
