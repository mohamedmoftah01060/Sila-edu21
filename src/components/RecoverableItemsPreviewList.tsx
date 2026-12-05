import React from 'react';
import { CalendarClock, Clock, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  getLocalizedCollectionLabel,
  getLocalizedSafeguardFlagLabel,
  getLocalizedStatusLabel,
} from '../i18n/translations';
import {
  filterSelectedRecoverableItems,
  formatRecoverableActionSummary,
  formatRecoverableSafeguardNote,
  makeRecoverableItemKey,
  RecoverablePreviewItem,
  selectAllRecoverableItems,
  toggleRecoverableSelection,
} from '../lib/userRecovery';
import { formatDateTime } from '../lib/utils';

interface RecoverableItemsPreviewListProps {
  targetUid: string;
  items: RecoverablePreviewItem[];
  selectedKeys: Set<string>;
  onChangeSelectedKeys: (next: Set<string>) => void;
  onRecoverSingle: (item: RecoverablePreviewItem) => void;
  onRecoverSelected: (selectedItems: RecoverablePreviewItem[]) => void;
  busy?: boolean;
  reasonReady?: boolean;
  title?: string;
  subtitle?: string;
  singleButtonLabel?: string;
  selectedButtonLabel?: (count: number) => string;
}

function getStatusBadgeClasses(status: string): string {
  const s = status.toLowerCase();
  if (s === 'active' || s === 'visible') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (s === 'expired' || s === 'moderated' || s === 'banned' || s === 'rejected') {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (s === 'deleted' || s === 'suspended' || s === 'paused' || s === 'pending_approval') {
    return 'bg-amber-50 text-amber-900 border-amber-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export function RecoverableItemsPreviewList({
  targetUid,
  items,
  selectedKeys,
  onChangeSelectedKeys,
  onRecoverSingle,
  onRecoverSelected,
  busy = false,
  reasonReady = true,
  title,
  subtitle,
  singleButtonLabel,
  selectedButtonLabel,
}: RecoverableItemsPreviewListProps) {
  const { lang, t } = useLanguage();

  const selectedItems = filterSelectedRecoverableItems(items, selectedKeys);
  const selectedCount = selectedItems.length;
  const allSelected = items.length > 0 && selectedCount === items.length;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
      <div className="border-b border-slate-100 pb-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {title || t('recoverablePreviewTitle', { count: items.length })}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {subtitle || t('recoverablePreviewSubtitle')}
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono-tabular font-semibold">
              {t('recoverableSelectedCount', {
                selected: selectedCount,
                total: items.length,
              })}
            </span>
            <button
              type="button"
              disabled={busy || allSelected}
              onClick={() => onChangeSelectedKeys(selectAllRecoverableItems(items))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              {t('selectAllBtn')}
            </button>
            <button
              type="button"
              disabled={busy || selectedCount === 0}
              onClick={() => onChangeSelectedKeys(new Set())}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              {t('clearBtn')}
            </button>
            <button
              type="button"
              disabled={busy || !reasonReady || selectedCount === 0}
              onClick={() => onRecoverSelected(selectedItems)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer disabled:opacity-45"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>
                {selectedButtonLabel
                  ? selectedButtonLabel(selectedCount)
                  : t('recoverableRestoreSelectedBtn', { count: selectedCount })}
              </span>
            </button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          {t('recoverableEmptyMsg')}
        </p>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {items.map((item) => {
            const itemKey = makeRecoverableItemKey(item);
            const checked = selectedKeys.has(itemKey);
            const safeguardNote = formatRecoverableSafeguardNote(item, lang);
            return (
              <div
                key={itemKey}
                className={`p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs transition-colors ${
                  checked ? 'bg-teal-50/45' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <label className="pt-0.5 cursor-pointer shrink-0 flex items-center">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={() =>
                        onChangeSelectedKeys(toggleRecoverableSelection(selectedKeys, itemKey))
                      }
                      aria-label={t('selectItemRecoveryAria', { label: item.label })}
                      className="w-4 h-4 accent-teal-700 rounded cursor-pointer"
                    />
                  </label>

                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        {getLocalizedCollectionLabel(item.collection, lang)}
                      </span>
                      <span dir="auto" className="font-bold text-slate-900">
                        {item.label}
                      </span>

                      {/* Current Status -> Safeguarded Target Status */}
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${getStatusBadgeClasses(
                          item.currentStatus
                        )}`}
                      >
                        <span>{t('statusFieldLabel')}</span>
                        <span>{getLocalizedStatusLabel(item.currentStatus, lang)}</span>
                      </span>
                      <span className="text-slate-400 font-mono-tabular" aria-hidden="true">
                        →
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${getStatusBadgeClasses(
                          item.targetStatus
                        )}`}
                      >
                        <span>{t('targetStatusLabel')}</span>
                        <span>{getLocalizedStatusLabel(item.targetStatus, lang)}</span>
                      </span>

                      {item.isExpired && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-bold">
                          {t('linkStatusExpired')}
                        </span>
                      )}

                      {item.isSharedRecord && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>
                            {t('sharedRecordBadge', {
                              party: item.otherPartyLabel || t('otherPartyFallback'),
                            })}
                          </span>
                        </span>
                      )}

                      {item.safeguardFlag && (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-semibold">
                          {getLocalizedSafeguardFlagLabel(item.safeguardFlag, lang)}
                        </span>
                      )}
                    </div>

                    <p dir="auto" className="text-slate-600">
                      {formatRecoverableActionSummary(item, lang)}
                    </p>

                    {safeguardNote && (
                      <p dir="auto" className="text-[11px] text-amber-800 font-medium">
                        {safeguardNote}
                      </p>
                    )}

                    {/* Timestamps Row: deletedAt, updatedAt, expiryDate */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular text-slate-600 pt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <Trash2 className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          {t('deletedAtFieldLabel')}{' '}
                          <strong className="text-slate-800 font-semibold">
                            {item.deletedAt ? formatDateTime(item.deletedAt, lang) : '—'}
                          </strong>
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          {t('updatedAtFieldLabel')}{' '}
                          <strong className="text-slate-800 font-semibold">
                            {item.updatedAt ? formatDateTime(item.updatedAt, lang) : '—'}
                          </strong>
                        </span>
                      </span>
                      {(item.collection === 'subscriptions' || item.expiryDate) && (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            item.isExpired ? 'text-rose-700 font-semibold' : ''
                          }`}
                        >
                          <CalendarClock className="w-3 h-3 shrink-0" />
                          <span>
                            {item.collection === 'subscriptions'
                              ? t('subExpiryFieldLabel')
                              : t('expiryFieldLabel')}{' '}
                            <strong>
                              {item.expiryDate ? formatDateTime(item.expiryDate, lang) : '—'}
                            </strong>
                          </span>
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] font-mono-tabular text-slate-400">
                      {t('recordMetaUidDocId', { uid: targetUid, docId: item.docId })}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy || !reasonReady}
                  onClick={() => onRecoverSingle(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50 shrink-0 self-start"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{singleButtonLabel || t('recoverableSingleBtn')}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
