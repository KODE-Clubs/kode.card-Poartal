/**
 * ADMIN REPOSITORY — the Prisma queries behind the Admin console.
 *
 * Methods that take a `tx` run inside a transaction the service opened, so a change and its
 * audit-log row are written together or not at all.
 */
import { NotificationStatus, RequestStatus, Role } from '../../generated/prisma/client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';

type Tx = Prisma.TransactionClient;

/** The user fields that are safe to send to a browser (never the password hash). */
export const PUBLIC_USER_FIELDS = { id: true, name: true, email: true, role: true, departmentId: true, active: true, mustChangePassword: true, allowedDepartments: { select: { departmentId: true } } } as const;

/** Turns the stored checklist rows into a plain `allowedDepartmentIds` list for the browser. */
export function shapeUser<T extends { allowedDepartments: { departmentId: number }[] }>(row: T): Omit<T, 'allowedDepartments'> & { allowedDepartmentIds: number[] } {
  const { allowedDepartments, ...rest } = row;
  return { ...rest, allowedDepartmentIds: allowedDepartments.map((entry) => entry.departmentId).sort((a, b) => a - b) };
}

export const adminRepository = {
  /** Runs `work` in one database transaction. */
  transaction<T>(work: (tx: Tx) => Promise<T>) {
    return prisma.$transaction(work);
  },

  /** Writes one row to the admin audit trail. */
  audit(tx: Tx | typeof prisma, data: Prisma.AuditLogUncheckedCreateInput) {
    return tx.auditLog.create({ data });
  },

  // ---- portal settings ----------------------------------------------------------------------
  upsertSettings(value: Prisma.InputJsonValue, updatedBy: number) {
    return prisma.portalSetting.upsert({ where: { key: 'portal' }, create: { key: 'portal', value, updatedBy }, update: { value, updatedBy } });
  },

  // ---- card colours -------------------------------------------------------------------------
  upsertLevelColor(rule: { level: Prisma.LevelColorRuleCreateInput['level']; frontTemplate: Prisma.LevelColorRuleCreateInput['frontTemplate']; backColor: Prisma.LevelColorRuleCreateInput['backColor'] }, updatedById: number) {
    return prisma.levelColorRule.upsert({
      where: { level: rule.level },
      create: { ...rule, updatedById },
      update: { frontTemplate: rule.frontTemplate, backColor: rule.backColor, updatedById },
    });
  },
  /** Several independent writes as one batch transaction. */
  batch(operations: Prisma.PrismaPromise<unknown>[]) {
    return prisma.$transaction(operations);
  },
  auditPromise(data: Prisma.AuditLogUncheckedCreateInput) {
    return prisma.auditLog.create({ data });
  },

  // ---- users --------------------------------------------------------------------------------
  listUsers() {
    return prisma.user.findMany({ select: { ...PUBLIC_USER_FIELDS, department: { select: { name: true } }, createdAt: true }, orderBy: { name: 'asc' } }).then((rows) => rows.map(shapeUser));
  },
  createUser(tx: Tx, data: Prisma.UserUncheckedCreateInput) {
    return tx.user.create({ data, select: PUBLIC_USER_FIELDS }).then(shapeUser);
  },
  findUserOrThrow(tx: Tx, id: number) {
    return tx.user.findUniqueOrThrow({ where: { id }, select: PUBLIC_USER_FIELDS }).then(shapeUser);
  },
  updateUser(tx: Tx, id: number, data: Prisma.UserUpdateInput) {
    return tx.user.update({ where: { id }, data, select: PUBLIC_USER_FIELDS }).then(shapeUser);
  },
  countActiveAdmins(tx: Tx) {
    return tx.user.count({ where: { role: Role.ADMIN, active: true } });
  },

  // ---- departments --------------------------------------------------------------------------
  findDepartment(id: number, tx: Tx | typeof prisma = prisma) {
    return tx.department.findUnique({ where: { id }, select: { id: true, active: true } });
  },
  listDepartments() {
    return prisma.department.findMany({ orderBy: { name: 'asc' } });
  },
  createDepartment(tx: Tx, data: { name: string }) {
    return tx.department.create({ data });
  },
  findDepartmentOrThrow(tx: Tx, id: number) {
    return tx.department.findUniqueOrThrow({ where: { id } });
  },
  updateDepartment(tx: Tx, id: number, data: Prisma.DepartmentUpdateInput) {
    return tx.department.update({ where: { id }, data });
  },

  // ---- job titles ---------------------------------------------------------------------------
  listJobTitles(departmentId?: number) {
    return prisma.jobTitle.findMany({
      where: departmentId ? { departmentId } : {},
      include: { department: { select: { name: true } } },
      orderBy: [{ departmentId: 'asc' }, { name: 'asc' }],
    });
  },
  findJobTitle(id: number) {
    return prisma.jobTitle.findUnique({ where: { id } });
  },
  findJobTitleByName(departmentId: number, name: string) {
    return prisma.jobTitle.findUnique({ where: { departmentId_name: { departmentId, name } }, select: { id: true } });
  },
  createJobTitle(tx: Tx, data: { name: string; departmentId: number }) {
    return tx.jobTitle.create({ data });
  },
  updateJobTitle(tx: Tx, id: number, data: Prisma.JobTitleUncheckedUpdateInput) {
    return tx.jobTitle.update({ where: { id }, data });
  },

  // ---- dashboard ----------------------------------------------------------------------------
  requestCountsByStatus() {
    return prisma.cardRequest.groupBy({ by: ['status'], _count: { _all: true } });
  },
  oldestWaiting(statuses: RequestStatus[]) {
    return prisma.cardRequest.findMany({ where: { status: { in: statuses } }, select: { status: true, updatedAt: true }, orderBy: { updatedAt: 'asc' } });
  },
  printedSince(since: Date) {
    return prisma.cardRequest.count({ where: { status: RequestStatus.PRINTED, printedAt: { gte: since } } });
  },
  notificationCountsByStatus() {
    return prisma.notification.groupBy({ by: ['status'], _count: { _all: true } });
  },
  oldestPendingNotification() {
    return prisma.notification.findFirst({ where: { status: { in: [NotificationStatus.PENDING, NotificationStatus.PROCESSING] } }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
  },
  recentFailedNotifications(take: number) {
    return prisma.notification.findMany({
      where: { status: NotificationStatus.FAILED },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, requestId: true, event: true, attempts: true, lastError: true, createdAt: true, request: { select: { employeeId: true, firstName: true, lastName: true } } },
    });
  },
  sentSince(since: Date) {
    return prisma.notification.count({ where: { status: NotificationStatus.SENT, sentAt: { gte: since } } });
  },

  // ---- notifications (outbox) -----------------------------------------------------------------
  findNotification(id: number) {
    return prisma.notification.findUnique({ where: { id }, select: { id: true, status: true, event: true, attempts: true, lastError: true } });
  },
  /** Puts one outbox row back in the queue with a fresh retry budget. */
  requeueNotification(tx: Tx, id: number) {
    return tx.notification.update({ where: { id }, data: { status: NotificationStatus.PENDING, attempts: 0, availableAt: new Date() } });
  },
  failedNotificationIds(tx: Tx) {
    return tx.notification.findMany({ where: { status: NotificationStatus.FAILED }, select: { id: true } });
  },
  requeueNotifications(tx: Tx, ids: number[]) {
    return tx.notification.updateMany({ where: { id: { in: ids } }, data: { status: NotificationStatus.PENDING, attempts: 0, availableAt: new Date() } });
  },

  // ---- activity feed ------------------------------------------------------------------------
  recentRequestEvents(take: number) {
    return prisma.requestEvent.findMany({ orderBy: { createdAt: 'desc' }, take, include: { request: { select: { id: true, employeeId: true, firstName: true, lastName: true } } } });
  },
  recentAudit(take: number) {
    return prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take, select: { id: true, actorId: true, actorRole: true, action: true, entity: true, entityId: true, createdAt: true } });
  },
  recentNotifications(take: number) {
    return prisma.notification.findMany({ orderBy: { createdAt: 'desc' }, take, select: { id: true, requestId: true, event: true, status: true, attempts: true, lastError: true, sentAt: true, createdAt: true, request: { select: { employeeId: true, firstName: true, lastName: true } } } });
  },
};
