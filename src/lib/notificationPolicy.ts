import { AppNotification, NotificationType } from '../types/sila';

export type NotificationPermState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface ListingAlertPreferences {
  comments: boolean;
  chats: boolean;
  enrollments: boolean;
  classReminders: boolean;
  listingUpdates: boolean;
}

export const DEFAULT_LISTING_ALERT_PREFS: ListingAlertPreferences = {
  comments: true,
  chats: true,
  enrollments: true,
  classReminders: true,
  listingUpdates: true,
};

export interface NotificationSystemStatus {
  supported: boolean;
  platform: 'android' | 'pwa' | 'web';
  isNative: boolean;
  isStandalone: boolean;
  isIOS: boolean;
  permission: NotificationPermState;
  backgroundSyncReady: boolean;
  periodicSyncSupported: boolean;
  fcmToken?: string;
}

export interface AllPermissionsStatus {
  isNative: boolean;
  notifications: NotificationPermState;
  camera: NotificationPermState;
  microphone: NotificationPermState;
  media: NotificationPermState;
  allCoreGranted: boolean;
  initialPromptCompleted: boolean;
}

export function isCorePermissionsReady(status: AllPermissionsStatus): boolean {
  if (status.allCoreGranted) return true;
  const notifOk = status.notifications === 'granted' || status.notifications === 'unsupported';
  const cameraOk = status.camera === 'granted' || status.camera === 'unsupported';
  const micOk = status.microphone === 'granted' || status.microphone === 'unsupported';
  const mediaOk = !status.isNative || status.media === 'granted' || status.media === 'unsupported';
  return notifOk && cameraOk && micOk && mediaOk;
}

export function shouldShowNotificationBanner(status: NotificationSystemStatus | null): boolean {
  if (!status || !status.supported) return false;
  return status.permission === 'default' || status.permission === 'denied';
}

export function shouldDeliverPhoneAlertForType(
  type: NotificationType,
  prefs: ListingAlertPreferences
): boolean {
  if (type === 'admin_notice') return true;
  if (type === 'new_comment') return prefs.comments;
  if (type === 'new_chat' || type === 'new_message') return prefs.chats;
  if (type === 'new_enrollment' || type === 'payment_approved') return prefs.enrollments;
  if (type === 'class_reminder' || type === 'group_added') return prefs.classReminders;
  if (type === 'subscription_update' || type === 'general') {
    return prefs.listingUpdates;
  }
  return true;
}

export function normalizeNotificationSection(raw?: string): AppNotification['target_section'] {
  if (raw === 'marketplace' || raw === 'mypage' || raw === 'workspace' || raw === 'classroom') {
    return raw;
  }
  return 'workspace';
}

export function sanitizeFcmToken(token?: string | null): string | undefined {
  if (typeof token !== 'string') return undefined;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 512) return undefined;
  return trimmed;
}

export function buildNotificationDeviceCloudPayload(params: {
  uid: string;
  deviceId: string;
  platform: 'web' | 'pwa' | 'android';
  permissionStatus: NotificationPermState;
  backgroundEnabled: boolean;
  fcmToken?: string;
}): {
  uid: string;
  device_id: string;
  platform: 'web' | 'pwa' | 'android';
  permission_status: NotificationPermState;
  background_enabled: boolean;
  fcm_token?: string;
} | null {
  const cleanUid = params.uid.trim();
  const cleanDeviceId = params.deviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (!cleanUid || cleanDeviceId.length < 4) return null;

  const cleanToken = sanitizeFcmToken(params.fcmToken);
  const payload: {
    uid: string;
    device_id: string;
    platform: 'web' | 'pwa' | 'android';
    permission_status: NotificationPermState;
    background_enabled: boolean;
    fcm_token?: string;
  } = {
    uid: cleanUid,
    device_id: cleanDeviceId,
    platform: params.platform,
    permission_status: params.permissionStatus,
    background_enabled: Boolean(params.backgroundEnabled),
  };

  if (cleanToken) {
    payload.fcm_token = cleanToken;
  }

  return payload;
}
