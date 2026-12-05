import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATFORM_SETTINGS_REFRESH_INTERVAL_MS,
  PLATFORM_SETTINGS_TTL_MS,
  createPlatformSettingsRefreshController,
  type PlatformSettingDocKey,
} from './platformSettingsRefresh.ts';

type TestSettingsMap = {
  subscriptions: { monthly_price: number };
  app_release: { latest_version: string };
  contact_links: { support_email: string };
  feature_flags: { maintenance_mode: boolean };
  remote_variables: { banner: string };
};

const ALL_KEYS: readonly PlatformSettingDocKey[] = [
  'subscriptions',
  'app_release',
  'contact_links',
  'feature_flags',
  'remote_variables',
];

function createFakeEventTarget() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener(event: string, cb: () => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(cb);
    },
    removeEventListener(event: string, cb: () => void) {
      listeners.get(event)?.delete(cb);
    },
    dispatch(event: string) {
      for (const cb of listeners.get(event) ?? []) cb();
    },
    listenerCount(event: string) {
      return listeners.get(event)?.size ?? 0;
    },
  };
}

test('Platform settings refresh respects short TTL cache and avoids redundant reads on rapid resume', async (t) => {
  const startNow = Date.UTC(2026, 11, 4, 10, 0, 0);
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: startNow });

  let fetchCalls = 0;
  let versionCounter = 1;
  const applied: Partial<TestSettingsMap> = {};

  const controller = createPlatformSettingsRefreshController<TestSettingsMap>({
    keys: ALL_KEYS,
    ttlMs: PLATFORM_SETTINGS_TTL_MS,
    fetchDoc: async <K extends PlatformSettingDocKey>(key: K): Promise<TestSettingsMap[K]> => {
      fetchCalls += 1;
      const table: TestSettingsMap = {
        feature_flags: { maintenance_mode: versionCounter > 1 },
        app_release: { latest_version: `1.0.${versionCounter}` },
        remote_variables: { banner: `v${versionCounter}` },
        contact_links: { support_email: 'help@sila.edu' },
        subscriptions: { monthly_price: 250 },
      };
      return table[key];
    },
    onValue: (key, value) => {
      (applied as Record<string, unknown>)[key] = value;
    },
  });

  // Initial read fetches all 5 docs
  const first = await controller.refresh();
  assert.equal(first.skippedByTtl, false);
  assert.equal(fetchCalls, 5);
  assert.equal(applied.app_release?.latest_version, '1.0.1');

  // Within TTL (30s later): skipped cleanly
  t.mock.timers.tick(30_000);
  const withinTtl = await controller.refresh();
  assert.equal(withinTtl.skippedByTtl, true);
  assert.equal(fetchCalls, 5);

  // Past TTL (another 35s => 65s total): refreshes fresh values
  versionCounter = 2;
  t.mock.timers.tick(35_000);
  const afterTtl = await controller.refresh();
  assert.equal(afterTtl.skippedByTtl, false);
  assert.equal(fetchCalls, 10);
  assert.equal(applied.app_release?.latest_version, '1.0.2');
  assert.equal(applied.feature_flags?.maintenance_mode, true);
});

test('Platform settings refresh executes every 5 minutes and on visibilitychange/focus/native resume', async (t) => {
  const startNow = Date.UTC(2026, 11, 4, 10, 0, 0);
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: startNow });

  const docTarget = createFakeEventTarget();
  const winTarget = createFakeEventTarget();
  const nativeHolder: { resume: (() => void) | null } = { resume: null };
  let fetchBatches = 0;

  const controller = createPlatformSettingsRefreshController<TestSettingsMap>({
    keys: ALL_KEYS,
    fetchDoc: async <K extends PlatformSettingDocKey>(key: K): Promise<TestSettingsMap[K]> => {
      if (key === 'subscriptions') fetchBatches += 1;
      const table: TestSettingsMap = {
        feature_flags: { maintenance_mode: false },
        app_release: { latest_version: '2.0.0' },
        remote_variables: { banner: 'ok' },
        contact_links: { support_email: 'support@sila.edu' },
        subscriptions: { monthly_price: 250 },
      };
      return table[key];
    },
    onValue: () => {},
  });

  const stop = controller.startAutoRefresh({
    docTarget,
    winTarget,
    subscribeNativeResume: (cb) => {
      nativeHolder.resume = cb;
      return () => {
        nativeHolder.resume = null;
      };
    },
  });

  const flushMicrotasks = async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
    }
  };

  await flushMicrotasks();
  assert.equal(fetchBatches, 1);

  // Advance 5 minutes => periodic timer triggers refresh
  t.mock.timers.tick(PLATFORM_SETTINGS_REFRESH_INTERVAL_MS);
  await flushMicrotasks();
  assert.equal(fetchBatches, 2);

  // Hidden visibilitychange does NOT fetch
  docTarget.visibilityState = 'hidden';
  t.mock.timers.tick(PLATFORM_SETTINGS_TTL_MS + 1000);
  docTarget.dispatch('visibilitychange');
  await flushMicrotasks();
  assert.equal(fetchBatches, 2);

  // Visible visibilitychange past TTL DOES fetch
  docTarget.visibilityState = 'visible';
  docTarget.dispatch('visibilitychange');
  await flushMicrotasks();
  assert.equal(fetchBatches, 3);

  // Native app resume past TTL DOES fetch
  t.mock.timers.tick(PLATFORM_SETTINGS_TTL_MS + 1000);
  nativeHolder.resume?.();
  await flushMicrotasks();
  assert.equal(fetchBatches, 4);

  stop();
  assert.equal(docTarget.listenerCount('visibilitychange'), 0);
  assert.equal(winTarget.listenerCount('focus'), 0);
  assert.equal(nativeHolder.resume, null);
});

test('Failed settings refresh preserves last known good values instead of resetting to defaults', async (t) => {
  const startNow = Date.UTC(2026, 11, 4, 10, 0, 0);
  t.mock.timers.enable({ apis: ['Date'], now: startNow });

  let shouldFailFlags = false;
  const applied: Partial<TestSettingsMap> = {};

  const controller = createPlatformSettingsRefreshController<TestSettingsMap>({
    keys: ALL_KEYS,
    fetchDoc: async <K extends PlatformSettingDocKey>(key: K): Promise<TestSettingsMap[K]> => {
      if (key === 'feature_flags' && shouldFailFlags) {
        throw new Error('network-offline');
      }
      const table: TestSettingsMap = {
        feature_flags: { maintenance_mode: true },
        app_release: { latest_version: '3.1.0' },
        remote_variables: { banner: 'Custom live banner' },
        contact_links: { support_email: 'live@sila.edu' },
        subscriptions: { monthly_price: 399 },
      };
      return table[key];
    },
    onValue: (key, value) => {
      (applied as Record<string, unknown>)[key] = value;
    },
  });

  await controller.refresh();
  assert.equal(applied.feature_flags?.maintenance_mode, true);

  // Now simulate offline error on feature_flags after TTL expires
  shouldFailFlags = true;
  t.mock.timers.tick(PLATFORM_SETTINGS_TTL_MS + 5000);
  const res = await controller.refresh();

  assert.deepEqual(res.failedKeys, ['feature_flags']);
  // Critical assertion: last good value MUST still be intact
  assert.equal(applied.feature_flags?.maintenance_mode, true);
  assert.equal(controller.getLastGoodValue('feature_flags')?.maintenance_mode, true);
});
