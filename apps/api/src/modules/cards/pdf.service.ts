import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { renderPrintDocument } from '@kode/card-template';
import { loadEmbeddedFonts } from '@kode/card-template/node';
import { RequestStatus } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { absoluteStoragePath } from '../../common/utils/storage.js';
import { currentPhoto } from '../requests/photo.repository.js';
import { themeForRequest } from './theme.service.js';

/// How many cards one download may hold. A print run larger than this is split, so one click can
/// never tie up Gotenberg for minutes.
export const MAX_CARDS_PER_PDF = 50;

const POINTS_PER_MM = 72 / 25.4;
const PAGE_WIDTH_MM = 56;
const PAGE_HEIGHT_MM = 87.6;
const SIZE_TOLERANCE_MM = 0.5;
/// The photo box is 47 x 50 mm, which is 1110 x 1181 pixels at 600 DPI: twice what print needs.
/// Stored originals keep their full size (up to 25 MB), so each one is scaled down to this before
/// it goes into the print document. Without it, 50 large photos made a single PDF request hold
/// hundreds of megabytes of base64 text, enough to run the API out of memory.
const PRINT_PHOTO_MAX = { width: 1110, height: 1181 };

async function printPhotoBase64(storageKey: string): Promise<string> {
  const original = await readFile(absoluteStoragePath(storageKey));
  const scaled = await sharp(original)
    .resize({ ...PRINT_PHOTO_MAX, fit: 'outside', withoutEnlargement: true })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return scaled.toString('base64');
}

/// Builds the print-ready PDF for one or more cards, on demand.
///
/// Nothing is stored: the database keeps the employee's data, and the card file is made fresh
/// each time IT asks for it (addendum v2, section 7). The pages are drawn by the same card
/// template the portal preview uses, so what was approved is what prints.
export async function buildCardPdf(ids: readonly number[]): Promise<{ pdf: Buffer; cardCount: number }> {
  if (!ids.length) throw new AppError('NO_CARDS_SELECTED', 'Select at least one card to print.');
  if (ids.length > MAX_CARDS_PER_PDF) throw new AppError('TOO_MANY_CARDS', `A single PDF can hold up to ${MAX_CARDS_PER_PDF} cards.`);

  const requests = await prisma.cardRequest.findMany({
    where: { id: { in: [...ids] }, status: { in: [RequestStatus.READY_TO_PRINT, RequestStatus.PRINTED] } },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });
  if (requests.length !== new Set(ids).size) throw new AppError('CARD_NOT_PRINTABLE', 'One of the selected cards is not ready to print.');

  const cards = await Promise.all(requests.map(async (request) => {
    const photoAsset = await currentPhoto(request.id);
    if (!photoAsset) throw new AppError('PHOTO_REQUIRED', `${request.firstName} ${request.lastName} has no staff photo.`);
    const photo = await printPhotoBase64(photoAsset.storageKey);
    return {
      data: {
        firstName: request.firstName,
        lastName: request.lastName,
        jobTitle: request.jobTitle,
        employeeId: request.employeeId,
        // Every stored photo is re-encoded to JPEG when it is uploaded.
        photoUrl: `data:image/jpeg;base64,${photo}`,
      },
      theme: await themeForRequest(request),
    };
  }));

  const html = renderPrintDocument(cards, await loadEmbeddedFonts());
  const pdf = await convertWithGotenberg(html);
  await assertPrintable(pdf, cards.length);
  return { pdf, cardCount: cards.length };
}

/// Gotenberg runs headless Chromium, which is what turns the card's SVG into vector PDF pages.
async function convertWithGotenberg(html: string): Promise<Buffer> {
  const form = new FormData();
  form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
  form.append('paperWidth', `${PAGE_WIDTH_MM / 25.4}in`);
  form.append('paperHeight', `${PAGE_HEIGHT_MM / 25.4}in`);
  form.append('marginTop', '0');
  form.append('marginBottom', '0');
  form.append('marginLeft', '0');
  form.append('marginRight', '0');
  form.append('printBackground', 'true');
  form.append('preferCssPageSize', 'true');
  // The document sets window.__CARD_READY once the fonts and photos have painted.
  form.append('waitForExpression', 'window.__CARD_READY === true');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.CARD_PDF_TIMEOUT_MS);
  try {
    const response = await fetch(`${env.GOTENBERG_URL.replace(/\/$/, '')}/forms/chromium/convert/html`, { method: 'POST', body: form, signal: controller.signal });
    if (!response.ok) throw new AppError('CARD_PDF_FAILED', 'The card file could not be produced. Try again, or tell the Admin if it keeps failing.');
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('CARD_PDF_FAILED', 'The card renderer did not answer. Try again, or tell the Admin if it keeps failing.');
  } finally {
    clearTimeout(timeout);
  }
}

/// The same checks the old upload endpoint made, kept so a bad render never reaches the printer.
async function assertPrintable(pdf: Buffer, cardCount: number): Promise<void> {
  let document: PDFDocument;
  try { document = await PDFDocument.load(pdf, { updateMetadata: false }); }
  catch { throw new AppError('CARD_PDF_FAILED', 'The produced card file could not be read.'); }
  if (document.getPageCount() !== cardCount * 2) throw new AppError('CARD_PDF_FAILED', 'The produced card file does not have a front and a back for every card.');
  for (const page of document.getPages()) {
    const size = page.getSize();
    if (Math.abs(size.width - PAGE_WIDTH_MM * POINTS_PER_MM) > SIZE_TOLERANCE_MM * POINTS_PER_MM
      || Math.abs(size.height - PAGE_HEIGHT_MM * POINTS_PER_MM) > SIZE_TOLERANCE_MM * POINTS_PER_MM) {
      throw new AppError('CARD_PDF_FAILED', 'The produced card file is not the size of a staff card.');
    }
  }
}
