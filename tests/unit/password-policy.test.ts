import assert from 'node:assert/strict';
import test from 'node:test';
import { PASSWORD_MIN_LENGTH, changePasswordSchema, newPasswordSchema } from '@kode/shared';
import { createUserSchema, updateUserSchema } from '../../apps/api/src/modules/admin/admin.validation.js';

test('the minimum password length is 6, the same number the screens show', () => {
  assert.equal(PASSWORD_MIN_LENGTH, 6);
  assert.equal(newPasswordSchema.safeParse('12345').success, false, 'five characters are refused');
  assert.equal(newPasswordSchema.safeParse('123456').success, true, 'six characters are enough');
  assert.equal(newPasswordSchema.safeParse('x'.repeat(201)).success, false, 'over 200 characters is refused');
  assert.equal(newPasswordSchema.safeParse('      ').success, false, 'only spaces is refused');
});

test('a password change needs the current password and a valid new one, and nothing else', () => {
  assert.equal(changePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'new-pass' }).success, true);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: '', newPassword: 'new-pass' }).success, false);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'short' }).success, false);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'new-pass', role: 'ADMIN' }).success, false, 'extra fields are refused');
});

test('the Admin may leave a new account\'s password empty, but a typed one must follow the rule', () => {
  const base = { name: 'Mariam Fathy', email: 'mariam@example.com', role: 'COORDINATOR', departmentId: null };
  assert.equal(createUserSchema.safeParse(base).success, true, 'no password: the default is used');
  assert.equal(createUserSchema.safeParse({ ...base, password: '' }).success, true, 'an empty box means the same');
  assert.equal(createUserSchema.safeParse({ ...base, password: 'abc' }).success, false);
  assert.equal(createUserSchema.safeParse({ ...base, password: 'abcdef' }).success, true);
  assert.equal(updateUserSchema.safeParse({ password: 'abc' }).success, false, 'a reset follows the same rule');
  assert.equal(updateUserSchema.safeParse({ password: '' }).success, false, 'a reset cannot be empty');
});
