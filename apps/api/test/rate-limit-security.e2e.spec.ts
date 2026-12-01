import 'reflect-metadata';
import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/application';
import { AuthService } from '../src/auth/auth.service';
import { APP_CONFIG, parseEnvironment } from '../src/config';
import { DatabaseService } from '../src/database.service';
import { RedisService } from '../src/redis.service';

describe('real global HTTP abuse and Origin boundaries', () => {
  let app: INestApplication;
  const login = vi.fn();
  const register = vi.fn();
  beforeEach(async () => {
    login.mockReset().mockRejectedValue(new UnauthorizedException('Invalid credentials.'));
    register.mockReset().mockResolvedValue({
      accessToken: 'test-access', expiresIn: 900, refreshToken: 'r'.repeat(43), user: {},
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG).useValue(parseEnvironment({
        DATABASE_URL: 'postgresql://test:test@localhost/test', REDIS_URL: 'redis://localhost:6379', NODE_ENV: 'test',
      }))
      .overrideProvider(DatabaseService).useValue({})
      .overrideProvider(RedisService).useValue({})
      .overrideProvider(AuthService).useValue({ login, register })
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApplication(app);
    await app.init();
  });
  afterEach(async () => { await app?.close(); });

  it('limits failed logins before password work and does not trust spoofed forwarding headers', async () => {
    for (let index = 0; index < 10; index++) {
      await request(app.getHttpServer()).post('/api/v1/auth/mobile/login')
        .set('X-Forwarded-For', `198.51.100.${index + 1}`)
        .send({ email: 'fixture@example.invalid', password: 'LocalFixtureOnly123!' }).expect(401);
    }
    await request(app.getHttpServer()).post('/api/v1/auth/mobile/login')
      .set('X-Forwarded-For', '203.0.113.100')
      .send({ email: 'fixture@example.invalid', password: 'LocalFixtureOnly123!' }).expect(429);
    expect(login).toHaveBeenCalledTimes(10);
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
  });

  it('enforces the stricter registration quota before account creation', async () => {
    const body = { email: 'fixture@example.invalid', password: 'LocalFixtureOnly123!', username: 'audit_fixture', displayName: 'Fixture',
      birthDate: '1995-06-15', locale: 'en', termsVersion: '2026-11-07', privacyVersion: '2026-11-07', acceptTerms: true, acceptPrivacy: true };
    for (let index = 0; index < 5; index++) {
      await request(app.getHttpServer()).post('/api/v1/auth/mobile/register').send(body).expect(201);
    }
    await request(app.getHttpServer()).post('/api/v1/auth/mobile/register').send(body).expect(429);
    expect(register).toHaveBeenCalledTimes(5);
  });

  it('only reflects an exact configured browser origin in CORS', async () => {
    const allowed = await request(app.getHttpServer()).get('/api/v1/health/live').set('Origin', 'http://localhost:3000').expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const denied = await request(app.getHttpServer()).get('/api/v1/health/live').set('Origin', 'http://localhost:3000.attacker.invalid').expect(200);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', 'http://localhost:3000.attacker.invalid')
      .send({ email: 'fixture@example.invalid', password: 'LocalFixtureOnly123!' }).expect(403);
    expect(login).not.toHaveBeenCalled();
  });
});
