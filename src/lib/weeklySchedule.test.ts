import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectScheduleConflicts,
  doTimeRangesOverlap,
  generateWeeklySessionOccurrences,
  getNextUpcomingScheduledSession,
  postponeSingleSessionOccurrence,
} from './weeklySchedule';
import type { ClassEnrollment } from '../types/sila';

function makeEnrollment(overrides: Partial<ClassEnrollment> = {}): ClassEnrollment {
  const now = new Date('2026-06-01T17:00:00');
  return {
    id: 'enr_1',
    listing_id: 'lst_1',
    listing_title: 'Arabic Grammar',
    student_id: 'stu_1',
    student_name: 'Omar',
    provider_id: 'prov_1',
    provider_name: 'Sila Academy',
    scheduled_time: now,
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: true,
    package_total_sessions: 4,
    sessions_consumed: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('generateWeeklySessionOccurrences generates requested package sessions on selected weekdays', () => {
  // 2026-06-01 is Monday (1). Selecting Monday (1) and Wednesday (3) for 4 sessions:
  const items = generateWeeklySessionOccurrences({
    weekdays: [1, 3],
    time: '18:30',
    durationMinutes: 60,
    totalSessions: 4,
    startDate: '2026-06-01',
  });

  assert.equal(items.length, 4);
  assert.equal(items[0].session_number, 1);
  assert.equal(items[0].id, 'ses_1');
  assert.equal(items[0].scheduled_at.getDay(), 1);
  assert.equal(items[0].scheduled_at.getDate(), 1);
  assert.equal(items[0].scheduled_at.getHours(), 18);
  assert.equal(items[0].scheduled_at.getMinutes(), 30);

  assert.equal(items[1].scheduled_at.getDay(), 3);
  assert.equal(items[1].scheduled_at.getDate(), 3);

  assert.equal(items[2].scheduled_at.getDay(), 1);
  assert.equal(items[2].scheduled_at.getDate(), 8);

  assert.equal(items[3].scheduled_at.getDay(), 3);
  assert.equal(items[3].scheduled_at.getDate(), 10);
});

test('doTimeRangesOverlap handles overlapping vs back-to-back sessions correctly', () => {
  const startA = new Date('2026-06-01T17:00:00');
  const backToBackB = new Date('2026-06-01T18:00:00');
  const overlapC = new Date('2026-06-01T17:30:00');

  assert.equal(doTimeRangesOverlap(startA, 60, backToBackB, 60), false);
  assert.equal(doTimeRangesOverlap(startA, 60, overlapC, 45), true);
});

test('detectScheduleConflicts flags teacher and student overlaps while ignoring different academy teachers', () => {
  const existingSameTeacher = makeEnrollment({
    id: 'enr_t1',
    provider_id: 'acad_1',
    assigned_teacher_id: 't_1',
    assigned_teacher_uid: 'uid_t1',
    student_id: 'stu_other',
    student_name: 'Sara',
    scheduled_time: new Date('2026-06-01T17:00:00'),
    duration_minutes: 60,
  });

  const existingOtherTeacher = makeEnrollment({
    id: 'enr_t2',
    provider_id: 'acad_1',
    assigned_teacher_id: 't_2',
    assigned_teacher_uid: 'uid_t2',
    student_id: 'stu_other_2',
    student_name: 'Laila',
    scheduled_time: new Date('2026-06-01T17:00:00'),
    duration_minutes: 60,
  });

  const existingSameStudentDifferentTeacher = makeEnrollment({
    id: 'enr_stu_busy',
    provider_id: 'prov_2',
    student_id: 'stu_target',
    student_name: 'Omar',
    scheduled_time: new Date('2026-06-03T17:30:00'),
    duration_minutes: 60,
  });

  const candidateSessions = generateWeeklySessionOccurrences({
    weekdays: [1, 3],
    time: '17:15',
    durationMinutes: 60,
    totalSessions: 2,
    startDate: '2026-06-01',
  });

  const conflicts = detectScheduleConflicts({
    candidateSessions,
    providerId: 'acad_1',
    assignedTeacherId: 't_1',
    assignedTeacherUid: 'uid_t1',
    studentId: 'stu_target',
    allEnrollments: [existingSameTeacher, existingOtherTeacher, existingSameStudentDifferentTeacher],
  });

  assert.equal(conflicts.length, 2);
  assert.equal(conflicts[0].conflictingEnrollmentId, 'enr_t1');
  assert.deepEqual(conflicts[0].reasons, ['teacher']);
  assert.equal(conflicts[1].conflictingEnrollmentId, 'enr_stu_busy');
  assert.deepEqual(conflicts[1].reasons, ['student']);
});

test('postponeSingleSessionOccurrence modifies only the target session and preserves all others', () => {
  const generated = generateWeeklySessionOccurrences({
    weekdays: [1],
    time: '16:00',
    durationMinutes: 60,
    totalSessions: 3,
    startDate: '2026-06-01',
  });

  const newDate = new Date('2026-06-02T19:00:00');
  const { updatedSessions, updatedSession, nextScheduledTime } = postponeSingleSessionOccurrence({
    sessions: generated,
    sessionId: 'ses_1',
    newDateTime: newDate,
    note: 'Exam conflict',
    now: new Date('2026-05-31T10:00:00'),
  });

  assert.ok(updatedSession);
  assert.equal(updatedSession?.status, 'postponed');
  assert.equal(updatedSession?.scheduled_at.getTime(), newDate.getTime());
  assert.equal(updatedSession?.original_at?.getDate(), 1);
  assert.equal(updatedSession?.note, 'Exam conflict');

  const ses2 = updatedSessions.find((s) => s.id === 'ses_2');
  const ses3 = updatedSessions.find((s) => s.id === 'ses_3');
  assert.equal(ses2?.status, 'scheduled');
  assert.equal(ses2?.scheduled_at.getDate(), 8);
  assert.equal(ses3?.status, 'scheduled');
  assert.equal(ses3?.scheduled_at.getDate(), 15);
  assert.equal(nextScheduledTime?.getTime(), newDate.getTime());

  const next = getNextUpcomingScheduledSession(
    { scheduled_sessions: updatedSessions },
    new Date('2026-06-03T10:00:00')
  );
  assert.equal(next?.id, 'ses_2');
});
