/** INTERNAL REPOSITORY — the queries the reminder workflow (n8n WF2) needs. */
import { RequestStatus } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';

export const internalRepository = {
  /** Requests waiting at a stage (HR, Marketing, IT) since before `threshold`, oldest first. */
  staleRequests(threshold: Date) {
    return prisma.cardRequest.findMany({
      // There is no build step any more, so a stale request is simply one nobody has acted on.
      where: { status: { in: [RequestStatus.PENDING_HR, RequestStatus.PENDING_MARKETING, RequestStatus.READY_TO_PRINT] }, updatedAt: { lte: threshold } },
      include: { department: true },
      orderBy: { updatedAt: 'asc' },
      take: 500,
    });
  },
};
