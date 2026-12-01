import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../src/database.service';
import { LiveKitService } from '../src/streams/livekit.service';
import { StreamsService } from '../src/streams/streams.service';

const creatorId = '11111111-1111-4111-8111-111111111111';
const viewerId = '22222222-2222-4222-8222-222222222222';
const streamId = '33333333-3333-4333-8333-333333333333';

function fixture(block: { blockerId: string; blockedId: string } | null = null) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    user: { findFirst: vi.fn().mockResolvedValue({ id: viewerId }) },
    liveStream: { findUnique: vi.fn().mockResolvedValue({ creatorId, status: 'LIVE', creator: { status: 'ACTIVE' } }) },
    userBlock: { findFirst: vi.fn().mockImplementation(async ({ where }: { where: { OR: { blockerId: string; blockedId: string }[] } }) => {
      return block && where.OR.some(pair => pair.blockerId === block.blockerId && pair.blockedId === block.blockedId) ? { blockerId: block.blockerId } : null;
    }) },
    streamMute: { findFirst: vi.fn().mockResolvedValue(null) },
    liveMessage: { create: vi.fn().mockResolvedValue({ id: 'message', body: 'Hello', createdAt: new Date(), sender: { id: viewerId, profile: { username: 'viewer', displayName: 'Viewer' } } }) },
  };
  const db = { $transaction: vi.fn(async (operation: (client: typeof tx) => unknown) => operation(tx)) };
  return { tx, service: new StreamsService(db as unknown as DatabaseService, {} as LiveKitService) };
}

describe('chat relationship authorization', () => {
  it.each([
    { blockerId: creatorId, blockedId: viewerId },
    { blockerId: viewerId, blockedId: creatorId },
  ])('refuses a chat insert for the blocked relationship $blockerId -> $blockedId', async block => {
    const { service, tx } = fixture(block);
    await expect(service.sendMessage(streamId, viewerId, 'Hello')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.liveMessage.create).not.toHaveBeenCalled();
  });

  it('preserves ordinary authenticated chat and binds the relationship to the actual stream creator', async () => {
    const { service, tx } = fixture();
    expect(await service.sendMessage(streamId, viewerId, 'Hello')).toMatchObject({ body: 'Hello', sender: { id: viewerId } });
    expect(tx.userBlock.findFirst).toHaveBeenCalledWith({
      where: { OR: [{ blockerId: viewerId, blockedId: creatorId }, { blockerId: creatorId, blockedId: viewerId }] },
      select: { blockerId: true },
    });
    expect(tx.userBlock.findFirst.mock.invocationCallOrder[0]).toBeLessThan(tx.liveMessage.create.mock.invocationCallOrder[0]!);
    expect(tx.liveMessage.create).toHaveBeenCalledWith(expect.objectContaining({ data: { streamId, senderId: viewerId, body: 'Hello' } }));
  });

  it('keeps a broadcaster able to send in their own stream without a self relationship', async () => {
    const { service, tx } = fixture();
    await service.sendMessage(streamId, creatorId, 'Hello');
    expect(tx.userBlock.findFirst).not.toHaveBeenCalled();
    expect(tx.liveMessage.create).toHaveBeenCalledWith(expect.objectContaining({ data: { streamId, senderId: creatorId, body: 'Hello' } }));
  });
});

function publicFixture(initialStatus = 'TERMINATED') {
  const state = { status: initialStatus };
  const current = () => ({
    id: streamId, creatorId, title: 'Moderated title', category: 'chat',
    status: state.status, livekitRoom: 'test-room', createdAt: new Date(), startedAt: new Date(), endedAt: new Date(),
    creator: { id: creatorId, status: 'ACTIVE', profile: { username: 'host', displayName: 'Host' } },
  });
  const db = {
    liveStream: { findFirst: vi.fn().mockImplementation(async () => current()), findUniqueOrThrow: vi.fn().mockImplementation(async () => current()) },
    liveMessage: { findMany: vi.fn().mockResolvedValue([{ id: 'message', body: 'Moderated chat', createdAt: new Date(), sender: { id: viewerId, profile: { username: 'viewer', displayName: 'Viewer' } } }]) },
  };
  const media = {
    rooms: vi.fn().mockResolvedValue(new Set(['test-room'])),
    presence: vi.fn().mockResolvedValue({ viewerCount: 1, publisherConnected: true, publisherHasTracks: true }),
  };
  return { state, db, media, service: new StreamsService(db as unknown as DatabaseService, media as unknown as LiveKitService) };
}

describe('public moderation boundary', () => {
  it('does not return terminated stream metadata to a known-UUID request', async () => {
    const { service, media } = publicFixture();
    await expect(service.get(streamId)).rejects.toBeInstanceOf(NotFoundException);
    expect(media.rooms).not.toHaveBeenCalled();
  });

  it('does not return terminated chat history to a known-UUID request', async () => {
    const { service, db } = publicFixture();
    await expect(service.messages(streamId)).rejects.toBeInstanceOf(NotFoundException);
    expect(db.liveMessage.findMany).not.toHaveBeenCalled();
  });

  it('preserves ordinary ended broadcasts and their public chat history', async () => {
    const { service } = publicFixture('ENDED');
    expect(await service.get(streamId)).toMatchObject({ status: 'ENDED', title: 'Moderated title' });
    expect((await service.messages(streamId)).items).toHaveLength(1);
  });

  it('withholds a public snapshot when termination commits during provider I/O', async () => {
    const { service, state, media } = publicFixture('LIVE');
    media.presence.mockImplementation(async () => {
      state.status = 'TERMINATED';
      return { viewerCount: 1, publisherConnected: true, publisherHasTracks: true };
    });
    await expect(service.get(streamId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not let a failed media lookup return a pre-moderation fallback', async () => {
    const { service, state, media } = publicFixture('LIVE');
    media.rooms.mockImplementation(async () => { state.status = 'TERMINATED'; throw new Error('Media provider unavailable.'); });
    await expect(service.get(streamId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('scopes the chat statement itself to non-terminated active-creator streams', async () => {
    const { service, db } = publicFixture('LIVE');
    await service.messages(streamId);
    expect(db.liveMessage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ streamId, stream: { status: { not: 'TERMINATED' }, creator: { status: 'ACTIVE' } } }),
    }));
  });
});
