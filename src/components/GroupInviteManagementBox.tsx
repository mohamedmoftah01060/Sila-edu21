import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  Power,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { buildGroupInviteUrl, canManageGroupInvite } from '../lib/groupInvites';
import {
  ensureCourseGroupInviteCode,
  regenerateCourseGroupInviteCode,
  toggleCourseGroupInviteActive,
} from '../services/silaData';
import type { CourseGroup, Listing, UserProfile } from '../types/sila';

interface GroupInviteManagementBoxProps {
  group: CourseGroup;
  currentUser: UserProfile;
  listings?: Listing[];
  compact?: boolean;
  onStatusMessage?: (msg: string) => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function GroupInviteManagementBox({
  group,
  currentUser,
  listings = [],
  compact = false,
  onStatusMessage,
}: GroupInviteManagementBoxProps) {
  const { lang, t } = useLanguage();

  const [localCode, setLocalCode] = useState<string>(group.inviteCode || '');
  const [localIsActive, setLocalIsActive] = useState<boolean>(
    group.isInviteActive !== false
  );
  const [busyAction, setBusyAction] = useState<
    'generate' | 'toggle' | 'regenerate' | null
  >(null);
  const [copiedType, setCopiedType] = useState<'link' | 'code' | null>(null);
  const [inlineMsg, setInlineMsg] = useState('');
  const [inlineError, setInlineError] = useState('');

  useEffect(() => {
    setLocalCode(group.inviteCode || '');
    setLocalIsActive(group.isInviteActive !== false);
  }, [group.id, group.inviteCode, group.isInviteActive]);

  if (!canManageGroupInvite(group, currentUser.uid)) {
    return null;
  }

  const matchedListing = group.listing_id
    ? listings.find((l) => l.id === group.listing_id) ?? null
    : null;
  const usesCount = Math.max(0, Number(group.inviteUsesCount ?? 0) || 0);
  const inviteUrl = localCode ? buildGroupInviteUrl(localCode) : '';

  const showTempMessage = (msg: string) => {
    setInlineError('');
    setInlineMsg(msg);
    onStatusMessage?.(msg);
    window.setTimeout(() => {
      setInlineMsg((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const handleGenerateInvite = async () => {
    if (busyAction) return;
    setBusyAction('generate');
    setInlineError('');
    try {
      const code = await ensureCourseGroupInviteCode({
        group,
        listing: matchedListing,
      });
      setLocalCode(code);
      setLocalIsActive(true);
      showTempMessage(`${t('inviteCodeLabel')}: ${code}`);
    } catch (err) {
      setInlineError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopy = async (kind: 'link' | 'code') => {
    const value = kind === 'link' ? inviteUrl : localCode;
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedType(kind);
      showTempMessage(
        kind === 'link' ? t('inviteLinkCopiedMsg') : t('inviteCodeCopiedMsg')
      );
      window.setTimeout(() => {
        setCopiedType((prev) => (prev === kind ? null : prev));
      }, 2200);
    }
  };

  const handleToggleActive = async () => {
    if (busyAction || !localCode) return;
    const nextActive = !localIsActive;
    setBusyAction('toggle');
    setInlineError('');
    setLocalIsActive(nextActive);
    try {
      await toggleCourseGroupInviteActive({
        group,
        isActive: nextActive,
        listing: matchedListing,
      });
      showTempMessage(
        nextActive ? t('inviteActiveBadge') : t('inviteDisabledBadge')
      );
    } catch (err) {
      setLocalIsActive(!nextActive);
      setInlineError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerate = async () => {
    if (busyAction) return;
    setBusyAction('regenerate');
    setInlineError('');
    try {
      const nextCode = await regenerateCourseGroupInviteCode({
        group,
        listing: matchedListing,
      });
      setLocalCode(nextCode);
      setLocalIsActive(true);
      showTempMessage(t('inviteRegeneratedMsg'));
    } catch (err) {
      setInlineError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className={`rounded-xl border border-teal-200/80 bg-teal-50/40 ${
        compact ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5'
      } min-w-0`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-900 min-w-0">
          <Link2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span className="truncate">{t('inviteSectionTitle')}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {localCode && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                localIsActive
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              {localIsActive ? t('inviteActiveBadge') : t('inviteDisabledBadge')}
            </span>
          )}
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 tabular-nums">
            <Users className="w-3 h-3 text-teal-700 shrink-0" />
            <span>
              {t('inviteUsesCountLabel')}: {usesCount}
            </span>
          </span>
        </div>
      </div>

      {!localCode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <p className="text-[11px] text-slate-600 leading-relaxed min-w-0 flex-1">
            {t('inviteToggleHint')}
          </p>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleGenerateInvite()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busyAction === 'generate' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            <span>{t('inviteGenerateNowBtn')}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => void handleCopy('code')}
                title={t('inviteCodeLabel')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-teal-300 hover:border-teal-600 text-slate-900 text-xs font-mono font-bold tracking-wide cursor-pointer"
              >
                <span dir="ltr" className="select-all">
                  {localCode}
                </span>
                {copiedType === 'code' ? (
                  <Check className="w-3 h-3 text-emerald-700 shrink-0" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                )}
              </button>

              <button
                type="button"
                disabled={!localIsActive}
                onClick={() => void handleCopy('link')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {copiedType === 'link' ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {copiedType === 'link'
                    ? t('inviteLinkCopiedMsg')
                    : t('copyInviteLinkBtn')}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={localIsActive}
                disabled={busyAction !== null}
                onClick={() => void handleToggleActive()}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors ${
                  localIsActive
                    ? 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {busyAction === 'toggle' ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <Power className="w-3 h-3 shrink-0" />
                )}
                <span>{t('inviteActiveLabel')}</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleRegenerate()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-800 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3 h-3 shrink-0 ${
                    busyAction === 'regenerate' ? 'animate-spin' : ''
                  }`}
                />
                <span>{t('regenerateInviteBtn')}</span>
              </button>
            </div>
          </div>

          {!compact && inviteUrl && (
            <p
              dir="ltr"
              className="text-[11px] font-mono text-slate-600 bg-white/90 border border-slate-200 rounded-lg px-2.5 py-1.5 break-all select-all"
            >
              {inviteUrl}
            </p>
          )}

          {!compact && (
            <p className="text-[11px] text-slate-600 leading-relaxed">
              {t('inviteToggleHint')}
            </p>
          )}
        </div>
      )}

      {inlineMsg && (
        <p className="text-[11px] font-semibold text-emerald-800">{inlineMsg}</p>
      )}
      {inlineError && (
        <p className="text-[11px] font-semibold text-red-700 break-words">
          {inlineError}
        </p>
      )}
    </div>
  );
}
