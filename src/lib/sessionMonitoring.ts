import { getTranslation, TranslationKey } from '../i18n/translations';
import type {
  AcademyTeacher,
  ClassEnrollment,
  CourseGroup,
  EvaluationAttendanceStatus,
  EvaluationPerformanceRating,
  LessonAttendanceLog,
  SessionLinkStatus,
  StudentEvaluationRecord,
} from '../types/sila';
import { hasLessonFollowUpContent } from './classroomManagement';
import { normalizeAppLanguage } from './languages';

export type MeetingLinkProvider = 'zoom' | 'google_meet' | 'other';

export interface ValidatedMeetingUrlResult {
  valid: boolean;
  normalizedUrl: string;
  provider: MeetingLinkProvider;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
}

export const DEFAULT_APPROACHING_SESSION_WINDOW_MINUTES = 30;

export function detectMeetingUrlProvider(hostname: string): MeetingLinkProvider {
  const lower = hostname.toLowerCase();
  if (lower === 'zoom.us' || lower.endsWith('.zoom.us')) return 'zoom';
  if (lower === 'meet.google.com') return 'google_meet';
  return 'other';
}

export function validateMeetingUrl(rawUrl: string): ValidatedMeetingUrlResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      provider: 'other',
      errorKey: 'meetingUrlErrEmpty',
      errorAr: 'يرجى إدخال رابط الحصة (Zoom أو Google Meet).',
      errorEn: 'Please enter a session meeting link (Zoom or Google Meet).',
    };
  }

  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      provider: 'other',
      errorKey: 'meetingUrlErrUnsafeScheme',
      errorAr: 'الرابط غير مسموح به أمنياً. استخدم رابط https:// صحيحاً.',
      errorEn: 'Unsafe URL scheme rejected. Use a valid https:// meeting link.',
    };
  }

  if (/^http:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      provider: 'other',
      errorKey: 'meetingUrlErrHttpsRequired',
      errorAr: 'يجب أن يبدأ رابط الاجتماع بـ https:// لحماية الجلسة.',
      errorEn: 'Meeting links must use https:// for session security.',
    };
  }

  const withScheme = /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:' || !parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        valid: false,
        normalizedUrl: '',
        provider: 'other',
        errorKey: 'meetingUrlErrInvalidFormat',
        errorAr: 'أدخل رابط اجتماع صحيح مثل https://zoom.us/j/... أو https://meet.google.com/...',
        errorEn: 'Enter a valid meeting link such as https://zoom.us/j/... or https://meet.google.com/...',
      };
    }
    const normalizedUrl = parsed.toString();
    if (normalizedUrl.length > 2000) {
      return {
        valid: false,
        normalizedUrl: '',
        provider: 'other',
        errorKey: 'meetingUrlErrTooLong',
        errorAr: 'رابط الاجتماع طويل جداً.',
        errorEn: 'Meeting URL is too long.',
      };
    }
    return {
      valid: true,
      normalizedUrl,
      provider: detectMeetingUrlProvider(parsed.hostname),
    };
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      provider: 'other',
      errorKey: 'meetingUrlErrInvalidFormat',
      errorAr: 'أدخل رابط اجتماع صحيح مثل https://zoom.us/j/... أو https://meet.google.com/...',
      errorEn: 'Enter a valid meeting link such as https://zoom.us/j/... or https://meet.google.com/...',
    };
  }
}

export function formatMeetingUrlError(check: ValidatedMeetingUrlResult, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (check.errorKey) {
    return getTranslation(safeLang, check.errorKey);
  }
  return safeLang === 'ar' ? check.errorAr || '' : check.errorEn || '';
}

export function resolveSessionLinkStatus(item: {
  link_status?: SessionLinkStatus;
  has_meeting_link?: boolean;
}): SessionLinkStatus {
  if (item.link_status === 'link_uploaded' || item.has_meeting_link) {
    return 'link_uploaded';
  }
  return 'pending_link';
}

export type DailySessionMonitorAlertLevel =
  | 'approaching_missing_link'
  | 'pending_link'
  | 'link_uploaded';

export type SessionEvaluationStatus = 'completed' | 'partial' | 'pending';

