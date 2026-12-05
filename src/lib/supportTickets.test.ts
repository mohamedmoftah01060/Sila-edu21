import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countOpenSupportTickets,
  filterSupportTicketsByStatus,
  sortSupportTickets,
  validateSupportTicketInput,
  validateSupportTicketReply,
} from './supportTickets';
import type { SupportTicket } from '../types/sila';

test('validateSupportTicketInput enforces required fields and categories', () => {
  assert.deepEqual(
    validateSupportTicketInput({
      academyId: '',
      category: 'technical_issue',
      subject: 'Audio issue',
      message: 'Cannot hear audio in link',
    }),
    { ok: false, errorCode: 'missing_academy' }
  );

  assert.deepEqual(
    validateSupportTicketInput({
      academyId: 'acad_1',
      category: 'schedule_change',
      subject: ' ',
      message: 'Need to shift to 8 PM',
    }),
    { ok: false, errorCode: 'empty_subject' }
  );

  assert.deepEqual(
    validateSupportTicketInput({
      academyId: 'acad_1',
      category: 'package_renewal',
      subject: 'Renew 8 sessions',
      message: 'Please send renewal details.',
    }),
    {
      ok: true,
      category: 'package_renewal',
      subject: 'Renew 8 sessions',
      message: 'Please send renewal details.',
    }
  );
});

test('validateSupportTicketReply trims and rejects blank replies', () => {
  assert.deepEqual(validateSupportTicketReply('   '), { ok: false, errorCode: 'empty_reply' });
  assert.deepEqual(validateSupportTicketReply('  Updated your slot.  '), {
    ok: true,
    reply: 'Updated your slot.',
  });
});

test('sortSupportTickets and filterSupportTicketsByStatus prioritize open tickets then newest', () => {
  const tickets: SupportTicket[] = [
    {
      id: 't1',
      studentId: 's1',
      studentName: 'Amina',
      academyId: 'acad_1',
      academyName: 'Al-Noor',
      category: 'technical_issue',
      subject: 'Old resolved',
      message: 'Fixed',
      status: 'resolved',
      createdAt: new Date('2026-11-20T10:00:00Z'),
      updatedAt: new Date('2026-11-25T10:00:00Z'),
    },
    {
      id: 't2',
      studentId: 's2',
      studentName: 'Omar',
      academyId: 'acad_1',
      academyName: 'Al-Noor',
      category: 'schedule_change',
      subject: 'Newer open',
      message: 'Please move Tuesday',
      status: 'open',
      createdAt: new Date('2026-11-26T10:00:00Z'),
      updatedAt: new Date('2026-11-27T10:00:00Z'),
    },
    {
      id: 't3',
      studentId: 's3',
      studentName: 'Sara',
      academyId: 'acad_1',
      academyName: 'Al-Noor',
      category: 'package_renewal',
      subject: 'Older open',
      message: 'Want to renew',
      status: 'open',
      createdAt: new Date('2026-11-24T10:00:00Z'),
      updatedAt: new Date('2026-11-24T10:00:00Z'),
    },
  ];

  assert.equal(countOpenSupportTickets(tickets), 2);
  assert.deepEqual(
    sortSupportTickets(tickets).map((t) => t.id),
    ['t2', 't3', 't1']
  );
  assert.deepEqual(
    filterSupportTicketsByStatus(tickets, 'open').map((t) => t.id),
    ['t2', 't3']
  );
  assert.deepEqual(
    filterSupportTicketsByStatus(tickets, 'resolved').map((t) => t.id),
    ['t1']
  );
});
