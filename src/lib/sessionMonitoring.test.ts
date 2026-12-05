import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDailySessionMonitorItems,
  buildTeacherComplianceSummaries,
  computeStudentEvaluationSummary,
  filterIsolatedEnrollmentsForTeacher,
  filterIsolatedEvaluationsForActor,
  filterIsolatedGroupsForTeacher,
  formatLocalDateKey,
  isSubstituteTeacherAssignment,
  resolveSessionLinkStatus,
  validateAndNormalizeStudentEvaluation,
  validateMeetingUrl,
} from './sessionMonitoring';
import type {
  AcademyTeacher,
  ClassEnrollment,
  CourseGroup,
  LessonAttendanceLog,
  StudentEvaluationRecord,
} from '../types/sila';

function makeEnrollment(overrides: Partial<ClassEnrollment> = {}): ClassEnrollment {
  const now = new Date('2026-11-27T12:00:00.000Z');
  return {
    id: 'enr_1',
    listing_id: 'lst_1',
    listing_title: 'Arabic Grammar Group',
    student_id: 'stu_1',
    student_name: 'Omar Ali',
    provider_id: 'acad_1',
    provider_name: 'Al-Noor Academy',
    assigned_teacher_id: 'tch_1',
    assigned_teacher_uid: 'teacher_a',
    assigned_teacher_name: 'Ustadha Fatima',
    scheduled_time: new Date('2026-11-27T13:00:00.000Z'),
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: false,
    link_status: 'pending_link',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeGroup(overrides: Partial<CourseGroup> = {}): CourseGroup {
  const now = new Date('2026-11-27T12:00:00.000Z');
  return {
    id: 'grp_1',
    provider_id: 'acad_1',
    provider_name: 'Al-Noor Academy',
    assigned_teacher_id: 'tch_1',
    assigned_teacher_uid: 'teacher_a',
    assigned_teacher_name: 'Ustadha Fatima',
    title: 'Tajweed Cohort A',
    member_ids: ['stu_1', 'stu_2'],
    member_names: ['Omar Ali', 'Sara Hassan'],
    working_days: ['Sun', 'Wed'],
    working_hours: '18:00',
    next_session_at: new Date('2026-11-27T13:00:00.000Z'),
    duration_minutes: 60,
    has_meeting_link: false,
    link_status: 'pending_link',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeEval(overrides: Partial<StudentEvaluationRecord> = {}): StudentEvaluationRecord {
  const now = new Date('2026-11-27T12:00:00.000Z');
  return {
    id: 'ev_1',
    academy_id: 'acad_1',
    provider_id: 'acad_1',
    group_id: 'grp_1',
    group_title: 'Tajweed Cohort A',
    teacher_uid: 'teacher_a',
    teacher_name: 'Ustadha Fatima',
    student_id: 'stu_1',
    student_name: 'Omar Ali',
    session_date: '2026-11-27',
    attendance_status: 'present',
    performance_rating: 'excellent',
    numeric_score: 5,
    notes: 'Strong recitation today',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('validateMeetingUrl validates Zoom/Meet https links and blocks unsafe schemes', () => {
  const zoom = validateMeetingUrl('https://us02web.zoom.us/j/123456789');
  assert.equal(zoom.valid, true);
  assert.equal(zoom.provider, 'zoom');

  const meet = validateMeetingUrl('meet.google.com/abc-defg-hij');
  assert.equal(meet.valid, true);
  assert.equal(meet.provider, 'google_meet');
  assert.equal(meet.normalizedUrl, 'https://meet.google.com/abc-defg-hij');

  assert.equal(validateMeetingUrl('http://zoom.us/j/123').valid, false);
  assert.equal(validateMeetingUrl('javascript:alert(1)').valid, false);
  assert.equal(validateMeetingUrl('').valid, false);
});

test('resolveSessionLinkStatus derives link_uploaded from explicit status or has_meeting_link', () => {
  assert.equal(resolveSessionLinkStatus({ has_meeting_link: false }), 'pending_link');
  assert.equal(resolveSessionLinkStatus({ has_meeting_link: true }), 'link_uploaded');
  assert.equal(
    resolveSessionLinkStatus({ has_meeting_link: false, link_status: 'link_uploaded' }),
    'link_uploaded'
  );
});

test('buildDailySessionMonitorItems flags approaching sessions missing a link first', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');
  const approachingUnlinked = makeEnrollment({
    id: 'enr_urgent',
    scheduled_time: new Date('2026-11-27T12:45:00.000Z'),
    has_meeting_link: false,
    link_status: 'pending_link',
  });
  const laterPending = makeEnrollment({
    id: 'enr_later',
    scheduled_time: new Date('2026-11-27T20:00:00.000Z'),
    has_meeting_link: false,
    link_status: 'pending_link',
  });
  const uploadedGroup = makeGroup({
    id: 'grp_done',
    next_session_at: new Date('2026-11-27T12:30:00.000Z'),
    has_meeting_link: true,
    link_status: 'link_uploaded',
    link_uploaded_at: new Date('2026-11-27T11:50:00.000Z'),
  });

  const summary = buildDailySessionMonitorItems({
    enrollments: [laterPending, approachingUnlinked],
    courseGroups: [uploadedGroup],
    academyUid: 'acad_1',
    now,
    approachingWindowMinutes: 120,
  });

  assert.equal(summary.totalCount, 3);
  assert.equal(summary.approachingMissingCount, 1);
  assert.equal(summary.pendingCount, 2);
  assert.equal(summary.uploadedCount, 1);
  assert.equal(summary.items[0].sourceId, 'enr_urgent');
  assert.equal(summary.items[0].alertLevel, 'approaching_missing_link');
});

test('teacher isolation filters out other teachers groups, enrollments, and evaluations', () => {
  const groupA = makeGroup({ id: 'grp_a', assigned_teacher_uid: 'teacher_a' });
  const groupB = makeGroup({ id: 'grp_b', assigned_teacher_uid: 'teacher_b' });
  const unassigned = makeGroup({ id: 'grp_none', assigned_teacher_uid: undefined });

  const isolatedA = filterIsolatedGroupsForTeacher({
    groups: [groupA, groupB, unassigned],
    teacherUid: 'teacher_a',
    academyId: 'acad_1',
  });
  assert.deepEqual(
    isolatedA.map((g) => g.id),
    ['grp_a']
  );

  const enrA = makeEnrollment({ id: 'enr_a', assigned_teacher_uid: 'teacher_a' });
  const enrB = makeEnrollment({ id: 'enr_b', assigned_teacher_uid: 'teacher_b' });
  assert.deepEqual(
    filterIsolatedEnrollmentsForTeacher({
      enrollments: [enrA, enrB],
      teacherUid: 'teacher_a',
      academyId: 'acad_1',
    }).map((e) => e.id),
    ['enr_a']
  );

  const evalA = makeEval({ id: 'ev_a', teacher_uid: 'teacher_a', session_date: '2026-11-25' });
  const evalB = makeEval({ id: 'ev_b', teacher_uid: 'teacher_b', session_date: '2026-11-27' });

  const teacherView = filterIsolatedEvaluationsForActor({
    evaluations: [evalA, evalB],
    actorUid: 'teacher_a',
    mode: 'teacher',
  });
  assert.deepEqual(
    teacherView.map((e) => e.id),
    ['ev_a']
  );

  const academyView = filterIsolatedEvaluationsForActor({
    evaluations: [evalA, evalB],
    actorUid: 'acad_1',
    mode: 'academy',
  });
  assert.deepEqual(
    academyView.map((e) => e.id),
    ['ev_b', 'ev_a']
  );
});

test('validateAndNormalizeStudentEvaluation and computeStudentEvaluationSummary', () => {
  const invalid = validateAndNormalizeStudentEvaluation({
    sessionDate: 'not-a-date',
    attendanceStatus: 'present',
    performanceRating: 'excellent',
  });
  assert.equal(invalid.valid, false);

  const valid = validateAndNormalizeStudentEvaluation({
    sessionDate: '2026-11-27',
    attendanceStatus: 'late',
    performanceRating: 'needs_followup',
    numericScore: 3,
    notes: ' Arrived 10 mins late ',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.attendanceStatus, 'late');
  assert.equal(valid.performanceRating, 'needs_followup');
  assert.equal(valid.numericScore, 3);
  assert.equal(valid.notes, 'Arrived 10 mins late');

  const summary = computeStudentEvaluationSummary([
    makeEval({ id: '1', session_date: '2026-11-20', attendance_status: 'present', numeric_score: 5, performance_rating: 'excellent' }),
    makeEval({ id: '2', session_date: '2026-11-27', attendance_status: 'late', numeric_score: 3, performance_rating: 'good' }),
  ]);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.presentCount, 1);
  assert.equal(summary.lateCount, 1);
  assert.equal(summary.absentCount, 0);
  assert.equal(summary.averageScore, 4);
  assert.equal(summary.latestRating, 'good');
  assert.equal(summary.latestDate, '2026-11-27');
});

test('buildDailySessionMonitorItems tracks per-session link status independently across scheduled_sessions', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');
  const enr = makeEnrollment({
    id: 'enr_multi',
    has_meeting_link: true,
    link_status: 'link_uploaded',
    scheduled_sessions: [
      {
        id: 'ses_1',
        session_number: 1,
        scheduled_at: new Date('2026-11-27T10:00:00.000Z'),
        duration_minutes: 60,
        status: 'scheduled',
        link_status: 'link_uploaded',
        link_uploaded_at: new Date('2026-11-27T09:00:00.000Z'),
      },
      {
        id: 'ses_2',
        session_number: 2,
        scheduled_at: new Date('2026-11-27T12:30:00.000Z'),
        duration_minutes: 60,
        status: 'scheduled',
      },
    ],
  });

  const summary = buildDailySessionMonitorItems({
    enrollments: [enr],
    now,
    approachingWindowMinutes: 120,
  });

  assert.equal(summary.totalCount, 2);
  assert.equal(summary.approachingMissingCount, 1);
  assert.equal(summary.uploadedCount, 1);
  assert.equal(summary.items[0].sessionId, 'ses_2');
  assert.equal(summary.items[0].alertLevel, 'approaching_missing_link');
  assert.equal(summary.items[1].sessionId, 'ses_1');
  assert.equal(summary.items[1].alertLevel, 'link_uploaded');
});

test('excludeSelfOwned prevents academy owner own groups or enrollments appearing as assigned teacher items', () => {
  const selfGroup = makeGroup({ id: 'grp_self', provider_id: 'teacher_a', assigned_teacher_uid: 'teacher_a' });
  const assignedGroup = makeGroup({ id: 'grp_acad', provider_id: 'acad_1', assigned_teacher_uid: 'teacher_a' });

  const res = filterIsolatedGroupsForTeacher({
    groups: [selfGroup, assignedGroup],
    teacherUid: 'teacher_a',
    excludeSelfOwned: true,
  });
  assert.deepEqual(res.map((g) => g.id), ['grp_acad']);

  const selfEnr = makeEnrollment({ id: 'enr_self', provider_id: 'teacher_a', assigned_teacher_uid: 'teacher_a' });
  const assignedEnr = makeEnrollment({ id: 'enr_acad', provider_id: 'acad_1', assigned_teacher_uid: 'teacher_a' });
  const resEnr = filterIsolatedEnrollmentsForTeacher({
    enrollments: [selfEnr, assignedEnr],
    teacherUid: 'teacher_a',
    excludeSelfOwned: true,
  });
  assert.deepEqual(resEnr.map((e) => e.id), ['enr_acad']);
});

test('daily monitoring evaluates group & enrollment evaluation status and past-missing-evaluation alerts', () => {
  const now = new Date(2026, 10, 27, 15, 0, 0); // 15:00 local
  const todayKey = formatLocalDateKey(now);

  // Past group session (10:00 - 11:00) with 2 students, only 1 evaluated -> partial + missingEvaluationAlert
  const pastGroupPartial = makeGroup({
    id: 'grp_past',
    title: 'Morning Quran Group',
    assigned_teacher_id: 'tch_1',
    assigned_teacher_uid: 'teacher_a',
    assigned_teacher_name: 'Ustadha Fatima',
    member_ids: ['stu_1', 'stu_2'],
    member_names: ['Omar Ali', 'Sara Hassan'],
    next_session_at: new Date(2026, 10, 27, 10, 0, 0),
    duration_minutes: 60,
    has_meeting_link: true,
    link_status: 'link_uploaded',
    link_uploaded_at: new Date(2026, 10, 27, 9, 45, 0),
  });

  // Approaching 1-on-1 session (15:20 - 16:20 -> 20 mins from now) with no link -> approaching_missing_link
  const approachingEnr = makeEnrollment({
    id: 'enr_soon',
    listing_title: 'Math Tutoring',
    assigned_teacher_id: 'tch_2',
    assigned_teacher_uid: 'teacher_b',
    assigned_teacher_name: 'Mr. Karim',
    scheduled_time: new Date(2026, 10, 27, 15, 20, 0),
    duration_minutes: 60,
    has_meeting_link: false,
    link_status: 'pending_link',
  });

  // Past 1-on-1 session (12:00 - 13:00) with on-time link and completed follow-up log -> completed, no alert
  const pastEnrDone = makeEnrollment({
    id: 'enr_done',
    student_id: 'stu_3',
    student_name: 'Zaid Noor',
    listing_title: 'Physics Review',
    assigned_teacher_id: 'tch_1',
    assigned_teacher_uid: 'teacher_a',
    assigned_teacher_name: 'Ustadha Fatima',
    scheduled_time: new Date(2026, 10, 27, 12, 0, 0),
    duration_minutes: 60,
    has_meeting_link: true,
    link_status: 'link_uploaded',
    link_uploaded_at: new Date(2026, 10, 27, 11, 50, 0),
  });

  const logsByEnrollment: Record<string, LessonAttendanceLog[]> = {
    enr_done: [
      {
        id: 'log_1',
        enrollment_id: 'enr_done',
        listing_id: 'lst_1',
        provider_id: 'acad_1',
        student_id: 'stu_3',
        session_number: 1,
        source: 'manual_teacher',
        attendance: 'present',
        joined_at: new Date(2026, 10, 27, 12, 5, 0),
        lesson_summary: 'Completed mechanics chapter 3',
        student_rating: 5,
        created_at: now,
        updated_at: now,
      },
    ],
  };

  const evaluations: StudentEvaluationRecord[] = [
    makeEval({
      id: 'ev_1',
      group_id: 'grp_past',
      student_id: 'stu_1',
      session_date: todayKey,
    }),
  ];

  const teachers: AcademyTeacher[] = [
    {
      id: 'tch_1',
      academy_id: 'acad_1',
      academy_name: 'Al-Noor Academy',
      teacher_name: 'Ustadha Fatima',
      specialty: 'Quran & Tajweed',
      teacher_uid: 'teacher_a',
      status: 'active',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'tch_2',
      academy_id: 'acad_1',
      academy_name: 'Al-Noor Academy',
      teacher_name: 'Mr. Karim',
      specialty: 'Mathematics',
      teacher_uid: 'teacher_b',
      status: 'active',
      created_at: now,
      updated_at: now,
    },
  ];

  const summary = buildDailySessionMonitorItems({
    enrollments: [approachingEnr, pastEnrDone],
    courseGroups: [pastGroupPartial],
    studentEvaluations: evaluations,
    logsByEnrollment,
    teachers,
    academyUid: 'acad_1',
    now,
  });

  assert.equal(summary.totalCount, 3);
  assert.equal(summary.uploadedCount, 2);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.approachingMissingCount, 1);
  assert.equal(summary.pastMissingEvalCount, 1);
  assert.equal(summary.totalExpectedEvaluations, 4); // 2 group + 1 soon + 1 done
  assert.equal(summary.completedEvaluationsCount, 2); // stu_1 + stu_3
  assert.equal(summary.pendingEvaluationsCount, 2);

  // Sorted urgency: approaching missing link first, then missing evaluation alert, then uploaded/completed
  assert.equal(summary.items[0].sourceId, 'enr_soon');
  assert.equal(summary.items[0].alertLevel, 'approaching_missing_link');

  assert.equal(summary.items[1].sourceId, 'grp_past');
  assert.equal(summary.items[1].evaluationStatus, 'partial');
  assert.equal(summary.items[1].missingEvaluationAlert, true);

  assert.equal(summary.items[2].sourceId, 'enr_done');
  assert.equal(summary.items[2].evaluationStatus, 'completed');
  assert.equal(summary.items[2].missingEvaluationAlert, false);

  const compliance = buildTeacherComplianceSummaries({
    monitorItems: summary.items,
    teachers,
  });
  assert.equal(compliance.length, 2);

  const fatima = compliance.find((c) => c.teacherId === 'tch_1')!;
  assert.equal(fatima.totalSessionsToday, 2);
  assert.equal(fatima.onTimeLinkUploadsCount, 2);
  assert.equal(fatima.onTimeLinkRatePercent, 100);
  assert.equal(fatima.expectedEvaluationsCount, 3);
  assert.equal(fatima.completedEvaluationsCount, 2);
  assert.equal(fatima.evaluationCompletionRatePercent, 67);
  assert.equal(fatima.pastMissingEvaluationCount, 1);
  assert.equal(fatima.complianceState, 'alert');

  const karim = compliance.find((c) => c.teacherId === 'tch_2')!;
  assert.equal(karim.totalSessionsToday, 1);
  assert.equal(karim.onTimeLinkUploadsCount, 0);
  assert.equal(karim.onTimeLinkRatePercent, 0);
  assert.equal(karim.approachingMissingLinkCount, 1);
  assert.equal(karim.complianceState, 'alert');
});

test('substitute teacher gains isolated single-session access while keeping history unified', () => {
  const subGroup = makeGroup({
    id: 'grp_sub',
    assigned_teacher_uid: 'teacher_a',
    substitute_teacher_id: 'tch_sub',
    substitute_teacher_uid: 'teacher_sub',
    substitute_teacher_name: 'Mr. Sub',
    substitute_session_date: '2026-11-27',
  });
  const otherGroup = makeGroup({ id: 'grp_other', assigned_teacher_uid: 'teacher_a' });

  const subGroups = filterIsolatedGroupsForTeacher({
    groups: [subGroup, otherGroup],
    teacherUid: 'teacher_sub',
    academyId: 'acad_1',
  });
  assert.deepEqual(subGroups.map((g) => g.id), ['grp_sub']);
  assert.equal(isSubstituteTeacherAssignment(subGroup, 'teacher_sub'), true);
  assert.equal(isSubstituteTeacherAssignment(subGroup, 'teacher_a'), false);

  const subEval = makeEval({
    id: 'ev_sub',
    group_id: 'grp_sub',
    teacher_uid: 'teacher_sub',
    original_teacher_uid: 'teacher_a',
    is_substitute: true,
    session_date: '2026-11-27',
  });
  const origTeacherEvals = filterIsolatedEvaluationsForActor({
    evaluations: [subEval],
    actorUid: 'teacher_a',
    mode: 'teacher',
  });
  assert.equal(origTeacherEvals.length, 1);

  const summary = buildDailySessionMonitorItems({
    enrollments: [],
    courseGroups: [subGroup],
    academyUid: 'acad_1',
    now: new Date('2026-11-27T12:00:00.000Z'),
  });
  assert.equal(summary.items[0]?.substituteTeacherUid, 'teacher_sub');
  assert.equal(summary.items[0]?.substituteTeacherName, 'Mr. Sub');
});

