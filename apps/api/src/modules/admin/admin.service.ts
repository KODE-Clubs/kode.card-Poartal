/**
 * ADMIN SERVICE — the rules behind the Admin console.
 *
 * Every change the Admin makes is written together with an audit-log row (who, what, before,
 * after) in one transaction, so the activity feed can always explain how the portal got to its
 * current state.
 *
 * Guard rails:
 *  - The portal always keeps at least one active Admin: the last one cannot be disabled or demoted.
 *  - Users and job titles can only be attached to an ACTIVE department.
 *  - A department cannot hold the same job title twice.
 *  - A password the Admin sets (a new account's, or a reset) is temporary: the person must choose
 *    their own at the next sign-in, and a reset signs them out of every open session.
 */
import argon2 from 'argon2';
import { NotificationStatus, RequestStatus, Role } from '../../generated/prisma/client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { BACK_COLOR_VALUES, FRONT_TEMPLATE_COLORS, STAFF_LEVELS, STAFF_LEVEL_LABELS } from '@kode/card-template';
import type { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { createModuleLogger } from '../../config/logger.js';
import { env } from '../../config/env.js';
import { authRepository } from '../auth/auth.repository.js';
import { levelColorRules } from '../cards/theme.service.js';
import { normalizeSettings, portalSettings } from './settings.service.js';
import { adminRepository as repo } from './admin.repository.js';
import type {
  CreateJobTitleInput, CreateUserInput, UpdateDepartmentInput, UpdateJobTitleInput, UpdateUserInput,
  levelColorRulesSchema, settingsSchema,
} from './admin.validation.js';

const log = createModuleLogger('admin');

/** Stages the dashboard reports on, in the order the screen shows them. */
const WAITING_STAGES = [
  { status: RequestStatus.PENDING_HR, label: 'Waiting for HR', stage: 'hr' as const },
  { status: RequestStatus.PENDING_MARKETING, label: 'Waiting for Marketing', stage: 'marketing' as const },
  { status: RequestStatus.READY_TO_PRINT, label: 'Waiting for IT to print', stage: 'it' as const },
  { status: RequestStatus.RETURNED, label: 'Returned to the coordinator', stage: null },
  { status: RequestStatus.DRAFT, label: 'Draft, not submitted yet', stage: null },
];

const HOUR = 3_600_000;
const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });
const asJson = (value: unknown) => value as Prisma.InputJsonValue;

/** Refuses a department id that does not exist or has been switched off. */
async function assertActiveDepartment(id: number, message?: string) {
  const department = await repo.findDepartment(id);
  if (!department?.active) throw new AppError('DEPARTMENT_INVALID', message);
}

/** Checks every ticked department exists and is active; returns the ids without duplicates. */
async function activeDepartmentIds(ids: number[] | undefined): Promise<number[]> {
  const unique = [...new Set(ids ?? [])];
  for (const id of unique) await assertActiveDepartment(id, 'Choose only active departments in the allowed-departments list.');
  return unique;
}

