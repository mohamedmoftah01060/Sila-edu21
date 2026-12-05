import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileCheck2,
  FileText,
  LifeBuoy,
  Loader2,
  Paperclip,
  RefreshCw,
  Send,
  Star,
  Video,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { isTrialEnrollment } from '../lib/academyManagement';
import { computePackageStats, hasLessonFollowUpContent } from '../lib/classroomManagement';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import { formatLocalDateKey, resolveSessionLinkStatus } from '../lib/sessionMonitoring';
import { shouldPromptSilentFeedback } from '../lib/studentProgress';
import { downloadAttachment, uploadAttachmentToStorage } from '../lib/storageUpload';
import { dateToDateInputValue, formatDateTimeWithTimeZone } from '../lib/utils';
import { getNextUpcomingScheduledSession } from '../lib/weeklySchedule';
import {
  fetchEnrollmentLessonLogs,
  requestEnrollmentPackageRenewal,
  submitStudentHomework,
  subscribeEnrollmentLessonLogs,
} from '../services/silaData';
import type {
  ClassEnrollment,
  LessonAttendanceLog,
  SessionLinkStatus,
  SessionQualityFeedback,
} from '../types/sila';
import { SafeTextarea } from './SafeTextField';
import { SilentSessionFeedbackCard } from './SilentSessionFeedbackCard';

interface StudentLessonFollowupPanelProps {
  enrollment: ClassEnrollment;
  studentQualityFeedback?: SessionQualityFeedback[];
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onJoinEnrollment?: () => void;
  onOpenProgressCard?: (enrollment: ClassEnrollment, logs: LessonAttendanceLog[]) => void;
  onContactAcademyAdmin?: (academyId: string, academyName: string) => void;
  joining?: boolean;
}

