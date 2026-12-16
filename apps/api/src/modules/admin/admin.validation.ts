/**
 * ADMIN VALIDATION — what the Admin console may send.
 * Portal settings and card-colour schemas are shared with the browser, so they live in @kode/shared.
 */
import { z } from 'zod';
import { Role } from '../../generated/prisma/client.js';
import { levelColorRulesSchema, newPasswordSchema, settingsSchema } from '@kode/shared';

export { levelColorRulesSchema, settingsSchema };

/** `:id` in the URL. */
export const idParamSchema = z.coerce.number({ error: 'The id in the address must be a number.' }).int().positive();

const name = z.string().trim().min(2, 'The name must have at least 2 characters.').max(160, 'The name is too long.');
const email = z.email('Enter a valid email address.').max(254, 'That email address is too long.');
/** The 6-character minimum lives in @kode/shared, so the screens show the same rule. */
const password = newPasswordSchema;
const role = z.enum([Role.COORDINATOR, Role.HR, Role.MARKETING, Role.IT, Role.ADMIN], { error: 'Choose a valid role.' });
const departmentId = z.number().int().positive().nullable();
/** A Coordinator's ticked departments. Only Coordinators keep one; for any other role it is cleared. */
const allowedDepartmentIds = z.array(z.number().int().positive()).max(200, 'Too many departments were selected.');

/** Leave the password out (or empty) and the account starts with DEFAULT_USER_PASSWORD. */
export const createUserSchema = z.object({
  name, email, role, departmentId,
  allowedDepartmentIds: allowedDepartmentIds.optional(),
  password: z.union([z.literal(''), password]).optional(),
});

/** Every update schema refuses an empty body: an empty PATCH is a mistake, not a no-op. */
export const updateUserSchema = z.object({
  name: name.optional(),
  email: email.optional(),
  role: role.optional(),
  departmentId: departmentId.optional(),
  allowedDepartmentIds: allowedDepartmentIds.optional(),
  active: z.boolean().optional(),
  password: password.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one user setting to update.');

export const createJobTitleSchema = z.object({
  name: z.string().trim().min(2, 'The job title must have at least 2 characters.').max(120, 'The job title is too long.'),
  departmentId: z.number().int().positive(),
}).strict();

export const updateJobTitleSchema = z.object({
  name: createJobTitleSchema.shape.name.optional(),
  departmentId: z.number().int().positive().optional(),
  active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one job title setting to update.');

export const jobTitlesQuerySchema = z.object({ departmentId: z.coerce.number().int().positive().optional() });

const departmentName = z.string().trim().min(2, 'The department name must have at least 2 characters.').max(100, 'The department name is too long.');
export const createDepartmentSchema = z.object({ name: departmentName }).strict();
export const updateDepartmentSchema = z.object({ name: departmentName.optional(), active: z.boolean().optional() })
  .strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one department setting to update.');

export const activityQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(40) });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CreateJobTitleInput = z.infer<typeof createJobTitleSchema>;
export type UpdateJobTitleInput = z.infer<typeof updateJobTitleSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

