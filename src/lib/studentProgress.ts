import { getTranslation } from '../i18n/translations';
import type {
  CourseGroup,
  EvaluationPerformanceRating,
  LessonAttendanceLog,
  SessionQualityFeedback,
  SessionQualityFeedbackSourceType,
  StudentEvaluationRecord,
  TrialFollowupStatus,
} from '../types/sila';
import { normalizeAppLanguage } from './languages';
import { formatLocalDateKey } from './sessionMonitoring';

export interface StudentProgressEntry {
  id: string;
  sourceType: 'group_evaluation' | 'lesson_log';
  sessionDate: string;
  title: string;
  teacherName?: string;
  attendanceStatus: 'present' | 'absent' | 'late' | 'excused';
  performanceRating?: EvaluationPerformanceRating;
  numericScore?: number;
  notes?: string;
  isSubstitute?: boolean;
  joinedAt?: Date;
  updatedAt: Date;
}

export interface StudentProgressProfile {
  studentId: string;
  studentName: string;
  totalSessions: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  attendanceRatePercent: number | null;
  averageScore: number | null;
  latestRating: EvaluationPerformanceRating | null;
  entries: StudentProgressEntry[];
}

export function buildStudentProgressProfile(params: {
  studentId: string;
  studentName: string;
  evaluations?: StudentEvaluationRecord[];
  lessonLogs?: LessonAttendanceLog[];
  enrollmentTitleById?: Record<string, string>;
}): StudentProgressProfile {
  const entries: StudentProgressEntry[] = [];
  const evaluations = (params.evaluations || []).filter((e) => e.student_id === params.studentId);
  const logs = (params.lessonLogs || []).filter((l) => l.student_id === params.studentId);

  for (const ev of evaluations) {
    entries.push({
      id: `eval:${ev.id}`,
      sourceType: 'group_evaluation',
      sessionDate: ev.session_date,
      title: ev.group_title,
      teacherName: ev.teacher_name,
      attendanceStatus: ev.attendance_status,
      performanceRating: ev.performance_rating,
      numericScore: ev.numeric_score,
      notes: ev.notes,
      isSubstitute: ev.is_substitute,
      joinedAt: ev.joined_at,
      updatedAt: ev.updated_at,
    });
  }

  for (const log of logs) {
    const dateKey = formatLocalDateKey(log.joined_at);
    const derivedRating: EvaluationPerformanceRating | undefined =
      typeof log.student_rating === 'number'
        ? log.student_rating >= 4
          ? 'excellent'
          : log.student_rating === 3
          ? 'good'
          : 'needs_followup'
        : undefined;
    const notesParts = [log.lesson_summary, log.teacher_feedback]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    entries.push({
      id: `log:${log.id}`,
      sourceType: 'lesson_log',
      sessionDate: dateKey,
      title:
        (params.enrollmentTitleById && params.enrollmentTitleById[log.enrollment_id]) ||
        `#${log.session_number}`,
      teacherName: log.recorded_by_name || log.teacher_name,
      attendanceStatus: log.attendance,
      performanceRating: derivedRating,
      numericScore: log.student_rating,
      notes: notesParts.length > 0 ? notesParts.join(' — ') : undefined,
      isSubstitute: log.is_substitute,
      joinedAt: log.joined_at,
      updatedAt: log.updated_at,
    });
  }

  entries.sort((a, b) => {
    const dateCmp = b.sessionDate.localeCompare(a.sessionDate);
    if (dateCmp !== 0) return dateCmp;
    return b.updatedAt.getTime() - a.updatedAt.getTime();
  });

  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let latestRating: EvaluationPerformanceRating | null = null;

  for (const entry of entries) {
    if (entry.attendanceStatus === 'present') presentCount += 1;
    else if (entry.attendanceStatus === 'absent') absentCount += 1;
    else if (entry.attendanceStatus === 'late') lateCount += 1;
    else if (entry.attendanceStatus === 'excused') excusedCount += 1;

    if (typeof entry.numericScore === 'number' && Number.isFinite(entry.numericScore)) {
      scoreSum += entry.numericScore;
      scoreCount += 1;
    }
    if (!latestRating && entry.performanceRating) {
      latestRating = entry.performanceRating;
    }
  }

  const totalSessions = entries.length;
  const countableSessions = totalSessions - excusedCount;
  const attendanceRatePercent =
    countableSessions > 0
      ? Math.round(((presentCount + lateCount) / countableSessions) * 100)
      : totalSessions > 0
      ? 100
      : null;

  return {
    studentId: params.studentId,
    studentName: params.studentName,
    totalSessions,
    presentCount,
    absentCount,
    lateCount,
    excusedCount,
    attendanceRatePercent,
    averageScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
    latestRating,
    entries,
  };
}

