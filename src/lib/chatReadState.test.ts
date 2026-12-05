import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countUnreadChatsForUser,
  getUnreadIncomingMessageIds,
  isChatUnreadForUser,
} from './chatReadState';
import { ChatMessage, ChatThread } from '../types/sila';

function makeChat(overrides: Partial<ChatThread> = {}): ChatThread {
  return {
    id: 'chat_1',
    listing_id: 'listing_1',
    listing_title: 'Arabic Grammar Course',
    student_id: 'student_1',
    student_name: 'Student One',
    provider_id: 'provider_1',
    provider_name: 'Teacher One',
    agreement_status: 'negotiating',
    agreed_price: 200,
    agreed_sessions_count: 4,
    last_message: 'Hello teacher',
    created_at: new Date('2026-11-26T10:00:00Z'),
    updated_at: new Date('2026-11-26T10:05:00Z'),
    ...overrides,
  };
}

test('marks chat unread only when last message is from the other party and not read after it', () => {
  const tMsg = new Date('2026-11-26T10:05:00Z');
  const chatFromStudent = makeChat({
    last_message_sender_id: 'student_1',
    last_message_at: tMsg,
    updated_at: tMsg,
  });

  // Sender never sees their own message as unread
  assert.equal(isChatUnreadForUser(chatFromStudent, 'student_1'), false);
  // Recipient sees it as unread before opening
  assert.equal(isChatUnreadForUser(chatFromStudent, 'provider_1'), true);

  // Opening optimistically clears only that chat immediately
  const acked = { [chatFromStudent.id]: tMsg.getTime() };
  assert.equal(isChatUnreadForUser(chatFromStudent, 'provider_1', acked), false);

  // Persisted read timestamp >= last_message_at clears permanently
  const readChat = makeChat({
    last_message_sender_id: 'student_1',
    last_message_at: tMsg,
    updated_at: tMsg,
    provider_last_read_at: new Date('2026-11-26T10:05:01Z'),
  });
  assert.equal(isChatUnreadForUser(readChat, 'provider_1'), false);

  // A subsequent incoming message after persisted read (and after acked) turns unread back on
  const tMsg2 = new Date('2026-11-26T10:06:00Z');
  const newerChat = makeChat({
    last_message_sender_id: 'student_1',
    last_message_at: tMsg2,
    updated_at: tMsg2,
    provider_last_read_at: new Date('2026-11-26T10:05:01Z'),
  });
  assert.equal(isChatUnreadForUser(newerChat, 'provider_1', acked), true);
});

test('reading one chat clears only that chat badge while keeping other unread chats badged', () => {
  const t1 = new Date('2026-11-26T10:05:00Z');
  const t2 = new Date('2026-11-26T10:07:00Z');
  const chat1 = makeChat({
    id: 'chat_1',
    last_message_sender_id: 'student_1',
    last_message_at: t1,
    updated_at: t1,
  });
  const chat2 = makeChat({
    id: 'chat_2',
    student_id: 'student_2',
    student_name: 'Student Two',
    last_message_sender_id: 'student_2',
    last_message_at: t2,
    updated_at: t2,
  });
  const chat3 = makeChat({
    id: 'chat_3',
    last_message_sender_id: 'provider_1',
    last_message_at: t2,
    updated_at: t2,
  });

  const all = [chat1, chat2, chat3];
  assert.equal(countUnreadChatsForUser(all, 'provider_1'), 2);

  // Open chat_1 only -> count drops from 2 to 1, chat_2 remains unread
  const acked = { chat_1: t1.getTime() };
  assert.equal(isChatUnreadForUser(chat1, 'provider_1', acked), false);
  assert.equal(isChatUnreadForUser(chat2, 'provider_1', acked), true);
  assert.equal(countUnreadChatsForUser(all, 'provider_1', acked), 1);
});

test('hidden, cleared, legacy empty placeholder, and non-participant admin chats are never unread', () => {
  const t1 = new Date('2026-11-26T10:05:00Z');
  assert.equal(
    isChatUnreadForUser(
      makeChat({
        last_message_sender_id: 'student_1',
        last_message_at: t1,
        provider_hidden: true,
      }),
      'provider_1'
    ),
    false
  );

  assert.equal(
    isChatUnreadForUser(
      makeChat({
        last_message_sender_id: 'student_1',
        last_message_at: t1,
        provider_cleared_at: new Date('2026-11-26T10:06:00Z'),
      }),
      'provider_1'
    ),
    false
  );

  // Super Admin inspecting a third-party chat
  assert.equal(
    isChatUnreadForUser(
      makeChat({
        last_message_sender_id: 'student_1',
        last_message_at: t1,
      }),
      'super_admin_uid'
    ),
    false
  );

  // Legacy placeholder chat without messages
  assert.equal(
    isChatUnreadForUser(
      makeChat({
        last_message: 'Negotiation opened',
        last_message_sender_id: undefined,
        last_message_at: undefined,
      }),
      'provider_1'
    ),
    false
  );
});

test('getUnreadIncomingMessageIds identifies only unread messages from the other party after clearedAt', () => {
  const messages: ChatMessage[] = [
    {
      id: 'm1',
      sender_id: 'student_1',
      sender_name: 'Student',
      content: 'Old cleared',
      message_type: 'text',
      is_read: false,
      created_at: new Date('2026-11-26T09:00:00Z'),
    },
    {
      id: 'm2',
      sender_id: 'provider_1',
      sender_name: 'Provider',
      content: 'My own msg',
      message_type: 'text',
      is_read: false,
      created_at: new Date('2026-11-26T10:01:00Z'),
    },
    {
      id: 'm3',
      sender_id: 'student_1',
      sender_name: 'Student',
      content: 'Already read',
      message_type: 'text',
      is_read: true,
      created_at: new Date('2026-11-26T10:02:00Z'),
    },
    {
      id: 'm4',
      sender_id: 'student_1',
      sender_name: 'Student',
      content: 'Unread incoming',
      message_type: 'text',
      is_read: false,
      created_at: new Date('2026-11-26T10:03:00Z'),
    },
  ];

  const ids = getUnreadIncomingMessageIds(
    messages,
    'provider_1',
    new Date('2026-11-26T09:30:00Z')
  );
  assert.deepEqual(ids, ['m4']);
});
