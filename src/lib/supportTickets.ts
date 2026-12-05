import type { SupportTicket, SupportTicketCategory, SupportTicketStatus } from '../types/sila';

export const SUPPORT_TICKET_CATEGORIES: readonly SupportTicketCategory[] = [
  'technical_issue',
  'schedule_change',
  'package_renewal',
  'other',
] as const;

export const SUPPORT_TICKET_MAX_SUBJECT_LENGTH = 120;
export const SUPPORT_TICKET_MAX_MESSAGE_LENGTH = 1500;
export const SUPPORT_TICKET_MAX_REPLY_LENGTH = 1500;

export function sanitizeSupportText(value: string, maxLength: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function validateSupportTicketInput(params: {
  academyId?: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
}):
  | { ok: true; category: SupportTicketCategory; subject: string; message: string }
  | { ok: false; errorCode: 'missing_academy' | 'invalid_category' | 'empty_subject' | 'empty_message' } {
  if (!params.academyId || !params.academyId.trim()) {
    return { ok: false, errorCode: 'missing_academy' };
  }
  if (!SUPPORT_TICKET_CATEGORIES.includes(params.category)) {
    return { ok: false, errorCode: 'invalid_category' };
  }
  const subject = sanitizeSupportText(params.subject, SUPPORT_TICKET_MAX_SUBJECT_LENGTH);
  if (subject.length < 2) {
    return { ok: false, errorCode: 'empty_subject' };
  }
  const message = params.message.trim().slice(0, SUPPORT_TICKET_MAX_MESSAGE_LENGTH);
  if (message.length < 3) {
    return { ok: false, errorCode: 'empty_message' };
  }
  return { ok: true, category: params.category, subject, message };
}

export function validateSupportTicketReply(reply: string):
  | { ok: true; reply: string }
  | { ok: false; errorCode: 'empty_reply' } {
  const clean = reply.trim().slice(0, SUPPORT_TICKET_MAX_REPLY_LENGTH);
  if (!clean) {
    return { ok: false, errorCode: 'empty_reply' };
  }
  return { ok: true, reply: clean };
}

export function sortSupportTickets(tickets: SupportTicket[]): SupportTicket[] {
  return [...tickets].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'open' ? -1 : 1;
    }
    return b.updatedAt.getTime() - a.updatedAt.getTime();
  });
}

export function countOpenSupportTickets(tickets: SupportTicket[]): number {
  let count = 0;
  for (const ticket of tickets) {
    if (ticket.status === 'open') count += 1;
  }
  return count;
}

export function filterSupportTicketsByStatus(
  tickets: SupportTicket[],
  filter: 'all' | SupportTicketStatus
): SupportTicket[] {
  const sorted = sortSupportTickets(tickets);
  if (filter === 'all') return sorted;
  return sorted.filter((t) => t.status === filter);
}
