/**
 * THE EXPRESS APP — middleware in the order every request passes through it.
 *
 *   1. request logger   request id + Pino `req.log` + one summary line per call
 *   2. security         helmet headers, CORS for the portal's own origin, JSON body limit
 *   3. rate limit       global per-address safety net
 *   4. session          cookie session stored in Postgres, idle + absolute timeouts
 *   5. CSRF             every POST/PATCH/PUT/DELETE under /api must carry the CSRF token
 *   6. module routers   /api/auth, /api/requests, /api/admin, /internal, health checks
 *   7. 404 + errors     standard error body for anything that went wrong
 *
 * Folder layout (see README "Project structure"):
 *   src/config     environment and logger
 *   src/common     code shared by every module: errors, responses, middleware, utils
 *   src/modules/*  one folder per feature, each split into routes / controller / validation /
 *                  service / repository
 */
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { Pool } from 'pg';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { requestLogger } from './common/middleware/request-logger.middleware.js';
import { globalLimit } from './common/middleware/rate-limit.middleware.js';
import { requireCsrf } from './common/middleware/auth.middleware.js';
import { errorHandler, notFoundHandler } from './common/middleware/error-handler.middleware.js';
import { sendError } from './common/responses/error-response.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { requestRouter } from './modules/requests/requests.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { internalRouter } from './modules/internal/internal.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { supportRouter } from './modules/support/support.routes.js';

export const app = express();
app.disable('x-powered-by');
// The proxies in front of the API (TRUST_PROXY_HOPS: Caddy and nginx in Docker), so req.ip is
// the real client address and the per-address limits count people, not the proxy.
app.set('trust proxy', env.TRUST_PROXY_HOPS);

// 1. Logging first, so even a request that fails in later middleware has an id and a log line.
app.use(requestLogger);

// 2. Security headers, CORS and body parsing.
app.use(helmet());
app.use(cors({ origin: env.WEB_ORIGIN, credentials: true, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] }));
app.use(express.json({ limit: '1mb' }));

// 3. Global rate limit.
app.use(globalLimit);

// 4. Sessions, stored in Postgres so they survive an API restart.
const sessionPool = new Pool({ connectionString: env.DATABASE_URL, max: 5 });
// A pg Pool emits 'error' when an idle connection drops (a database restart, a network blip).
// With no listener, Node turns that into an uncaught exception and the whole API exits, which is
// how a brief Postgres restart used to take the portal down. The pool replaces the connection by
// itself; all this has to do is notice.
sessionPool.on('error', (error) => logger.error({ err: error }, 'Session store connection dropped; the pool will reconnect'));
const PgSession = connectPgSimple(session);
app.use(session({
  store: new PgSession({ pool: sessionPool, tableName: 'user_sessions', createTableIfMissing: true }),
  name: env.SESSION_COOKIE_NAME,
  secret: env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  // rolling: every request renews the cookie, so the idle window is an idle timeout rather than a
  // hard cut-off in the middle of someone's work (architecture 6.1).
  rolling: true,
  cookie: { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'strict', maxAge: env.SESSION_IDLE_MINUTES * 60_000 },
}));

/** An absolute cap on a session's life, however active it is (SESSION_ABSOLUTE_HOURS). */
app.use((req, res, next) => {
  if (!req.session.userId) return next();
  req.session.startedAt ??= Date.now();
  if (Date.now() - req.session.startedAt > env.SESSION_ABSOLUTE_HOURS * 3_600_000) {
    req.log.info({ userId: req.session.userId }, 'Session reached its absolute lifetime');
    return req.session.destroy(() => {
      res.clearCookie(env.SESSION_COOKIE_NAME);
      sendError(res, 'SESSION_EXPIRED', { requestId: req.id });
    });
  }
  next();
});

// 5. CSRF for every state-changing /api call (GET /api/auth/csrf is exempt: it is a GET).
app.use('/api', requireCsrf);

// 6. Feature modules.
app.use('/api/auth', authRouter);
app.use('/api/requests', requestRouter);
app.use('/api/admin', adminRouter);
app.use('/api/support', supportRouter);
app.use('/internal', internalRouter);
app.use(healthRouter);

// 7. Nothing matched → 404; anything thrown → the standard error body.
app.use(notFoundHandler);
app.use(errorHandler);
