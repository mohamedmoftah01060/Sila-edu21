import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileText,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { isTrialEnrollment } from '../lib/academyManagement';
import { computePackageStats, hasConsecutiveAbsences } from '../lib/classroomManagement';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import {
  computeParentStudentSummary,
  isValidSixDigitParentLinkCode,
  normalizeSixDigitParentLinkCode,
} from '../lib/parentStudentLink';
import { downloadAttachment } from '../lib/storageUpload';
import { dateToDateInputValue, formatDateTime, formatDateTimeWithTimeZone } from '../lib/utils';
import { getNextUpcomingScheduledSession } from '../lib/weeklySchedule';
import {
  fetchEnrollmentLessonLogs,
  redeemParentLinkCode,
  requestEnrollmentPackageRenewal,
  subscribeEnrollmentLessonLogs,
  unlinkParentStudent,
} from '../services/silaData';
import type {
  ClassEnrollment,
  LessonAttendanceLog,
  ParentStudentLink,
} from '../types/sila';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import { StudentProgressCardModal } from './StudentProgressCardModal';

type MonitorSubTab = 'overview' | 'attendance' | 'reports' | 'homework';

interface ParentStudentMonitorPanelProps {
  linkedStudents: ParentStudentLink[];
  linkedEnrollments: ClassEnrollment[];
}