export interface DailySessionMonitorItem {
  key: string;
  sourceType: 'enrollment' | 'course_group';
  sourceId: string;
  sessionId?: string;
  groupId?: string;
  title: string;
  participantLabel: string;
  teacherId?: string;
  teacherUid?: string;
  teacherName?: string;
  substituteTeacherId?: string;
  substituteTeacherUid?: string;
  substituteTeacherName?: string;
  substituteSessionDate?: string;
  scheduledAt: Date;
  sessionDateKey: string;
  durationMinutes: number;
  linkStatus: SessionLinkStatus;
  linkUploadedAt?: Date;
  onTimeLinkUpload: boolean;
  minutesUntilStart: number;
  alertLevel: DailySessionMonitorAlertLevel;
  evaluationStatus: SessionEvaluationStatus;
  expectedEvaluationsCount: number;
  completedEvaluationsCount: number;
  isPastSession: boolean;
  missingEvaluationAlert: boolean;
  isCompletedSession?: boolean;
}

export interface DailySessionMonitorSummary {
  items: DailySessionMonitorItem[];
  totalCount: number;
  uploadedCount: number;
  pendingCount: number;
  approachingMissingCount: number;
  totalExpectedEvaluations: number;
  completedEvaluationsCount: number;
  pendingEvaluationsCount: number;
  evaluatedSessionsCount: number;
  pendingEvaluationSessionsCount: number;
  pastMissingEvalCount: number;
}

