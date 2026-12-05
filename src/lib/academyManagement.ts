import type {
  AcademyTeacher,
  ClassEnrollment,
  LessonAttendanceLog,
  TeacherStudentDossier,
} from '../types/sila';
import {
  computePackageStats,
  getEnrollmentContinuityAlert,
  hasPendingFollowUp,
  isDossierPaymentDue,
} from './classroomManagement';

export type AcademyDashboardFilter =
  | 'all'
  | 'trials'
  | 'unassigned'
  | 'consecutive_absences'
  | 'renewal_alerts'
  | 'needs_followup'
  | 'low_package'
  | 'payment_due'
  | 'pending_approval';

export interface TrialFunnelMetrics {
  totalTrials: number;
  scheduledTrials: number;
  completedTrials: number;
  convertedTrials: number;
  droppedTrials: number;
  conversionRatePercent: number;
}

export interface TeacherDeliverySummary {
  teacher: AcademyTeacher;
  assignedEnrollmentsCount: number;
  activeStudentsCount: number;
  deliveredSessionsCount: number;
  trialsCount: number;
  convertedTrialsCount: number;
}

export interface AcademyDashboardMetrics {
  activeTeachersCount: number;
  totalTeachersCount: number;
  activeStudentsCount: number;
  totalDeliveredSessions: number;
  totalRemainingSessions: number;
  unassignedEnrollmentsCount: number;
  pendingFollowupsCount: number;
  unpaidOrPartialCount: number;
  consecutiveAbsencesCount: number;
  renewalAlertsCount: number;
  trials: TrialFunnelMetrics;
}

export function isTrialEnrollment(
  enrollment: Pick<ClassEnrollment, 'enrollment_type' | 'trial_status'>
): boolean {
  return (
    enrollment.enrollment_type === 'trial' ||
    enrollment.trial_status === 'scheduled' ||
    enrollment.trial_status === 'completed' ||
    enrollment.trial_status === 'dropped' ||
    enrollment.trial_status === 'converted'
  );
}

export function computeTrialMetrics(enrollments: ClassEnrollment[]): TrialFunnelMetrics {
  const active = enrollments.filter((e) => !e.is_deleted && !e.provider_hidden);
  let scheduledTrials = 0;
  let completedTrials = 0;
  let convertedTrials = 0;
  let droppedTrials = 0;

  for (const enr of active) {
    if (!isTrialEnrollment(enr)) continue;
    const status = enr.trial_status || (enr.enrollment_type === 'trial' ? 'scheduled' : 'none');
    if (status === 'converted') {
      convertedTrials += 1;
    } else if (status === 'completed') {
      completedTrials += 1;
    } else if (status === 'dropped') {
      droppedTrials += 1;
    } else if (status === 'scheduled' || enr.enrollment_type === 'trial') {
      scheduledTrials += 1;
    }
  }

  const totalTrials = scheduledTrials + completedTrials + convertedTrials + droppedTrials;
  const conversionRatePercent =
    totalTrials > 0 ? Math.round((convertedTrials / totalTrials) * 100) : 0;

  return {
    totalTrials,
    scheduledTrials,
    completedTrials,
    convertedTrials,
    droppedTrials,
    conversionRatePercent,
  };
}

export function doesLogBelongToTeacher(
  log: Pick<LessonAttendanceLog, 'teacher_id' | 'assigned_teacher_uid'>,
  teacher: Pick<AcademyTeacher, 'id' | 'teacher_uid'>
): boolean {
  if (log.teacher_id) {
    return log.teacher_id === teacher.id;
  }
  if (teacher.teacher_uid && log.assigned_teacher_uid && log.assigned_teacher_uid === teacher.teacher_uid) {
    return true;
  }
  return false;
}

export function doesEnrollmentBelongToTeacher(
  enrollment: Pick<ClassEnrollment, 'assigned_teacher_id' | 'assigned_teacher_uid'>,
  teacher: Pick<AcademyTeacher, 'id' | 'teacher_uid'>
): boolean {
  if (enrollment.assigned_teacher_id && enrollment.assigned_teacher_id === teacher.id) {
    return true;
  }
  if (
    teacher.teacher_uid &&
    enrollment.assigned_teacher_uid &&
    enrollment.assigned_teacher_uid === teacher.teacher_uid
  ) {
    return true;
  }
  return false;
}