export function formatWhatsAppProgressReport(params: {
  profile: StudentProgressProfile;
  lang: string;
  academyName?: string;
  remainingSessions?: number;
  totalPackageSessions?: number;
}): string {
  const { profile, lang, academyName, remainingSessions, totalPackageSessions } = params;
  const safeLang = normalizeAppLanguage(lang, 'en');
  const recent = profile.entries.slice(0, 5);
  const ratingText = (r?: EvaluationPerformanceRating | null) => {
    if (!r) return getTranslation(safeLang, 'notSpecifiedLabel');
    if (r === 'excellent') return getTranslation(safeLang, 'ratingExcellent');
    if (r === 'good') return getTranslation(safeLang, 'ratingGood');
    return getTranslation(safeLang, 'ratingNeedsFollowup');
  };
  const attText = (a: StudentProgressEntry['attendanceStatus']) => {
    if (a === 'present') return getTranslation(safeLang, 'attendancePresent');
    if (a === 'late') return getTranslation(safeLang, 'attendanceLate');
    if (a === 'excused') return getTranslation(safeLang, 'attendanceExcused');
    return getTranslation(safeLang, 'attendanceAbsent');
  };

  const lines: string[] = [
    getTranslation(safeLang, 'waProgressHeader', { name: profile.studentName }),
    ...(academyName ? [getTranslation(safeLang, 'waProgressTeacher', { name: academyName })] : []),
    getTranslation(safeLang, 'waProgressAttendance', {
      present: profile.presentCount,
      late: profile.lateCount,
      absent: profile.absentCount,
    }),
    getTranslation(safeLang, 'waProgressRate', {
      rate: profile.attendanceRatePercent !== null ? `${profile.attendanceRatePercent}%` : '—',
    }),
    ...(profile.averageScore !== null
      ? [getTranslation(safeLang, 'waProgressAvgRating', { avg: profile.averageScore })]
      : []),
    ...(typeof remainingSessions === 'number' && typeof totalPackageSessions === 'number'
      ? [
          getTranslation(safeLang, 'waProgressRemaining', {
            remaining: remainingSessions,
            total: totalPackageSessions,
          }),
        ]
      : []),
  ];
  if (recent.length > 0) {
    lines.push('', getTranslation(safeLang, 'waProgressRecentTitle'));
    for (const item of recent) {
      const noteSuffix = item.notes ? ` — ${item.notes}` : '';
      lines.push(
        `• ${item.sessionDate} (${item.title}): ${attText(item.attendanceStatus)} | ${ratingText(item.performanceRating)}${noteSuffix}`
      );
    }
  }
  return lines.join('\n');
}

