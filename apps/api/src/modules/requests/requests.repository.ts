/**
 * REQUESTS REPOSITORY — the Prisma queries behind the card-request screens.
 *
 * No business rules live here: whether someone MAY see or change a request is decided in
 * requests.service.ts. The status-changing writes are in requests.workflow.ts, because they must
 * all share one transaction. Photos have their own repository (photo.repository.ts).
 */
import type { Prisma } from '../../generated/prisma/client.js';
import { PhotoKind } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';

/** The newest 100 requests a role's queue shows. */
const QUEUE_LIMIT = 100;

export const requestsRepository = {
  /** A role's queue, newest first. `where` is built by the service from the caller's role. */
  listQueue(where: Prisma.CardRequestWhereInput) {
    return prisma.cardRequest.findMany({
      where,
      include: {
        department: true,
        createdBy: { select: { name: true, email: true } },
        // Marketing needs to know whether the edited photo is already in, so the Send button only
        // appears once there is something to send (addendum v2, section 6).
        photos: { where: { kind: PhotoKind.EDITED }, select: { id: true }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
      take: QUEUE_LIMIT,
    });
  },

  /** One request with its history and photo list, for the detail view. */
  findDetail(id: number) {
    return prisma.cardRequest.findUnique({
      where: { id },
      include: {
        department: true,
        events: { orderBy: { createdAt: 'asc' } },
        photos: { orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, width: true, height: true, createdAt: true } },
      },
    });
  },

  /** The whole request row. */
  findById(id: number) {
    return prisma.cardRequest.findUnique({ where: { id } });
  },

  /** Just the fields the edit rules need: who owns it, where it is, which department. */
  findForEdit(id: number) {
    return prisma.cardRequest.findUnique({ where: { id }, select: { createdById: true, status: true, departmentId: true } });
  },

  /** Just the fields needed to decide whether the caller may view the photo, and to name the download. */
  findForPhotoView(id: number) {
    return prisma.cardRequest.findUnique({ where: { id }, select: { status: true, createdById: true, firstName: true, lastName: true, employeeId: true } });
  },

  create(data: Prisma.CardRequestUncheckedCreateInput) {
    return prisma.cardRequest.create({ data });
  },

  findDepartment(id: number) {
    return prisma.department.findUnique({ where: { id } });
  },

  activeDepartments() {
    return prisma.department.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
  },

  activeJobTitles(departmentId: number) {
    return prisma.jobTitle.findMany({ where: { departmentId, active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  },

  findJobTitle(id: number) {
    return prisma.jobTitle.findUnique({ where: { id }, select: { name: true, active: true, departmentId: true } });
  },

  /** The Admin's portal settings row (JSON), or null if never saved. */
  portalSettingRow() {
    return prisma.portalSetting.findUnique({ where: { key: 'portal' } });
  },
};
