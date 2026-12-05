import { AppNotification } from '../types/sila';
import { isValidDate } from './utils';

export const DEFAULT_LEGACY_NOTIFICATION_LOOKBACK_MS = 24 * 60 * 60 * 1000;

export function resolveNotificationCutoffMs(params: {
  notificationsLastCheckedAt?: Date;
  lastLoginAt?: Date;
  sessionStartedAtMs: number;
  fallbackLookbackMs?: number;
}): number {
  if (params.notificationsLastCheckedAt && isValidDate(params.notificationsLastCheckedAt)) {
    return params.notificationsLastCheckedAt.getTime();
  }
  if (params.lastLoginAt && isValidDate(params.lastLoginAt)) {
    return params.lastLoginAt.getTime();
  }
  const lookback =
    typeof params.fallbackLookbackMs === 'number' && params.fallbackLookbackMs >= 0
      ? params.fallbackLookbackMs
      : DEFAULT_LEGACY_NOTIFICATION_LOOKBACK_MS;
  return Math.max(0, params.sessionStartedAtMs - lookback);
}

export function isRecentUnreadAccountNotification(
  notification: AppNotification,
  params: {
    currentUserUid?: string | null;
    cutoffMs: number;
    optimisticallyHandledIds?: Set<string>;
  }
): boolean {
  if (!params.currentUserUid) return false;
  if (notification.recipient_id !== params.currentUserUid) return false;
  if (notification.is_read) return false;
  if (notification.is_dismissed) return false;
  if (params.optimisticallyHandledIds?.has(notification.id)) return false;
  if (!isValidDate(notification.created_at)) return false;
  return notification.created_at.getTime() >= params.cutoffMs;
}

export function filterRecentAccountNotifications(
  notifications: AppNotification[],
  params: {
    currentUserUid?: string | null;
    cutoffMs: number;
    optimisticallyHandledIds?: Set<string>;
  }
): AppNotification[] {
  if (!params.currentUserUid || notifications.length === 0) return [];
  return notifications
    .filter((item) => isRecentUnreadAccountNotification(item, params))
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

export function findStalePreCutoffNotificationIds(
  notifications: AppNotification[],
  params: {
    currentUserUid?: string | null;
    cutoffMs: number;
    graceMs?: number;
  }
): string[] {
  if (!params.currentUserUid || notifications.length === 0) return [];
  const grace = typeof params.graceMs === 'number' && params.graceMs >= 0 ? params.graceMs : 60_000;
  const threshold = params.cutoffMs - grace;
  if (threshold <= 0) return [];
  const staleIds: string[] = [];
  for (const n of notifications) {
    if (n.recipient_id !== params.currentUserUid) continue;
    if (n.is_read || n.is_dismissed) continue;
    if (!isValidDate(n.created_at)) continue;
    if (n.created_at.getTime() < threshold) {
      staleIds.push(n.id);
    }
  }
  return staleIds;
}
