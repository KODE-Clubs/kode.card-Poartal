import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/// The API must refuse to start on a bad configuration rather than run half-configured. Each case
/// starts a fresh process, because the configuration is read once when the module loads.
const envModule = fileURLToPath(new URL('../../apps/api/src/config/env.ts', import.meta.url));
const base = {
  PATH: process.env.PATH ?? '', NODE_ENV: 'test', DATABASE_URL: 'postgresql://u@127.0.0.1:1/x?schema=public',
  SESSION_SECRET: 'a'.repeat(32), PORTAL_WEBHOOK_SECRET: 'b'.repeat(24), PORTAL_INTERNAL_KEY: 'c'.repeat(24),
};
function load(overrides: Record<string, string>) {
  return spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `import(${JSON.stringify(pathToFileURL(envModule).href)}).then((m) => console.log(JSON.stringify({ hops: m.env.TRUST_PROXY_HOPS, limit: m.env.RATE_LIMIT_LOGIN_PER_ACCOUNT })))`],
    { env: { ...base, ...overrides }, encoding: 'utf8', cwd: fileURLToPath(new URL('../../apps/api/', import.meta.url)) });
}

test('a valid configuration loads with the documented defaults', () => {
  const run = load({});
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout.trim().split('\n').pop()!), { hops: 1, limit: 5 });
});
test('a short session secret stops the API from starting', () => {
  const run = load({ SESSION_SECRET: 'too-short' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Invalid environment configuration/);
});
test('a missing database address stops the API from starting', () => {
  const run = load({ DATABASE_URL: '' });
  assert.equal(run.status, 1);
});
test('production refuses the built-in Admin password', () => {
  const run = load({ NODE_ENV: 'production', INITIAL_ADMIN_PASSWORD: 'ChangeMeAdminPassword!2026' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /INITIAL_ADMIN_PASSWORD must be changed/);
});
