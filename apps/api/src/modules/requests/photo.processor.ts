import { createHash } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';

/// The printed photo area is 47 x 50 mm. At 300 DPI that is 556 x 591 pixels, which is the size a
/// photo needs to print sharply (architecture 6.4).
///
/// This is advice now, not a rule. The portal used to refuse anything smaller, and anything not
/// already cropped to 47:50, which meant ordinary phone and webcam pictures were turned away. The
/// owner asked on 24 November 2026 for every photo to be accepted and for the card to do the
/// cropping, exactly as the generator page does. These numbers are still reported with the stored
/// photo so the interface can say when a picture will look soft in print.
export const MIN_PHOTO_WIDTH = 556;
export const MIN_PHOTO_HEIGHT = 591;
export const PHOTO_RATIO = 47 / 50;

/// Decoding guard. A deliberately crafted image can claim an enormous canvas and exhaust memory
/// before a single pixel is read, so there is still a ceiling; it is simply a generous one, well
/// above any real camera (100 megapixels).
const MAX_INPUT_PIXELS = 100_000_000;

export type NormalizedPhoto = {
  buffer: Buffer; mime: 'image/jpeg'; width: number; height: number; bytes: number; digest: string;
  /// True when the picture is smaller than the print target, so it will look soft on the card.
  belowPrintSize: boolean;
};

/// Checks a staff photo and re-encodes it without shrinking it.
///
/// It takes only the bytes. The file's name and the type the browser declared used to be checked
/// against each other and are now ignored, because both are trivially wrong on an ordinary photo
/// and neither proves anything: the signature does.
///
/// Re-encoding strips EXIF (including GPS), applies the camera's rotation and removes anything
/// hidden inside the file. The pixel size is kept, so Marketing can download a print-quality
/// original and the card is always rendered from the full-resolution file.
///
/// Two checks remain, and both are about safety rather than taste:
///
/// - the file must really be a JPEG, PNG or WebP, proven by its first bytes, not by its name. A
///   file's extension and the type the browser claims are both trivially faked; the signature is
///   not. Without this, anything at all could be uploaded and later served back from the portal.
/// - there is an upper bound on the file size and on the number of pixels, so one upload cannot
///   exhaust the server's memory.
///
/// Everything else is accepted. A small picture, a square one, a wide one: the card crops it to
/// its 47:50 area, anchored to the top, which is what `card-svg.ts` does and what the generator
/// page has always done.
export async function normalizeStaffPhoto(buffer: Buffer): Promise<NormalizedPhoto> {
  if (!buffer.length) throw new AppError('PHOTO_EMPTY', 'That file is empty. Choose a photo.');
  if (buffer.length > env.MAX_UPLOAD_BYTES) {
    throw new AppError('PHOTO_SIZE_INVALID', `Photo must be no larger than ${Math.round(env.MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`);
  }
  if (!looksLikeImage(buffer)) {
    throw new AppError('PHOTO_TYPE_INVALID', 'That file is not a JPG, PNG or WebP image. Choose a photo.');
  }

  let source: Metadata;
  try { source = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata(); }
  catch { throw new AppError('PHOTO_DECODE_FAILED', 'The selected image could not be decoded. Try saving it again as a JPG.'); }

  // A camera can record the picture sideways and add a rotation flag; measure what the viewer sees.
  const rotated = typeof source.orientation === 'number' && source.orientation >= 5;
  const width = (rotated ? source.height : source.width) ?? 0;
  const height = (rotated ? source.width : source.height) ?? 0;
  if (!width || !height) throw new AppError('PHOTO_DECODE_FAILED', 'The selected image has no readable size.');

  const output = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    // A PNG or WebP can carry transparency, which prints as black. White stands in for it, which
    // is what the card's empty photo box uses too.
    .flatten({ background: '#FFFFFF' })
    .jpeg({ quality: 95, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer();
  const finalMeta = await sharp(output).metadata();
  const finalWidth = finalMeta.width ?? width;
  const finalHeight = finalMeta.height ?? height;
  return {
    buffer: output,
    mime: 'image/jpeg',
    width: finalWidth,
    height: finalHeight,
    bytes: output.length,
    digest: createHash('sha256').update(output).digest('hex'),
    belowPrintSize: finalWidth < MIN_PHOTO_WIDTH || finalHeight < MIN_PHOTO_HEIGHT,
  };
}

/// JPEG, PNG or WebP, by the bytes at the start of the file.
function looksLikeImage(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp = buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
  return isPng || isJpeg || isWebp;
}
