import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import argon2 from 'argon2';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { Role } from '../../apps/api/src/generated/prisma/client.js';
import { dispatchOne } from '../../apps/api/src/modules/outbox/dispatch.js';
import { resetDatabase } from './helpers.js';

after(async () => { await prisma.$disconnect(); });

/// n8n is not running in this test, so every delivery attempt fails. That is exactly the case the
/// retry rules exist for.
async function queueNotification(event = 'request.submitted') {
  const department = await prisma.department.create({ data: { name: `Dept ${Math.random()}` } });
  const user = await prisma.user.create({ data: { email: `c${Math.random()}@example.com`, name: 'C', passwordHash: await argon2.hash('TestPassword!2026', { type: argon2.argon2id }), role: Role.COORDINATOR, departmentId: department.id } });
  const request = await prisma.cardRequest.create({ data: { employeeId: `E-${Math.random()}`, firstName: 'A', lastName: 'B', jobTitle: 'Coach', departmentId: department.id, staffLevel: 'WHITE_COLLAR', createdById: user.id, inputSnapshot: {} } });
  return prisma.notification.create({ data: { requestId: request.id, event, idempotencyKey: `${event}:${request.id}:1`, payload: { event, request: { id: request.id, link: 'https://portal.example/requests/1' } } } });
}

beforeEach(async () => { await resetDatabase(); });

test('a failed delivery waits one minute before the next attempt and is never lost', async () => {
  const queued = await queueNotification();
  assert.equal(await dispatchOne(), true);
  const afterFirst = await prisma.notification.findUniqueOrThrow({ where: { id: queued.id } });
  assert.equal(afterFirst.status, 'PENDING', 'the row goes back in the queue');
  assert.equal(afterFirst.attempts, 1);
  assert.ok(afterFirst.lastError, 'the failure is recorded for the Admin');
  const waitMinutes = (afterFirst.availableAt.getTime() - Date.now()) / 60_000;
  assert.ok(waitMinutes > 0.5 && waitMinutes <= 1.1, `expected about a minute, got ${waitMinutes}`);

  // Nothing is picked up again until that minute has passed.
  assert.equal(await dispatchOne(), false);
});

test('a row left in PROCESSING by a killed worker is picked up again after its lease', async () => {
  const queued = await queueNotification();
  await prisma.notification.update({ where: { id: queued.id }, data: { status: 'PROCESSING', attempts: 1, availableAt: new Date(Date.now() - 60_000) } });
  assert.equal(await dispatchOne(), true, 'the expired lease is reclaimed');
  const reclaimed = await prisma.notification.findUniqueOrThrow({ where: { id: queued.id } });
  assert.equal(reclaimed.attempts, 2);
  assert.equal(reclaimed.status, 'PENDING');
});

test('a notification that keeps failing stops after eight attempts and is kept for the Admin', async () => {
  const queued = await queueNotification('request.ready_to_print');
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    await prisma.notification.update({ where: { id: queued.id }, data: { availableAt: new Date(Date.now() - 1_000) } });
    await dispatchOne();
  }
  const exhausted = await prisma.notification.findUniqueOrThrow({ where: { id: queued.id } });
  assert.equal(exhausted.status, 'FAILED');
  assert.equal(exhausted.attempts, 8, 'eight attempts, as the architecture requires');
  assert.ok(exhausted.lastError, 'the reason is kept so the Admin can see why it failed');
  // The card itself is untouched: there is no build to fail any more, only an email to retry.
  const request = await prisma.cardRequest.findUniqueOrThrow({ where: { id: queued.requestId } });
  assert.equal(request.status, 'DRAFT');
});
