import type { CourseGroup, GroupLeaderboardEntry, GroupPointActionType, GroupPointEvent } from '../types/sila';

export const POINTS_ATTENDANCE_ONTIME = 10;
export const POINTS_HOMEWORK_COMPLETED = 10;
export const POINTS_EXCELLENT_EVALUATION = 15;

export function getPointsForAction(action: GroupPointActionType): number {
  switch (action) {
    case 'attendance':
      return POINTS_ATTENDANCE_ONTIME;
    case 'homework':
      return POINTS_HOMEWORK_COMPLETED;
    case 'excellent_eval':
      return POINTS_EXCELLENT_EVALUATION;
    default:
      return 0;
  }
}

export function formatMonthKey(date: Date = new Date()): string {
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = safe.getUTCFullYear();
  const month = String(safe.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function sanitizePointKeySegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'unknown';
}

export function buildDeterministicPointEventId(
  action: GroupPointActionType,
  referenceKey: string,
  studentId: string
): string {
  const prefix =
    action === 'attendance' ? 'att' : action === 'homework' ? 'hw' : 'exc';
  return `${prefix}_${sanitizePointKeySegment(referenceKey)}_${sanitizePointKeySegment(studentId)}`;
}

export function isOnTimeAttendance(
  joinedAt: Date,
  scheduledSessionAt?: Date,
  graceMinutes: number = 15
): boolean {
  if (Number.isNaN(joinedAt.getTime())) return false;
  if (!scheduledSessionAt || Number.isNaN(scheduledSessionAt.getTime())) return true;
  const maxAllowedMs = scheduledSessionAt.getTime() + Math.max(0, graceMinutes) * 60_000;
  return joinedAt.getTime() <= maxAllowedMs;
}

export function isLeaderboardEnabledForGroup(group?: Pick<CourseGroup, 'showLeaderboard'> | null): boolean {
  return group?.showLeaderboard !== false;
}

export function canUserToggleLeaderboard(
  group: Pick<CourseGroup, 'provider_id' | 'assigned_teacher_uid'> | null | undefined,
  userId?: string | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!group || !userId) return false;
  if (isSuperAdmin) return true;
  return group.provider_id === userId || group.assigned_teacher_uid === userId;
}

export function computeTopMonthlyStudents(params: {
  events: GroupPointEvent[];
  group?: Pick<CourseGroup, 'member_ids' | 'member_names'> | null;
  monthKey?: string;
  limit?: number;
}): GroupLeaderboardEntry[] {
  const { events, group, monthKey = formatMonthKey(), limit = 3 } = params;
  const memberNameById = new Map<string, string>();
  if (group?.member_ids) {
    group.member_ids.forEach((id, idx) => {
      const cleanName = group.member_names?.[idx]?.trim();
      if (id && cleanName) memberNameById.set(id, cleanName);
    });
  }

  const totals = new Map<
    string,
    {
      studentId: string;
      studentName: string;
      points: number;
      attendancePoints: number;
      homeworkPoints: number;
      excellentPoints: number;
      eventsCount: number;
    }
  >();

  for (const ev of events) {
    if (!ev || !ev.studentId || ev.points <= 0) continue;
    if (monthKey && ev.monthKey !== monthKey) continue;
    if (group?.member_ids?.length && !group.member_ids.includes(ev.studentId)) continue;

    const existing = totals.get(ev.studentId) ?? {
      studentId: ev.studentId,
      studentName: memberNameById.get(ev.studentId) || ev.studentName || ev.studentId,
      points: 0,
      attendancePoints: 0,
      homeworkPoints: 0,
      excellentPoints: 0,
      eventsCount: 0,
    };

    existing.points += ev.points;
    existing.eventsCount += 1;
    if (ev.action === 'attendance') existing.attendancePoints += ev.points;
    else if (ev.action === 'homework') existing.homeworkPoints += ev.points;
    else if (ev.action === 'excellent_eval') existing.excellentPoints += ev.points;
    if (!existing.studentName && ev.studentName) {
      existing.studentName = ev.studentName;
    }

    totals.set(ev.studentId, existing);
  }

  const sorted = Array.from(totals.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.excellentPoints !== a.excellentPoints) return b.excellentPoints - a.excellentPoints;
    if (b.eventsCount !== a.eventsCount) return b.eventsCount - a.eventsCount;
    return a.studentName.localeCompare(b.studentName);
  });

  const capped = limit > 0 ? sorted.slice(0, limit) : sorted;
  return capped.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

export function computeStudentMonthlyPoints(
  events: GroupPointEvent[],
  studentId: string,
  monthKey: string = formatMonthKey()
): number {
  if (!studentId) return 0;
  let total = 0;
  for (const ev of events) {
    if (ev.studentId === studentId && (!monthKey || ev.monthKey === monthKey) && ev.points > 0) {
      total += ev.points;
    }
  }
  return total;
}
