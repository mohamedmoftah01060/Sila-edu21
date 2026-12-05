import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createAppLifecycleController, VisibilityDocumentTarget } from './appLifecycle';
import {
  createTtlMemoryCache,
  PUBLIC_USER_PROFILE_CACHE_TTL_MS,
  readDocCacheFirst,
  readQueryCacheFirst,
} from './firestoreCacheFirst';
import {
  AppScreenSection,
  countPersistentListeners,
  getAppRealtimeListenerPlan,
} from './listenerGating';
import { createListenerRegistry } from './listenerRegistry';
import type { UserRole } from '../types/sila';

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createFakeVisibilityDoc(initial: DocumentVisibilityState = 'visible') {
  const listeners = new Map<string, Set<() => void>>();
  let visibilityState: DocumentVisibilityState = initial;

  const target: VisibilityDocumentTarget & {
    triggerVisibility: (next: DocumentVisibilityState) => void;
    listenerCount: () => number;
  } = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(event: string, cb: () => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
    },
    removeEventListener(event: string, cb: () => void) {
      listeners.get(event)?.delete(cb);
    },
    triggerVisibility(next: DocumentVisibilityState) {
      visibilityState = next;
      listeners.get('visibilitychange')?.forEach((cb) => cb());
    },
    listenerCount() {
      return listeners.get('visibilitychange')?.size ?? 0;
    },
  };
  return target;
}

test('Phase 3 Lifecycle Controller: handles document visibility and Capacitor App state cleanly without leaks', () => {
  let fakeNow = 1_000_000;
  const docTarget = createFakeVisibilityDoc('visible');
  const nativeBridge: {
    cb: ((isActive: boolean) => void) | null;
    emit: (isActive: boolean) => void;
  } = {
    cb: null,
    emit(isActive: boolean) {
      this.cb?.(isActive);
    },
  };
  let nativeDisposed = false;

  const controller = createAppLifecycleController({
    docTarget,
    subscribeNativeAppState: (cb) => {
      nativeBridge.cb = cb;
      return () => {
        nativeDisposed = true;
        nativeBridge.cb = null;
      };
    },
    now: () => fakeNow,
  });

  const observed: Array<{ isBackgrounded: boolean; resumeCount: number }> = [];
  const unsub = controller.subscribe((s) =>
    observed.push({ isBackgrounded: s.isBackgrounded, resumeCount: s.resumeCount })
  );

  assert.equal(controller.isBackgrounded(), false);
  assert.equal(docTarget.listenerCount(), 1);
  assert.equal(controller.getState().resumeCount, 0);

  // Web visibility goes hidden -> backgrounded
  fakeNow += 1_000;
  docTarget.triggerVisibility('hidden');
  assert.equal(controller.isBackgrounded(), true);
  assert.equal(controller.getState().lastBackgroundedAt, 1_001_000);

  // Duplicate hidden / native inactive should not re-emit
  nativeBridge.emit(false);
  assert.equal(observed.length, 1);

  // Web visibility returns visible -> waits if native still inactive
  docTarget.triggerVisibility('visible');
  assert.equal(controller.isBackgrounded(), true);

  // Native returns active -> foreground resume increments resumeCount once
  fakeNow += 2_000;
  nativeBridge.emit(true);
  assert.equal(controller.isBackgrounded(), false);
  assert.equal(controller.getState().resumeCount, 1);
  assert.equal(controller.getState().lastResumedAt, 1_003_000);
  assert.deepEqual(observed, [
    { isBackgrounded: true, resumeCount: 0 },
    { isBackgrounded: false, resumeCount: 1 },
  ]);

  // Native-only background + resume clears properly
  fakeNow += 500;
  nativeBridge.emit(false);
  assert.equal(controller.isBackgrounded(), true);
  fakeNow += 500;
  nativeBridge.emit(true);
  assert.equal(controller.isBackgrounded(), false);
  assert.equal(controller.getState().resumeCount, 2);

  unsub();
  controller.dispose();
  assert.equal(docTarget.listenerCount(), 0);
  assert.equal(nativeDisposed, true);
});

