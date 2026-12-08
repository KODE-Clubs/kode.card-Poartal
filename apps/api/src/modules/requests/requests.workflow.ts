/**
 * REQUESTS WORKFLOW — the engine that moves a card request from one stage to the next.
 *
 * Every status change, field edit and audit row goes through `transition()`. It checks the
 * optimistic lock (`version`), asks state-machine.ts whether the move is allowed for this role,
 * writes the change, the audit event and, when someone must be emailed, an outbox row, all inside
 * ONE database transaction. Either everything happens or nothing does.
 *
 * It talks to Prisma directly (through the transaction client `tx`) rather than through the
 * repository, because every read and write here must share that one transaction.
 */
import { createHash } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';
import { eventForTransition, canTransition, canEditFields, type Role, type Status } from './state-machine.js';
import { currentPhoto } from './photo.repository.js';
import { levelColorRules } from '../cards/theme.service.js';
import { resolveCardTheme } from '@kode/card-template';
import { AppError } from '../../common/errors/app-error.js';
import { deliveryBlock, portalSettings } from '../admin/settings.service.js';
import { createModuleLogger } from '../../config/logger.js';

const log = createModuleLogger('requests.workflow');

/// Who a status means the request is sitting with, for a message a person reads.
const STAGE_NAMES: Record<Status, string> = {
  DRAFT: 'the coordinator', RETURNED: 'the coordinator', PENDING_HR: 'HR',
  PENDING_MARKETING: 'Marketing', CARD_BUILDING: 'the card builder', BUILD_FAILED: 'Marketing',
  READY_TO_PRINT: 'IT', PRINTED: 'IT',
};
function stageName(status: Status): string { return STAGE_NAMES[status] ?? status; }

