/**
 * ERROR RESPONSES — the one place every error the API can send is defined.
 *
 * Each entry says three things about an error:
 *   - `status`  the HTTP status code the browser receives,
 *   - `message` the default sentence a person reads (plain English, no jargon),
 *   - the key   a stable, machine-readable code the front end and tests can rely on.
 *
 * A call site may pass a more specific message (for example naming the employee), but it can never
 * invent a code or a status: both come from here, so the same problem always answers the same way.
 *
 * Every error leaves the API in the same shape:
 *
 *   {
 *     "success": false,
 *     "error": {
 *       "code": "VALIDATION_ERROR",
 *       "message": "Some of the details you entered need fixing.",
 *       "details": [ { "field": "employeeId", "message": "Staff ID must contain numbers only (0-9)." } ]
 *     },
 *     "requestId": "6f1c…"   // quote this to support so the log line can be found
 *   }
 */
import type { Response } from 'express';
import type { ZodError } from 'zod';

export const ERROR_CATALOG = {
  // ---- 400 Bad Request: the request itself is wrong, and the person can fix it ----------------
  VALIDATION_ERROR: { status: 400, message: 'Some of the details you entered need fixing.' },
  JOB_TITLE_INVALID: { status: 400, message: 'Choose a job title from the selected department.' },
  DEPARTMENT_INVALID: { status: 400, message: 'Choose an active department.' },
  RELATION_INVALID: { status: 400, message: 'One of the selected related records is not valid.' },
  REASON_REQUIRED: { status: 400, message: 'Please write a reason before returning this request.' },
  PHOTO_FILE_MISSING: { status: 400, message: 'Choose a staff photo to upload.' },
  NO_CARDS_SELECTED: { status: 400, message: 'Select at least one card to print.' },
  TOO_MANY_CARDS: { status: 400, message: 'Too many cards were selected for one PDF.' },
  UPLOAD_INVALID: { status: 400, message: 'The upload was rejected. Choose one photo file and try again.' },
  STORAGE_KEY_INVALID: { status: 400, message: 'The stored file path is not valid.' },
  INVALID_JSON: { status: 400, message: 'The request body is not valid JSON.' },
  CURRENT_PASSWORD_INCORRECT: { status: 400, message: 'Your current password is not correct.' },
  PASSWORD_UNCHANGED: { status: 400, message: 'Choose a new password that is different from the current one.' },

  // ---- 401 Unauthorized: we do not know who you are ---------------------------------------------
  UNAUTHENTICATED: { status: 401, message: 'Please sign in to continue.' },
  LOGIN_FAILED: { status: 401, message: 'Email or password is incorrect.' },
  SESSION_EXPIRED: { status: 401, message: 'Your session has expired. Please sign in again.' },
  INTERNAL_UNAUTHORIZED: { status: 401, message: 'Internal access denied.' },

  // ---- 403 Forbidden: we know who you are, and you may not do this ------------------------------
  FORBIDDEN: { status: 403, message: 'You do not have permission to perform this action.' },
  CSRF_INVALID: { status: 403, message: 'Your secure session token is missing or out of date. Refresh the page and try again.' },
  DEPARTMENT_SCOPE: { status: 403, message: 'Select a department you are allowed to open requests for.' },
  HR_EDIT_DISABLED: { status: 403, message: 'HR editing is switched off. Return the request to its coordinator instead.' },
  IT_EDIT_DISABLED: { status: 403, message: 'The administrator has turned off editing for IT.' },
  PHOTO_FORBIDDEN: { status: 403, message: 'You may not upload a photo for this request.' },
  PASSWORD_CHANGE_REQUIRED: { status: 403, message: 'Choose a new password before you continue.' },

  // ---- 404 Not Found ----------------------------------------------------------------------------
  NOT_FOUND: { status: 404, message: 'The page or API address you asked for does not exist.' },
  RECORD_NOT_FOUND: { status: 404, message: 'The requested record was not found.' },
  REQUEST_NOT_FOUND: { status: 404, message: 'That card request was not found.' },
  PHOTO_NOT_FOUND: { status: 404, message: 'No photo has been uploaded for this request yet.' },
  JOB_TITLE_NOT_FOUND: { status: 404, message: 'Job title not found.' },
  NOTIFICATION_NOT_FOUND: { status: 404, message: 'That email is not in the outbox.' },
  CARD_NOT_PRINTABLE: { status: 404, message: 'One of the selected cards is not ready to print.' },

  // ---- 409 Conflict: the request is fine, but the record is in the wrong state for it ------------
  VERSION_CONFLICT: { status: 409, message: 'Someone else changed this request a moment ago. Refresh and try again.' },
  INVALID_TRANSITION: { status: 409, message: 'This request cannot be moved to that stage from where it is now.' },
  REQUEST_LOCKED: { status: 409, message: 'This request cannot be edited at its current stage.' },
  PHOTO_REQUIRED: { status: 409, message: 'Upload a valid employee photo before submitting.' },
  PHOTO_STAGE_INVALID: { status: 409, message: 'This request is not waiting for Marketing.' },
  DUPLICATE_RECORD: { status: 409, message: 'A record with these details already exists.' },
  JOB_TITLE_EXISTS: { status: 409, message: 'That department already has this job title.' },
  NOTIFICATION_ALREADY_SENT: { status: 409, message: 'That email was already sent.' },
  ADMIN_OR_DEPARTMENT_GUARD: { status: 409, message: 'Keep at least one active administrator and choose an active department.' },

  // ---- 413 / 422: the uploaded file is the problem ----------------------------------------------
  UPLOAD_TOO_LARGE: { status: 413, message: 'The uploaded file is too large.' },
  PHOTO_SIZE_INVALID: { status: 413, message: 'The photo is too large.' },
  PHOTO_EMPTY: { status: 422, message: 'That file is empty. Choose a photo.' },
  PHOTO_TYPE_INVALID: { status: 422, message: 'That file is not a JPG, PNG or WebP image. Choose a photo.' },
  PHOTO_DECODE_FAILED: { status: 422, message: 'The selected image could not be read. Try saving it again as a JPG.' },

  // ---- 429: slow down -------------------------------------------------------------------------
  RATE_LIMITED: { status: 429, message: 'Too many attempts. Please wait a few minutes and try again.' },

  // ---- 5xx: our fault, not the person's ---------------------------------------------------------
  INTERNAL_ERROR: { status: 500, message: 'Something went wrong on our side. Please try again, and contact the Admin if it keeps happening.' },
  CARD_PDF_FAILED: { status: 502, message: 'The card file could not be produced. Try again, or tell the Admin if it keeps failing.' },
} as const satisfies Record<string, { status: number; message: string }>;

