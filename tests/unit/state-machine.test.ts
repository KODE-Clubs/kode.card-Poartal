import assert from 'node:assert/strict';
import test from 'node:test';
import { canEditFields, canTransition } from '../../apps/api/src/modules/requests/state-machine.js';

test('HR can approve or return a pending request', () => {
  assert.equal(canTransition('HR', 'PENDING_HR', 'PENDING_MARKETING'), true);
  assert.equal(canTransition('HR', 'PENDING_HR', 'RETURNED'), true);
  assert.equal(canTransition('HR', 'PENDING_HR', 'DRAFT'), false);
});

test('IT marks a ready card printed', () => {
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'PRINTED'), true);
  assert.equal(canTransition('IT', 'PENDING_HR', 'PRINTED'), false);
});

test('the coordinator edits a draft or returned request, and HR only while the card is with HR', () => {
  assert.equal(canEditFields('COORDINATOR', 'DRAFT'), true);
  assert.equal(canEditFields('COORDINATOR', 'RETURNED'), true);
  assert.equal(canEditFields('COORDINATOR', 'PENDING_HR'), false, 'the coordinator loses the data once HR has it');
  assert.equal(canEditFields('HR', 'PENDING_HR'), true, 'HR may correct instead of returning, when the Admin allows it');
  assert.equal(canEditFields('HR', 'PENDING_MARKETING'), false, 'HR only edits while the card is with HR');
  for (const role of ['MARKETING', 'IT', 'SYSTEM'] as const) {
    assert.equal(canEditFields(role, 'RETURNED'), false, `${role} must not edit card data`);
    assert.equal(canEditFields(role, 'PENDING_HR'), false, `${role} must not edit card data`);
  }
  // The Admin corrects a request at any stage, including ones nobody else may touch (owner's
  // instruction, 24 November 2026).
  for (const status of ['DRAFT', 'RETURNED', 'PENDING_HR', 'PENDING_MARKETING', 'READY_TO_PRINT', 'PRINTED'] as const) {
    assert.equal(canEditFields('ADMIN', status), true, `the Admin may edit at ${status}`);
  }
});

test('the Admin inherits every move any role has, so no request is stuck waiting for one person', () => {
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'PENDING_MARKETING'), true, 'approve in HR\'s place');
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'RETURNED'), true, 'return in HR\'s place');
  assert.equal(canTransition('ADMIN', 'PENDING_MARKETING', 'READY_TO_PRINT'), true, "send in Marketing's place");
  assert.equal(canTransition('ADMIN', 'READY_TO_PRINT', 'PRINTED'), true, "print in IT's place");
  assert.equal(canTransition('ADMIN', 'PRINTED', 'RETURNED'), true, 'send a misprint back for a reprint');
  // Inheriting every move does not invent moves nobody has.
  assert.equal(canTransition('ADMIN', 'PENDING_HR', 'PRINTED'), false, 'no skipping straight to printed');
  assert.equal(canTransition('ADMIN', 'DRAFT', 'READY_TO_PRINT'), false, 'no skipping HR and Marketing');
  // The other roles keep their own limits.
  assert.equal(canTransition('HR', 'PENDING_MARKETING', 'READY_TO_PRINT'), false);
  assert.equal(canTransition('IT', 'PRINTED', 'RETURNED'), false);
});

test('Marketing can return an unusable photo, and the Admin can return a card waiting to print', () => {
  assert.equal(canTransition('MARKETING', 'PENDING_MARKETING', 'RETURNED'), true);
  assert.equal(canTransition('ADMIN', 'READY_TO_PRINT', 'RETURNED'), true);
  assert.equal(canTransition('MARKETING', 'PENDING_HR', 'RETURNED'), false);
});

test("Marketing's Send puts the card straight in IT's queue, with no build step left", () => {
  assert.equal(canTransition('MARKETING', 'PENDING_MARKETING', 'READY_TO_PRINT'), true);
  assert.equal(canTransition('MARKETING', 'PENDING_MARKETING', 'CARD_BUILDING'), false, 'the build step is retired');
  assert.equal(canTransition('SYSTEM', 'CARD_BUILDING', 'READY_TO_PRINT'), false, 'nothing moves out of the old build status');
  assert.equal(canTransition('ADMIN', 'BUILD_FAILED', 'CARD_BUILDING'), false);
});

test('IT can send a card back instead of printing it: to the coordinator, Marketing or HR', () => {
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'RETURNED'), true);
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'PENDING_MARKETING'), true);
  assert.equal(canTransition('IT', 'READY_TO_PRINT', 'PENDING_HR'), true);
  assert.equal(canTransition('IT', 'PRINTED', 'RETURNED'), false, 'a printed card goes back through the Admin');
  assert.equal(canTransition('IT', 'PENDING_MARKETING', 'RETURNED'), false);
});
