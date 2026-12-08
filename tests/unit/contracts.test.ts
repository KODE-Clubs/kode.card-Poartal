import assert from 'node:assert/strict';
import test from 'node:test';
import { createCardRequestSchema, updateCardRequestSchema, settingsSchema, RECIPIENT_STAGES } from '@kode/shared';
import { deliveryBlock, normalizeSettings } from '../../apps/api/src/modules/admin/settings.service.js';

test('request contract trims values and rejects invalid IDs and empty fields', () => {
  const good = createCardRequestSchema.parse({ employeeId: ' 1234 ', firstName: ' Sara ', lastName: ' Ahmed ', jobTitleId: '7', departmentId: '2', staffLevel: 'MANAGER' });
  // Every staff ID now carries the `ID#` prefix, whatever the coordinator typed, and the number
  // itself is exactly four digits; see test/employee-id.test.ts for the rule itself.
  assert.equal(good.employeeId, 'ID#1234');
  assert.equal(good.departmentId, 2);
  assert.equal(good.jobTitleId, 7, 'a job title is chosen by id from the department list');
  assert.equal(good.staffLevel, 'MANAGER');
  assert.equal(createCardRequestSchema.safeParse({ employeeId: '', firstName: '', lastName: '', jobTitleId: 0, departmentId: 0, staffLevel: '' }).success, false);
  assert.equal(createCardRequestSchema.safeParse({ employeeId: '1234', firstName: 'Sara', lastName: 'Ahmed', jobTitleId: 7, departmentId: 2, staffLevel: 'Chief' }).success, false, 'only the four agreed levels are accepted');
});

test('a fix-and-resubmit edit needs the version, at least one field and nothing else', () => {
  assert.equal(updateCardRequestSchema.safeParse({ version: 2, firstName: 'Sara' }).success, true);
  assert.equal(updateCardRequestSchema.safeParse({ version: 2 }).success, false, 'an edit must change something');
  assert.equal(updateCardRequestSchema.safeParse({ version: 2, status: 'PRINTED' }).success, false, 'unknown keys are rejected');
  assert.equal(updateCardRequestSchema.safeParse({ firstName: 'Sara' }).success, false, 'the optimistic lock is required');
});

const validSettings = {
  recipients: { hr: 'hr@example.com', marketing: 'design@example.com', it: 'it@example.com', admin: '' },
  mailFrom: 'cards@example.com',
  publicBaseUrl: 'https://cards.example.com', notificationsEnabled: true, remindersEnabled: true,
  reminderHours: 48, hrMayEdit: true, workflowEndpoints: { eventRouter: '/webhook/portal-events' },
};

test('Admin settings accept safe internal webhook paths and reject external destinations', () => {
  assert.equal(settingsSchema.safeParse(validSettings).success, true);
  assert.equal(settingsSchema.safeParse({ ...validSettings, workflowEndpoints: { ...validSettings.workflowEndpoints, eventRouter: 'https://attacker.example/hook' } }).success, false);
  assert.equal(settingsSchema.safeParse({ ...validSettings, reminderHours: 0 }).success, false);
});

test('each stage has its own recipient address and nothing else is accepted in its place', () => {
  assert.deepEqual(RECIPIENT_STAGES, ['hr', 'marketing', 'it', 'admin']);
  assert.equal(settingsSchema.safeParse({ ...validSettings, recipients: { ...validSettings.recipients, it: 'not-an-address' } }).success, false, 'a stage address must be an email address');
  assert.equal(settingsSchema.safeParse({ ...validSettings, recipients: { ...validSettings.recipients, groupMailbox: 'cards@example.com' } }).success, false, 'the old shared mailbox field is gone');
  const withoutRecipients: Record<string, unknown> = { ...validSettings };
  delete withoutRecipients['recipients'];
  assert.equal(settingsSchema.safeParse(withoutRecipients).success, false, 'the recipients block is required');
});

test('settings written before the per-stage split still name the same people', () => {
  // A portal configured in Phase A to C stored one shared mailbox and an Admin address.
  const legacy = normalizeSettings({ groupMailbox: 'cards@example.com', adminEmail: 'admin@example.com', mailFrom: 'cards@example.com', reminderHours: 24 });
  assert.deepEqual(legacy.recipients, { hr: 'cards@example.com', marketing: 'cards@example.com', it: 'cards@example.com', admin: 'admin@example.com' });
  assert.equal(legacy.reminderHours, 24);
  assert.equal(legacy.hrMayEdit, true, 'HR editing stays on unless it was switched off');
  assert.equal(legacy.workflowEndpoints.eventRouter, '/webhook/portal-events');
  // A stage address that has been set wins over the old shared value.
  const split = normalizeSettings({ groupMailbox: 'cards@example.com', recipients: { it: 'it@example.com' } });
  assert.equal(split.recipients.it, 'it@example.com');
  assert.equal(split.recipients.hr, 'cards@example.com');
  // Nonsense in the stored row never crashes the portal.
  assert.deepEqual(normalizeSettings(null).recipients, { hr: '', marketing: '', it: '', admin: '' });
  assert.equal(normalizeSettings({ reminderHours: 5000 }).reminderHours, 48, 'an impossible interval falls back to the default');
});

test('what goes to the workflow carries the addresses and never a credential', () => {
  const delivery = deliveryBlock(normalizeSettings({ recipients: { hr: 'hr@example.com' }, mailFrom: 'cards@example.com' }));
  assert.equal(delivery.recipients.hr, 'hr@example.com');
  assert.equal(delivery.mailFrom, 'cards@example.com');
  assert.deepEqual(Object.keys(delivery).sort(), ['mailFrom', 'notificationsEnabled', 'publicBaseUrl', 'recipients', 'reminderHours', 'workflowEndpoints']);
});
