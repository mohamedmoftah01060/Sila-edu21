import type {
  ClassEnrollment,
  ScheduledSessionItem,
  WeeklyScheduleConfig,
} from '../types/sila';

export interface ParsedTimeHHMM {
  hour: number;
  minute: number;
}

export interface ScheduleConflict {
  candidateSessionNumber?: number;
  candidateStart: Date;
  candidateDurationMinutes: number;
  conflictingEnrollmentId: string;
  conflictingStudentName: string;
  conflictingListingTitle: string;
  conflictingTeacherName?: string;
  conflictingStart: Date;
  conflictingDurationMinutes: number;
  reasons: Array<'teacher' | 'student'>;
}

export function parseTimeHHMM(raw: string): ParsedTimeHHMM | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(raw || '').trim());
  if (!match) return null;
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

export function parseLocalDateInput(raw: Date | string): Date | null {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return new Date(raw.getFullYear(), raw.getMonth(), raw.getDate(), 0, 0, 0, 0);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw || '').trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const parsed = new Date(year, month, day, 0, 0, 0, 0);
    if (!Number.isNaN(parsed.getTime()) && parsed.getMonth() === month && parsed.getDate() === day) {
      return parsed;
    }
  }
  const fallback = new Date(raw);
  if (Number.isNaN(fallback.getTime())) return null;
  return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate(), 0, 0, 0, 0);
}

