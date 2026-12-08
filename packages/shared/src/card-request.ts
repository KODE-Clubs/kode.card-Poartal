import { z } from 'zod';
import { STAFF_LEVELS } from '@kode/card-template';

/// Every staff ID is written as `ID#` and then the number (owner's instruction, 24 November 2026).
/// The coordinator types the number on its own and the prefix is put on here, so no two people can
/// write the same number two different ways and have it counted as two employees.
export const EMPLOYEE_ID_PREFIX = 'ID#';

/// The number without its prefix, for showing in a field that prints the prefix beside it.
export function bareEmployeeId(value: string): string {
  return value.trim().replace(/^\s*(id\s*#?|#)\s*/i, '').trim();
}

/// The number with its prefix. A value that already carries the prefix, however it was spelled,
/// is not given a second one.
export function formatEmployeeId(value: string): string {
  const bare = bareEmployeeId(value);
  return bare ? `${EMPLOYEE_ID_PREFIX}${bare}` : '';
}

/// The staff number itself: digits 0-9 only, no letters, spaces, dashes or symbols
/// (owner's instruction, 24 November 2026). Exported so the form can check each keystroke with
/// exactly the same rule the API applies.
export const STAFF_NUMBER_PATTERN = /^\d+$/;
export const STAFF_ID_DIGITS_MESSAGE = 'Staff ID must contain numbers only (0-9).';

/// And it is exactly four digits, no more and no fewer (owner's instruction, 25 November 2026).
/// This is a second, stricter rule rather than a change to the one above, because the two are
/// used at different moments: the form checks "digits only" on every keystroke, while a number
/// is still half-typed, and the length is only right to complain about once the person is done.
export const STAFF_NUMBER_LENGTH = 4;
export const STAFF_NUMBER_EXACT_PATTERN = /^\d{4}$/;
export const STAFF_ID_LENGTH_MESSAGE = `Staff ID must be exactly ${STAFF_NUMBER_LENGTH} digits.`;

/// True when the value, once any `ID#` prefix is taken off, is exactly four digits.
export function isCompleteStaffId(value: string): boolean {
  return STAFF_NUMBER_EXACT_PATTERN.test(bareEmployeeId(value));
}

/// True when the value, once any `ID#` prefix is taken off, is digits only.
export function isNumericStaffId(value: string): boolean {
  return STAFF_NUMBER_PATTERN.test(bareEmployeeId(value));
}

/// Order of checks, so the person sees the most useful message first:
///   1. something was typed              → "Enter the staff number."
///   2. after removing `ID#`, digits only → "Staff ID must contain numbers only (0-9)."
///   3. exactly four digits               → "Staff ID must be exactly 4 digits."
///
/// The first `.max` is only a guard against someone pasting a whole paragraph into the box; the
/// real length rule is the last check, so a six-digit number is told what is wrong with it rather
/// than being called too long. The column is `VarChar(60)`, so `ID#` plus four digits always fits.
export const employeeIdSchema = z.string({ error: 'Enter the staff number.' }).trim().min(1, 'Enter the staff number.').max(60, STAFF_ID_LENGTH_MESSAGE)
  .transform(formatEmployeeId)
  .pipe(z.string()
    .min(EMPLOYEE_ID_PREFIX.length + 1, 'Enter the staff number.')
    // One check rather than two `.refine`s, because Zod runs every refinement and would otherwise
    // put both sentences on the field: "K-7001" would be told it has letters in it *and* that it
    // is not four digits, which is one complaint too many.
    .superRefine((value, ctx) => {
      const number = value.slice(EMPLOYEE_ID_PREFIX.length);
      if (!STAFF_NUMBER_PATTERN.test(number)) {
        ctx.addIssue({ code: 'custom', message: STAFF_ID_DIGITS_MESSAGE });
        return;
      }
      if (!STAFF_NUMBER_EXACT_PATTERN.test(number)) ctx.addIssue({ code: 'custom', message: STAFF_ID_LENGTH_MESSAGE });
    }));

export const createCardRequestSchema = z.object({
  employeeId: employeeIdSchema,
  firstName: z.string().trim().min(1, 'Enter the first name.').max(80, 'The first name is too long (80 characters at most).'),
  lastName: z.string().trim().min(1, 'Enter the last name.').max(80, 'The last name is too long (80 characters at most).'),
  /// The job title is chosen from the department's list, never typed, so a card can never carry a
  /// title that does not belong to the department (addendum v2, section 3).
  jobTitleId: z.coerce.number().int().positive('Choose a job title.'),
  departmentId: z.coerce.number().int().positive('Choose a department.'),
  staffLevel: z.enum(STAFF_LEVELS, { error: 'Choose a staff level.' }),
});

export const submitRequestSchema = z.object({ version: z.number().int().positive() });
/// Where a Return sends the request back to. The portal has one RETURNED status, meaning "with
/// the coordinator", so these names are the stage a person picks, not the status itself.
export const RETURN_TARGETS = ['COORDINATOR', 'HR', 'MARKETING'] as const;
export type ReturnTarget = (typeof RETURN_TARGETS)[number];

export const actionSchema = z.object({
  version: z.number().int().positive(),
  reason: z.string().trim().max(1000).optional(),
  returnTo: z.enum(RETURN_TARGETS).optional(),
});

/// Fix and resubmit. The coordinator may correct any card field while the request is a draft or
/// has been returned to them. `version` is the optimistic lock, so two people cannot both win.
export const updateCardRequestSchema = createCardRequestSchema
  .partial()
  .extend({ version: z.number().int().positive() })
  .strict()
  .refine((value) => Object.keys(value).length > 1, 'Change at least one field.');

/// An address the Admin has not filled in yet is stored as an empty string, never as null, so a
/// half-configured portal still saves (addendum v2, section 4).
const optionalAddress = z.union([z.literal(''), z.email()]);

/// Each stage has its own recipient address: there is no single group mailbox any more
/// (addendum v2, section 4). The stage names match the roles that act on a request.
export const RECIPIENT_STAGES = ['hr', 'marketing', 'it', 'admin'] as const;
export type RecipientStage = (typeof RECIPIENT_STAGES)[number];

export const recipientsSchema = z.object({
  hr: optionalAddress,
  marketing: optionalAddress,
  it: optionalAddress,
  admin: optionalAddress,
}).strict();

export const settingsSchema = z.object({
  /// Where each stage's email goes. Mail is sent from one shared mailbox (`mailFrom`), so these
  /// are the people who receive it, not the sender.
  recipients: recipientsSchema,
  mailFrom: optionalAddress,
  /// Only http(s): this address becomes the button link in every email.
  publicBaseUrl: z.url({ protocol: /^https?$/, error: 'Enter the portal address, starting with https://.' }),
  notificationsEnabled: z.boolean(),
  remindersEnabled: z.boolean(),
  reminderHours: z.number().int().min(1).max(720),
  /// Whether HR may correct a request instead of returning it (addendum v2, section 5).
  hrMayEdit: z.boolean(),
  /// Whether IT may correct a card that is waiting to print, instead of sending it back through
  /// the Admin (owner's instruction, 25 November 2026). Optional so a portal saved before this
  /// setting existed can still send its settings back unchanged; missing means on.
  itMayEdit: z.boolean().optional(),
  /// Only the event router is left: the card-builder workflow was retired when the PDF moved into
  /// the portal (addendum v2, section 7).
  workflowEndpoints: z.object({
    eventRouter: z.string().regex(/^\/webhook\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/),
  }).strict(),
});
