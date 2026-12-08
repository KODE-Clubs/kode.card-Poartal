/**
 * PASSWORD POLICY — one rule for the API and the browser.
 *
 * The owner set the minimum to 6 characters on 8 December 2026 (it was 12). Both the Admin console
 * and the Settings page read these constants, so the number shown on screen is always the number
 * the API enforces.
 */
import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 200;
export const PASSWORD_MIN_MESSAGE = `The password must have at least ${PASSWORD_MIN_LENGTH} characters.`;
export const PASSWORD_MAX_MESSAGE = 'The password is too long.';

/** A new password: at least PASSWORD_MIN_LENGTH characters, and not only spaces. */
export const newPasswordSchema = z.string({ error: 'Enter a password.' })
  .min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE)
  .max(PASSWORD_MAX_LENGTH, PASSWORD_MAX_MESSAGE)
  .refine((value) => value.trim().length > 0, 'The password cannot be only spaces.');

/** POST /api/auth/change-password */
export const changePasswordSchema = z.object({
  currentPassword: z.string({ error: 'Enter your current password.' }).min(1, 'Enter your current password.').max(PASSWORD_MAX_LENGTH, PASSWORD_MAX_MESSAGE),
  newPassword: newPasswordSchema,
}).strict();

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