export function ParentStudentMonitorPanel({
  linkedStudents,
  linkedEnrollments,
}: ParentStudentMonitorPanelProps) {
  const { lang, t } = useLanguage();
  const { profile } = useAuth();

  const [showLinkForm, setShowLinkForm] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const codeInputRef = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkSuccess, setLinkSuccess] = useState('');

  const [selectedStudentUid, setSelectedStudentUid] = useState<string>('');
  const [focusedEnrollmentId, setFocusedEnrollmentId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<MonitorSubTab>('overview');
  const [logsByEnrollment, setLogsByEnrollment] = useState<
    Record<string, LessonAttendanceLog[]>
  >({});
  const [downloadingLogId, setDownloadingLogId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [confirmUnlinkUid, setConfirmUnlinkUid] = useState<string | null>(null);
  const [unlinkingUid, setUnlinkingUid] = useState<string | null>(null);
  const [renewalOpenEnrollmentId, setRenewalOpenEnrollmentId] = useState<string | null>(null);
  const [renewalNoteInput, setRenewalNoteInput] = useState('');
  const [requestingRenewalId, setRequestingRenewalId] = useState<string | null>(null);
  const [renewalSuccessMsg, setRenewalSuccessMsg] = useState('');
  const [progressCardEnrollment, setProgressCardEnrollment] = useState<ClassEnrollment | null>(null);

  useEffect(() => {
    if (linkedStudents.length === 0) {
      setSelectedStudentUid('');
      return;
    }
    if (!selectedStudentUid || !linkedStudents.some((s) => s.student_uid === selectedStudentUid)) {
      setSelectedStudentUid(linkedStudents[0].student_uid);
    }
  }, [linkedStudents, selectedStudentUid]);

  const selectedStudent = useMemo(
    () => linkedStudents.find((s) => s.student_uid === selectedStudentUid) || null,
    [linkedStudents, selectedStudentUid]
  );

  const selectedEnrollments = useMemo(() => {
    if (!selectedStudentUid) return [];
    return linkedEnrollments.filter((e) => e.student_id === selectedStudentUid);
  }, [linkedEnrollments, selectedStudentUid]);

  useEffect(() => {
    setLogsByEnrollment({});
    setFocusedEnrollmentId('');
  }, [selectedStudentUid]);

  const activeFocusedEnrollmentId = useMemo(() => {
    if (selectedEnrollments.length === 0) return '';
    if (focusedEnrollmentId && selectedEnrollments.some((e) => e.id === focusedEnrollmentId)) {
      return focusedEnrollmentId;
    }
    if (activeTab !== 'overview') {
      return selectedEnrollments[0].id;
    }
    return '';
  }, [selectedEnrollments, focusedEnrollmentId, activeTab]);

  const { isBackgrounded } = useAppLifecycleState();

  // Bounded Step D: at most 1 lesson_logs listener for the single expanded/focused enrollment
  useEffect(() => {
    if (!activeFocusedEnrollmentId || isBackgrounded) return;
    return registerListener(
      { key: 'classroom:parent:lesson_logs', screen: 'classroom', essential: false },
      () =>
        subscribeEnrollmentLessonLogs(
          activeFocusedEnrollmentId,
          (items) => {
            setLogsByEnrollment((prev) => ({
              ...prev,
              [activeFocusedEnrollmentId]: items,
            }));
          },
          (err) => {
            console.warn('Parent lesson logs listener warning:', activeFocusedEnrollmentId, err);
          }
        )
    );
  }, [activeFocusedEnrollmentId, isBackgrounded]);

  const enrollmentsForSummary = useMemo(() => {
    if (activeTab === 'overview' || !activeFocusedEnrollmentId) {
      return selectedEnrollments;
    }
    return selectedEnrollments.filter((e) => e.id === activeFocusedEnrollmentId);
  }, [selectedEnrollments, activeFocusedEnrollmentId, activeTab]);

  const summary = useMemo(
    () => computeParentStudentSummary(enrollmentsForSummary, logsByEnrollment),
    [enrollmentsForSummary, logsByEnrollment]
  );

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || linking) return;
    setLinkError('');
    setLinkSuccess('');

    const raw = flushFieldValue(codeInputRef, codeInput);
    const normalized = normalizeSixDigitParentLinkCode(raw);
    if (!isValidSixDigitParentLinkCode(normalized)) {
      setLinkError(t('invalidOrExpiredCodeErr'));
      return;
    }

    setLinking(true);
    try {
      const link = await redeemParentLinkCode({
        rawCode: normalized,
        parentProfile: profile,
      });
      setCodeInput('');
      setShowLinkForm(false);
      setSelectedStudentUid(link.student_uid);
      setLinkSuccess(`${t('linkSuccessMsg')} (${link.student_name})`);
    } catch (err) {
      setLinkError(formatFirestoreUiError(err, lang));
    } finally {
      setLinking(false);
    }
  };

  const handleUnlinkStudent = async (studentUid: string) => {
    if (!profile || unlinkingUid) return;
    setLinkError('');
    setUnlinkingUid(studentUid);
    try {
      await unlinkParentStudent({
        parentUid: profile.uid,
        studentUid,
        enrollments: linkedEnrollments,
      });
      setConfirmUnlinkUid(null);
    } catch (err) {
      setLinkError(formatFirestoreUiError(err, lang));
    } finally {
      setUnlinkingUid(null);
    }
  };

  const handleDownloadHomework = async (
    logId: string,
    url: string,
    fileName?: string,
    sessionNum?: number
  ) => {
    setDownloadError('');
    setDownloadingLogId(logId);
    try {
      await downloadAttachment(url, fileName || `homework_session_${sessionNum || 1}`);
    } catch (err) {
      setDownloadError(
        err instanceof Error && err.message
          ? err.message
          : t('downloadHomeworkFileError')
      );
    } finally {
      setDownloadingLogId((prev) => (prev === logId ? null : prev));
    }
  };

  const handleRequestRenewal = async (e: React.FormEvent, enr: ClassEnrollment) => {
    e.preventDefault();
    if (!profile || requestingRenewalId) return;
    setDownloadError('');
    setRenewalSuccessMsg('');
    setRequestingRenewalId(enr.id);
    try {
      await requestEnrollmentPackageRenewal({
        enrollment: enr,
        requester: profile,
        note: renewalNoteInput,
      });
      setRenewalOpenEnrollmentId(null);
      setRenewalNoteInput('');
      setRenewalSuccessMsg(`${t('renewalRequestSentMsg')} (${enr.listing_title})`);
    } catch (err) {
      setDownloadError(formatFirestoreUiError(err, lang));
    } finally {
      setRequestingRenewalId(null);
    }
  };

  if (!profile) return null;

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
      {/* Header + "ربط طالب جديد" CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {t('parentMonitorTitle')}
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {t('parentMonitorSubtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setLinkError('');
            setLinkSuccess('');
            setShowLinkForm((v) => !v);
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>{t('linkNewStudentBtn')}</span>
        </button>
      </div>

      {/* Inline 6-digit Link Code Verification Form */}
      {(showLinkForm || linkedStudents.length === 0) && (
        <form
          onSubmit={(e) => void handleLinkSubmit(e)}
          className="p-4 rounded-xl border border-teal-200 bg-teal-50/35 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{t('enterSixDigitCodeLabel')}</span>
            </label>
            {linkedStudents.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLinkForm(false)}
                aria-label={t('closeBtn')}
                className="p-1 rounded-md text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <SafeInput
              ref={codeInputRef}
              type="text"
              inputMode="numeric"
              maxLength={12}
              dir="ltr"
              value={codeInput}
              onValueChange={(val) => setCodeInput(normalizeSixDigitParentLinkCode(val))}
              placeholder={t('sixDigitCodePlaceholder')}
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-base font-bold tracking-[0.22em] text-center sm:text-start tabular-nums focus:outline-none focus:border-teal-700"
            />
            <button
              type="submit"
              disabled={linking || normalizeSixDigitParentLinkCode(codeInput).length !== 6}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
            >
              {linking ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{t('verifyAndLinkBtn')}</span>
            </button>
          </div>
        </form>
      )}

      {linkError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span dir="auto" className="break-words">{linkError}</span>
        </div>
      )}

      {linkSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span dir="auto">{linkSuccess}</span>
        </div>
      )}

      {/* Empty State vs Linked Students Switcher & Monitor Workspace */}
      {linkedStudents.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center space-y-2">
          <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
            {t('noLinkedStudentsYet')}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Multi-Student Switcher */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">
                {t('linkedStudentsTitle')} ({linkedStudents.length})
              </span>
              {linkedStudents.length > 1 && (
                <span className="text-[11px] text-slate-500">{t('switchStudentHint')}</span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {linkedStudents.map((link) => {
                const isSelected = link.student_uid === selectedStudentUid;
                return (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => {
                      setSelectedStudentUid(link.student_uid);
                      setConfirmUnlinkUid(null);
                    }}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-teal-600'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span dir="auto">{link.student_name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Privacy Guarantee Strip */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-start sm:items-center gap-2 text-slate-700 min-w-0">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5 sm:mt-0" />
              <span className="leading-relaxed">{t('parentPrivacyBadge')}</span>
            </div>

            {selectedStudent && (
              confirmUnlinkUid === selectedStudent.student_uid ? (
                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                  <span className="text-[11px] font-semibold text-red-700">
                    {t('unlinkConfirmLabel')}
                  </span>
                  <button
                    type="button"
                    disabled={unlinkingUid === selectedStudent.student_uid}
                    onClick={() => void handleUnlinkStudent(selectedStudent.student_uid)}
                    className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {unlinkingUid === selectedStudent.student_uid ? '...' : t('unlinkBtn')}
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
                  onClick={() => setConfirmUnlinkUid(selectedStudent.student_uid)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-red-200 hover:text-red-700 text-slate-600 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer self-end sm:self-auto"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t('unlinkBtn')}</span>
                </button>
              )
            )}
          </div>

          {/* 4 Sub-Tabs: Packages & Overview | Attendance | Reports | Homework */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'overview', label: t('parentTabOverview'), icon: Layers },
                {
                  id: 'attendance',
                  label: `${t('parentTabAttendance')} (${summary.totalLoggedSessions})`,
                  icon: ClipboardCheck,
                },
                {
                  id: 'reports',
                  label: `${t('parentTabReports')} (${summary.reportsEntries.length})`,
                  icon: FileText,
                },
                {
                  id: 'homework',
                  label: `${t('parentTabHomework')} (${summary.homeworkEntries.length})`,
                  icon: BookOpen,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    activeTab === tab.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {downloadError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span dir="auto" className="break-words">{downloadError}</span>
            </div>
          )}

          {renewalSuccessMsg && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span dir="auto">{renewalSuccessMsg}</span>
            </div>
          )}

          {activeTab !== 'overview' && selectedEnrollments.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedEnrollments.map((enr) => {
                const isFocused = enr.id === activeFocusedEnrollmentId;
                return (
                  <button
                    key={enr.id}
                    type="button"
                    onClick={() => setFocusedEnrollmentId(enr.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      isFocused
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-teal-600'
                    }`}
                  >
                    <span dir="auto">{enr.listing_title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* TAB 1: Package Counter & Enrollments Overview */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Aggregate Package KPIs */}
              <div className="grid grid-cols-3 gap-3 text-center border border-slate-200 rounded-xl p-4 bg-slate-50/60">
                <div>
                  <span className="block text-[11px] text-slate-500">
                    {t('consumedLabel')}
                  </span>
                  <span className="text-xl font-bold text-slate-900 tabular-nums">
                    {summary.consumedPackageSessions}
                  </span>
                </div>
                <div className="border-x border-slate-200">
                  <span className="block text-[11px] text-slate-500">
                    {t('totalSessionsLabel')}
                  </span>
                  <span className="text-xl font-bold text-slate-900 tabular-nums">
                    {summary.totalPackageSessions}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">
                    {t('remainingLabel')}
                  </span>
                  <span className="text-xl font-bold text-teal-700 tabular-nums">
                    {summary.remainingPackageSessions}
                  </span>
                </div>
              </div>

              {selectedEnrollments.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {t('noStudentCoursesYet')}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {selectedEnrollments.map((enr) => {
                    const enrLogs = logsByEnrollment[enr.id] || [];
                    const stats = computePackageStats(enr, enrLogs);
                    const isTrial = isTrialEnrollment(enr);
                    const showOneTwoRenewalBadge =
                      !isTrial &&
                      enr.payment_status === 'approved' &&
                      enr.attendance_status !== 'completed' &&
                      (stats.remainingSessions === 1 || stats.remainingSessions === 2);
                    const hasTwoAbsences =
                      enr.attendance_status !== 'completed' && hasConsecutiveAbsences(enrLogs);
                    const nextRecurring = getNextUpcomingScheduledSession(enr);
                    const displayDate = nextRecurring?.scheduled_at || enr.scheduled_time;
                    const canRequestRenewal =
                      enr.payment_status === 'approved' &&
                      enr.attendance_status !== 'completed' &&
                      (stats.isLowBalance || stats.isExhausted);
                    const teacherDisplay = enr.assigned_teacher_name
                      ? `${enr.provider_name} · ${enr.assigned_teacher_name}`
                      : enr.provider_name;
                    return (
                      <div
                        key={enr.id}
                        className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5 min-w-0"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <h3 dir="auto" className="text-sm font-bold text-slate-900 break-words">
                              {enr.listing_title}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                                  isTrial
                                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                                    : 'bg-teal-50 border-teal-200 text-teal-800'
                                }`}
                              >
                                {isTrial ? t('trialSessionTag') : t('enrolledPackageTag')}
                              </span>
                              {hasTwoAbsences && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[10px] font-bold">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>{t('consecutiveAbsencesBadge')}</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <p dir="auto" className="text-xs text-slate-600 truncate">
                            {t('teacherOrAcademyLabel')}: {teacherDisplay}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-slate-600">
                            {t('packageCounterLabel')}:{' '}
                            <strong className="text-slate-900 tabular-nums">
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

                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span>{formatDateTimeWithTimeZone(displayDate, lang)}</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            {nextRecurring?.status === 'postponed' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                {t('statusPostponedLabel')}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setFocusedEnrollmentId((prev) =>
                                  prev === enr.id ? '' : enr.id
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-800 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              <span>
                                {activeFocusedEnrollmentId === enr.id
                                  ? t('showLessBtn')
                                  : t('showMoreBtn')}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProgressCardEnrollment(enr);
                                if (!logsByEnrollment[enr.id]) {
                                  void fetchEnrollmentLessonLogs(enr.id)
                                    .then((items) => {
                                      setLogsByEnrollment((prev) => ({
                                        ...prev,
                                        [enr.id]: items,
                                      }));
                                    })
                                    .catch((err) => {
                                      console.warn('Parent progress card logs fetch warning:', enr.id, err);
                                    });
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-800 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              <FileText className="w-3 h-3 text-teal-700 shrink-0" />
                              <span>{t('openProgressCardBtn')}</span>
                            </button>
                          </div>
                        </div>

                        {activeFocusedEnrollmentId === enr.id && (
                          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-700">
                            {enrLogs.length === 0 ? (
                              <p className="text-slate-500">{t('noParentAttendanceYet')}</p>
                            ) : (
                              enrLogs.slice(0, 3).map((log) => (
                                <div
                                  key={log.id}
                                  className="flex items-center justify-between gap-2 bg-slate-50 rounded-lg px-2.5 py-1.5"
                                >
                                  <span className="font-semibold tabular-nums truncate">
                                    {t('sessionNumberPrefix')}
                                    {log.session_number} ·{' '}
                                    {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                  </span>
                                  <span
                                    className={`font-bold shrink-0 ${
                                      log.attendance === 'present'
                                        ? 'text-emerald-700'
                                        : log.attendance === 'absent'
                                        ? 'text-rose-700'
                                        : 'text-amber-700'
                                    }`}
                                  >
                                    {log.attendance === 'present'
                                      ? t('presentCountLabel')
                                      : log.attendance === 'absent'
                                      ? t('absentCountLabel')
                                      : t('excusedCountLabel')}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}

                        {(canRequestRenewal || enr.renewal_request_status === 'pending') && (
                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            {enr.renewal_request_status === 'pending' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                                <RefreshCw className="w-3 h-3" />
                                <span>{t('renewalRequestedPendingBadge')}</span>
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenewalOpenEnrollmentId((prev) =>
                                      prev === enr.id ? null : enr.id
                                    );
                                    setRenewalNoteInput('');
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>{t('requestPackageRenewalBtn')}</span>
                                </button>

                                {renewalOpenEnrollmentId === enr.id && (
                                  <form
                                    onSubmit={(e) => void handleRequestRenewal(e, enr)}
                                    className="p-2.5 rounded-lg bg-slate-50 border border-amber-200 space-y-2"
                                  >
                                    <SafeTextarea
                                      rows={2}
                                      value={renewalNoteInput}
                                      onValueChange={setRenewalNoteInput}
                                      placeholder={t('renewalRequestNotePlaceholder')}
                                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                                    />
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="submit"
                                        disabled={requestingRenewalId === enr.id}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        {requestingRenewalId === enr.id ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Send className="w-3 h-3" />
                                        )}
                                        <span>{t('confirmRenewalRequestBtn')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setRenewalOpenEnrollmentId(null)}
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold cursor-pointer"
                                      >
                                        {t('cancelBtn')}
                                      </button>
                                    </div>
                                  </form>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Chronological Attendance Log */}
          {activeTab === 'attendance' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center border border-slate-200 rounded-xl p-3 bg-slate-50/50 text-xs">
                <div>
                  <span className="block text-[11px] text-slate-500">{t('presentCountLabel')}</span>
                  <span className="text-lg font-bold text-emerald-700 tabular-nums">
                    {summary.presentCount}
                  </span>
                </div>
                <div className="border-x border-slate-200">
                  <span className="block text-[11px] text-slate-500">{t('absentCountLabel')}</span>
                  <span className="text-lg font-bold text-rose-700 tabular-nums">
                    {summary.absentCount}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">{t('excusedCountLabel')}</span>
                  <span className="text-lg font-bold text-amber-700 tabular-nums">
                    {summary.excusedCount}
                  </span>
                </div>
              </div>

              {summary.attendanceEntries.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {t('noParentAttendanceYet')}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {summary.attendanceEntries.map((entry) => (
                    <div
                      key={entry.logId}
                      className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span className="tabular-nums">
                            {t('sessionNumberPrefix')}
                            {entry.sessionNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span dir="auto" className="truncate">{entry.courseTitle}</span>
                        </div>
                        <p dir="auto" className="text-[11px] text-slate-500 truncate">
                          {entry.teacherOrAcademyName} ·{' '}
                          <span className="tabular-nums">
                            {formatDateTimeWithTimeZone(entry.joinedAt, lang)}
                          </span>
                        </p>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 font-bold shrink-0 ${
                          entry.attendance === 'present'
                            ? 'text-emerald-700'
                            : entry.attendance === 'absent'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {entry.attendance === 'present'
                            ? t('presentCountLabel')
                            : entry.attendance === 'absent'
                            ? t('absentCountLabel')
                            : t('excusedCountLabel')}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Lesson Reports & Evaluations (Strictly No Private Notes) */}
          {activeTab === 'reports' && (
            <div className="space-y-3">
              {summary.reportsEntries.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {t('noParentReportsYet')}
                </p>
              ) : (
                summary.reportsEntries.map((rep) => (
                  <div
                    key={rep.logId}
                    className="p-4 rounded-xl border border-slate-200 bg-white space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span className="tabular-nums">
                            {t('sessionNumberPrefix')}
                            {rep.sessionNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span dir="auto">{rep.courseTitle}</span>
                        </div>
                        <p dir="auto" className="text-[11px] text-slate-500">
                          {rep.teacherOrAcademyName} ·{' '}
                          <span className="tabular-nums">
                            {formatDateTimeWithTimeZone(rep.joinedAt, lang)}
                          </span>
                        </p>
                      </div>

                      {typeof rep.studentRating === 'number' && (
                        <span className="inline-flex items-center gap-1 text-amber-600 font-bold tabular-nums shrink-0">
                          <Star className="w-3.5 h-3.5" fill="currentColor" />
                          {rep.studentRating}/5
                        </span>
                      )}
                    </div>

                    {rep.lessonSummary && (
                      <div className="space-y-0.5">
                        <span className="text-[11px] font-semibold text-slate-500">
                          {t('lessonSummaryLabel')}:
                        </span>
                        <p dir="auto" className="text-slate-800 break-words leading-relaxed">
                          {rep.lessonSummary}
                        </p>
                      </div>
                    )}

                    {rep.teacherFeedback && (
                      <p dir="auto" className="text-[11px] text-slate-700 bg-slate-50 rounded-lg p-2.5">
                        {rep.teacherFeedback}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 4: Homework & Attachment Downloads */}
          {activeTab === 'homework' && (
            <div className="space-y-3">
              {summary.homeworkEntries.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {t('noParentHomeworkYet')}
                </p>
              ) : (
                summary.homeworkEntries.map((hw) => (
                  <div
                    key={hw.logId}
                    className="p-4 rounded-xl border border-teal-200 bg-teal-50/35 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <h4 dir="auto" className="font-bold text-teal-950 break-words">
                          {hw.homeworkTitle || t('homeworkTitleLabel')}
                        </h4>
                        <p dir="auto" className="text-[11px] text-slate-600">
                          {hw.courseTitle} · {hw.teacherOrAcademyName}
                        </p>
                      </div>

                      {hw.homeworkDueAt && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-800 tabular-nums shrink-0">
                          <Calendar className="w-3.5 h-3.5" />
                          {t('dueLabel')}: {dateToDateInputValue(hw.homeworkDueAt)}
                        </span>
                      )}
                    </div>

                    {hw.homeworkInstructions && (
                      <p dir="auto" className="text-slate-800 break-words leading-relaxed">
                        {hw.homeworkInstructions}
                      </p>
                    )}

                    {hw.homeworkAttachmentUrl && (
                      <button
                        type="button"
                        disabled={downloadingLogId === hw.logId}
                        onClick={() =>
                          void handleDownloadHomework(
                            hw.logId,
                            hw.homeworkAttachmentUrl!,
                            hw.homeworkAttachmentName,
                            hw.sessionNumber
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-teal-200 hover:bg-teal-50 text-teal-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {downloadingLogId === hw.logId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {hw.homeworkAttachmentName || t('downloadHomeworkBtn')}
                        </span>
                      </button>
                    )}

                    {/* Student Homework Submission & Teacher Grading Result */}
                    {(hw.homeworkSubmittedAt ||
                      hw.homeworkSubmissionNotes ||
                      hw.homeworkSubmissionUrl ||
                      hw.homeworkGradeStatus) && (
                      <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                            <FileCheck2 className="w-3.5 h-3.5 text-teal-700" />
                            <span>{t('homeworkSubmissionTitle')}</span>
                            {hw.homeworkSubmittedAt && (
                              <span className="text-[11px] font-normal text-slate-500 tabular-nums">
                                · {formatDateTime(hw.homeworkSubmittedAt, lang)}
                              </span>
                            )}
                          </span>

                          {hw.homeworkGradeStatus === 'graded' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[11px] font-bold">
                              <Award className="w-3.5 h-3.5" />
                              <span>{t('homeworkGradedBadge')}</span>
                              {typeof hw.homeworkScore === 'number' &&
                                typeof hw.homeworkMaxScore === 'number' && (
                                  <span className="tabular-nums ms-1">
                                    ({hw.homeworkScore}/{hw.homeworkMaxScore})
                                  </span>
                                )}
                            </span>
                          ) : hw.homeworkGradeStatus === 'needs_revision' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                              <span>{t('homeworkNeedsRevisionBadge')}</span>
                              {typeof hw.homeworkScore === 'number' &&
                                typeof hw.homeworkMaxScore === 'number' && (
                                  <span className="tabular-nums ms-1">
                                    ({hw.homeworkScore}/{hw.homeworkMaxScore})
                                  </span>
                                )}
                            </span>
                          ) : hw.homeworkSubmittedAt ? (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-bold">
                              {t('homeworkPendingGradeBadge')}
                            </span>
                          ) : null}
                        </div>

                        {hw.homeworkSubmissionNotes && (
                          <p dir="auto" className="text-xs text-slate-700 break-words">
                            {hw.homeworkSubmissionNotes}
                          </p>
                        )}

                        {hw.homeworkSubmissionUrl && (
                          <button
                            type="button"
                            disabled={downloadingLogId === `${hw.logId}_sub`}
                            onClick={() =>
                              void handleDownloadHomework(
                                `${hw.logId}_sub`,
                                hw.homeworkSubmissionUrl!,
                                hw.homeworkSubmissionName,
                                hw.sessionNumber
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {downloadingLogId === `${hw.logId}_sub` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>
                              {hw.homeworkSubmissionName || t('homeworkSubmissionFileLabel')}
                            </span>
                          </button>
                        )}

                        {hw.homeworkGradeFeedback && (
                          <p
                            dir="auto"
                            className="text-xs text-emerald-950 bg-emerald-50 border border-emerald-100 rounded-lg p-2.5"
                          >
                            <strong>{t('homeworkGradeFeedbackLabel')}: </strong>
                            {hw.homeworkGradeFeedback}
                            {hw.homeworkGradedByName ? ` — ${hw.homeworkGradedByName}` : ''}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <StudentProgressCardModal
        open={Boolean(progressCardEnrollment)}
        onClose={() => setProgressCardEnrollment(null)}
        studentId={progressCardEnrollment?.student_id || selectedStudentUid}
        studentName={progressCardEnrollment?.student_name || selectedStudent?.student_name || ''}
        academyOrTeacherName={
          progressCardEnrollment
            ? progressCardEnrollment.assigned_teacher_name || progressCardEnrollment.provider_name
            : undefined
        }
        courseTitle={progressCardEnrollment?.listing_title}
        enrollment={progressCardEnrollment}
        lessonLogs={
          progressCardEnrollment ? logsByEnrollment[progressCardEnrollment.id] || [] : []
        }
      />
    </section>
  );
}
