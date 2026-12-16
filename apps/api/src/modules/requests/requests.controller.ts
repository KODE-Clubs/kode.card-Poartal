/**
 * REQUESTS CONTROLLER — reads the HTTP call, validates it, calls the service, sends the answer.
 *
 * Pattern for every handler:
 *   1. parse  `req.params` / `req.query` / `req.body` with a schema from requests.validation.ts
 *             (a bad value throws a ZodError → 400 with a message per field)
 *   2. call   the matching function in requests.service.ts
 *   3. send   with sendOk / sendCreated from common/responses/success-response.ts
 */
import type { Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendCreated, sendOk } from '../../common/responses/success-response.js';
import { absoluteStoragePath } from '../../common/utils/storage.js';
import { requestsService, returnTargetStatus } from './requests.service.js';
import type { Status } from './state-machine.js';
import {
  actionSchema, createCardRequestSchema, idParamSchema, jobTitlesQuerySchema,
  photoQuerySchema, printFileSchema, submitRequestSchema, updateCardRequestSchema,
} from './requests.validation.js';

/** Sends a PDF the browser should save rather than display. */
function sendPdf(res: Response, pdf: Buffer, filename: string) {
  res.type('application/pdf')
    .setHeader('Cache-Control', 'private, no-store')
    .setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    .send(pdf);
}

/** Builds a handler for one stage action (Approve, Send, Return, Print). */
function stageAction(target: Status | 'RETURN', needsReason: boolean, message: (id: number) => string) {
  return async (req: Request, res: Response) => {
    const id = idParamSchema.parse(req.params.id);
    const input = actionSchema.parse(req.body);
    // A Return names where it goes back to; every other action has a fixed target.
    const to = target === 'RETURN' ? returnTargetStatus(input.returnTo) : target;
    const item = await requestsService.runAction(req.user!, id, to, input, needsReason, req.id);
    sendOk(res, { item }, message(id));
  };
}

export const requestsController = {
  async cardTheme(_req: Request, res: Response) {
    sendOk(res, await requestsService.cardTheme());
  },

  async options(_req: Request, res: Response) {
    sendOk(res, { hrMayEdit: await requestsService.hrMayEdit(), itMayEdit: await requestsService.itMayEdit() });
  },

  async list(req: Request, res: Response) {
    sendOk(res, { items: await requestsService.listForUser(req.user!) });
  },

  async departments(req: Request, res: Response) {
    sendOk(res, { items: await requestsService.activeDepartments(req.user!) });
  },

  async jobTitles(req: Request, res: Response) {
    const { departmentId } = jobTitlesQuerySchema.parse(req.query);
    sendOk(res, { items: await requestsService.activeJobTitles(departmentId) });
  },

  async create(req: Request, res: Response) {
    const input = createCardRequestSchema.parse(req.body);
    const item = await requestsService.create(req.user!, input);
    sendCreated(res, { item }, `Draft request #${item.id} created for ${item.employeeId}.`);
  },

  async coordinatorEdit(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    const input = updateCardRequestSchema.parse(req.body);
    const item = await requestsService.coordinatorEdit(req.user!, id, input, req.id);
    sendOk(res, { item }, `Request #${id} updated.`);
  },

  async hrEdit(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    const input = updateCardRequestSchema.parse(req.body);
    const item = await requestsService.hrEdit(req.user!, id, input, req.id);
    sendOk(res, { item }, `Request #${id} corrected.`);
  },

  async itEdit(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    const input = updateCardRequestSchema.parse(req.body);
    const item = await requestsService.itEdit(req.user!, id, input, req.id);
    sendOk(res, { item }, `Request #${id} corrected.`);
  },

  async detail(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    sendOk(res, { item: await requestsService.detail(req.user!, id) });
  },

  async uploadPhoto(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    const result = await requestsService.uploadPhoto(req.user!, id, req.file?.buffer, req.id);
    sendOk(res, result, result.photo.belowPrintSize
      ? 'Photo uploaded, but it is smaller than print size and may look blurry on the card.'
      : 'Photo uploaded.');
  },

  /** Streams a stored photo. `kind=original` gives Marketing the untouched file; `download=1` saves it. */
  async downloadPhoto(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    const query = photoQuerySchema.parse(req.query);
    const { photo, employeeId } = await requestsService.photoForDownload(req.user!, id, query);
    res.type('image/jpeg').setHeader('Cache-Control', 'private, no-store');
    if (query.download) res.setHeader('Content-Disposition', `attachment; filename="${employeeId}-${photo.kind.toLowerCase()}.jpg"`);
    // sendFile reports a missing file through its callback, not by throwing, so wrap it in a promise
    // and let a failure reach the error handler. A file the database knows about but the disk does
    // not have is a 404 for the reader, not a 500: the row is fine, the file behind it is gone.
    await new Promise<void>((resolve, reject) => res.sendFile(absoluteStoragePath(photo.storageKey), (error) => {
      if (!error) return resolve();
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      reject(missing ? new AppError('PHOTO_NOT_FOUND', 'The photo file for this request is missing from storage.') : error);
    }));
  },

  /** One card's PDF, built on demand. */
  async printOne(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    const { pdf } = await requestsService.buildPdf([id]);
    sendPdf(res, pdf, `card-${id}.pdf`);
  },

  /** Several cards in one PDF, for a print run. */
  async printFile(req: Request, res: Response) {
    const { ids } = printFileSchema.parse(req.body);
    const { pdf, cardCount } = await requestsService.buildPdf(ids);
    sendPdf(res, pdf, `staff-cards-${cardCount}.pdf`);
  },

  async submit(req: Request, res: Response) {
    const { version } = submitRequestSchema.parse(req.body);
    const id = idParamSchema.parse(req.params.id);
    const item = await requestsService.submit(req.user!, id, version, req.id);
    sendOk(res, { item }, `Request #${id} submitted to HR.`);
  },

  hrApprove: stageAction('PENDING_MARKETING', false, (id) => `Request #${id} approved and sent to Marketing.`),
  hrReturn: stageAction('RETURN', true, (id) => `Request #${id} returned.`),
  /** Retouching is optional: with no edited photo, the coordinator's own photo goes through. */
  marketingSend: stageAction('READY_TO_PRINT', false, (id) => `Request #${id} sent to IT for printing.`),
  marketingReturn: stageAction('RETURN', true, (id) => `Request #${id} returned.`),
  markPrinted: stageAction('PRINTED', false, (id) => `Request #${id} marked as printed.`),
  /** IT sends a card back instead of printing one that would be thrown away. */
  itReturn: stageAction('RETURN', true, (id) => `Request #${id} returned.`),
  adminReturn: stageAction('RETURN', true, (id) => `Request #${id} returned.`),
};
