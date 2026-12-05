import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileText,
  MessageCircle,
  Share2,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { computePackageStats } from '../lib/classroomManagement';
import {
  buildStudentProgressProfile,
  buildWhatsAppShareUrl,
  formatWhatsAppProgressReport,
} from '../lib/studentProgress';
import { formatDateTimeWithTimeZone } from '../lib/utils';
import type {
  ClassEnrollment,
  EvaluationPerformanceRating,
  LessonAttendanceLog,
  StudentEvaluationRecord,
} from '../types/sila';

interface StudentProgressCardModalProps {
  open: boolean;
  onClose: () => void;
  studentId: string;
  studentName: string;
  academyOrTeacherName?: string;
  courseTitle?: string;
  enrollment?: ClassEnrollment | null;
  lessonLogs?: LessonAttendanceLog[];
  groupEvaluations?: StudentEvaluationRecord[];
}

export function StudentProgressCardModal({
  open,
  onClose,
  studentId,
  studentName,
  academyOrTeacherName,
  courseTitle,
  enrollment = null,
  lessonLogs = [],
  groupEvaluations = [],
}: StudentProgressCardModalProps) {
  const { lang, dir, t } = useLanguage();
  const [showSharePreview, setShowSharePreview] = useState(false);
  const [copied, setCopied] = useState(false);

  const packageStats = useMemo(() => {
    if (!enrollment) return null;
    return computePackageStats(enrollment, lessonLogs);
  }, [enrollment, lessonLogs]);

  const progressProfile = useMemo(() => {
    const enrollmentTitleById: Record<string, string> = {};
    if (enrollment) {
      enrollmentTitleById[enrollment.id] = enrollment.listing_title;
    }
    return buildStudentProgressProfile({
      studentId,
      studentName,
      evaluations: groupEvaluations,
      lessonLogs,
      enrollmentTitleById,
    });
  }, [studentId, studentName, groupEvaluations, lessonLogs, enrollment]);

  const reportText = useMemo(
    () =>
      formatWhatsAppProgressReport({
        profile: progressProfile,
        lang,
        academyName: academyOrTeacherName,
        remainingSessions: packageStats?.remainingSessions,
        totalPackageSessions: packageStats?.totalSessions,
      }),
    [progressProfile, lang, academyOrTeacherName, packageStats]
  );

  const whatsappUrl = useMemo(() => buildWhatsAppShareUrl(reportText), [reportText]);

  if (!open) return null;

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback copy via textarea
      const ta = document.createElement('textarea');
      ta.value = reportText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const renderRatingLabel = (rating?: EvaluationPerformanceRating | null) => {
    if (!rating) return null;
    if (rating === 'excellent') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
          <Sparkles className="w-3 h-3 shrink-0" />
          <span>{t('ratingExcellent')}</span>
        </span>
      );
    }
    if (rating === 'needs_followup') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
          <span>{t('ratingNeedsFollowup')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-bold">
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
      aria-labelledby="student-progress-card-title"
      dir={dir}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 text-teal-800">
              <FileText className="w-4 h-4 shrink-0" />
              <h2
                id="student-progress-card-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                {t('studentProgressCardTitle')}
              </h2>
            </div>
            <p dir="auto" className="text-xs text-slate-600 truncate">
              <strong className="text-slate-900">{studentName}</strong>
              {courseTitle ? ` · ${courseTitle}` : ''}
              {academyOrTeacherName ? ` · ${academyOrTeacherName}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSharePreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                {showSharePreview ? t('hideShareReportBtn') : t('shareProgressReportBtn')}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('closeBtn')}
              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
              <span className="block text-[11px] font-medium text-emerald-800">
                {t('presentCountShort')}
              </span>
              <span className="text-lg font-bold text-emerald-950 tabular-nums">
                {progressProfile.presentCount}
              </span>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5">
              <span className="block text-[11px] font-medium text-amber-900">
                {t('lateCountShort')}
              </span>
              <span className="text-lg font-bold text-amber-950 tabular-nums">
                {progressProfile.lateCount}
              </span>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5">
              <span className="block text-[11px] font-medium text-rose-800">
                {t('absentCountShort')}
              </span>
              <span className="text-lg font-bold text-rose-950 tabular-nums">
                {progressProfile.absentCount}
              </span>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2.5">
              <span className="block text-[11px] font-medium text-teal-800">
                {t('attendanceRateLabel')}
              </span>
              <span className="text-lg font-bold text-teal-950 tabular-nums">
                {progressProfile.attendanceRatePercent !== null
                  ? `${progressProfile.attendanceRatePercent}%`
                  : '—'}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 col-span-2 sm:col-span-1">
              <span className="block text-[11px] font-medium text-slate-600">
                {t('avgScoreLabel')}
              </span>
              <span className="text-lg font-bold text-slate-900 tabular-nums">
                {progressProfile.averageScore !== null ? `${progressProfile.averageScore}/5` : '—'}
              </span>
            </div>
          </div>

          {/* Package Balance Bar (when 1-on-1 enrollment present) */}
          {packageStats && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                {t('packageCounterLabel')}:{' '}
                <strong className="tabular-nums text-slate-900">
                  {packageStats.consumedSessions} / {packageStats.totalSessions}
                </strong>
              </span>
              <span
                className={`font-bold tabular-nums ${
                  packageStats.isExhausted
                    ? 'text-rose-700'
                    : packageStats.isLowBalance
                    ? 'text-amber-700'
                    : 'text-teal-700'
                }`}
              >
                {packageStats.remainingSessions} {t('sessionsRemainingLabel')}
              </span>
            </div>
          )}

          {/* Parent Sharing Read-Only Summary Preview */}
          {showSharePreview && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span>{t('readOnlyReportPreviewTitle')}</span>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyReport()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="text-emerald-800">{t('reportCopiedMsg')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t('copyReportSummaryBtn')}</span>
                      </>
                    )}
                  </button>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('shareViaWhatsAppBtn')}</span>
                  </a>
                </div>
              </div>

              <pre
                dir="auto"
                className="whitespace-pre-wrap font-sans text-xs text-slate-800 bg-white border border-teal-200/80 rounded-lg p-3 leading-relaxed"
              >
                {reportText}
              </pre>
            </div>
          )}

          {/* Chronological Evaluations & Attendance History */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <ClipboardCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>
                {t('chronologicalHistoryLabel')} ({progressProfile.entries.length})
              </span>
            </h3>

            {progressProfile.entries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs text-slate-500">
                {t('noEvaluationsRecordedYet')}
              </div>
            ) : (
              <div className="space-y-2">
                {progressProfile.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-mono font-bold tabular-nums text-slate-900">
                          {entry.sessionDate}
                        </span>
                        <span dir="auto" className="text-xs font-semibold text-slate-700">
                          · {entry.title}
                        </span>
                        {entry.attendanceStatus === 'present' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                            <UserCheck className="w-3 h-3 shrink-0" />
                            <span>{t('attendancePresent')}</span>
                          </span>
                        ) : entry.attendanceStatus === 'late' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{t('attendanceLate')}</span>
                          </span>
                        ) : entry.attendanceStatus === 'excused' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>{t('statusExcused')}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold">
                            <UserX className="w-3 h-3 shrink-0" />
                            <span>{t('attendanceAbsent')}</span>
                          </span>
                        )}
                        {renderRatingLabel(entry.performanceRating)}
                        {typeof entry.numericScore === 'number' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold tabular-nums">
                            {entry.numericScore}/5
                          </span>
                        )}
                        {entry.isSubstitute && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                            {t('substituteSavedMark')}
                          </span>
                        )}
                      </div>
                      {entry.joinedAt && (
                        <span className="text-[11px] font-medium text-emerald-700 tabular-nums">
                          {t('joinedAutoBadgePrefix')}:{' '}
                          {formatDateTimeWithTimeZone(entry.joinedAt, lang)}
                        </span>
                      )}
                    </div>

                    {entry.notes && (
                      <p dir="auto" className="text-xs text-slate-700 leading-relaxed break-words">
                        {entry.notes}
                      </p>
                    )}

                    <p dir="auto" className="text-[11px] text-slate-400">
                      {entry.teacherName ? `${entry.teacherName} · ` : ''}
                      {formatDateTimeWithTimeZone(entry.updatedAt, lang)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
