import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildParentLinkShareMessage,
  computeLinkCodeExpiresAt,
  computeParentStudentSummary,
  formatCodeRemainingTime,
  generateSixDigitParentLinkCode,
  isParentLinkCodeUsable,
  isValidSixDigitParentLinkCode,
  normalizeSixDigitParentLinkCode,
  PARENT_LINK_CODE_TTL_MS,
} from './parentStudentLink';
import type { ClassEnrollment, LessonAttendanceLog } from '../types/sila';

function makeEnrollment(overrides: Partial<ClassEnrollment> = {}): ClassEnrollment {
  const now = new Date('2026-11-26T10:00:00Z');
  return {
    id: 'enr_1',
    listing_id: 'lst_1',
    listing_title: 'Mathematics Grade 10',
    student_id: 'stu_1',
    student_name: 'Omar Ali',
    provider_id: 'acad_1',
    provider_name: 'Al Noor Academy',
    scheduled_time: now,
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'attended',
    has_meeting_link: true,
    package_total_sessions: 8,
    sessions_consumed: 2,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeLog(overrides: Partial<LessonAttendanceLog> = {}): LessonAttendanceLog {
  const now = new Date('2026-11-26T11:00:00Z');
  return {
    id: 'log_1',
    enrollment_id: 'enr_1',
    listing_id: 'lst_1',
    provider_id: 'acad_1',
    student_id: 'stu_1',
    session_number: 1,
    source: 'manual_teacher',
    attendance: 'present',
    joined_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('generateSixDigitParentLinkCode produces 6-digit numeric strings', () => {
  for (let i = 0; i < 40; i++) {
    const code = generateSixDigitParentLinkCode();
    assert.equal(isValidSixDigitParentLinkCode(code), true);
    const num = Number(code);
    assert.ok(num >= 100000 && num <= 999999);
  }
});

test('normalizeSixDigitParentLinkCode handles Arabic-Indic digits and spaces', () => {
  assert.equal(normalizeSixDigitParentLinkCode(' ٤٨٢ - ٩١٣ '), '482913');
  assert.equal(normalizeSixDigitParentLinkCode('۰۱۲۳۴۵'), '012345');
  assert.equal(normalizeSixDigitParentLinkCode('abc 12 34 56 xyz'), '123456');
  assert.equal(isValidSixDigitParentLinkCode('12345'), false);
  assert.equal(isValidSixDigitParentLinkCode('123456'), true);
});

test('computeLinkCodeExpiresAt sets exact 24-hour TTL and usability respects status and expiry', () => {
  const now = new Date('2026-11-26T00:00:00Z');
  const exp = computeLinkCodeExpiresAt(now);
  assert.equal(exp.getTime() - now.getTime(), PARENT_LINK_CODE_TTL_MS);

  assert.equal(
    isParentLinkCodeUsable({ status: 'active', expires_at: exp }, new Date('2026-11-26T23:59:59Z')),
    true
  );
  assert.equal(
    isParentLinkCodeUsable({ status: 'active', expires_at: exp }, new Date('2026-11-27T00:00:00Z')),
    false
  );
  assert.equal(
    isParentLinkCodeUsable({ status: 'used', expires_at: exp }, new Date('2026-11-26T01:00:00Z')),
    false
  );
  assert.equal(
    isParentLinkCodeUsable({ status: 'revoked', expires_at: exp }, new Date('2026-11-26T01:00:00Z')),
    false
  );
});

test('formatCodeRemainingTime & buildParentLinkShareMessage format cleanly in AR & EN', () => {
  const now = new Date('2026-11-26T00:00:00Z');
  const exp = new Date('2026-11-26T05:30:00Z');
  assert.match(formatCodeRemainingTime(exp, now, 'ar'), /5 س 30 د/);
  assert.match(formatCodeRemainingTime(exp, now, 'en'), /5h 30m/);

  const arMsg = buildParentLinkShareMessage({ code: '654321', studentName: 'عمر علي', lang: 'ar' });
  assert.ok(arMsg.includes('654321'));
  assert.ok(arMsg.includes('24'));
});

test('computeParentStudentSummary aggregates attendance, packages, reports, and homework without private notes', () => {
  const enr1 = makeEnrollment({
    id: 'enr_1',
    package_total_sessions: 10,
    sessions_consumed: 3,
    assigned_teacher_name: 'أ. كريم',
  });
  const enr2 = makeEnrollment({
    id: 'enr_2',
    listing_title: 'Physics',
    package_total_sessions: 4,
    sessions_consumed: 1,
    is_deleted: false,
  });
  const deletedEnr = makeEnrollment({
    id: 'enr_deleted',
    package_total_sessions: 20,
    sessions_consumed: 10,
    is_deleted: true,
  });

  const logs: Record<string, LessonAttendanceLog[]> = {
    enr_1: [
      makeLog({
        id: 'l1',
        session_number: 1,
        attendance: 'present',
        lesson_summary: 'Linear equations mastered.',
        student_rating: 5,
        homework_title: 'Sheet 1',
      }),
      makeLog({
        id: 'l2',
        session_number: 2,
        attendance: 'absent',
        joined_at: new Date('2026-11-27T11:00:00Z'),
      }),
    ],
    enr_2: [
      makeLog({
        id: 'l3',
        enrollment_id: 'enr_2',
        session_number: 1,
        attendance: 'excused',
        teacher_feedback: 'Excused for exam',
      }),
    ],
  };

  const enr3 = makeEnrollment({
    id: 'enr_3',
    listing_title: 'Arabic',
    package_total_sessions: 6,
    sessions_consumed: 2,
  });

  const summary = computeParentStudentSummary([enr1, enr2, enr3, deletedEnr], logs);
  assert.equal(summary.activeEnrollmentsCount, 3);
  assert.equal(summary.totalPackageSessions, 20);
  // enr1 has 1 present log, enr2 has 0 present (1 excused), enr3 has no logs so uses sessions_consumed=2 => 3 total
  assert.equal(summary.consumedPackageSessions, 3);
  assert.equal(summary.remainingPackageSessions, 17);
  assert.equal(summary.presentCount, 1);
  assert.equal(summary.absentCount, 1);
  assert.equal(summary.excusedCount, 1);
  assert.equal(summary.totalLoggedSessions, 3);
  assert.equal(summary.reportsEntries.length, 2);
  assert.equal(summary.homeworkEntries.length, 1);
  assert.equal(summary.homeworkEntries[0].homeworkTitle, 'Sheet 1');
});