export interface TeacherComplianceSummary {
  teacherKey: string;
  teacherId?: string;
  teacherUid?: string;
  teacherName: string;
  specialty?: string;
  totalSessionsToday: number;
  linksUploadedCount: number;
  onTimeLinkUploadsCount: number;
  onTimeLinkRatePercent: number | null;
  expectedEvaluationsCount: number;
  completedEvaluationsCount: number;
  evaluationCompletionRatePercent: number | null;
  approachingMissingLinkCount: number;
  pastMissingEvaluationCount: number;
  totalAlertsCount: number;
  complianceState: 'compliant' | 'attention' | 'alert';
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isSameLocalCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function buildDailySessionMonitorItems(params: {
  enrollments: ClassEnrollment[];
  courseGroups?: CourseGroup[];
  studentEvaluations?: StudentEvaluationRecord[];
  logsByEnrollment?: Record<string, LessonAttendanceLog[]>;
  teachers?: AcademyTeacher[];
  academyUid?: string;
  now?: Date;
  approachingWindowMinutes?: number;
}): DailySessionMonitorSummary {
  const now = params.now ?? new Date();
  const windowMins = Math.max(
    15,
    params.approachingWindowMinutes ?? DEFAULT_APPROACHING_SESSION_WINDOW_MINUTES
  );
  const nowMs = now.getTime();
  const evaluations = params.studentEvaluations || [];
  const logsByEnrollment = params.logsByEnrollment || {};
  const teachers = params.teachers || [];
  const items: DailySessionMonitorItem[] = [];
  const seenKeys = new Set<string>();

  const resolveTeacherName = (teacherId?: string, teacherUid?: string, fallbackName?: string) => {
    if (fallbackName) return fallbackName;
    const match = teachers.find(
      (t) => (teacherId && t.id === teacherId) || (teacherUid && t.teacher_uid === teacherUid)
    );
    return match?.teacher_name;
  };

  const pushItem = (
    item: Omit<
      DailySessionMonitorItem,
      'minutesUntilStart' | 'alertLevel' | 'isPastSession' | 'missingEvaluationAlert' | 'onTimeLinkUpload'
    >
  ) => {
    if (seenKeys.has(item.key)) return;
    seenKeys.add(item.key);
    const minutesUntilStart = Math.round((item.scheduledAt.getTime() - nowMs) / 60_000);
    const sessionEndMs = item.scheduledAt.getTime() + Math.max(15, item.durationMinutes) * 60_000;
    const isPastSession = nowMs > sessionEndMs;
    const isApproachingOrActive =
      !item.isCompletedSession &&
      minutesUntilStart <= windowMins &&
      minutesUntilStart >= -Math.max(30, item.durationMinutes);
    const alertLevel: DailySessionMonitorAlertLevel =
      item.linkStatus === 'link_uploaded'
        ? 'link_uploaded'
        : isApproachingOrActive
        ? 'approaching_missing_link'
        : 'pending_link';

    const onTimeLinkUpload =
      item.linkStatus === 'link_uploaded' &&
      (!item.linkUploadedAt || item.linkUploadedAt.getTime() <= item.scheduledAt.getTime());

    const missingEvaluationAlert =
      (isPastSession || Boolean(item.isCompletedSession)) &&
      item.expectedEvaluationsCount > 0 &&
      item.evaluationStatus !== 'completed';

    items.push({
      ...item,
      minutesUntilStart,
      alertLevel,
      onTimeLinkUpload,
      isPastSession,
      missingEvaluationAlert,
    });
  };

  const resolveEnrollmentEvaluation = (
    enr: ClassEnrollment,
    scheduledAt: Date,
    sessionDateKey: string
  ): {
    evaluationStatus: SessionEvaluationStatus;
    expectedEvaluationsCount: number;
    completedEvaluationsCount: number;
  } => {
    const logs = logsByEnrollment[enr.id] || [];
    const sameDayLogs = logs.filter((l) => isSameLocalCalendarDay(l.joined_at, scheduledAt));
    const hasCompletedLog = sameDayLogs.some(
      (l) => hasLessonFollowUpContent(l) || typeof l.student_rating === 'number'
    );
    const hasStudentEval = evaluations.some(
      (ev) =>
        ev.group_id === enr.id &&
        ev.student_id === enr.student_id &&
        ev.session_date === sessionDateKey
    );
    if (hasCompletedLog || hasStudentEval) {
      return {
        evaluationStatus: 'completed',
        expectedEvaluationsCount: 1,
        completedEvaluationsCount: 1,
      };
    }
    if (sameDayLogs.length > 0) {
      return {
        evaluationStatus: 'partial',
        expectedEvaluationsCount: 1,
        completedEvaluationsCount: 0,
      };
    }
    return {
      evaluationStatus: 'pending',
      expectedEvaluationsCount: 1,
      completedEvaluationsCount: 0,
    };
  };

  const resolveGroupEvaluation = (
    grp: CourseGroup,
    sessionDateKey: string
  ): {
    evaluationStatus: SessionEvaluationStatus;
    expectedEvaluationsCount: number;
    completedEvaluationsCount: number;
  } => {
    const memberSet = new Set(grp.member_ids);
    const expectedEvaluationsCount = memberSet.size;
    const evaluatedStudentIds = new Set<string>();
    for (const ev of evaluations) {
      if (ev.group_id !== grp.id || ev.session_date !== sessionDateKey) continue;
      if (expectedEvaluationsCount === 0 || memberSet.has(ev.student_id)) {
        evaluatedStudentIds.add(ev.student_id);
      }
    }
    const completedEvaluationsCount = evaluatedStudentIds.size;
    if (expectedEvaluationsCount === 0) {
      return {
        evaluationStatus: completedEvaluationsCount > 0 ? 'completed' : 'pending',
        expectedEvaluationsCount: 0,
        completedEvaluationsCount,
      };
    }
    if (completedEvaluationsCount >= expectedEvaluationsCount) {
      return {
        evaluationStatus: 'completed',
        expectedEvaluationsCount,
        completedEvaluationsCount: expectedEvaluationsCount,
      };
    }
    if (completedEvaluationsCount > 0) {
      return {
        evaluationStatus: 'partial',
        expectedEvaluationsCount,
        completedEvaluationsCount,
      };
    }
    return {
      evaluationStatus: 'pending',
      expectedEvaluationsCount,
      completedEvaluationsCount: 0,
    };
  };

  for (const enr of params.enrollments) {
    if (enr.is_deleted || enr.provider_hidden) continue;
    if (params.academyUid && enr.provider_id !== params.academyUid) continue;
    if (enr.payment_status !== 'approved') continue;

    const baseStatus = resolveSessionLinkStatus(enr);
    const allScheduled = (enr.scheduled_sessions || []).filter((s) => s.status !== 'cancelled');
    const isLegacyCompleted = enr.attendance_status === 'completed';

    if (allScheduled.length > 0) {
      const anySessionHasExplicitUpload = (enr.scheduled_sessions || []).some(
        (item) => item.link_status === 'link_uploaded'
      );
      let matchedToday = false;
      for (const s of allScheduled) {
        if (!s.scheduled_at || Number.isNaN(s.scheduled_at.getTime())) continue;
        const isToday = isSameLocalCalendarDay(s.scheduled_at, now);
        const diffMins = (s.scheduled_at.getTime() - nowMs) / 60_000;
        const inDailyScope =
          isToday ||
          (s.status !== 'completed' &&
            diffMins >= -Math.max(30, s.duration_minutes) &&
            diffMins <= windowMins);
        if (!inDailyScope) continue;
        matchedToday = true;
        const status: SessionLinkStatus =
          s.link_status === 'link_uploaded'
            ? 'link_uploaded'
            : s.link_status === 'pending_link'
            ? 'pending_link'
            : anySessionHasExplicitUpload
            ? 'pending_link'
            : baseStatus;
        const sessionDateKey = formatLocalDateKey(s.scheduled_at);
        const evalStats = resolveEnrollmentEvaluation(enr, s.scheduled_at, sessionDateKey);

        pushItem({
          key: `enr:${enr.id}:${s.id}`,
          sourceType: 'enrollment',
          sourceId: enr.id,
          sessionId: s.id,
          title: enr.listing_title,
          participantLabel: enr.student_name,
          teacherId: enr.assigned_teacher_id,
          teacherUid: enr.assigned_teacher_uid,
          teacherName: resolveTeacherName(
            enr.assigned_teacher_id,
            enr.assigned_teacher_uid,
            enr.assigned_teacher_name
          ),
          substituteTeacherId:
            enr.substitute_teacher_uid &&
            (!enr.substitute_session_date || enr.substitute_session_date === sessionDateKey)
              ? enr.substitute_teacher_id
              : undefined,
          substituteTeacherUid:
            enr.substitute_teacher_uid &&
            (!enr.substitute_session_date || enr.substitute_session_date === sessionDateKey)
              ? enr.substitute_teacher_uid
              : undefined,
          substituteTeacherName:
            enr.substitute_teacher_uid &&
            (!enr.substitute_session_date || enr.substitute_session_date === sessionDateKey)
              ? resolveTeacherName(
                  enr.substitute_teacher_id,
                  enr.substitute_teacher_uid,
                  enr.substitute_teacher_name
                )
              : undefined,
          substituteSessionDate: enr.substitute_session_date,
          scheduledAt: s.scheduled_at,
          sessionDateKey,
          durationMinutes: s.duration_minutes || enr.duration_minutes || 60,
          linkStatus: status,
          linkUploadedAt:
            s.link_uploaded_at ||
            (status === 'link_uploaded' ? enr.link_uploaded_at : undefined),
          isCompletedSession: s.status === 'completed' || isLegacyCompleted,
          ...evalStats,
        });
      }
      if (matchedToday) continue;
    }

    if (isLegacyCompleted && !isSameLocalCalendarDay(enr.scheduled_time, now)) continue;
    if (!enr.scheduled_time || Number.isNaN(enr.scheduled_time.getTime())) continue;
    const isToday = isSameLocalCalendarDay(enr.scheduled_time, now);
    const diffMins = (enr.scheduled_time.getTime() - nowMs) / 60_000;
    const inDailyScope =
      isToday ||
      (!isLegacyCompleted &&
        diffMins >= -Math.max(30, enr.duration_minutes || 60) &&
        diffMins <= windowMins);
    if (!inDailyScope) continue;

    const sessionDateKey = formatLocalDateKey(enr.scheduled_time);
    const evalStats = resolveEnrollmentEvaluation(enr, enr.scheduled_time, sessionDateKey);

    pushItem({
      key: `enr:${enr.id}`,
      sourceType: 'enrollment',
      sourceId: enr.id,
      title: enr.listing_title,
      participantLabel: enr.student_name,
      teacherId: enr.assigned_teacher_id,
      teacherUid: enr.assigned_teacher_uid,
      teacherName: resolveTeacherName(
        enr.assigned_teacher_id,
        enr.assigned_teacher_uid,
        enr.assigned_teacher_name
      ),
      substituteTeacherId:
        enr.substitute_teacher_uid &&
        (!enr.substitute_session_date || enr.substitute_session_date === sessionDateKey)
          ? enr.substitute_teacher_id
          : undefined,
      substituteTeacherUid:
        enr.substitute_teacher_uid &&
        (!enr.substitute_session_date || enr.substitute_session_date === sessionDateKey)
          ? enr.substitute_teacher_uid
          : undefined,
      substituteTeacherName:
        enr.substitute_teacher_uid &&
        (!enr.substitute_session_date || enr.substitute_session_date === sessionDateKey)
          ? resolveTeacherName(
              enr.substitute_teacher_id,
              enr.substitute_teacher_uid,
              enr.substitute_teacher_name
            )
          : undefined,
      substituteSessionDate: enr.substitute_session_date,
      scheduledAt: enr.scheduled_time,
      sessionDateKey,
      durationMinutes: enr.duration_minutes || 60,
      linkStatus: baseStatus,
      linkUploadedAt: enr.link_uploaded_at,
      isCompletedSession: isLegacyCompleted,
      ...evalStats,
    });
  }

  for (const grp of params.courseGroups || []) {
    if (grp.is_deleted) continue;
    if (params.academyUid && grp.provider_id !== params.academyUid) continue;
    if (!grp.next_session_at || Number.isNaN(grp.next_session_at.getTime())) continue;
    const dur = grp.duration_minutes || 60;
    const diffMins = (grp.next_session_at.getTime() - nowMs) / 60_000;
    const inDailyScope =
      isSameLocalCalendarDay(grp.next_session_at, now) ||
      (diffMins >= -Math.max(30, dur) && diffMins <= windowMins);
    if (!inDailyScope) continue;

    const sessionDateKey = formatLocalDateKey(grp.next_session_at);
    const evalStats = resolveGroupEvaluation(grp, sessionDateKey);

    pushItem({
      key: `grp:${grp.id}`,
      sourceType: 'course_group',
      sourceId: grp.id,
      groupId: grp.id,
      title: grp.title,
      participantLabel: `${grp.member_names.length} · ${grp.member_names.slice(0, 2).join(', ')}`,
      teacherId: grp.assigned_teacher_id,
      teacherUid: grp.assigned_teacher_uid,
      teacherName: resolveTeacherName(
        grp.assigned_teacher_id,
        grp.assigned_teacher_uid,
        grp.assigned_teacher_name
      ),
      substituteTeacherId:
        grp.substitute_teacher_uid &&
        (!grp.substitute_session_date || grp.substitute_session_date === sessionDateKey)
          ? grp.substitute_teacher_id
          : undefined,
      substituteTeacherUid:
        grp.substitute_teacher_uid &&
        (!grp.substitute_session_date || grp.substitute_session_date === sessionDateKey)
          ? grp.substitute_teacher_uid
          : undefined,
      substituteTeacherName:
        grp.substitute_teacher_uid &&
        (!grp.substitute_session_date || grp.substitute_session_date === sessionDateKey)
          ? resolveTeacherName(
              grp.substitute_teacher_id,
              grp.substitute_teacher_uid,
              grp.substitute_teacher_name
            )
          : undefined,
      substituteSessionDate: grp.substitute_session_date,
      scheduledAt: grp.next_session_at,
      sessionDateKey,
      durationMinutes: dur,
      linkStatus: resolveSessionLinkStatus(grp),
      linkUploadedAt: grp.link_uploaded_at,
      ...evalStats,
    });
  }

  items.sort((a, b) => {
    const urgencyRank = (item: DailySessionMonitorItem) => {
      if (item.alertLevel === 'approaching_missing_link') return 0;
      if (item.missingEvaluationAlert) return 1;
      if (item.alertLevel === 'pending_link') return 2;
      return 3;
    };
    const rDiff = urgencyRank(a) - urgencyRank(b);
    if (rDiff !== 0) return rDiff;
    return a.scheduledAt.getTime() - b.scheduledAt.getTime();
  });

  const uploadedCount = items.filter((i) => i.linkStatus === 'link_uploaded').length;
  const pendingCount = items.filter((i) => i.linkStatus === 'pending_link').length;
  const approachingMissingCount = items.filter(
    (i) => i.alertLevel === 'approaching_missing_link'
  ).length;
  const totalExpectedEvaluations = items.reduce((acc, i) => acc + i.expectedEvaluationsCount, 0);
  const completedEvaluationsCount = items.reduce(
    (acc, i) => acc + i.completedEvaluationsCount,
    0
  );
  const pendingEvaluationsCount = Math.max(0, totalExpectedEvaluations - completedEvaluationsCount);
  const evaluatedSessionsCount = items.filter(
    (i) => i.expectedEvaluationsCount > 0 && i.evaluationStatus === 'completed'
  ).length;
  const pendingEvaluationSessionsCount = items.filter(
    (i) => i.expectedEvaluationsCount > 0 && i.evaluationStatus !== 'completed'
  ).length;
  const pastMissingEvalCount = items.filter((i) => i.missingEvaluationAlert).length;

  return {
    items,
    totalCount: items.length,
    uploadedCount,
    pendingCount,
    approachingMissingCount,
    totalExpectedEvaluations,
    completedEvaluationsCount,
    pendingEvaluationsCount,
    evaluatedSessionsCount,
    pendingEvaluationSessionsCount,
    pastMissingEvalCount,
  };
}

export function buildTeacherComplianceSummaries(params: {
  monitorItems: DailySessionMonitorItem[];
  teachers?: AcademyTeacher[];
  unassignedLabel?: string;
}): TeacherComplianceSummary[] {
  const teachers = params.teachers || [];
  const buckets = new Map<
    string,
    {
      teacherKey: string;
      teacherId?: string;
      teacherUid?: string;
      teacherName: string;
      specialty?: string;
      items: DailySessionMonitorItem[];
    }
  >();

  for (const t of teachers) {
    if (t.status === 'inactive') continue;
    buckets.set(`tch:${t.id}`, {
      teacherKey: t.id,
      teacherId: t.id,
      teacherUid: t.teacher_uid,
      teacherName: t.teacher_name,
      specialty: t.specialty,
      items: [],
    });
  }

  const findBucketKeyForItem = (item: DailySessionMonitorItem): string => {
    if (item.teacherId && buckets.has(`tch:${item.teacherId}`)) {
      return `tch:${item.teacherId}`;
    }
    if (item.teacherUid) {
      const matched = teachers.find((t) => t.teacher_uid === item.teacherUid);
      if (matched && buckets.has(`tch:${matched.id}`)) {
        return `tch:${matched.id}`;
      }
      return `uid:${item.teacherUid}`;
    }
    if (item.teacherId) return `tch:${item.teacherId}`;
    return 'unassigned';
  };

  for (const item of params.monitorItems) {
    const key = findBucketKeyForItem(item);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        teacherKey: key,
        teacherId: item.teacherId,
        teacherUid: item.teacherUid,
        teacherName:
          item.teacherName || params.unassignedLabel || 'Academy Admin (Unassigned)',
        items: [],
      };
      buckets.set(key, bucket);
    }
    bucket.items.push(item);
  }

  const summaries: TeacherComplianceSummary[] = [];
  for (const bucket of buckets.values()) {
    const totalSessionsToday = bucket.items.length;
    const linksUploadedCount = bucket.items.filter(
      (i) => i.linkStatus === 'link_uploaded'
    ).length;
    const onTimeLinkUploadsCount = bucket.items.filter((i) => i.onTimeLinkUpload).length;
    const onTimeLinkRatePercent =
      totalSessionsToday > 0
        ? Math.round((onTimeLinkUploadsCount / totalSessionsToday) * 100)
        : null;
    const expectedEvaluationsCount = bucket.items.reduce(
      (acc, i) => acc + i.expectedEvaluationsCount,
      0
    );
    const completedEvaluationsCount = bucket.items.reduce(
      (acc, i) => acc + i.completedEvaluationsCount,
      0
    );
    const evaluationCompletionRatePercent =
      expectedEvaluationsCount > 0
        ? Math.round((completedEvaluationsCount / expectedEvaluationsCount) * 100)
        : null;
    const approachingMissingLinkCount = bucket.items.filter(
      (i) => i.alertLevel === 'approaching_missing_link'
    ).length;
    const pastMissingEvaluationCount = bucket.items.filter(
      (i) => i.missingEvaluationAlert
    ).length;
    const totalAlertsCount = approachingMissingLinkCount + pastMissingEvaluationCount;

    const hasPendingToday = bucket.items.some(
      (i) =>
        i.linkStatus === 'pending_link' ||
        (i.expectedEvaluationsCount > 0 && i.evaluationStatus !== 'completed')
    );

    const complianceState: TeacherComplianceSummary['complianceState'] =
      totalAlertsCount > 0 ? 'alert' : hasPendingToday ? 'attention' : 'compliant';

    summaries.push({
      teacherKey: bucket.teacherKey,
      teacherId: bucket.teacherId,
      teacherUid: bucket.teacherUid,
      teacherName: bucket.teacherName,
      specialty: bucket.specialty,
      totalSessionsToday,
      linksUploadedCount,
      onTimeLinkUploadsCount,
      onTimeLinkRatePercent,
      expectedEvaluationsCount,
      completedEvaluationsCount,
      evaluationCompletionRatePercent,
      approachingMissingLinkCount,
      pastMissingEvaluationCount,
      totalAlertsCount,
      complianceState,
    });
  }

  summaries.sort((a, b) => {
    if (b.totalAlertsCount !== a.totalAlertsCount) {
      return b.totalAlertsCount - a.totalAlertsCount;
    }
    if (b.totalSessionsToday !== a.totalSessionsToday) {
      return b.totalSessionsToday - a.totalSessionsToday;
    }
    return a.teacherName.localeCompare(b.teacherName);
  });

  return summaries;
}

