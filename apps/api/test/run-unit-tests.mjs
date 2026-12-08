// Runs the tests that need no database.
//
// Two of them import the API's validated configuration, so the runner supplies placeholder values.
// That keeps `npm test` working on a fresh clone, before anyone has written a .env file, and stops
// a developer's own settings from changing the result.
import { spawnSync } from 'node:child_process';

const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://unit-tests@127.0.0.1:1/unit-tests?schema=public',
  SESSION_SECRET: process.env.SESSION_SECRET ?? 'unit-test-session-secret-32-characters',
  PORTAL_WEBHOOK_SECRET: process.env.PORTAL_WEBHOOK_SECRET ?? 'unit-test-webhook-secret-123456',
  PORTAL_INTERNAL_KEY: process.env.PORTAL_INTERNAL_KEY ?? 'unit-test-internal-key-123456',
  N8N_BASE_URL: 'http://127.0.0.1:1',
};

const run = spawnSync('npx', ['tsx', '--test', 'test/*.test.ts'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
process.exit(run.status ?? 1);
