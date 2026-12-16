/**
 * AUTH REPOSITORY — every database read and write the auth module makes, and nothing else.
 *
 * Layering used by every module in this API:
 *   routes      → which URL calls which controller, and which middleware guards it
 *   controller  → reads the HTTP request, calls the service, sends the response
 *   validation  → Zod schemas for what the client may send
 *   service     → the business rules (no Express objects in here)
 *   repository  → the Prisma queries (no business rules in here)
 */
import type { Role } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';

/** How long an account stays locked after too many wrong passwords (ACCOUNT_LOCK_MINUTES). */
const LOCK_MS = env.ACCOUNT_LOCK_MINUTES * 60_000;

export const authRepository = {
  /** The account a sign-in names, with the fields needed to check the password and lock state. */
  findByEmail(email: string) {
    return prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { allowedDepartments: { select: { departmentId: true } } } });
  },

  /** The few fields `requireAuth` needs on every call. */
  findSessionUser(id: number) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true, departmentId: true, active: true, mustChangePassword: true, allowedDepartments: { select: { departmentId: true } } },
    });
  },

  /** Counts a wrong password and locks the account for ACCOUNT_LOCK_MINUTES once it reaches `lockAfter`. */
  recordFailedLogin(id: number, failedLoginCount: number, lockAfter: number) {
    return prisma.user.update({
      where: { id },
      data: { failedLoginCount, lockedUntil: failedLoginCount >= lockAfter ? new Date(Date.now() + LOCK_MS) : null },
    });
  },

  /** A good password clears the failure counter and any lock. */
  clearFailedLogins(id: number) {
    return prisma.user.update({ where: { id }, data: { failedLoginCount: 0, lockedUntil: null } });
  },

  /** The stored hash, for checking the current password before a change. */
  findPasswordHash(id: number) {
    return prisma.user.findUnique({ where: { id }, select: { passwordHash: true, role: true, active: true } });
  },

  /** Saves the person's own new password, clears the forced-change flag and audits it, together. */
  savePassword(id: number, role: Role, passwordHash: string) {
    return prisma.$transaction([
      prisma.user.update({ where: { id }, data: { passwordHash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null } }),
      prisma.auditLog.create({ data: { actorId: id, actorRole: role, action: 'USER_PASSWORD_CHANGED', entity: 'User', entityId: String(id) } }),
    ]);
  },

  /**
   * Signs a person out everywhere except, optionally, the session they are using now. Called after
   * any password change, so a session opened with the old password does not outlive it.
   * The session table is created by the session store on first use, so a missing table is fine.
   */
  async endSessions(userId: number, keepSessionId?: string) {
    try {
      await prisma.$executeRaw`DELETE FROM "user_sessions" WHERE ("sess"->>'userId') = ${String(userId)} AND "sid" <> ${keepSessionId ?? ''}`;
    } catch (error) {
      if ((error as { code?: string }).code !== '42P01' && !String(error).includes('user_sessions')) throw error;
    }
  },
};