export function isSubstituteTeacherAssignment(
  item: { assigned_teacher_uid?: string; substitute_teacher_uid?: string },
  teacherUid: string
): boolean {
  const uid = String(teacherUid || '').trim();
  if (!uid) return false;
  return item.substitute_teacher_uid === uid && item.assigned_teacher_uid !== uid;
}

export function filterIsolatedGroupsForTeacher(params: {
  groups: CourseGroup[];
  teacherUid: string;
  academyId?: string;
  includeOwnedBySelf?: boolean;
  excludeSelfOwned?: boolean;
}): CourseGroup[] {
  const uid = String(params.teacherUid || '').trim();
  if (!uid) return [];
  return params.groups.filter((g) => {
    if (g.is_deleted) return false;
    if (params.academyId && g.provider_id !== params.academyId) return false;
    if (params.excludeSelfOwned && g.provider_id === uid) return false;
    if (g.assigned_teacher_uid === uid) return true;
    if (g.substitute_teacher_uid === uid) return true;
    if (params.includeOwnedBySelf && g.provider_id === uid) return true;
    return false;
  });
}

export function filterIsolatedEnrollmentsForTeacher(params: {
  enrollments: ClassEnrollment[];
  teacherUid: string;
  academyId?: string;
  excludeSelfOwned?: boolean;
}): ClassEnrollment[] {
  const uid = String(params.teacherUid || '').trim();
  if (!uid) return [];
  return params.enrollments.filter((e) => {
    if (e.is_deleted || e.provider_hidden) return false;
    if (params.academyId && e.provider_id !== params.academyId) return false;
    if (params.excludeSelfOwned && e.provider_id === uid) return false;
    return e.assigned_teacher_uid === uid || e.substitute_teacher_uid === uid;
  });
}

