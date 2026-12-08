/**
 * PHOTO REPOSITORY — where staff photos are stored (private disk) and recorded (photo_assets table).
 * Every upload is kept: the newest row of each kind (ORIGINAL / EDITED) is the current one.
 */
import { PhotoKind } from '../../generated/prisma/client.js';
import type { Prisma, RequestStatus, Role } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';
import { writeStorageFile } from '../../common/utils/storage.js';
import { AppError } from '../../common/errors/app-error.js';
import type { NormalizedPhoto } from './photo.processor.js';

export type StoredPhoto = { id: number; kind: PhotoKind; storageKey: string; width: number; height: number; sha256: string };

function storageKeyFor(requestId: number, kind: PhotoKind, digest: string): string {
  return `photos/${requestId}/${kind}-${digest}.jpg`;
}

/// Writes the file to private storage and records it. Both versions of a photo are kept, so the
/// newest row of each kind is the current one and nothing is ever overwritten.
export async function storePhoto(input: {
  requestId: number;
  kind: PhotoKind;
  uploadedById: number | null;
  photo: NormalizedPhoto;
  tx?: Prisma.TransactionClient;
}): Promise<StoredPhoto> {
  const storageKey = storageKeyFor(input.requestId, input.kind, input.photo.digest);
  await writeStorageFile(storageKey, input.photo.buffer);
  const db = input.tx ?? prisma;
  return db.photoAsset.create({
    data: {
      requestId: input.requestId,
      kind: input.kind,
      storageKey,
      mime: input.photo.mime,
      width: input.photo.width,
      height: input.photo.height,
      bytes: input.photo.bytes,
      sha256: input.photo.digest,
      uploadedById: input.uploadedById,
    },
    select: { id: true, kind: true, storageKey: true, width: true, height: true, sha256: true },
  });
}

/// The photo the card is rendered from: Marketing's newest edited version when there is one,
/// otherwise the coordinator's newest original.
export async function currentPhoto(requestId: number, tx?: Prisma.TransactionClient): Promise<StoredPhoto | null> {
  const db = tx ?? prisma;
  const photos = await db.photoAsset.findMany({
    where: { requestId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, kind: true, storageKey: true, width: true, height: true, sha256: true },
  });
  return photos.find((photo) => photo.kind === PhotoKind.EDITED) ?? photos.find((photo) => photo.kind === PhotoKind.ORIGINAL) ?? null;
}

export async function latestPhotoOfKind(requestId: number, kind: PhotoKind, tx?: Prisma.TransactionClient): Promise<StoredPhoto | null> {
  const db = tx ?? prisma;
  return db.photoAsset.findFirst({
    where: { requestId, kind },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, kind: true, storageKey: true, width: true, height: true, sha256: true },
  });
}

/// Records a new upload and its audit event in one transaction. The request's input snapshot gets
/// the new photo's digest, so a card built later can prove which photo it used. The update is
/// conditional on the status not having moved meanwhile; if it did, nothing is written.
export async function recordPhotoUpload(input: {
  request: { id: number; status: RequestStatus };
  kind: PhotoKind;
  actor: { id: number; role: Role };
  photo: NormalizedPhoto;
  inputsHash: string;
  newSnapshot: Record<string, unknown>;
  previousDigest: unknown;
  httpRequestId?: string;
}): Promise<StoredPhoto> {
  return prisma.$transaction(async (tx) => {
    const stored = await storePhoto({ requestId: input.request.id, kind: input.kind, uploadedById: input.actor.id, photo: input.photo, tx });
    const change = await tx.cardRequest.updateMany({
      where: { id: input.request.id, status: input.request.status },
      data: { inputSnapshot: input.newSnapshot as Prisma.InputJsonValue, inputsHash: input.inputsHash },
    });
    if (!change.count) throw new AppError('VERSION_CONFLICT');
    await tx.requestEvent.create({ data: {
      requestId: input.request.id, actorId: input.actor.id, actorRole: input.actor.role,
      action: `PHOTO_UPLOADED_${input.kind}`, reason: null,
      fromStatus: input.request.status, toStatus: input.request.status,
      beforeData: { photoDigest: (input.previousDigest ?? null) as Prisma.InputJsonValue },
      afterData: { photoDigest: input.photo.digest },
      requestIdRef: input.httpRequestId ?? null,
    } });
    return stored;
  });
}
