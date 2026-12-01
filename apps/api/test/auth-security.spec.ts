import 'reflect-metadata';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../src/auth/auth.service';
import { MailService } from '../src/auth/mail.service';
import { parseEnvironment } from '../src/config';
import { DatabaseService } from '../src/database.service';

const userId = '11111111-1111-4111-8111-111111111111';
const otherUserId = '11111111-1111-4111-8111-111111111112';
const sessionId = '22222222-2222-4222-8222-222222222222';
const familyId = '33333333-3333-4333-8333-333333333333';

function fixture() {
  const config = parseEnvironment({
    NODE_ENV: 'test', DATABASE_URL: 'postgresql://fixture:fixture@localhost/test',
    REDIS_URL: 'redis://localhost:6379', JWT_SECRET: randomBytes(48).toString('hex'),
  });
  const jwt = new JwtService();
  const session = {
    id: sessionId, userId, familyId, revokedAt: null as Date | null,
    expiresAt: new Date(Date.now() + 60_000),
    user: { status: 'ACTIVE', roles: [{ role: { name: 'USER', permissions: ['profile:own'] } }] },
  };
  const database = { session: { findUnique: vi.fn().mockResolvedValue(session) } };
  const auth = new AuthService(database as unknown as DatabaseService, jwt, config, {} as MailService);
  const sign = (payload: Record<string, unknown> = {}, options: Record<string, unknown> = {}) => jwt.signAsync({ sid: sessionId, ...payload }, {
    secret: config.jwtSecret, algorithm: 'HS256', subject: userId,
    issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: 900, ...options,
  });
  return { config, jwt, session, database, auth, sign };
}

describe('cryptographic and live-session authentication boundaries', () => {
  it('derives current permissions from the database even when signed JWT claims assert administrator rights', async () => {
    const { auth, sign } = fixture();
    const actor = await auth.authenticate(await sign({ roles: ['SUPER_ADMIN'], permissions: ['role:manage'] }));
    expect(actor).toEqual({ userId, sessionId, familyId, roles: ['USER'], permissions: ['profile:own'] });
  });

  it('rejects a token whose signature has been tampered with before consulting any session', async () => {
    const { auth, sign, database } = fixture();
    const value = await sign();
    const parts = value.split('.');
    parts[1] = Buffer.from(JSON.stringify({ sub: otherUserId, sid: sessionId })).toString('base64url');
    await expect(auth.authenticate(parts.join('.'))).rejects.toMatchObject({ status: 401 });
    expect(database.session.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'algorithm', options: { algorithm: 'HS384' } },
    { name: 'issuer', options: { issuer: 'untrusted-issuer' } },
    { name: 'audience', options: { audience: 'untrusted-audience' } },
    { name: 'expiry', options: { expiresIn: -1 } },
    { name: 'not-before time', options: { notBefore: 60 } },
    { name: 'signature key', options: { secret: randomBytes(48).toString('hex') } },
  ])('rejects an invalid $name before consulting a session', async ({ options }) => {
    const { auth, sign, database } = fixture();
    await expect(auth.authenticate(await sign({}, options))).rejects.toMatchObject({ status: 401 });
    expect(database.session.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an unsigned algorithm-none token without consulting sessions', async () => {
    const { auth, database } = fixture();
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: userId, sid: sessionId })).toString('base64url');
    await expect(auth.authenticate(`${header}.${payload}.`)).rejects.toMatchObject({ status: 401 });
    expect(database.session.findUnique).not.toHaveBeenCalled();
  });

  it.each([{ sid: '../sessions/other' }, { sid: ['not-a-uuid'] }, { sub: undefined }, { sid: null }])('rejects malformed claims rather than forwarding them to the database: %j', async payload => {
    const { auth, jwt, config, database } = fixture();
    // Omit the subject option so a malformed/missing sub is signed as supplied
    // and the real verifier, rather than the token creation helper, rejects it.
    const token = await jwt.signAsync({ sub: userId, sid: sessionId, ...payload }, {
      secret: config.jwtSecret, algorithm: 'HS256', issuer: config.jwtIssuer,
      audience: config.jwtAudience, expiresIn: 900,
    });
    await expect(auth.authenticate(token)).rejects.toMatchObject({ status: 401 });
    expect(database.session.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a valid signed subject/session mismatch', async () => {
    const { auth, sign, session } = fixture();
    session.userId = otherUserId;
    await expect(auth.authenticate(await sign())).rejects.toMatchObject({ status: 401 });
  });

  it.each(['missing', 'revoked', 'expired', 'suspended'] as const)('rejects a cryptographically valid token after its live state becomes %s', async state => {
    const { auth, sign, session, database } = fixture();
    const value = await sign();
    if (state === 'missing') database.session.findUnique.mockResolvedValue(null as never);
    if (state === 'revoked') session.revokedAt = new Date();
    if (state === 'expired') session.expiresAt = new Date(Date.now() - 1);
    if (state === 'suspended') session.user.status = 'SUSPENDED';
    await expect(auth.authenticate(value)).rejects.toMatchObject({ status: 401 });
  });
});