export function computeTeacherDeliveryStats(
  teachers: AcademyTeacher[],
  enrollments: ClassEnrollment[],
  logsByEnrollment: Record<string, LessonAttendanceLog[]>
): TeacherDeliverySummary[] {
  const activeEnrollments = enrollments.filter((e) => !e.is_deleted && !e.provider_hidden);

  return teachers.map((teacher) => {
    const assigned = activeEnrollments.filter((e) => doesEnrollmentBelongToTeacher(e, teacher));
    const uniqueStudentIds = new Set(assigned.map((e) => e.student_id));
    let deliveredSessionsCount = 0;

    // Count sessions explicitly logged for this teacher across all enrollments (preserves history even after reassignment),
    // and fall back to enrollment.sessions_consumed when no lesson_logs have been fetched yet for an assigned enrollment.
    for (const enr of activeEnrollments) {
      const logs = logsByEnrollment[enr.id];
      if (Array.isArray(logs) && logs.length > 0) {
        const attributedLogs = logs.filter((l) => {
          if (l.attendance !== 'present') return false;
          if (l.teacher_id || l.assigned_teacher_uid) {
            return doesLogBelongToTeacher(l, teacher);
          }
          // Legacy logs without teacher attribution belong to the currently assigned teacher
          return doesEnrollmentBelongToTeacher(enr, teacher);
        });
        deliveredSessionsCount += attributedLogs.length;
      } else if (doesEnrollmentBelongToTeacher(enr, teacher)) {
        const stats = computePackageStats(enr, logs);
        deliveredSessionsCount += stats.consumedSessions;
      }
    }

    const trials = assigned.filter(isTrialEnrollment);
    const convertedTrialsCount = trials.filter((e) => e.trial_status === 'converted').length;

    return {
      teacher,
      assignedEnrollmentsCount: assigned.length,
      activeStudentsCount: uniqueStudentIds.size,
      deliveredSessionsCount,
      trialsCount: trials.length,
      convertedTrialsCount,
    };
  });
}

