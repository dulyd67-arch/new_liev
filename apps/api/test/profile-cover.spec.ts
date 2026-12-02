import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../src/database.service';
import { UpdateProfileDto } from '../src/users/users.dto';
import { UsersService } from '../src/users/users.service';
import { MAX_COVER_BYTES, parseProfileCover, publicCoverUrl, storedProfileCover } from '../src/users/cover';

const actor = '00000000-0000-4000-8000-000000000123';
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC2cAAAAASUVORK5CYII=';
function fixture() {
  const database = {
    user: { findFirst: vi.fn().mockResolvedValue({ id: actor, profile: { username: 'star', coverKey: png } }) },
    userProfile: { findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]), update: vi.fn().mockResolvedValue({}) },
    adminAuditLog: { create: vi.fn().mockResolvedValue({}) },
    $queryRaw: vi.fn().mockResolvedValue([{ id: actor }]),
    $transaction: vi.fn(),
  };
  database.$transaction.mockImplementation(async (operation: (tx: typeof database) => Promise<unknown>) => operation(database));
  return { database, service: new UsersService(database as unknown as DatabaseService) };
}

describe('bounded cover parsing and storage', () => {
  it('accepts an actual raster and returns a stable, owned versioned URL', () => {
    const image = parseProfileCover(png);
    expect(image.contentType).toBe('image/png');
    expect(image.bytes.equals(Buffer.from(png.split(',')[1]!, 'base64'))).toBe(true);
    expect(publicCoverUrl('star', png)).toBe(`/api/v1/users/star/cover?v=${image.version}`);
    expect(storedProfileCover('https://attacker.invalid/photo.png')).toBeNull();
    expect(publicCoverUrl('star', null)).toBeNull();
  });

  it('bounds cover raster metadata independently of square avatar dimensions', () => {
    const metadata = (width: number, height: number) => {
      const bytes = Buffer.from(png.split(',')[1]!, 'base64');
      bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20);
      return `data:image/png;base64,${bytes.toString('base64')}`;
    };
    expect(() => parseProfileCover(metadata(1200, 400))).not.toThrow();
    expect(() => parseProfileCover(metadata(1600, 600))).not.toThrow();
    for (const [width, height] of [[1601, 400], [1200, 601], [0, 1], [1, 0]]) {
      expect(() => parseProfileCover(metadata(width!, height!))).toThrow();
    }
  });

  it('rejects active documents, format spoofing, noncanonical payloads and oversized bytes', () => {
    for (const value of [
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'https://attacker.invalid/photo.webp',
      png.replace('image/png', 'image/jpeg'), png.replace(/=$/, ''), 'data:image/png;base64,AAAA',
      `data:image/png;base64,${Buffer.alloc(MAX_COVER_BYTES + 1).toString('base64')}`,
    ]) expect(() => parseProfileCover(value)).toThrow();
  });

  it('accepts explicit cover removal but rejects raw storage keys and non-image DTO fields', async () => {
    const errors = (input: unknown) => validate(plainToInstance(UpdateProfileDto, input), { whitelist: true, forbidNonWhitelisted: true });
    expect(await errors({ avatarDataUrl: png, coverDataUrl: png })).toHaveLength(0);
    expect(await errors({ coverDataUrl: null })).toHaveLength(0);
    for (const input of [{ coverDataUrl: 42 }, { coverDataUrl: '' }, { coverDataUrl: '<svg/>' }, { coverKey: png }]) {
      expect((await errors(input)).length).toBeGreaterThan(0);
    }
  });
});

describe('cover ownership and privacy boundaries', () => {
  it('persists both images in one actor-bound transaction and audits field names only', async () => {
    const { database, service } = fixture();
    await service.updateProfile(actor, { avatarDataUrl: png, coverDataUrl: png });
    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(database.userProfile.update).toHaveBeenLastCalledWith({ where: { userId: actor }, data: { avatarKey: png, coverKey: png } });
    expect(database.adminAuditLog.create.mock.calls[0]![0].data.after).toEqual({ changedFields: ['avatarKey', 'coverKey'] });
    expect(JSON.stringify(database.adminAuditLog.create.mock.calls)).not.toContain('base64');
    await service.updateProfile(actor, { coverDataUrl: null });
    expect(database.userProfile.update).toHaveBeenLastCalledWith({ where: { userId: actor }, data: { coverKey: null } });
  });

  it('rejects an invalid second image before writing the valid first image', async () => {
    const { database, service } = fixture();
    await expect(service.updateProfile(actor, { avatarDataUrl: png, coverDataUrl: 'invalid' })).rejects.toMatchObject({ status: 400 });
    expect(database.$transaction).not.toHaveBeenCalled();
    expect(database.userProfile.update).not.toHaveBeenCalled();
  });

  it('returns only the public cover URL and reads cover payloads only for the individual profile', async () => {
    const { database, service } = fixture();
    database.userProfile.findFirst.mockResolvedValue({ username: 'star', displayName: 'Star', bio: null, avatarKey: null, coverKey: png, locale: 'ar', user: { id: actor, _count: { followers: 0, following: 0, streams: 0 } } });
    const result = await service.publicProfile('STAR');
    expect(result.coverKey).toBeNull();
    expect(result.coverUrl).toMatch(/^\/api\/v1\/users\/star\/cover\?v=[a-f0-9]{16}$/);
    expect(JSON.stringify(result)).not.toContain('base64');
    expect(database.userProfile.findFirst.mock.calls[0]![0].select.coverKey).toBe(true);
    await service.search('star');
    expect(database.userProfile.findMany.mock.calls[0]![0].select.coverKey).toBeUndefined();
  });

  it('serves a cover only for an active account and hides missing or invalid stored covers', async () => {
    const { database, service } = fixture();
    database.userProfile.findFirst.mockResolvedValue({ coverKey: png });
    expect((await service.cover('STAR')).contentType).toBe('image/png');
    expect(database.userProfile.findFirst.mock.calls[0]![0].where).toEqual({ username: { equals: 'star', mode: 'insensitive' }, user: { status: 'ACTIVE', deletedAt: null } });
    for (const profile of [null, { coverKey: 'untrusted-key' }]) {
      database.userProfile.findFirst.mockResolvedValue(profile);
      await expect(service.cover('star')).rejects.toMatchObject({ status: 404 });
    }
    await expect(service.cover('../private')).rejects.toMatchObject({ status: 404 });
  });

  it('includes the new private image in owner reads without allowing a deleted account to restore it', async () => {
    const { database, service } = fixture();
    await service.me(actor);
    expect(database.user.findFirst.mock.calls[0]![0].select.profile.select.coverKey).toBe(true);
    database.user.findFirst.mockResolvedValue(null);
    await expect(service.updateProfile(actor, { coverDataUrl: png })).rejects.toMatchObject({ status: 401 });
    expect(database.userProfile.update).not.toHaveBeenCalled();
  });
});