test('Phase 3 Background Pause & Role Listener Caps: zero non-essential listeners in background and <= target caps in foreground', () => {
  const roles: Array<{ role: UserRole | null; auth: boolean; cap: number }> = [
    { role: null, auth: false, cap: 3 },
    { role: 'student', auth: true, cap: 12 },
    { role: 'parent', auth: true, cap: 14 },
    { role: 'instructor', auth: true, cap: 14 },
    { role: 'academy', auth: true, cap: 14 },
  ];
  const screens: AppScreenSection[] = ['marketplace', 'classroom', 'mypage', 'workspace', 'settings'];

  for (const { role, auth, cap } of roles) {
    for (const activeSection of screens) {
      // Foreground counts (including max active panel child listeners on classroom)
      const fgPlan = getAppRealtimeListenerPlan({
        isAuthenticatedAndVerified: auth,
        role,
        isSuperAdmin: false,
        activeSection,
        isBackgrounded: false,
      });
      const fgBaseCount = countPersistentListeners(fgPlan);
      const childPanelListeners =
        activeSection === 'classroom' && (role === 'academy' || role === 'instructor')
          ? 2 // selected enrollment logs + dossier
          : activeSection === 'classroom' && role === 'student'
            ? 1 // expanded lesson follow-up panel
            : activeSection === 'marketplace' && auth
              ? 1 // listing comments panel when a listing is open
              : 0;

      assert.ok(
        fgBaseCount + childPanelListeners <= cap,
        `Expected ${role || 'guest'} on ${activeSection} (${fgBaseCount}+${childPanelListeners}) <= ${cap}`
      );

      // Background counts: ONLY essential authUserProfile for authenticated users, 0 non-essential!
      const bgPlan = getAppRealtimeListenerPlan({
        isAuthenticatedAndVerified: auth,
        role,
        isSuperAdmin: false,
        activeSection,
        isBackgrounded: true,
      });
      const bgCount = countPersistentListeners(bgPlan);
      assert.equal(bgCount, auth ? 1 : 0, `Background listeners for ${role || 'guest'} on ${activeSection}`);
      assert.equal(bgPlan.unreadNotifications, false);
      assert.equal(bgPlan.marketplaceListings, false);
      assert.equal(bgPlan.chatsAsStudent, false);
      assert.equal(bgPlan.chatsAsProvider, false);
      assert.equal(bgPlan.enrollmentsAsStudent, false);
      assert.equal(bgPlan.enrollmentsAsProvider, false);
      assert.equal(bgPlan.courseGroupsAsProvider, false);
      assert.equal(bgPlan.meetingRoomsSent, false);
      assert.equal(bgPlan.adminGlobalCollections, false);
    }
  }

  // Even superAdmin pauses all non-essential listeners on background
  const adminBg = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'super_admin',
    isSuperAdmin: true,
    activeSection: 'admin',
    isBackgrounded: true,
  });
  assert.equal(countPersistentListeners(adminBg), 1);
  assert.equal(adminBg.authUserProfile, true);
  assert.equal(adminBg.platformSettingsLive, false);
  assert.equal(adminBg.adminGlobalCollections, false);
  assert.equal(adminBg.unreadNotifications, false);
});

