import type { TranslationKey } from '../i18n/translations';
import type {
  BillingLedgerStatus,
  ClassEnrollment,
  LessonAttendanceLog,
  MeetingRoom,
  TeacherStudentDossier,
} from '../types/sila';

export interface PackageStats {
  totalSessions: number;
  consumedSessions: number;
  remainingSessions: number;
  progressPercent: number;
  isLowBalance: boolean;
  isExhausted: boolean;
}

export type TeacherDashboardFilter =
  | 'all'
  | 'needs_followup'
  | 'consecutive_absences'
  | 'renewal_alerts'
  | 'low_package'
  | 'payment_due'
  | 'pending_approval';

export interface TeacherDashboardMetrics {
  activeStudentsCount: number;
  totalRemainingSessions: number;
  pendingFollowupsCount: number;
  unpaidOrPartialCount: number;
  consecutiveAbsencesCount: number;
  renewalAlertsCount: number;
}

export interface PostLessonQuickPreset {
  id: string;
  labelKey: TranslationKey;
  labelAr: string;
  labelEn: string;
  rating: number;
  summaryKey: TranslationKey;
  summaryAr: string;
  summaryEn: string;
  feedbackKey: TranslationKey;
  feedbackAr: string;
  feedbackEn: string;
}

export const POST_LESSON_QUICK_PRESETS: PostLessonQuickPreset[] = [
  {
    id: 'excellent',
    labelKey: 'presetExcellentLabel',
    labelAr: 'أداء ممتاز ومتفاعل',
    labelEn: 'Excellent & Engaged',
    rating: 5,
    summaryKey: 'presetExcellentSummary',
    summaryAr: 'تم شرح نقاط الدرس الأساسية وتطبيقها عملياً بإتقان خلال الحصة.',
    summaryEn: 'Covered core lesson objectives and completed guided practice accurately.',
    feedbackKey: 'presetExcellentFeedback',
    feedbackAr: 'أداء ممتاز وتفاعل رائع واستيعاب سريع، مستمر بتقدم ملحوظ.',
    feedbackEn: 'Outstanding focus, active participation, and quick mastery of today’s topic.',
  },
  {
    id: 'good_steady',
    labelKey: 'presetGoodSteadyLabel',
    labelAr: 'تقدم جيد ومستقر',
    labelEn: 'Good & Steady Progress',
    rating: 4,
    summaryKey: 'presetGoodSteadySummary',
    summaryAr: 'تمت مراجعة الدرس السابق وشرح المفهوم الجديد مع حل أمثلة تدريبية.',
    summaryEn: 'Reviewed previous material and introduced the new concept with practice exercises.',
    feedbackKey: 'presetGoodSteadyFeedback',
    feedbackAr: 'مستوى جيد جداً وتفاعل إيجابي؛ يُنصح بحل الواجب لتثبيت المهارة.',
    feedbackEn: 'Very good effort and steady progress; completing the homework will reinforce fluency.',
  },
  {
    id: 'needs_practice',
    labelKey: 'presetNeedsPracticeLabel',
    labelAr: 'يحتاج تدريب إضافي',
    labelEn: 'Needs Extra Practice',
    rating: 3,
    summaryKey: 'presetNeedsPracticeSummary',
    summaryAr: 'تم شرح المحاور المطلوبة مع التوقف عند النقاط التي تحتاج ترسيخاً ومراجعة.',
    summaryEn: 'Covered planned material and spent extra time on foundational steps.',
    feedbackKey: 'presetNeedsPracticeFeedback',
    feedbackAr: 'الفهم الأساسي جيد لكنه يحتاج مزيداً من التطبيق والمراجعة قبل الحصة القادمة.',
    feedbackEn: 'Good grasp of basics, though extra practice is recommended before the next session.',
  },
  {
    id: 'needs_support',
    labelKey: 'presetNeedsSupportLabel',
    labelAr: 'متعثر ويحتاج متابعة',
    labelEn: 'Needs Close Follow-up',
    rating: 2,
    summaryKey: 'presetNeedsSupportSummary',
    summaryAr: 'تركيز الحصة انصبّ على معالجة صعوبات سابقة وتبسيط المهارات الأساسية.',
    summaryEn: 'Focused on revisiting foundational concepts to address learning gaps.',
    feedbackKey: 'presetNeedsSupportFeedback',
    feedbackAr: 'يحتاج الطالب لتركيز ومتابعة منزلية إضافية مع ولي الأمر قبل الانتقال للدرس التالي.',
    feedbackEn: 'Needs closer follow-up and guided review at home before advancing to the next unit.',
  },
];

