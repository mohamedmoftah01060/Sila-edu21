import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Calendar,
  Clock,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import { ParticipantPicker, PickerContact } from './ParticipantPicker';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  combineDateAndTime,
  dateToDateInputValue,
  dateToTimeInputValue,
  formatReminderLeadTime,
} from '../lib/utils';
import { updateMeetingRoom } from '../services/silaData';
import {
  CourseGroup,
  MeetingRoom,
  MeetingRoomTargetType,
  UserProfile,
} from '../types/sila';

export interface RoomCandidateContact {
  uid: string;
  name: string;
  subtitle?: string;
}

interface MeetingRoomEditModalProps {
  room: MeetingRoom | null;
  sender: UserProfile;
  courseGroups: CourseGroup[];
  candidates: RoomCandidateContact[];
  hasMoreDirectoryContacts?: boolean;
  loadingMoreDirectoryContacts?: boolean;
  onLoadMoreDirectoryContacts?: () => Promise<void> | void;
  onClose: () => void;
  onSaved?: () => void;
}

export function MeetingRoomEditModal({
  room,
  sender,
  courseGroups,
  candidates,
  hasMoreDirectoryContacts = false,
  loadingMoreDirectoryContacts = false,
  onLoadMoreDirectoryContacts,
  onClose,
  onSaved,
}: MeetingRoomEditModalProps) {
  const { lang, t } = useLanguage();

  const [title, setTitle] = useState('');
  const [targetType, setTargetType] = useState<MeetingRoomTargetType>('individual');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [clearGroupFlag, setClearGroupFlag] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [extraContacts, setExtraContacts] = useState<RoomCandidateContact[]>([]);

  const [sessionDate, setSessionDate] = useState('');
  const [sessionTime, setSessionTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [reminderLead, setReminderLead] = useState(30);
  const [notifyOnSave, setNotifyOnSave] = useState(true);
  const [newMeetingUrl, setNewMeetingUrl] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const titleRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!room) return;
    setError('');
    setSaving(false);

    setTitle(room.title);
    setTargetType(room.recipient_ids.length > 1 ? 'group' : room.target_type);
    setSelectedGroupId(room.group_id || '');
    setClearGroupFlag(false);
    setSelectedIds(room.recipient_ids);
    setExtraContacts(
      room.recipient_ids.map((uid, idx) => ({
        uid,
        name: room.recipient_names[idx] || t('fallbackUserLabel'),
      }))
    );
    setSessionDate(dateToDateInputValue(room.scheduled_at));
    setSessionTime(dateToTimeInputValue(room.scheduled_at));
    setDurationMinutes(room.duration_minutes ?? 60);
    setAlertsEnabled(room.alerts_enabled !== false);
    setReminderLead(room.reminder_minutes_before ?? 30);
    setNotifyOnSave(true);
    setNewMeetingUrl('');
    setNotes(room.notes || '');
  }, [room]);

  const mergedCandidates = useMemo(() => {
    const map = new Map<string, RoomCandidateContact>();
    const add = (c: RoomCandidateContact) => {
      if (!c.uid || c.uid === sender.uid) return;
      const existing = map.get(c.uid);
      if (!existing) {
        map.set(c.uid, c);
      } else if (!existing.subtitle && c.subtitle) {
        map.set(c.uid, { ...existing, subtitle: c.subtitle });
      }
    };
    candidates.forEach(add);
    extraContacts.forEach(add);
    return Array.from(map.values());
  }, [candidates, extraContacts, sender.uid]);

  if (!room) return null;

  const handleAddContacts = (added: PickerContact[]) => {
    setExtraContacts((prev) => {
      const map = new Map(prev.map((c) => [c.uid, c]));
      added.forEach((c) => {
        if (c.uid && c.uid !== sender.uid) {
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

  const handleSelectedIdsChange = (nextIds: string[]) => {
    setSelectedIds(nextIds);
    if (nextIds.length > 1 && targetType === 'individual') {
      setTargetType('group');
    }
    if (nextIds.length === 0 && selectedGroupId) {
      setSelectedGroupId('');
      setClearGroupFlag(true);
    }
  };

  const handleImportGroup = (grp: CourseGroup) => {
    setSelectedGroupId(grp.id);
    setClearGroupFlag(false);
    setTargetType('group');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const finalTitle = flushFieldValue(titleRef, title).trim();
    const finalUrl = flushFieldValue(urlRef, newMeetingUrl).trim();
    const finalNotes = flushFieldValue(notesRef, notes).trim();

    if (Array.from(finalTitle).length < 2) {
      setError(t('meetingTitleMinError'));
      return;
    }
    if (selectedIds.length < 1) {
      setError(t('meetingParticipantMinError'));
      return;
    }

    const scheduledAt = sessionDate ? combineDateAndTime(sessionDate, sessionTime) ?? null : null;
    const recipientNames = selectedIds.map(
      (uid) => mergedCandidates.find((c) => c.uid === uid)?.name || t('fallbackUserLabel')
    );
    const chosenGroup = selectedGroupId
      ? courseGroups.find((g) => g.id === selectedGroupId) ?? null
      : null;

    setError('');
    setSaving(true);
    try {
      await updateMeetingRoom({
        room,
        sender,
        title: finalTitle,
        target_type: selectedIds.length > 1 ? 'group' : targetType,
        recipient_ids: selectedIds,
        recipient_names: recipientNames,
        group: chosenGroup,
        clearGroup: !chosenGroup && clearGroupFlag,
        scheduled_at: scheduledAt,
        duration_minutes: durationMinutes,
        alerts_enabled: alertsEnabled,
        reminder_minutes_before: reminderLead,
        notes: finalNotes,
        newMeetingUrl: finalUrl || undefined,
        notifyRecipients: notifyOnSave,
      });
      onSaved?.();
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
            <Video className="w-5 h-5 text-blue-600 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {t('editMeetingRoomTitle')}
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
                {t('meetingRoomTitleLabel')}
              </label>
              <SafeInput
                ref={titleRef}
                type="text"
                required
                value={title}
                onValueChange={setTitle}
                placeholder={t('meetingRoomTitlePlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>

            <div className="space-y-1">
              <span className="block text-xs font-semibold text-slate-800">
                {t('meetingTargetLabel')}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTargetType('individual');
                    setSelectedGroupId('');
                    setClearGroupFlag(true);
                    setSelectedIds((prev) => prev.slice(0, 1));
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    targetType === 'individual' && selectedIds.length <= 1
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>{t('meetingTargetIndividual')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType('group')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    targetType === 'group' || selectedIds.length > 1
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{t('meetingTargetGroup')}</span>
                </button>
              </div>
            </div>
          </div>

          <ParticipantPicker
            ownerUid={sender.uid}
            candidates={mergedCandidates}
            selectedIds={selectedIds}
            onChangeSelectedIds={handleSelectedIdsChange}
            onAddContacts={handleAddContacts}
            courseGroups={courseGroups}
            onImportGroup={handleImportGroup}
            hasMoreDirectoryContacts={hasMoreDirectoryContacts}
            loadingMoreDirectoryContacts={loadingMoreDirectoryContacts}
            onLoadMoreDirectoryContacts={onLoadMoreDirectoryContacts}
            multiple={targetType === 'group' || selectedIds.length > 1}
            onAutoSwitchMultiple={() => setTargetType('group')}
            accent="blue"
          />

          {/* Date, Time & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="space-y-1">
              <label className="flex items-center justify-between text-xs font-semibold text-slate-800">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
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
                  if (e.target.value && !sessionTime) setSessionTime('18:00');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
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
                {t('durationMinutesLabel')}
              </label>
              <input
                type="number"
                min={15}
                max={480}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>
          </div>

          {/* Alerts & Notifications */}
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
                className="w-4 h-4 accent-blue-600"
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

                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 pt-4 sm:pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyOnSave}
                    onChange={(e) => setNotifyOnSave(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>{t('notifyMembersOnSaveLabel')}</span>
                </label>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-800">
              {t('optionalNewLinkLabel')}
            </label>
            <SafeInput
              ref={urlRef}
              type="text"
              value={newMeetingUrl}
              onValueChange={setNewMeetingUrl}
              placeholder={t('meetingLinkInputPlaceholder')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-800">
              {t('meetingNotesLabel')}
            </label>
            <SafeTextarea
              ref={notesRef}
              rows={2}
              value={notes}
              onValueChange={setNotes}
              placeholder={t('meetingNotesPlaceholder')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            />
          </div>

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
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? '...' : t('saveChangesBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
