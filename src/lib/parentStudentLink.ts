import { getTranslation } from '../i18n/translations';
import { computePackageStats, hasLessonFollowUpContent } from './classroomManagement';
import { normalizeAppLanguage } from './languages';
import type {
  ClassEnrollment,
  HomeworkGradeStatus,
  LessonAttendanceLog,
  LessonAttendanceValue,
  ParentStudentLinkCode,
} from '../types/sila';

export const PARENT_LINK_CODE_TTL_MS = 24 * 60 * 60 * 1000;

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Normalizes a 6-digit parent link code input:
 * - Converts Arabic-Indic / Eastern Arabic numerals to ASCII 0-9
 * - Removes spaces, dashes, and non-digit characters
 */
export function normalizeSixDigitParentLinkCode(raw: string): string {
  const mapped = Array.from(String(raw || '')).map((ch) => {
    const arIdx = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (arIdx !== -1) return String(arIdx);
    const faIdx = PERSIAN_DIGITS.indexOf(ch);
    if (faIdx !== -1) return String(faIdx);
    return ch;
  });
  return mapped.join('').replace(/\D+/g, '').slice(0, 6);
}

export function isValidSixDigitParentLinkCode(code: string): boolean {
  return /^[0-9]{6}$/.test(code);
}

/**
 * Generates a unique 6-digit numeric link code between 100000 and 999999.
 */
export function generateSixDigitParentLinkCode(): string {
  const min = 100000;
  const range = 900000;
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return String(min + (arr[0] % range));
  }
  return String(min + Math.floor(Math.random() * range));
}

export function computeLinkCodeExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + PARENT_LINK_CODE_TTL_MS);
}

export function isParentLinkCodeUsable(
  record: Pick<ParentStudentLinkCode, 'status' | 'expires_at'>,
  now: Date = new Date()
): boolean {
  if (!record || record.status !== 'active') return false;
  return record.expires_at.getTime() > now.getTime();
}

