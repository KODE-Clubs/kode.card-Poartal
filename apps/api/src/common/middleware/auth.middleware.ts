/**
 * AUTH MIDDLEWARE — who is calling, and are they allowed to?
 *
 *   requireAuth          the caller must have a signed-in, active account that is not waiting to
 *                        change its password. Sets `req.user`. Used by every route but three.
 *   requireSignedIn      the same, but also lets in an account that must change its password.
 *                        Only /auth/me, /auth/logout and /auth/change-password use it, so a
 *                        person with a temporary password can do nothing else until it is changed.
 *   requireRoles(...)    the signed-in caller must hold one of these roles. Use after requireAuth.
 *   requireCsrf          every state-changing call (POST/PATCH/PUT/DELETE) must echo the CSRF token
 *                        the browser received from GET /api/auth/csrf, in the X-CSRF-Token header.
 */
import type { RequestHandler } from 'express';
import { timingSafeEqual } from 'node:crypto';
import type { Role } from '../../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { authRepository } from '../../modules/auth/auth.repository.js';

/** The signed-in person, as every controller sees them on `req.user`. */
/// `allowedDepartmentIds` is the Coordinator's ticked checklist (empty = home department only); see department-access.ts.
export type UserSession = { id: number; name: string; email: string; role: Role; departmentId: number | null; allowedDepartmentIds: number[]; mustChangePassword: boolean };
declare module 'express-serve-static-core' { interface Request { user?: UserSession } }

function authenticate(allowPendingPasswordChange: boolean): RequestHandler {
  return async (req, _res, next) => {
    if (!req.session.userId) return next(new AppError('UNAUTHENTICATED'));
    // The account is re-read on every call, so disabling someone takes effect immediately rather
    // than when their session happens to expire.
    const user = await authRepository.findSessionUser(req.session.userId);
    if (!user?.active) return next(new AppError('UNAUTHENTICATED'));
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role, departmentId: user.departmentId, allowedDepartmentIds: user.allowedDepartments.map((row) => row.departmentId), mustChangePassword: user.mustChangePassword };
    // From here on, every log line for this request also says who made it.
    if (req.log) req.log = req.log.child({ userId: user.id, role: user.role });
    // The web app shows only the change-password screen in this state; this is the server's half
    // of the same gate, so the rule cannot be skipped by calling the API directly.
    if (user.mustChangePassword && !allowPendingPasswordChange) return next(new AppError('PASSWORD_CHANGE_REQUIRED'));
    next();
  };
}

export const requireAuth: RequestHandler = authenticate(false);
export const requireSignedIn: RequestHandler = authenticate(true);

export function requireRoles(...roles: Role[]): RequestHandler {
  return (req, _res, next) => req.user && roles.includes(req.user.role) ? next() : next(new AppError('FORBIDDEN'));
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = Buffer.from(req.session.csrfToken ?? '');
  const supplied = Buffer.from(req.get('x-csrf-token') ?? '');
  // Compared in constant time so the token cannot be guessed one character at a time.
  if (!expected.length || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return next(new AppError('CSRF_INVALID'));
  }
  next();
};