export function filterIsolatedEvaluationsForActor(params: {
  evaluations: StudentEvaluationRecord[];
  actorUid: string;
  mode: 'teacher' | 'academy';
  groupId?: string;
  studentId?: string;
}): StudentEvaluationRecord[] {
  const uid = String(params.actorUid || '').trim();
  if (!uid) return [];
  const filtered = params.evaluations.filter((ev) => {
    if (params.groupId && ev.group_id !== params.groupId) return false;
    if (params.studentId && ev.student_id !== params.studentId) return false;
    if (params.mode === 'academy') {
      return ev.academy_id === uid || ev.provider_id === uid;
    }
    return ev.teacher_uid === uid || ev.original_teacher_uid === uid;
  });
  return sortStudentEvaluationsChronologically(filtered);
}

export function sortStudentEvaluationsChronologically(
  evaluations: StudentEvaluationRecord[]
): StudentEvaluationRecord[] {
  return [...evaluations].sort((a, b) => {
    const dateCmp = b.session_date.localeCompare(a.session_date);
    if (dateCmp !== 0) return dateCmp;
    return b.updated_at.getTime() - a.updated_at.getTime();
  });
}

export interface NormalizedEvaluationInput {
  valid: boolean;
  sessionDate: string;
  attendanceStatus: EvaluationAttendanceStatus;
  performanceRating: EvaluationPerformanceRating;
  numericScore?: number;
  notes: string;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
}

