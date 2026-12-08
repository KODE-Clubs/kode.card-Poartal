/**
 * AUTH CONTROLLER — turns HTTP calls into service calls and service results into responses.
 * Express 5 sends any thrown error to the error handler, so there is no try/catch here.
 */
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { sendNoContent, sendOk, SUCCESS_MESSAGES } from '../../common/responses/success-response.js';
import { authService } from './auth.service.js';
import { changePasswordSchema, loginSchema } from './auth.validation.js';

/** Session methods are callback-based; these wrappers let us `await` them. */
const regenerateSession = (req: Request) => new Promise<void>((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
const destroySession = (req: Request) => new Promise<void>((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
const newCsrfToken = () => randomBytes(32).toString('hex');

export const authController = {
  /** GET /api/auth/csrf — hands the browser the token it must echo on every POST/PATCH/PUT/DELETE. */
  csrf(req: Request, res: Response) {
    req.session.csrfToken ??= newCsrfToken();
    sendOk(res, { csrfToken: req.session.csrfToken });
  },

  /** POST /api/auth/login */
  async login(req: Request, res: Response) {
    const input = loginSchema.parse(req.body);
    const user = await authService.verifyCredentials(input);
    // A fresh session id on sign-in stops session-fixation attacks; a fresh CSRF token goes with it.
    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.csrfToken = newCsrfToken();
    sendOk(res, { user, csrfToken: req.session.csrfToken }, SUCCESS_MESSAGES.SIGNED_IN);
  },

  /** GET /api/auth/me — who is signed in (requireAuth has already loaded them). */
  me(req: Request, res: Response) {
    sendOk(res, { user: req.user });
  },

  /** POST /api/auth/change-password — the signed-in person sets their own password. */
  async changePassword(req: Request, res: Response) {
    const input = changePasswordSchema.parse(req.body);
    await authService.changePassword(req.user!.id, input, req.sessionID);
    sendOk(res, { user: { ...req.user!, mustChangePassword: false } }, SUCCESS_MESSAGES.PASSWORD_CHANGED);
  },

  /** POST /api/auth/logout */
  async logout(req: Request, res: Response) {
    req.log.info({ userId: req.user?.id }, 'Signed out');
    await destroySession(req);
    sendNoContent(res);
  },

  /** GET /api/auth/roles */
  roles(_req: Request, res: Response) {
    sendOk(res, { roles: authService.assignableRoles() });
  },
};