export function computeAcademyDashboardMetrics(
  teachers: AcademyTeacher[],
  enrollments: ClassEnrollment[],
  logsByEnrollment: Record<string, LessonAttendanceLog[]>,
  dossiersByEnrollment: Record<string, TeacherStudentDossier | undefined>
): AcademyDashboardMetrics {
  const active = enrollments.filter((e) => !e.is_deleted && !e.provider_hidden);
  let totalDeliveredSessions = 0;
  let totalRemainingSessions = 0;
  let unassignedEnrollmentsCount = 0;
  let pendingFollowupsCount = 0;
  let unpaidOrPartialCount = 0;
  let consecutiveAbsencesCount = 0;
  let renewalAlertsCount = 0;

  for (const enr of active) {
    const logs = logsByEnrollment[enr.id];
    const stats = computePackageStats(enr, logs);
    const continuity = getEnrollmentContinuityAlert(enr, logs);
    totalDeliveredSessions += stats.consumedSessions;
    if (enr.attendance_status !== 'completed' && enr.attendance_status !== 'missed') {
      totalRemainingSessions += stats.remainingSessions;
    }
    if (!enr.assigned_teacher_id && !enr.assigned_teacher_uid) {
      unassignedEnrollmentsCount += 1;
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
    activeTeachersCount: teachers.filter((t) => t.status === 'active').length,
    totalTeachersCount: teachers.length,
    activeStudentsCount: active.length,
    totalDeliveredSessions,
    totalRemainingSessions,
    unassignedEnrollmentsCount,
    pendingFollowupsCount,
    unpaidOrPartialCount,
    consecutiveAbsencesCount,
    renewalAlertsCount,
    trials: computeTrialMetrics(active),
  };
}

export function filterAcademyEnrollments(
  enrollments: ClassEnrollment[],
  options: {
    filter: AcademyDashboardFilter;
    teacherFilterId?: string;
    teachers?: AcademyTeacher[];
    searchQuery: string;
  },
  logsByEnrollment: Record<string, LessonAttendanceLog[]>,
  dossiersByEnrollment: Record<string, TeacherStudentDossier | undefined>
): ClassEnrollment[] {
  const q = options.searchQuery.trim().toLowerCase();
  const selectedTeacher =
    options.teacherFilterId && options.teacherFilterId !== 'all'
      ? (options.teachers || []).find((t) => t.id === options.teacherFilterId)
      : undefined;

  return enrollments.filter((enr) => {
    if (enr.is_deleted || enr.provider_hidden) return false;

    if (options.teacherFilterId && options.teacherFilterId !== 'all') {
      if (selectedTeacher) {
        if (!doesEnrollmentBelongToTeacher(enr, selectedTeacher)) return false;
      } else if (enr.assigned_teacher_id !== options.teacherFilterId) {
        return false;
      }
    }

    if (q) {
      const hay = `${enr.student_name} ${enr.listing_title} ${enr.assigned_teacher_name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    switch (options.filter) {
      case 'all':
        return true;
      case 'trials':
        return isTrialEnrollment(enr);
      case 'unassigned':
        return !enr.assigned_teacher_id && !enr.assigned_teacher_uid;
      case 'consecutive_absences':
        return getEnrollmentContinuityAlert(enr, logsByEnrollment[enr.id]).hasConsecutiveAbsences;
      case 'renewal_alerts':
        return getEnrollmentContinuityAlert(enr, logsByEnrollment[enr.id]).isOverdueForRenewal;
      case 'pending_approval':
        return enr.payment_status === 'pending_approval';
      case 'needs_followup':
        return hasPendingFollowUp(enr, logsByEnrollment[enr.id]);
      case 'low_package': {
        const stats = computePackageStats(enr, logsByEnrollment[enr.id]);
        return stats.isLowBalance && enr.attendance_status !== 'completed';
      }
      case 'payment_due':
        return isDossierPaymentDue(enr, dossiersByEnrollment[enr.id]);
      default:
        return true;
    }
  });
}

const JOIN_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateAcademyJoinCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    const idx = Math.floor(Math.random() * JOIN_CODE_CHARSET.length);
    suffix += JOIN_CODE_CHARSET[idx];
  }
  return `SILA-${suffix}`;
}

export function normalizeAcademyJoinCode(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, '');
  if (!cleaned) return '';
  if (!cleaned.startsWith('SILA-') && /^[A-Z0-9]{6}$/.test(cleaned)) {
    return `SILA-${cleaned}`;
  }
  return cleaned;
}

export function isValidAcademyJoinCodeFormat(code: string): boolean {
  return /^[A-Z0-9_-]{4,32}$/.test(code);
}

export type TeacherIdentifierKind = 'empty' | 'email' | 'username' | 'uid' | 'invalid';

export function classifyTeacherIdentifierInput(raw: string): {
  kind: TeacherIdentifierKind;
  normalized: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'empty', normalized: '' };
  }
  const emailCandidate =
    trimmed.startsWith('@') && trimmed.slice(1).includes('@')
      ? trimmed.slice(1).trim()
      : trimmed;
  if (emailCandidate.includes('@') && !emailCandidate.startsWith('@')) {
    const lowerEmail = emailCandidate.toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lowerEmail) && lowerEmail.length <= 200) {
      return { kind: 'email', normalized: lowerEmail };
    }
    return { kind: 'invalid', normalized: trimmed };
  }
  if (trimmed.startsWith('@')) {
    const uname = trimmed.slice(1).trim().toLowerCase();
    if (/^[a-z0-9._]{3,30}$/.test(uname) && /[a-z0-9]/.test(uname)) {
      return { kind: 'username', normalized: uname };
    }
    return { kind: 'invalid', normalized: trimmed };
  }
  if (/^[a-z0-9._]{3,30}$/.test(trimmed) && /[a-z0-9]/.test(trimmed)) {
    return { kind: 'username', normalized: trimmed };
  }
  if (/^[a-zA-Z0-9_-]{8,128}$/.test(trimmed)) {
    return { kind: 'uid', normalized: trimmed };
  }
  return { kind: 'invalid', normalized: trimmed };
}

export function isAcademyTeacherMembershipActive(
  teacher: Pick<AcademyTeacher, 'status'> | undefined | null
): boolean {
  return teacher?.status === 'active';
}

export function isAcademyAssignedEnrollmentForTeacher(
  enrollment: Pick<
    ClassEnrollment,
    'assigned_teacher_uid' | 'provider_id' | 'is_deleted' | 'provider_hidden'
  >,
  teacherUid: string
): boolean {
  return Boolean(
    teacherUid &&
      enrollment.assigned_teacher_uid === teacherUid &&
      enrollment.provider_id !== teacherUid &&
      !enrollment.is_deleted &&
      !enrollment.provider_hidden
  );
}

export function isAcademyTeacherChatThread(listingId?: string | null): boolean {
  return listingId === 'academy_teacher_chat';
}

