import assert from 'node:assert/strict';
import test from 'node:test';
import { filingDepartmentIds, mayFileForDepartment } from '../../apps/api/src/common/utils/department-access.js';

/// Which departments a person may open card requests for. A Coordinator's ticked checklist wins;
/// with nothing ticked the home department is used, so accounts made before the checklist keep working.
const coordinator = (departmentId: number | null, allowedDepartmentIds: number[]) => ({ role: 'COORDINATOR', departmentId, allowedDepartmentIds });

test('with nothing ticked, a coordinator files only for their home department', () => {
  assert.deepEqual(filingDepartmentIds(coordinator(3, [])), [3]);
  assert.equal(mayFileForDepartment(coordinator(3, []), 3), true);
  assert.equal(mayFileForDepartment(coordinator(3, []), 4), false);
});

test('a ticked list defines exactly the departments a coordinator may file for', () => {
  const person = coordinator(3, [4, 5]);
  assert.deepEqual(filingDepartmentIds(person), [4, 5]);
  assert.equal(mayFileForDepartment(person, 4), true);
  assert.equal(mayFileForDepartment(person, 5), true);
  assert.equal(mayFileForDepartment(person, 6), false);
  assert.equal(mayFileForDepartment(person, 3), false, 'the list replaces the home department when it is used');
});

test('a coordinator with neither a home department nor a ticked list may not file anywhere', () => {
  assert.deepEqual(filingDepartmentIds(coordinator(null, [])), []);
  assert.equal(mayFileForDepartment(coordinator(null, []), 1), false);
});

test('duplicate ticks count once', () => {
  assert.deepEqual(filingDepartmentIds(coordinator(null, [2, 2, 5])), [2, 5]);
});

test('the Admin may file for any department', () => {
  assert.equal(mayFileForDepartment({ role: 'ADMIN', departmentId: null, allowedDepartmentIds: [] }, 99), true);
});

test('other roles never file', () => {
  assert.equal(mayFileForDepartment({ role: 'HR', departmentId: 3, allowedDepartmentIds: [] }, 3), false);
});
