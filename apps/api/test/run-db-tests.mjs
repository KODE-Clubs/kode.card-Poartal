// Runs the database-backed tests against TEST_DATABASE_URL.
//
// Those tests truncate tables, so they must never touch the working database. The runner sets
// DATABASE_URL for the child process only, which also keeps the command identical on Windows,
// macOS and Linux (no "VAR=value command" shell syntax).
import { spawnSync } from 'node:child_process';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  console.info('Skipping database tests: set TEST_DATABASE_URL to an empty test database to run them.');
  console.info('Example: TEST_DATABASE_URL=postgresql://kode:password@localhost:5432/kode_cards_test');
  process.exit(0);
}

const env = {
  ...process.env,
  DATABASE_URL: testDatabaseUrl,
  NODE_ENV: 'test',
  UPLOAD_DIR: process.env.TEST_UPLOAD_DIR ?? './uploads-test',
  SESSION_SECRET: process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-characters',
  PORTAL_WEBHOOK_SECRET: process.env.PORTAL_WEBHOOK_SECRET ?? 'test-webhook-secret-value-123456',
  PORTAL_INTERNAL_KEY: process.env.PORTAL_INTERNAL_KEY ?? 'test-internal-key-value-12345678',
  // Nothing may reach the real automation from a test run.
  N8N_BASE_URL: 'http://127.0.0.1:1',
};

const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

// The workflow and permission tests sign in far more often than a person would, so they run with
// generous limits; the rate-limit test then runs on its own with the documented values.
const relaxed = { ...env, RATE_LIMIT_GLOBAL_PER_MINUTE: '100000', RATE_LIMIT_LOGIN_PER_ACCOUNT: '100000', RATE_LIMIT_LOGIN_PER_IP: '100000', RATE_LIMIT_UPLOADS_PER_HOUR: '100000' };
const run = spawnSync('npx', ['tsx', '--test', '--test-concurrency=1', 'test/db/*.test.ts'], { stdio: 'inherit', env: relaxed, shell: process.platform === 'win32' });
if (run.status !== 0) process.exit(run.status ?? 1);

const limits = spawnSync('npx', ['tsx', '--test', 'test/db-limits/*.test.ts'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
process.exit(limits.status ?? 1);
