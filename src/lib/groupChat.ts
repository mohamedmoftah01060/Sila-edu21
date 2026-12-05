import { getTranslation, TranslationKey, TranslationParams } from '../i18n/translations';
import type {
  CourseGroup,
  CourseGroupMessage,
  CourseGroupMessageSenderRole,
} from '../types/sila';
import { normalizeAppLanguage } from './languages';

export const MAX_GROUP_CHAT_MESSAGE_LENGTH = 2000;
export const GROUP_CHAT_REALTIME_LIMIT = 50;

export function resolveGroupChatSenderRole(
  group: Pick<
    CourseGroup,
    'provider_id' | 'assigned_teacher_uid' | 'substitute_teacher_uid' | 'member_ids'
  >,
  userUid: string
): CourseGroupMessageSenderRole | null {
  const uid = String(userUid || '').trim();
  if (!uid) return null;
  if (group.provider_id === uid) return 'academy';
  if (group.assigned_teacher_uid === uid || group.substitute_teacher_uid === uid) {
    return 'teacher';
  }
  if (Array.isArray(group.member_ids) && group.member_ids.includes(uid)) {
    return 'student';
  }
  return null;
}

export function canUserReadGroupChat(
  group: Pick<
    CourseGroup,
    'provider_id' | 'assigned_teacher_uid' | 'substitute_teacher_uid' | 'member_ids' | 'is_deleted'
  >,
  userUid: string
): boolean {
  const uid = String(userUid || '').trim();
  if (!uid) return false;
  const role = resolveGroupChatSenderRole(group, uid);
  if (!role) return false;
  if (role === 'student' && group.is_deleted === true) return false;
  return true;
}

export function canUserManageGroupChat(
  group: Pick<CourseGroup, 'provider_id' | 'assigned_teacher_uid'>,
  userUid: string
): boolean {
  const uid = String(userUid || '').trim();
  if (!uid) return false;
  return group.provider_id === uid || group.assigned_teacher_uid === uid;
}

export function canUserSendGroupChatMessage(
  group: Pick<
    CourseGroup,
    | 'provider_id'
    | 'assigned_teacher_uid'
    | 'substitute_teacher_uid'
    | 'member_ids'
    | 'isChatMuted'
    | 'is_deleted'
  >,
  userUid: string
): boolean {
  const uid = String(userUid || '').trim();
  if (!uid || group.is_deleted === true) return false;
  const role = resolveGroupChatSenderRole(group, uid);
  if (!role) return false;
  if (role === 'academy' || role === 'teacher') return true;
  return !group.isChatMuted;
}

export function validateGroupChatMessageText(rawText: string): {
  valid: boolean;
  cleanText: string;
  errorKey?: TranslationKey;
  errorParams?: TranslationParams;
  errorEn?: string;
  errorAr?: string;
} {
  const cleanText = String(rawText || '').trim();
  if (!cleanText) {
    return {
      valid: false,
      cleanText: '',
      errorKey: 'groupChatErrEmpty',
      errorEn: 'Message cannot be empty.',
      errorAr: 'لا يمكن إرسال رسالة فارغة.',
    };
  }
  if (cleanText.length > MAX_GROUP_CHAT_MESSAGE_LENGTH) {
    return {
      valid: false,
      cleanText: cleanText.slice(0, MAX_GROUP_CHAT_MESSAGE_LENGTH),
      errorKey: 'groupChatErrMaxLen',
      errorParams: { max: MAX_GROUP_CHAT_MESSAGE_LENGTH },
      errorEn: `Message must be ${MAX_GROUP_CHAT_MESSAGE_LENGTH} characters or fewer.`,
      errorAr: `يجب ألا تتجاوز الرسالة ${MAX_GROUP_CHAT_MESSAGE_LENGTH} حرف.`,
    };
  }
  return { valid: true, cleanText };
}

export function formatGroupChatError(
  check: Pick<ReturnType<typeof validateGroupChatMessageText>, 'errorKey' | 'errorParams' | 'errorAr' | 'errorEn'>,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (check.errorKey) {
    return getTranslation(safeLang, check.errorKey, check.errorParams);
  }
  return safeLang === 'ar' ? check.errorAr || '' : check.errorEn || '';
}

export function sortGroupMessagesChronologically(
  messages: CourseGroupMessage[]
): CourseGroupMessage[] {
  return [...messages].sort((a, b) => {
    const diff = a.createdAt.getTime() - b.createdAt.getTime();
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

export function extractPinnedGroupMessages(
  messages: CourseGroupMessage[]
): CourseGroupMessage[] {
  return messages
    .filter((m) => m.isPinned)
    .sort((a, b) => {
      const diff = b.createdAt.getTime() - a.createdAt.getTime();
      if (diff !== 0) return diff;
      return b.id.localeCompare(a.id);
    });
}

export function buildMeetingLinkSystemNoticeText(params: {
  senderName: string;
  groupTitle: string;
  isUpdate: boolean;
  lang: string;
}): string {
  const safeLang = normalizeAppLanguage(params.lang, 'en');
  const actor =
    String(params.senderName || '').trim() || getTranslation(safeLang, 'fallbackTeacherLabel');
  const title =
    String(params.groupTitle || '').trim() || getTranslation(safeLang, 'fallbackGroupLabel');
  return getTranslation(
    safeLang,
    params.isUpdate ? 'groupChatNoticeLinkUpdated' : 'groupChatNoticeLinkUploaded',
    { actor, title }
  );
}
