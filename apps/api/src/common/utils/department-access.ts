/**
 * Which departments may a person open card requests for?
 *
 * An Admin may use any. A Coordinator may use the departments the Admin ticked in their
 * "allowed departments" checklist; when nothing is ticked, only their home department, which is how
 * every account worked before the checklist existed. Nobody else files requests.
 *
 * Pure functions with no database, so the rule is easy to test and to read in one place.
 */
export type DepartmentAccess = { role: string; departmentId: number | null; allowedDepartmentIds: number[] };

/** The department ids a Coordinator may file for: the ticked list, or just the home department. */
export function filingDepartmentIds(user: Pick<DepartmentAccess, 'departmentId' | 'allowedDepartmentIds'>): number[] {
  if (user.allowedDepartmentIds.length > 0) return [...new Set(user.allowedDepartmentIds)];
  return user.departmentId ? [user.departmentId] : [];
}

/** True when this person may open (or move a draft to) a request for `departmentId`. */
export function mayFileForDepartment(user: DepartmentAccess, departmentId: number): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role !== 'COORDINATOR') return false;
  return filingDepartmentIds(user).includes(departmentId);
}
