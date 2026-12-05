import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  Loader2,
  Lock,
  Paperclip,
  Pencil,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  Video,
  Wallet,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { isTrialEnrollment } from '../lib/academyManagement';
import {
  computePackageStats,
  computePaymentBalance,
  computeTeacherDashboardMetrics,
  filterTeacherEnrollments,
  getEnrollmentContinuityAlert,
  hasLessonFollowUpContent,
  POST_LESSON_QUICK_PRESETS,
  TeacherDashboardFilter,
} from '../lib/classroomManagement';
import { resolveSessionLinkStatus } from '../lib/sessionMonitoring';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import { downloadAttachment, uploadAttachmentToStorage } from '../lib/storageUpload';
import {
  combineDateAndTime,
  dateToDateInputValue,
  dateToTimeInputValue,
  formatDateTimeWithTimeZone,
  formatReminderLeadTime,
} from '../lib/utils';
import {
  approveEnrollmentPayment,
  fetchTeacherStudentDossier,
  markEnrollmentCompleted,
  recordManualSessionAttendance,
  saveEncryptedMeetingLink,
  saveLessonFollowUp,
  saveTeacherStudentDossier,
  sendEnrollmentAlertNow,
  subscribeEnrollmentLessonLogs,
  updateClassEnrollmentSchedule,
  updateEnrollmentPackageTotal,
  updateLessonLogAttendance,
} from '../services/silaData';
import type {
  BillingLedgerStatus,
  ClassEnrollment,
  LessonAttendanceLog,
  LessonAttendanceValue,
  TeacherStudentDossier,
  UserProfile,
} from '../types/sila';
import { HomeworkGradingBox } from './HomeworkGradingBox';
import { ParentLinkCodeGeneratorCard } from './ParentLinkCodeGeneratorCard';
import { SafeInput, SafeTextarea } from './SafeTextField';
import { StudentProgressCardModal } from './StudentProgressCardModal';
import { WeeklySchedulePlannerCard } from './WeeklySchedulePlannerCard';

interface TeacherClassroomDashboardProps {
  profile: UserProfile;
  enrollments: ClassEnrollment[];
  joiningId: string | null;
  onJoinEnrollment: (enr: ClassEnrollment) => Promise<void>;
  onPreviewReceipt?: (url: string, title: string) => void;
}

type WorkspaceTab = 'attendance' | 'followup' | 'dossier';

