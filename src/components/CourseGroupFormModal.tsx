import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Calendar,
  Clock,
  Globe,
  Link2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { GroupInviteManagementBox } from './GroupInviteManagementBox';
import { ParticipantPicker, PickerContact } from './ParticipantPicker';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { getSafeRemoteNumber, REMOTE_LIMIT_BOUNDS } from '../lib/remoteConfig';
import { detectUserTimeZone } from '../lib/timezone';
import {
  combineDateAndTime,
  dateToDateInputValue,
  dateToTimeInputValue,
  formatReminderLeadTime,
} from '../lib/utils';
import {
  CANONICAL_WEEKDAYS,
  formatScheduleDayLabel,
  normalizeScheduleDays,
  normalizeWeekdayKey,
} from '../lib/weekdays';
import {
  createCourseGroup,
  updateCourseGroup,
} from '../services/silaData';
import { AcademyTeacher, CourseGroup, Listing, UserProfile } from '../types/sila';

export interface GroupCandidateContact {
  uid: string;
  name: string;
  subtitle?: string;
}

interface CourseGroupFormModalProps {
  open: boolean;
  provider: UserProfile;
  editingGroup?: CourseGroup | null;
  myListings: Listing[];
  courseGroups?: CourseGroup[];
  academyTeachers?: AcademyTeacher[];
  candidates: GroupCandidateContact[];
  maxGroupMembers?: number;
  hasMoreDirectoryContacts?: boolean;
  loadingMoreDirectoryContacts?: boolean;
  onLoadMoreDirectoryContacts?: () => Promise<void> | void;
  onClose: () => void;
  onSaved?: (mode: 'create' | 'edit') => void;
}

