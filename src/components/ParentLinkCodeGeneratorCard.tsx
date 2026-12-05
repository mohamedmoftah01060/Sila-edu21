import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import {
  buildParentLinkShareMessage,
  formatCodeRemainingTime,
  isParentLinkCodeUsable,
} from '../lib/parentStudentLink';
import {
  fetchCreatorParentLinkCodes,
  fetchStudentParentLinkCodes,
  generateParentStudentLinkCode,
  revokeParentStudentLinkCode,
  subscribeStudentLinkedParents,
  unlinkParentStudent,
} from '../services/silaData';
import type {
  ClassEnrollment,
  ParentStudentLink,
  ParentStudentLinkCode,
} from '../types/sila';

interface ParentLinkCodeGeneratorCardProps {
  studentUid: string;
  studentName: string;
  enrollment?: ClassEnrollment;
  enrollmentIds?: string[];
  showLinkedParents?: boolean;
  linkedParents?: ParentStudentLink[];
  enrollmentsForUnlink?: ClassEnrollment[];
  compact?: boolean;
  disabled?: boolean;
}

async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function ParentLinkCodeGeneratorCard({
  studentUid,
  studentName,
  enrollment,
  enrollmentIds,
  showLinkedParents = false,
  linkedParents: linkedParentsProp,
  enrollmentsForUnlink = [],
  compact = false,
  disabled = false,
}: ParentLinkCodeGeneratorCardProps) {
  const { lang, t } = useLanguage();
  const { profile } = useAuth();

  const [codes, setCodes] = useState<ParentStudentLinkCode[]>([]);
  const [fallbackLinkedParents, setFallbackLinkedParents] = useState<ParentStudentLink[]>([]);
  const [generating, setGenerating] = useState(false);
  const [revokingCode, setRevokingCode] = useState<string | null>(null);
  const [unlinkingParentUid, setUnlinkingParentUid] = useState<string | null>(null);
  const [confirmUnlinkUid, setConfirmUnlinkUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const linkedParents = linkedParentsProp ?? fallbackLinkedParents;
  const isSelfStudent = Boolean(profile && profile.uid === studentUid);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!profile || !studentUid) {
      setCodes([]);
      return;
    }
    let cancelled = false;
    const loader = isSelfStudent
      ? fetchStudentParentLinkCodes(studentUid)
      : fetchCreatorParentLinkCodes(profile.uid).then((items) =>
          items.filter((c) => c.student_uid === studentUid)
        );
    void loader
      .then((items) => {
        if (!cancelled) setCodes(items);
      })
      .catch((err) => {
        console.warn('Parent link codes fetch warning:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [profile, studentUid, isSelfStudent]);

  const { isBackgrounded } = useAppLifecycleState();

  useEffect(() => {
    if (!showLinkedParents || !studentUid || linkedParentsProp !== undefined) {
      setFallbackLinkedParents([]);
      return;
    }
    if (isBackgrounded) return;
    return registerListener(
      { key: 'classroom:student_linked_parents', screen: 'classroom', essential: false },
      () =>
        subscribeStudentLinkedParents(
          studentUid,
          (items) => setFallbackLinkedParents(items),
          (err) => console.warn('Student linked parents listener warning:', err)
        )
    );
  }, [showLinkedParents, studentUid, linkedParentsProp, isBackgrounded]);

  const activeCode = useMemo(() => {
    const now = new Date(nowMs);
    return codes.find((c) => isParentLinkCodeUsable(c, now)) || null;
  }, [codes, nowMs]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const handleGenerate = async () => {
    if (!profile || disabled || generating) return;
    setErrorMsg('');
    setFeedback('');
    setGenerating(true);
    try {
      const created = await generateParentStudentLinkCode({
        studentUid,
        studentName,
        actorProfile: profile,
        enrollment,
        enrollmentIds,
      });
      setCodes((prev) => [created, ...prev.filter((c) => c.code !== created.code)]);
      setNowMs(Date.now());
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeCode) return;
    const ok = await copyToClipboardSafe(activeCode.code);
    if (ok) {
      showTempFeedback(t('codeCopiedMsg'));
    }
  };

  const handleQuickShare = async () => {
    if (!activeCode) return;
    const text = buildParentLinkShareMessage({
      code: activeCode.code,
      studentName,
      lang,
    });
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: t('parentLinkSectionTitle'),
          text,
        });
        showTempFeedback(t('codeSharedMsg'));
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }
    const ok = await copyToClipboardSafe(text);
    if (ok) {
      showTempFeedback(t('codeSharedMsg'));
    }
  };

  const handleRevoke = async () => {
    if (!activeCode || revokingCode) return;
    setErrorMsg('');
    const targetCode = activeCode.code;
    setRevokingCode(targetCode);
    try {
      await revokeParentStudentLinkCode(targetCode);
      setCodes((prev) =>
        prev.map((c) => (c.code === targetCode ? { ...c, status: 'revoked' } : c))
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setRevokingCode(null);
    }
  };

  const handleUnlinkParent = async (parentUid: string) => {
    if (unlinkingParentUid) return;
    setErrorMsg('');
    setUnlinkingParentUid(parentUid);
    try {
      await unlinkParentStudent({
        parentUid,
        studentUid,
        enrollments: enrollmentsForUnlink,
      });
      setConfirmUnlinkUid(null);
      if (linkedParentsProp === undefined) {
        setFallbackLinkedParents((prev) => prev.filter((l) => l.parent_uid !== parentUid));
      }
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setUnlinkingParentUid(null);
    }
  };

  if (!profile) return null;

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white ${
        compact ? 'p-3.5 space-y-3' : 'p-4 sm:p-5 space-y-4'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-slate-900 truncate`}>
              {t('parentLinkSectionTitle')}
            </h3>
          </div>
          {!compact && (
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('parentLinkSectionSubtitle')}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={disabled || generating}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {generating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : activeCode ? (
            <RefreshCw className="w-3.5 h-3.5" />
          ) : (
            <KeyRound className="w-3.5 h-3.5" />
          )}
          <span>{activeCode ? t('regenerateCodeBtnLabel') : t('generateParentLinkCodeBtn')}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span dir="auto" className="break-words">{errorMsg}</span>
        </div>
      )}

      {feedback && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {activeCode && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-teal-800">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{t('codeValid24hBadge')}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-slate-700">
                  {formatCodeRemainingTime(activeCode.expires_at, new Date(nowMs), lang)}
                </span>
              </div>
              <div
                dir="ltr"
                className="inline-block font-mono text-2xl sm:text-3xl font-extrabold tracking-[0.28em] text-slate-900 tabular-nums select-all"
              >
                {activeCode.code}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-teal-600 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {feedback === t('codeCopiedMsg') ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-teal-700" />
                )}
                <span>{t('copyCodeBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleQuickShare()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{t('quickShareBtn')}</span>
              </button>

              <button
                type="button"
                disabled={revokingCode === activeCode.code}
                onClick={() => void handleRevoke()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-600 hover:text-red-700 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {revokingCode === activeCode.code ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <X className="w-3.5 h-3.5" />
                )}
                <span>{t('revokeCodeBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showLinkedParents && (
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Users className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>
              {t('linkedParentsTitle')} ({linkedParents.length})
            </span>
          </div>

          {linkedParents.length === 0 ? (
            <p className="text-xs text-slate-500">{t('noLinkedParentsYet')}</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-slate-50/40">
              {linkedParents.map((link) => (
                <div
                  key={link.id}
                  className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span dir="auto" className="font-semibold text-slate-900 truncate">
                      {link.parent_name}
                    </span>
                  </div>

                  {confirmUnlinkUid === link.parent_uid ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-red-700 font-semibold">
                        {t('unlinkConfirmLabel')}
                      </span>
                      <button
                        type="button"
                        disabled={unlinkingParentUid === link.parent_uid}
                        onClick={() => void handleUnlinkParent(link.parent_uid)}
                        className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {unlinkingParentUid === link.parent_uid ? '...' : t('unlinkBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUnlinkUid(null)}
                        className="px-2 py-1 rounded border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold cursor-pointer"
                      >
                        {t('cancelBtn')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmUnlinkUid(link.parent_uid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-red-200 hover:text-red-700 text-slate-600 text-[11px] font-semibold whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{t('unlinkBtn')}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
