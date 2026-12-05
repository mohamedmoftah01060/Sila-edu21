import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  Loader2,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import {
  computeStudentEvaluationSummary,
  filterIsolatedEvaluationsForActor,
  formatLocalDateKey,
  sortStudentEvaluationsChronologically,
} from '../lib/sessionMonitoring';
import { canSubstituteActOnGroupDate } from '../lib/studentProgress';
import { formatDateTimeWithTimeZone } from '../lib/timezone';
import {
  saveStudentEvaluation,
  subscribeCourseGroupAttendanceLogs,
} from '../services/silaData';
import {
  CourseGroup,
  CourseGroupAttendanceLog,
  EvaluationAttendanceStatus,
  EvaluationPerformanceRating,
  StudentEvaluationRecord,
  UserProfile,
} from '../types/sila';

interface StudentEvaluationModalProps {
  open: boolean;
  onClose: () => void;
  group: CourseGroup | null;
  studentId: string;
  studentName: string;
  viewerProfile: UserProfile;
  evaluations: StudentEvaluationRecord[];
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function StudentEvaluationModal({
  open,
  onClose,
  group,
  studentId,
  studentName,
  viewerProfile,
  evaluations,
}: StudentEvaluationModalProps) {
  const { lang, dir, t } = useLanguage();

  const [sessionDate, setSessionDate] = useState<string>(() => getTodayIsoDate());
  const [attendanceStatus, setAttendanceStatus] =
    useState<EvaluationAttendanceStatus>('present');
  const [performanceRating, setPerformanceRating] =
    useState<EvaluationPerformanceRating>('good');
  const [numericScore, setNumericScore] = useState<number | null>(null);
  const [homeworkCompleted, setHomeworkCompleted] = useState(false);
  const [notes, setNotes] = useState('');
  const [editingRecord, setEditingRecord] = useState<StudentEvaluationRecord | null>(null);
  const [attendanceLogs, setAttendanceLogs] = useState<CourseGroupAttendanceLog[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const isAcademyAdmin = Boolean(group && group.provider_id === viewerProfile.uid);
  const isPrimaryTeacher = Boolean(
    group && group.assigned_teacher_uid && group.assigned_teacher_uid === viewerProfile.uid
  );
  const isAssignedSubstitute = Boolean(
    group && group.substitute_teacher_uid && group.substitute_teacher_uid === viewerProfile.uid
  );
  const isSubstituteOnly = isAssignedSubstitute && !isAcademyAdmin && !isPrimaryTeacher;
  const lockedSubDate = isSubstituteOnly
    ? group?.substitute_session_date || getTodayIsoDate()
    : '';

  const { isBackgrounded } = useAppLifecycleState();

  useEffect(() => {
    if (!open || !group?.id) {
      setAttendanceLogs([]);
      return;
    }
    if (isBackgrounded) return;
    return registerListener(
      { key: 'classroom:group_attendance_logs', screen: 'classroom', essential: false },
      () => subscribeCourseGroupAttendanceLogs(group.id, setAttendanceLogs)
    );
  }, [open, group?.id, isBackgrounded]);

  useEffect(() => {
    if (!open) return;
    setSessionDate(isSubstituteOnly && lockedSubDate ? lockedSubDate : getTodayIsoDate());
    setAttendanceStatus('present');
    setPerformanceRating('good');
    setNumericScore(null);
    setHomeworkCompleted(false);
    setNotes('');
    setEditingRecord(null);
    setErrorMsg('');
    setSuccessMsg('');
  }, [open, group?.id, studentId, isSubstituteOnly, lockedSubDate]);

  const matchedAutoJoinLog = useMemo(() => {
    if (!studentId || !sessionDate) return null;
    return (
      attendanceLogs.find(
        (log) =>
          log.student_id === studentId &&
          (log.session_date === sessionDate ||
            formatLocalDateKey(log.joined_at) === sessionDate)
      ) || null
    );
  }, [attendanceLogs, studentId, sessionDate]);

  useEffect(() => {
    if (!open || editingRecord || !matchedAutoJoinLog) return;
    setAttendanceStatus('present');
  }, [open, editingRecord, matchedAutoJoinLog]);

  const canEvaluate = useMemo(() => {
    if (!group) return false;
    if (isAcademyAdmin || isPrimaryTeacher) return true;
    return isAssignedSubstitute;
  }, [group, isAcademyAdmin, isPrimaryTeacher, isAssignedSubstitute]);

  const substituteWindowValid = useMemo(() => {
    if (!group || !isSubstituteOnly) return true;
    return canSubstituteActOnGroupDate(group, viewerProfile.uid, sessionDate);
  }, [group, isSubstituteOnly, viewerProfile.uid, sessionDate]);

  const studentHistory = useMemo(() => {
    if (!group || !studentId) return [];
    const scoped = filterIsolatedEvaluationsForActor({
      evaluations,
      actorUid: viewerProfile.uid,
      mode: isAcademyAdmin ? 'academy' : 'teacher',
    });
    return sortStudentEvaluationsChronologically(
      scoped.filter((ev) => ev.group_id === group.id && ev.student_id === studentId)
    );
  }, [evaluations, viewerProfile.uid, isAcademyAdmin, group, studentId]);

  const summary = useMemo(
    () => computeStudentEvaluationSummary(studentHistory),
    [studentHistory]
  );

  if (!open || !group) return null;

  const startEditing = (record: StudentEvaluationRecord) => {
    setEditingRecord(record);
    setSessionDate(record.session_date || getTodayIsoDate());
    setAttendanceStatus(record.attendance_status);
    setPerformanceRating(record.performance_rating);
    setNumericScore(record.numeric_score ?? null);
    setHomeworkCompleted(Boolean(record.homework_completed));
    setNotes(record.notes || '');
    setErrorMsg('');
    setSuccessMsg('');
  };

  const resetForm = () => {
    setEditingRecord(null);
    setSessionDate(isSubstituteOnly && lockedSubDate ? lockedSubDate : getTodayIsoDate());
    setAttendanceStatus('present');
    setPerformanceRating('good');
    setNumericScore(null);
    setHomeworkCompleted(false);
    setNotes('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEvaluate || (isSubstituteOnly && !substituteWindowValid)) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSaving(true);
    try {
      await saveStudentEvaluation({
        group,
        teacherProfile: viewerProfile,
        studentId,
        studentName,
        sessionDate,
        attendanceStatus,
        performanceRating,
        numericScore,
        notes,
        homeworkCompleted,
        joinedAt: matchedAutoJoinLog?.joined_at ?? editingRecord?.joined_at ?? null,
        existingEvaluation: editingRecord,
      });
      setSuccessMsg(t('evaluationSavedMsg'));
      resetForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('saveEvaluationError'));
    } finally {
      setSaving(false);
    }
  };

  const renderAttendanceBadge = (status: EvaluationAttendanceStatus) => {
    if (status === 'present') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
          <UserCheck className="w-3 h-3 shrink-0" />
          <span>{t('attendancePresent')}</span>
        </span>
      );
    }
    if (status === 'late') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
          <Clock className="w-3 h-3 shrink-0" />
          <span>{t('attendanceLate')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold">
        <UserX className="w-3 h-3 shrink-0" />
        <span>{t('attendanceAbsent')}</span>
      </span>
    );
  };

