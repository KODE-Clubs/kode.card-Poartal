// Runs the unit tests: no database, no network, no Docker.
//
//   npm run test:unit            (from the repository root)
//
// Some of them import the API's validated configuration, so the runner supplies placeholder values.
// That keeps the command working on a fresh clone, before anyone has written a .env file, and stops
// a developer's own settings from changing the result.
//
// The tests run from apps/api, because that is where tsx and the API's own dependencies are
// installed; the test files themselves live here, in tests/unit.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('../apps/api/', import.meta.url));

const env = {
  ...process.env,
  NODE_ENV: 'test',
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'silent',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://unit-tests@127.0.0.1:1/unit-tests?schema=public',
  SESSION_SECRET: process.env.SESSION_SECRET ?? 'unit-test-session-secret-32-characters',
  PORTAL_WEBHOOK_SECRET: process.env.PORTAL_WEBHOOK_SECRET ?? 'unit-test-webhook-secret-123456',
  PORTAL_INTERNAL_KEY: process.env.PORTAL_INTERNAL_KEY ?? 'unit-test-internal-key-123456',
  N8N_BASE_URL: 'http://127.0.0.1:1',
};

const run = spawnSync('npx', ['tsx', '--test', '--test-concurrency=1', '../../tests/unit/*.test.ts'], { cwd: apiDir, stdio: 'inherit', env, shell: process.platform === 'win32' });
process.exit(run.status ?? 1);