export interface EnrollmentContinuityAlert {
  consecutiveAbsencesCount: number;
  hasConsecutiveAbsences: boolean;
  isLowBalance: boolean;
  isExhausted: boolean;
  hasPendingRenewalRequest: boolean;
  isOverdueForRenewal: boolean;
  needsAttention: boolean;
}

export interface AutoAttendanceDecision {
  shouldRecord: boolean;
  recentLog?: LessonAttendanceLog;
  nextSessionNumber: number;
  deterministicLogId: string;
}

export const DEFAULT_ATTENDANCE_WINDOW_MINUTES = 90;

export function getConsecutiveAbsencesCount(logs?: LessonAttendanceLog[]): number {
  if (!Array.isArray(logs) || logs.length === 0) return 0;
  const sorted = [...logs].sort(
    (a, b) =>
      b.session_number - a.session_number || b.joined_at.getTime() - a.joined_at.getTime()
  );
  let count = 0;
  for (const log of sorted) {
    if (log.attendance === 'absent') {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

export function hasConsecutiveAbsences(
  logs?: LessonAttendanceLog[],
  threshold = 2
): boolean {
  return getConsecutiveAbsencesCount(logs) >= threshold;
}

export function getEnrollmentContinuityAlert(
  enrollment: ClassEnrollment,
  logs?: LessonAttendanceLog[]
): EnrollmentContinuityAlert {
  const stats = computePackageStats(enrollment, logs);
  const consecutiveAbsencesCount = getConsecutiveAbsencesCount(logs);
  const hasTwoAbsences = consecutiveAbsencesCount >= 2;
  const hasPendingRenewalRequest = enrollment.renewal_request_status === 'pending';
  const isActiveApproved =
    !enrollment.is_deleted &&
    !enrollment.provider_hidden &&
    enrollment.payment_status === 'approved' &&
    enrollment.attendance_status !== 'completed';
  const isOverdueForRenewal =
    isActiveApproved && (stats.isLowBalance || hasPendingRenewalRequest);

  return {
    consecutiveAbsencesCount,
    hasConsecutiveAbsences: hasTwoAbsences && !enrollment.is_deleted && enrollment.attendance_status !== 'completed',
    isLowBalance: stats.isLowBalance,
    isExhausted: stats.isExhausted,
    hasPendingRenewalRequest,
    isOverdueForRenewal,
    needsAttention:
      (hasTwoAbsences && !enrollment.is_deleted && enrollment.attendance_status !== 'completed') ||
      isOverdueForRenewal,
  };
}

export function normalizePackageTotal(rawTotal?: number): number {
  const num = Number(rawTotal);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(200, Math.round(num));
}

export function computePackageStats(
  enrollment: Pick<ClassEnrollment, 'package_total_sessions' | 'sessions_consumed' | 'attendance_status'>,
  lessonLogs?: LessonAttendanceLog[]
): PackageStats {
  const totalSessions = normalizePackageTotal(enrollment.package_total_sessions);
  const presentLogsCount = Array.isArray(lessonLogs)
    ? lessonLogs.filter((l) => l.attendance === 'present').length
    : 0;

  let consumedSessions: number;
  if (Array.isArray(lessonLogs) && lessonLogs.length > 0) {
    consumedSessions = presentLogsCount;
  } else if (typeof enrollment.sessions_consumed === 'number' && Number.isFinite(enrollment.sessions_consumed)) {
    consumedSessions = Math.max(0, Math.round(enrollment.sessions_consumed));
  } else if (
    enrollment.attendance_status === 'attended' ||
    enrollment.attendance_status === 'completed'
  ) {
    consumedSessions = 1;
  } else {
    consumedSessions = 0;
  }

  consumedSessions = Math.min(200, Math.max(0, consumedSessions));
  const remainingSessions = Math.max(0, totalSessions - consumedSessions);
  const progressPercent = Math.min(100, Math.round((consumedSessions / totalSessions) * 100));
  const isExhausted = remainingSessions === 0;
  const isLowBalance = isExhausted || (totalSessions > 1 && remainingSessions <= 2);

  return {
    totalSessions,
    consumedSessions,
    remainingSessions,
    progressPercent,
    isLowBalance,
    isExhausted,
  };
}

export function buildAutoAttendanceLogId(
  nowMs: number,
  windowMinutes = DEFAULT_ATTENDANCE_WINDOW_MINUTES
): string {
  const safeWindowMs = Math.max(5, windowMinutes) * 60 * 1000;
  const bucket = Math.floor(Math.max(0, nowMs) / safeWindowMs);
  return `att_${bucket}`;
}

export function shouldAutoRecordAttendance(
  existingLogs: LessonAttendanceLog[],
  nowMs: number,
  windowMinutes = DEFAULT_ATTENDANCE_WINDOW_MINUTES
): AutoAttendanceDecision {
  const windowMs = Math.max(5, windowMinutes) * 60 * 1000;
  const sorted = [...existingLogs].sort(
    (a, b) => b.joined_at.getTime() - a.joined_at.getTime()
  );

  const recentLog = sorted.find((log) => {
    if (log.attendance !== 'present') return false;
    const diff = Math.abs(nowMs - log.joined_at.getTime());
    return diff < windowMs;
  });

  const maxSessionNumber = sorted.reduce(
    (max, log) => (log.session_number > max ? log.session_number : max),
    0
  );

  return {
    shouldRecord: !recentLog,
    recentLog,
    nextSessionNumber: maxSessionNumber + 1,
    deterministicLogId: buildAutoAttendanceLogId(nowMs, windowMinutes),
  };
}

export function findMatchingApprovedEnrollmentForRoom(
  room: Pick<MeetingRoom, 'sender_id' | 'title' | 'group_title'>,
  studentUid: string,
  enrollments: ClassEnrollment[]
): ClassEnrollment | null {
  if (!studentUid || room.sender_id === studentUid) return null;

  const candidates = enrollments.filter(
    (e) =>
      !e.is_deleted &&
      e.student_id === studentUid &&
      (e.provider_id === room.sender_id ||
        (Boolean(e.assigned_teacher_uid) && e.assigned_teacher_uid === room.sender_id)) &&
      e.payment_status === 'approved' &&
      e.attendance_status !== 'completed' &&
      e.attendance_status !== 'missed'
  );

  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  const roomHints = [room.title, room.group_title]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().toLowerCase());

  if (roomHints.length > 0) {
    const matched = candidates.filter((c) => {
      const courseTitle = c.listing_title.trim().toLowerCase();
      return roomHints.some(
        (hint) => hint.includes(courseTitle) || courseTitle.includes(hint)
      );
    });
    if (matched.length === 1) return matched[0];
  }

  return null;
}

export function computePaymentBalance(
  agreedFeeRaw: number,
  paidAmountRaw: number
): {
  agreedFee: number;
  paidAmount: number;
  balanceDue: number;
  suggestedStatus: BillingLedgerStatus;
} {
  const agreedFee = Math.max(0, Number.isFinite(Number(agreedFeeRaw)) ? Number(agreedFeeRaw) : 0);
  const paidAmount = Math.max(0, Number.isFinite(Number(paidAmountRaw)) ? Number(paidAmountRaw) : 0);
  const balanceDue = Math.max(0, Math.round((agreedFee - paidAmount) * 100) / 100);

  let suggestedStatus: BillingLedgerStatus = 'unpaid';
  if (agreedFee > 0 && paidAmount >= agreedFee) {
    suggestedStatus = 'paid';
  } else if (paidAmount > 0) {
    suggestedStatus = 'partial';
  }

  return {
    agreedFee: Math.round(agreedFee * 100) / 100,
    paidAmount: Math.round(paidAmount * 100) / 100,
    balanceDue,
    suggestedStatus,
  };
}

export function hasLessonFollowUpContent(log: LessonAttendanceLog): boolean {
  return Boolean(
    (log.lesson_summary && log.lesson_summary.trim()) ||
      (log.homework_title && log.homework_title.trim()) ||
      (log.teacher_feedback && log.teacher_feedback.trim()) ||
      (typeof log.student_rating === 'number' && log.student_rating >= 1)
  );
}

export function hasPendingFollowUp(
  enrollment: ClassEnrollment,
  logs?: LessonAttendanceLog[]
): boolean {
  if (enrollment.is_deleted || enrollment.payment_status !== 'approved') return false;
  const list = logs || [];
  if (list.length === 0) {
    return enrollment.attendance_status === 'attended';
  }
  const presentLogs = list.filter((l) => l.attendance === 'present');
  if (presentLogs.length === 0) return false;
  return presentLogs.some((l) => !hasLessonFollowUpContent(l));
}

export function isDossierPaymentDue(
  enrollment: ClassEnrollment,
  dossier?: TeacherStudentDossier | null
): boolean {
  if (enrollment.payment_status === 'pending_approval') return true;
  if (!dossier) return false;
  return dossier.payment_ledger_status !== 'paid';
}

export function computeTeacherDashboardMetrics(
  providerEnrollments: ClassEnrollment[],
  logsByEnrollment: Record<string, LessonAttendanceLog[]>,
  dossiersByEnrollment: Record<string, TeacherStudentDossier | undefined>
): TeacherDashboardMetrics {
  const active = providerEnrollments.filter((e) => !e.is_deleted && !e.provider_hidden);
  let totalRemainingSessions = 0;
  let pendingFollowupsCount = 0;
  let unpaidOrPartialCount = 0;
  let consecutiveAbsencesCount = 0;
  let renewalAlertsCount = 0;

  for (const enr of active) {
    const logs = logsByEnrollment[enr.id];
    const stats = computePackageStats(enr, logs);
    const continuity = getEnrollmentContinuityAlert(enr, logs);
    if (enr.attendance_status !== 'completed' && enr.attendance_status !== 'missed') {
      totalRemainingSessions += stats.remainingSessions;
    }
    if (hasPendingFollowUp(enr, logs)) {
      pendingFollowupsCount += 1;
    }
    if (isDossierPaymentDue(enr, dossiersByEnrollment[enr.id])) {
      unpaidOrPartialCount += 1;
    }
    if (continuity.hasConsecutiveAbsences) {
      consecutiveAbsencesCount += 1;
    }
    if (continuity.isOverdueForRenewal) {
      renewalAlertsCount += 1;
    }
  }

  return {
    activeStudentsCount: active.length,
    totalRemainingSessions,
    pendingFollowupsCount,
    unpaidOrPartialCount,
    consecutiveAbsencesCount,
    renewalAlertsCount,
  };
}

export function filterTeacherEnrollments(
  providerEnrollments: ClassEnrollment[],
  filter: TeacherDashboardFilter,
  searchQuery: string,
  logsByEnrollment: Record<string, LessonAttendanceLog[]>,
  dossiersByEnrollment: Record<string, TeacherStudentDossier | undefined>
): ClassEnrollment[] {
  const q = searchQuery.trim().toLowerCase();
  return providerEnrollments.filter((enr) => {
    if (enr.is_deleted || enr.provider_hidden) return false;
    if (q) {
      const hay = `${enr.student_name} ${enr.listing_title}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filter === 'all') return true;
    if (filter === 'pending_approval') return enr.payment_status === 'pending_approval';
    if (filter === 'needs_followup') return hasPendingFollowUp(enr, logsByEnrollment[enr.id]);
    if (filter === 'consecutive_absences') {
      return getEnrollmentContinuityAlert(enr, logsByEnrollment[enr.id]).hasConsecutiveAbsences;
    }
    if (filter === 'renewal_alerts') {
      return getEnrollmentContinuityAlert(enr, logsByEnrollment[enr.id]).isOverdueForRenewal;
    }
    if (filter === 'low_package') {
      const stats = computePackageStats(enr, logsByEnrollment[enr.id]);
      return stats.isLowBalance && enr.attendance_status !== 'completed';
    }
    if (filter === 'payment_due') {
      return isDossierPaymentDue(enr, dossiersByEnrollment[enr.id]);
    }
    return true;
  });
}