export function buildWhatsAppShareUrl(reportText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(reportText)}`;
}

export interface NormalizedTrialAssessment {
  valid: boolean;
  recommendedLevel: string;
  suggestedPackage: string;
  followupStatus: TrialFollowupStatus;
  notes: string;
  errorKey?: 'trialErrNoLevel' | 'trialErrNoPackage' | 'trialErrLenLimit' | 'trialErrNotesLenLimit';
  errorAr?: string;
  errorEn?: string;
}

export function formatTrialAssessmentError(
  result: Pick<NormalizedTrialAssessment, 'errorKey' | 'errorAr' | 'errorEn'>,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (result.errorKey) {
    return getTranslation(safeLang, result.errorKey);
  }
  return safeLang === 'ar'
    ? result.errorAr || result.errorEn || ''
    : result.errorEn || result.errorAr || '';
}

export function normalizeTrialAssessment(input: {
  recommendedLevel: string;
  suggestedPackage: string;
  followupStatus: string;
  notes?: string;
}): NormalizedTrialAssessment {
  const recommendedLevel = String(input.recommendedLevel || '').trim();
  const suggestedPackage = String(input.suggestedPackage || '').trim();
  const notes = String(input.notes || '').trim();
  const followupStatus: TrialFollowupStatus =
    input.followupStatus === 'converted_to_enrolled' ? 'converted_to_enrolled' : 'pending_followup';

  if (!recommendedLevel) {
    return {
      valid: false,
      recommendedLevel: '',
      suggestedPackage,
      followupStatus,
      notes,
      errorKey: 'trialErrNoLevel',
      errorAr: 'يرجى تحديد المستوى المقترح للطالب بعد الجلسة التجريبية.',
      errorEn: 'Please enter the recommended level after the trial session.',
    };
  }
  if (!suggestedPackage) {
    return {
      valid: false,
      recommendedLevel,
      suggestedPackage: '',
      followupStatus,
      notes,
      errorKey: 'trialErrNoPackage',
      errorAr: 'يرجى تحديد الباقة المقترحة.',
      errorEn: 'Please specify the suggested package.',
    };
  }
  if (Array.from(recommendedLevel).length > 160 || Array.from(suggestedPackage).length > 160) {
    return {
      valid: false,
      recommendedLevel,
      suggestedPackage,
      followupStatus,
      notes,
      errorKey: 'trialErrLenLimit',
      errorAr: 'المستوى والباقة المقترحة يجب ألا يتجاوز كل منهما 160 حرفاً.',
      errorEn: 'Recommended level and package must be at most 160 characters each.',
    };
  }
  if (Array.from(notes).length > 2000) {
    return {
      valid: false,
      recommendedLevel,
      suggestedPackage,
      followupStatus,
      notes,
      errorKey: 'trialErrNotesLenLimit',
      errorAr: 'ملاحظات التقييم التجريبي يجب ألا تتجاوز 2000 حرف.',
      errorEn: 'Trial assessment notes must not exceed 2000 characters.',
    };
  }

  return {
    valid: true,
    recommendedLevel,
    suggestedPackage,
    followupStatus,
    notes,
  };
}

function sanitizeDocIdPart(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function buildGroupAttendanceLogId(
  groupId: string,
  studentId: string,
  sessionDateKey: string
): string {
  const raw = `grpatt_${sanitizeDocIdPart(groupId)}_${sanitizeDocIdPart(studentId)}_${sanitizeDocIdPart(sessionDateKey)}`;
  return raw.slice(0, 128);
}

export function canSubstituteActOnGroupDate(
  group: Pick<CourseGroup, 'substitute_teacher_uid' | 'substitute_session_date'>,
  actorUid: string,
  sessionDateKey: string
): boolean {
  const uid = String(actorUid || '').trim();
  if (!uid || group.substitute_teacher_uid !== uid) return false;
  if (!group.substitute_session_date) return false;
  return group.substitute_session_date === sessionDateKey;
}

export function buildSessionQualityFeedbackId(
  sourceType: SessionQualityFeedbackSourceType,
  sourceId: string,
  studentId: string,
  sessionDateKey: string
): string {
  const raw = `sqf_${sanitizeDocIdPart(sourceType)}_${sanitizeDocIdPart(sourceId)}_${sanitizeDocIdPart(studentId)}_${sanitizeDocIdPart(sessionDateKey)}`;
  return raw.slice(0, 128);
}

export interface TeacherQualityMetric {
  teacherKey: string;
  teacherUid?: string;
  teacherName: string;
  feedbackCount: number;
  averageRating: number;
}

export interface AcademyQualitySummary {
  totalCount: number;
  averageRating: number | null;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  byTeacher: TeacherQualityMetric[];
  recentComments: SessionQualityFeedback[];
}

export function computeAcademyQualitySummary(
  feedbacks: SessionQualityFeedback[]
): AcademyQualitySummary {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  if (feedbacks.length === 0) {
    return {
      totalCount: 0,
      averageRating: null,
      distribution,
      byTeacher: [],
      recentComments: [],
    };
  }

  let ratingSum = 0;
  const teacherMap = new Map<
    string,
    { teacherKey: string; teacherUid?: string; teacherName: string; sum: number; count: number }
  >();

  for (const fb of feedbacks) {
    const r = Math.min(5, Math.max(1, Math.round(fb.rating))) as 1 | 2 | 3 | 4 | 5;
    distribution[r] += 1;
    ratingSum += r;

    const tKey = fb.teacher_uid || fb.teacher_id || fb.teacher_name || 'unassigned';
    const existing = teacherMap.get(tKey);
    if (existing) {
      existing.sum += r;
      existing.count += 1;
    } else {
      teacherMap.set(tKey, {
        teacherKey: tKey,
        teacherUid: fb.teacher_uid,
        teacherName: fb.teacher_name || '—',
        sum: r,
        count: 1,
      });
    }
  }

  const byTeacher: TeacherQualityMetric[] = Array.from(teacherMap.values())
    .map((entry) => ({
      teacherKey: entry.teacherKey,
      teacherUid: entry.teacherUid,
      teacherName: entry.teacherName,
      feedbackCount: entry.count,
      averageRating: Math.round((entry.sum / entry.count) * 10) / 10,
    }))
    .sort((a, b) => b.averageRating - a.averageRating || b.feedbackCount - a.feedbackCount);

  const recentComments = [...feedbacks]
    .filter((fb) => Boolean(fb.comment && fb.comment.trim()))
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
    .slice(0, 10);

  return {
    totalCount: feedbacks.length,
    averageRating: Math.round((ratingSum / feedbacks.length) * 10) / 10,
    distribution,
    byTeacher,
    recentComments,
  };
}

export function shouldPromptSilentFeedback(params: {
  sourceType: SessionQualityFeedbackSourceType;
  sourceId: string;
  studentId: string;
  sessionDateKey: string;
  sessionEndMs: number;
  nowMs: number;
  existingFeedbacks: SessionQualityFeedback[];
}): boolean {
  if (!params.sourceId || !params.studentId || !params.sessionDateKey) return false;
  if (params.nowMs < params.sessionEndMs) return false;
  const expectedId = buildSessionQualityFeedbackId(
    params.sourceType,
    params.sourceId,
    params.studentId,
    params.sessionDateKey
  );
  return !params.existingFeedbacks.some(
    (fb) =>
      fb.id === expectedId ||
      (fb.source_type === params.sourceType &&
        fb.source_id === params.sourceId &&
        fb.student_id === params.studentId &&
        fb.session_date === params.sessionDateKey)
  );
}
