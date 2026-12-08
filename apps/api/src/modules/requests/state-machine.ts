export type Role = 'COORDINATOR' | 'HR' | 'MARKETING' | 'IT' | 'ADMIN' | 'SYSTEM';
/// CARD_BUILDING and BUILD_FAILED are left in the type because old rows and the database enum
/// still carry them. Nothing moves into them any more.
export type Status = 'DRAFT' | 'PENDING_HR' | 'RETURNED' | 'PENDING_MARKETING' | 'CARD_BUILDING' | 'BUILD_FAILED' | 'READY_TO_PRINT' | 'PRINTED';

const allowed: Partial<Record<Status, Partial<Record<Role, Status[]>>>> = {
  DRAFT: { COORDINATOR: ['PENDING_HR'] },
  RETURNED: { COORDINATOR: ['PENDING_HR'] },
  PENDING_HR: { HR: ['RETURNED', 'PENDING_MARKETING'] },
  // Marketing's Send puts the card straight in IT's queue. There is no build step any more: the
  // PDF is made when IT asks for it (addendum v2, section 7).
  // Marketing sends the card on, back to the coordinator, or back to HR when the problem is with
  // the details rather than the photo (owner's instruction, 24 November 2026).
  PENDING_MARKETING: { MARKETING: ['READY_TO_PRINT', 'RETURNED', 'PENDING_HR'] },
  // IT is the last to see the card, so IT can send one back instead of printing it: to the
  // coordinator for a new photo, to Marketing when the edited photo needs another pass, or to HR
  // for wrong details (owner's request, kept from 26 November 2026).
  READY_TO_PRINT: { IT: ['PRINTED', 'RETURNED', 'PENDING_MARKETING', 'PENDING_HR'], ADMIN: ['RETURNED'] },
  // A card already printed goes back through the Admin, for a reprint. IT corrects the text
  // before printing instead (see canEditFields).
  PRINTED: { ADMIN: ['RETURNED'] },
};

/// The Admin stands in for any stage, so a request never gets stuck because the person whose turn
/// it is is away (owner's instruction, 24 November 2026). The Admin inherits every move the table
/// above gives to anyone, which means a new move added for a role is covered here too, instead of
/// being listed again and drifting out of step.
function movesFor(role: Role, from: Status): Status[] {
  const byRole = allowed[from] ?? {};
  if (role !== 'ADMIN') return byRole[role] ?? [];
  return [...new Set(Object.values(byRole).flat())];
}

export function canTransition(role: Role, from: Status, to: Status): boolean {
  return movesFor(role, from).includes(to);
}

/// Who may change the card's text fields without moving the request.
///
/// The coordinator who still owns the request, while it is a draft or has been returned to them.
/// HR while it is with HR, and IT while it is waiting to print — each behind the Admin's own
/// switch, checked in the service, which is what knows the portal settings.
///
/// IT was originally kept out of this altogether (architecture 18.2): a mistake found at the
/// printer had to go back through the Admin. The owner asked on 25 November 2026 for IT to be
/// able to correct it directly, which saves a round trip for a misspelt name found at the last
/// moment. Editing stops once the card is PRINTED, because at that point the card exists and the
/// fix is a reprint, not an edit.
export function canEditFields(role: Role, status: Status): boolean {
  // The Admin may correct the card's text at any stage. This is the owner's own rule from
  // 23 November 2026 ("editing card data after submit: Admin only"), widened on 24 November to
  // every status so the Admin is never refused.
  if (role === 'ADMIN') return true;
  if (role === 'COORDINATOR') return status === 'DRAFT' || status === 'RETURNED';
  // HR may correct a small mistake instead of returning the whole request, but only while the
  // request is with HR and only when the Admin has switched it on (addendum v2, section 5). The
  // switch itself is checked in the service, which knows the portal settings.
  if (role === 'HR') return status === 'PENDING_HR';
  // IT may do the same while the card sits in the print queue.
  return role === 'IT' && status === 'READY_TO_PRINT';
}

export function eventForTransition(to: Status): string | null {
  const events: Partial<Record<Status, string>> = {
    PENDING_HR: 'request.submitted',
    PENDING_MARKETING: 'request.hr_approved',
    READY_TO_PRINT: 'request.ready_to_print',
    RETURNED: 'request.returned',
    PRINTED: 'request.printed',
  };
  return events[to] ?? null;
}
