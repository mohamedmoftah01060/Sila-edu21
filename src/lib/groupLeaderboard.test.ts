import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicPointEventId,
  canUserToggleLeaderboard,
  computeStudentMonthlyPoints,
  computeTopMonthlyStudents,
  formatMonthKey,
  getPointsForAction,
  isLeaderboardEnabledForGroup,
  isOnTimeAttendance,
  POINTS_ATTENDANCE_ONTIME,
  POINTS_EXCELLENT_EVALUATION,
  POINTS_HOMEWORK_COMPLETED,
} from './groupLeaderboard';
import type { GroupPointEvent } from '../types/sila';

test('point constants and deterministic IDs match specification', () => {
  assert.equal(getPointsForAction('attendance'), 10);
  assert.equal(getPointsForAction('homework'), 10);
  assert.equal(getPointsForAction('excellent_eval'), 15);
  assert.equal(POINTS_ATTENDANCE_ONTIME, 10);
  assert.equal(POINTS_HOMEWORK_COMPLETED, 10);
  assert.equal(POINTS_EXCELLENT_EVALUATION, 15);

  assert.equal(
    buildDeterministicPointEventId('attendance', '2026-11-28', 'stu_1'),
    'att_2026-11-28_stu_1'
  );
  assert.equal(
    buildDeterministicPointEventId('homework', 'hw 99', 'stu_1'),
    'hw_hw_99_stu_1'
  );
  assert.equal(
    buildDeterministicPointEventId('excellent_eval', '2026-11-28', 'stu_1'),
    'exc_2026-11-28_stu_1'
  );
});

test('isOnTimeAttendance honors 15 minute grace window', () => {
  const scheduled = new Date('2026-11-28T18:00:00.000Z');
  assert.equal(isOnTimeAttendance(new Date('2026-11-28T17:58:00.000Z'), scheduled), true);
  assert.equal(isOnTimeAttendance(new Date('2026-11-28T18:15:00.000Z'), scheduled), true);
  assert.equal(isOnTimeAttendance(new Date('2026-11-28T18:16:00.000Z'), scheduled), false);
});

test('computeTopMonthlyStudents ranks Top 3 within month and active group members', () => {
  const events: GroupPointEvent[] = [
    {
      id: 'att_1',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's1',
      studentName: 'Amina',
      action: 'attendance',
      points: 10,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-01T10:00:00Z'),
    },
    {
      id: 'exc_1',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's1',
      studentName: 'Amina',
      action: 'excellent_eval',
      points: 15,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-01T11:00:00Z'),
    },
    {
      id: 'hw_2',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's2',
      studentName: 'Omar',
      action: 'homework',
      points: 10,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-02T11:00:00Z'),
    },
    {
      id: 'att_3',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's3',
      studentName: 'Zaid',
      action: 'attendance',
      points: 10,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-03T11:00:00Z'),
    },
    {
      id: 'hw_3',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's3',
      studentName: 'Zaid',
      action: 'homework',
      points: 10,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-03T12:00:00Z'),
    },
    {
      id: 'att_4',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's4',
      studentName: 'Lina',
      action: 'attendance',
      points: 10,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-04T12:00:00Z'),
    },
    {
      id: 'old_s2',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's2',
      studentName: 'Omar',
      action: 'excellent_eval',
      points: 15,
      monthKey: '2026-10',
      createdAt: new Date('2026-10-15T12:00:00Z'),
    },
    {
      id: 'removed_member',
      groupId: 'grp_1',
      providerId: 'acad_1',
      studentId: 's_removed',
      studentName: 'Old Member',
      action: 'excellent_eval',
      points: 15,
      monthKey: '2026-11',
      createdAt: new Date('2026-11-05T12:00:00Z'),
    },
  ];

  const top3 = computeTopMonthlyStudents({
    events,
    group: {
      member_ids: ['s1', 's2', 's3', 's4'],
      member_names: ['Amina', 'Omar', 'Zaid', 'Lina'],
    },
    monthKey: '2026-11',
    limit: 3,
  });

  assert.equal(top3.length, 3);
  assert.deepEqual(
    top3.map((e) => ({ id: e.studentId, points: e.points, rank: e.rank })),
    [
      { id: 's1', points: 25, rank: 1 },
      { id: 's3', points: 20, rank: 2 },
      { id: 's4', points: 10, rank: 3 },
    ]
  );
  assert.equal(computeStudentMonthlyPoints(events, 's2', '2026-11'), 10);
  assert.equal(formatMonthKey(new Date('2026-11-27T12:00:00Z')), '2026-11');
});

test('showLeaderboard defaults enabled and toggle permissions restrict to academy/teacher/admin', () => {
  assert.equal(isLeaderboardEnabledForGroup({}), true);
  assert.equal(isLeaderboardEnabledForGroup({ showLeaderboard: true }), true);
  assert.equal(isLeaderboardEnabledForGroup({ showLeaderboard: false }), false);

  const grp = { provider_id: 'acad_1', assigned_teacher_uid: 'tch_1' };
  assert.equal(canUserToggleLeaderboard(grp, 'acad_1', false), true);
  assert.equal(canUserToggleLeaderboard(grp, 'tch_1', false), true);
  assert.equal(canUserToggleLeaderboard(grp, 'stu_1', false), false);
  assert.equal(canUserToggleLeaderboard(grp, 'admin_1', true), true);
});