/// The only place a request's status, snapshot or audit trail changes.
///
/// Everything happens in one database transaction: the optimistic lock (version) check, the
/// change itself, the audit row and the outbox row. Nothing is emailed or sent to n8n inside the
/// transaction; the worker picks the outbox row up afterwards (architecture 8 and 9.1).
export async function transition(input: {
  id: number; version: number; actorId: number | null; actorRole: Role; to: Status;
  /// Audit label. Defaults to the target status; a field edit that stays in the same status
  /// passes its own action name instead.
  action?: string;
  /// True for a stage action (Approve, Send, Return, Print): the request must actually move. A
  /// Return whose chosen target is the stage the request is already at is then refused, instead
  /// of falling through to the field-edit path and quietly succeeding as a no-op.
  mustMove?: boolean;
  reason?: string; patch?: Record<string, unknown>; snapshotPatch?: Record<string, unknown>;
  metadataPatch?: { finalPdfPath?: string; templateVersion?: string }; requestId?: string | undefined;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.cardRequest.findUnique({ where: { id: input.id }, include: { department: true, createdBy: true } });
    if (!current) throw new AppError('REQUEST_NOT_FOUND');
    if (current.version !== input.version) throw new AppError('VERSION_CONFLICT');
    const from = current.status as Status;
    const isFieldEdit = from === input.to && !input.mustMove;
    if (from === input.to && input.mustMove) {
      throw new AppError('INVALID_TRANSITION', `This request is already with ${stageName(from)}.`);
    }
    if (isFieldEdit ? !canEditFields(input.actorRole, from) : !canTransition(input.actorRole, from, input.to)) {
      throw new AppError('INVALID_TRANSITION', `This request is with ${stageName(from)}, so it cannot be sent to ${stageName(input.to)} from here.`);
    }
    const nextVersion = current.version + 1;
    const baseSnapshot = current.inputSnapshot && typeof current.inputSnapshot === 'object' && !Array.isArray(current.inputSnapshot) ? current.inputSnapshot as Record<string, unknown> : {};
    const snapshotPatch = input.snapshotPatch ?? input.patch;
    // The card is rendered from the newest photo, so the fingerprint of the build inputs always
    // carries that photo's hash.
    const photo = await currentPhoto(input.id, tx);
    const newSnapshot: Record<string, unknown> = { ...baseSnapshot, ...(snapshotPatch ?? {}), photoDigest: photo?.sha256 ?? null };
    const hash = createHash('sha256').update(JSON.stringify(newSnapshot)).digest('hex');
    // Colours are resolved once, when the card is sent for review, and then travel with the
    // request. Changing the rules later never repaints a card that is already approved.
    const colorSnapshot = input.to === 'PENDING_HR'
      ? (({ frontTemplate, backColor }) => ({ frontTemplate, backColor }))(resolveCardTheme(
          String((input.patch?.['staffLevel'] as string | undefined) ?? current.staffLevel),
          await levelColorRules(tx),
        ))
      : {};

    const update = await tx.cardRequest.updateMany({
      where: { id: input.id, version: input.version, status: current.status },
      data: {
        ...(input.patch ?? {}), ...(input.metadataPatch ?? {}), ...colorSnapshot,
        ...(input.to === 'PRINTED' ? { printedAt: new Date() } : {}),
        status: input.to, version: nextVersion,
        inputSnapshot: newSnapshot as Prisma.InputJsonValue, inputsHash: hash,
        // The note travels with whichever stage the request was sent back to, not only with a
        // return to the coordinator, so HR and Marketing can see why a card came back to them
        // (owner's instruction, 24 November 2026). Moving on without a note clears it, so an old
        // message never lingers on a request that has been fixed.
        returnReason: isFieldEdit ? current.returnReason : (input.reason ?? null),
      },
    });
    if (!update.count) throw new AppError('VERSION_CONFLICT');
    await tx.requestEvent.create({ data: {
      requestId: current.id, actorId: input.actorId, actorRole: input.actorRole, action: input.action ?? input.to,
      fromStatus: current.status, toStatus: input.to, reason: input.reason ?? null,
      ...(snapshotPatch ? { beforeData: baseSnapshot as Prisma.InputJsonValue, afterData: newSnapshot as Prisma.InputJsonValue } : {}),
      requestIdRef: input.requestId ?? null,
    } });
    const event = isFieldEdit ? null : eventForTransition(input.to);
    if (event) {
      const idempotencyKey = `${event}:${current.id}:${nextVersion}`;
      const settings = await portalSettings(tx);
      const actor = input.actorId ? await tx.user.findUnique({ where: { id: input.actorId }, select: { name: true } }) : null;
      const payload = {
        event, notificationId: 0, idempotencyKey, occurredAt: new Date().toISOString(),
        request: {
          id: current.id,
          employeeId: newSnapshot['employeeId'] ?? current.employeeId,
          employeeName: `${newSnapshot['firstName'] ?? current.firstName} ${newSnapshot['lastName'] ?? current.lastName}`,
          jobTitle: newSnapshot['jobTitle'] ?? current.jobTitle,
          department: current.department.name,
          status: input.to,
          link: `${settings.publicBaseUrl.replace(/\/$/, '')}/requests/${current.id}`,
        },
        coordinator: { name: current.createdBy.name, email: current.createdBy.email },
        actor: { name: actor?.name ?? 'Portal system', role: input.actorRole }, reason: input.reason ?? null,
        // Each stage has its own recipient address and one shared mailbox sends them all
        // (addendum v2, section 4). Credentials are never in the payload.
        delivery: deliveryBlock(settings),
      };
      const notification = await tx.notification.create({ data: { requestId: current.id, event, idempotencyKey, payload } });
      payload.notificationId = notification.id;
      await tx.notification.update({ where: { id: notification.id }, data: { payload } });
    }
    return tx.cardRequest.findUniqueOrThrow({ where: { id: current.id }, include: { department: true } });
  });
  // Logged after the commit, so a line here always means the change really happened.
  log.info({ requestId: input.requestId, cardRequestId: input.id, actorId: input.actorId, actorRole: input.actorRole, action: input.action ?? input.to, status: result.status, version: result.version }, 'Card request updated');
  return result;
}
