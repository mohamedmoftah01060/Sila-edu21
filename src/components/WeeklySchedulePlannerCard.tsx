import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send,
  Video,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatLocalDateKey, resolveSessionLinkStatus } from '../lib/sessionMonitoring';
import { formatDateTimeWithTimeZone } from '../lib/utils';
import {
  buildDefaultWeeklyScheduleConfig,
  detectScheduleConflicts,
  generateWeeklySessionOccurrences,
  type ScheduleConflict,
} from '../lib/weeklySchedule';
import {
  markEnrollmentScheduledSessionCompleted,
  postponeSingleEnrollmentSession,
  saveEncryptedMeetingLink,
  saveEnrollmentWeeklySchedule,
} from '../services/silaData';
import type {
  ClassEnrollment,
  ScheduledSessionItem,
  SessionLinkStatus,
  UserProfile,
} from '../types/sila';

interface WeeklySchedulePlannerCardProps {
  enrollment: ClassEnrollment;
  allEnrollments: ClassEnrollment[];
  actorProfile: UserProfile;
  canEditWeeklyConfig: boolean;
  canPostponeSession: boolean;
  canUploadLink?: boolean;
  canMarkCompleted?: boolean;
  substituteSessionDate?: string;
  onJoinEnrollment?: () => void;
  joining?: boolean;
  onUpdated?: (msg: string) => void;
  onError?: (err: string) => void;
}

const WEEKDAY_ORDER = [6, 0, 1, 2, 3, 4, 5] as const;

