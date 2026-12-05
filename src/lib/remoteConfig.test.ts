import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_FEATURE_FLAG_KEYS,
  computeRolloutBucket,
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getFeatureDisabledMessage,
  getSafeRemoteHttpUrl,
  getSafeRemoteNumber,
  isFeatureEnabled,
  normalizeFeatureFlagsConfig,
  normalizeRemoteVariablesConfig,
} from './remoteConfig';

test('computeRolloutBucket is deterministic and stays within 0..99', () => {
  const b1 = computeRolloutBucket('workspace_chats:user_123');
  const b2 = computeRolloutBucket('workspace_chats:user_123');
  assert.equal(b1, b2);
  assert.ok(b1 >= 0 && b1 < 100);

  for (let i = 0; i < 200; i += 1) {
    const bucket = computeRolloutBucket(`marketplace_booking:uid_${i}`);
    assert.ok(Number.isInteger(bucket) && bucket >= 0 && bucket < 100);
  }
});

test('isFeatureEnabled handles disabled, 0%, 100%, and staged rollout', () => {
  const config = normalizeFeatureFlagsConfig({
    flags: {
      marketplace_create_listing: { enabled: false, rollout_percentage: 100 },
      marketplace_booking: { enabled: true, rollout_percentage: 0 },
      marketplace_comments: { enabled: true, rollout_percentage: 100 },
      workspace_chats: { enabled: true, rollout_percentage: 50 },
    },
  });

  assert.equal(
    isFeatureEnabled(config, 'marketplace_create_listing', { uid: 'user_abc' }),
    false
  );
  assert.equal(
    isFeatureEnabled(config, 'marketplace_booking', { uid: 'user_abc' }),
    false
  );
  assert.equal(
    isFeatureEnabled(config, 'marketplace_comments', { uid: 'user_abc' }),
    true
  );

  // Staged 50% rollout must match deterministic bucket < 50
  const uid = 'user_stage_check_42';
  const expected = computeRolloutBucket(`workspace_chats:${uid}`) < 50;
  assert.equal(isFeatureEnabled(config, 'workspace_chats', { uid }), expected);
});

test('normalizeFeatureFlagsConfig preserves defaults for missing or malformed entries', () => {
  const normalized = normalizeFeatureFlagsConfig({
    flags: {
      marketplace_ratings: { enabled: 'not-a-bool', rollout_percentage: 999 },
    },
  });

  for (const key of ALL_FEATURE_FLAG_KEYS) {
    assert.ok(key in normalized.flags);
    assert.ok(
      normalized.flags[key].rollout_percentage >= 0 &&
        normalized.flags[key].rollout_percentage <= 100
    );
  }
  assert.equal(normalized.flags.marketplace_ratings.enabled, true);
  assert.equal(normalized.flags.marketplace_ratings.rollout_percentage, 100);
});

test('normalizeRemoteVariablesConfig safely clamps limits and strips unsafe URLs', () => {
  const normalized = normalizeRemoteVariablesConfig({
    announcement_enabled: true,
    announcement_tone: 'invalid_tone',
    announcement_text_ar: 'صيانة مجدولة الليلة',
    announcement_link_url: 'javascript:alert(1)',
    max_active_listings_per_user: -10,
    max_listing_price: 99999999,
    max_comments_per_listing: 'NaN',
    max_group_members: 25,
    max_attachment_mb: 100,
    help_center_url: 'https://help.sila.edu/guide',
    community_url: 'ftp://example.com',
  });

  assert.equal(normalized.announcement_enabled, true);
  assert.equal(normalized.announcement_tone, 'info');
  assert.equal(normalized.announcement_text_ar, 'صيانة مجدولة الليلة');
  assert.equal(normalized.announcement_link_url, '');
  assert.equal(normalized.max_active_listings_per_user, 1);
  assert.equal(normalized.max_listing_price, 1_000_000);
  assert.equal(
    normalized.max_comments_per_listing,
    DEFAULT_REMOTE_VARIABLES_CONFIG.max_comments_per_listing
  );
  assert.equal(normalized.max_group_members, 25);
  assert.equal(normalized.max_attachment_mb, 25);
  assert.equal(normalized.help_center_url, 'https://help.sila.edu/guide');
  assert.equal(normalized.community_url, '');
});

test('getSafeRemoteHttpUrl and getSafeRemoteNumber enforce safety bounds', () => {
  assert.equal(getSafeRemoteHttpUrl('https://sila.edu/support'), 'https://sila.edu/support');
  assert.equal(getSafeRemoteHttpUrl('data:text/html,xss'), '');
  assert.equal(getSafeRemoteHttpUrl('not a url'), '');
  assert.equal(getSafeRemoteNumber('invalid', 30, 1, 100), 30);
  assert.equal(getSafeRemoteNumber(150, 30, 1, 100), 100);
});

test('getFeatureDisabledMessage returns custom text or polite fallback in AR/EN', () => {
  const config = normalizeFeatureFlagsConfig({
    flags: {
      marketplace_booking: {
        enabled: false,
        rollout_percentage: 0,
        disabled_message_ar: 'الحجز متوقف للصيانة حتى الغد.',
        disabled_message_en: 'Booking is paused for maintenance until tomorrow.',
      },
    },
  });

  assert.equal(
    getFeatureDisabledMessage(config, 'marketplace_booking', 'ar'),
    'الحجز متوقف للصيانة حتى الغد.'
  );
  assert.equal(
    getFeatureDisabledMessage(config, 'marketplace_booking', 'en'),
    'Booking is paused for maintenance until tomorrow.'
  );

  const fallbackEn = getFeatureDisabledMessage(
    DEFAULT_FEATURE_FLAGS_CONFIG,
    'workspace_chats',
    'en'
  );
  assert.ok(fallbackEn.includes('temporarily disabled'));
});
