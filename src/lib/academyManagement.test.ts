import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AcademyTeacher,
  ClassEnrollment,
  LessonAttendanceLog,
  TeacherStudentDossier,
} from '../types/sila';
import {
  classifyTeacherIdentifierInput,
  computeAcademyDashboardMetrics,
  computeTeacherDeliveryStats,
  computeTrialMetrics,
  filterAcademyEnrollments,
  generateAcademyJoinCode,
  isAcademyAssignedEnrollmentForTeacher,
  isAcademyTeacherChatThread,
  isAcademyTeacherMembershipActive,
  isValidAcademyJoinCodeFormat,
  normalizeAcademyJoinCode,
} from './academyManagement';
import { findMatchingApprovedEnrollmentForRoom } from './classroomManagement';

const baseDate = new Date('2026-11-20T14:00:00Z');

function makeTeacher(overrides: Partial<AcademyTeacher> = {}): AcademyTeacher {
  return {
    id: 'tch_1',
    academy_id: 'acad_1',
    academy_name: 'Al-Noor Academy',
    teacher_name: 'Ustadha Mariam',
    specialty: 'Arabic & Tajweed',
    teacher_uid: 'uid_mariam',
    status: 'active',
    created_at: baseDate,
    updated_at: baseDate,
    ...overrides,
  };
}

function makeEnrollment(overrides: Partial<ClassEnrollment> = {}): ClassEnrollment {
  return {
    id: 'enr_1',
    listing_id: 'lst_1',
    listing_title: 'Arabic Track',
    student_id: 'stu_1',
    student_name: 'Omar',
    provider_id: 'acad_1',
    provider_name: 'Al-Noor Academy',
    scheduled_time: baseDate,
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: true,
    package_total_sessions: 8,
    sessions_consumed: 0,
    created_at: baseDate,
    updated_at: baseDate,
    ...overrides,
  };
}

function makeLog(overrides: Partial<LessonAttendanceLog> = {}): LessonAttendanceLog {
  return {
    id: 'log_1',
    enrollment_id: 'enr_1',
    listing_id: 'lst_1',
    provider_id: 'acad_1',
    student_id: 'stu_1',
    session_number: 1,
    source: 'auto_join',
    attendance: 'present',
    joined_at: baseDate,
    created_at: baseDate,
    updated_at: baseDate,
    ...overrides,
  };
}

test('computeTrialMetrics calculates trial funnel and conversion rate', () => {
  const enrollments = [
    makeEnrollment({ id: 'e1', enrollment_type: 'trial', trial_status: 'scheduled' }),
    makeEnrollment({ id: 'e2', enrollment_type: 'trial', trial_status: 'completed' }),
    makeEnrollment({ id: 'e3', enrollment_type: 'package', trial_status: 'converted' }),
    makeEnrollment({ id: 'e4', enrollment_type: 'trial', trial_status: 'dropped' }),
    makeEnrollment({ id: 'e5', enrollment_type: 'package', trial_status: 'none' }),
  ];

  const metrics = computeTrialMetrics(enrollments);
  assert.equal(metrics.totalTrials, 4);
  assert.equal(metrics.scheduledTrials, 1);
  assert.equal(metrics.completedTrials, 1);
  assert.equal(metrics.convertedTrials, 1);
  assert.equal(metrics.droppedTrials, 1);
  assert.equal(metrics.conversionRatePercent, 25);
});

