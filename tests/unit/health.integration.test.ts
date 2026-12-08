import assert from 'node:assert/strict';
import test from 'node:test';
import { app } from '../../apps/api/src/app.js';

test('HTTP health endpoint returns the API service status', async () => {
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', service: 'kode-card-portal-api' });
    assert.ok(response.headers.get('x-request-id'));
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
