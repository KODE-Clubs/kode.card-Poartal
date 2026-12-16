/**
 * REQUESTS SERVICE — the business rules of the staff ID card workflow.
 *
 * Who may do what (owner's instructions, 24 November 2026, and addendum v2):
 *   COORDINATOR  files requests for their own department, edits them while DRAFT or RETURNED,
 *                uploads the ORIGINAL photo, submits to HR.
 *   HR           approves, returns, or (if the Admin allows it) corrects requests PENDING_HR.
 *   MARKETING    uploads the EDITED photo (optional) and sends the card on to IT, or returns it.
 *   IT           downloads card PDFs, marks cards PRINTED, and sends a card back (to the
 *                coordinator, Marketing or HR) instead of printing one that is not right.
 *   ADMIN        stands in for every role at every stage.
 *
 * This file never touches `req`/`res`: it receives plain values (the signed-in user, parsed input)
 * so the same rules can be called from tests or other services.
 */
import { createHash } from 'node:crypto';
import { PhotoKind, RequestStatus, Role } from '../../generated/prisma/client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { CARD_TEMPLATE_VERSION, STAFF_LEVEL_LABELS } from '@kode/card-template';
import type { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import type { UserSession } from '../../common/middleware/auth.middleware.js';
import { createModuleLogger } from '../../config/logger.js';
import { levelColorRules } from '../cards/theme.service.js';
import { buildCardPdf } from '../cards/pdf.service.js';
import { normalizeStaffPhoto } from './photo.processor.js';
import { currentPhoto, latestPhotoOfKind, recordPhotoUpload } from './photo.repository.js';
import { filingDepartmentIds, mayFileForDepartment } from '../../common/utils/department-access.js';
import { requestsRepository } from './requests.repository.js';
import { transition } from './requests.workflow.js';
import { canEditFields, type Role as StateRole, type Status } from './state-machine.js';
import type { actionSchema, createCardRequestSchema, photoQuerySchema, updateCardRequestSchema } from './requests.validation.js';

const log = createModuleLogger('requests');

type CreateInput = z.infer<typeof createCardRequestSchema>;
type UpdateInput = z.infer<typeof updateCardRequestSchema>;
type ActionInput = z.infer<typeof actionSchema>;
type PhotoQuery = z.infer<typeof photoQuerySchema>;

/** Strips the stored PDF path: it is an internal file location, never shown to a browser. */
function withoutInternalPaths<T extends { finalPdfPath?: unknown }>(item: T): Omit<T, 'finalPdfPath'> {
  const { finalPdfPath, ...safe } = item;
  void finalPdfPath;
  return safe;
}

/** HR, Marketing, IT and the Admin may view any request; a coordinator only their own. */
function canViewRequest(user: UserSession, item: { createdById: number }): boolean {
  if (user.role === Role.ADMIN || user.role === Role.HR || user.role === Role.MARKETING || user.role === Role.IT) return true;
  return user.role === Role.COORDINATOR && item.createdById === user.id;
}

/** Resolves the chosen job title and refuses one that belongs to another department. */
async function jobTitleFor(jobTitleId: number, departmentId: number): Promise<string> {
  const title = await requestsRepository.findJobTitle(jobTitleId);
  if (!title || !title.active || title.departmentId !== departmentId) throw new AppError('JOB_TITLE_INVALID');
  return title.name;
}

/**
 * An edit that moves the request to another department invalidates its job title, so it must bring
 * a title from the new department with it. Returns the patch with the job title NAME resolved.
 */
async function resolveEditPatch(fields: Omit<UpdateInput, 'version'>, currentDepartmentId: number) {
  const departmentId = fields.departmentId ?? currentDepartmentId;
  if (fields.departmentId !== undefined && fields.jobTitleId === undefined) throw new AppError('JOB_TITLE_INVALID');
  return fields.jobTitleId !== undefined ? { ...fields, jobTitle: await jobTitleFor(fields.jobTitleId, departmentId) } : fields;
}

/** A Return names the stage it goes back to; the state machine decides whether that is allowed. */
export function returnTargetStatus(returnTo: ActionInput['returnTo']): Status {
  if (returnTo === 'HR') return 'PENDING_HR';
  if (returnTo === 'MARKETING') return 'PENDING_MARKETING';
  return 'RETURNED';
}

export const requestsService = {
  /** The card colours every screen uses: one rule per staff level, plus the labels to show. */
  async cardTheme() {
    return { rules: await levelColorRules(), levelLabels: STAFF_LEVEL_LABELS, templateVersion: CARD_TEMPLATE_VERSION };
  },

  /** Whether the Admin currently lets HR correct a request instead of returning it. On by default. */
  async hrMayEdit(): Promise<boolean> {
    return this.editSwitch('hrMayEdit');
  },

  /** Whether the Admin currently lets IT correct a card waiting to print. On by default. */
  async itMayEdit(): Promise<boolean> {
    return this.editSwitch('itMayEdit');
  },

  /// Both switches are stored in the one portal settings row and are on unless explicitly turned
  /// off, so a portal set up before the switch existed behaves as it always did.
  async editSwitch(key: 'hrMayEdit' | 'itMayEdit'): Promise<boolean> {
    const setting = await requestsRepository.portalSettingRow();
    const config = setting?.value && typeof setting.value === 'object' && !Array.isArray(setting.value) ? setting.value as Record<string, unknown> : {};
    return config[key] !== false;
  },

  /** Each role sees its own queue: the coordinator their own requests, HR/Marketing/IT their stage. */
  async listForUser(user: UserSession) {
    const where: Prisma.CardRequestWhereInput =
      user.role === Role.COORDINATOR ? { createdById: user.id }
      : user.role === Role.HR ? { status: RequestStatus.PENDING_HR }
      : user.role === Role.MARKETING ? { status: RequestStatus.PENDING_MARKETING }
      : user.role === Role.IT ? { status: { in: [RequestStatus.READY_TO_PRINT, RequestStatus.PRINTED] } }
      : {};
    const items = await requestsRepository.listQueue(where);
    return items.map((item) => {
      const { photos, ...rest } = withoutInternalPaths(item);
      return { ...rest, hasEditedPhoto: photos.length > 0 };
    });
  },

  /** The departments a person may open requests for: a Coordinator sees only their ticked ones. */
  async activeDepartments(user: UserSession) {
    const departments = await requestsRepository.activeDepartments();
    if (user.role !== Role.COORDINATOR) return departments;
    const allowed = new Set(filingDepartmentIds(user));
    return departments.filter((department) => allowed.has(department.id));
  },
  activeJobTitles: (departmentId: number) => requestsRepository.activeJobTitles(departmentId),

  /** A new DRAFT. A coordinator files for the departments the Admin ticked for them (or their home department); the Admin for any. */
  async create(user: UserSession, input: CreateInput) {
    const department = await requestsRepository.findDepartment(input.departmentId);
    if (!department?.active || !mayFileForDepartment(user, department.id)) throw new AppError('DEPARTMENT_SCOPE');
    const jobTitle = await jobTitleFor(input.jobTitleId, input.departmentId);
    const data = { ...input, jobTitle };
    const created = await requestsRepository.create({
      ...data,
      templateVersion: CARD_TEMPLATE_VERSION,
      createdById: user.id,
      // The snapshot is the fingerprint of everything the card is built from.
      inputSnapshot: { ...data, photoDigest: null },
    });
    log.info({ cardRequestId: created.id, userId: user.id, employeeId: created.employeeId }, 'Card request created');
    return created;
  },

  /** Fix and resubmit: the coordinator corrects their own DRAFT or RETURNED request. */
  async coordinatorEdit(user: UserSession, id: number, input: UpdateInput, httpRequestId?: string) {
    const isAdmin = user.role === Role.ADMIN;
    const { version, ...fields } = input;
    const current = await requestsRepository.findForEdit(id);
    // Someone else's request answers "not found", so ids cannot be probed.
    if (!current || (!isAdmin && current.createdById !== user.id)) throw new AppError('REQUEST_NOT_FOUND');
    if (!canEditFields(user.role as StateRole, current.status as Status)) {
      throw new AppError('REQUEST_LOCKED', 'This request can only be edited while it is a draft or has been returned to you.');
    }
    // Moving a draft to another department follows the same rule as opening one there.
    if (!isAdmin && fields.departmentId !== undefined && fields.departmentId !== current.departmentId && !mayFileForDepartment(user, fields.departmentId)) throw new AppError('DEPARTMENT_SCOPE');
    const patch = await resolveEditPatch(fields, current.departmentId);
    return transition({ id, version, actorId: user.id, actorRole: Role.COORDINATOR, to: current.status as Status, action: 'REQUEST_EDITED', patch, requestId: httpRequestId });
  },

  /** HR corrects a request in place while it is PENDING_HR (and the Admin's switch allows it). */
  async hrEdit(user: UserSession, id: number, input: UpdateInput, httpRequestId?: string) {
    const isAdmin = user.role === Role.ADMIN;
    // The switch governs HR only; the Admin corrects a request whatever it is set to, at any stage.
    if (!isAdmin && !await this.hrMayEdit()) throw new AppError('HR_EDIT_DISABLED');
    const { version, ...fields } = input;
    const current = await requestsRepository.findForEdit(id);
    if (!current) throw new AppError('REQUEST_NOT_FOUND');
    if (!isAdmin && current.status !== RequestStatus.PENDING_HR) {
      throw new AppError('REQUEST_LOCKED', 'Only a request waiting for HR review can be corrected here.');
    }
    const patch = await resolveEditPatch(fields, current.departmentId);
    return transition({ id, version, actorId: user.id, actorRole: user.role, to: current.status as Status, action: isAdmin ? 'ADMIN_EDITED' : 'HR_EDITED', patch, requestId: httpRequestId });
  },

  /**
   * IT corrects a request in place while it is READY_TO_PRINT (and the Admin's switch allows it).
   *
   * This exists so a misspelt name noticed at the printer can be fixed on the spot instead of
   * going back to the coordinator and through the whole review again (owner's instruction,
   * 25 November 2026). The edit is recorded as IT_EDITED, so the history still shows who changed
   * what. A card that has already been PRINTED is not editable: that is a reprint, and the Admin
   * returns it.
   */
  async itEdit(user: UserSession, id: number, input: UpdateInput, httpRequestId?: string) {
    const isAdmin = user.role === Role.ADMIN;
    // The switch governs IT only; the Admin corrects a request whatever it is set to, at any stage.
    if (!isAdmin && !await this.itMayEdit()) throw new AppError('IT_EDIT_DISABLED');
    const { version, ...fields } = input;
    const current = await requestsRepository.findForEdit(id);
    if (!current) throw new AppError('REQUEST_NOT_FOUND');
    if (!isAdmin && current.status !== RequestStatus.READY_TO_PRINT) {
      throw new AppError('REQUEST_LOCKED', 'Only a card waiting to print can be corrected here.');
    }
    const patch = await resolveEditPatch(fields, current.departmentId);
    return transition({ id, version, actorId: user.id, actorRole: user.role, to: current.status as Status, action: isAdmin ? 'ADMIN_EDITED' : 'IT_EDITED', patch, requestId: httpRequestId });
  },

  /** One request with its full history, if the caller may see it. */
  async detail(user: UserSession, id: number) {
    const item = await requestsRepository.findDetail(id);
    if (!item) throw new AppError('REQUEST_NOT_FOUND');
    if (!canViewRequest(user, item)) throw new AppError('FORBIDDEN', 'You may not view this request.');
    return withoutInternalPaths(item);
  },

  /**
   * Stores an uploaded photo. The stage decides which kind it is: the coordinator's ORIGINAL before
   * submission, Marketing's EDITED (retouched) version while the card is with Marketing.
   */
  async uploadPhoto(user: UserSession, id: number, file: Buffer | undefined, httpRequestId?: string) {
    if (!file) throw new AppError('PHOTO_FILE_MISSING');
    const item = await requestsRepository.findById(id);
    if (!item) throw new AppError('REQUEST_NOT_FOUND');

    let kind: PhotoKind;
    if (user.role === Role.COORDINATOR) {
      if (item.createdById !== user.id || (item.status !== RequestStatus.DRAFT && item.status !== RequestStatus.RETURNED)) {
        throw new AppError('PHOTO_FORBIDDEN', 'You can only upload a photo for your own draft or returned request.');
      }
      kind = PhotoKind.ORIGINAL;
    } else if (user.role === Role.MARKETING) {
      if (item.status !== RequestStatus.PENDING_MARKETING) throw new AppError('PHOTO_STAGE_INVALID');
      kind = PhotoKind.EDITED;
    } else if (user.role === Role.ADMIN) {
      kind = item.status === RequestStatus.PENDING_MARKETING ? PhotoKind.EDITED : PhotoKind.ORIGINAL;
    } else {
      throw new AppError('PHOTO_FORBIDDEN', 'Only the Coordinator, Marketing or an Administrator may upload a photo.');
    }

    // Decode, check and re-encode before anything is written, so a bad file never reaches disk.
    const image = await normalizeStaffPhoto(file);
    const baseSnapshot = item.inputSnapshot && typeof item.inputSnapshot === 'object' && !Array.isArray(item.inputSnapshot) ? item.inputSnapshot as Record<string, unknown> : {};
    const newSnapshot = { ...baseSnapshot, photoDigest: image.digest };
    const stored = await recordPhotoUpload({
      request: { id, status: item.status },
      kind,
      actor: { id: user.id, role: user.role },
      photo: image,
      newSnapshot,
      inputsHash: createHash('sha256').update(JSON.stringify(newSnapshot)).digest('hex'),
      previousDigest: baseSnapshot['photoDigest'],
      ...(httpRequestId ? { httpRequestId } : {}),
    });
    log.info({ cardRequestId: id, userId: user.id, kind, width: stored.width, height: stored.height, belowPrintSize: image.belowPrintSize }, 'Photo uploaded');
    return {
      item: { id, status: item.status, version: item.version },
      photo: { id: stored.id, kind: stored.kind, width: stored.width, height: stored.height, belowPrintSize: image.belowPrintSize },
    };
  },

  /** Finds the stored photo file a caller asked for, if they may see it. */
  async photoForDownload(user: UserSession, id: number, query: PhotoQuery) {
    const item = await requestsRepository.findForPhotoView(id);
    if (!item) throw new AppError('REQUEST_NOT_FOUND');
    if (!canViewRequest(user, item)) throw new AppError('FORBIDDEN', 'You may not view this photo.');
    const photo = query.kind === 'current'
      ? await currentPhoto(id)
      : await latestPhotoOfKind(id, query.kind === 'original' ? PhotoKind.ORIGINAL : PhotoKind.EDITED);
    if (!photo) throw new AppError('PHOTO_NOT_FOUND');
    return { photo, employeeId: item.employeeId };
  },

  /** Builds the PDF for one or many cards. Nothing is stored (addendum v2, section 7). */
  async buildPdf(ids: number[]) {
    return buildCardPdf([...new Set(ids)]);
  },

  /** DRAFT/RETURNED → PENDING_HR. A photo must be uploaded first. */
  async submit(user: UserSession, id: number, version: number, httpRequestId?: string) {
    const isAdmin = user.role === Role.ADMIN;
    const item = await requestsRepository.findForEdit(id);
    if (!item || (!isAdmin && item.createdById !== user.id)) throw new AppError('REQUEST_NOT_FOUND');
    if (!await latestPhotoOfKind(id, PhotoKind.ORIGINAL)) throw new AppError('PHOTO_REQUIRED');
    return transition({ id, version, actorId: user.id, actorRole: user.role, to: 'PENDING_HR', requestId: httpRequestId });
  },

  /**
   * A stage action: Approve, Send, Return or Print. The request must actually move, so a Return
   * aimed at the stage it is already at is refused rather than passing as a silent no-op.
   */
  async runAction(user: UserSession, id: number, to: Status, input: ActionInput, needsReason: boolean, httpRequestId?: string) {
    if (needsReason && !input.reason) throw new AppError('REASON_REQUIRED');
    return transition({
      id, version: input.version, actorId: user.id, actorRole: user.role, to,
      mustMove: true,
      ...(input.reason ? { reason: input.reason } : {}),
      // The template version is pinned when the card is approved for print.
      ...(to === 'READY_TO_PRINT' ? { metadataPatch: { templateVersion: CARD_TEMPLATE_VERSION } } : {}),
      requestId: httpRequestId,
    });
  },
};