export function CourseGroupFormModal({
  open,
  provider,
  editingGroup = null,
  myListings,
  courseGroups = [],
  academyTeachers = [],
  candidates,
  maxGroupMembers,
  hasMoreDirectoryContacts = false,
  loadingMoreDirectoryContacts = false,
  onLoadMoreDirectoryContacts,
  onClose,
  onSaved,
}: CourseGroupFormModalProps) {
  const { lang, t } = useLanguage();

  const [title, setTitle] = useState('');
  const [listingId, setListingId] = useState('');
  const [assignedTeacherId, setAssignedTeacherId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [extraMembers, setExtraMembers] = useState<GroupCandidateContact[]>([]);

  const [workingDays, setWorkingDays] = useState<string[]>([]);
  const [workingHours, setWorkingHours] = useState('');
  const [sessionDate, setSessionDate] = useState('');
  const [sessionTime, setSessionTime] = useState('');
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [reminderLead, setReminderLead] = useState(30);
  const [showLeaderboard, setShowLeaderboard] = useState(true);
  const [notifyMembersOnSave, setNotifyMembersOnSave] = useState(true);
  const [notes, setNotes] = useState('');
  const deviceTimeZone = useMemo(() => detectUserTimeZone(), []);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const titleRef = useRef<HTMLInputElement>(null);
  const hoursRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);

    if (editingGroup) {
      setTitle(editingGroup.title);
      setListingId(editingGroup.listing_id || '');
      setAssignedTeacherId(editingGroup.assigned_teacher_id || '');
      setDurationMinutes(editingGroup.duration_minutes || 60);
      setSelectedIds(editingGroup.member_ids);
      setExtraMembers(
        editingGroup.member_ids.map((uid, idx) => ({
          uid,
          name: editingGroup.member_names[idx] || t('fallbackStudentLabel'),
        }))
      );
      setWorkingDays(normalizeScheduleDays(editingGroup.working_days || []));
      setWorkingHours(editingGroup.working_hours || '');
      setSessionDate(dateToDateInputValue(editingGroup.next_session_at));
      setSessionTime(dateToTimeInputValue(editingGroup.next_session_at));
      setAlertsEnabled(editingGroup.alerts_enabled !== false);
      setReminderLead(editingGroup.reminder_minutes_before ?? 30);
      setShowLeaderboard(editingGroup.showLeaderboard !== false);
      setNotifyMembersOnSave(true);
      setNotes(editingGroup.notes || '');
    } else {
      setTitle('');
      setListingId('');
      setAssignedTeacherId('');
      setDurationMinutes(60);
      setSelectedIds([]);
      setExtraMembers([]);
      setWorkingDays(normalizeScheduleDays(provider.working_days || []));
      setWorkingHours(provider.working_hours || '');
      setSessionDate('');
      setSessionTime('');
      setAlertsEnabled(true);
      setReminderLead(30);
      setShowLeaderboard(true);
      setNotifyMembersOnSave(true);
      setNotes('');
    }
  }, [open, editingGroup, provider.working_days, provider.working_hours]);

  const mergedCandidates = useMemo(() => {
    const map = new Map<string, GroupCandidateContact>();
    const add = (c: GroupCandidateContact) => {
      if (!c.uid || c.uid === provider.uid) return;
      const existing = map.get(c.uid);
      if (!existing) {
        map.set(c.uid, c);
      } else if (!existing.subtitle && c.subtitle) {
        map.set(c.uid, { ...existing, subtitle: c.subtitle });
      }
    };
    candidates.forEach(add);
    extraMembers.forEach(add);
    return Array.from(map.values());
  }, [candidates, extraMembers, provider.uid]);

  const otherGroups = useMemo(
    () =>
      editingGroup
        ? courseGroups.filter((g) => g.id !== editingGroup.id)
        : courseGroups,
    [courseGroups, editingGroup]
  );

  if (!open) return null;

  const handleAddContacts = (added: PickerContact[]) => {
    setExtraMembers((prev) => {
      const map = new Map(prev.map((c) => [c.uid, c]));
      added.forEach((c) => {
        if (c.uid && c.uid !== provider.uid) {
          const existing = map.get(c.uid);
          if (!existing) {
            map.set(c.uid, c);
          } else if (!existing.subtitle && c.subtitle) {
            map.set(c.uid, { ...existing, subtitle: c.subtitle });
          }
        }
      });
      return Array.from(map.values());
    });
  };

  const toggleDay = (canonicalDay: string) => {
    setWorkingDays((prev) => {
      const normalizedPrev = normalizeScheduleDays(prev);
      return normalizedPrev.includes(canonicalDay)
        ? normalizedPrev.filter((d) => d !== canonicalDay)
        : [...normalizedPrev, canonicalDay];
    });
  };

  const safeMaxMembers = getSafeRemoteNumber(
    maxGroupMembers,
    REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
    REMOTE_LIMIT_BOUNDS.max_group_members.min,
    REMOTE_LIMIT_BOUNDS.max_group_members.max
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const finalTitle = flushFieldValue(titleRef, title).trim();
    const finalHours = flushFieldValue(hoursRef, workingHours).trim();
    const finalNotes = flushFieldValue(notesRef, notes).trim();

    if (Array.from(finalTitle).length < 2) {
      setError(t('groupTitleMinError'));
      return;
    }
    if (selectedIds.length < 1) {
      setError(t('selectMinOneMemberError'));
      return;
    }
    if (selectedIds.length > safeMaxMembers) {
      setError(
        t('maxGroupSizeError', {
          max: safeMaxMembers,
          selected: selectedIds.length,
        })
      );
      return;
    }
    const normalizedDays = normalizeScheduleDays(workingDays);
    if (normalizedDays.length < 1 || !finalHours) {
      setError(t('selectWorkingScheduleError'));
      return;
    }

    const nextSessionAt = sessionDate ? combineDateAndTime(sessionDate, sessionTime) ?? null : null;
    const chosenListing = myListings.find((l) => l.id === listingId) ?? null;
    const activeTeachers = academyTeachers.filter((teacher) => teacher.status === 'active');
    const chosenTeacher = activeTeachers.find((teacher) => teacher.id === assignedTeacherId) ?? null;
    const memberNames = selectedIds.map(
      (id) => mergedCandidates.find((c) => c.uid === id)?.name || t('fallbackStudentLabel')
    );

    setError('');
    setSaving(true);
    try {
      if (editingGroup) {
        await updateCourseGroup({
          group: editingGroup,
          provider,
          listing: chosenListing,
          assignedTeacher: provider.role === 'academy' ? chosenTeacher : undefined,
          title: finalTitle,
          member_ids: selectedIds,
          member_names: memberNames,
          working_days: normalizedDays,
          working_hours: finalHours,
          next_session_at: nextSessionAt,
          duration_minutes: durationMinutes,
          alerts_enabled: alertsEnabled,
          reminder_minutes_before: reminderLead,
          showLeaderboard,
          notes: finalNotes,
          notifyMembers: notifyMembersOnSave,
        });
        onSaved?.('edit');
      } else {
        await createCourseGroup({
          provider,
          listing: chosenListing,
          assignedTeacher: provider.role === 'academy' ? chosenTeacher : undefined,
          title: finalTitle,
          member_ids: selectedIds,
          member_names: memberNames,
          working_days: normalizedDays,
          working_hours: finalHours,
          next_session_at: nextSessionAt,
          duration_minutes: durationMinutes,
          alerts_enabled: alertsEnabled,
          reminder_minutes_before: reminderLead,
          showLeaderboard,
          notes: finalNotes,
        });
        onSaved?.('create');
      }
      onClose();
    } catch (err) {
      setError(formatFirestoreUiError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5 my-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {editingGroup ? t('editGroupTitle') : t('createGroupTitle')}
            </h2>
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

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800">
                {t('groupTitleLabel')}
              </label>
              <SafeInput
                ref={titleRef}
                type="text"
                required
                value={title}
                onValueChange={setTitle}
                placeholder={t('groupTitlePlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800">
                {t('linkedListingLabel')}
              </label>
              <select
                value={listingId}
                onChange={(e) => setListingId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{t('optionalGeneralGroup')}</option>
                {myListings.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {provider.role === 'academy' && (
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800">
                {t('assignTeacherOptionalLabel')}
              </label>
              <select
                value={assignedTeacherId}
                onChange={(e) => setAssignedTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{t('noTeacherAssignedLabel')}</option>
                {academyTeachers
                  .filter((teacher) => teacher.status === 'active')
                  .map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {teacher.teacher_name}
                      {teacher.specialty ? ` · ${teacher.specialty}` : ''}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>{t('selectedMembersLabel')}</span>
              <span
                className={`font-mono-tabular ${
                  selectedIds.length > safeMaxMembers ? 'text-red-600 font-bold' : 'text-teal-700'
                }`}
              >
                {selectedIds.length} / {safeMaxMembers}
              </span>
            </div>
            <ParticipantPicker
              ownerUid={provider.uid}
              candidates={mergedCandidates}
              selectedIds={selectedIds}
              onChangeSelectedIds={setSelectedIds}
              onAddContacts={handleAddContacts}
              courseGroups={otherGroups}
              multiple
              accent="teal"
              hasMoreDirectoryContacts={hasMoreDirectoryContacts}
              loadingMoreDirectoryContacts={loadingMoreDirectoryContacts}
              onLoadMoreDirectoryContacts={onLoadMoreDirectoryContacts}
            />
          </div>

          {/* Schedule: Working Days + Working Hours + Specific Next Session Date & Time */}
          <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-800">
                {t('workingDaysLabel')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CANONICAL_WEEKDAYS.map((dayKey) => {
                  const active = workingDays.some((d) => normalizeWeekdayKey(d) === dayKey);
                  return (
                    <button
                      key={dayKey}
                      type="button"
                      onClick={() => toggleDay(dayKey)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {formatScheduleDayLabel(dayKey, lang)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800">
                {t('workingHoursLabel')}
              </label>
              <SafeInput
                ref={hoursRef}
                type="text"
                required
                value={workingHours}
                onValueChange={setWorkingHours}
                placeholder={t('workingHoursPlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="space-y-1">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-teal-700" />
                    <span>{t('nextSessionDateLabel')}</span>
                  </span>
                  {sessionDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setSessionDate('');
                        setSessionTime('');
                      }}
                      className="text-[11px] text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      {t('clearDateBtn')}
                    </button>
                  )}
                </label>
                <input
                  type="date"
                  value={sessionDate}
                  onChange={(e) => {
                    setSessionDate(e.target.value);
                    if (e.target.value && !sessionTime) {
                      setSessionTime('18:00');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                />
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                  <Clock className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('sessionTimeLabel')}</span>
                </label>
                <input
                  type="time"
                  value={sessionTime}
                  disabled={!sessionDate}
                  onChange={(e) => setSessionTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('groupDurationLabel')}
                </label>
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono tabular-nums"
                >
                  {[30, 45, 60, 90, 120].map((mins) => (
                    <option key={mins} value={mins}>
                      {mins}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 pt-0.5">
              <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>
                {t('timezoneLocalBadgePrefix')}: <strong className="font-semibold text-slate-800">{deviceTimeZone}</strong> · {t('timezoneUtcStoredHint')}
              </span>
            </div>
          </div>

          {/* Group Leaderboard Visibility Toggle */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-start gap-2.5 min-w-0">
                <Trophy className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-slate-900">
                    {t('leaderboardShowToggleLabel')}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    {t('leaderboardShowToggleHint')}
                  </span>
                </span>
              </span>
              <input
                type="checkbox"
                checked={showLeaderboard}
                onChange={(e) => setShowLeaderboard(e.target.checked)}
                className="w-4 h-4 accent-teal-700 shrink-0"
              />
            </label>
          </div>

          {/* Alerts & Reminder Configuration */}
          <div className="space-y-3 p-3.5 rounded-xl bg-amber-50/50 border border-amber-200">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900">
                <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{t('alertsEnabledLabel')}</span>
              </span>
              <input
                type="checkbox"
                checked={alertsEnabled}
                onChange={(e) => setAlertsEnabled(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
            </label>

            {alertsEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    {t('reminderLeadTimeLabel')}
                  </label>
                  <select
                    value={reminderLead}
                    onChange={(e) => setReminderLead(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {[0, 15, 30, 60, 1440].map((mins) => (
                      <option key={mins} value={mins}>
                        {formatReminderLeadTime(mins, lang)}
                      </option>
                    ))}
                  </select>
                </div>

                {editingGroup && (
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 pt-4 sm:pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyMembersOnSave}
                      onChange={(e) => setNotifyMembersOnSave(e.target.checked)}
                      className="accent-teal-700"
                    />
                    <span>{t('notifyMembersOnSaveLabel')}</span>
                  </label>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-800">
              {t('groupNotesLabel')}
            </label>
            <SafeTextarea
              ref={notesRef}
              rows={2}
              value={notes}
              onValueChange={setNotes}
              placeholder={t('groupNotesPlaceholder')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            />
          </div>

          {editingGroup ? (
            <GroupInviteManagementBox
              group={editingGroup}
              currentUser={provider}
              listings={myListings}
            />
          ) : (
            <div className="p-3 rounded-xl bg-teal-50/60 border border-teal-200/80 flex items-center gap-2 text-xs text-teal-900">
              <Link2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{t('inviteCreateAutoHint')}</span>
            </div>
          )}

          {error && <p className="text-xs text-red-600 font-semibold">{error}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
            >
              {t('closeBtn')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? '...' : editingGroup ? t('saveChangesBtn') : t('saveGroupBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
