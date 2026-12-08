/**
 * AUTH ROUTES — mounted at /api/auth.
 *
 *   GET  /csrf     start a session and get the CSRF token          (public)
 *   POST /login    sign in                       (public, limited per address and per account)
 *   GET  /me       the signed-in account                            (signed in)
 *   POST /logout   sign out                                         (signed in)
 *   POST /change-password  set your own password     (signed in, also while a change is forced)
 *   GET  /roles    the roles an account can have                    (public)
 */
import { Router } from 'express';
import { requireSignedIn } from '../../common/middleware/auth.middleware.js';
import { loginAccountLimit, loginIpLimit, passwordChangeLimit } from '../../common/middleware/rate-limit.middleware.js';
import { authController } from './auth.controller.js';

export const authRouter = Router();

authRouter.get('/csrf', authController.csrf);
// Both limits must pass: the high per-address cap first, then the tight per-account one.
authRouter.post('/login', loginIpLimit, loginAccountLimit, authController.login);
// These three must work while a password change is forced, so they use requireSignedIn.
authRouter.get('/me', requireSignedIn, authController.me);
authRouter.post('/logout', requireSignedIn, authController.logout);
authRouter.post('/change-password', requireSignedIn, passwordChangeLimit, authController.changePassword);
authRouter.get('/roles', authController.roles);
