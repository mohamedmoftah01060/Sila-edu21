import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  Link2,
  Loader2,
  LogIn,
  MessageSquare,
  Sparkles,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { normalizeGroupInviteCode } from '../lib/groupInvites';
import { formatPriceWithCurrency, getPricingModelDisplayLabel } from '../lib/pricing';
import { formatDateTimeWithTimeZone } from '../lib/timezone';
import { formatScheduleDays } from '../lib/weekdays';
import {
  bookFreeTrialFromGroupInvite,
  GroupInviteLookupStatus,
  lookupGroupInvitePreview,
  requestJoinGroupFromInvite,
} from '../services/silaData';
import type { CourseGroup, GroupInvitePreview, UserProfile } from '../types/sila';
import { SafeTextarea } from './SafeTextField';

interface GroupInvitePreviewModalProps {
  open: boolean;
  inviteCodeOrInput: string | null;
  currentUser: UserProfile | null;
  isAuthenticated: boolean;
  existingCourseGroups?: CourseGroup[];
  onClose: () => void;
  onOpenAuth: () => void;
  onOpenChat?: (chatId: string) => void;
  onGoToClassroom?: () => void;
}

export function GroupInvitePreviewModal({
  open,
  inviteCodeOrInput,
  currentUser,
  isAuthenticated,
  existingCourseGroups = [],
  onClose,
  onOpenAuth,
  onOpenChat,
  onGoToClassroom,
}: GroupInvitePreviewModalProps) {
  const { lang, t } = useLanguage();

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<GroupInviteLookupStatus | null>(null);
  const [invite, setInvite] = useState<GroupInvitePreview | null>(null);
  const [fetchError, setFetchError] = useState('');
  const [note, setNote] = useState('');
  const [submittingAction, setSubmittingAction] = useState<'trial' | 'join' | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionResult, setActionResult] = useState<{
    type: 'trial' | 'join';
    id: string;
  } | null>(null);

  const normalizedInputCode = normalizeGroupInviteCode(inviteCodeOrInput);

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

  useEffect(() => {
    if (!open) return;
    setActionError('');
    setActionResult(null);
    setNote('');
  }, [open, inviteCodeOrInput]);

  useEffect(() => {
    if (!open || !inviteCodeOrInput) return;

    if (!normalizedInputCode) {
      setLoading(false);
      setStatus('invalid_format');
      setInvite(null);
      setFetchError('');
      return;
    }

    if (!isAuthenticated || !currentUser) {
      setLoading(false);
      setStatus(null);
      setInvite(null);
      setFetchError('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setFetchError('');
    setStatus(null);
    setInvite(null);

    void lookupGroupInvitePreview(normalizedInputCode)
      .then((res) => {
        if (cancelled) return;
        setStatus(res.status);
        setInvite(res.invite);
      })
      .catch((err) => {
        if (cancelled) return;
        setFetchError(formatFirestoreUiError(err, lang));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, inviteCodeOrInput, normalizedInputCode, isAuthenticated, currentUser, lang]);

  if (!open || !inviteCodeOrInput) return null;

  const isOwnGroup = Boolean(
    currentUser &&
      invite &&
      (currentUser.uid === invite.providerId ||
        (invite.teacherUid && currentUser.uid === invite.teacherUid))
  );

  const isAlreadyMember = Boolean(
    currentUser &&
      invite &&
      existingCourseGroups.some(
        (g) => g.id === invite.groupId && g.member_ids.includes(currentUser.uid)
      )
  );

  const handleBookTrial = async () => {
    if (!invite || !currentUser || submittingAction) return;
    setActionError('');
    setSubmittingAction('trial');
    try {
      const enrollmentId = await bookFreeTrialFromGroupInvite({
        invite,
        student: currentUser,
        note,
        lang,
      });
      setActionResult({ type: 'trial', id: enrollmentId });
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleRequestJoin = async () => {
    if (!invite || !currentUser || submittingAction) return;
    setActionError('');
    setSubmittingAction('join');
    try {
      const chatId = await requestJoinGroupFromInvite({
        invite,
        student: currentUser,
        note,
        lang,
      });
      setActionResult({ type: 'join', id: chatId });
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setSubmittingAction(null);
    }
  };

  const pricingDisplay =
    invite && invite.price !== undefined
      ? `${formatPriceWithCurrency(invite.price, invite.currency)}${
          invite.pricingModel
            ? ` · ${getPricingModelDisplayLabel(invite.pricingModel, lang)}`
            : ''
        }`
      : t('invitePreviewPricingNotSet');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-invite-preview-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5 my-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-5 h-5 text-teal-700 shrink-0" />
            <h2
              id="group-invite-preview-heading"
              className="text-base sm:text-lg font-bold text-slate-900 truncate"
            >
              {t('invitePreviewTitle')}
            </h2>
            {normalizedInputCode && (
              <span
                dir="ltr"
                className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 text-xs font-mono font-bold shrink-0"
              >
                {normalizedInputCode}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeBtn')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Invalid format */}
        {status === 'invalid_format' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-950 font-medium leading-relaxed">
                {t('inviteInvalidFormatError')}
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </div>
        )}

        {/* Unauthenticated Sign-In prompt */}
        {status !== 'invalid_format' && (!isAuthenticated || !currentUser) && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-2">
              <div className="flex items-center gap-2 text-teal-900 font-bold text-sm">
                <GraduationCap className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{t('inviteSignInRequiredTitle')}</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {t('inviteSignInRequiredBody')}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t('signIn')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Loading */}
        {isAuthenticated && currentUser && loading && (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-600 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
            <span>{t('loadingShortLabel')}</span>
          </div>
        )}

        {/* Fetch Error */}
        {isAuthenticated && currentUser && !loading && fetchError && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span dir="auto" className="break-words">{fetchError}</span>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </div>
        )}

        {/* Not Found or Disabled */}
        {isAuthenticated &&
          currentUser &&
          !loading &&
          !fetchError &&
          (status === 'not_found' || status === 'disabled') && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <p className="text-sm text-amber-950 font-medium leading-relaxed">
                  {status === 'disabled'
                    ? t('inviteDisabledError')
                    : t('inviteNotFoundError')}
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {t('closeBtn')}
                </button>
              </div>
            </div>
          )}

        {/* Valid Active Invite Preview Card */}
        {isAuthenticated &&
          currentUser &&
          !loading &&
          !fetchError &&
          status === 'valid' &&
          invite && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <h3
                      dir="auto"
                      className="text-base font-bold text-slate-900 break-words leading-snug"
                    >
                      {invite.title}
                    </h3>
                    {invite.listingTitle && invite.listingTitle !== invite.title && (
                      <p dir="auto" className="text-xs text-teal-800 font-medium break-words">
                        {invite.listingTitle}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold shrink-0">
                    {t('inviteActiveBadge')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200/80">
                    <Building2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">
                        {t('invitePreviewAcademyLabel')}
                      </p>
                      <p dir="auto" className="font-semibold text-slate-900 break-words">
                        {invite.providerName}
                      </p>
                    </div>
                  </div>

                  {invite.teacherName && (
                    <div className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200/80">
                      <UserCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500">
                          {t('invitePreviewTeacherLabel')}
                        </p>
                        <p dir="auto" className="font-semibold text-slate-900 break-words">
                          {invite.teacherName}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200/80">
                    <Calendar className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">
                        {t('invitePreviewScheduleLabel')}
                      </p>
                      <p dir="auto" className="font-semibold text-slate-900 break-words">
                        {formatScheduleDays(invite.workingDays, lang, ' · ', 'flexibleScheduleLabel')} — {invite.workingHours}
                        {invite.durationMinutes ? ` (${invite.durationMinutes}${t('minutesUnitShort')})` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200/80">
                    <Wallet className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">
                        {t('invitePreviewPricingLabel')}
                      </p>
                      <p dir="auto" className="font-semibold text-slate-900 break-words">
                        {pricingDisplay}
                      </p>
                    </div>
                  </div>
                </div>

                {invite.nextSessionAt && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-teal-50/70 border border-teal-200 text-xs text-teal-900 font-semibold">
                    <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>
                      {t('invitePreviewNextSessionLabel')}:{' '}
                      {formatDateTimeWithTimeZone(invite.nextSessionAt, lang)}
                    </span>
                  </div>
                )}
              </div>

              {actionResult ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-950 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>
                      {actionResult.type === 'trial'
                        ? t('inviteTrialSubmittedMsg')
                        : t('inviteJoinRequestedMsg')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {actionResult.type === 'join' && onOpenChat && (
                      <button
                        type="button"
                        onClick={() => onOpenChat(actionResult.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{t('navWorkspace')}</span>
                      </button>
                    )}
                    {actionResult.type === 'trial' && onGoToClassroom && (
                      <button
                        type="button"
                        onClick={onGoToClassroom}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>{t('navClassroom')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {t('closeBtn')}
                    </button>
                  </div>
                </div>
              ) : isOwnGroup ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 font-medium">
                    {t('inviteOwnGroupNotice')}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {t('closeBtn')}
                    </button>
                  </div>
                </div>
              ) : isAlreadyMember ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>{t('inviteAlreadyMemberNotice')}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {onGoToClassroom && (
                      <button
                        type="button"
                        onClick={onGoToClassroom}
                        className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                      >
                        {t('navClassroom')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {t('closeBtn')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <SafeTextarea
                    rows={2}
                    value={note}
                    onValueChange={setNote}
                    placeholder={t('inviteActionNotePlaceholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  />

                  {actionError && (
                    <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span dir="auto" className="break-words">{actionError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={submittingAction !== null}
                      onClick={() => void handleBookTrial()}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-teal-700 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {submittingAction === 'trial' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Sparkles className="w-4 h-4 text-teal-700 shrink-0" />
                      )}
                      <span>{t('inviteBookTrialBtn')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={submittingAction !== null}
                      onClick={() => void handleRequestJoin()}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {submittingAction === 'join' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <MessageSquare className="w-4 h-4 shrink-0" />
                      )}
                      <span>{t('inviteRequestJoinBtn')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );
}
