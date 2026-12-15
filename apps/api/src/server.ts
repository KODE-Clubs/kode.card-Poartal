/**
 * API ENTRY POINT — starts the HTTP server and shuts it down cleanly.
 *
 * On SIGINT/SIGTERM (Ctrl+C, `docker compose stop`) the server stops accepting new connections,
 * lets the ones in flight finish, then exits. Crashes that escape every handler are logged at
 * `fatal` before the process exits, so the reason is never lost.
 */
import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';

const server = app.listen(env.PORT, env.HOST, () => logger.info({ host: env.HOST, port: env.PORT, logLevel: env.LOG_LEVEL }, 'API listening'));

// Longer than nginx's keep-alive (75 s), so the API never closes a connection nginx is about to
// reuse, which shows up as sporadic 502s.
server.keepAliveTimeout = 80_000;
server.headersTimeout = 85_000;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info({ signal }, 'API stopping');
    server.closeIdleConnections();
    server.close(() => {
      logger.info({ signal }, 'API stopped');
      clearTimeout(forceExit);
      process.exit(0);
    });
    // A request that never finishes (a hung PDF render, a stuck download) must not keep the
    // container alive forever; Docker would kill it anyway after its own grace period.
    const forceExit = setTimeout(() => {
      logger.warn({ signal }, 'API did not stop in 15 seconds; exiting anyway');
      process.exit(0);
    }, 15_000);
    forceExit.unref();
  });
}

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Uncaught exception — the API will exit');
  process.exit(1);
});