export function formatStudentEvaluationError(
  result: Pick<NormalizedEvaluationInput, 'errorKey' | 'errorAr' | 'errorEn'>,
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

export function validateAndNormalizeStudentEvaluation(input: {
  sessionDate: string;
  attendanceStatus: string;
  performanceRating: string;
  numericScore?: number | string | null;
  notes?: string;
}): NormalizedEvaluationInput {
  const dateStr = String(input.sessionDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return {
      valid: false,
      sessionDate: '',
      attendanceStatus: 'present',
      performanceRating: 'good',
      notes: '',
      errorKey: 'evalErrInvalidDate',
      errorAr: 'يرجى تحديد تاريخ صحيح للحصة (YYYY-MM-DD).',
      errorEn: 'Please provide a valid session date (YYYY-MM-DD).',
    };
  }

  const attendanceStatus: EvaluationAttendanceStatus =
    input.attendanceStatus === 'absent' || input.attendanceStatus === 'late'
      ? input.attendanceStatus
      : input.attendanceStatus === 'present'
      ? 'present'
      : 'present';

  if (!['present', 'absent', 'late'].includes(input.attendanceStatus)) {
    return {
      valid: false,
      sessionDate: dateStr,
      attendanceStatus: 'present',
      performanceRating: 'good',
      notes: '',
      errorKey: 'evalErrInvalidRating',
      errorAr: 'يرجى اختيار حالة الحضور (حاضر / غائب / متأخر).',
      errorEn: 'Please choose an attendance status (Present / Absent / Late).',
    };
  }

  if (!['excellent', 'good', 'needs_followup'].includes(input.performanceRating)) {
    return {
      valid: false,
      sessionDate: dateStr,
      attendanceStatus,
      performanceRating: 'good',
      notes: '',
      errorKey: 'evalErrInvalidRating',
      errorAr: 'يرجى اختيار تقييم الأداء والمشاركة.',
      errorEn: 'Please choose a performance and participation rating.',
    };
  }
  const performanceRating = input.performanceRating as EvaluationPerformanceRating;

  let numericScore: number | undefined;
  if (
    input.numericScore !== undefined &&
    input.numericScore !== null &&
    String(input.numericScore).trim() !== ''
  ) {
    const num = Number(input.numericScore);
    if (!Number.isFinite(num) || num < 1 || num > 5) {
      return {
        valid: false,
        sessionDate: dateStr,
        attendanceStatus,
        performanceRating,
        notes: '',
        errorKey: 'evalErrInvalidScore',
        errorAr: 'الدرجة الرقمية يجب أن تكون بين 1 و 5.',
        errorEn: 'Numeric score must be between 1 and 5.',
      };
    }
    numericScore = Math.round(num * 10) / 10;
  }

  const notes = String(input.notes || '').trim();
  if (Array.from(notes).length > 1500) {
    return {
      valid: false,
      sessionDate: dateStr,
      attendanceStatus,
      performanceRating,
      numericScore,
      notes,
      errorKey: 'evalErrNotesTooLong',
      errorAr: 'ملاحظات المدرس يجب ألا تتجاوز 1500 حرف.',
      errorEn: 'Teacher notes must not exceed 1500 characters.',
    };
  }

  return {
    valid: true,
    sessionDate: dateStr,
    attendanceStatus,
    performanceRating,
    numericScore,
    notes,
  };
}

export interface StudentEvaluationSummary {
  totalCount: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  averageScore: number | null;
  latestRating: EvaluationPerformanceRating | null;
  latestDate: string | null;
}

export function computeStudentEvaluationSummary(
  evaluations: StudentEvaluationRecord[]
): StudentEvaluationSummary {
  if (evaluations.length === 0) {
    return {
      totalCount: 0,
      presentCount: 0,
      absentCount: 0,
      lateCount: 0,
      averageScore: null,
      latestRating: null,
      latestDate: null,
    };
  }
  const sorted = sortStudentEvaluationsChronologically(evaluations);
  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const ev of sorted) {
    if (ev.attendance_status === 'present') presentCount += 1;
    else if (ev.attendance_status === 'absent') absentCount += 1;
    else if (ev.attendance_status === 'late') lateCount += 1;
    if (typeof ev.numeric_score === 'number' && Number.isFinite(ev.numeric_score)) {
      scoreSum += ev.numeric_score;
      scoreCount += 1;
    }
  }

  return {
    totalCount: sorted.length,
    presentCount,
    absentCount,
    lateCount,
    averageScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
    latestRating: sorted[0].performance_rating,
    latestDate: sorted[0].session_date,
  };
}
