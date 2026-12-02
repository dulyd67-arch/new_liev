import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareAvatar, prepareCover } from '../src/lib/profiles';

const pngFile = () => new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'photo.png', { type: 'image/png' });
const jpegUrl = (bytes = 24) => {
  const image = new Uint8Array(bytes);
  image.set([0xff, 0xd8, 0xff]);
  return `data:image/jpeg;base64,${Buffer.from(image).toString('base64')}`;
};
const webpUrl = () => `data:image/webp;base64,${Buffer.from('RIFF0000WEBP').toString('base64')}`;

async function withCanvas(
  width: number,
  height: number,
  encode: (type: string, quality: number) => string,
  verify: (state: { canvas: HTMLCanvasElement; draws: unknown[][]; fills: unknown[][]; closed: () => number }) => Promise<void>,
) {
  const descriptors = ['document', 'createImageBitmap'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const draws: unknown[][] = []; const fills: unknown[][] = []; let closed = 0;
  const context = {
    drawImage: (...args: unknown[]) => { draws.push(args); },
    fillRect: (...args: unknown[]) => { fills.push(args); },
  };
  const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: encode } as unknown as HTMLCanvasElement;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => ({ width, height, close: () => { closed++; } }) });
  try { await verify({ canvas, draws, fills, closed: () => closed }); }
  finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test('cover preparation makes a centered 3:1 crop and stays within the data URL budget', async () => {
  const oversized = jpegUrl(37_000);
  const compact = jpegUrl(30_000);
  const qualities: number[] = [];
  await withCanvas(1600, 1200, (type, quality) => {
    qualities.push(quality);
    return type === 'image/jpeg' && quality <= .02 ? compact : oversized;
  }, async ({ canvas, draws, fills, closed }) => {
    const result = await prepareCover(pngFile());
    assert.equal(result, compact);
    assert.ok(result.length <= 48 * 1024);
    assert.equal(canvas.width, 1200); assert.equal(canvas.height, 400);
    assert.deepEqual(draws[0].slice(1), [0, (1200 - 1600 / 3) / 2, 1600, 1600 / 3, 0, 0, 1200, 400]);
    assert.deepEqual(fills, [[0, 0, 1200, 400]]);
    assert.ok(qualities.includes(.02), 'detailed covers use lower JPEG quality when needed');
    assert.equal(closed(), 1);
  });
});

test('wide covers crop evenly on both sides', async () => {
  await withCanvas(2400, 400, () => webpUrl(), async ({ draws, closed }) => {
    await prepareCover(pngFile());
    assert.deepEqual(draws[0].slice(1), [600, 0, 1200, 400, 0, 0, 1200, 400]);
    assert.equal(closed(), 1);
  });
});

test('avatar preparation preserves its existing dimensions and uncropped drawing', async () => {
  await withCanvas(1600, 800, () => webpUrl(), async ({ canvas, draws, closed }) => {
    assert.equal(await prepareAvatar(pngFile()), webpUrl());
    assert.equal(canvas.width, 256); assert.equal(canvas.height, 128);
    assert.deepEqual(draws[0].slice(1), [0, 0, 256, 128]);
    assert.equal(closed(), 1);
  });
});

test('cover validation rejects forged types and large sources before decoding', async () => {
  await assert.rejects(prepareCover(new File(['<svg/>'], 'photo.svg', { type: 'image/svg+xml' })), /COVER_TYPE/);
  await assert.rejects(prepareCover(new File(['not a PNG'], 'photo.png', { type: 'image/png' })), /COVER_TYPE/);
  await assert.rejects(prepareCover(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })), /COVER_SIZE/);
});

test('cover preparation releases decoded pixels after size and encoder failures', async () => {
  await withCanvas(10000, 5000, () => webpUrl(), async ({ closed, draws }) => {
    await assert.rejects(prepareCover(pngFile()), /COVER_SIZE/);
    assert.equal(draws.length, 0); assert.equal(closed(), 1);
  });
  await withCanvas(1200, 400, () => jpegUrl(50_000), async ({ closed }) => {
    await assert.rejects(prepareCover(pngFile()), /COVER_SIZE/);
    assert.equal(closed(), 1);
  });
  await withCanvas(1200, 400, () => { throw new Error('encoder failed'); }, async ({ closed }) => {
    await assert.rejects(prepareCover(pngFile()), /COVER_DECODE/);
    assert.equal(closed(), 1);
  });
});