test('computeTeacherDeliveryStats attributes historical logs per teacher accurately', () => {
  const t1 = makeTeacher({ id: 'tch_1', teacher_uid: 'uid_t1', teacher_name: 'Teacher A' });
  const t2 = makeTeacher({ id: 'tch_2', teacher_uid: 'uid_t2', teacher_name: 'Teacher B' });

  // Student moved from Teacher A to Teacher B after 2 sessions
  const e1 = makeEnrollment({
    id: 'e1',
    assigned_teacher_id: 'tch_2',
    assigned_teacher_uid: 'uid_t2',
    assigned_teacher_name: 'Teacher B',
    enrollment_type: 'package',
    trial_status: 'converted',
  });
  // Unlogged fallback enrollment assigned to Teacher A
  const e2 = makeEnrollment({
    id: 'e2',
    student_id: 'stu_2',
    assigned_teacher_id: 'tch_1',
    assigned_teacher_uid: 'uid_t1',
    assigned_teacher_name: 'Teacher A',
    sessions_consumed: 3,
    enrollment_type: 'trial',
    trial_status: 'scheduled',
  });

  const logsByEnrollment: Record<string, LessonAttendanceLog[]> = {
    e1: [
      makeLog({ id: 'l1', teacher_id: 'tch_1', assigned_teacher_uid: 'uid_t1', attendance: 'present' }),
      makeLog({ id: 'l2', teacher_id: 'tch_1', assigned_teacher_uid: 'uid_t2', attendance: 'present', session_number: 2 }),
      makeLog({ id: 'l3', teacher_id: 'tch_2', assigned_teacher_uid: 'uid_t2', attendance: 'present', session_number: 3 }),
      makeLog({ id: 'l4', teacher_id: 'tch_2', assigned_teacher_uid: 'uid_t2', attendance: 'absent', session_number: 4 }),
    ],
  };

  const summaries = computeTeacherDeliveryStats([t1, t2], [e1, e2], logsByEnrollment);
  assert.equal(summaries[0].deliveredSessionsCount, 5); // 2 logged + 3 fallback
  assert.equal(summaries[0].trialsCount, 1);
  assert.equal(summaries[1].deliveredSessionsCount, 1); // 1 present (1 absent ignored)
  assert.equal(summaries[1].convertedTrialsCount, 1);
});

test('computeAcademyDashboardMetrics and filterAcademyEnrollments isolate trials, unassigned, and teacher filters', () => {
  const t1 = makeTeacher({ id: 'tch_1', teacher_uid: 'uid_t1', status: 'active' });
  const t2 = makeTeacher({ id: 'tch_2', teacher_uid: 'uid_t2', status: 'inactive' });

  const e1 = makeEnrollment({
    id: 'e1',
    student_name: 'Layla',
    assigned_teacher_id: 'tch_1',
    assigned_teacher_uid: 'uid_t1',
    assigned_teacher_name: 'Ustadha Mariam',
    package_total_sessions: 8,
    sessions_consumed: 7,
    enrollment_type: 'trial',
    trial_status: 'completed',
  });
  const e2 = makeEnrollment({
    id: 'e2',
    student_id: 'stu_2',
    student_name: 'Kareem',
    package_total_sessions: 4,
    sessions_consumed: 0,
    payment_status: 'pending_approval',
  });

  const dossiers: Record<string, TeacherStudentDossier | undefined> = {
    e1: {
      enrollment_id: 'e1',
      provider_id: 'acad_1',
      student_id: 'stu_1',
      payment_ledger_status: 'partial',
      agreed_fee: 1000,
      paid_amount: 500,
      currency: 'EGP',
      updated_at: baseDate,
    },
  };

  const metrics = computeAcademyDashboardMetrics([t1, t2], [e1, e2], {}, dossiers);
  assert.equal(metrics.activeTeachersCount, 1);
  assert.equal(metrics.totalTeachersCount, 2);
  assert.equal(metrics.unassignedEnrollmentsCount, 1);
  assert.equal(metrics.totalDeliveredSessions, 7);
  assert.equal(metrics.totalRemainingSessions, 5);
  assert.equal(metrics.unpaidOrPartialCount, 2);
  assert.equal(metrics.trials.totalTrials, 1);

  assert.deepEqual(
    filterAcademyEnrollments([e1, e2], { filter: 'unassigned', searchQuery: '' }, {}, dossiers).map((x) => x.id),
    ['e2']
  );
  assert.deepEqual(
    filterAcademyEnrollments([e1, e2], { filter: 'trials', teacherFilterId: 'tch_1', teachers: [t1, t2], searchQuery: '' }, {}, dossiers).map((x) => x.id),
    ['e1']
  );
});