export function formatCodeRemainingTime(
  expiresAt: Date,
  now: Date = new Date(),
  lang: string = 'ar'
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  const diffMs = expiresAt.getTime() - now.getTime();
  if (diffMs <= 0) {
    return getTranslation(safeLang, 'parentLinkCodeExpired');
  }
  const totalMinutes = Math.max(1, Math.ceil(diffMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return getTranslation(safeLang, 'parentLinkCodeValidHoursMins', { hours, minutes });
  }
  if (hours > 0) {
    return getTranslation(safeLang, 'parentLinkCodeValidHours', { hours });
  }
  return getTranslation(safeLang, 'parentLinkCodeValidMins', { minutes });
}

export function buildParentLinkShareMessage(params: {
  code: string;
  studentName: string;
  lang: string;
}): string {
  const safeLang = normalizeAppLanguage(params.lang, 'en');
  return getTranslation(safeLang, 'parentLinkShareMessage', {
    studentName: params.studentName,
    code: params.code,
  });
}

export interface ParentAttendanceEntry {
  logId: string;
  enrollmentId: string;
  courseTitle: string;
  teacherOrAcademyName: string;
  sessionNumber: number;
  attendance: LessonAttendanceValue;
  joinedAt: Date;
  source: 'auto_join' | 'manual_teacher';
  hasFollowUp: boolean;
}

export interface ParentReportHomeworkEntry {
  logId: string;
  enrollmentId: string;
  courseTitle: string;
  teacherOrAcademyName: string;
  sessionNumber: number;
  joinedAt: Date;
  lessonSummary?: string;
  studentRating?: number;
  teacherFeedback?: string;
  homeworkTitle?: string;
  homeworkInstructions?: string;
  homeworkDueAt?: Date;
  homeworkAttachmentUrl?: string;
  homeworkAttachmentName?: string;
  homeworkAttachmentType?: string;
  homeworkSubmissionNotes?: string;
  homeworkSubmissionUrl?: string;
  homeworkSubmissionName?: string;
  homeworkSubmissionType?: string;
  homeworkSubmittedAt?: Date;
  homeworkGradeStatus?: HomeworkGradeStatus;
  homeworkScore?: number;
  homeworkMaxScore?: number;
  homeworkGradeFeedback?: string;
  homeworkGradedAt?: Date;
  homeworkGradedByName?: string;
}

export interface ParentStudentSummary {
  activeEnrollmentsCount: number;
  totalPackageSessions: number;
  consumedPackageSessions: number;
  remainingPackageSessions: number;
  packageProgressPercent: number;
  presentCount: number;
  absentCount: number;
  excusedCount: number;
  totalLoggedSessions: number;
  attendanceEntries: ParentAttendanceEntry[];
  reportsEntries: ParentReportHomeworkEntry[];
  homeworkEntries: ParentReportHomeworkEntry[];
}

/**
 * Aggregates student enrollments & lesson logs for the Parent monitor view.
 * Explicitly excludes private teacher/academy dossier notes and financial ledgers.
 */
export function computeParentStudentSummary(
  enrollments: ClassEnrollment[],
  logsByEnrollment: Record<string, LessonAttendanceLog[]>
): ParentStudentSummary {
  const activeEnrollments = enrollments.filter((e) => !e.is_deleted);

  let totalPackageSessions = 0;
  let consumedPackageSessions = 0;
  let presentCount = 0;
  let absentCount = 0;
  let excusedCount = 0;

  const attendanceEntries: ParentAttendanceEntry[] = [];
  const reportsEntries: ParentReportHomeworkEntry[] = [];
  const homeworkEntries: ParentReportHomeworkEntry[] = [];

  for (const enr of activeEnrollments) {
    const logs = logsByEnrollment[enr.id] || [];
    const stats = computePackageStats(enr, logs);
    totalPackageSessions += stats.totalSessions;
    consumedPackageSessions += stats.consumedSessions;

    const teacherOrAcademyName = enr.assigned_teacher_name
      ? `${enr.provider_name} · ${enr.assigned_teacher_name}`
      : enr.provider_name;

    for (const log of logs) {
      if (log.attendance === 'present') presentCount += 1;
      else if (log.attendance === 'absent') absentCount += 1;
      else if (log.attendance === 'excused') excusedCount += 1;

      const hasFollowUp = hasLessonFollowUpContent(log);
      attendanceEntries.push({
        logId: log.id,
        enrollmentId: enr.id,
        courseTitle: enr.listing_title,
        teacherOrAcademyName: log.teacher_name || log.recorded_by_name || teacherOrAcademyName,
        sessionNumber: log.session_number,
        attendance: log.attendance,
        joinedAt: log.joined_at,
        source: log.source,
        hasFollowUp,
      });

      const hasReport =
        Boolean(log.lesson_summary && log.lesson_summary.trim()) ||
        typeof log.student_rating === 'number' ||
        Boolean(log.teacher_feedback && log.teacher_feedback.trim());

      const hasHomework =
        Boolean(log.homework_title && log.homework_title.trim()) ||
        Boolean(log.homework_instructions && log.homework_instructions.trim()) ||
        Boolean(log.homework_attachment_url && log.homework_attachment_url.trim()) ||
        Boolean(log.homework_submitted_at) ||
        Boolean(log.homework_graded_at);

      const baseEntry: ParentReportHomeworkEntry = {
        logId: log.id,
        enrollmentId: enr.id,
        courseTitle: enr.listing_title,
        teacherOrAcademyName: log.teacher_name || log.recorded_by_name || teacherOrAcademyName,
        sessionNumber: log.session_number,
        joinedAt: log.joined_at,
        lessonSummary: log.lesson_summary,
        studentRating: log.student_rating,
        teacherFeedback: log.teacher_feedback,
        homeworkTitle: log.homework_title,
        homeworkInstructions: log.homework_instructions,
        homeworkDueAt: log.homework_due_at,
        homeworkAttachmentUrl: log.homework_attachment_url,
        homeworkAttachmentName: log.homework_attachment_name,
        homeworkAttachmentType: log.homework_attachment_type,
        homeworkSubmissionNotes: log.homework_submission_notes,
        homeworkSubmissionUrl: log.homework_submission_url,
        homeworkSubmissionName: log.homework_submission_name,
        homeworkSubmissionType: log.homework_submission_type,
        homeworkSubmittedAt: log.homework_submitted_at,
        homeworkGradeStatus: log.homework_grade_status,
        homeworkScore: log.homework_score,
        homeworkMaxScore: log.homework_max_score,
        homeworkGradeFeedback: log.homework_grade_feedback,
        homeworkGradedAt: log.homework_graded_at,
        homeworkGradedByName: log.homework_graded_by_name,
      };

      if (hasReport) {
        reportsEntries.push(baseEntry);
      }
      if (hasHomework) {
        homeworkEntries.push(baseEntry);
      }
    }
  }

  attendanceEntries.sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime() || b.sessionNumber - a.sessionNumber);
  reportsEntries.sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime() || b.sessionNumber - a.sessionNumber);
  homeworkEntries.sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime() || b.sessionNumber - a.sessionNumber);

  const remainingPackageSessions = Math.max(0, totalPackageSessions - consumedPackageSessions);
  const packageProgressPercent =
    totalPackageSessions > 0
      ? Math.min(100, Math.round((consumedPackageSessions / totalPackageSessions) * 100))
      : 0;

  return {
    activeEnrollmentsCount: activeEnrollments.length,
    totalPackageSessions,
    consumedPackageSessions,
    remainingPackageSessions,
    packageProgressPercent,
    presentCount,
    absentCount,
    excusedCount,
    totalLoggedSessions: attendanceEntries.length,
    attendanceEntries,
    reportsEntries,
    homeworkEntries,
  };
}
