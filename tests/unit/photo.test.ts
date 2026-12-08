import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { MIN_PHOTO_WIDTH, normalizeStaffPhoto } from '../../apps/api/src/modules/requests/photo.processor.js';

const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#556677' } }).png().toBuffer();
const jpeg = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#556677' } }).jpeg().toBuffer();
const webp = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#556677' } }).webp().toBuffer();

/// The owner asked on 24 November 2026 for every photo to be accepted, with the card doing the
/// cropping. These are the shapes and sizes that used to be turned away.
test('any shape or size of photo is accepted, whatever the file is called', async () => {
  for (const [label, buffer] of [
    ['a small picture, well below print size', await png(200, 150)],
    ['a square one', await png(900, 900)],
    ['a wide one', await png(1600, 400)],
    ['a tall one', await png(600, 1800)],
    ['one pixel', await png(1, 1)],
  ] as const) {
    const result = await normalizeStaffPhoto(buffer);
    assert.equal(result.mime, 'image/jpeg', `${label} is accepted and re-encoded`);
  }

  // The name and the type the browser claims are ignored: only the bytes decide.
  const mislabelled = await normalizeStaffPhoto(await png(600, 640));
  assert.equal(mislabelled.width, 600, 'a PNG named .jpg is accepted');
  assert.equal((await normalizeStaffPhoto(await jpeg(800, 850))).width, 800);
  assert.equal((await normalizeStaffPhoto(await webp(800, 850))).width, 800, 'WebP is accepted too');
});

test('a photo below print size is accepted but flagged, so the interface can warn', async () => {
  const small = await normalizeStaffPhoto(await png(300, 320));
  assert.equal(small.belowPrintSize, true);
  const big = await normalizeStaffPhoto(await png(1668, 1773));
  assert.equal(big.belowPrintSize, false);
  const edge = await normalizeStaffPhoto(await png(MIN_PHOTO_WIDTH - 1, 2000));
  assert.equal(edge.belowPrintSize, true, 'one pixel narrow still counts as below print size');
});

test('an accepted photo keeps its full resolution for printing', async () => {
  const normalized = await normalizeStaffPhoto(await png(1668, 1773));
  const metadata = await sharp(normalized.buffer).metadata();
  assert.equal(metadata.format, 'jpeg');
  assert.equal(metadata.width, 1668, 'the photo must not be shrunk');
  assert.equal(metadata.height, 1773);
  assert.equal(normalized.digest.length, 64);
  assert.equal(normalized.bytes, normalized.buffer.length);
});

/// What is still refused, and why. These are about the server's safety, not the picture's quality.
test('a file that is not an image is still refused, whatever it claims to be', async () => {
  const html = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
  await assert.rejects(normalizeStaffPhoto(html), { code: 'PHOTO_TYPE_INVALID' },
    'a disguised file must not be stored and served back as a photo');

  const pdf = Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\nrest of the file', 'latin1');
  await assert.rejects(normalizeStaffPhoto(pdf), { code: 'PHOTO_TYPE_INVALID' });

  await assert.rejects(normalizeStaffPhoto(Buffer.alloc(0)), { code: 'PHOTO_EMPTY' });
});

test('transparency is flattened to white, not printed as black', async () => {
  const transparent = await sharp({ create: { width: 800, height: 850, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const result = await normalizeStaffPhoto(transparent);
  const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0]! > 250 && data[1]! > 250 && data[2]! > 250, `a transparent area becomes white, got ${data[0]},${data[1]},${data[2]}`);
});