test('findMatchingApprovedEnrollmentForRoom matches rooms created by an assigned academy teacher', () => {
  const enr = makeEnrollment({
    id: 'enr_acad',
    provider_id: 'acad_1',
    assigned_teacher_uid: 'uid_teacher_1',
    student_id: 'stu_1',
    payment_status: 'approved',
  });

  const matched = findMatchingApprovedEnrollmentForRoom(
    { sender_id: 'uid_teacher_1', title: 'Arabic Session' },
    'stu_1',
    [enr]
  );
  assert.equal(matched?.id, 'enr_acad');
});

test('academy join code generation, normalization, and identifier classification behave deterministically', () => {
  const generated = generateAcademyJoinCode();
  assert.equal(isValidAcademyJoinCodeFormat(generated), true);
  assert.ok(generated.startsWith('SILA-'));

  assert.equal(normalizeAcademyJoinCode('  ab34cd  '), 'SILA-AB34CD');
  assert.equal(normalizeAcademyJoinCode('sila–xy98kz'), 'SILA-XY98KZ');
  assert.equal(isValidAcademyJoinCodeFormat('SILA-XY98KZ'), true);

  assert.deepEqual(classifyTeacherIdentifierInput(''), { kind: 'empty', normalized: '' });
  assert.deepEqual(classifyTeacherIdentifierInput('  Teacher@Example.COM '), {
    kind: 'email',
    normalized: 'teacher@example.com',
  });
  assert.deepEqual(classifyTeacherIdentifierInput('@Ustadha_Sara'), {
    kind: 'username',
    normalized: 'ustadha_sara',
  });
  assert.deepEqual(classifyTeacherIdentifierInput('ustadha_sara'), {
    kind: 'username',
    normalized: 'ustadha_sara',
  });
  assert.deepEqual(classifyTeacherIdentifierInput('@ahmed.ali'), {
    kind: 'username',
    normalized: 'ahmed.ali',
  });
  assert.deepEqual(classifyTeacherIdentifierInput('ahmed.ali'), {
    kind: 'username',
    normalized: 'ahmed.ali',
  });
  assert.deepEqual(classifyTeacherIdentifierInput('AbCdEf1234567890XyZ'), {
    kind: 'uid',
    normalized: 'AbCdEf1234567890XyZ',
  });
});

test('isAcademyAssignedEnrollmentForTeacher isolates personal enrollments from academy assignments', () => {
  const academyAssigned = makeEnrollment({
    id: 'e_acad',
    provider_id: 'acad_1',
    assigned_teacher_uid: 'uid_teacher_1',
  });
  const personalClass = makeEnrollment({
    id: 'e_personal',
    provider_id: 'uid_teacher_1',
    assigned_teacher_uid: 'uid_teacher_1',
  });
  const otherTeacherClass = makeEnrollment({
    id: 'e_other',
    provider_id: 'acad_1',
    assigned_teacher_uid: 'uid_teacher_2',
  });

  assert.equal(isAcademyAssignedEnrollmentForTeacher(academyAssigned, 'uid_teacher_1'), true);
  assert.equal(isAcademyAssignedEnrollmentForTeacher(personalClass, 'uid_teacher_1'), false);
  assert.equal(isAcademyAssignedEnrollmentForTeacher(otherTeacherClass, 'uid_teacher_1'), false);

  assert.equal(isAcademyTeacherMembershipActive(makeTeacher({ status: 'active' })), true);
  assert.equal(isAcademyTeacherMembershipActive(makeTeacher({ status: 'inactive' })), false);
  assert.equal(isAcademyTeacherChatThread('academy_teacher_chat'), true);
  assert.equal(isAcademyTeacherChatThread('lst_123'), false);
});
