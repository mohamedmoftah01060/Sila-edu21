import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoAttendanceLogId,
  computePackageStats,
  computePaymentBalance,
  computeTeacherDashboardMetrics,
  filterTeacherEnrollments,
  findMatchingApprovedEnrollmentForRoom,
  getConsecutiveAbsencesCount,
  getEnrollmentContinuityAlert,
  hasConsecutiveAbsences,
  hasPendingFollowUp,
  POST_LESSON_QUICK_PRESETS,
  shouldAutoRecordAttendance,
} from './classroomManagement';
import type {
  ClassEnrollment,
  LessonAttendanceLog,
  MeetingRoom,
  TeacherStudentDossier,
} from '../types/sila';

function makeEnrollment(overrides: Partial<ClassEnrollment> = {}): ClassEnrollment {
  const now = new Date('2026-11-26T10:00:00Z');
  return {
    id: 'enr_1',
    listing_id: 'lst_1',
    listing_title: 'Arabic Grammar Intensive',
    student_id: 'stu_1',
    student_name: 'Omar Hassan',
    provider_id: 'tch_1',
    provider_name: 'Mr. Tariq',
    scheduled_time: now,
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: true,
    package_total_sessions: 8,
    sessions_consumed: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeLog(overrides: Partial<LessonAttendanceLog> = {}): LessonAttendanceLog {
  const now = new Date('2026-11-26T10:00:00Z');
  return {
    id: 'att_1',
    enrollment_id: 'enr_1',
    listing_id: 'lst_1',
    provider_id: 'tch_1',
    student_id: 'stu_1',
    session_number: 1,
    source: 'auto_join',
    attendance: 'present',
    joined_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('computePackageStats computes consumed, remaining, and low-balance flags accurately', () => {
  const enr = makeEnrollment({ package_total_sessions: 4, sessions_consumed: 0 });
  const logs = [
    makeLog({ id: 'l1', session_number: 1, attendance: 'present' }),
    makeLog({ id: 'l2', session_number: 2, attendance: 'present' }),
    makeLog({ id: 'l3', session_number: 3, attendance: 'absent' }),
    makeLog({ id: 'l4', session_number: 4, attendance: 'present' }),
  ];

  const stats = computePackageStats(enr, logs);
  assert.equal(stats.totalSessions, 4);
  assert.equal(stats.consumedSessions, 3);
  assert.equal(stats.remainingSessions, 1);
  assert.equal(stats.progressPercent, 75);
  assert.equal(stats.isLowBalance, true);
  assert.equal(stats.isExhausted, false);

  const exhaustedStats = computePackageStats(
    makeEnrollment({ package_total_sessions: 2 }),
    [
      makeLog({ id: 'a', session_number: 1, attendance: 'present' }),
      makeLog({ id: 'b', session_number: 2, attendance: 'present' }),
      makeLog({ id: 'c', session_number: 3, attendance: 'present' }),
    ]
  );
  assert.equal(exhaustedStats.remainingSessions, 0);
  assert.equal(exhaustedStats.isExhausted, true);
  assert.equal(exhaustedStats.progressPercent, 100);

  const twoRemainingStats = computePackageStats(
    makeEnrollment({ package_total_sessions: 8, sessions_consumed: 6 }),
    []
  );
  assert.equal(twoRemainingStats.remainingSessions, 2);
  assert.equal(twoRemainingStats.isLowBalance, true);
  assert.equal(twoRemainingStats.isExhausted, false);
});

test('shouldAutoRecordAttendance prevents duplicate logs inside the same session window', () => {
  const firstJoin = new Date('2026-11-26T12:00:00Z').getTime();
  const initialDecision = shouldAutoRecordAttendance([], firstJoin, 90);
  assert.equal(initialDecision.shouldRecord, true);
  assert.equal(initialDecision.nextSessionNumber, 1);
  assert.match(initialDecision.deterministicLogId, /^att_\d+$/);

  const existing = [
    makeLog({
      id: initialDecision.deterministicLogId,
      session_number: 1,
      joined_at: new Date(firstJoin),
    }),
  ];

  // Re-joining 25 minutes later should not double-count
  const duplicateDecision = shouldAutoRecordAttendance(existing, firstJoin + 25 * 60 * 1000, 90);
  assert.equal(duplicateDecision.shouldRecord, false);
  assert.equal(duplicateDecision.recentLog?.session_number, 1);

  // Joining 3 hours later starts session 2
  const nextSessionDecision = shouldAutoRecordAttendance(existing, firstJoin + 180 * 60 * 1000, 90);
  assert.equal(nextSessionDecision.shouldRecord, true);
  assert.equal(nextSessionDecision.nextSessionNumber, 2);
  assert.notEqual(
    buildAutoAttendanceLogId(firstJoin, 90),
    buildAutoAttendanceLogId(firstJoin + 180 * 60 * 1000, 90)
  );
});

test('findMatchingApprovedEnrollmentForRoom matches active approved enrollment unambiguously', () => {
  const room: MeetingRoom = {
    id: 'mtg_1',
    title: 'Physics Revision',
    sender_id: 'tch_1',
    sender_name: 'Mr. Tariq',
    target_type: 'individual',
    recipient_ids: ['stu_1'],
    recipient_names: ['Omar'],
    has_link: true,
    created_at: new Date(),
    updated_at: new Date(),
  };

  const single = [
    makeEnrollment({ id: 'enr_p', listing_title: 'Physics Grade 12', payment_status: 'approved' }),
  ];
  assert.equal(findMatchingApprovedEnrollmentForRoom(room, 'stu_1', single)?.id, 'enr_p');

  // If teacher is the one clicking join, never record student attendance
  assert.equal(findMatchingApprovedEnrollmentForRoom(room, 'tch_1', single), null);

  // Pending approval enrollment should NOT auto-record attendance
  const pendingOnly = [makeEnrollment({ payment_status: 'pending_approval' })];
  assert.equal(findMatchingApprovedEnrollmentForRoom(room, 'stu_1', pendingOnly), null);

  // Multiple enrollments disambiguated by title hint
  const multi = [
    makeEnrollment({ id: 'enr_math', listing_title: 'Algebra Basics' }),
    makeEnrollment({ id: 'enr_phys', listing_title: 'Physics' }),
  ];
  assert.equal(findMatchingApprovedEnrollmentForRoom(room, 'stu_1', multi)?.id, 'enr_phys');
});

test('computePaymentBalance calculates remaining balance and suggested ledger status', () => {
  assert.deepEqual(computePaymentBalance(1200, 1200), {
    agreedFee: 1200,
    paidAmount: 1200,
    balanceDue: 0,
    suggestedStatus: 'paid',
  });
  assert.deepEqual(computePaymentBalance(1200, 500), {
    agreedFee: 1200,
    paidAmount: 500,
    balanceDue: 700,
    suggestedStatus: 'partial',
  });
  assert.deepEqual(computePaymentBalance(1200, 0), {
    agreedFee: 1200,
    paidAmount: 0,
    balanceDue: 1200,
    suggestedStatus: 'unpaid',
  });
});

test('computeTeacherDashboardMetrics and filterTeacherEnrollments surface actionable items', () => {
  const e1 = makeEnrollment({
    id: 'e1',
    student_name: 'Salma',
    package_total_sessions: 4,
    attendance_status: 'attended',
  });
  const e2 = makeEnrollment({
    id: 'e2',
    student_name: 'Youssef',
    package_total_sessions: 8,
    payment_status: 'pending_approval',
  });

  const logsByEnr: Record<string, LessonAttendanceLog[]> = {
    e1: [
      makeLog({ id: 'l1', enrollment_id: 'e1', session_number: 1, attendance: 'present' }),
      makeLog({ id: 'l2', enrollment_id: 'e1', session_number: 2, attendance: 'present' }),
      makeLog({ id: 'l3', enrollment_id: 'e1', session_number: 3, attendance: 'present' }),
    ],
    e2: [],
  };

  const dossiersByEnr: Record<string, TeacherStudentDossier> = {
    e1: {
      enrollment_id: 'e1',
      provider_id: 'tch_1',
      student_id: 'stu_1',
      payment_ledger_status: 'partial',
      agreed_fee: 1000,
      paid_amount: 600,
      currency: 'EGP',
      updated_at: new Date(),
    },
  };

  assert.equal(hasPendingFollowUp(e1, logsByEnr.e1), true);

  const metrics = computeTeacherDashboardMetrics([e1, e2], logsByEnr, dossiersByEnr);
  assert.equal(metrics.activeStudentsCount, 2);
  assert.equal(metrics.totalRemainingSessions, 1 + 8);
  assert.equal(metrics.pendingFollowupsCount, 1);
  assert.equal(metrics.unpaidOrPartialCount, 2);

  assert.equal(
    filterTeacherEnrollments([e1, e2], 'low_package', '', logsByEnr, dossiersByEnr).length,
    1
  );
  assert.equal(
    filterTeacherEnrollments([e1, e2], 'needs_followup', 'sal', logsByEnr, dossiersByEnr)[0]?.id,
    'e1'
  );
  assert.equal(
    filterTeacherEnrollments([e1, e2], 'pending_approval', '', logsByEnr, dossiersByEnr)[0]?.id,
    'e2'
  );
});

test('getConsecutiveAbsencesCount, continuity alerts, and quick presets work accurately', () => {
  assert.ok(POST_LESSON_QUICK_PRESETS.length >= 4);

  const twoConsecutiveAbsences = [
    makeLog({ id: 's1', session_number: 1, attendance: 'present' }),
    makeLog({ id: 's2', session_number: 2, attendance: 'absent' }),
    makeLog({ id: 's3', session_number: 3, attendance: 'absent' }),
  ];
  assert.equal(getConsecutiveAbsencesCount(twoConsecutiveAbsences), 2);
  assert.equal(hasConsecutiveAbsences(twoConsecutiveAbsences, 2), true);

  const brokenStreak = [
    makeLog({ id: 's1', session_number: 1, attendance: 'absent' }),
    makeLog({ id: 's2', session_number: 2, attendance: 'absent' }),
    makeLog({ id: 's3', session_number: 3, attendance: 'present' }),
  ];
  assert.equal(getConsecutiveAbsencesCount(brokenStreak), 0);
  assert.equal(hasConsecutiveAbsences(brokenStreak, 2), false);

  const enrAlert = makeEnrollment({
    id: 'e_alert',
    package_total_sessions: 4,
    renewal_request_status: 'pending',
  });
  const alert = getEnrollmentContinuityAlert(enrAlert, twoConsecutiveAbsences);
  assert.equal(alert.hasConsecutiveAbsences, true);
  assert.equal(alert.hasPendingRenewalRequest, true);
  assert.equal(alert.isOverdueForRenewal, true);
  assert.equal(alert.needsAttention, true);

  const filteredAbsence = filterTeacherEnrollments(
    [enrAlert],
    'consecutive_absences',
    '',
    { e_alert: twoConsecutiveAbsences },
    {}
  );
  assert.equal(filteredAbsence.length, 1);

  const filteredRenewal = filterTeacherEnrollments(
    [enrAlert],
    'renewal_alerts',
    '',
    { e_alert: twoConsecutiveAbsences },
    {}
  );
  assert.equal(filteredRenewal.length, 1);
});
