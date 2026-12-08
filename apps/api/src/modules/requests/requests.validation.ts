/**
 * REQUESTS VALIDATION — what the card-request screens may send.
 *
 * The card fields themselves (staff ID, names, department, job title, staff level) are defined
 * once in @kode/shared, because the browser checks the same rules before it sends anything. That
 * is where the "Staff ID must be numbers only" rule lives. This file re-exports those schemas and
 * adds the ones only the API needs: URL ids, query strings and the print-file selection.
 */
import { z } from 'zod';
import { actionSchema, createCardRequestSchema, submitRequestSchema, updateCardRequestSchema } from '@kode/shared';
import { MAX_CARDS_PER_PDF } from '../cards/pdf.service.js';

export { actionSchema, createCardRequestSchema, submitRequestSchema, updateCardRequestSchema };

/** `:id` in the URL: a positive whole number. */
export const idParamSchema = z.coerce.number({ error: 'The request id in the address must be a number.' })
  .int('The request id in the address must be a whole number.')
  .positive('The request id in the address must be a positive number.');

/** GET /job-titles?departmentId=3 */
export const jobTitlesQuerySchema = z.object({
  departmentId: z.coerce.number({ error: 'Choose a department first.' }).int().positive('Choose a department first.'),
});

/** GET /:id/photo?kind=original&download=1 */
export const photoQuerySchema = z.object({
  kind: z.enum(['current', 'original', 'edited']).default('current'),
  // z.coerce.boolean() read "download=0" as true (any non-empty text is truthy), so it is spelled out.
  download: z.enum(['1', 'true', '0', 'false']).optional().transform((value) => value === '1' || value === 'true'),
});

/** POST /print-file — the cards IT picked for one PDF. */
export const printFileSchema = z.object({
  ids: z.array(z.number().int().positive())
    .min(1, 'Select at least one card to print.')
    .max(MAX_CARDS_PER_PDF, `A single PDF can hold up to ${MAX_CARDS_PER_PDF} cards.`),
}).strict();
