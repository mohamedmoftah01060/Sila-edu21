import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Check,
  Loader2,
  Lock,
  MessageSquare,
  Pin,
  PinOff,
  Send,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  canUserManageGroupChat,
  canUserReadGroupChat,
  canUserSendGroupChatMessage,
  extractPinnedGroupMessages,
  formatGroupChatError,
  GROUP_CHAT_REALTIME_LIMIT,
  MAX_GROUP_CHAT_MESSAGE_LENGTH,
  validateGroupChatMessageText,
} from '../lib/groupChat';
import { formatDateTime } from '../lib/utils';
import {
  deleteCourseGroupMessage,
  sendCourseGroupMessage,
  subscribeCourseGroupMessages,
  toggleCourseGroupChatMute,
  toggleCourseGroupMessagePin,
} from '../services/silaData';
import type {
  CourseGroup,
  CourseGroupMessage,
  CourseGroupMessageSenderRole,
  UserProfile,
} from '../types/sila';
import { flushFieldValue, SafeTextarea } from './SafeTextField';

export interface CourseGroupChatDrawerProps {
  open: boolean;
  group: CourseGroup | null;
  viewerProfile: UserProfile | null;
  onClose: () => void;
}

export function CourseGroupChatDrawer({
  open,
  group,
  viewerProfile,
  onClose,
}: CourseGroupChatDrawerProps) {
  const { lang, t } = useLanguage();
  const [messages, setMessages] = useState<CourseGroupMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [busyMessageId, setBusyMessageId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [togglingMute, setTogglingMute] = useState(false);
  const [showAllPinned, setShowAllPinned] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const previousCountRef = useRef<number>(0);

  const canRead = useMemo(
    () => Boolean(group && viewerProfile && canUserReadGroupChat(group, viewerProfile.uid)),
    [group, viewerProfile]
  );

  const canManage = useMemo(
    () => Boolean(group && viewerProfile && canUserManageGroupChat(group, viewerProfile.uid)),
    [group, viewerProfile]
  );

  const canSend = useMemo(
    () => Boolean(group && viewerProfile && canUserSendGroupChatMessage(group, viewerProfile.uid)),
    [group, viewerProfile]
  );

  const pinnedMessages = useMemo(() => extractPinnedGroupMessages(messages), [messages]);

  useEffect(() => {
    if (!open || !group?.id || !canRead) {
      setMessages([]);
      setLoading(false);
      previousCountRef.current = 0;
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setConfirmDeleteId(null);
    setShowAllPinned(false);

    const unsubscribe = subscribeCourseGroupMessages(
      group.id,
      (items) => {
        setMessages(items);
        setLoading(false);
      },
      {
        limitCount: GROUP_CHAT_REALTIME_LIMIT,
        onError: (err) => {
          setLoading(false);
          setErrorMsg(formatFirestoreUiError(err, lang));
        },
      }
    );

    return () => {
      unsubscribe();
    };
  }, [open, group?.id, canRead, lang]);

  useEffect(() => {
    if (!open) return;
    if (messages.length === 0) return;
    const isInitialLoad = previousCountRef.current === 0;
    previousCountRef.current = messages.length;
    bottomAnchorRef.current?.scrollIntoView({
      behavior: isInitialLoad ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [open, messages]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const roleBadgeMeta = useCallback(
    (role: CourseGroupMessageSenderRole): { label: string; className: string } => {
      if (role === 'academy') {
        return {
          label: t('groupChatRoleAcademy'),
          className: 'bg-amber-50 border-amber-200 text-amber-900',
        };
      }
      if (role === 'teacher') {
        return {
          label: t('groupChatRoleTeacher'),
          className: 'bg-teal-50 border-teal-200 text-teal-900',
        };
      }
      return {
        label: t('groupChatRoleStudent'),
        className: 'bg-slate-100 border-slate-200 text-slate-700',
      };
    },
    [t]
  );

  const handleSend = useCallback(async () => {
    if (!group || !viewerProfile || sending) return;
    const raw = flushFieldValue(textareaRef, draftText);
    const check = validateGroupChatMessageText(raw);
    if (!check.valid) {
      setErrorMsg(formatGroupChatError(check, lang));
      return;
    }

    setSending(true);
    setErrorMsg('');
    try {
      await sendCourseGroupMessage({
        group,
        sender: viewerProfile,
        text: check.cleanText,
        lang,
      });
      setDraftText('');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setSending(false);
    }
  }, [group, viewerProfile, sending, draftText, lang]);

  const handleTogglePin = async (msg: CourseGroupMessage) => {
    if (!group || !viewerProfile || !canManage || busyMessageId) return;
    setBusyMessageId(msg.id);
    setErrorMsg('');
    try {
      await toggleCourseGroupMessagePin({
        group,
        message: msg,
        actor: viewerProfile,
        lang,
      });
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setBusyMessageId(null);
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!group || !viewerProfile || !canManage || busyMessageId) return;
    setBusyMessageId(messageId);
    setErrorMsg('');
    try {
      await deleteCourseGroupMessage({
        group,
        messageId,
        actor: viewerProfile,
        lang,
      });
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setBusyMessageId(null);
    }
  };

  const handleToggleMute = async () => {
    if (!group || !viewerProfile || !canManage || togglingMute) return;
    setTogglingMute(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await toggleCourseGroupChatMute({
        group,
        actor: viewerProfile,
        isChatMuted: !group.isChatMuted,
        lang,
      });
      setInfoMsg(t('groupChatMuteUpdatedMsg'));
      window.setTimeout(() => setInfoMsg(''), 3000);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setTogglingMute(false);
    }
  };

  if (!open || !group) return null;

  const isMuted = Boolean(group.isChatMuted);
  const visiblePinned = showAllPinned ? pinnedMessages : pinnedMessages.slice(0, 1);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${t('groupChatTitle')} - ${group.title}`}
        className="w-full max-w-lg bg-white h-full flex flex-col shadow-2xl border-s border-slate-200 min-w-0"
      >
        {/* Header */}
        <header className="px-4 sm:px-5 pb-3.5 pt-[max(0.875rem,env(safe-area-inset-top,0px))] border-b border-slate-200 bg-white space-y-2.5 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 text-teal-700 shrink-0" />
                <h3 dir="auto" className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {group.title}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600">
                <span>{t('groupChatTitle')}</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Users className="w-3 h-3 text-slate-400" />
                  <span>
                    {group.member_ids.length} {t('groupChatMembersUnit')}
                  </span>
                </span>
                {isMuted && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{t('groupChatMutedBadge')}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {canManage && (
                <button
                  type="button"
                  disabled={togglingMute}
                  onClick={() => void handleToggleMute()}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap transition ${
                    isMuted
                      ? 'border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100'
                      : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  {isMuted ? (
                    <Unlock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{isMuted ? t('groupChatUnmuteBtn') : t('groupChatMuteBtn')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={t('groupChatCloseBtn')}
                title={t('groupChatCloseBtn')}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-snug">{t('groupChatSubtitle')}</p>
        </header>

        {/* Pinned Announcements Banner */}
        {pinnedMessages.length > 0 && (
          <div className="px-4 py-2.5 bg-amber-50/90 border-b border-amber-200 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-900">
                <Pin className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  {t('groupChatPinnedLabel')} ({pinnedMessages.length})
                </span>
              </div>
              {pinnedMessages.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllPinned((prev) => !prev)}
                  className="text-[11px] font-bold text-amber-900 underline cursor-pointer"
                >
                  {showAllPinned
                    ? t('collapseBtn')
                    : t('showAllMoreBtn', { count: pinnedMessages.length - 1 })}
                </button>
              )}
            </div>

            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {visiblePinned.map((pinMsg) => (
                <div
                  key={`pinned-${pinMsg.id}`}
                  className="flex items-start justify-between gap-2 rounded-lg bg-white/90 border border-amber-200/80 px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p dir="auto" className="text-xs text-slate-800 font-medium break-words">
                      {pinMsg.text}
                    </p>
                    <p dir="auto" className="text-[10px] text-slate-500">
                      {pinMsg.senderName}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={busyMessageId === pinMsg.id}
                      onClick={() => void handleTogglePin(pinMsg)}
                      aria-label={t('groupChatUnpinBtn')}
                      title={t('groupChatUnpinBtn')}
                      className="p-1 rounded text-amber-800 hover:bg-amber-100 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <PinOff className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50/70">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span dir="auto" className="break-words">
                {errorMsg}
              </span>
            </div>
          )}

          {infoMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}

          {!canRead ? (
            <div className="p-6 rounded-xl border border-slate-200 bg-white text-center text-xs text-slate-600">
              {t('groupChatEmptyState')}
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center py-12 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-slate-200 bg-white text-center text-xs text-slate-500">
              {t('groupChatEmptyState')}
            </div>
          ) : (
            messages.map((msg) => {
              const isOwn = Boolean(viewerProfile && msg.senderId === viewerProfile.uid);
              const badge = roleBadgeMeta(msg.senderRole);
              const isConfirmingDelete = confirmDeleteId === msg.id;
              const isBusyMsg = busyMessageId === msg.id;

              if (msg.isSystemNotice) {
                return (
                  <article
                    key={msg.id}
                    className="rounded-xl border border-teal-200 bg-teal-50/90 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-700 text-white text-[10px] font-bold">
                          <BellRing className="w-3 h-3 shrink-0" />
                          <span>{t('groupChatSystemNoticeBadge')}</span>
                        </span>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <span className="text-[10px] text-teal-800 tabular-nums shrink-0">
                        {formatDateTime(msg.createdAt, lang)}
                      </span>
                    </div>

                    <p dir="auto" className="text-xs sm:text-sm text-teal-950 font-medium whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>

                    {canManage && (
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={isBusyMsg}
                          onClick={() => void handleTogglePin(msg)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-teal-200 bg-white text-teal-900 hover:bg-teal-100 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {msg.isPinned ? (
                            <PinOff className="w-3 h-3" />
                          ) : (
                            <Pin className="w-3 h-3" />
                          )}
                          <span>{msg.isPinned ? t('groupChatUnpinBtn') : t('groupChatPinBtn')}</span>
                        </button>
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusyMsg}
                              onClick={() => void handleDeleteMessage(msg.id)}
                              className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {t('groupChatDeleteBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 rounded border border-slate-200 bg-white text-slate-700 text-[10px] font-semibold cursor-pointer"
                            >
                              {t('cancelBtn')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusyMsg}
                            onClick={() => setConfirmDeleteId(msg.id)}
                            aria-label={t('groupChatDeleteBtn')}
                            title={t('groupChatDeleteBtn')}
                            className="p-1 rounded text-red-700 hover:bg-red-100 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              }

              return (
                <article
                  key={msg.id}
                  className={`rounded-xl border p-3 space-y-1.5 ${
                    isOwn
                      ? 'bg-white border-teal-200 shadow-xs'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span dir="auto" className="text-xs font-bold text-slate-900 truncate max-w-[170px]">
                        {msg.senderName}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {msg.isPinned && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold shrink-0">
                          <Pin className="w-2.5 h-2.5" />
                          <span>{t('groupChatPinnedLabel')}</span>
                        </span>
                      )}
                    </div>

                    <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                      {formatDateTime(msg.createdAt, lang)}
                    </span>
                  </div>

                  <p
                    dir="auto"
                    className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed"
                  >
                    {msg.text}
                  </p>

                  {canManage && (
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={isBusyMsg}
                        onClick={() => void handleTogglePin(msg)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-amber-50 text-slate-700 hover:text-amber-900 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {msg.isPinned ? (
                          <PinOff className="w-3 h-3" />
                        ) : (
                          <Pin className="w-3 h-3" />
                        )}
                        <span>{msg.isPinned ? t('groupChatUnpinBtn') : t('groupChatPinBtn')}</span>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusyMsg}
                            onClick={() => void handleDeleteMessage(msg.id)}
                            className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {t('groupChatDeleteBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded border border-slate-200 bg-white text-slate-700 text-[10px] font-semibold cursor-pointer"
                          >
                            {t('cancelBtn')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusyMsg}
                          onClick={() => setConfirmDeleteId(msg.id)}
                          aria-label={t('groupChatDeleteBtn')}
                          title={t('groupChatDeleteBtn')}
                          className="p-1 rounded text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
          <div ref={bottomAnchorRef} />
        </div>

        {/* Footer Composer */}
        <footer className="px-3.5 sm:px-4 pt-3.5 sm:pt-4 pb-[max(0.875rem,env(safe-area-inset-bottom,0px))] border-t border-slate-200 bg-white shrink-0">
          {!canSend ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{t('groupChatMutedStudentNotice')}</span>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-end gap-2"
            >
              <SafeTextarea
                ref={textareaRef}
                value={draftText}
                onValueChange={setDraftText}
                placeholder={t('groupChatPlaceholder')}
                aria-label={t('groupChatPlaceholder')}
                maxLength={MAX_GROUP_CHAT_MESSAGE_LENGTH}
                autoResize
                maxAutoHeight={120}
                submitOnEnter
                onEnterSubmit={() => void handleSend()}
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:border-teal-600 resize-none"
              />
              <button
                type="submit"
                disabled={sending || !draftText.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{t('groupChatSendBtn')}</span>
              </button>
            </form>
          )}
        </footer>
      </div>
    </div>
  );
}
