import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LEGACY_NOTIFICATION_LOOKBACK_MS,
  filterRecentAccountNotifications,
  findStalePreCutoffNotificationIds,
  resolveNotificationCutoffMs,
} from './recentNotifications';
import { AppNotification } from '../types/sila';

function makeNotif(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: 'ntf_1',
    recipient_id: 'user_1',
    sender_id: 'user_2',
    sender_name: 'Sender',
    type: 'new_message',
    title: 'New message',
    body: 'Hello there',
    target_section: 'workspace',
    is_read: false,
    created_at: new Date('2026-11-26T12:00:00Z'),
    ...overrides,
  };
}

test('resolveNotificationCutoffMs prioritizes notifications_last_checked_at over last_login_at and fallback', () => {
  const checked = new Date('2026-11-26T11:00:00Z');
  const login = new Date('2026-11-26T10:00:00Z');
  const sessionStart = new Date('2026-11-26T12:00:00Z').getTime();

  assert.equal(
    resolveNotificationCutoffMs({
      notificationsLastCheckedAt: checked,
      lastLoginAt: login,
      sessionStartedAtMs: sessionStart,
    }),
    checked.getTime()
  );

  assert.equal(
    resolveNotificationCutoffMs({
      notificationsLastCheckedAt: undefined,
      lastLoginAt: login,
      sessionStartedAtMs: sessionStart,
    }),
    login.getTime()
  );

  assert.equal(
    resolveNotificationCutoffMs({
      notificationsLastCheckedAt: undefined,
      lastLoginAt: undefined,
      sessionStartedAtMs: sessionStart,
    }),
    sessionStart - DEFAULT_LEGACY_NOTIFICATION_LOOKBACK_MS
  );
});

test('filters out old, read, dismissed, optimistically handled, and other-account notifications', () => {
  const cutoffMs = new Date('2026-11-26T11:00:00Z').getTime();
  const list: AppNotification[] = [
    makeNotif({
      id: 'old_unread',
      created_at: new Date('2026-11-26T10:59:59Z'),
      is_read: false,
    }),
    makeNotif({
      id: 'already_read',
      created_at: new Date('2026-11-26T11:30:00Z'),
      is_read: true,
    }),
    makeNotif({
      id: 'dismissed_item',
      created_at: new Date('2026-11-26T11:35:00Z'),
      is_read: false,
      is_dismissed: true,
    }),
    makeNotif({
      id: 'other_user',
      recipient_id: 'user_other',
      created_at: new Date('2026-11-26T11:40:00Z'),
      is_read: false,
    }),
    makeNotif({
      id: 'optimistic_read',
      created_at: new Date('2026-11-26T11:45:00Z'),
      is_read: false,
    }),
    makeNotif({
      id: 'recent_valid_1',
      created_at: new Date('2026-11-26T11:20:00Z'),
      is_read: false,
    }),
    makeNotif({
      id: 'recent_valid_2',
      created_at: new Date('2026-11-26T11:50:00Z'),
      is_read: false,
    }),
  ];

  const result = filterRecentAccountNotifications(list, {
    currentUserUid: 'user_1',
    cutoffMs,
    optimisticallyHandledIds: new Set(['optimistic_read']),
  });

  assert.deepEqual(
    result.map((n) => n.id),
    ['recent_valid_2', 'recent_valid_1']
  );
});

test('findStalePreCutoffNotificationIds targets only unread notifications strictly older than cutoff minus grace', () => {
  const cutoffMs = new Date('2026-11-26T11:00:00Z').getTime();
  const list: AppNotification[] = [
    makeNotif({
      id: 'very_old_unread',
      created_at: new Date('2026-11-26T10:00:00Z'),
      is_read: false,
    }),
    makeNotif({
      id: 'borderline_within_grace',
      created_at: new Date('2026-11-26T10:59:30Z'),
      is_read: false,
    }),
    makeNotif({
      id: 'already_read_old',
      created_at: new Date('2026-11-26T09:00:00Z'),
      is_read: true,
    }),
    makeNotif({
      id: 'recent_unread',
      created_at: new Date('2026-11-26T11:05:00Z'),
      is_read: false,
    }),
  ];

  const staleIds = findStalePreCutoffNotificationIds(list, {
    currentUserUid: 'user_1',
    cutoffMs,
  });

  assert.deepEqual(staleIds, ['very_old_unread']);
});
