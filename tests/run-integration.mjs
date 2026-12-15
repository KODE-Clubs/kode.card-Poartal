// Runs the integration tests: the real Express app, the real middleware and a real PostgreSQL.
//
//   TEST_DATABASE_URL=postgresql://kode:password@localhost:5432/kode_cards_test npm run test:integration
//
// They truncate tables, so they must never touch the working database: the runner sets
// DATABASE_URL for the child process only, from TEST_DATABASE_URL, and skips when it is not set.
// Setting it inside the runner also keeps the command the same on Windows, macOS and Linux.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('../apps/api/', import.meta.url));
const shell = process.platform === 'win32';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  console.info('Skipping integration tests: set TEST_DATABASE_URL to an empty test database to run them.');
  console.info('Example: TEST_DATABASE_URL=postgresql://kode:password@localhost:5432/kode_cards_test');
  process.exit(0);
}

const env = {
  ...process.env,
  DATABASE_URL: testDatabaseUrl,
  NODE_ENV: 'test',
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'silent',
  UPLOAD_DIR: process.env.TEST_UPLOAD_DIR ?? './uploads-test',
  SESSION_SECRET: process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-characters',
  PORTAL_WEBHOOK_SECRET: process.env.PORTAL_WEBHOOK_SECRET ?? 'test-webhook-secret-value-123456',
  PORTAL_INTERNAL_KEY: process.env.PORTAL_INTERNAL_KEY ?? 'test-internal-key-value-12345678',
  // Nothing may reach the real automation from a test run.
  N8N_BASE_URL: 'http://127.0.0.1:1',
  // The card-PDF tests start a stand-in for Gotenberg on this port.
  GOTENBERG_URL: 'http://127.0.0.1:39871',
};

const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: apiDir, stdio: 'inherit', env, shell });
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

// The workflow and permission tests sign in far more often than a person would, so they run with
// generous limits; the rate-limit tests then run on their own with the documented values.
const relaxed = { ...env, RATE_LIMIT_GLOBAL_PER_MINUTE: '100000', RATE_LIMIT_LOGIN_PER_ACCOUNT: '100000', RATE_LIMIT_LOGIN_PER_IP: '100000', RATE_LIMIT_UPLOADS_PER_HOUR: '100000' };
const run = spawnSync('npx', ['tsx', '--test', '--test-concurrency=1', '../../tests/integration/*.test.ts'], { cwd: apiDir, stdio: 'inherit', env: relaxed, shell });
if (run.status !== 0) process.exit(run.status ?? 1);

const limits = spawnSync('npx', ['tsx', '--test', '--test-concurrency=1', '../../tests/integration-limits/*.test.ts'], { cwd: apiDir, stdio: 'inherit', env, shell });
process.exit(limits.status ?? 1);
