import React, { useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Loader2,
  Search,
  Square,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { flushFieldValue, SafeInput } from './SafeTextField';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { formatLocalizedList } from '../lib/utils';
import { lookupUsersByUsernamesBatch } from '../services/silaData';
import { CourseGroup } from '../types/sila';

export interface PickerContact {
  uid: string;
  name: string;
  subtitle?: string;
}

interface ParticipantPickerProps {
  ownerUid: string;
  candidates: PickerContact[];
  selectedIds: string[];
  onChangeSelectedIds: (nextIds: string[]) => void;
  onAddContacts?: (contacts: PickerContact[]) => void;
  courseGroups?: CourseGroup[];
  onImportGroup?: (group: CourseGroup) => void;
  multiple?: boolean;
  onAutoSwitchMultiple?: () => void;
  accent?: 'teal' | 'blue';
  headerLabel?: string;
  hasMoreDirectoryContacts?: boolean;
  loadingMoreDirectoryContacts?: boolean;
  onLoadMoreDirectoryContacts?: () => Promise<void> | void;
}

export function ParticipantPicker({
  ownerUid,
  candidates,
  selectedIds,
  onChangeSelectedIds,
  onAddContacts,
  courseGroups = [],
  onImportGroup,
  multiple = true,
  onAutoSwitchMultiple,
  accent = 'teal',
  headerLabel,
  hasMoreDirectoryContacts = false,
  loadingMoreDirectoryContacts = false,
  onLoadMoreDirectoryContacts,
}: ParticipantPickerProps) {
  const { lang, t } = useLanguage();

  const [filterQuery, setFilterQuery] = useState('');
  const [usernameQuery, setUsernameQuery] = useState('');
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [usernameFeedback, setUsernameFeedback] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);
  const [importGroupId, setImportGroupId] = useState('');

  const usernameRef = useRef<HTMLInputElement>(null);

  const isBlue = accent === 'blue';

  const contactByUid = useMemo(() => {
    const map = new Map<string, PickerContact>();
    candidates.forEach((c) => {
      if (c.uid) map.set(c.uid, c);
    });
    return map;
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((c) => {
      const nameMatch = c.name.toLowerCase().includes(q);
      const subMatch = c.subtitle ? c.subtitle.toLowerCase().includes(q) : false;
      const uidMatch = c.uid.toLowerCase().includes(q);
      return nameMatch || subMatch || uidMatch;
    });
  }, [candidates, filterQuery]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const allFilteredSelected =
    filteredCandidates.length > 0 &&
    filteredCandidates.every((c) => selectedSet.has(c.uid));

  const toggleCandidate = (uid: string) => {
    if (!multiple) {
      onChangeSelectedIds([uid]);
      return;
    }
    if (selectedSet.has(uid)) {
      onChangeSelectedIds(selectedIds.filter((id) => id !== uid));
    } else {
      onChangeSelectedIds([...selectedIds, uid]);
    }
  };

  const handleSelectAllFiltered = () => {
    if (filteredCandidates.length === 0) return;
    if (!multiple && filteredCandidates.length > 1) {
      onAutoSwitchMultiple?.();
    }
    const next = new Set(selectedIds);
    filteredCandidates.forEach((c) => next.add(c.uid));
    onChangeSelectedIds(Array.from(next));
  };

  const handleDeselectFiltered = () => {
    const filteredSet = new Set(filteredCandidates.map((c) => c.uid));
    onChangeSelectedIds(selectedIds.filter((id) => !filteredSet.has(id)));
  };

  const handleClearAll = () => {
    onChangeSelectedIds([]);
    setImportGroupId('');
  };

  const handleImportCourseGroup = (groupId: string) => {
    setImportGroupId(groupId);
    if (!groupId) return;
    const grp = courseGroups.find((g) => g.id === groupId);
    if (!grp) return;

    const imported: PickerContact[] = [];
    if (grp.provider_id && grp.provider_id !== ownerUid) {
      imported.push({
        uid: grp.provider_id,
        name: grp.provider_name || t('fallbackProviderLabel'),
        subtitle: grp.title,
      });
    }
    grp.member_ids.forEach((uid, idx) => {
      if (uid && uid !== ownerUid && !imported.some((item) => item.uid === uid)) {
        imported.push({
          uid,
          name: grp.member_names[idx] || t('fallbackStudentLabel'),
          subtitle: grp.title,
        });
      }
    });

    if (imported.length === 0) return;

    onAddContacts?.(imported);
    if (!multiple && imported.length > 1) {
      onAutoSwitchMultiple?.();
    }
    const nextSet = new Set(selectedIds);
    imported.forEach((c) => nextSet.add(c.uid));
    onChangeSelectedIds(Array.from(nextSet));
    onImportGroup?.(grp);
  };

  const handleBatchLookupUsername = async () => {
    if (usernameBusy) return;
    const raw = flushFieldValue(usernameRef, usernameQuery).trim();
    if (!raw) return;

    setUsernameFeedback(null);
    setUsernameBusy(true);
    try {
      const { found, notFound, invalid } = await lookupUsersByUsernamesBatch(raw);
      const validFound = found.filter((u) => u.uid !== ownerUid);
      const skippedSelf = found.some((u) => u.uid === ownerUid);

      if (validFound.length > 0) {
        const addedContacts: PickerContact[] = validFound.map((u) => ({
          uid: u.uid,
          name: u.full_name,
          subtitle: u.username ? `@${u.username}` : undefined,
        }));
        onAddContacts?.(addedContacts);

        if (!multiple && validFound.length === 1 && selectedIds.length === 0) {
          onChangeSelectedIds([validFound[0].uid]);
        } else {
          if (!multiple) {
            onAutoSwitchMultiple?.();
          }
          const next = new Set(selectedIds);
          validFound.forEach((u) => next.add(u.uid));
          onChangeSelectedIds(Array.from(next));
        }
        setUsernameQuery('');
      }

      const parts: string[] = [];
      if (validFound.length > 0) {
        const namesPreview = formatLocalizedList(
          validFound.slice(0, 4).map((u) => u.full_name),
          lang
        );
        const extraCount = validFound.length > 4 ? ` (+${validFound.length - 4})` : '';
        parts.push(
          t('pickerAddedUsersCount', {
            count: validFound.length,
            names: namesPreview,
            extra: extraCount,
          })
        );
      }
      if (skippedSelf) {
        parts.push(t('pickerSkippedOwnAccount'));
      }
      if (notFound.length > 0) {
        parts.push(
          t('pickerNotFoundUsers', {
            users: formatLocalizedList(
              notFound.map((u) => `@${u}`),
              lang
            ),
          })
        );
      }
      if (invalid.length > 0) {
        parts.push(
          t('pickerInvalidUsernames', {
            users: formatLocalizedList(invalid, lang),
          })
        );
      }

      if (parts.length === 0) {
        setUsernameFeedback({
          tone: 'warn',
          text: t('pickerNoUserFound'),
        });
      } else {
        setUsernameFeedback({
          tone: validFound.length > 0 && notFound.length === 0 && invalid.length === 0 ? 'ok' : 'warn',
          text: parts.join(' · '),
        });
      }
    } catch (err) {
      setUsernameFeedback({
        tone: 'warn',
        text: formatFirestoreUiError(err, lang),
      });
    } finally {
      setUsernameBusy(false);
    }
  };

  return (
    <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
      {/* Header: Selected count + Unlimited badge + Clear all */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-800">
            {headerLabel || t('selectedMembersLabel')} ({selectedIds.length})
          </span>
          {multiple && (
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                isBlue
                  ? 'bg-blue-50 border-blue-200 text-blue-800'
                  : 'bg-teal-50 border-teal-200 text-teal-800'
              }`}
            >
              {t('unlimitedCapacityBadge')}
            </span>
          )}
        </div>

        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="text-[11px] font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
          >
            {t('clearSelectionBtn')}
          </button>
        )}
      </div>

      {/* Scrollable Selected Chips */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1.5 rounded-lg bg-white border border-slate-200">
          {selectedIds.map((uid) => {
            const person = contactByUid.get(uid);
            return (
              <span
                key={uid}
                className={`inline-flex items-center gap-1.5 ps-2.5 pe-1.5 py-1 rounded-lg border text-xs font-semibold ${
                  isBlue
                    ? 'bg-blue-50 border-blue-300 text-blue-950'
                    : 'bg-teal-50 border-teal-300 text-teal-950'
                }`}
              >
                <span dir="auto" className="max-w-[160px] truncate">
                  {person?.name || t('fallbackUserLabel')}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSelectedIds(selectedIds.filter((id) => id !== uid))
                  }
                  aria-label={t('removeMemberLabel')}
                  title={t('removeMemberLabel')}
                  className={`p-0.5 rounded cursor-pointer ${
                    isBlue
                      ? 'hover:bg-blue-200/70 text-blue-800'
                      : 'hover:bg-teal-200/70 text-teal-800'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Optional Quick Import from Existing Group */}
      {courseGroups.length > 0 && (
        <div className="space-y-1">
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
            <Users className="w-3.5 h-3.5 text-slate-500" />
            <span>{t('importFromGroupLabel')}</span>
          </label>
          <select
            value={importGroupId}
            onChange={(e) => handleImportCourseGroup(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="">{t('addGroupMembersOption')}</option>
            {courseGroups.map((grp) => (
              <option key={grp.id} value={grp.id}>
                {grp.title} ({grp.member_names.length} {t('membersCountLabel')})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Batch / Single Add via @username */}
      <div className="space-y-1">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <UserPlus className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
            <SafeInput
              ref={usernameRef}
              type="text"
              value={usernameQuery}
              onValueChange={setUsernameQuery}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleBatchLookupUsername();
                }
              }}
              placeholder={t('batchLookupPlaceholder')}
              className="w-full ps-8 pe-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            />
          </div>
          <button
            type="button"
            disabled={usernameBusy || !usernameQuery.trim()}
            onClick={() => void handleBatchLookupUsername()}
            className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{usernameBusy ? '...' : t('addUsernameBtn')}</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-500">{t('batchUsernameHint')}</p>
        {usernameFeedback && (
          <p
            className={`text-[11px] font-medium ${
              usernameFeedback.tone === 'ok'
                ? isBlue
                  ? 'text-blue-700'
                  : 'text-teal-800'
                : 'text-amber-700'
            }`}
          >
            {usernameFeedback.text}
          </p>
        )}
      </div>

      {/* Filter Existing Contacts + Select All / Deselect Controls */}
      {candidates.length > 0 && (
        <div className="space-y-2 pt-1 border-t border-slate-200/80">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={t('filterContactsPlaceholder')}
                className="w-full ps-8 pe-7 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
              {filterQuery && (
                <button
                  type="button"
                  onClick={() => setFilterQuery('')}
                  className="absolute top-1.5 end-2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {filteredCandidates.length > 0 && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={
                    allFilteredSelected && multiple
                      ? handleDeselectFiltered
                      : handleSelectAllFiltered
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  {allFilteredSelected && multiple ? (
                    <>
                      <Square className="w-3.5 h-3.5" />
                      <span>{t('deselectAllFilteredBtn')}</span>
                    </>
                  ) : (
                    <>
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>
                        {t('selectAllFilteredBtn')} ({filteredCandidates.length})
                      </span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {filteredCandidates.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">{t('noFilterMatchesMsg')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pt-0.5">
              {filteredCandidates.map((person) => {
                const checked = selectedSet.has(person.uid);
                return (
                  <button
                    key={person.uid}
                    type="button"
                    onClick={() => toggleCandidate(person.uid)}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs text-start cursor-pointer transition-colors ${
                      checked
                        ? isBlue
                          ? 'bg-blue-50 border-blue-600 text-blue-950'
                          : 'bg-teal-50 border-teal-600 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type={multiple ? 'checkbox' : 'radio'}
                      readOnly
                      checked={checked}
                      tabIndex={-1}
                      className={`mt-0.5 pointer-events-none ${
                        isBlue ? 'accent-blue-600' : 'accent-teal-700'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p dir="auto" className="font-bold truncate">
                        {person.name}
                      </p>
                      {person.subtitle && (
                        <p dir="auto" className="text-[11px] text-slate-500 truncate">
                          {person.subtitle}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {hasMoreDirectoryContacts && onLoadMoreDirectoryContacts && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMoreDirectoryContacts}
                onClick={() => void onLoadMoreDirectoryContacts()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
              >
                {loadingMoreDirectoryContacts && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                )}
                <span>
                  {loadingMoreDirectoryContacts ? t('loadingMoreBtn') : t('loadMoreBtn')}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {candidates.length === 0 && (
        <p className="text-xs text-slate-500">
          {t('pickerEmptyCandidatesHint')}
        </p>
      )}
    </div>
  );
}