/** Every code the API can answer with. Using this type makes a typo in a code a compile error. */
export type ErrorCode = keyof typeof ERROR_CATALOG;

/** One problem with one input field, for showing next to that field or in a list. */
export type FieldError = { field: string; message: string };

/** The JSON body of every error response. */
export type ErrorBody = {
  success: false;
  error: { code: ErrorCode; message: string; details?: FieldError[] };
  requestId?: string;
};

/** Human names for the fields people actually type in, so a message says "Staff ID", not "employeeId". */
const FIELD_LABELS: Record<string, string> = {
  employeeId: 'Staff ID',
  firstName: 'First name',
  lastName: 'Last name',
  jobTitleId: 'Job title',
  departmentId: 'Department',
  staffLevel: 'Staff level',
  email: 'Email',
  password: 'Password',
  currentPassword: 'Current password',
  newPassword: 'New password',
  name: 'Name',
  role: 'Role',
  reason: 'Reason',
  version: 'Version',
  ids: 'Selected cards',
};

/**
 * Turns Zod's technical issue list into short sentences a person can act on.
 *
 * Zod's own messages ("Too small: expected string to have >=1 characters") are written for
 * developers. Where a schema gave its own message we keep it; otherwise we write a plain one.
 */
export function formatZodIssues(error: ZodError): FieldError[] {
  return error.issues.map((issue) => {
    const field = issue.path.map(String).join('.') || 'request';
    const label = FIELD_LABELS[String(issue.path[0] ?? '')] ?? field;
    // A message the schema wrote itself never starts with Zod's own "Invalid"/"Too" wording.
    const custom = !/^(Invalid|Too (small|big)|Expected|Unrecognized)/i.test(issue.message);
    if (custom) return { field, message: issue.message };
    switch (issue.code) {
      case 'too_small': return { field, message: `${label} is required or too short.` };
      case 'too_big': return { field, message: `${label} is too long.` };
      case 'invalid_type': return { field, message: `${label} is missing or has the wrong type.` };
      case 'invalid_format': return { field, message: `${label} is not in a valid format.` };
      case 'invalid_value': return { field, message: `${label} is not one of the allowed choices.` };
      case 'unrecognized_keys': return { field, message: `These fields are not allowed here: ${issue.keys.join(', ')}.` };
      default: return { field, message: `${label} is not valid.` };
    }
  });
}

/**
 * Sends an error in the standard shape. Prefer `throw new AppError(code)` in application code and
 * let the error-handler middleware call this; use it directly only in middleware that answers on
 * its own (for example the rate limiter).
 */
export function sendError(
  res: Response,
  code: ErrorCode,
  options: { message?: string | undefined; details?: FieldError[] | undefined; requestId?: string | undefined; status?: number | undefined } = {},
): void {
  const entry = ERROR_CATALOG[code];
  const body: ErrorBody = {
    success: false,
    error: {
      code,
      message: options.message ?? entry.message,
      ...(options.details?.length ? { details: options.details } : {}),
    },
    ...(options.requestId ? { requestId: options.requestId } : {}),
  };
  res.status(options.status ?? entry.status).json(body);
}
