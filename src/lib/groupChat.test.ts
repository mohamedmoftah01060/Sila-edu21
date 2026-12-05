import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMeetingLinkSystemNoticeText,
  canUserManageGroupChat,
  canUserReadGroupChat,
  canUserSendGroupChatMessage,
  extractPinnedGroupMessages,
  MAX_GROUP_CHAT_MESSAGE_LENGTH,
  resolveGroupChatSenderRole,
  sortGroupMessagesChronologically,
  validateGroupChatMessageText,
} from './groupChat';
import type { CourseGroup, CourseGroupMessage } from '../types/sila';

function makeGroup(overrides: Partial<CourseGroup> = {}): CourseGroup {
  const now = new Date('2026-11-27T12:00:00Z');
  return {
    id: 'grp_1',
    provider_id: 'acad_1',
    provider_name: 'Al-Noor Academy',
    assigned_teacher_uid: 'tch_1',
    assigned_teacher_name: 'Ustadh Tariq',
    substitute_teacher_uid: 'sub_1',
    substitute_teacher_name: 'Ustadha Salma',
    title: 'Tajweed Circle',
    member_ids: ['stu_1', 'stu_2'],
    member_names: ['Omar', 'Aisha'],
    working_days: ['Mon'],
    working_hours: '18:00',
    isChatMuted: false,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeMsg(overrides: Partial<CourseGroupMessage> = {}): CourseGroupMessage {
  return {
    id: 'msg_1',
    groupId: 'grp_1',
    senderId: 'stu_1',
    senderName: 'Omar',
    senderRole: 'student',
    text: 'Assalamu alaikum',
    isPinned: false,
    isSystemNotice: false,
    createdAt: new Date('2026-11-27T12:05:00Z'),
    ...overrides,
  };
}

test('resolveGroupChatSenderRole identifies academy, teacher, substitute, student, and rejects outsiders', () => {
  const grp = makeGroup();
  assert.equal(resolveGroupChatSenderRole(grp, 'acad_1'), 'academy');
  assert.equal(resolveGroupChatSenderRole(grp, 'tch_1'), 'teacher');
  assert.equal(resolveGroupChatSenderRole(grp, 'sub_1'), 'teacher');
  assert.equal(resolveGroupChatSenderRole(grp, 'stu_1'), 'student');
  assert.equal(resolveGroupChatSenderRole(grp, 'outsider_99'), null);
  assert.equal(resolveGroupChatSenderRole(grp, ''), null);
});

test('canUserManageGroupChat limits pin, delete, and mute controls to academy admin and assigned teacher', () => {
  const grp = makeGroup();
  assert.equal(canUserManageGroupChat(grp, 'acad_1'), true);
  assert.equal(canUserManageGroupChat(grp, 'tch_1'), true);
  assert.equal(canUserManageGroupChat(grp, 'sub_1'), false);
  assert.equal(canUserManageGroupChat(grp, 'stu_1'), false);
  assert.equal(canUserManageGroupChat(grp, 'outsider'), false);
});

test('canUserSendGroupChatMessage enforces read-only mute for students while allowing academy/teachers', () => {
  const openGrp = makeGroup({ isChatMuted: false });
  assert.equal(canUserSendGroupChatMessage(openGrp, 'stu_1'), true);
  assert.equal(canUserSendGroupChatMessage(openGrp, 'outsider'), false);

  const mutedGrp = makeGroup({ isChatMuted: true });
  assert.equal(canUserSendGroupChatMessage(mutedGrp, 'stu_1'), false);
  assert.equal(canUserSendGroupChatMessage(mutedGrp, 'acad_1'), true);
  assert.equal(canUserSendGroupChatMessage(mutedGrp, 'tch_1'), true);
  assert.equal(canUserSendGroupChatMessage(mutedGrp, 'sub_1'), true);

  const deletedGrp = makeGroup({ is_deleted: true });
  assert.equal(canUserReadGroupChat(deletedGrp, 'stu_1'), false);
  assert.equal(canUserSendGroupChatMessage(deletedGrp, 'acad_1'), false);
});

test('validateGroupChatMessageText rejects empty and oversized messages cleanly', () => {
  assert.equal(validateGroupChatMessageText('   ').valid, false);
  assert.equal(validateGroupChatMessageText('  Hello group  ').valid, true);
  assert.equal(validateGroupChatMessageText('  Hello group  ').cleanText, 'Hello group');
  assert.equal(
    validateGroupChatMessageText('a'.repeat(MAX_GROUP_CHAT_MESSAGE_LENGTH + 1)).valid,
    false
  );
});

test('sortGroupMessagesChronologically and extractPinnedGroupMessages order messages deterministically', () => {
  const m1 = makeMsg({ id: 'm1', createdAt: new Date('2026-11-27T10:00:00Z'), isPinned: true });
  const m2 = makeMsg({ id: 'm2', createdAt: new Date('2026-11-27T12:00:00Z'), isPinned: false });
  const m3 = makeMsg({ id: 'm3', createdAt: new Date('2026-11-27T11:00:00Z'), isPinned: true });

  const sorted = sortGroupMessagesChronologically([m2, m3, m1]);
  assert.deepEqual(
    sorted.map((m) => m.id),
    ['m1', 'm3', 'm2']
  );

  const pinned = extractPinnedGroupMessages([m1, m2, m3]);
  assert.deepEqual(
    pinned.map((m) => m.id),
    ['m3', 'm1']
  );
});

test('buildMeetingLinkSystemNoticeText distinguishes initial upload vs link update in both languages', () => {
  const enNew = buildMeetingLinkSystemNoticeText({
    senderName: 'Ustadh Tariq',
    groupTitle: 'Hifz Circle',
    isUpdate: false,
    lang: 'en',
  });
  const enUpd = buildMeetingLinkSystemNoticeText({
    senderName: 'Ustadh Tariq',
    groupTitle: 'Hifz Circle',
    isUpdate: true,
    lang: 'en',
  });
  const arNew = buildMeetingLinkSystemNoticeText({
    senderName: 'أ. طارق',
    groupTitle: 'حلقة الحفظ',
    isUpdate: false,
    lang: 'ar',
  });
  assert.ok(enNew.includes('uploaded') && enNew.includes('Hifz Circle'));
  assert.ok(enUpd.includes('updated') && enUpd.includes('Ustadh Tariq'));
  assert.ok(arNew.includes('رفع') && arNew.includes('حلقة الحفظ'));
});