export function StudentLessonFollowupPanel({
  enrollment,
  studentQualityFeedback = [],
  isExpanded: isExpandedProp,
  onToggleExpand,
  onJoinEnrollment,
  onOpenProgressCard,
  onContactAcademyAdmin,
  joining = false,
}: StudentLessonFollowupPanelProps) {
  const { lang, t } = useLanguage();
  const { profile } = useAuth();
  const [logs, setLogs] = useState<LessonAttendanceLog[]>([]);
  const [logsLoaded, setLogsLoaded] = useState(false);
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isPanelExpanded = isExpandedProp ?? internalExpanded;
  const togglePanelExpanded = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded((v) => !v);
    }
  };
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadErr, setDownloadErr] = useState('');

  // Package renewal request state
  const [renewalOpen, setRenewalOpen] = useState(false);
  const [renewalNote, setRenewalNote] = useState('');
  const [requestingRenewal, setRequestingRenewal] = useState(false);
  const [renewalSuccess, setRenewalSuccess] = useState('');

  // Student homework submission state (per log)
  const [openSubmissionLogId, setOpenSubmissionLogId] = useState<string | null>(null);
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [submissionFile, setSubmissionFile] = useState<{
    url: string;
    name: string;
    contentType: string;
  } | null>(null);
  const [uploadingSubmission, setUploadingSubmission] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submittingLogId, setSubmittingLogId] = useState<string | null>(null);
  const [submissionSuccess, setSubmissionSuccess] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Weekly sessions list toggle
  const [scheduleListExpanded, setScheduleListExpanded] = useState(false);

  useEffect(() => {
    setLogs([]);
    setLogsLoaded(false);
  }, [enrollment.id]);

  const { isBackgrounded } = useAppLifecycleState();

  // Bounded Step D: subscribe to lesson_logs ONLY for the single expanded enrollment
  useEffect(() => {
    if (enrollment.payment_status !== 'approved' || !isPanelExpanded) return;
    if (isBackgrounded) return;
    return registerListener(
      { key: 'classroom:student:lesson_logs', screen: 'classroom', essential: false },
      () =>
        subscribeEnrollmentLessonLogs(
          enrollment.id,
          (items) => {
            setLogs(items);
            setLogsLoaded(true);
          },
          (err) => console.warn('Student lesson logs listener warning:', enrollment.id, err)
        )
    );
  }, [enrollment.id, enrollment.payment_status, isPanelExpanded, isBackgrounded]);

  const stats = useMemo(
    () => computePackageStats(enrollment, logs),
    [enrollment, logs]
  );

  const sharedLessons = useMemo(
    () =>
      logs.filter(
        (l) =>
          hasLessonFollowUpContent(l) ||
          Boolean(l.homework_submitted_at || l.homework_graded_at)
      ),
    [logs]
  );

  const nextScheduledSession = useMemo(
    () => getNextUpcomingScheduledSession(enrollment),
    [enrollment]
  );

  const scheduledSessions = useMemo(
    () => (Array.isArray(enrollment.scheduled_sessions) ? enrollment.scheduled_sessions : []),
    [enrollment.scheduled_sessions]
  );

  const latestShared = sharedLessons[0];
  const isTrial = isTrialEnrollment(enrollment);
  const trialStatusLabel =
    enrollment.trial_status === 'converted'
      ? t('trialStatusConverted')
      : enrollment.trial_status === 'completed'
      ? t('trialStatusCompleted')
      : enrollment.trial_status === 'dropped'
      ? t('trialStatusDropped')
      : t('trialStatusScheduled');

  const canRequestRenewal =
    Boolean(profile) &&
    profile?.uid === enrollment.student_id &&
    enrollment.payment_status === 'approved' &&
    enrollment.attendance_status !== 'completed' &&
    (stats.isLowBalance || stats.isExhausted);

  const showOneTwoRenewalBadge =
    !isTrial &&
    enrollment.payment_status === 'approved' &&
    enrollment.attendance_status !== 'completed' &&
    (stats.remainingSessions === 1 || stats.remainingSessions === 2);

  const latestEndedSession = useMemo(() => {
    const nowMs = Date.now();
    const durationMs = (enrollment.duration_minutes || 60) * 60_000;
    const pastOrCompleted = scheduledSessions
      .filter((s) => {
        const sDurMs = (s.duration_minutes || enrollment.duration_minutes || 60) * 60_000;
        return s.status === 'completed' || s.scheduled_at.getTime() + sDurMs <= nowMs;
      })
      .sort((a, b) => b.scheduled_at.getTime() - a.scheduled_at.getTime());

    if (pastOrCompleted.length > 0) {
      const target = pastOrCompleted[0];
      const sDurMs = (target.duration_minutes || enrollment.duration_minutes || 60) * 60_000;
      return {
        dateKey: formatLocalDateKey(target.scheduled_at),
        endMs:
          target.status === 'completed'
            ? Math.min(nowMs, target.scheduled_at.getTime() + sDurMs)
            : target.scheduled_at.getTime() + sDurMs,
      };
    }

    if (enrollment.attendance_status === 'completed') {
      const refDate = enrollment.last_attended_at || enrollment.scheduled_time;
      return { dateKey: formatLocalDateKey(refDate), endMs: nowMs };
    }

    const baseEndMs = enrollment.scheduled_time.getTime() + durationMs;
    if (nowMs >= baseEndMs) {
      return { dateKey: formatLocalDateKey(enrollment.scheduled_time), endMs: baseEndMs };
    }

    if (logs.length > 0 && logs[0].joined_at.getTime() + durationMs <= nowMs) {
      return {
        dateKey: formatLocalDateKey(logs[0].joined_at),
        endMs: logs[0].joined_at.getTime() + durationMs,
      };
    }
    return null;
  }, [enrollment, scheduledSessions, logs]);

  const showSilentFeedback = Boolean(
    profile?.role === 'student' &&
      profile.uid === enrollment.student_id &&
      enrollment.payment_status === 'approved' &&
      latestEndedSession &&
      shouldPromptSilentFeedback({
        sourceType: 'enrollment',
        sourceId: enrollment.id,
        studentId: profile.uid,
        sessionDateKey: latestEndedSession.dateKey,
        sessionEndMs: latestEndedSession.endMs,
        nowMs: Date.now(),
        existingFeedbacks: studentQualityFeedback,
      })
  );

  const handleDownloadHomework = async (
    logId: string,
    url: string,
    fileName?: string,
    fallbackPrefix = 'homework_session_'
  ) => {
    setDownloadErr('');
    setDownloadingId(logId);
    try {
      await downloadAttachment(url, fileName || fallbackPrefix);
    } catch (err) {
      setDownloadErr(
        err instanceof Error && err.message
          ? err.message
          : t('downloadHomeworkFileError')
      );
    } finally {
      setDownloadingId((prev) => (prev === logId ? null : prev));
    }
  };

  const handleRequestRenewal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || requestingRenewal) return;
    setDownloadErr('');
    setRenewalSuccess('');
    setRequestingRenewal(true);
    try {
      await requestEnrollmentPackageRenewal({
        enrollment,
        requester: profile,
        note: renewalNote,
      });
      setRenewalOpen(false);
      setRenewalNote('');
      setRenewalSuccess(t('renewalRequestSentMsg'));
    } catch (err) {
      setDownloadErr(formatFirestoreUiError(err, lang));
    } finally {
      setRequestingRenewal(false);
    }
  };

  const handleSelectSubmissionFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile) return;
    setDownloadErr('');
    setUploadingSubmission(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadAttachmentToStorage('homework_files', profile.uid, file, {
        onProgress: setUploadProgress,
        allowedUserId: enrollment.provider_id,
        secondaryAllowedUserId: enrollment.assigned_teacher_uid,
      });
      setSubmissionFile({
        url: uploaded.url,
        name: uploaded.name,
        contentType: uploaded.contentType,
      });
    } catch (err) {
      setDownloadErr(
        err instanceof Error && err.message
          ? err.message
          : t('uploadHomeworkSolutionError')
      );
    } finally {
      setUploadingSubmission(false);
      setUploadProgress(null);
    }
  };

  const handleSubmitHomework = async (e: React.FormEvent, log: LessonAttendanceLog) => {
    e.preventDefault();
    if (!profile || submittingLogId) return;
    setDownloadErr('');
    setSubmissionSuccess('');
    setSubmittingLogId(log.id);
    try {
      await submitStudentHomework({
        enrollment,
        log,
        student: profile,
        submissionNotes,
        attachment: submissionFile,
      });
      setOpenSubmissionLogId(null);
      setSubmissionNotes('');
      setSubmissionFile(null);
      setSubmissionSuccess(t('homeworkSubmittedMsg'));
    } catch (err) {
      setDownloadErr(formatFirestoreUiError(err, lang));
    } finally {
      setSubmittingLogId(null);
    }
  };

  return (
    <div className="pt-3 border-t border-slate-100 space-y-3">
      {/* Trial / Enrolled Tag, Assigned Teacher & Progress Card Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md font-bold border ${
              isTrial
                ? enrollment.trial_status === 'converted'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : enrollment.trial_status === 'dropped'
                  ? 'bg-slate-100 border-slate-200 text-slate-600'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-teal-50 border-teal-200 text-teal-800'
            }`}
          >
            {isTrial ? `${t('trialSessionTag')} · ${trialStatusLabel}` : t('enrolledPackageTag')}
          </span>
          {enrollment.assigned_teacher_name && (
            <span dir="auto" className="text-slate-600 font-semibold">
              {t('assignTeacherLabel')}: {enrollment.assigned_teacher_name}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenProgressCard && enrollment.payment_status === 'approved' && (
            <button
              type="button"
              onClick={() => {
                if (logsLoaded) {
                  onOpenProgressCard(enrollment, logs);
                  return;
                }
                void fetchEnrollmentLessonLogs(enrollment.id)
                  .then((items) => {
                    setLogs(items);
                    setLogsLoaded(true);
                    onOpenProgressCard(enrollment, items);
                  })
                  .catch(() => {
                    onOpenProgressCard(enrollment, logs);
                  });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-800 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-3 h-3 text-teal-700 shrink-0" />
              <span>{t('openProgressCardBtn')}</span>
            </button>
          )}
          {onContactAcademyAdmin && profile?.uid === enrollment.student_id && (
            <button
              type="button"
              onClick={() =>
                onContactAcademyAdmin(
                  enrollment.provider_id,
                  enrollment.provider_name || enrollment.listing_title
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-800 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <LifeBuoy className="w-3 h-3 text-teal-700 shrink-0" />
              <span>{t('supportHelpBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Package Progress Strip + Package Renewal Action */}
      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">
            {t('packageCounterLabel')}:{' '}
            <strong className="tabular-nums text-slate-900">
              {stats.consumedSessions} / {stats.totalSessions}
            </strong>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {showOneTwoRenewalBadge && (
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-bold">
                {t('renewalReminderOneTwoBadge')}
              </span>
            )}
            <span
              className={`font-bold tabular-nums ${
                stats.isExhausted
                  ? 'text-rose-700'
                  : stats.isLowBalance
                  ? 'text-amber-700'
                  : 'text-teal-700'
              }`}
            >
              {stats.remainingSessions} {t('sessionsRemainingLabel')}
            </span>
          </div>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              stats.isExhausted
                ? 'bg-rose-500'
                : stats.isLowBalance
                ? 'bg-amber-500'
                : 'bg-teal-600'
            }`}
            style={{ width: `${stats.progressPercent}%` }}
          />
        </div>
        {enrollment.payment_status === 'approved' && (
          <p className="text-[11px] text-slate-500">{t('autoAttendanceStudentHint')}</p>
        )}

        {/* Renewal Request Controls */}
        {(canRequestRenewal || enrollment.renewal_request_status === 'pending') && (
          <div className="pt-2 border-t border-slate-200/80 space-y-2">
            {enrollment.renewal_request_status === 'pending' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                  <RefreshCw className="w-3 h-3" />
                  <span>{t('renewalRequestedPendingBadge')}</span>
                </span>
                {enrollment.renewal_request_note && (
                  <span dir="auto" className="text-[11px] text-slate-600">
                    {enrollment.renewal_request_note}
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setRenewalOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('requestPackageRenewalBtn')}</span>
                </button>

                {renewalOpen && (
                  <form
                    onSubmit={(e) => void handleRequestRenewal(e)}
                    className="p-2.5 rounded-lg bg-white border border-amber-200 space-y-2"
                  >
                    <SafeTextarea
                      rows={2}
                      value={renewalNote}
                      onValueChange={setRenewalNote}
                      placeholder={t('renewalRequestNotePlaceholder')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={requestingRenewal}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {requestingRenewal ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Send className="w-3 h-3" />
                        )}
                        <span>{t('confirmRenewalRequestBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenewalOpen(false)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                      >
                        {t('cancelBtn')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
        {/* Silent Post-Session Quality Feedback (Academy-Only, Optional 1-Step) */}
        {showSilentFeedback && profile && latestEndedSession && (
          <SilentSessionFeedbackCard
            academyId={enrollment.provider_id}
            sourceType="enrollment"
            sourceId={enrollment.id}
            sourceTitle={enrollment.listing_title}
            sessionDate={latestEndedSession.dateKey}
            studentId={profile.uid}
            teacherId={enrollment.assigned_teacher_id}
            teacherUid={enrollment.assigned_teacher_uid}
            teacherName={enrollment.assigned_teacher_name || enrollment.provider_name}
          />
        )}
      </div>

      {/* Upcoming Weekly Scheduled Sessions */}
      {enrollment.payment_status === 'approved' && scheduledSessions.length > 0 && (
        <div className="p-3 rounded-xl bg-teal-50/40 border border-teal-100 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-bold text-teal-950">
              <CalendarClock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>{t('upcomingScheduledSessionsTitle')}</span>
              <span className="tabular-nums text-[11px] text-teal-700">
                ({scheduledSessions.length})
              </span>
            </div>
            {scheduledSessions.length > 1 && (
              <button
                type="button"
                onClick={() => setScheduleListExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                <span>{scheduleListExpanded ? t('showLessBtn') : t('showMoreBtn')}</span>
                {scheduleListExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          {nextScheduledSession && !scheduleListExpanded && (() => {
            const enrollmentLinkStatus = resolveSessionLinkStatus(enrollment);
            const anyExplicitUpload = scheduledSessions.some(
              (item) => item.link_status === 'link_uploaded'
            );
            const nextLinkStatus: SessionLinkStatus =
              nextScheduledSession.link_status === 'link_uploaded'
                ? 'link_uploaded'
                : nextScheduledSession.link_status === 'pending_link'
                ? 'pending_link'
                : anyExplicitUpload
                ? 'pending_link'
                : enrollmentLinkStatus;
            const nextUploadedAt =
              nextScheduledSession.link_uploaded_at ||
              (nextLinkStatus === 'link_uploaded' ? enrollment.link_uploaded_at : undefined);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold tabular-nums">
                    {t('sessionNumberPrefix')}
                    {nextScheduledSession.session_number} ·{' '}
                    {formatDateTimeWithTimeZone(nextScheduledSession.scheduled_at, lang)}
                  </span>
                  {nextScheduledSession.status === 'postponed' && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">
                      {t('statusPostponedLabel')}
                    </span>
                  )}
                  {nextLinkStatus === 'link_uploaded' ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[10px] tabular-nums">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>
                        {t('linkUploadedBadge')}
                        {nextUploadedAt
                          ? ` · ${formatDateTimeWithTimeZone(nextUploadedAt, lang)}`
                          : ''}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[10px]">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{t('pendingLinkBadge')}</span>
                    </span>
                  )}
                </div>
                {nextLinkStatus === 'link_uploaded' && onJoinEnrollment && (
                  <button
                    type="button"
                    disabled={joining}
                    onClick={onJoinEnrollment}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Video className="w-3 h-3" />
                    <span>{t('joinSessionBtn')}</span>
                  </button>
                )}
              </div>
            );
          })()}

          {scheduleListExpanded && (() => {
            const enrollmentLinkStatus = resolveSessionLinkStatus(enrollment);
            const anyExplicitUpload = scheduledSessions.some(
              (item) => item.link_status === 'link_uploaded'
            );
            return (
              <div className="divide-y divide-teal-100 border border-teal-100 rounded-lg bg-white overflow-hidden">
                {scheduledSessions.map((ses) => {
                  const sesLinkStatus: SessionLinkStatus =
                    ses.link_status === 'link_uploaded'
                      ? 'link_uploaded'
                      : ses.link_status === 'pending_link'
                      ? 'pending_link'
                      : anyExplicitUpload
                      ? 'pending_link'
                      : enrollmentLinkStatus;
                  const sesUploadedAt =
                    ses.link_uploaded_at ||
                    (sesLinkStatus === 'link_uploaded' ? enrollment.link_uploaded_at : undefined);
                  return (
                    <div
                      key={ses.id}
                      className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="font-semibold text-slate-800 tabular-nums">
                        {t('sessionNumberPrefix')}
                        {ses.session_number} · {formatDateTimeWithTimeZone(ses.scheduled_at, lang)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ses.note && (
                          <span dir="auto" className="text-slate-500">
                            {ses.note}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            ses.status === 'postponed'
                              ? 'bg-amber-100 text-amber-900'
                              : ses.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {ses.status === 'postponed'
                            ? t('statusPostponedLabel')
                            : ses.status === 'completed'
                            ? t('attendanceCompleted')
                            : t('statusScheduledLabel')}
                        </span>
                        {ses.status !== 'completed' && ses.status !== 'cancelled' && (
                          sesLinkStatus === 'link_uploaded' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold tabular-nums">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>
                                {t('linkUploadedBadge')}
                                {sesUploadedAt
                                  ? ` · ${formatDateTimeWithTimeZone(sesUploadedAt, lang)}`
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
                        {sesLinkStatus === 'link_uploaded' &&
                          ses.status !== 'completed' &&
                          ses.status !== 'cancelled' &&
                          onJoinEnrollment && (
                            <button
                              type="button"
                              disabled={joining}
                              onClick={onJoinEnrollment}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Video className="w-3 h-3" />
                              <span>{t('joinSessionBtn')}</span>
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {downloadErr && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="break-words">{downloadErr}</span>
        </div>
      )}
      {renewalSuccess && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{renewalSuccess}</span>
        </div>
      )}
      {submissionSuccess && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{submissionSuccess}</span>
        </div>
      )}

      {/* Lesson Summary, Evaluation, Homework & Student Submission (Lazy Expanded) */}
      {enrollment.payment_status === 'approved' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <BookOpen className="w-3.5 h-3.5 text-teal-700" />
              <span>
                {t('studentFollowupHeading')}
                {logsLoaded ? ` (${sharedLessons.length})` : ''}
              </span>
            </span>

            <button
              type="button"
              onClick={togglePanelExpanded}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              <span>{isPanelExpanded ? t('showLessBtn') : t('showMoreBtn')}</span>
              {isPanelExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {isPanelExpanded && (
            !logsLoaded ? (
              <div className="py-2 flex items-center gap-2 text-[11px] text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
              </div>
            ) : !latestShared ? (
              <p className="text-[11px] text-slate-500">{t('noFollowupSharedYet')}</p>
            ) : (
              <div className="space-y-2">
                {sharedLessons.map((log) => {
                const hasHomeworkBlock = Boolean(
                  log.homework_title ||
                    log.homework_instructions ||
                    log.homework_attachment_url ||
                    log.homework_submitted_at ||
                    log.homework_graded_at
                );
                const isSubmissionOpen = openSubmissionLogId === log.id;
                const canStudentSubmit =
                  Boolean(profile) && profile?.uid === enrollment.student_id;

                return (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl border border-slate-200 bg-white space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900 tabular-nums">
                          {t('sessionNumberPrefix')}
                          {log.session_number} · {formatDateTimeWithTimeZone(log.joined_at, lang)}
                        </span>
                        {(log.teacher_name || log.recorded_by_name) && (
                          <span dir="auto" className="text-[11px] text-slate-500">
                            · {t('recordedByTeacherLabel')}: {log.teacher_name || log.recorded_by_name}
                          </span>
                        )}
                      </div>
                      {typeof log.student_rating === 'number' && (
                        <span className="inline-flex items-center gap-1 text-amber-600 font-bold tabular-nums">
                          <Star className="w-3.5 h-3.5" fill="currentColor" />
                          {log.student_rating}/5
                        </span>
                      )}
                    </div>

                    {log.lesson_summary && (
                      <div className="space-y-0.5">
                        <span className="text-[11px] font-semibold text-slate-500">
                          {t('lessonSummaryLabel')}:
                        </span>
                        <p dir="auto" className="text-slate-800 break-words leading-relaxed">
                          {log.lesson_summary}
                        </p>
                      </div>
                    )}

                    {log.teacher_feedback && (
                      <p dir="auto" className="text-[11px] text-slate-600 bg-slate-50 rounded-lg p-2">
                        {log.teacher_feedback}
                      </p>
                    )}

                    {hasHomeworkBlock && (
                      <div className="p-2.5 rounded-lg bg-teal-50/60 border border-teal-100 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span dir="auto" className="font-bold text-teal-900">
                            {log.homework_title || t('homeworkTitleLabel')}
                          </span>
                          {log.homework_due_at && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-teal-800 font-semibold tabular-nums">
                              <Calendar className="w-3 h-3" />
                              {t('dueLabel')}: {dateToDateInputValue(log.homework_due_at)}
                            </span>
                          )}
                        </div>

                        {log.homework_instructions && (
                          <p dir="auto" className="text-[11px] text-slate-700 break-words">
                            {log.homework_instructions}
                          </p>
                        )}

                        {log.homework_attachment_url && (
                          <button
                            type="button"
                            disabled={downloadingId === log.id}
                            onClick={() =>
                              void handleDownloadHomework(
                                log.id,
                                log.homework_attachment_url!,
                                log.homework_attachment_name,
                                `homework_session_${log.session_number}`
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-teal-200 hover:bg-teal-50 text-teal-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {downloadingId === log.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>
                              {log.homework_attachment_name || t('downloadHomeworkBtn')}
                            </span>
                          </button>
                        )}

                        {/* Student Submission Status & Teacher Grade */}
                        {(log.homework_submitted_at ||
                          log.homework_submission_notes ||
                          log.homework_submission_url ||
                          log.homework_grade_status) && (
                          <div className="p-2 rounded-lg bg-white border border-slate-200 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-800">
                                <FileCheck2 className="w-3.5 h-3.5 text-teal-700" />
                                <span>{t('homeworkSubmissionTitle')}</span>
                              </span>
                              {log.homework_grade_status === 'graded' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                                  <Award className="w-3 h-3" />
                                  <span>{t('homeworkGradedBadge')}</span>
                                  {typeof log.homework_score === 'number' &&
                                    typeof log.homework_max_score === 'number' && (
                                      <span className="tabular-nums ms-1">
                                        ({log.homework_score}/{log.homework_max_score})
                                      </span>
                                    )}
                                </span>
                              ) : log.homework_grade_status === 'needs_revision' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                  <span>{t('homeworkNeedsRevisionBadge')}</span>
                                  {typeof log.homework_score === 'number' &&
                                    typeof log.homework_max_score === 'number' && (
                                      <span className="tabular-nums ms-1">
                                        ({log.homework_score}/{log.homework_max_score})
                                      </span>
                                    )}
                                </span>
                              ) : log.homework_submitted_at ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                  <span>{t('homeworkPendingGradeBadge')}</span>
                                </span>
                              ) : null}
                            </div>

                            {log.homework_submission_notes && (
                              <p dir="auto" className="text-[11px] text-slate-700 break-words">
                                {log.homework_submission_notes}
                              </p>
                            )}

                            {log.homework_submission_url && (
                              <button
                                type="button"
                                disabled={downloadingId === `${log.id}_sub`}
                                onClick={() =>
                                  void handleDownloadHomework(
                                    `${log.id}_sub`,
                                    log.homework_submission_url!,
                                    log.homework_submission_name,
                                    `submission_session_${log.session_number}`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {downloadingId === `${log.id}_sub` ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3" />
                                )}
                                <span>
                                  {log.homework_submission_name || t('homeworkSubmissionFileLabel')}
                                </span>
                              </button>
                            )}

                            {log.homework_grade_feedback && (
                              <p
                                dir="auto"
                                className="text-[11px] text-emerald-950 bg-emerald-50 border border-emerald-100 rounded p-2"
                              >
                                <strong>{t('homeworkGradeFeedbackLabel')}: </strong>
                                {log.homework_grade_feedback}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Student Submit / Update Homework Form */}
                        {canStudentSubmit && (
                          <div className="pt-1">
                            {!isSubmissionOpen ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenSubmissionLogId(log.id);
                                  setSubmissionNotes(log.homework_submission_notes || '');
                                  setSubmissionFile(null);
                                  setDownloadErr('');
                                  setSubmissionSuccess('');
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer"
                              >
                                <Send className="w-3 h-3" />
                                <span>
                                  {log.homework_submitted_at
                                    ? t('updateSubmissionBtn')
                                    : t('submitHomeworkBtn')}
                                </span>
                              </button>
                            ) : (
                              <form
                                onSubmit={(e) => void handleSubmitHomework(e, log)}
                                className="p-2.5 rounded-lg bg-white border border-teal-200 space-y-2"
                              >
                                <label className="block text-[11px] font-semibold text-slate-800">
                                  {t('homeworkSubmissionNotesLabel')}
                                </label>
                                <SafeTextarea
                                  rows={2}
                                  value={submissionNotes}
                                  onValueChange={setSubmissionNotes}
                                  placeholder={t('homeworkSubmissionPlaceholder')}
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                                />

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <input
                                      ref={fileInputRef}
                                      type="file"
                                      className="hidden"
                                      onChange={(e) => void handleSelectSubmissionFile(e)}
                                    />
                                    <button
                                      type="button"
                                      disabled={uploadingSubmission}
                                      onClick={() => fileInputRef.current?.click()}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                                    >
                                      {uploadingSubmission ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Paperclip className="w-3 h-3" />
                                      )}
                                      <span>
                                        {uploadingSubmission && uploadProgress !== null
                                          ? `${uploadProgress}%`
                                          : t('homeworkSubmissionFileLabel')}
                                      </span>
                                    </button>
                                    {submissionFile && (
                                      <span className="text-[11px] text-teal-800 font-medium truncate max-w-[160px]">
                                        {submissionFile.name}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="submit"
                                      disabled={
                                        submittingLogId === log.id || uploadingSubmission
                                      }
                                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      {submittingLogId === log.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Send className="w-3 h-3" />
                                      )}
                                      <span>
                                        {log.homework_submitted_at
                                          ? t('updateSubmissionBtn')
                                          : t('submitHomeworkBtn')}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setOpenSubmissionLogId(null)}
                                      className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                                    >
                                      {t('cancelBtn')}
                                    </button>
                                  </div>
                                </div>
                              </form>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

