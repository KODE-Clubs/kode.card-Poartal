/**
 * AUTH VALIDATION — the shape of what the sign-in form may send.
 * The error handler turns any failure here into a 400 VALIDATION_ERROR with one message per field.
 */
import { z } from 'zod';
import { changePasswordSchema, type ChangePasswordInput } from '@kode/shared';

export { changePasswordSchema, type ChangePasswordInput };

export const loginSchema = z.object({
  email: z.email('Enter a valid work email address.').max(254, 'That email address is too long.'),
  password: z.string().min(1, 'Enter your password.').max(200, 'That password is too long.'),
});

export type LoginInput = z.infer<typeof loginSchema>;
