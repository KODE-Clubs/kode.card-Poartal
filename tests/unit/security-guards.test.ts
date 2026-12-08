import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsSchema } from '@kode/shared';
import { absoluteStoragePath, storageRoot } from '../../apps/api/src/common/utils/storage.js';
import { allowedAddress } from '../../apps/api/src/modules/internal/internal.middleware.js';
import { photoQuerySchema } from '../../apps/api/src/modules/requests/requests.validation.js';
import { ERROR_CATALOG } from '../../apps/api/src/common/responses/error-response.js';

test('a stored file key can never point outside the upload folder', () => {
  assert.ok(absoluteStoragePath('photos/12/ORIGINAL-ab.jpg').startsWith(storageRoot));
  for (const key of ['../.env', '../../etc/passwd', 'photos/../../secret', '..\\..\\windows']) {
    assert.throws(() => absoluteStoragePath(key), (error: { code?: string }) => error.code === 'STORAGE_KEY_INVALID', key);
  }
});

test('the internal routes accept only the configured networks', () => {
  assert.equal(allowedAddress('127.0.0.1'), true);
  assert.equal(allowedAddress('::1'), true);
  assert.equal(allowedAddress('::ffff:172.20.0.5'), true, 'a Docker address inside 172.16.0.0/12');
  assert.equal(allowedAddress('172.32.0.1'), false, 'just outside 172.16.0.0/12');
  assert.equal(allowedAddress('8.8.8.8'), false);
  assert.equal(allowedAddress('not-an-ip'), false);
  assert.equal(allowedAddress(''), false);
});

test('"download=0" means do not download (it used to be read as yes)', () => {
  assert.equal(photoQuerySchema.parse({}).download, false);
  assert.equal(photoQuerySchema.parse({ download: '1' }).download, true);
  assert.equal(photoQuerySchema.parse({ download: 'true' }).download, true);
  assert.equal(photoQuerySchema.parse({ download: '0' }).download, false);
  assert.equal(photoQuerySchema.parse({ download: 'false' }).download, false);
  assert.equal(photoQuerySchema.safeParse({ download: 'maybe' }).success, false);
  assert.equal(photoQuerySchema.safeParse({ kind: 'secret' }).success, false);
});

test('the public portal address must be http or https, because it becomes every email link', () => {
  const settings = {
    recipients: { hr: '', marketing: '', it: '', admin: '' }, mailFrom: '', notificationsEnabled: true,
    remindersEnabled: true, reminderHours: 48, hrMayEdit: true, workflowEndpoints: { eventRouter: '/webhook/portal-events' },
  };
  assert.equal(settingsSchema.safeParse({ ...settings, publicBaseUrl: 'https://cards.kodesportsclub.local' }).success, true);
  assert.equal(settingsSchema.safeParse({ ...settings, publicBaseUrl: 'javascript:alert(1)' }).success, false);
  assert.equal(settingsSchema.safeParse({ ...settings, publicBaseUrl: 'ftp://files.example.com' }).success, false);
  assert.equal(settingsSchema.safeParse({ ...settings, publicBaseUrl: 'https://x', workflowEndpoints: { eventRouter: 'http://evil.example.com/hook' } }).success, false, 'the webhook stays a path on n8n');
});

test('the password errors have the statuses the web app expects', () => {
  assert.equal(ERROR_CATALOG.PASSWORD_CHANGE_REQUIRED.status, 403);
  assert.equal(ERROR_CATALOG.CURRENT_PASSWORD_INCORRECT.status, 400);
  assert.equal(ERROR_CATALOG.PASSWORD_UNCHANGED.status, 400);
});