export function TeacherClassroomDashboard({
  profile,
  enrollments,
  joiningId,
  onJoinEnrollment,
  onPreviewReceipt,
}: TeacherClassroomDashboardProps) {
  const { lang, t } = useLanguage();

  const providerEnrollments = useMemo(
    () =>
      enrollments
        .filter((e) => e.provider_id === profile.uid && !e.is_deleted && !e.provider_hidden)
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime()),
    [enrollments, profile.uid]
  );

  const [logsByEnrollment, setLogsByEnrollment] = useState<
    Record<string, LessonAttendanceLog[]>
  >({});
  const [dossiersByEnrollment, setDossiersByEnrollment] = useState<
    Record<string, TeacherStudentDossier | undefined>
  >({});

  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('attendance');
  const [filterKey, setFilterKey] = useState<TeacherDashboardFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Action feedback & errors
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progressCardTarget, setProgressCardTarget] = useState<{
    enrollment: ClassEnrollment;
    logs: LessonAttendanceLog[];
  } | null>(null);

  // Tab 1: Attendance & Package + Link + Schedule drafts
  const [packageTotalDraft, setPackageTotalDraft] = useState<number>(1);
  const [meetingLinkDraft, setMeetingLinkDraft] = useState('');
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false);
  const [scheduleDateDraft, setScheduleDateDraft] = useState('');
  const [scheduleTimeDraft, setScheduleTimeDraft] = useState('18:00');
  const [scheduleDurationDraft, setScheduleDurationDraft] = useState(60);
  const [scheduleAlertsDraft, setScheduleAlertsDraft] = useState(true);
  const [scheduleLeadDraft, setScheduleLeadDraft] = useState(30);

  // Tab 2: Post-Lesson Follow-up & Homework drafts
  const [targetLogId, setTargetLogId] = useState<string>('__new__');
  const [lessonSummaryDraft, setLessonSummaryDraft] = useState('');
  const [studentRatingDraft, setStudentRatingDraft] = useState<number>(5);
  const [teacherFeedbackDraft, setTeacherFeedbackDraft] = useState('');
  const [homeworkTitleDraft, setHomeworkTitleDraft] = useState('');
  const [homeworkInstructionsDraft, setHomeworkInstructionsDraft] = useState('');
  const [homeworkDueDateDraft, setHomeworkDueDateDraft] = useState('');
  const [homeworkAttachmentDraft, setHomeworkAttachmentDraft] = useState<{
    url: string;
    name: string;
    contentType: string;
  } | null>(null);
  const [clearHomeworkAttachment, setClearHomeworkAttachment] = useState(false);
  const [uploadingHwFile, setUploadingHwFile] = useState(false);
  const [hwUploadProgress, setHwUploadProgress] = useState<number | null>(null);
  const [downloadingHwId, setDownloadingHwId] = useState<string | null>(null);
  const hwFileInputRef = useRef<HTMLInputElement>(null);

  // Tab 3: Payment Ledger & Private Academic Notes drafts
  const [ledgerStatusDraft, setLedgerStatusDraft] = useState<BillingLedgerStatus>('unpaid');
  const [agreedFeeDraft, setAgreedFeeDraft] = useState<string>('0');
  const [paidAmountDraft, setPaidAmountDraft] = useState<string>('0');
  const [currencyDraft, setCurrencyDraft] = useState<string>('EGP');
  const [paymentNotesDraft, setPaymentNotesDraft] = useState('');
  const [privateAcademicNotesDraft, setPrivateAcademicNotesDraft] = useState('');
  const [nextFocusDraft, setNextFocusDraft] = useState('');

  const metrics = useMemo(
    () =>
      computeTeacherDashboardMetrics(
        providerEnrollments,
        logsByEnrollment,
        dossiersByEnrollment
      ),
    [providerEnrollments, logsByEnrollment, dossiersByEnrollment]
  );

  const filteredEnrollments = useMemo(
    () =>
      filterTeacherEnrollments(
        providerEnrollments,
        filterKey,
        searchQuery,
        logsByEnrollment,
        dossiersByEnrollment
      ),
    [providerEnrollments, filterKey, searchQuery, logsByEnrollment, dossiersByEnrollment]
  );

  // Keep a valid enrollment selected
  useEffect(() => {
    if (providerEnrollments.length === 0) {
      setSelectedEnrollmentId('');
      return;
    }
    const stillVisible = filteredEnrollments.some((e) => e.id === selectedEnrollmentId);
    if (!stillVisible) {
      const next = filteredEnrollments[0] || providerEnrollments[0];
      if (next && next.id !== selectedEnrollmentId) {
        setSelectedEnrollmentId(next.id);
      }
    }
  }, [filteredEnrollments, providerEnrollments, selectedEnrollmentId]);

  const selectedEnrollment = useMemo(
    () =>
      filteredEnrollments.find((e) => e.id === selectedEnrollmentId) ||
      filteredEnrollments[0] ||
      null,
    [filteredEnrollments, selectedEnrollmentId]
  );

  const activeSelectedEnrollmentId = selectedEnrollment?.id || '';

  const { isBackgrounded } = useAppLifecycleState();

  // Bounded Step D: subscribe to lesson logs only for the single selected enrollment and fetch private dossier on demand
  useEffect(() => {
    if (!activeSelectedEnrollmentId || isBackgrounded) return;
    let cancelled = false;
    const unsubLogs = registerListener(
      { key: 'classroom:teacher:selected_lesson_logs', screen: 'classroom', essential: false },
      () =>
        subscribeEnrollmentLessonLogs(
          activeSelectedEnrollmentId,
          (logs) => {
            setLogsByEnrollment((prev) => ({ ...prev, [activeSelectedEnrollmentId]: logs }));
          },
          (err) => {
            console.warn(
              'Teacher selected lesson logs listener warning:',
              activeSelectedEnrollmentId,
              err
            );
          }
        )
    );

    void fetchTeacherStudentDossier(activeSelectedEnrollmentId)
      .then((dossier) => {
        if (!cancelled) {
          setDossiersByEnrollment((prev) => ({
            ...prev,
            [activeSelectedEnrollmentId]: dossier ?? undefined,
          }));
        }
      })
      .catch((err) => {
        console.warn('Teacher selected dossier fetch warning:', activeSelectedEnrollmentId, err);
      });

    return () => {
      cancelled = true;
      unsubLogs();
    };
  }, [activeSelectedEnrollmentId, isBackgrounded]);

  const selectedLogs = useMemo(
    () => (selectedEnrollment ? logsByEnrollment[selectedEnrollment.id] || [] : []),
    [selectedEnrollment, logsByEnrollment]
  );

  const selectedDossier = selectedEnrollment
    ? dossiersByEnrollment[selectedEnrollment.id]
    : undefined;

  const initializedFollowUpLogRef = useRef<string>('');

  // Sync drafts whenever selected enrollment or dossier changes
  useEffect(() => {
    if (!selectedEnrollment) return;
    setPackageTotalDraft(Math.max(1, selectedEnrollment.package_total_sessions || 1));
    setMeetingLinkDraft('');
    setScheduleEditorOpen(false);
    setScheduleDateDraft(dateToDateInputValue(selectedEnrollment.scheduled_time));
    setScheduleTimeDraft(dateToTimeInputValue(selectedEnrollment.scheduled_time) || '18:00');
    setScheduleDurationDraft(selectedEnrollment.duration_minutes || 60);
    setScheduleAlertsDraft(selectedEnrollment.alerts_enabled !== false);
    setScheduleLeadDraft(selectedEnrollment.reminder_minutes_before ?? 30);
    setActionError('');
    setActionSuccess('');

    // Pick best default log for follow-up: latest present log missing follow-up, else latest log, else __new__
    initializedFollowUpLogRef.current = '';
    const logs = logsByEnrollment[selectedEnrollment.id];
    if (Array.isArray(logs)) {
      initializedFollowUpLogRef.current = selectedEnrollment.id;
      const needsFollowUp = logs.find(
        (l) => l.attendance === 'present' && !hasLessonFollowUpContent(l)
      );
      const defaultLog = needsFollowUp || logs[0] || null;
      if (defaultLog) {
        loadFollowUpLogIntoDraft(defaultLog);
      } else {
        resetFollowUpDrafts('__new__');
      }
    } else {
      resetFollowUpDrafts('__new__');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEnrollment?.id]);

  useEffect(() => {
    if (!selectedEnrollment) return;
    if (initializedFollowUpLogRef.current === selectedEnrollment.id) return;
    const logs = logsByEnrollment[selectedEnrollment.id];
    if (!Array.isArray(logs)) return;
    initializedFollowUpLogRef.current = selectedEnrollment.id;
    const needsFollowUp = logs.find(
      (l) => l.attendance === 'present' && !hasLessonFollowUpContent(l)
    );
    const defaultLog = needsFollowUp || logs[0] || null;
    if (defaultLog) {
      loadFollowUpLogIntoDraft(defaultLog);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEnrollment?.id, selectedLogs]);

  useEffect(() => {
    if (!selectedEnrollment) return;
    if (selectedDossier) {
      setLedgerStatusDraft(selectedDossier.payment_ledger_status);
      setAgreedFeeDraft(String(selectedDossier.agreed_fee ?? 0));
      setPaidAmountDraft(String(selectedDossier.paid_amount ?? 0));
      setCurrencyDraft(selectedDossier.currency || 'EGP');
      setPaymentNotesDraft(selectedDossier.payment_notes || '');
      setPrivateAcademicNotesDraft(selectedDossier.private_academic_notes || '');
      setNextFocusDraft(selectedDossier.next_focus_topic || '');
    } else {
      setLedgerStatusDraft(
        selectedEnrollment.payment_status === 'approved' ? 'paid' : 'unpaid'
      );
      setAgreedFeeDraft('0');
      setPaidAmountDraft('0');
      setCurrencyDraft('EGP');
      setPaymentNotesDraft('');
      setPrivateAcademicNotesDraft('');
      setNextFocusDraft('');
    }
  }, [selectedEnrollment?.id, selectedDossier]);

  const resetFollowUpDrafts = (nextId: string) => {
    setTargetLogId(nextId);
    setLessonSummaryDraft('');
    setStudentRatingDraft(5);
    setTeacherFeedbackDraft('');
    setHomeworkTitleDraft('');
    setHomeworkInstructionsDraft('');
    setHomeworkDueDateDraft('');
    setHomeworkAttachmentDraft(null);
    setClearHomeworkAttachment(false);
  };

  const loadFollowUpLogIntoDraft = (log: LessonAttendanceLog) => {
    setTargetLogId(log.id);
    setLessonSummaryDraft(log.lesson_summary || '');
    setStudentRatingDraft(log.student_rating || 5);
    setTeacherFeedbackDraft(log.teacher_feedback || '');
    setHomeworkTitleDraft(log.homework_title || '');
    setHomeworkInstructionsDraft(log.homework_instructions || '');
    setHomeworkDueDateDraft(
      log.homework_due_at ? dateToDateInputValue(log.homework_due_at) : ''
    );
    setHomeworkAttachmentDraft(
      log.homework_attachment_url
        ? {
            url: log.homework_attachment_url,
            name: log.homework_attachment_name || 'homework',
            contentType: log.homework_attachment_type || 'application/octet-stream',
          }
        : null
    );
    setClearHomeworkAttachment(false);
  };

  if (providerEnrollments.length === 0) {
    return null;
  }

  const showSuccess = (msg: string) => {
    setActionSuccess(msg);
    window.setTimeout(() => {
      setActionSuccess((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const handleSavePackage = async () => {
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction('package');
    try {
      await updateEnrollmentPackageTotal({
        enrollment: selectedEnrollment,
        providerUid: profile.uid,
        packageTotalSessions: packageTotalDraft,
      });
      showSuccess(t('packageTotalUpdatedSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordManualAttendance = async (attendance: LessonAttendanceValue) => {
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction(`manual_${attendance}`);
    try {
      await recordManualSessionAttendance({
        enrollment: selectedEnrollment,
        provider: profile,
        attendance,
        currentLogs: selectedLogs,
      });
      showSuccess(t('manualSessionRecordedSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleLogAttendance = async (
    log: LessonAttendanceLog,
    nextStatus: LessonAttendanceValue
  ) => {
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction(`log_${log.id}`);
    try {
      await updateLessonLogAttendance({
        enrollment: selectedEnrollment,
        providerUid: profile.uid,
        log,
        attendance: nextStatus,
        currentLogs: selectedLogs,
      });
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveLink = async () => {
    if (!selectedEnrollment || !meetingLinkDraft.trim() || busyAction) return;
    setActionError('');
    setBusyAction('link');
    try {
      await saveEncryptedMeetingLink(selectedEnrollment, meetingLinkDraft.trim(), {
        sender: profile,
        lang,
      });
      setMeetingLinkDraft('');
      showSuccess(t('linkUploadedSentMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectHwFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedEnrollment) return;
    setActionError('');
    setUploadingHwFile(true);
    setHwUploadProgress(0);
    try {
      const uploaded = await uploadAttachmentToStorage('homework_files', profile.uid, file, {
        allowedUserId: selectedEnrollment.student_id,
        onProgress: (pct) => setHwUploadProgress(pct),
      });
      setHomeworkAttachmentDraft({
        url: uploaded.url,
        name: uploaded.name,
        contentType: uploaded.contentType,
      });
      setClearHomeworkAttachment(false);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setUploadingHwFile(false);
      setHwUploadProgress(null);
    }
  };

  const handleSaveFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction || uploadingHwFile) return;

    if (
      !lessonSummaryDraft.trim() &&
      !homeworkTitleDraft.trim() &&
      !teacherFeedbackDraft.trim()
    ) {
      setActionError(t('followupRequiredFieldsError'));
      return;
    }

    setActionError('');
    setBusyAction('followup');
    try {
      const existingTarget =
        targetLogId !== '__new__'
          ? selectedLogs.find((l) => l.id === targetLogId) ?? null
          : null;
      const dueDate = homeworkDueDateDraft
        ? new Date(`${homeworkDueDateDraft}T23:59:00`)
        : null;

      const savedId = await saveLessonFollowUp({
        enrollment: selectedEnrollment,
        provider: profile,
        targetLog: existingTarget,
        currentLogs: selectedLogs,
        lessonSummary: lessonSummaryDraft,
        studentRating: studentRatingDraft,
        teacherFeedback: teacherFeedbackDraft,
        homeworkTitle: homeworkTitleDraft,
        homeworkInstructions: homeworkInstructionsDraft,
        homeworkDueAt: dueDate,
        homeworkAttachment: homeworkAttachmentDraft,
        clearHomeworkAttachment,
        notifyStudent: true,
      });
      setTargetLogId(savedId);
      showSuccess(t('followupSavedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePrivateDossier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction('dossier');
    try {
      await saveTeacherStudentDossier({
        enrollment: selectedEnrollment,
        providerUid: profile.uid,
        paymentLedgerStatus: ledgerStatusDraft,
        agreedFee: Number(agreedFeeDraft) || 0,
        paidAmount: Number(paidAmountDraft) || 0,
        currency: currencyDraft,
        paymentNotes: paymentNotesDraft,
        privateAcademicNotes: privateAcademicNotesDraft,
        nextFocusTopic: nextFocusDraft,
      });
      const freshDossier = await fetchTeacherStudentDossier(selectedEnrollment.id).catch(
        () => null
      );
      if (freshDossier) {
        setDossiersByEnrollment((prev) => ({
          ...prev,
          [selectedEnrollment.id]: freshDossier,
        }));
      }
      showSuccess(t('dossierSavedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadAttachment = async (
    logId: string,
    url: string,
    fileName?: string
  ) => {
    setActionError('');
    setDownloadingHwId(logId);
    try {
      await downloadAttachment(url, fileName || 'homework');
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('downloadHomeworkFileError')
      );
    } finally {
      setDownloadingHwId((prev) => (prev === logId ? null : prev));
    }
  };

  const balancePreview = computePaymentBalance(
    Number(agreedFeeDraft) || 0,
    Number(paidAmountDraft) || 0
  );

  const selectedStats = selectedEnrollment
    ? computePackageStats(selectedEnrollment, selectedLogs)
    : null;

  const filterChips: Array<{ key: TeacherDashboardFilter; label: string }> = [
    { key: 'all', label: t('filterAll') },
    { key: 'consecutive_absences', label: t('filterConsecutiveAbsences') },
    { key: 'renewal_alerts', label: t('filterRenewalAlerts') },
    { key: 'needs_followup', label: t('filterNeedsFollowup') },
    { key: 'low_package', label: t('filterLowPackage') },
    { key: 'payment_due', label: t('filterPaymentDue') },
    { key: 'pending_approval', label: t('filterPendingApproval') },
  ];

  return (
    <section
      aria-label={t('teacherDashTitle')}
      className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 min-w-0"
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              {t('teacherDashTitle')}
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {t('teacherDashSubtitle')}
          </p>
        </div>
      </div>

      {/* 4 Compact KPI Metrics (Single elevation, tabular-nums, hairline grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiActiveStudents')}</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
            {metrics.activeStudentsCount}
          </p>
        </div>
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiRemainingSessions')}</p>
          <p className="text-xl font-bold text-teal-700 tabular-nums mt-0.5">
            {metrics.totalRemainingSessions}
          </p>
        </div>
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiPendingFollowups')}</p>
          <p
            className={`text-xl font-bold tabular-nums mt-0.5 ${
              metrics.pendingFollowupsCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {metrics.pendingFollowupsCount}
          </p>
        </div>
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiPaymentsDue')}</p>
          <p
            className={`text-xl font-bold tabular-nums mt-0.5 ${
              metrics.unpaidOrPartialCount > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {metrics.unpaidOrPartialCount}
          </p>
        </div>
      </div>

      {/* Continuity & Package Renewal Alerts Banner */}
      {(metrics.consecutiveAbsencesCount > 0 || metrics.renewalAlertsCount > 0) && (
        <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{t('continuityAlertsBannerTitle')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {metrics.consecutiveAbsencesCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterKey('consecutive_absences')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 border border-rose-200 text-rose-900 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>{t('filterConsecutiveAbsences')}</span>
                <span className="tabular-nums">({metrics.consecutiveAbsencesCount})</span>
              </button>
            )}
            {metrics.renewalAlertsCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterKey('renewal_alerts')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t('filterRenewalAlerts')}</span>
                <span className="tabular-nums">({metrics.renewalAlertsCount})</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Search & Quick Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('searchStudentsPlaceholder')}
            className="w-full ps-9 pe-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {filterChips.map((chip) => {
            const active = filterKey === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilterKey(chip.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                  active
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span className="break-words">{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Master-Detail Two-Zone Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Roster: Students & Packages */}
        <div className="lg:col-span-5 border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden bg-white">
          {filteredEnrollments.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {t('noFilterMatchesMsg')}
            </div>
          ) : (
            filteredEnrollments.map((enr) => {
              const isSelected = selectedEnrollment?.id === enr.id;
              const logs = logsByEnrollment[enr.id];
              const dossier = dossiersByEnrollment[enr.id];
              const stats = computePackageStats(enr, logs);
              const alertInfo = getEnrollmentContinuityAlert(enr, logs);

              const ledgerLabel =
                enr.payment_status === 'pending_approval'
                  ? t('paymentStatusPending')
                  : dossier?.payment_ledger_status === 'partial'
                  ? t('billingPartial')
                  : dossier?.payment_ledger_status === 'unpaid'
                  ? t('billingUnpaid')
                  : t('billingPaid');

              return (
                <div
                  key={enr.id}
                  onClick={() => setSelectedEnrollmentId(enr.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedEnrollmentId(enr.id);
                    }
                  }}
                  className={`p-3.5 transition-colors cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-teal-50/70'
                      : 'bg-white hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p dir="auto" className="text-sm font-bold text-slate-900 truncate">
                          {enr.student_name}
                        </p>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            isTrialEnrollment(enr)
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-teal-50 border border-teal-200 text-teal-800'
                          }`}
                        >
                          {isTrialEnrollment(enr) ? t('trialSessionTag') : t('enrolledPackageTag')}
                        </span>
                      </div>
                      <p dir="auto" className="text-xs text-slate-500 truncate">
                        {enr.listing_title}
                      </p>
                      {(alertInfo.hasConsecutiveAbsences ||
                        alertInfo.hasPendingRenewalRequest ||
                        alertInfo.isOverdueForRenewal ||
                        (!isTrialEnrollment(enr) &&
                          !stats.isExhausted &&
                          (stats.remainingSessions === 1 || stats.remainingSessions === 2))) && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          {!isTrialEnrollment(enr) &&
                            !stats.isExhausted &&
                            (stats.remainingSessions === 1 || stats.remainingSessions === 2) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-bold tabular-nums">
                                {t('renewalReminderOneTwoBadge')} ({stats.remainingSessions})
                              </span>
                            )}
                          {alertInfo.hasConsecutiveAbsences && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 text-[10px] font-bold">
                              {t('consecutiveAbsencesBadge')}
                            </span>
                          )}
                          {alertInfo.hasPendingRenewalRequest ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 text-[10px] font-bold">
                              {t('studentRequestedRenewalBadge')}
                            </span>
                          ) : alertInfo.isOverdueForRenewal ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                              {t('renewalAlertBadge')}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {resolveSessionLinkStatus(enr) === 'link_uploaded' ? (
                        <button
                          type="button"
                          disabled={joiningId === enr.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void onJoinEnrollment(enr);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <Video className="w-3 h-3" />
                          <span>{t('joinSessionBtn')}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold whitespace-nowrap">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{t('pendingLinkBadge')}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Package Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-600 font-medium">
                        {t('consumedLabel')}:{' '}
                        <strong className="text-slate-900 tabular-nums">
                          {stats.consumedSessions}/{stats.totalSessions}
                        </strong>
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          stats.isExhausted
                            ? 'text-rose-700'
                            : stats.isLowBalance
                            ? 'text-amber-700'
                            : 'text-teal-700'
                        }`}
                      >
                        {t('remainingLabel')}: {stats.remainingSessions}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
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
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 gap-2">
                    <span className="truncate">
                      {ledgerLabel}
                      {enr.last_attended_at
                        ? ` · ${formatDateTimeWithTimeZone(enr.last_attended_at, lang)}`
                        : ''}
                    </span>
                    <span className="tabular-nums shrink-0">
                      {enr.attendance_status === 'completed'
                        ? t('attendanceCompleted')
                        : enr.attendance_status === 'attended'
                        ? t('attendanceAttended')
                        : t('attendanceScheduled')}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Detail Workspace (3 Clean Tabs, Minimal Clicks) */}
        <div className="lg:col-span-7 border border-slate-200 rounded-xl bg-white overflow-hidden min-w-0">
          {selectedEnrollment && selectedStats ? (
            <>
              {/* Student Workspace Header */}
              <div className="p-4 sm:p-5 bg-slate-50/60 border-b border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 dir="auto" className="text-base font-bold text-slate-900 truncate">
                        {selectedEnrollment.student_name}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                          isTrialEnrollment(selectedEnrollment)
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-teal-50 border border-teal-200 text-teal-800'
                        }`}
                      >
                        {isTrialEnrollment(selectedEnrollment)
                          ? t('trialSessionTag')
                          : t('enrolledPackageTag')}
                      </span>
                      {!isTrialEnrollment(selectedEnrollment) &&
                        !selectedStats.isExhausted &&
                        (selectedStats.remainingSessions === 1 ||
                          selectedStats.remainingSessions === 2) && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-bold tabular-nums shrink-0">
                            {t('renewalReminderOneTwoBadge')} ({selectedStats.remainingSessions})
                          </span>
                        )}
                    </div>
                    <p dir="auto" className="text-xs text-slate-600 truncate">
                      {selectedEnrollment.listing_title} ·{' '}
                      <span className="tabular-nums">
                        {formatDateTimeWithTimeZone(selectedEnrollment.scheduled_time, lang)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setProgressCardTarget({
                          enrollment: selectedEnrollment,
                          logs: selectedLogs,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t('openProgressCardBtn')}</span>
                    </button>
                    {selectedEnrollment.payment_status === 'pending_approval' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setActionError('');
                          setBusyAction('approve');
                          try {
                            await approveEnrollmentPayment(selectedEnrollment);
                            showSuccess(t('studentReceiptApprovedSuccess'));
                          } catch (err) {
                            setActionError(formatFirestoreUiError(err, lang));
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {t('approvePaymentBtn')}
                      </button>
                    )}

                    {selectedEnrollment.payment_receipt_url && onPreviewReceipt && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewReceipt(
                            selectedEnrollment.payment_receipt_url!,
                            `${selectedEnrollment.student_name} — ${selectedEnrollment.listing_title}`
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        {t('viewImageBtn')}
                      </button>
                    )}

                    {selectedEnrollment.has_meeting_link && (
                      <button
                        type="button"
                        disabled={joiningId === selectedEnrollment.id}
                        onClick={() => void onJoinEnrollment(selectedEnrollment)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{t('joinMeetingBlueBtn')}</span>
                      </button>
                    )}

                    {selectedEnrollment.attendance_status !== 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('attendance');
                            setScheduleEditorOpen((v) => !v);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-teal-600 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{t('editScheduleBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={async () => {
                            setActionError('');
                            setBusyAction('alert');
                            try {
                              await sendEnrollmentAlertNow({
                                enrollment: selectedEnrollment,
                                sender: profile,
                                lang,
                              });
                              showSuccess(t('alertSentSuccessMsg'));
                            } catch (err) {
                              setActionError(formatFirestoreUiError(err, lang));
                            } finally {
                              setBusyAction(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>{t('sendAlertNowBtn')}</span>
                        </button>

                        {selectedEnrollment.payment_status === 'approved' && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={async () => {
                              setActionError('');
                              setBusyAction('complete');
                              try {
                                await markEnrollmentCompleted(selectedEnrollment);
                                showSuccess(t('courseMarkedCompletedSuccess'));
                              } catch (err) {
                                setActionError(formatFirestoreUiError(err, lang));
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {t('markCompletedBtn')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Parent Link Code Generator for this Student */}
                <ParentLinkCodeGeneratorCard
                  studentUid={selectedEnrollment.student_id}
                  studentName={selectedEnrollment.student_name}
                  enrollment={selectedEnrollment}
                  enrollmentIds={enrollments
                    .filter((e) => e.student_id === selectedEnrollment.student_id && !e.is_deleted)
                    .map((e) => e.id)}
                  compact
                />

                {/* Tab Navigation */}
                <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('attendance')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      activeTab === 'attendance'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{t('tabAttendancePackage')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('followup')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      activeTab === 'followup'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{t('tabLessonFollowup')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('dossier')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      activeTab === 'dossier'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>{t('tabPaymentPrivateNotes')}</span>
                  </button>
                </div>
              </div>

              {/* TAB 1: Attendance, Package Counter & Encrypted Video Link */}
              {activeTab === 'attendance' && (
                <div className="p-4 sm:p-5 space-y-5">
                  {/* Inline Schedule & Alerts Editor */}
                  {scheduleEditorOpen && selectedEnrollment.attendance_status !== 'completed' && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            {t('sessionDateRequiredLabel')}
                          </label>
                          <input
                            type="date"
                            value={scheduleDateDraft}
                            onChange={(e) => setScheduleDateDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            {t('sessionTimeLabel')}
                          </label>
                          <input
                            type="time"
                            value={scheduleTimeDraft}
                            onChange={(e) => setScheduleTimeDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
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
                            value={scheduleDurationDraft}
                            onChange={(e) => setScheduleDurationDraft(Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={scheduleAlertsDraft}
                            onChange={(e) => setScheduleAlertsDraft(e.target.checked)}
                            className="accent-teal-700"
                          />
                          <span>{t('alertsEnabledLabel')}</span>
                        </label>
                        {scheduleAlertsDraft && (
                          <select
                            value={scheduleLeadDraft}
                            onChange={(e) => setScheduleLeadDraft(Number(e.target.value))}
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            {[0, 15, 30, 60, 1440].map((mins) => (
                              <option key={mins} value={mins}>
                                {formatReminderLeadTime(mins, lang)}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={async () => {
                            const nextDate = combineDateAndTime(scheduleDateDraft, scheduleTimeDraft);
                            if (!nextDate) {
                              setActionError(t('invalidScheduleStartOrTimeError'));
                              return;
                            }
                            setActionError('');
                            setBusyAction('schedule');
                            try {
                              await updateClassEnrollmentSchedule({
                                enrollment: selectedEnrollment,
                                provider: profile,
                                scheduled_time: nextDate,
                                duration_minutes: scheduleDurationDraft,
                                alerts_enabled: scheduleAlertsDraft,
                                reminder_minutes_before: scheduleLeadDraft,
                                notifyStudent: true,
                              });
                              setScheduleEditorOpen(false);
                              showSuccess(t('sessionScheduleAlertsUpdatedSuccess'));
                            } catch (err) {
                              setActionError(formatFirestoreUiError(err, lang));
                            } finally {
                              setBusyAction(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === 'schedule' ? '...' : t('saveChangesBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduleEditorOpen(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          {t('closeBtn')}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Package Summary + Quick Editor */}
                  <div className="grid grid-cols-3 gap-3 text-center border border-slate-200 rounded-xl p-3.5 bg-slate-50/50">
                    <div>
                      <span className="block text-[11px] text-slate-500">
                        {t('consumedLabel')}
                      </span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">
                        {selectedStats.consumedSessions}
                      </span>
                    </div>
                    <div className="border-x border-slate-200">
                      <span className="block text-[11px] text-slate-500">
                        {t('remainingLabel')}
                      </span>
                      <span
                        className={`text-lg font-bold tabular-nums ${
                          selectedStats.isExhausted
                            ? 'text-rose-700'
                            : selectedStats.isLowBalance
                            ? 'text-amber-700'
                            : 'text-teal-700'
                        }`}
                      >
                        {selectedStats.remainingSessions}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">
                        {t('totalSessionsLabel')}
                      </span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">
                        {selectedStats.totalSessions}
                      </span>
                    </div>
                  </div>

                  {/* Package Edit + Manual Attendance Controls */}
                  {selectedEnrollment.attendance_status !== 'completed' && (
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-slate-100">
                      <div className="flex items-end gap-2">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            {t('totalSessionsLabel')}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={packageTotalDraft}
                            onChange={(e) => setPackageTotalDraft(Number(e.target.value))}
                            className="w-24 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white tabular-nums"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleSavePackage()}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === 'package' ? '...' : t('updatePackageBtn')}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            busyAction !== null ||
                            selectedEnrollment.payment_status !== 'approved'
                          }
                          onClick={() => void handleRecordManualAttendance('present')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>{t('recordManualPresentBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={
                            busyAction !== null ||
                            selectedEnrollment.payment_status !== 'approved'
                          }
                          onClick={() => void handleRecordManualAttendance('absent')}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {t('recordManualAbsentBtn')}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Recurring Weekly Schedule, Conflict Detection & Single-Session Postpone */}
                  <WeeklySchedulePlannerCard
                    enrollment={selectedEnrollment}
                    allEnrollments={providerEnrollments}
                    actorProfile={profile}
                    canEditWeeklyConfig={selectedEnrollment.attendance_status !== 'completed'}
                    canPostponeSession={selectedEnrollment.attendance_status !== 'completed'}
                    canUploadLink={selectedEnrollment.attendance_status !== 'completed'}
                    canMarkCompleted={selectedEnrollment.attendance_status !== 'completed'}
                    onJoinEnrollment={() => void onJoinEnrollment(selectedEnrollment)}
                    joining={joiningId === selectedEnrollment.id}
                    onUpdated={showSuccess}
                    onError={setActionError}
                  />

                  {/* Quick Encrypted Meeting Link Input */}
                  {selectedEnrollment.attendance_status !== 'completed' && (
                    <div className="space-y-2 pb-4 border-b border-slate-100">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-slate-800">
                          {t('saveAndSendLinkBtn')}
                        </label>
                        {resolveSessionLinkStatus(selectedEnrollment) === 'link_uploaded' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>
                              {t('linkUploadedBadge')}
                              {selectedEnrollment.link_uploaded_at
                                ? ` · ${formatDateTimeWithTimeZone(
                                    selectedEnrollment.link_uploaded_at,
                                    lang
                                  )}`
                                : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{t('pendingLinkBadge')}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <SafeInput
                          type="url"
                          value={meetingLinkDraft}
                          onValueChange={setMeetingLinkDraft}
                          placeholder={t('sessionLinkInputPlaceholder')}
                          className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                        <button
                          type="button"
                          disabled={busyAction !== null || !meetingLinkDraft.trim()}
                          onClick={() => void handleSaveLink()}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{busyAction === 'link' ? '...' : t('saveAndSendLinkBtn')}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">{t('autoAttendanceNote')}</p>
                    </div>
                  )}

                  {/* Attendance History */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-900">
                        {t('attendanceLogTitle')}
                      </h4>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {selectedLogs.length}
                      </span>
                    </div>

                    {selectedLogs.length === 0 ? (
                      <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                        {t('noLessonLogsYet')}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {selectedLogs.map((log) => (
                          <div
                            key={log.id}
                            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 font-semibold text-slate-900">
                                <span className="tabular-nums">
                                  {t('sessionNumberPrefix')}
                                  {log.session_number}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="text-slate-600 font-normal">
                                  {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                                {log.source === 'auto_join' ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold tabular-nums">
                                    {t('joinedAutoBadgePrefix')}{' '}
                                    {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                  </span>
                                ) : (
                                  <span>{t('sourceManualTeacher')}</span>
                                )}
                                {log.is_substitute && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold">
                                    {t('substituteSavedMark')}
                                  </span>
                                )}
                                {hasLessonFollowUpContent(log)
                                  ? ` · ${log.homework_title || log.lesson_summary?.slice(0, 40) || ''}`
                                  : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <select
                                value={log.attendance}
                                disabled={busyAction !== null}
                                onChange={(e) =>
                                  void handleToggleLogAttendance(
                                    log,
                                    e.target.value as LessonAttendanceValue
                                  )
                                }
                                className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 font-semibold text-slate-800"
                              >
                                <option value="present">{t('statusPresent')}</option>
                                <option value="absent">{t('statusAbsent')}</option>
                                <option value="excused">{t('statusExcused')}</option>
                              </select>

                              <button
                                type="button"
                                onClick={() => {
                                  loadFollowUpLogIntoDraft(log);
                                  setActiveTab('followup');
                                }}
                                className="px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              >
                                {t('logFollowupShortcutBtn')}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: Post-Lesson Follow-up, Evaluation & Homework */}
              {activeTab === 'followup' && (
                <div className="p-4 sm:p-5 space-y-5">
                  <form onSubmit={(e) => void handleSaveFollowUp(e)} className="space-y-4">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-slate-800">
                        {t('lessonTargetSelectLabel')}
                      </label>
                      <select
                        value={targetLogId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__new__') {
                            resetFollowUpDrafts('__new__');
                          } else {
                            const found = selectedLogs.find((l) => l.id === val);
                            if (found) loadFollowUpLogIntoDraft(found);
                          }
                        }}
                        className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-slate-50"
                      >
                        {selectedLogs.map((log) => (
                          <option key={log.id} value={log.id}>
                            {t('sessionNumberPrefix')}
                            {log.session_number} — {formatDateTimeWithTimeZone(log.joined_at, lang)} (
                            {log.attendance === 'present'
                              ? t('statusPresent')
                              : log.attendance === 'absent'
                              ? t('statusAbsent')
                              : t('statusExcused')}
                            )
                          </option>
                        ))}
                        <option value="__new__">{t('newFollowupSessionOption')}</option>
                      </select>
                    </div>

                    {/* One-Click Quick Evaluation Presets */}
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                        <Zap className="w-3.5 h-3.5 text-teal-700" />
                        <span>{t('quickEvaluationPresetsLabel')}</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {POST_LESSON_QUICK_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setStudentRatingDraft(preset.rating);
                              setLessonSummaryDraft(t(preset.summaryKey));
                              setTeacherFeedbackDraft(t(preset.feedbackKey));
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <Star className="w-3 h-3 text-amber-500" fill="currentColor" />
                            <span>{t(preset.labelKey)}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-slate-800">
                        {t('lessonSummaryLabel')}
                      </label>
                      <SafeTextarea
                        rows={3}
                        value={lessonSummaryDraft}
                        onValueChange={setLessonSummaryDraft}
                        placeholder={t('lessonSummaryPlaceholder')}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                      />
                    </div>

                    {/* Star Evaluation + Feedback */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                      <div className="sm:col-span-5 space-y-1.5">
                        <label className="block text-xs font-semibold text-slate-800">
                          {t('studentRatingLabel')}
                        </label>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((starVal) => (
                            <button
                              key={starVal}
                              type="button"
                              onClick={() => setStudentRatingDraft(starVal)}
                              aria-label={`${starVal} / 5`}
                              className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                                starVal <= studentRatingDraft
                                  ? 'bg-amber-50 border-amber-300 text-amber-500'
                                  : 'bg-white border-slate-200 text-slate-300 hover:text-amber-400'
                              }`}
                            >
                              <Star
                                className="w-4 h-4"
                                fill={starVal <= studentRatingDraft ? 'currentColor' : 'none'}
                              />
                            </button>
                          ))}
                          <span className="text-xs font-bold text-slate-700 ms-1.5 tabular-nums">
                            {studentRatingDraft}/5
                          </span>
                        </div>
                      </div>

                      <div className="sm:col-span-7 space-y-1">
                        <label className="block text-xs font-semibold text-slate-800">
                          {t('teacherFeedbackLabel')}
                        </label>
                        <SafeInput
                          type="text"
                          value={teacherFeedbackDraft}
                          onValueChange={setTeacherFeedbackDraft}
                          placeholder={t('teacherFeedbackPlaceholder')}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    </div>

                    {/* Homework Section */}
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2 space-y-1">
                          <label className="block text-xs font-semibold text-slate-800">
                            {t('homeworkTitleLabel')}
                          </label>
                          <SafeInput
                            type="text"
                            value={homeworkTitleDraft}
                            onValueChange={setHomeworkTitleDraft}
                            placeholder={t('homeworkTitlePlaceholder')}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-xs font-semibold text-slate-800">
                            {t('homeworkDueDateLabel')}
                          </label>
                          <input
                            type="date"
                            value={homeworkDueDateDraft}
                            onChange={(e) => setHomeworkDueDateDraft(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-800">
                          {t('homeworkInstructionsLabel')}
                        </label>
                        <SafeTextarea
                          rows={2}
                          value={homeworkInstructionsDraft}
                          onValueChange={setHomeworkInstructionsDraft}
                          placeholder={t('homeworkInstructionsPlaceholder')}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            ref={hwFileInputRef}
                            type="file"
                            className="hidden"
                            onChange={(e) => void handleSelectHwFile(e)}
                          />
                          <button
                            type="button"
                            disabled={uploadingHwFile}
                            onClick={() => hwFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                          >
                            {uploadingHwFile ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Paperclip className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {uploadingHwFile && hwUploadProgress !== null
                                ? `${hwUploadProgress}%`
                                : t('attachHomeworkBtn')}
                            </span>
                          </button>

                          {homeworkAttachmentDraft && (
                            <div className="inline-flex items-center gap-1.5 text-xs text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-lg max-w-[220px]">
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{homeworkAttachmentDraft.name}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setHomeworkAttachmentDraft(null);
                                  setClearHomeworkAttachment(true);
                                }}
                                aria-label={t('removeAttachmentBtn')}
                                className="text-slate-500 hover:text-red-600 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          type="submit"
                          disabled={
                            busyAction !== null ||
                            uploadingHwFile ||
                            selectedEnrollment.payment_status !== 'approved'
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {busyAction === 'followup' ? '...' : t('saveAndShareFollowupBtn')}
                          </span>
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* Previous Shared Lesson Follow-ups & Homework Grading */}
                  {selectedLogs.some(
                    (l) =>
                      hasLessonFollowUpContent(l) ||
                      Boolean(l.homework_submitted_at || l.homework_graded_at)
                  ) && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <h4 className="text-xs font-bold text-slate-900">
                        {t('studentFollowupHeading')}
                      </h4>
                      <div className="space-y-2">
                        {selectedLogs
                          .filter(
                            (l) =>
                              hasLessonFollowUpContent(l) ||
                              Boolean(l.homework_submitted_at || l.homework_graded_at)
                          )
                          .map((log) => (
                          <div
                            key={log.id}
                            className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900 tabular-nums">
                                {t('sessionNumberPrefix')}
                                {log.session_number} · {formatDateTimeWithTimeZone(log.joined_at, lang)}
                              </span>
                              <div className="flex items-center gap-2">
                                {typeof log.student_rating === 'number' && (
                                  <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold tabular-nums">
                                    <Star className="w-3.5 h-3.5" fill="currentColor" />
                                    {log.student_rating}/5
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => loadFollowUpLogIntoDraft(log)}
                                  className="text-teal-700 font-semibold hover:underline cursor-pointer"
                                >
                                  {t('editBtn')}
                                </button>
                              </div>
                            </div>
                            {log.lesson_summary && (
                              <p dir="auto" className="text-slate-700 break-words">
                                {log.lesson_summary}
                              </p>
                            )}
                            {(log.homework_title ||
                              log.homework_instructions ||
                              log.homework_attachment_url) && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                                <span dir="auto" className="font-semibold text-slate-800">
                                  {t('homeworkTitleLabel')}:{' '}
                                  {log.homework_title || t('attachHomeworkBtn')}
                                  {log.homework_due_at
                                    ? ` · ${t('dueLabel')}: ${dateToDateInputValue(
                                        log.homework_due_at
                                      )}`
                                    : ''}
                                </span>
                                {log.homework_attachment_url && (
                                  <button
                                    type="button"
                                    disabled={downloadingHwId === log.id}
                                    onClick={() =>
                                      void handleDownloadAttachment(
                                        log.id,
                                        log.homework_attachment_url!,
                                        log.homework_attachment_name
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-teal-700 font-semibold hover:underline cursor-pointer"
                                  >
                                    {downloadingHwId === log.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Download className="w-3 h-3" />
                                    )}
                                    <span>
                                      {log.homework_attachment_name || t('downloadHomeworkBtn')}
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}

                            <HomeworkGradingBox
                              enrollment={selectedEnrollment}
                              log={log}
                              grader={profile}
                              canGrade={true}
                              onGraded={showSuccess}
                              onError={setActionError}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Payment Ledger & Teacher-Only Private Academic Notes */}
              {activeTab === 'dossier' && (
                <form
                  onSubmit={(e) => void handleSavePrivateDossier(e)}
                  className="p-4 sm:p-5 space-y-4"
                >
                  <div className="p-3 rounded-xl bg-slate-900 text-slate-100 text-xs flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('privateDossierBanner')}</span>
                  </div>

                  {/* Billing Status & Amounts */}
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-slate-800">
                      {t('billingStatusLabel')}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { value: 'paid', label: t('billingPaid') },
                          { value: 'partial', label: t('billingPartial') },
                          { value: 'unpaid', label: t('billingUnpaid') },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setLedgerStatusDraft(opt.value)}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                            ledgerStatusDraft === opt.value
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          {t('agreedFeeLabel')}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={agreedFeeDraft}
                          onChange={(e) => setAgreedFeeDraft(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          {t('paidAmountLedgerLabel')}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={paidAmountDraft}
                          onChange={(e) => setPaidAmountDraft(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          {t('currencyLabel')}
                        </label>
                        <input
                          type="text"
                          maxLength={16}
                          value={currencyDraft}
                          onChange={(e) => setCurrencyDraft(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="font-semibold text-slate-700">
                        {t('balanceDueLabel')}
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {balancePreview.balanceDue} {currencyDraft || 'EGP'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-800">
                      {t('paymentNotesLabel')}
                    </label>
                    <SafeInput
                      type="text"
                      value={paymentNotesDraft}
                      onValueChange={setPaymentNotesDraft}
                      placeholder={t('paymentNotesPlaceholder')}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-800">
                      {t('nextFocusTopicLabel')}
                    </label>
                    <SafeInput
                      type="text"
                      value={nextFocusDraft}
                      onValueChange={setNextFocusDraft}
                      placeholder={t('nextFocusTopicPlaceholder')}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                      <span>{t('privateAcademicNotesLabel')}</span>
                    </label>
                    <SafeTextarea
                      rows={4}
                      value={privateAcademicNotesDraft}
                      onValueChange={setPrivateAcademicNotesDraft}
                      placeholder={t('privateAcademicNotesPlaceholder')}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={busyAction !== null}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'dossier' ? '...' : t('savePrivateDossierBtn')}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div className="p-8 text-center text-xs text-slate-500">
              {t('noFilterMatchesMsg')}
            </div>
          )}
        </div>
      </div>

      <StudentProgressCardModal
        open={Boolean(progressCardTarget)}
        onClose={() => setProgressCardTarget(null)}
        studentId={progressCardTarget?.enrollment.student_id || ''}
        studentName={progressCardTarget?.enrollment.student_name || ''}
        academyOrTeacherName={profile.full_name}
        courseTitle={progressCardTarget?.enrollment.listing_title}
        enrollment={progressCardTarget?.enrollment ?? null}
        lessonLogs={progressCardTarget?.logs ?? []}
      />
    </section>
  );
}