  const renderPerformanceBadge = (rating: EvaluationPerformanceRating) => {
    if (rating === 'excellent') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
          <Sparkles className="w-3 h-3 shrink-0" />
          <span>{t('ratingExcellent')}</span>
        </span>
      );
    }
    if (rating === 'needs_followup') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
          <AlertCircle className="w-3 h-3 shrink-0" />
          <span>{t('ratingNeedsFollowup')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-bold">
        <TrendingUp className="w-3 h-3 shrink-0" />
        <span>{t('ratingGood')}</span>
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-eval-modal-title"
      dir={dir}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-teal-800">
              <ClipboardCheck className="w-4 h-4 shrink-0" />
              <h2 id="student-eval-modal-title" className="text-base font-bold text-slate-900 truncate">
                {t('studentEvaluationModalTitle')}
              </h2>
            </div>
            <p className="text-xs text-slate-600 mt-1 truncate">
              <span className="font-bold text-slate-900">{studentName}</span>
              {' · '}
              <span>{group.title}</span>
              {group.assigned_teacher_name ? (
                <>
                  {' · '}
                  <span>{group.assigned_teacher_name}</span>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeBtn')}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* Longitudinal Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[11px] font-medium text-slate-500">{t('totalEvalsLabel')}</p>
              <p className="text-base font-bold text-slate-900 tabular-nums mt-0.5">{summary.totalCount}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2">
              <p className="text-[11px] font-medium text-emerald-800">{t('presentCountLabel')}</p>
              <p className="text-base font-bold text-emerald-900 tabular-nums mt-0.5">{summary.presentCount}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2">
              <p className="text-[11px] font-medium text-amber-900">{t('lateCountLabel')}</p>
              <p className="text-base font-bold text-amber-950 tabular-nums mt-0.5">{summary.lateCount}</p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-3 py-2">
              <p className="text-[11px] font-medium text-rose-800">{t('absentCountLabel')}</p>
              <p className="text-base font-bold text-rose-900 tabular-nums mt-0.5">{summary.absentCount}</p>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-3 py-2 col-span-2 sm:col-span-1">
              <p className="text-[11px] font-medium text-teal-800">{t('avgScoreLabel')}</p>
              <p className="text-base font-bold text-teal-900 tabular-nums mt-0.5">
                {summary.averageScore !== null ? `${summary.averageScore}/5` : '—'}
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
              <span className="font-medium">{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="font-medium">{successMsg}</span>
            </div>
          )}

          {/* Evaluation Form (Assigned Teacher, Substitute for Single Session, or Group Provider) */}
          {canEvaluate && (
            <form
              onSubmit={handleSubmit}
              className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4"
            >
              {isSubstituteOnly && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/80 px-3 py-2 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {t('substituteSingleSessionBadge')}
                    {group.substitute_session_date ? ` · ${group.substitute_session_date}` : ''}
                  </span>
                  <span className="text-[11px] text-indigo-800">{t('substituteDateLockedNote')}</span>
                </div>
              )}

              {matchedAutoJoinLog && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>
                      {t('joinedAutoBadgePrefix')}:{' '}
                      <span className="tabular-nums">
                        {formatDateTimeWithTimeZone(matchedAutoJoinLog.joined_at, lang)}
                      </span>
                    </span>
                  </span>
                  <span className="text-[11px] text-emerald-800">
                    {t('attendanceAutoJoinedPrefill')}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="eval-session-date"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    {t('sessionDateInputLabel')}
                  </label>
                  <div className="relative">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                    <input
                      id="eval-session-date"
                      type="date"
                      value={sessionDate}
                      disabled={isSubstituteOnly || Boolean(editingRecord)}
                      onChange={(e) => setSessionDate(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 bg-white ps-9 pe-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t('numericScoreOptionalLabel')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((scoreVal) => {
                      const active = numericScore === scoreVal;
                      return (
                        <button
                          key={scoreVal}
                          type="button"
                          onClick={() => setNumericScore(active ? null : scoreVal)}
                          className={`flex-1 py-2 rounded-lg border text-xs font-bold tabular-nums cursor-pointer transition ${
                            active
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {scoreVal}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Attendance Status */}
              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">
                  {t('attendanceStatusInputLabel')}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'present', label: t('attendancePresent'), Icon: UserCheck, activeCls: 'bg-emerald-700 border-emerald-700 text-white' },
                      { value: 'late', label: t('attendanceLate'), Icon: Clock, activeCls: 'bg-amber-600 border-amber-600 text-white' },
                      { value: 'absent', label: t('attendanceAbsent'), Icon: UserX, activeCls: 'bg-rose-700 border-rose-700 text-white' },
                    ] as const
                  ).map(({ value, label, Icon, activeCls }) => {
                    const active = attendanceStatus === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setAttendanceStatus(value)}
                        className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
                          active
                            ? activeCls
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Performance Rating */}
              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">
                  {t('performanceRatingLabel')}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'excellent', label: t('ratingExcellent'), Icon: Sparkles, activeCls: 'bg-teal-700 border-teal-700 text-white' },
                      { value: 'good', label: t('ratingGood'), Icon: TrendingUp, activeCls: 'bg-sky-700 border-sky-700 text-white' },
                      { value: 'needs_followup', label: t('ratingNeedsFollowup'), Icon: AlertCircle, activeCls: 'bg-amber-600 border-amber-600 text-white' },
                    ] as const
                  ).map(({ value, label, Icon, activeCls }) => {
                    const active = performanceRating === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setPerformanceRating(value)}
                        className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
                          active
                            ? activeCls
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Homework Completed (+10 pts) */}
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-slate-800">
                      {t('evalHomeworkCompletedLabel')}
                    </span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      {t('evalHomeworkCompletedHint')}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={homeworkCompleted}
                    onChange={(e) => setHomeworkCompleted(e.target.checked)}
                    className="w-4 h-4 accent-teal-700 mt-0.5 shrink-0"
                  />
                </label>
              </div>

              {/* Notes */}
              <div>
                <label
                  htmlFor="eval-teacher-notes"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  {t('teacherEvalNotesLabel')}
                </label>
                <textarea
                  id="eval-teacher-notes"
                  rows={2}
                  maxLength={3000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('teacherEvalNotesPlaceholder')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {editingRecord && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                  >
                    {t('cancelEditBtn')}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || (isSubstituteOnly && !substituteWindowValid)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingRecord ? t('updateEvaluationBtn') : t('saveEvaluationBtn')}</span>
                </button>
              </div>
            </form>
          )}

          {/* Longitudinal History Over Time */}
          <div>
            <h3 className="text-xs font-bold text-slate-800 mb-2.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-teal-700" />
              <span>{t('evaluationHistoryTitle')}</span>
            </h3>

            {studentHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-500">
                {t('noEvaluationsRecordedYet')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {studentHistory.map((ev) => {
                  const canEditEntry =
                    canEvaluate &&
                    (isAcademyAdmin ||
                      (viewerProfile.uid === ev.teacher_uid &&
                        (!isSubstituteOnly ||
                          canSubstituteActOnGroupDate(group, viewerProfile.uid, ev.session_date))));
                  return (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-mono font-bold tabular-nums text-slate-900">
                            {ev.session_date}
                          </span>
                          {renderAttendanceBadge(ev.attendance_status)}
                          {renderPerformanceBadge(ev.performance_rating)}
                          {ev.numeric_score !== undefined && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold tabular-nums">
                              {ev.numeric_score}/5
                            </span>
                          )}
                          {ev.is_substitute && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                              {t('substituteSavedMark')}
                            </span>
                          )}
                        </div>
                        {canEditEntry && (
                          <button
                            type="button"
                            onClick={() => startEditing(ev)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>{t('editEvaluationBtn')}</span>
                          </button>
                        )}
                      </div>

                      {ev.joined_at && (
                        <p className="text-[11px] font-medium text-emerald-700 tabular-nums">
                          {t('joinedAutoBadgePrefix')}: {formatDateTimeWithTimeZone(ev.joined_at, lang)}
                        </p>
                      )}

                      {ev.homework_completed && (
                        <p className="text-[11px] font-semibold text-teal-800">
                          {t('evalHomeworkCompletedLabel')}
                        </p>
                      )}

                      {ev.notes && (
                        <p dir="auto" className="text-xs text-slate-700 leading-relaxed">
                          {ev.notes}
                        </p>
                      )}

                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {ev.teacher_name} · {formatDateTimeWithTimeZone(ev.updated_at, lang)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