test('Phase 3 Central Listener Registry: tracks screen breakdown, dev-only report gating, pause/resume, and zero leaks across navigation', () => {
  const devRegistry = createListenerRegistry({ initialScreen: 'marketplace', isDev: true });
  const prodRegistry = createListenerRegistry({ initialScreen: 'marketplace', isDev: false });

  assert.equal(prodRegistry.getDevReport(), null);

  let unsubCount = 0;
  const makeUnsub = () => () => {
    unsubCount += 1;
  };

  // Auth essential listener stays mounted across screens and background
  const authUnsub = devRegistry.registerManaged(
    { key: 'auth:user_profile', screen: 'auth', essential: true },
    makeUnsub
  );

  // Mount Marketplace listeners
  let screenUnsubs = [
    devRegistry.registerManaged(
      { key: 'marketplace:listings', screen: 'marketplace', essential: false },
      makeUnsub
    ),
    devRegistry.registerManaged(
      { key: 'marketplace:reviews', screen: 'marketplace', essential: false },
      makeUnsub
    ),
    devRegistry.registerManaged(
      { key: 'notifications:unread', screen: 'marketplace', essential: false },
      makeUnsub
    ),
  ];

  let report = devRegistry.getDevReport();
  assert.ok(report);
  assert.equal(report.totalActive, 4);
  assert.equal(report.essentialCount, 1);
  assert.equal(report.nonEssentialCount, 3);
  assert.equal(report.byScreen.marketplace.total, 3);

  // Navigate to Classroom -> clean up old screen listeners
  devRegistry.setScreen('classroom');
  screenUnsubs.slice(0, 2).forEach((u) => u());
  screenUnsubs = [
    screenUnsubs[2],
    devRegistry.registerManaged(
      { key: 'classroom:enrollments:student', screen: 'classroom', essential: false },
      makeUnsub
    ),
    devRegistry.registerManaged(
      { key: 'classroom:course_groups:member', screen: 'classroom', essential: false },
      makeUnsub
    ),
  ];

  report = devRegistry.getDevReport()!;
  assert.equal(report.currentScreen, 'classroom');
  assert.equal(report.totalActive, 4);
  assert.equal(report.byScreen.classroom.total, 2);

  // App goes background -> unsubscribe ALL non-essential listeners
  screenUnsubs.forEach((u) => u());
  screenUnsubs = [];

  report = devRegistry.getDevReport()!;
  assert.equal(report.totalActive, 1);
  assert.equal(report.essentialCount, 1);
  assert.equal(report.nonEssentialCount, 0);

  // App returns foreground -> resume classroom non-essential listeners
  screenUnsubs = [
    devRegistry.registerManaged(
      { key: 'notifications:unread', screen: 'classroom', essential: false },
      makeUnsub
    ),
    devRegistry.registerManaged(
      { key: 'classroom:enrollments:student', screen: 'classroom', essential: false },
      makeUnsub
    ),
  ];
  assert.equal(devRegistry.getActiveCount(), 3);

  // Navigate to workspace/settings and finally sign out -> zero leaks!
  devRegistry.setScreen('workspace');
  devRegistry.setScreen('settings');
  screenUnsubs.forEach((u) => u());
  authUnsub();
  // Calling unsubscribe again must be idempotent
  authUnsub();

  assert.equal(devRegistry.getActiveCount(), 0);
  assert.equal(unsubCount, 8);
});

test('Phase 3 Cache-First + Short TTL: hits local persistent cache before server, respects TTL, handles empty query cache, and falls back offline', async () => {
  let now = 10_000;
  const docCache = createTtlMemoryCache<{ name: string } | null>({
    ttlMs: PUBLIC_USER_PROFILE_CACHE_TTL_MS,
    now: () => now,
  });

  let cacheReads = 0;
  let serverReads = 0;
  let cachedDocExists = true;
  let serverDocName = 'Teacher One (Server)';
  let failServer = false;

  const runDocRead = (bypassCache = false) =>
    readDocCacheFirst({
      key: 'teacher_1',
      memCache: docCache,
      now: () => now,
      bypassCache,
      getFromCache: async () => {
        cacheReads += 1;
        return {
          id: 'teacher_1',
          exists: () => cachedDocExists,
          data: () => ({ name: 'Teacher One (Cache)' }),
        };
      },
      getFromServer: async () => {
        serverReads += 1;
        if (failServer) throw new Error('network unavailable');
        return {
          id: 'teacher_1',
          exists: () => true,
          data: () => ({ name: serverDocName }),
        };
      },
      mapSnap: (snap) => (snap.exists() ? { name: String(snap.data()?.name) } : null),
    });

  // 1. Cold start -> reads from persistent local cache (0 server reads)
  const first = await runDocRead();
  assert.equal(first.source, 'cache');
  assert.equal(first.value?.name, 'Teacher One (Cache)');
  assert.equal(cacheReads, 1);
  assert.equal(serverReads, 0);

  // 2. Within TTL -> memory hit (0 cache, 0 server reads)
  now += 30_000;
  const second = await runDocRead();
  assert.equal(second.source, 'memory');
  assert.equal(cacheReads, 1);
  assert.equal(serverReads, 0);

  // 3. Past TTL while offline -> falls back cleanly to stale value
  now += 35_000;
  failServer = true;
  const stale = await runDocRead();
  assert.equal(stale.source, 'stale');
  assert.equal(stale.value?.name, 'Teacher One (Cache)');

  // 4. Past TTL while online -> refreshes from server and updates TTL
  failServer = false;
  const refreshed = await runDocRead();
  assert.equal(refreshed.source, 'server');
  assert.equal(refreshed.value?.name, 'Teacher One (Server)');

  // 5. Cold cache miss falls through to server
  docCache.clear();
  cachedDocExists = false;
  const miss = await runDocRead();
  assert.equal(miss.source, 'server');
  assert.equal(miss.value?.name, 'Teacher One (Server)');

  // Query cache-first: empty cache snapshot must fall through to server (Firestore SDK returns empty when uncached)
  const queryCache = createTtlMemoryCache<string[]>({ ttlMs: 90_000, now: () => now });
  let qCacheCalls = 0;
  let qServerCalls = 0;
  let qCacheDocs: string[] = [];

  const runQueryRead = () =>
    readQueryCacheFirst({
      key: 'dir:first',
      memCache: queryCache,
      now: () => now,
      getFromCache: async () => {
        qCacheCalls += 1;
        return { empty: qCacheDocs.length === 0, docs: qCacheDocs };
      },
      getFromServer: async () => {
        qServerCalls += 1;
        return { empty: false, docs: ['prov_1', 'prov_2'] };
      },
      mapSnap: (snap) => snap.docs,
    });

  const qFirst = await runQueryRead();
  assert.equal(qFirst.source, 'server');
  assert.deepEqual(qFirst.value, ['prov_1', 'prov_2']);
  assert.equal(qCacheCalls, 1);
  assert.equal(qServerCalls, 1);

  // On cold reload with populated local cache, hits cache without server
  queryCache.clear();
  qCacheDocs = ['prov_1_cached'];
  const qSecond = await runQueryRead();
  assert.equal(qSecond.source, 'cache');
  assert.deepEqual(qSecond.value, ['prov_1_cached']);
  assert.equal(qServerCalls, 1);
});