export function WeeklySchedulePlannerCard({
  enrollment,
  allEnrollments,
  actorProfile,
  canEditWeeklyConfig,
  canPostponeSession,
  canUploadLink = false,
  canMarkCompleted = false,
  substituteSessionDate,
  onJoinEnrollment,
  joining = false,
  onUpdated,
  onError,
}: WeeklySchedulePlannerCardProps) {
  const { lang, t } = useLanguage();

  const weekdayLabels = useMemo<Record<number, string>>(
    () => ({
      0: t('weekdaySun'),
      1: t('weekdayMon'),
      2: t('weekdayTue'),
      3: t('weekdayWed'),
      4: t('weekdayThu'),
      5: t('weekdayFri'),
      6: t('weekdaySat'),
    }),
    [t]
  );

  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [timeInput, setTimeInput] = useState('17:00');
  const [durationInput, setDurationInput] = useState(60);
  const [startDateInput, setStartDateInput] = useState('');
  const [previewSessions, setPreviewSessions] = useState<ScheduledSessionItem[] | null>(null);
  const [savingWeekly, setSavingWeekly] = useState(false);

  const [postponeTarget, setPostponeTarget] = useState<ScheduledSessionItem | null>(null);
  const [postponeDate, setPostponeDate] = useState('');
  const [postponeTime, setPostponeTime] = useState('');
  const [postponeNote, setPostponeNote] = useState('');
  const [savingPostpone, setSavingPostpone] = useState(false);

  const [sessionLinkDrafts, setSessionLinkDrafts] = useState<Record<string, string>>({});
  const [savingLinkSessionId, setSavingLinkSessionId] = useState<string | null>(null);
  const [completingSessionId, setCompletingSessionId] = useState<string | null>(null);

  useEffect(() => {
    const def = buildDefaultWeeklyScheduleConfig(enrollment);
    setWeekdays(def.weekdays);
    setTimeInput(def.time);
    setDurationInput(def.duration_minutes);
    setStartDateInput(def.start_date);
    setPreviewSessions(null);
    setPostponeTarget(null);
    setSessionLinkDrafts({});
    setSavingLinkSessionId(null);
    setCompletingSessionId(null);
  }, [enrollment.id]);

  const displayedSessions = useMemo<ScheduledSessionItem[]>(() => {
    if (previewSessions) return previewSessions;
    if (Array.isArray(enrollment.scheduled_sessions) && enrollment.scheduled_sessions.length > 0) {
      return enrollment.scheduled_sessions;
    }
    return [];
  }, [previewSessions, enrollment.scheduled_sessions]);

  const scheduleConflicts = useMemo<ScheduleConflict[]>(() => {
    if (displayedSessions.length === 0) return [];
    return detectScheduleConflicts({
      candidateSessions: displayedSessions,
      targetEnrollment: enrollment,
      allEnrollments,
    });
  }, [displayedSessions, enrollment, allEnrollments]);

  const postponeCandidateDate = useMemo(() => {
    if (!postponeDate || !postponeTime) return null;
    const d = new Date(`${postponeDate}T${postponeTime}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [postponeDate, postponeTime]);

  const postponeConflicts = useMemo<ScheduleConflict[]>(() => {
    if (!postponeTarget || !postponeCandidateDate) return [];
    return detectScheduleConflicts({
      candidateSessions: [
        {
          id: postponeTarget.id,
          session_number: postponeTarget.session_number,
          scheduled_at: postponeCandidateDate,
          duration_minutes: postponeTarget.duration_minutes || enrollment.duration_minutes || 60,
          status: 'postponed',
        },
      ],
      targetEnrollment: enrollment,
      allEnrollments,
    });
  }, [postponeTarget, postponeCandidateDate, enrollment, allEnrollments]);

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const handleGeneratePreview = () => {
    if (weekdays.length === 0) {
      onError?.(t('selectAtLeastOneDayErr'));
      return;
    }
    const generated = generateWeeklySessionOccurrences({
      weekdays,
      time: timeInput,
      durationMinutes: durationInput,
      totalSessions: enrollment.package_total_sessions || 1,
      startDate: startDateInput,
    });
    if (generated.length === 0) {
      onError?.(t('invalidScheduleStartOrTimeError'));
      return;
    }
    setPreviewSessions(generated);
  };

  const handleSaveWeeklySchedule = async () => {
    if (!canEditWeeklyConfig) return;
    if (weekdays.length === 0) {
      onError?.(t('selectAtLeastOneDayErr'));
      return;
    }
    const sessionsToSave =
      previewSessions && previewSessions.length > 0
        ? previewSessions
        : generateWeeklySessionOccurrences({
            weekdays,
            time: timeInput,
            durationMinutes: durationInput,
            totalSessions: enrollment.package_total_sessions || 1,
            startDate: startDateInput,
          });
    if (sessionsToSave.length === 0) {
      onError?.(t('selectAtLeastOneDayErr'));
      return;
    }

    setSavingWeekly(true);
    try {
      await saveEnrollmentWeeklySchedule({
        enrollment,
        actorProfile,
        weeklySchedule: {
          enabled: true,
          weekdays,
          time: timeInput,
          duration_minutes: durationInput,
          start_date: startDateInput,
        },
        scheduledSessions: sessionsToSave,
        notifyParticipants: true,
      });
      setPreviewSessions(null);
      onUpdated?.(t('weeklyScheduleSavedMsg'));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('saveWeeklyScheduleError'));
    } finally {
      setSavingWeekly(false);
    }
  };

  const openPostponeForm = (item: ScheduledSessionItem) => {
    const dt = item.scheduled_at;
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const hh = String(dt.getHours()).padStart(2, '0');
    const min = String(dt.getMinutes()).padStart(2, '0');
    setPostponeTarget(item);
    setPostponeDate(`${yyyy}-${mm}-${dd}`);
    setPostponeTime(`${hh}:${min}`);
    setPostponeNote(item.note || '');
  };

  const handleConfirmPostpone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postponeTarget || !postponeCandidateDate) return;
    setSavingPostpone(true);
    try {
      await postponeSingleEnrollmentSession({
        enrollment,
        actorProfile,
        sessionId: postponeTarget.id,
        newDateTime: postponeCandidateDate,
        note: postponeNote,
        notifyParticipants: true,
      });
      setPostponeTarget(null);
      setPreviewSessions(null);
      onUpdated?.(t('sessionPostponedMsg'));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('postponeSessionError'));
    } finally {
      setSavingPostpone(false);
    }
  };

  const handleSaveSessionLink = async (sessionId: string) => {
    const raw = (sessionLinkDrafts[sessionId] || '').trim();
    if (!raw || savingLinkSessionId) return;
    setSavingLinkSessionId(sessionId);
    try {
      await saveEncryptedMeetingLink(enrollment, raw, {
        sender: actorProfile,
        lang,
        sessionId,
      });
      setSessionLinkDrafts((prev) => ({ ...prev, [sessionId]: '' }));
      onUpdated?.(t('linkUploadedSentMsg'));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('saveSessionLinkError'));
    } finally {
      setSavingLinkSessionId(null);
    }
  };

  const handleMarkSessionDone = async (sessionId: string) => {
    if (completingSessionId) return;
    setCompletingSessionId(sessionId);
    try {
      await markEnrollmentScheduledSessionCompleted({
        enrollment,
        actorUid: actorProfile.uid,
        sessionId,
      });
      onUpdated?.(t('sessionMarkedDoneMsg'));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('completeSessionError'));
    } finally {
      setCompletingSessionId(null);
    }
  };

  const fallbackSingleSession: ScheduledSessionItem = {
    id: 'ses_1',
    session_number: 1,
    scheduled_at: enrollment.scheduled_time,
    duration_minutes: enrollment.duration_minutes || 60,
    status: 'scheduled',
    link_status: resolveSessionLinkStatus(enrollment),
    link_uploaded_at: enrollment.link_uploaded_at,
    link_uploaded_by_uid: enrollment.link_uploaded_by_uid,
  };

  const visibleSessionRows =
    displayedSessions.length > 0 ? displayedSessions : [fallbackSingleSession];

  const enrollmentLinkStatus = resolveSessionLinkStatus(enrollment);
  const anyExplicitSessionUpload = visibleSessionRows.some(
    (row) => row.link_status === 'link_uploaded'
  );

  return (
    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <CalendarClock className="w-4 h-4 text-teal-700 shrink-0" />
            <span>{t('weeklyScheduleTitle')}</span>
          </h4>
          <p className="text-[11px] text-slate-600">{t('weeklyScheduleSubtitle')}</p>
        </div>
        {enrollment.weekly_schedule?.enabled && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 text-[10px] font-bold">
            <CheckCircle2 className="w-3 h-3" />
            <span>
              {enrollment.weekly_schedule.weekdays.map((d) => weekdayLabels[d]).join(' · ')} —{' '}
              <span dir="ltr" className="tabular-nums">{enrollment.weekly_schedule.time}</span>
            </span>
          </span>
        )}
      </div>

      {canEditWeeklyConfig && enrollment.attendance_status !== 'completed' && (
        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-3">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-slate-700">
              {t('weeklyDaysLabel')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_ORDER.map((day) => {
                const active = weekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleWeekday(day)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {weekdayLabels[day]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">
                {t('weeklyStartDateLabel')}
              </label>
              <input
                type="date"
                value={startDateInput}
                onChange={(e) => setStartDateInput(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">
                {t('weeklyTimeLabel')}
              </label>
              <input
                type="time"
                value={timeInput}
                onChange={(e) => setTimeInput(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">
                {t('durationMinutesLabel')}
              </label>
              <input
                type="number"
                min={15}
                max={480}
                value={durationInput}
                onChange={(e) => setDurationInput(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGeneratePreview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('generateWeeklyScheduleBtn')}</span>
            </button>
            <button
              type="button"
              disabled={savingWeekly || weekdays.length === 0}
              onClick={() => void handleSaveWeeklySchedule()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{savingWeekly ? '...' : t('saveWeeklyScheduleBtn')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Conflict Detection Alert */}
      {scheduleConflicts.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-1.5 text-xs text-amber-950">
          <div className="font-bold flex items-center gap-1.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {t('conflictAlertTitle')} ({scheduleConflicts.length})
            </span>
          </div>
          <ul className="space-y-1 text-[11px]">
            {scheduleConflicts.slice(0, 5).map((c, i) => (
              <li key={`${c.conflictingEnrollmentId}_${i}`} dir="auto" className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold tabular-nums">
                  {c.candidateSessionNumber ? `#${c.candidateSessionNumber}` : ''} ·{' '}
                  {formatDateTimeWithTimeZone(c.candidateStart, lang)}
                </span>
                <span>—</span>
                <span>
                  {c.reasons
                    .map((r) =>
                      r === 'teacher' ? t('conflictTeacherReason') : t('conflictStudentReason')
                    )
                    .join(' + ')}
                  : <strong>{c.conflictingStudentName}</strong> ({c.conflictingListingTitle})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Scheduled Occurrences List + Single-Session Postpone */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-700">
            {t('upcomingScheduledSessionsTitle')} ({visibleSessionRows.length})
          </span>
          {previewSessions && (
            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
              {t('unsavedPreviewBadge')}
            </span>
          )}
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
          {visibleSessionRows.map((item) => {
            const isPostponed = item.status === 'postponed';
            const isCompleted = item.status === 'completed';
            const isEditingThis = postponeTarget?.id === item.id;
            const sessionLinkStatus: SessionLinkStatus =
              item.link_status === 'link_uploaded'
                ? 'link_uploaded'
                : item.link_status === 'pending_link'
                ? 'pending_link'
                : anyExplicitSessionUpload
                ? 'pending_link'
                : enrollmentLinkStatus;
            const uploadedAt =
              item.link_uploaded_at ||
              (sessionLinkStatus === 'link_uploaded' ? enrollment.link_uploaded_at : undefined);
            const draftUrl = sessionLinkDrafts[item.id] || '';
            const isSavingThisLink = savingLinkSessionId === item.id;
            const isWithinSubScope =
              !substituteSessionDate ||
              formatLocalDateKey(item.scheduled_at) === substituteSessionDate;
            const showUploadField =
              canUploadLink &&
              isWithinSubScope &&
              enrollment.attendance_status !== 'completed' &&
              !isCompleted &&
              item.status !== 'cancelled' &&
              !previewSessions;
            const showMarkDoneBtn =
              canMarkCompleted &&
              isWithinSubScope &&
              Array.isArray(enrollment.scheduled_sessions) &&
              enrollment.scheduled_sessions.some((s) => s.id === item.id) &&
              enrollment.attendance_status !== 'completed' &&
              !isCompleted &&
              item.status !== 'cancelled' &&
              !previewSessions;

            return (
              <div key={item.id} className="p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 tabular-nums">
                        #{item.session_number}
                      </span>
                      <span className="font-semibold text-slate-800 tabular-nums">
                        {formatDateTimeWithTimeZone(item.scheduled_at, lang)}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isCompleted
                            ? 'bg-emerald-100 text-emerald-900'
                            : isPostponed
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-teal-50 text-teal-800'
                        }`}
                      >
                        {isCompleted
                          ? t('attendanceCompleted')
                          : isPostponed
                          ? t('statusPostponedLabel')
                          : t('statusScheduledLabel')}
                      </span>
                      {!isCompleted && (
                        sessionLinkStatus === 'link_uploaded' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold tabular-nums">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>
                              {t('linkUploadedBadge')}
                              {uploadedAt
                                ? ` · ${formatDateTimeWithTimeZone(uploadedAt, lang)}`
                                : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{t('pendingLinkBadge')}</span>
                          </span>
                        )
                      )}
                    </div>
                    {isPostponed && item.original_at && (
                      <p className="text-[10px] text-slate-500 tabular-nums">
                        {t('originalTimeLabel')}{' '}
                        <span className="line-through">
                          {formatDateTimeWithTimeZone(item.original_at, lang)}
                        </span>
                        {item.note ? ` · ${item.note}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isCompleted && sessionLinkStatus === 'link_uploaded' && onJoinEnrollment && (
                      <button
                        type="button"
                        disabled={joining}
                        onClick={onJoinEnrollment}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Video className="w-3 h-3" />
                        <span>{t('joinSessionBtn')}</span>
                      </button>
                    )}
                    {showMarkDoneBtn && (
                      <button
                        type="button"
                        disabled={completingSessionId === item.id}
                        onClick={() => void handleMarkSessionDone(item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>{completingSessionId === item.id ? '...' : t('markSessionDoneBtn')}</span>
                      </button>
                    )}
                    {canPostponeSession && !isCompleted && enrollment.attendance_status !== 'completed' && !previewSessions && (
                      <button
                        type="button"
                        onClick={() =>
                          isEditingThis ? setPostponeTarget(null) : openPostponeForm(item)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-amber-500 bg-white text-slate-800 text-[11px] font-semibold cursor-pointer"
                      >
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>{isEditingThis ? t('cancelBtn') : t('postponeSessionBtn')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {showUploadField && (
                  <div className="flex flex-col sm:flex-row gap-1.5 pt-1">
                    <input
                      type="url"
                      value={draftUrl}
                      onChange={(e) =>
                        setSessionLinkDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      placeholder={t('sessionLinkInputPlaceholder')}
                      aria-label={`${t('sessionLinkFieldLabel')} #${item.session_number}`}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isSavingThisLink || !draftUrl.trim()}
                      onClick={() => void handleSaveSessionLink(item.id)}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isSavingThisLink ? '...' : t('saveAndSendLinkBtn')}</span>
                    </button>
                  </div>
                )}

                {isEditingThis && (
                  <form
                    onSubmit={(e) => void handleConfirmPostpone(e)}
                    className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-200 space-y-2"
                  >
                    <p className="text-[11px] text-amber-950 font-semibold">
                      {t('postponeSingleHint')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="space-y-0.5">
                        <label className="block text-[10px] font-semibold text-slate-700">
                          {t('newDateLabel')}
                        </label>
                        <input
                          type="date"
                          required
                          value={postponeDate}
                          onChange={(e) => setPostponeDate(e.target.value)}
                          className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <label className="block text-[10px] font-semibold text-slate-700">
                          {t('newTimeLabel')}
                        </label>
                        <input
                          type="time"
                          required
                          value={postponeTime}
                          onChange={(e) => setPostponeTime(e.target.value)}
                          className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <label className="block text-[10px] font-semibold text-slate-700">
                          {t('postponeReasonLabel')}
                        </label>
                        <input
                          type="text"
                          value={postponeNote}
                          onChange={(e) => setPostponeNote(e.target.value)}
                          className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    </div>

                    {postponeConflicts.length > 0 && (
                      <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        <span>
                          {t('conflictAlertTitle')}: {postponeConflicts[0].conflictingStudentName} (
                          {postponeConflicts[0].conflictingListingTitle})
                        </span>
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <button
                        type="submit"
                        disabled={savingPostpone || !postponeCandidateDate}
                        className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {savingPostpone ? '...' : t('confirmPostponeBtn')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
