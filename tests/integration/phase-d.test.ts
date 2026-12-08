import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { NotificationStatus } from '../../apps/api/src/generated/prisma/client.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

const staffPhoto = () => sharp({ create: { width: 1112, height: 1182, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: 'coordinator' | 'hr' | 'marketing' | 'it' | 'admin') {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

const STAGE_ADDRESSES = { hr: 'hr@example.com', marketing: 'design@example.com', it: 'it-print@example.com', admin: 'admin@example.com' };

async function saveRecipients(recipients: Partial<typeof STAGE_ADDRESSES> = STAGE_ADDRESSES) {
  const admin = await signIn('admin');
  const current = await admin.request('/api/admin/settings');
  const saved = await admin.request('/api/admin/settings', { method: 'PATCH', json: {
    ...current.body.settings,
    recipients: { hr: '', marketing: '', it: '', admin: '', ...recipients },
    mailFrom: 'cards@example.com',
  } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  return { admin, settings: saved.body.settings };
}

async function submitted(employeeId = '8001') {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: {
    employeeId, firstName: 'Sara', lastName: 'Ahmed', jobTitleId: people.coachTitle.id,
    departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR',
  } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.item.id as number;
  const uploaded = await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  const sent = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: uploaded.body.item.version } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  return { coordinator, id, version: sent.body.item.version as number };
}

test('the Admin saves one recipient address per stage and they reach the workflow payload', async () => {
  const { settings } = await saveRecipients();
  assert.deepEqual(settings.recipients, STAGE_ADDRESSES);
  assert.equal(settings.mailFrom, 'cards@example.com');

  const { id } = await submitted();
  const notification = await prisma.notification.findFirstOrThrow({ where: { requestId: id }, orderBy: { id: 'asc' } });
  const payload = notification.payload as Record<string, any>;
  assert.equal(payload['event'], 'request.submitted');
  assert.deepEqual(payload['delivery'].recipients, STAGE_ADDRESSES, 'the workflow decides who to email from these');
  assert.equal(payload['delivery'].mailFrom, 'cards@example.com');
  // Credentials and secrets never travel with an event (addendum v2, section 9).
  const serialised = JSON.stringify(payload);
  for (const secret of ['PORTAL_WEBHOOK_SECRET', 'passwordHash', 'SESSION_SECRET', 'DATABASE_URL']) {
    assert.equal(serialised.includes(secret), false, `${secret} must not be in the payload`);
  }
});

test('an address must be an email address and only the Admin may change one', async () => {
  const admin = await signIn('admin');
  const current = await admin.request('/api/admin/settings');
  const bad = await admin.request('/api/admin/settings', { method: 'PATCH', json: { ...current.body.settings, recipients: { ...current.body.settings.recipients, it: 'print-room' } } });
  assert.equal(bad.status, 400, JSON.stringify(bad.body));

  for (const who of ['hr', 'marketing', 'it', 'coordinator'] as const) {
    const other = await signIn(who);
    const refused = await other.request('/api/admin/settings', { method: 'PATCH', json: current.body.settings });
    assert.equal(refused.status, 403, `${who} must not change the email settings`);
    assert.equal((await other.request('/api/admin/dashboard')).status, 403, `${who} must not read the Admin dashboard`);
  }
});

test('the dashboard counts what each stage is waiting on and names an unset address', async () => {
  await saveRecipients({ hr: 'hr@example.com', marketing: 'design@example.com' });
  await submitted('8010');
  await submitted('8011');

  const admin = await signIn('admin');
  const dashboard = await admin.request('/api/admin/dashboard');
  assert.equal(dashboard.status, 200, JSON.stringify(dashboard.body));
  const hrQueue = dashboard.body.queues.find((queue: any) => queue.status === 'PENDING_HR');
  assert.equal(hrQueue.count, 2, 'both requests are waiting for HR');
  assert.equal(hrQueue.recipient, 'hr@example.com');
  assert.ok(hrQueue.oldestHours !== null && hrQueue.oldestHours < 1, 'the wait is measured from the last change');
  assert.equal(dashboard.body.queues.find((queue: any) => queue.status === 'PENDING_MARKETING').count, 0);
  assert.equal(dashboard.body.totals.requests, 2);
  assert.deepEqual(dashboard.body.email.missingRecipients, ['it', 'admin'], 'the Admin is told which stages cannot be emailed yet');
  assert.equal(dashboard.body.email.pending, 2, 'both submit emails are queued');
  assert.equal(dashboard.body.email.failed, 0);
});

test('a failed email can be sent again from the Admin console, and a sent one cannot', async () => {
  const { id } = await submitted('8020');
  const queued = await prisma.notification.findFirstOrThrow({ where: { requestId: id } });
  await prisma.notification.update({ where: { id: queued.id }, data: { status: NotificationStatus.FAILED, attempts: 8, lastError: 'Workflow returned 500 unknown', availableAt: new Date(Date.now() + 6 * 3_600_000) } });

  const admin = await signIn('admin');
  const beforeRetry = await admin.request('/api/admin/dashboard');
  assert.equal(beforeRetry.body.email.failed, 1);
  assert.equal(beforeRetry.body.email.failures[0].id, queued.id);
  assert.equal(beforeRetry.body.email.failures[0].lastError, 'Workflow returned 500 unknown');

  const retried = await admin.request(`/api/admin/notifications/${queued.id}/retry`, { method: 'POST' });
  assert.equal(retried.status, 200, JSON.stringify(retried.body));
  const row = await prisma.notification.findUniqueOrThrow({ where: { id: queued.id } });
  assert.equal(row.status, NotificationStatus.PENDING, 'the row goes back in the queue for the worker');
  assert.equal(row.attempts, 0, 'the retry schedule starts again');
  assert.ok(row.availableAt.getTime() <= Date.now() + 1_000, 'it is due immediately');
  assert.ok(await prisma.auditLog.findFirst({ where: { action: 'ADMIN_NOTIFICATION_RETRIED', entityId: String(queued.id) } }), 'the retry is audited');

  // Retrying an email that already went out would send it twice.
  await prisma.notification.update({ where: { id: queued.id }, data: { status: NotificationStatus.SENT, sentAt: new Date() } });
  const again = await admin.request(`/api/admin/notifications/${queued.id}/retry`, { method: 'POST' });
  assert.equal(again.status, 409, JSON.stringify(again.body));
  assert.equal(again.body.error.code, 'NOTIFICATION_ALREADY_SENT');
  assert.equal((await admin.request('/api/admin/notifications/99999/retry', { method: 'POST' })).status, 404);
});

test('every failed email can be requeued in one go', async () => {
  const first = await submitted('8030');
  const second = await submitted('8031');
  await prisma.notification.updateMany({ where: { requestId: { in: [first.id, second.id] } }, data: { status: NotificationStatus.FAILED, attempts: 8, lastError: 'SMTP refused the message' } });

  const admin = await signIn('admin');
  const result = await admin.request('/api/admin/notifications/retry-failed', { method: 'POST' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.retried, 2);
  assert.equal(await prisma.notification.count({ where: { status: NotificationStatus.FAILED } }), 0);
  assert.equal(await prisma.notification.count({ where: { status: NotificationStatus.PENDING, attempts: 0 } }), 2);

  const empty = await admin.request('/api/admin/notifications/retry-failed', { method: 'POST' });
  assert.equal(empty.body.retried, 0, 'nothing failed, so nothing is requeued');
});

test('the reminder feed hands the workflow the stage addresses and the stale requests', async () => {
  await saveRecipients();
  const { id } = await submitted('8040');
  // Age the request past the reminder interval without touching its status.
  await prisma.cardRequest.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 72 * 3_600_000) } });

  const feed = await fetch(`${server.baseUrl}/internal/stale-requests`, { headers: { 'X-Internal-Key': process.env['PORTAL_INTERNAL_KEY'] ?? '' } });
  assert.equal(feed.status, 200);
  const body = await feed.json() as Record<string, any>;
  assert.equal(body['remindersEnabled'], true);
  assert.deepEqual(body['delivery'].recipients, STAGE_ADDRESSES);
  assert.equal(body['delivery'].reminderHours, 48);
  const waiting = body['items'].find((item: any) => item.id === id);
  assert.equal(waiting.status, 'PENDING_HR');
  assert.ok(waiting.hoursWaiting >= 71, 'the feed says how long the stage has had it');
  assert.ok(String(waiting.link).includes(`/?request=${id}`));

  // Without the internal key the feed is closed, because it names employees.
  assert.equal((await fetch(`${server.baseUrl}/internal/stale-requests`)).status, 401);
});
