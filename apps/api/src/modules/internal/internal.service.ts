/** INTERNAL SERVICE — data for the n8n reminder and failure-alert workflows. */
import { deliveryBlock, portalSettings } from '../admin/settings.service.js';
import { internalRepository } from './internal.repository.js';

const HOUR = 3_600_000;

export const internalService = {
  /** Requests nobody has acted on for `olderThanHours` (or the Admin's reminder setting). */
  async staleRequests(olderThanHours?: number) {
    const settings = await portalSettings();
    const reminderHours = olderThanHours ?? settings.reminderHours;
    const requests = await internalRepository.staleRequests(new Date(Date.now() - reminderHours * HOUR));
    const base = settings.publicBaseUrl.replace(/\/$/, '');
    return {
      generatedAt: new Date().toISOString(),
      remindersEnabled: settings.remindersEnabled,
      delivery: { ...deliveryBlock(settings), reminderHours },
      items: requests.map((item) => ({
        id: item.id,
        employeeId: item.employeeId,
        employeeName: `${item.firstName} ${item.lastName}`,
        department: item.department.name,
        status: item.status,
        since: item.updatedAt.toISOString(),
        hoursWaiting: Math.max(0, (Date.now() - item.updatedAt.getTime()) / HOUR),
        link: `${base}/?request=${item.id}`,
      })),
    };
  },

  /** The addresses WF2/WF3 need when they cannot read a payload (e.g. the reminder run itself failed). */
  async deliverySettings() {
    const settings = await portalSettings();
    return { ...deliveryBlock(settings), remindersEnabled: settings.remindersEnabled };
  },
};
