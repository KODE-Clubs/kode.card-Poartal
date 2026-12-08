import { RECIPIENT_STAGES, type RecipientStage } from '@kode/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';

export type PortalRecipients = Record<RecipientStage, string>;

export type PortalSettings = {
  recipients: PortalRecipients;
  mailFrom: string;
  publicBaseUrl: string;
  notificationsEnabled: boolean;
  remindersEnabled: boolean;
  reminderHours: number;
  hrMayEdit: boolean;
  itMayEdit: boolean;
  workflowEndpoints: { eventRouter: string };
};

export const DEFAULT_EVENT_ROUTER = '/webhook/portal-events';
const DEFAULT_REMINDER_HOURS = 48;

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function address(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/// Reads the stored settings and fills in every field the rest of the portal relies on.
///
/// Portals set up before Phase D stored one `groupMailbox` for HR, Marketing and IT plus an
/// `adminEmail`. Those rows are read as the starting point for the four stage addresses, so an
/// existing portal keeps emailing the same people until the Admin splits them up
/// (addendum v2, section 4).
export function normalizeSettings(stored: unknown): PortalSettings {
  const saved = asObject(stored);
  const savedRecipients = asObject(saved['recipients']);
  const legacyShared = address(saved['groupMailbox']);
  const legacyAdmin = address(saved['adminEmail']);
  const recipients = Object.fromEntries(RECIPIENT_STAGES.map((stage) => {
    const own = address(savedRecipients[stage]);
    const legacy = stage === 'admin' ? legacyAdmin : legacyShared;
    return [stage, own || legacy];
  })) as PortalRecipients;
  const reminderHours = Number(saved['reminderHours']);
  return {
    recipients,
    mailFrom: address(saved['mailFrom']),
    publicBaseUrl: address(saved['publicBaseUrl']) || env.PUBLIC_BASE_URL,
    notificationsEnabled: saved['notificationsEnabled'] !== false,
    remindersEnabled: saved['remindersEnabled'] !== false,
    reminderHours: Number.isInteger(reminderHours) && reminderHours >= 1 && reminderHours <= 720 ? reminderHours : DEFAULT_REMINDER_HOURS,
    // HR editing is on until the owner decides otherwise (addendum v2, section 5), and IT
    // editing likewise (owner's instruction, 25 November 2026). Both read "on unless explicitly
    // turned off", so a portal saved before either switch existed keeps working.
    hrMayEdit: saved['hrMayEdit'] !== false,
    itMayEdit: saved['itMayEdit'] !== false,
    workflowEndpoints: { eventRouter: address(asObject(saved['workflowEndpoints'])['eventRouter']) || DEFAULT_EVENT_ROUTER },
  };
}

export async function portalSettings(tx?: Prisma.TransactionClient): Promise<PortalSettings> {
  const db = tx ?? prisma;
  const setting = await db.portalSetting.findUnique({ where: { key: 'portal' } });
  return normalizeSettings(setting?.value);
}

/// What the workflow needs in order to send one email: who receives it, who it comes from, and
/// where the portal lives. Credentials are never part of this (addendum v2, section 9).
export function deliveryBlock(settings: PortalSettings) {
  return {
    recipients: settings.recipients,
    mailFrom: settings.mailFrom,
    publicBaseUrl: settings.publicBaseUrl,
    notificationsEnabled: settings.notificationsEnabled,
    reminderHours: settings.reminderHours,
    workflowEndpoints: settings.workflowEndpoints,
  };
}
