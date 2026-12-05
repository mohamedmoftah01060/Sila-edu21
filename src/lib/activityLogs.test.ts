import assert from 'node:assert/strict';
import test from 'node:test';
import { ActivityLog, UserProfile } from '../types/sila';
import {
  buildActivityLogsCsv,
  buildActivityLogsJson,
  computeActivityLogStats,
  describeActivityAction,
  enrichActivityLogs,
  filterActivityLogs,
  groupActivityLogsByDay,
  mergeActivityLogLists,
} from './activityLogs';

const NOW_MS = Date.UTC(2026, 10, 26, 15, 0, 0);

const sampleUsers = new Map<string, Pick<UserProfile, 'uid' | 'full_name' | 'username' | 'role'>>([
  ['u_1', { uid: 'u_1', full_name: 'Ahmed Ali', username: 'ahmed', role: 'instructor' }],
  ['u_2', { uid: 'u_2', full_name: 'Sara Hassan', username: 'sara', role: 'student' }],
]);

const sampleLogs: ActivityLog[] = [
  {
    id: 'log_1',
    user_id: 'u_1',
    action_type: 'listing_created',
    summary: 'Published "Physics Intensive"',
    metadata: { listing_id: 'lst_1', sector: 'academic' },
    created_at: new Date(NOW_MS - 30 * 60_000),
  },
  {
    id: 'log_2',
    user_id: 'u_2',
    action_type: 'receipt_uploaded',
    summary: 'Submitted enrollment for "Physics Intensive"',
    metadata: { enrollment_id: 'enr_9' },
    created_at: new Date(NOW_MS - 86_400_000),
  },
  {
    id: 'log_3',
    user_id: 'u_1',
    action_type: 'google_drive_backup',
    summary: 'Saved personal backup to Google Drive',
    metadata: { scope: 'user', file_id: 'drv_123' },
    created_at: new Date(NOW_MS - 12 * 86_400_000),
  },
  {
    id: 'log_4',
    user_id: 'u_1',
    action_type: 'subscription_approved',
    summary: '=CMD|calc',
    metadata: {},
    created_at: new Date(NOW_MS - 45 * 86_400_000),
  },
];

test('describeActivityAction categorizes known and fallback action types', () => {
  assert.equal(describeActivityAction('listing_created').category, 'listings');
  assert.equal(describeActivityAction('course_group_created').category, 'classroom');
  assert.equal(describeActivityAction('subscription_smart_activated').category, 'subscriptions');
  assert.equal(describeActivityAction('feature_flag_updated').category, 'admin');
  assert.equal(describeActivityAction('google_drive_restore').category, 'backups');
  assert.equal(describeActivityAction('password_updated').category, 'account');
  assert.equal(describeActivityAction('custom_listing_sync').category, 'listings');
  assert.equal(describeActivityAction('totally_unknown_event').category, 'other');
});

test('enrichActivityLogs & filterActivityLogs support multi-facet search, category, user, and date filters', () => {
  const enriched = enrichActivityLogs(sampleLogs, sampleUsers);
  assert.equal(enriched.length, 4);
  assert.equal(enriched[0].actorName, 'Ahmed Ali');
  assert.equal(enriched[0].actorUsername, 'ahmed');

  // Search by metadata value
  const byMeta = filterActivityLogs(enriched, { search: 'enr_9', nowMs: NOW_MS });
  assert.equal(byMeta.length, 1);
  assert.equal(byMeta[0].log.id, 'log_2');

  // Search by @username
  const byUsername = filterActivityLogs(enriched, { search: '@sara', nowMs: NOW_MS });
  assert.equal(byUsername.length, 1);
  assert.equal(byUsername[0].log.user_id, 'u_2');

  // Filter by category
  const listingsOnly = filterActivityLogs(enriched, { category: 'listings', nowMs: NOW_MS });
  assert.equal(listingsOnly.length, 1);

  // Filter by date window (today vs 7d vs 30d)
  assert.equal(filterActivityLogs(enriched, { dateRange: 'today', nowMs: NOW_MS }).length, 1);
  assert.equal(filterActivityLogs(enriched, { dateRange: '7d', nowMs: NOW_MS }).length, 2);
  assert.equal(filterActivityLogs(enriched, { dateRange: '30d', nowMs: NOW_MS }).length, 3);
});

test('computeActivityLogStats and groupActivityLogsByDay aggregate counts and labels accurately', () => {
  const enriched = enrichActivityLogs(sampleLogs, sampleUsers);
  const stats = computeActivityLogStats(enriched, NOW_MS);
  assert.equal(stats.total, 4);
  assert.equal(stats.todayCount, 1);
  assert.equal(stats.last7DaysCount, 2);
  assert.equal(stats.uniqueUsersCount, 2);
  assert.equal(stats.categoryCounts.listings, 1);
  assert.equal(stats.categoryCounts.classroom, 1);

  const groupsAr = groupActivityLogsByDay(enriched, 'ar', NOW_MS);
  assert.equal(groupsAr[0].label, 'اليوم');
  assert.equal(groupsAr[1].label, 'أمس');
  assert.equal(groupsAr.length, 4);
});

test('buildActivityLogsCsv neutralizes formula injection and buildActivityLogsJson emits valid JSON', () => {
  const enriched = enrichActivityLogs(sampleLogs, sampleUsers);
  const csv = buildActivityLogsCsv(enriched, 'en');
  assert.ok(csv.startsWith('\uFEFF"ID","Timestamp"'));
  // Ensure '=CMD|calc' is prefixed with single quote to block Excel formula execution
  assert.ok(csv.includes('"\'=CMD|calc"'));

  const json = buildActivityLogsJson(enriched);
  const parsed = JSON.parse(json) as Array<{ id: string; actor_name: string }>;
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].id, 'log_1');
  assert.equal(parsed[0].actor_name, 'Ahmed Ali');
});

test('mergeActivityLogLists deduplicates by id and keeps descending order', () => {
  const merged = mergeActivityLogLists(
    [sampleLogs[0], sampleLogs[1]],
    [sampleLogs[1], sampleLogs[2], sampleLogs[3]]
  );
  assert.equal(merged.map((l) => l.id).join(','), 'log_1,log_2,log_3,log_4');
});
