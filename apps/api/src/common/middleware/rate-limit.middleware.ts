/**
 * RATE LIMITS (architecture 6.3) — every limiter in the API is built here, so they all answer a
 * throttled caller the same way: HTTP 429 with the standard error body and code RATE_LIMITED,
 * instead of express-rate-limit's default plain-text reply.
 */
import rateLimit, { ipKeyGenerator, type Options } from 'express-rate-limit';
import { sendError } from '../responses/error-response.js';
import { env } from '../../config/env.js';

function limiter(options: Partial<Options> & { message?: string }) {
  const { message, ...rest } = options;
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      req.log?.warn({ path: req.path }, 'Rate limit reached');
      sendError(res, 'RATE_LIMITED', { ...(message ? { message } : {}), requestId: req.id });
    },
    ...rest,
  });
}

/** Every API call, per address. A safety net against runaway scripts. */
export const globalLimit = limiter({ windowMs: 60_000, limit: env.RATE_LIMIT_GLOBAL_PER_MINUTE });

/**
 * SIGN-IN THROTTLING. Two separate limiters guard /api/auth/login, and a caller must pass both.
 *
 *  - Per account: the real anti-guessing limit. Keyed by the email being tried, so moving to
 *    another computer, phone or network does not buy a guesser any more attempts.
 *  - Per address: deliberately much higher. A whole office usually shares one public address, so
 *    a tight per-address limit would lock out everyone because of one person's typo. This one only
 *    catches a flood coming from a single machine.
 *
 * Both skip successful sign-ins (`skipSuccessfulRequests`), so only failures count. Signing in,
 * working, signing out and signing in again never uses up the allowance; wrong passwords do.
 *
 * Alongside these, the auth service locks an account in the database after five wrong passwords
 * (see auth.service.ts and ACCOUNT_LOCK_MINUTES). The limiters throttle, the lock holds across
 * restarts; they are two independent defences on purpose.
 */
const loginWindowMs = env.RATE_LIMIT_LOGIN_WINDOW_MINUTES * 60_000;
const loginWaitMessage = `Too many sign-in attempts. Please wait ${env.RATE_LIMIT_LOGIN_WINDOW_MINUTES} minutes and try again.`;

/** Per account, keyed by the email being tried. */
export const loginAccountLimit = limiter({
  windowMs: loginWindowMs,
  limit: env.RATE_LIMIT_LOGIN_PER_ACCOUNT,
  message: loginWaitMessage,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    // A call with no email at all cannot be grouped by account, so it is counted per address
    // instead. Those calls fail validation anyway; this only stops them sharing one bucket.
    return email ? `account:${email}` : `account-unknown:${ipKeyGenerator(req.ip ?? 'unknown')}`;
  },
});

/** Per address, across every account. The higher overall cap. */
export const loginIpLimit = limiter({
  windowMs: loginWindowMs,
  limit: env.RATE_LIMIT_LOGIN_PER_IP,
  message: loginWaitMessage,
  skipSuccessfulRequests: true,
  // ipKeyGenerator folds an IPv6 address down to its /64 block, so one person with a large IPv6
  // range cannot walk around the limit one address at a time.
  keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`,
});

/**
 * Changing your own password checks the current one, so it is a second place a password can be
 * guessed. Five wrong tries per account in the sign-in window, the same as signing in.
 */
export const passwordChangeLimit = limiter({
  windowMs: loginWindowMs,
  limit: env.RATE_LIMIT_LOGIN_PER_ACCOUNT,
  message: loginWaitMessage,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user?.id ? `password-change:${req.user.id}` : `password-change-ip:${ipKeyGenerator(req.ip ?? 'unknown')}`,
});

/**
 * Photo uploads are the most expensive call in the portal (decode, re-encode, disk write), so they
 * are throttled per signed-in user rather than per address.
 */
export const uploadLimit = limiter({
  windowMs: 60 * 60_000,
  limit: env.RATE_LIMIT_UPLOADS_PER_HOUR,
  message: 'Too many photo uploads this hour. Please wait a little and try again.',
  keyGenerator: (req) => req.user?.id ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`,
});
