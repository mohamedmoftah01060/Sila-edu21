import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNotificationDeviceCloudPayload,
  DEFAULT_LISTING_ALERT_PREFS,
  isCorePermissionsReady,
  normalizeNotificationSection,
  sanitizeFcmToken,
  shouldDeliverPhoneAlertForType,
  shouldShowNotificationBanner,
} from './notificationPolicy';

test('isCorePermissionsReady checks only standard core permissions without battery exemption', () => {
  assert.equal(
    isCorePermissionsReady({
      isNative: true,
      notifications: 'granted',
      camera: 'granted',
      microphone: 'granted',
      media: 'granted',
      allCoreGranted: true,
      initialPromptCompleted: false,
    }),
    true
  );

  assert.equal(
    isCorePermissionsReady({
      isNative: true,
      notifications: 'default',
      camera: 'granted',
      microphone: 'granted',
      media: 'granted',
      allCoreGranted: false,
      initialPromptCompleted: false,
    }),
    false
  );

  assert.equal(
    isCorePermissionsReady({
      isNative: false,
      notifications: 'granted',
      camera: 'unsupported',
      microphone: 'granted',
      media: 'granted',
      allCoreGranted: false,
      initialPromptCompleted: true,
    }),
    true
  );
});

test('shouldShowNotificationBanner only prompts for notification permission state (never battery exemption)', () => {
  assert.equal(
    shouldShowNotificationBanner({
      supported: true,
      platform: 'android',
      isNative: true,
      isStandalone: true,
      isIOS: false,
      permission: 'granted',
      backgroundSyncReady: true,
      periodicSyncSupported: true,
    }),
    false
  );

  assert.equal(
    shouldShowNotificationBanner({
      supported: true,
      platform: 'android',
      isNative: true,
      isStandalone: true,
      isIOS: false,
      permission: 'default',
      backgroundSyncReady: false,
      periodicSyncSupported: true,
    }),
    true
  );

  assert.equal(
    shouldShowNotificationBanner({
      supported: true,
      platform: 'pwa',
      isNative: false,
      isStandalone: true,
      isIOS: false,
      permission: 'denied',
      backgroundSyncReady: false,
      periodicSyncSupported: false,
    }),
    true
  );
});

test('shouldDeliverPhoneAlertForType always delivers admin notices and respects category preferences', () => {
  const allDisabled = {
    comments: false,
    chats: false,
    enrollments: false,
    classReminders: false,
    listingUpdates: false,
  };

  assert.equal(shouldDeliverPhoneAlertForType('admin_notice', allDisabled), true);
  assert.equal(shouldDeliverPhoneAlertForType('new_message', allDisabled), false);
  assert.equal(shouldDeliverPhoneAlertForType('new_chat', DEFAULT_LISTING_ALERT_PREFS), true);
  assert.equal(shouldDeliverPhoneAlertForType('class_reminder', DEFAULT_LISTING_ALERT_PREFS), true);
  assert.equal(shouldDeliverPhoneAlertForType('new_comment', { ...DEFAULT_LISTING_ALERT_PREFS, comments: false }), false);
});

test('buildNotificationDeviceCloudPayload includes clean fcm_token and omits battery_unrestricted', () => {
  const payload = buildNotificationDeviceCloudPayload({
    uid: 'user_123',
    deviceId: 'dev_abc$123',
    platform: 'android',
    permissionStatus: 'granted',
    backgroundEnabled: true,
    fcmToken: '  fcm-token-xyz  ',
  });

  assert.deepEqual(payload, {
    uid: 'user_123',
    device_id: 'dev_abc_123',
    platform: 'android',
    permission_status: 'granted',
    background_enabled: true,
    fcm_token: 'fcm-token-xyz',
  });
  assert.equal('battery_unrestricted' in (payload ?? {}), false);
  assert.equal(sanitizeFcmToken('   '), undefined);
  assert.equal(sanitizeFcmToken('x'.repeat(513)), undefined);
});

test('normalizeNotificationSection falls back safely to workspace', () => {
  assert.equal(normalizeNotificationSection('classroom'), 'classroom');
  assert.equal(normalizeNotificationSection('unknown'), 'workspace');
});