export const adminService = {
  // ---- portal settings ----------------------------------------------------------------------
  getSettings: () => portalSettings(),

  async updateSettings(actorId: number, settings: z.infer<typeof settingsSchema>) {
    const before = await portalSettings();
    const row = await repo.upsertSettings(asJson(settings), actorId);
    await repo.auditPromise({ actorId, actorRole: Role.ADMIN, action: 'ADMIN_SETTINGS_UPDATED', entity: 'PortalSetting', entityId: row.key, before: asJson(before), after: asJson(settings) });
    log.info({ actorId }, 'Portal settings updated');
    return normalizeSettings(row.value);
  },

  // ---- card colours -------------------------------------------------------------------------
  async levelColors() {
    return {
      rules: await levelColorRules(),
      levels: STAFF_LEVELS.map((level) => ({ level, label: STAFF_LEVEL_LABELS[level] })),
      frontTemplates: Object.entries(FRONT_TEMPLATE_COLORS).map(([value, colors]) => ({ value, ...colors })),
      backColors: Object.entries(BACK_COLOR_VALUES).map(([value, colors]) => ({ value, ...colors })),
    };
  },

  async updateLevelColors(actorId: number, rules: z.infer<typeof levelColorRulesSchema>['rules']) {
    const before = await levelColorRules();
    await repo.batch([
      ...rules.map((rule) => repo.upsertLevelColor(rule, actorId)),
      repo.auditPromise({ actorId, actorRole: Role.ADMIN, action: 'ADMIN_LEVEL_COLORS_UPDATED', entity: 'LevelColorRule', entityId: 'all', before: asJson(before), after: asJson(rules) }),
    ]);
    log.info({ actorId, levels: rules.map((rule) => rule.level) }, 'Card colours updated');
    return levelColorRules();
  },

  // ---- users --------------------------------------------------------------------------------
  listUsers: () => repo.listUsers(),

  async createUser(actorId: number, input: CreateUserInput) {
    if (input.departmentId) await assertActiveDepartment(input.departmentId);
    // The plain password is not a column, so it is taken out before the rest is written. With no
    // password given, the account starts with the portal's default one.
    const { password, allowedDepartmentIds, ...fields } = input;
    // Only a Coordinator has an allowed-departments checklist; for anyone else it is ignored.
    const allowed = input.role === Role.COORDINATOR ? await activeDepartmentIds(allowedDepartmentIds) : [];
    const usesDefault = !password;
    const passwordHash = await hashPassword(password || env.DEFAULT_USER_PASSWORD);
    const user = await repo.transaction(async (tx) => {
      const created = await repo.createUser(tx, { ...fields, email: input.email.toLowerCase(), passwordHash, mustChangePassword: true, allowedDepartments: { create: allowed.map((departmentId) => ({ departmentId })) } });
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_USER_CREATED', entity: 'User', entityId: String(created.id), after: { name: created.name, email: created.email, role: created.role, departmentId: created.departmentId, allowedDepartmentIds: created.allowedDepartmentIds, active: created.active } });
      return created;
    });
    log.info({ actorId, userId: user.id, role: user.role, defaultPassword: usesDefault }, 'User created');
    // The Admin is shown the default password once, so they can pass it on to the person.
    return { user, initialPassword: usesDefault ? env.DEFAULT_USER_PASSWORD : null };
  },

  async updateUser(actorId: number, userId: number, input: UpdateUserInput) {
    const fields: Prisma.UserUpdateInput = {};
    if (input.name) fields.name = input.name;
    if (input.email) fields.email = input.email.toLowerCase();
    if (input.role) fields.role = input.role;
    if (input.active !== undefined) fields.active = input.active;
    if (input.departmentId !== undefined) fields.department = input.departmentId ? { connect: { id: input.departmentId } } : { disconnect: true };
    if (input.password) {
      fields.passwordHash = await hashPassword(input.password);
      fields.mustChangePassword = true;
      fields.failedLoginCount = 0;
      fields.lockedUntil = null;
    }

    const user = await repo.transaction(async (tx) => {
      const before = await repo.findUserOrThrow(tx, userId);
      // The checklist belongs to Coordinators: ticking replaces it, and a person who stops being one loses it.
      if ((input.role ?? before.role) !== Role.COORDINATOR) {
        if (before.allowedDepartmentIds.length > 0) fields.allowedDepartments = { deleteMany: {} };
      } else if (input.allowedDepartmentIds !== undefined) {
        const ids = await activeDepartmentIds(input.allowedDepartmentIds);
        fields.allowedDepartments = { deleteMany: {}, create: ids.map((departmentId) => ({ departmentId })) };
      }
      // Never leave the portal without an active Admin.
      const losesAdmin = before.role === Role.ADMIN && ((input.role && input.role !== Role.ADMIN) || input.active === false);
      if (losesAdmin && await repo.countActiveAdmins(tx) <= 1) {
        throw new AppError('ADMIN_OR_DEPARTMENT_GUARD', 'This is the last active administrator. Make another account an administrator first.');
      }
      if (input.departmentId && !(await repo.findDepartment(input.departmentId, tx))?.active) {
        throw new AppError('ADMIN_OR_DEPARTMENT_GUARD', 'Choose an active department for this account.');
      }
      const updated = await repo.updateUser(tx, userId, fields);
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: input.password ? 'ADMIN_USER_UPDATED_PASSWORD' : 'ADMIN_USER_UPDATED', entity: 'User', entityId: String(updated.id), before: asJson(before), after: asJson(updated) });
      return updated;
    });
    // A reset or a disabled account ends every session the person still has open.
    if (input.password || input.active === false) await authRepository.endSessions(userId);
    log.info({ actorId, userId, changed: Object.keys(input).map((key) => key === 'password' ? 'password(reset)' : key) }, 'User updated');
    return user;
  },

  // ---- job titles ---------------------------------------------------------------------------
  listJobTitles: (departmentId?: number) => repo.listJobTitles(departmentId),

  async createJobTitle(actorId: number, input: CreateJobTitleInput) {
    await assertActiveDepartment(input.departmentId, 'Choose an active department for this job title.');
    if (await repo.findJobTitleByName(input.departmentId, input.name)) throw new AppError('JOB_TITLE_EXISTS');
    return repo.transaction(async (tx) => {
      const title = await repo.createJobTitle(tx, input);
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_JOB_TITLE_CREATED', entity: 'JobTitle', entityId: String(title.id), after: { name: title.name, departmentId: title.departmentId, active: title.active } });
      return title;
    });
  },

  async updateJobTitle(actorId: number, id: number, input: UpdateJobTitleInput) {
    const before = await repo.findJobTitle(id);
    if (!before) throw new AppError('JOB_TITLE_NOT_FOUND');
    const departmentId = input.departmentId ?? before.departmentId;
    if (input.departmentId !== undefined) await assertActiveDepartment(departmentId, 'Choose an active department for this job title.');
    const clash = await repo.findJobTitleByName(departmentId, input.name ?? before.name);
    if (clash && clash.id !== id) throw new AppError('JOB_TITLE_EXISTS');
    return repo.transaction(async (tx) => {
      const title = await repo.updateJobTitle(tx, id, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      });
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_JOB_TITLE_UPDATED', entity: 'JobTitle', entityId: String(id), before: { name: before.name, departmentId: before.departmentId, active: before.active }, after: { name: title.name, departmentId: title.departmentId, active: title.active } });
      return title;
    });
  },

  // ---- departments --------------------------------------------------------------------------
  listDepartments: () => repo.listDepartments(),

  createDepartment(actorId: number, name: string) {
    return repo.transaction(async (tx) => {
      const created = await repo.createDepartment(tx, { name });
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_DEPARTMENT_CREATED', entity: 'Department', entityId: String(created.id), after: { name: created.name, active: created.active } });
      return created;
    });
  },

  updateDepartment(actorId: number, id: number, input: UpdateDepartmentInput) {
    return repo.transaction(async (tx) => {
      const before = await repo.findDepartmentOrThrow(tx, id);
      const updated = await repo.updateDepartment(tx, id, { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.active !== undefined ? { active: input.active } : {}) });
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_DEPARTMENT_UPDATED', entity: 'Department', entityId: String(id), before: { name: before.name, active: before.active }, after: { name: updated.name, active: updated.active } });
      return updated;
    });
  },

  // ---- dashboard ----------------------------------------------------------------------------
  /** Where is work piling up, and is the portal's email getting out? (addendum v2, section 9) */
  async dashboard() {
    const now = Date.now();
    const settings = await portalSettings();
    const [statusGroups, oldestRows, printedLast30Days, mailGroups, oldestPending, failures, sentLast24Hours] = await Promise.all([
      repo.requestCountsByStatus(),
      repo.oldestWaiting(WAITING_STAGES.map((stage) => stage.status)),
      repo.printedSince(new Date(now - 30 * 24 * HOUR)),
      repo.notificationCountsByStatus(),
      repo.oldestPendingNotification(),
      repo.recentFailedNotifications(20),
      repo.sentSince(new Date(now - 24 * HOUR)),
    ]);
    const countFor = (status: RequestStatus) => statusGroups.find((group) => group.status === status)?._count._all ?? 0;
    const mailCountFor = (status: NotificationStatus) => mailGroups.find((group) => group.status === status)?._count._all ?? 0;
    const hours = (from: Date) => Math.round(((now - from.getTime()) / HOUR) * 10) / 10;
    return {
      generatedAt: new Date(now).toISOString(),
      queues: WAITING_STAGES.map((stage) => {
        const oldest = oldestRows.find((row) => row.status === stage.status);
        return {
          status: stage.status,
          label: stage.label,
          count: countFor(stage.status),
          oldestHours: oldest ? hours(oldest.updatedAt) : null,
          // A stage with no address configured cannot be chased by email, so the dashboard says so.
          recipient: stage.stage ? settings.recipients[stage.stage] : null,
        };
      }),
      totals: {
        requests: statusGroups.reduce((sum, group) => sum + group._count._all, 0),
        printed: countFor(RequestStatus.PRINTED),
        printedLast30Days,
      },
      email: {
        notificationsEnabled: settings.notificationsEnabled,
        remindersEnabled: settings.remindersEnabled,
        mailFrom: settings.mailFrom,
        pending: mailCountFor(NotificationStatus.PENDING) + mailCountFor(NotificationStatus.PROCESSING),
        failed: mailCountFor(NotificationStatus.FAILED),
        sent: mailCountFor(NotificationStatus.SENT),
        sentLast24Hours,
        oldestPendingHours: oldestPending ? hours(oldestPending.createdAt) : null,
        missingRecipients: (['hr', 'marketing', 'it', 'admin'] as const).filter((stage) => !settings.recipients[stage]),
        failures,
      },
    };
  },

  // ---- email outbox -------------------------------------------------------------------------
  /**
   * Sends a failed email again. The worker owns delivery, so this only puts the outbox row back in
   * the queue with a fresh retry budget: nothing is emailed inside the HTTP request.
   */
  async retryNotification(actorId: number, id: number) {
    const notification = await repo.findNotification(id);
    if (!notification) throw new AppError('NOTIFICATION_NOT_FOUND');
    if (notification.status === NotificationStatus.SENT) throw new AppError('NOTIFICATION_ALREADY_SENT');
    const row = await repo.transaction(async (tx) => {
      const requeued = await repo.requeueNotification(tx, id);
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_NOTIFICATION_RETRIED', entity: 'Notification', entityId: String(id), before: { status: notification.status, attempts: notification.attempts, lastError: notification.lastError }, after: { status: requeued.status, attempts: requeued.attempts } });
      return requeued;
    });
    log.info({ actorId, notificationId: id }, 'Email queued again');
    return { id: row.id, status: row.status, attempts: row.attempts };
  },

  /** Retries every failed email at once, for when an SMTP or n8n outage has stopped a batch. */
  async retryAllFailed(actorId: number) {
    const retried = await repo.transaction(async (tx) => {
      const failed = await repo.failedNotificationIds(tx);
      if (!failed.length) return 0;
      await repo.requeueNotifications(tx, failed.map((row) => row.id));
      await repo.audit(tx, { actorId, actorRole: Role.ADMIN, action: 'ADMIN_NOTIFICATIONS_RETRIED', entity: 'Notification', entityId: 'failed', after: { retried: failed.map((row) => row.id) } });
      return failed.length;
    });
    log.info({ actorId, retried }, 'Failed emails queued again');
    return retried;
  },

  // ---- activity feed ------------------------------------------------------------------------
  /** Request events, admin audit rows and emails, merged into one newest-first timeline. */
  async activity(limit: number) {
    const [events, audit, mail] = await Promise.all([repo.recentRequestEvents(limit), repo.recentAudit(limit), repo.recentNotifications(limit)]);
    return [
      ...events.map((item) => ({ id: `request-${item.id}`, source: 'request' as const, action: item.action, actorId: item.actorId, actorRole: item.actorRole, createdAt: item.createdAt, request: item.request, reason: item.reason })),
      ...audit.map((item) => ({ id: `audit-${item.id}`, source: 'admin' as const, action: item.action, actorId: item.actorId, actorRole: item.actorRole, createdAt: item.createdAt, entity: item.entity, entityId: item.entityId })),
      ...mail.map((item) => ({ id: `mail-${item.id}`, source: 'email' as const, action: item.event, status: item.status, attempts: item.attempts, lastError: item.lastError, sentAt: item.sentAt, createdAt: item.createdAt, requestId: item.requestId, request: item.request })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
  },
};