test('Phase 3 Source Contracts: lifecycle pause, central registry, FCM preservation, and cache-first profile/directory wiring', () => {
  const appSrc = readSrc('src/App.tsx');
  const authSrc = readSrc('src/contexts/AuthContext.tsx');
  const silaDataSrc = readSrc('src/services/silaData.ts');
  const notifBridgeSrc = readSrc('src/lib/notificationsBridge.ts');

  // App.tsx lifecycle + registry + cache-first resume + FCM
  assert.match(appSrc, /useAppLifecycleState/);
  assert.match(appSrc, /isBackgrounded/);
  assert.match(appSrc, /registerListener\(/);
  assert.match(appSrc, /getDocsFromCache/);
  assert.match(appSrc, /getDocFromCache/);
  assert.match(appSrc, /listenerPlan\.unreadNotifications/);
  assert.match(appSrc, /subscribeToFcmTokenRefresh/);
  assert.match(appSrc, /syncBackgroundAuthSession/);
  assert.match(notifBridgeSrc, /subscribeToFcmTokenRefresh/);

  // AuthContext preserves essential auth:user_profile & clears profile/directory caches on signOut
  assert.match(authSrc, /registerListener\([\s\S]*key:\s*'auth:user_profile'[\s\S]*essential:\s*true/);
  assert.match(authSrc, /clearPublicUserProfileCache/);
  assert.match(authSrc, /clearDirectoryProvidersCache/);

  // silaData.ts uses getDocFromCache / getDocsFromCache with TTL + invalidation
  const pubStart = silaDataSrc.indexOf('export async function fetchPublicUserProfile');
  assert.ok(pubStart > -1);
  assert.match(silaDataSrc.slice(pubStart, pubStart + 900), /getDocFromCache/);

  const dirStart = silaDataSrc.indexOf('export async function fetchDirectoryProvidersPage');
  assert.ok(dirStart > -1);
  assert.match(silaDataSrc.slice(dirStart, dirStart + 1800), /getDocsFromCache/);

  const listStart = silaDataSrc.indexOf('export async function fetchProviderActiveListings');
  assert.ok(listStart > -1);
  assert.match(silaDataSrc.slice(listStart, listStart + 1200), /getDocsFromCache/);

  // Every non-chat listener component registers listeners and pauses on background
  const childFiles = [
    'src/components/ListingCommentsPanel.tsx',
    'src/components/ClassroomView.tsx',
    'src/components/AcademyClassroomDashboard.tsx',
    'src/components/TeacherClassroomDashboard.tsx',
    'src/components/StudentLessonFollowupPanel.tsx',
    'src/components/ParentStudentMonitorPanel.tsx',
    'src/components/ParentLinkCodeGeneratorCard.tsx',
    'src/components/StudentEvaluationModal.tsx',
  ];
  for (const rel of childFiles) {
    const src = readSrc(rel);
    assert.match(src, /registerListener\(/, `${rel} must register its listeners centrally`);
    assert.match(src, /useAppLifecycleState/, `${rel} must observe app lifecycle state`);
    assert.match(src, /isBackgrounded/, `${rel} must pause listeners when backgrounded`);
  }
});
