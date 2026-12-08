import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPLOYEE_ID_PREFIX, STAFF_ID_DIGITS_MESSAGE, STAFF_ID_LENGTH_MESSAGE, bareEmployeeId, createCardRequestSchema, formatEmployeeId, isCompleteStaffId, isNumericStaffId } from '@kode/shared';

/// Every staff ID is written `ID#` then the number (owner's instruction, 24 November 2026). The
/// coordinator types the number alone, so the prefix is put on in one place and the same number
/// can never be stored two different ways.

test('the number the coordinator types comes back with the prefix on it', () => {
  assert.equal(formatEmployeeId('2050'), 'ID#2050');
  assert.equal(EMPLOYEE_ID_PREFIX, 'ID#');
});

test('a number typed with the prefix already on it does not get a second one', () => {
  for (const typed of ['ID#2050', 'id#2050', 'ID #2050', 'id 2050', '#2050', '  ID#2050  ']) {
    assert.equal(formatEmployeeId(typed), 'ID#2050', `"${typed}" should normalise`);
  }
});

test('the prefix comes back off again for showing in a field', () => {
  assert.equal(bareEmployeeId('ID#2050'), '2050');
  assert.equal(bareEmployeeId('2050'), '2050');
  // Taking the prefix off and putting it back must not change the number.
  assert.equal(formatEmployeeId(bareEmployeeId('ID#7001')), 'ID#7001');
});

test('a request is stored with the prefixed ID whatever was typed', () => {
  const base = { firstName: 'Nour', lastName: 'Salah', jobTitleId: 1, departmentId: 1, staffLevel: 'WHITE_COLLAR' as const };
  assert.equal(createCardRequestSchema.parse({ ...base, employeeId: '2050' }).employeeId, 'ID#2050');
  assert.equal(createCardRequestSchema.parse({ ...base, employeeId: 'ID#2050' }).employeeId, 'ID#2050');
});

test('a staff ID that is only a prefix, or only spaces, is refused', () => {
  const base = { firstName: 'Nour', lastName: 'Salah', jobTitleId: 1, departmentId: 1, staffLevel: 'WHITE_COLLAR' as const };
  for (const empty of ['ID#', '#', '   ', 'id #  ']) {
    assert.equal(createCardRequestSchema.safeParse({ ...base, employeeId: empty }).success, false, `"${empty}" is not a staff ID`);
  }
});

/// The staff number is exactly four digits, no more and no fewer (owner's instruction,
/// 25 November 2026).
test('a staff number that is not exactly four digits is refused, and says so', () => {
  const base = { firstName: 'Nour', lastName: 'Salah', jobTitleId: 1, departmentId: 1, staffLevel: 'WHITE_COLLAR' as const };
  for (const bad of ['1', '20', '205', '20500', '1'.repeat(57), 'ID#205', 'id 20500']) {
    const result = createCardRequestSchema.safeParse({ ...base, employeeId: bad });
    assert.equal(result.success, false, `"${bad}" is not four digits`);
    assert.equal(result.error?.issues[0]?.message, STAFF_ID_LENGTH_MESSAGE, `"${bad}" should say why`);
  }
  assert.equal(isCompleteStaffId('ID#2050'), true);
  assert.equal(isCompleteStaffId('ID#205'), false);
  assert.equal(isCompleteStaffId('ID#20500'), false);
});

/// Staff numbers are digits only (owner's instruction, 24 November 2026).
test('a staff ID with letters, spaces or symbols in the number is refused with a clear message', () => {
  const base = { firstName: 'Nour', lastName: 'Salah', jobTitleId: 1, departmentId: 1, staffLevel: 'WHITE_COLLAR' as const };
  for (const bad of ['K-7001', '20a50', '20 50', '2050-1', '12.5', '-12', '+12', '٢٠٥٠x', 'abc']) {
    const result = createCardRequestSchema.safeParse({ ...base, employeeId: bad });
    assert.equal(result.success, false, `"${bad}" must be refused`);
    assert.equal(result.error?.issues[0]?.message, STAFF_ID_DIGITS_MESSAGE, `"${bad}" should say why`);
  }
});

test('a staff ID made only of digits is accepted, with or without the prefix typed', () => {
  const base = { firstName: 'Nour', lastName: 'Salah', jobTitleId: 1, departmentId: 1, staffLevel: 'WHITE_COLLAR' as const };
  for (const good of ['2050', '0007', ' 2050 ', 'ID#2050', 'id 2050']) {
    assert.equal(createCardRequestSchema.safeParse({ ...base, employeeId: good }).success, true, `"${good}" is a valid staff ID`);
  }
  assert.equal(isNumericStaffId('ID#2050'), true);
  assert.equal(isNumericStaffId('K-7001'), false);
});