export function normalizeWeekdaysList(weekdays: number[]): number[] {
  const unique = new Set<number>();
  for (const d of weekdays) {
    const num = Number(d);
    if (Number.isInteger(num) && num >= 0 && num <= 6) {
      unique.add(num);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function generateWeeklySessionOccurrences(params: {
  weekdays: number[];
  time: string;
  durationMinutes: number;
  totalSessions: number;
  startDate: Date | string;
  startSessionNumber?: number;
}): ScheduledSessionItem[] {
  const validDays = normalizeWeekdaysList(params.weekdays);
  const parsedTime = parseTimeHHMM(params.time);
  const baseDate = parseLocalDateInput(params.startDate);
  if (validDays.length === 0 || !parsedTime || !baseDate) {
    return [];
  }

  const count = Math.max(1, Math.min(200, Math.round(Number(params.totalSessions) || 1)));
  const duration = Math.max(15, Math.min(480, Math.round(Number(params.durationMinutes) || 60)));
  const startNum = Math.max(1, Math.round(Number(params.startSessionNumber) || 1));

  const daySet = new Set(validDays);
  const result: ScheduledSessionItem[] = [];
  const cursor = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 0, 0, 0, 0);

  for (let offset = 0; offset < 730 && result.length < count; offset += 1) {
    const candidate = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() + offset,
      parsedTime.hour,
      parsedTime.minute,
      0,
      0
    );
    if (daySet.has(candidate.getDay())) {
      const sessionNumber = startNum + result.length;
      result.push({
        id: `ses_${sessionNumber}`,
        session_number: sessionNumber,
        scheduled_at: candidate,
        duration_minutes: duration,
        status: 'scheduled',
      });
    }
  }

  return result;
}

export function doTimeRangesOverlap(
  startA: Date,
  durationMinutesA: number,
  startB: Date,
  durationMinutesB: number
): boolean {
  const aStart = startA.getTime();
  const bStart = startB.getTime();
  if (Number.isNaN(aStart) || Number.isNaN(bStart)) return false;
  const durA = Math.max(1, Number(durationMinutesA) || 60) * 60 * 1000;
  const durB = Math.max(1, Number(durationMinutesB) || 60) * 60 * 1000;
  const aEnd = aStart + durA;
  const bEnd = bStart + durB;
  return aStart < bEnd && bStart < aEnd;
}

export function getActiveScheduledWindows(
  enrollment: Pick<
    ClassEnrollment,
    'is_deleted' | 'attendance_status' | 'scheduled_time' | 'duration_minutes' | 'scheduled_sessions'
  >
): Array<{ sessionId?: string; sessionNumber?: number; start: Date; durationMinutes: number }> {
  if (enrollment.is_deleted || enrollment.attendance_status === 'completed') {
    return [];
  }
  const sessions = Array.isArray(enrollment.scheduled_sessions)
    ? enrollment.scheduled_sessions.filter(
        (s) =>
          (s.status === 'scheduled' || s.status === 'postponed') &&
          s.scheduled_at instanceof Date &&
          !Number.isNaN(s.scheduled_at.getTime())
      )
    : [];

  if (sessions.length > 0) {
    return sessions.map((s) => ({
      sessionId: s.id,
      sessionNumber: s.session_number,
      start: s.scheduled_at,
      durationMinutes: s.duration_minutes || enrollment.duration_minutes || 60,
    }));
  }

  if (enrollment.scheduled_time instanceof Date && !Number.isNaN(enrollment.scheduled_time.getTime())) {
    return [
      {
        start: enrollment.scheduled_time,
        durationMinutes: enrollment.duration_minutes || 60,
      },
    ];
  }
  return [];
}

function isTeacherScheduleMatch(
  target: {
    providerId?: string;
    assignedTeacherUid?: string;
    assignedTeacherId?: string;
  },
  existing: Pick<ClassEnrollment, 'provider_id' | 'assigned_teacher_uid' | 'assigned_teacher_id'>
): boolean {
  if (target.assignedTeacherUid || target.assignedTeacherId) {
    if (
      target.assignedTeacherUid &&
      (existing.assigned_teacher_uid === target.assignedTeacherUid ||
        (!existing.assigned_teacher_uid && existing.provider_id === target.assignedTeacherUid))
    ) {
      return true;
    }
    if (target.assignedTeacherId && existing.assigned_teacher_id === target.assignedTeacherId) {
      return true;
    }
    return false;
  }

  if (target.providerId) {
    if (
      !existing.assigned_teacher_uid &&
      !existing.assigned_teacher_id &&
      existing.provider_id === target.providerId
    ) {
      return true;
    }
    if (existing.assigned_teacher_uid === target.providerId) {
      return true;
    }
  }

  return false;
}

export function detectScheduleConflicts(params: {
  candidateSessions: Array<{
    id?: string;
    session_number?: number;
    scheduled_at: Date;
    duration_minutes: number;
    status?: ScheduledSessionItem['status'];
  }>;
  targetEnrollment?: Pick<
    ClassEnrollment,
    'id' | 'provider_id' | 'student_id' | 'assigned_teacher_uid' | 'assigned_teacher_id'
  >;
  providerId?: string;
  studentId?: string;
  assignedTeacherUid?: string;
  assignedTeacherId?: string;
  allEnrollments: ClassEnrollment[];
}): ScheduleConflict[] {
  const effectiveProviderId = params.providerId ?? params.targetEnrollment?.provider_id;
  const effectiveStudentId = params.studentId ?? params.targetEnrollment?.student_id;
  const effectiveAssignedUid =
    params.assignedTeacherUid ?? params.targetEnrollment?.assigned_teacher_uid;
  const effectiveAssignedId =
    params.assignedTeacherId ?? params.targetEnrollment?.assigned_teacher_id;
  const excludeEnrollmentId = params.targetEnrollment?.id;

  const activeCandidates = params.candidateSessions.filter(
    (s) =>
      (!s.status || s.status === 'scheduled' || s.status === 'postponed') &&
      s.scheduled_at instanceof Date &&
      !Number.isNaN(s.scheduled_at.getTime())
  );
  if (activeCandidates.length === 0) return [];

  const conflicts: ScheduleConflict[] = [];

  for (const enr of params.allEnrollments) {
    if (enr.id === excludeEnrollmentId) continue;
    if (enr.is_deleted || enr.attendance_status === 'completed') continue;

    const sameStudent = Boolean(effectiveStudentId && enr.student_id === effectiveStudentId);
    const sameTeacher = isTeacherScheduleMatch(
      {
        providerId: effectiveProviderId,
        assignedTeacherUid: effectiveAssignedUid,
        assignedTeacherId: effectiveAssignedId,
      },
      enr
    );

    if (!sameStudent && !sameTeacher) continue;

    const reasons: Array<'teacher' | 'student'> = [];
    if (sameTeacher) reasons.push('teacher');
    if (sameStudent) reasons.push('student');

    const windows = getActiveScheduledWindows(enr);
    for (const candidate of activeCandidates) {
      const candidateDuration = Math.max(15, Number(candidate.duration_minutes) || 60);
      for (const win of windows) {
        if (doTimeRangesOverlap(candidate.scheduled_at, candidateDuration, win.start, win.durationMinutes)) {
          conflicts.push({
            candidateSessionNumber: candidate.session_number,
            candidateStart: candidate.scheduled_at,
            candidateDurationMinutes: candidateDuration,
            conflictingEnrollmentId: enr.id,
            conflictingStudentName: enr.student_name,
            conflictingListingTitle: enr.listing_title,
            conflictingTeacherName: enr.assigned_teacher_name || enr.provider_name,
            conflictingStart: win.start,
            conflictingDurationMinutes: win.durationMinutes,
            reasons,
          });
        }
      }
    }
  }

  return conflicts.sort((a, b) => a.candidateStart.getTime() - b.candidateStart.getTime());
}

export function computeNextScheduledDate(
  sessions: ScheduledSessionItem[],
  now: Date = new Date()
): Date | null {
  const active = sessions
    .filter(
      (s) =>
        (s.status === 'scheduled' || s.status === 'postponed') &&
        s.scheduled_at instanceof Date &&
        !Number.isNaN(s.scheduled_at.getTime())
    )
    .sort((a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime());

  if (active.length === 0) return null;
  const nowMs = now.getTime();
  const upcoming = active.find((s) => s.scheduled_at.getTime() >= nowMs - 15 * 60 * 1000);
  return (upcoming || active[0]).scheduled_at;
}

export function postponeSingleSessionOccurrence(params: {
  sessions: ScheduledSessionItem[];
  sessionId: string;
  newDateTime: Date;
  note?: string;
  now?: Date;
}): {
  updatedSessions: ScheduledSessionItem[];
  updatedSession: ScheduledSessionItem | null;
  nextScheduledTime: Date | null;
} {
  if (Number.isNaN(params.newDateTime.getTime())) {
    return {
      updatedSessions: params.sessions,
      updatedSession: null,
      nextScheduledTime: computeNextScheduledDate(params.sessions, params.now),
    };
  }

  let found: ScheduledSessionItem | null = null;
  const cleanNote = params.note?.trim();

  const updatedSessions = params.sessions
    .map((item) => {
      if (item.id !== params.sessionId) return item;
      const nextItem: ScheduledSessionItem = {
        ...item,
        original_at: item.original_at || item.scheduled_at,
        scheduled_at: params.newDateTime,
        status: 'postponed',
        ...(cleanNote ? { note: cleanNote } : item.note ? { note: item.note } : {}),
      };
      found = nextItem;
      return nextItem;
    })
    .sort((a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime());

  return {
    updatedSessions,
    updatedSession: found,
    nextScheduledTime: computeNextScheduledDate(updatedSessions, params.now),
  };
}

export function getNextUpcomingScheduledSession(
  enrollment: Pick<ClassEnrollment, 'scheduled_sessions'>,
  now: Date = new Date()
): ScheduledSessionItem | null {
  const sessions = Array.isArray(enrollment.scheduled_sessions)
    ? enrollment.scheduled_sessions.filter(
        (s) =>
          (s.status === 'scheduled' || s.status === 'postponed') &&
          s.scheduled_at instanceof Date &&
          !Number.isNaN(s.scheduled_at.getTime())
      )
    : [];
  if (sessions.length === 0) return null;
  const sorted = [...sessions].sort((a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime());
  const nowMs = now.getTime();
  return sorted.find((s) => s.scheduled_at.getTime() >= nowMs - 15 * 60 * 1000) || sorted[0];
}

export function buildDefaultWeeklyScheduleConfig(
  enrollment: Pick<ClassEnrollment, 'scheduled_time' | 'duration_minutes' | 'weekly_schedule'>
): WeeklyScheduleConfig {
  if (enrollment.weekly_schedule) {
    return {
      enabled: enrollment.weekly_schedule.enabled,
      weekdays: normalizeWeekdaysList(enrollment.weekly_schedule.weekdays),
      time: enrollment.weekly_schedule.time,
      duration_minutes: enrollment.weekly_schedule.duration_minutes,
      start_date: enrollment.weekly_schedule.start_date,
    };
  }
  const base =
    enrollment.scheduled_time instanceof Date && !Number.isNaN(enrollment.scheduled_time.getTime())
      ? enrollment.scheduled_time
      : new Date();
  const yyyy = base.getFullYear();
  const mm = String(base.getMonth() + 1).padStart(2, '0');
  const dd = String(base.getDate()).padStart(2, '0');
  const hh = String(base.getHours()).padStart(2, '0');
  const min = String(base.getMinutes()).padStart(2, '0');
  return {
    enabled: false,
    weekdays: [base.getDay()],
    time: `${hh}:${min}`,
    duration_minutes: enrollment.duration_minutes || 60,
    start_date: `${yyyy}-${mm}-${dd}`,
  };
}
