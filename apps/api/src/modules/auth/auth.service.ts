/**
 * AUTH SERVICE — the sign-in rules.
 *
 *  - An unknown email, a disabled account, a locked account and a wrong password all give the SAME
 *    answer ("Email or password is incorrect."), so the form cannot be used to discover which
 *    emails exist.
 *  - Five wrong passwords in a row lock the account for ACCOUNT_LOCK_MINUTES (5 by default).
 *    That lock lives in the database, so it survives a restart, and it is separate from the
 *    per-account sign-in limiter in rate-limit.middleware.ts.
 *  - An account with mustChangePassword set (new, or reset by an Admin) can sign in, but can do
 *    nothing else until it has chosen its own password (see requireAuth).
 */
import argon2 from 'argon2';
import { Role } from '../../generated/prisma/client.js';
import { AppError } from '../../common/errors/app-error.js';
import { createModuleLogger } from '../../config/logger.js';
import { authRepository } from './auth.repository.js';
import type { ChangePasswordInput, LoginInput } from './auth.validation.js';

const log = createModuleLogger('auth');
const LOCK_AFTER_FAILURES = 5;
/// A real argon2id hash of a random throwaway password. An unknown, disabled or locked account is
/// still checked against it, so every refused sign-in takes the same time as a wrong password and
/// the response time cannot reveal which emails have accounts.
const DUMMY_HASH = argon2.hash(`timing-guard-${Math.random()}-${Date.now()}`, { type: argon2.argon2id });

export const authService = {
  /** Checks the credentials and returns the public part of the account. Throws LOGIN_FAILED otherwise. */
  async verifyCredentials(input: LoginInput) {
    const user = await authRepository.findByEmail(input.email);
    const locked = user?.lockedUntil && user.lockedUntil > new Date();
    if (!user || !user.active || locked) {
      await argon2.verify(await DUMMY_HASH, input.password).catch(() => false);
      // Log the real reason for the Admin, but never tell the caller which one it was.
      log.warn({ email: input.email.toLowerCase(), reason: !user ? 'unknown-email' : !user.active ? 'disabled' : 'locked' }, 'Sign-in refused');
      throw new AppError('LOGIN_FAILED');
    }

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) {
      const failures = user.failedLoginCount + 1;
      await authRepository.recordFailedLogin(user.id, failures, LOCK_AFTER_FAILURES);
      log.warn({ userId: user.id, failures, locked: failures >= LOCK_AFTER_FAILURES }, 'Sign-in failed: wrong password');
      throw new AppError('LOGIN_FAILED');
    }

    await authRepository.clearFailedLogins(user.id);
    log.info({ userId: user.id, role: user.role }, 'Signed in');
    return { id: user.id, name: user.name, email: user.email, role: user.role, departmentId: user.departmentId, allowedDepartmentIds: user.allowedDepartments.map((row) => row.departmentId), mustChangePassword: user.mustChangePassword };
  },

  /**
   * The signed-in person changes their own password. The current one is asked for even on the
   * forced first change, so a session left open on a shared computer cannot be used to take the
   * account over. Every other session of the account is signed out.
   */
  async changePassword(userId: number, input: ChangePasswordInput, currentSessionId: string) {
    const account = await authRepository.findPasswordHash(userId);
    if (!account?.active) throw new AppError('UNAUTHENTICATED');
    if (!await argon2.verify(account.passwordHash, input.currentPassword)) {
      log.warn({ userId }, 'Password change refused: wrong current password');
      throw new AppError('CURRENT_PASSWORD_INCORRECT');
    }
    if (input.newPassword === input.currentPassword) throw new AppError('PASSWORD_UNCHANGED');
    const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
    await authRepository.savePassword(userId, account.role, passwordHash);
    await authRepository.endSessions(userId, currentSessionId);
    log.info({ userId }, 'Password changed');
  },

  /** Roles a person can be given. SYSTEM is the worker's own identity and is never offered. */
  assignableRoles() {
    return Object.values(Role).filter((role) => role !== 'SYSTEM');
  },
};
