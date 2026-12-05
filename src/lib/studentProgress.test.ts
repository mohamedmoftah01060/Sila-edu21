import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGroupAttendanceLogId,
  buildSessionQualityFeedbackId,
  buildStudentProgressProfile,
  buildWhatsAppShareUrl,
  canSubstituteActOnGroupDate,
  computeAcademyQualitySummary,
  formatWhatsAppProgressReport,
  normalizeTrialAssessment,
  shouldPromptSilentFeedback,
} from './studentProgress';
import type {
  CourseGroup,
  LessonAttendanceLog,
  SessionQualityFeedback,
  StudentEvaluationRecord,
} from '../types/sila';

function makeEval(overrides: Partial<StudentEvaluationRecord> = {}): StudentEvaluationRecord {
  const now = new Date('2026-11-27T10:00:00Z');
  return {
    id: 'ev_1',
    academy_id: 'acad_1',
    provider_id: 'acad_1',
    group_id: 'grp_1',
    group_title: 'Tajweed Level 2',
    teacher_uid: 'tch_1',
    teacher_name: 'Ustadha Fatima',
    student_id: 'stu_1',
    student_name: 'Omar Ali',
    session_date: '2026-11-27',
    attendance_status: 'present',
    performance_rating: 'excellent',
    numeric_score: 5,
    notes: 'Excellent fluency today',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeLessonLog(overrides: Partial<LessonAttendanceLog> = {}): LessonAttendanceLog {
  const now = new Date('2026-11-25T16:00:00Z');
  return {
    id: 'log_1',
    enrollment_id: 'enr_1',
    listing_id: 'lst_1',
    provider_id: 'acad_1',
    student_id: 'stu_1',
    session_number: 1,
    source: 'auto_join',
    attendance: 'present',
    joined_at: now,
    student_rating: 4,
    lesson_summary: 'Covered Surah Al-Mulk verses 1-10',
    recorded_by_name: 'Mr. Karim',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('buildStudentProgressProfile aggregates group evaluations and lesson logs chronologically', () => {
  const profile = buildStudentProgressProfile({
    studentId: 'stu_1',
    studentName: 'Omar Ali',
    evaluations: [
      makeEval({ id: 'ev_1', session_date: '2026-11-27', attendance_status: 'present', numeric_score: 5 }),
      makeEval({ id: 'ev_2', session_date: '2026-11-20', attendance_status: 'absent', performance_rating: 'needs_followup', numeric_score: 2 }),
    ],
    lessonLogs: [
      makeLessonLog({ id: 'l_1', joined_at: new Date('2026-11-25T16:00:00Z'), attendance: 'present', student_rating: 4 }),
    ],
    enrollmentTitleById: { enr_1: 'Arabic 1-on-1' },
  });

  assert.equal(profile.totalSessions, 3);
  assert.equal(profile.presentCount, 2);
  assert.equal(profile.absentCount, 1);
  assert.equal(profile.lateCount, 0);
  assert.equal(profile.attendanceRatePercent, 67);
  assert.equal(profile.averageScore, 3.7);
  assert.equal(profile.entries[0].sessionDate, '2026-11-27');
  assert.equal(profile.entries[1].title, 'Arabic 1-on-1');
  assert.equal(profile.entries[2].sessionDate, '2026-11-20');
});

test('formatWhatsAppProgressReport and buildWhatsAppShareUrl generate clean bilingual parent summaries', () => {
  const profile = buildStudentProgressProfile({
    studentId: 'stu_1',
    studentName: 'Omar Ali',
    evaluations: [makeEval()],
  });
  const enReport = formatWhatsAppProgressReport({
    profile,
    lang: 'en',
    academyName: 'Al-Noor Academy',
    remainingSessions: 2,
    totalPackageSessions: 8,
  });
  assert.match(enReport, /Omar Ali/);
  assert.match(enReport, /Al-Noor Academy/);
  assert.match(enReport, /2 of 8 sessions/);
  assert.match(enReport, /100%/);

  const arReport = formatWhatsAppProgressReport({
    profile,
    lang: 'ar',
    academyName: 'أكاديمية النور',
    remainingSessions: 1,
    totalPackageSessions: 8,
  });
  assert.match(arReport, /تقرير تقدم الطالب/);
  assert.match(arReport, /1 من 8/);

  const waUrl = buildWhatsAppShareUrl(enReport);
  assert.ok(waUrl.startsWith('https://wa.me/?text='));
});

test('normalizeTrialAssessment validates required fields and conversion status', () => {
  const missing = normalizeTrialAssessment({
    recommendedLevel: '',
    suggestedPackage: '8 Sessions / Month',
    followupStatus: 'pending_followup',
  });
  assert.equal(missing.valid, false);

  const ok = normalizeTrialAssessment({
    recommendedLevel: ' B1 Intermediate ',
    suggestedPackage: ' 8 Sessions Monthly ',
    followupStatus: 'converted_to_enrolled',
    notes: ' Ready to join evening cohort ',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.recommendedLevel, 'B1 Intermediate');
  assert.equal(ok.suggestedPackage, '8 Sessions Monthly');
  assert.equal(ok.followupStatus, 'converted_to_enrolled');
  assert.equal(ok.notes, 'Ready to join evening cohort');
});

test('group attendance IDs and single-session substitute date guards work strictly', () => {
  const logId = buildGroupAttendanceLogId('grp-1', 'stu/2', '2026-11-27');
  assert.equal(logId, 'grpatt_grp-1_stu_2_2026-11-27');

  const grp: Pick<CourseGroup, 'substitute_teacher_uid' | 'substitute_session_date'> = {
    substitute_teacher_uid: 'sub_uid',
    substitute_session_date: '2026-11-27',
  };
  assert.equal(canSubstituteActOnGroupDate(grp, 'sub_uid', '2026-11-27'), true);
  assert.equal(canSubstituteActOnGroupDate(grp, 'sub_uid', '2026-11-28'), false);
  assert.equal(canSubstituteActOnGroupDate(grp, 'other_uid', '2026-11-27'), false);
});

test('computeAcademyQualitySummary & shouldPromptSilentFeedback track post-session quality safely', () => {
  const fbId = buildSessionQualityFeedbackId('course_group', 'grp_1', 'stu_1', '2026-11-27');
  assert.equal(fbId, 'sqf_course_group_grp_1_stu_1_2026-11-27');

  const now = new Date('2026-11-27T14:00:00Z').getTime();
  const ended = new Date('2026-11-27T13:00:00Z').getTime();
  const future = new Date('2026-11-27T16:00:00Z').getTime();

  assert.equal(
    shouldPromptSilentFeedback({
      sourceType: 'course_group',
      sourceId: 'grp_1',
      studentId: 'stu_1',
      sessionDateKey: '2026-11-27',
      sessionEndMs: future,
      nowMs: now,
      existingFeedbacks: [],
    }),
    false
  );

  assert.equal(
    shouldPromptSilentFeedback({
      sourceType: 'course_group',
      sourceId: 'grp_1',
      studentId: 'stu_1',
      sessionDateKey: '2026-11-27',
      sessionEndMs: ended,
      nowMs: now,
      existingFeedbacks: [],
    }),
    true
  );

  const feedbacks: SessionQualityFeedback[] = [
    {
      id: fbId,
      academy_id: 'acad_1',
      provider_id: 'acad_1',
      source_type: 'course_group',
      source_id: 'grp_1',
      source_title: 'Tajweed',
      session_date: '2026-11-27',
      teacher_uid: 'tch_1',
      teacher_name: 'Ustadha Fatima',
      student_id: 'stu_1',
      rating: 5,
      comment: 'Very clear explanation',
      created_at: new Date(now),
      updated_at: new Date(now),
    },
    {
      id: 'sqf_2',
      academy_id: 'acad_1',
      provider_id: 'acad_1',
      source_type: 'enrollment',
      source_id: 'enr_2',
      source_title: 'Math',
      session_date: '2026-11-27',
      teacher_uid: 'tch_2',
      teacher_name: 'Mr. Karim',
      student_id: 'stu_2',
      rating: 3,
      created_at: new Date(now - 1000),
      updated_at: new Date(now - 1000),
    },
  ];

  assert.equal(
    shouldPromptSilentFeedback({
      sourceType: 'course_group',
      sourceId: 'grp_1',
      studentId: 'stu_1',
      sessionDateKey: '2026-11-27',
      sessionEndMs: ended,
      nowMs: now,
      existingFeedbacks: feedbacks,
    }),
    false
  );

  const summary = computeAcademyQualitySummary(feedbacks);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.averageRating, 4);
  assert.equal(summary.distribution[5], 1);
  assert.equal(summary.distribution[3], 1);
  assert.equal(summary.byTeacher.length, 2);
  assert.equal(summary.byTeacher[0].teacherUid, 'tch_1');
  assert.equal(summary.recentComments.length, 1);
});
