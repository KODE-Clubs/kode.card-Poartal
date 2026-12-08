/**
 * SUCCESS RESPONSES — the one way every successful JSON answer leaves the API.
 *
 * Every success looks like this:
 *
 *   {
 *     "success": true,
 *     "message": "Request #12 submitted to HR.",   // a sentence the screen may show as-is
 *     ...data                                        // the payload, e.g. { "item": {...} } or { "items": [...] }
 *   }
 *
 * The payload keys (`item`, `items`, `user`, `settings`, …) sit at the top level, next to
 * `success` and `message`, rather than inside a `data` wrapper. That keeps every screen and test
 * that already reads `body.item` working unchanged, while still giving every answer the same
 * `success` flag the front end can check.
 *
 * Downloads (PDFs, photos) are files, not JSON, so they do not go through here.
 */
import type { Response } from 'express';

/** Default sentences, used when a controller does not pass its own message. */
export const SUCCESS_MESSAGES = {
  OK: 'Done.',
  CREATED: 'Created successfully.',
  UPDATED: 'Saved successfully.',
  FETCHED: 'Loaded successfully.',
  SIGNED_IN: 'Signed in successfully.',
  SIGNED_OUT: 'Signed out.',
  PASSWORD_CHANGED: 'Your password has been changed.',
} as const;

export type SuccessBody<T extends object> = { success: true; message: string } & T;

/** 200 OK with a payload. */
export function sendOk<T extends object>(res: Response, data: T, message: string = SUCCESS_MESSAGES.OK): void {
  const body: SuccessBody<T> = { success: true, message, ...data };
  res.status(200).json(body);
}

/** 201 Created — use after a new record has been written. */
export function sendCreated<T extends object>(res: Response, data: T, message: string = SUCCESS_MESSAGES.CREATED): void {
  const body: SuccessBody<T> = { success: true, message, ...data };
  res.status(201).json(body);
}

/** 204 No Content — the action worked and there is nothing to send back (for example sign-out). */
export function sendNoContent(res: Response): void {
  res.status(204).end();
}
