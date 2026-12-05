import { ChatMessage, ChatThread } from '../types/sila';
import { isValidDate } from './utils';

export type AcknowledgedChatActivityMap = Record<string, number>;

export function getChatActivityTimestampMs(
  chat: Pick<ChatThread, 'last_message_at' | 'updated_at'>
): number {
  const candidate =
    chat.last_message_at && isValidDate(chat.last_message_at)
      ? chat.last_message_at
      : chat.updated_at;
  if (!candidate || !isValidDate(candidate)) return 0;
  return candidate.getTime();
}

export function getParticipantReadTimestampMs(
  chat: Pick<
    ChatThread,
    'student_id' | 'provider_id' | 'student_last_read_at' | 'provider_last_read_at'
  >,
  uid: string
): number {
  if (!uid) return 0;
  const readDate =
    chat.student_id === uid
      ? chat.student_last_read_at
      : chat.provider_id === uid
      ? chat.provider_last_read_at
      : undefined;
  if (!readDate || !isValidDate(readDate)) return 0;
  return readDate.getTime();
}

export function getParticipantClearedTimestampMs(
  chat: Pick<
    ChatThread,
    'student_id' | 'provider_id' | 'student_cleared_at' | 'provider_cleared_at'
  >,
  uid: string
): number {
  if (!uid) return 0;
  const clearedDate =
    chat.student_id === uid
      ? chat.student_cleared_at
      : chat.provider_id === uid
      ? chat.provider_cleared_at
      : undefined;
  if (!clearedDate || !isValidDate(clearedDate)) return 0;
  return clearedDate.getTime();
}

export function isChatUnreadForUser(
  chat: ChatThread,
  currentUserUid?: string | null,
  acknowledgedActivityMsByChatId?: AcknowledgedChatActivityMap
): boolean {
  if (!currentUserUid) return false;
  const isStudent = chat.student_id === currentUserUid;
  const isProvider = chat.provider_id === currentUserUid;
  if (!isStudent && !isProvider) return false;

  if ((isStudent && chat.student_hidden) || (isProvider && chat.provider_hidden)) {
    return false;
  }

  const activityMs = getChatActivityTimestampMs(chat);
  if (activityMs <= 0) return false;

  const clearedMs = getParticipantClearedTimestampMs(chat, currentUserUid);
  if (clearedMs > 0 && activityMs <= clearedMs) {
    return false;
  }

  if (chat.last_message_sender_id) {
    if (chat.last_message_sender_id === currentUserUid) {
      return false;
    }
  } else if (
    chat.last_message === 'Negotiation opened' &&
    !chat.last_message_at
  ) {
    // Legacy initial placeholder thread with no messages yet
    return false;
  }

  const persistedReadMs = getParticipantReadTimestampMs(chat, currentUserUid);
  if (persistedReadMs >= activityMs) {
    return false;
  }

  const ackedMs = acknowledgedActivityMsByChatId?.[chat.id] ?? 0;
  if (ackedMs >= activityMs) {
    return false;
  }

  return true;
}

export function countUnreadChatsForUser(
  chats: ChatThread[],
  currentUserUid?: string | null,
  acknowledgedActivityMsByChatId?: AcknowledgedChatActivityMap
): number {
  if (!currentUserUid || chats.length === 0) return 0;
  let count = 0;
  for (const chat of chats) {
    if (isChatUnreadForUser(chat, currentUserUid, acknowledgedActivityMsByChatId)) {
      count += 1;
    }
  }
  return count;
}

export function getUnreadIncomingMessageIds(
  messages: ChatMessage[],
  currentUserUid?: string | null,
  clearedAt?: Date
): string[] {
  if (!currentUserUid || messages.length === 0) return [];
  const clearedMs = clearedAt && isValidDate(clearedAt) ? clearedAt.getTime() : 0;
  const ids: string[] = [];
  for (const msg of messages) {
    if (msg.sender_id === currentUserUid) continue;
    if (msg.is_read !== false) continue;
    if (clearedMs > 0 && isValidDate(msg.created_at) && msg.created_at.getTime() <= clearedMs) {
      continue;
    }
    ids.push(msg.id);
  }
  return ids;
}
