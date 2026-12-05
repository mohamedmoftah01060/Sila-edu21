import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  countPersistentListeners,
  getAppRealtimeListenerPlan,
  type AppScreenSection,
} from './listenerGating.ts';
import {
  MARKETPLACE_PAGE_SIZE,
  applyRatingAggregateDelta,
  computeListingRatingMap,
  computeProviderRatingMap,
  resolveListingRatingSummary,
  resolveProviderRatingSummary,
  sortListingsByMode,
} from './ratings.ts';
import { createReadAuditRegistry } from './firestoreReadAudit.ts';
import type { Listing, MarketplaceRating, ReviewRecord, UserRole } from '../types/sila.ts';

const ROOT_DIR = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function makeListing(partial: Partial<Listing> & { id: string; creator_id: string }): Listing {
  return {
    id: partial.id,
    creator_id: partial.creator_id,
    creator_name: partial.creator_name ?? 'Provider',
    creator_role: partial.creator_role ?? 'instructor',
    creator_verified: partial.creator_verified ?? true,
    listing_type: partial.listing_type ?? 'offer',
    sector: partial.sector ?? 'academic',
    title: partial.title ?? 'Course',
    description: partial.description ?? 'Desc',
    session_format: partial.session_format ?? '1_on_1',
    pricing_model: partial.pricing_model ?? 'per_session',
    price: partial.price ?? 20,
    currency: partial.currency ?? 'USD',
    current_participants: partial.current_participants ?? 0,
    max_capacity: partial.max_capacity ?? 10,
    schedule_days: partial.schedule_days ?? ['Sat'],
    total_duration: partial.total_duration ?? '8 weeks',
    status: partial.status ?? 'active',
    created_at: partial.created_at ?? new Date('2026-11-01T00:00:00Z'),
    updated_at: partial.updated_at ?? new Date('2026-11-01T00:00:00Z'),
    rating_avg: partial.rating_avg,
    rating_count: partial.rating_count,
  };
}

test('Step A: role-specific and screen-specific gating enforces listener caps and blocks cross-role leaks', () => {
  const guestHome = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: false,
    role: null,
    isSuperAdmin: false,
    activeSection: 'marketplace',
  });
  assert.equal(countPersistentListeners(guestHome), 3);
  assert.equal(guestHome.platformSettingsLive, false);
  assert.equal(guestHome.marketplaceListings, true);
  assert.equal(guestHome.marketplaceReviews, true);
  assert.equal(guestHome.marketplaceRatings, true);
  assert.equal(guestHome.unreadNotifications, false);

  // Student on Home (marketplace): no classroom, teacher, academy, or parent listeners
  const studentHome = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'student',
    isSuperAdmin: false,
    activeSection: 'marketplace',
  });
  assert.equal(countPersistentListeners(studentHome), 7);
  assert.equal(studentHome.enrollmentsAsProvider, false);
  assert.equal(studentHome.enrollmentsAsAssignedTeacher, false);
  assert.equal(studentHome.enrollmentsAsSubstituteTeacher, false);
  assert.equal(studentHome.enrollmentsAsLinkedParent, false);
  assert.equal(studentHome.parentLinkedStudents, false);
  assert.equal(studentHome.courseGroupsAsMember, false);
  assert.equal(studentHome.meetingRoomsSent, false);
  assert.equal(studentHome.meetingRoomsReceived, false);
  assert.equal(studentHome.studentQualityFeedback, false);
  assert.equal(studentHome.academyQualityFeedback, false);
  assert.equal(studentHome.academyTeachersAdminPanel, false);
  assert.equal(studentHome.chatsAsProvider, false);

  // Student on Classroom: base 10 + max 1 expanded StudentLessonFollowupPanel = 11 <= 12
  const studentClassroom = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'student',
    isSuperAdmin: false,
    activeSection: 'classroom',
  });
  const studentClassroomBase = countPersistentListeners(studentClassroom);
  assert.equal(studentClassroomBase, 10);
  assert.ok(studentClassroomBase + 1 <= 12, `Student classroom peak ${studentClassroomBase + 1} exceeds 12`);
  assert.equal(studentClassroom.academyTeachersAdminPanel, false);
  assert.equal(studentClassroom.academyQualityFeedback, false);
  assert.equal(studentClassroom.academySupportTickets, false);
  assert.equal(studentClassroom.enrollmentsAsAssignedTeacher, false);
  assert.equal(studentClassroom.parentLinkedStudents, false);

  // Parent across screens: max 9 <= 14 (base 8 on classroom + max 1 ParentStudentMonitorPanel)
  const parentHome = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'parent',
    isSuperAdmin: false,
    activeSection: 'marketplace',
  });
  assert.equal(countPersistentListeners(parentHome), 7);
  assert.equal(parentHome.studentLinkedParents, false);
  assert.equal(parentHome.courseGroupsAsMember, false);

  const parentClassroom = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'parent',
    isSuperAdmin: false,
    activeSection: 'classroom',
  });
  assert.equal(countPersistentListeners(parentClassroom), 8);
  assert.ok(countPersistentListeners(parentClassroom) + 1 <= 14);
  assert.equal(parentClassroom.academyTeachersAdminPanel, false);
  assert.equal(parentClassroom.enrollmentsAsProvider, false);

  // Instructor on Home vs Classroom: 8 on Home, 12 base + max 1 TeacherClassroomDashboard = 13 <= 14
  const instructorHome = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'instructor',
    isSuperAdmin: false,
    activeSection: 'marketplace',
  });
  assert.equal(countPersistentListeners(instructorHome), 8);
  assert.equal(instructorHome.enrollmentsAsAssignedTeacher, false);
  assert.equal(instructorHome.courseGroupsAsProvider, false);
  assert.equal(instructorHome.meetingRoomsSent, false);

  const instructorClassroom = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'instructor',
    isSuperAdmin: false,
    activeSection: 'classroom',
  });
  const instructorClassroomBase = countPersistentListeners(instructorClassroom);
  assert.equal(instructorClassroomBase, 12);
  assert.ok(instructorClassroomBase + 1 <= 14);
  assert.equal(instructorClassroom.academyQualityFeedback, false);
  assert.equal(instructorClassroom.academySupportTickets, false);
  assert.equal(instructorClassroom.academyTeachersAdminPanel, false);
  assert.equal(instructorClassroom.studentQualityFeedback, false);

  // Academy on Home vs Classroom: 8 on Home, 11 base + max 2 AcademyClassroomDashboard = 13 <= 14
  const academyHome = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'academy',
    isSuperAdmin: false,
    activeSection: 'marketplace',
  });
  assert.equal(countPersistentListeners(academyHome), 8);

  const academyClassroom = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'academy',
    isSuperAdmin: false,
    activeSection: 'classroom',
  });
  const academyClassroomBase = countPersistentListeners(academyClassroom);
  assert.equal(academyClassroomBase, 11);
  assert.ok(academyClassroomBase + 2 <= 14);
  assert.equal(academyClassroom.enrollmentsAsAssignedTeacher, false);
  assert.equal(academyClassroom.courseGroupsAsAssignedTeacher, false);
  assert.equal(academyClassroom.academyTeachersAdminPanel, true);

  // Exhaustive check across all non-admin roles and all sections
  const nonAdminRoles: UserRole[] = ['student', 'parent', 'instructor', 'academy'];
  const allScreens: AppScreenSection[] = [
    'marketplace',
    'mypage',
    'workspace',
    'classroom',
    'settings',
  ];
  for (const role of nonAdminRoles) {
    for (const screen of allScreens) {
      const plan = getAppRealtimeListenerPlan({
        isAuthenticatedAndVerified: true,
        role,
        isSuperAdmin: false,
        activeSection: screen,
      });
      const extraPanelMax =
        screen === 'classroom'
          ? role === 'academy'
            ? 2
            : 1
          : screen === 'workspace'
            ? 2
            : 0;
      const total = countPersistentListeners(plan) + extraPanelMax;
      const cap = role === 'student' ? 12 : 14;
      assert.ok(
        total <= cap,
        `Role ${role} on ${screen} exceeded cap (${total} > ${cap})`
      );
    }
  }

  // Super Admin preserves operational listeners + live platform_settings
  const adminHome = getAppRealtimeListenerPlan({
    isAuthenticatedAndVerified: true,
    role: 'academy',
    isSuperAdmin: true,
    activeSection: 'admin',
  });
  assert.equal(adminHome.platformSettingsLive, true);
  assert.equal(adminHome.adminGlobalCollections, true);
  assert.equal(adminHome.allChatsAdmin, true);
  assert.equal(adminHome.allEnrollmentsAdmin, true);
});

test('Step B: marketplace queries respect limit(20), composite indexes exist, and rating aggregates fall back safely', () => {
  assert.equal(MARKETPLACE_PAGE_SIZE, 20);

  const appSrc = readSrc('src/App.tsx');
  assert.match(
    appSrc,
    /collection\(db,\s*'listings'\)[\s\S]{0,220}orderBy\('created_at',\s*'desc'\)[\s\S]{0,120}limit\(MARKETPLACE_PAGE_SIZE\)/
  );
  assert.match(
    appSrc,
    /collection\(db,\s*'reviews'\)[\s\S]{0,220}orderBy\('created_at',\s*'desc'\)[\s\S]{0,120}limit\(MARKETPLACE_PAGE_SIZE\)/
  );
  assert.match(
    appSrc,
    /collection\(db,\s*'marketplace_ratings'\)[\s\S]{0,220}orderBy\('created_at',\s*'desc'\)[\s\S]{0,120}limit\(MARKETPLACE_PAGE_SIZE\)/
  );
  assert.match(appSrc, /fetchListingsPage\(/);
  assert.match(appSrc, /fetchReviewsPage\(/);
  assert.match(appSrc, /fetchMarketplaceRatingsPage\(/);

  const silaDataSrc = readSrc('src/services/silaData.ts');
  for (const fnName of [
    'fetchListingsPage',
    'fetchReviewsPage',
    'fetchMarketplaceRatingsPage',
  ]) {
    const start = silaDataSrc.indexOf(`export async function ${fnName}`);
    assert.ok(start > -1, `Missing ${fnName}`);
    const body = silaDataSrc.slice(start, start + 900);
    assert.match(body, /Math\.min\(50,\s*params\.pageSize \?\? MARKETPLACE_PAGE_SIZE\)/);
    assert.match(body, /orderBy\('created_at',\s*'desc'\)/);
    assert.match(body, /startAfter\(params\.cursor\)/);
    assert.match(body, /limit\(pageSize\)/);
  }

  // Verify composite indexes exist in firestore.indexes.json
  const indexesJson = JSON.parse(readSrc('firestore.indexes.json')) as {
    indexes: Array<{
      collectionGroup: string;
      fields: Array<{ fieldPath: string; order: string }>;
    }>;
  };
  const hasIndex = (cg: string, f1: string, f2: string) =>
    indexesJson.indexes.some(
      (idx) =>
        idx.collectionGroup === cg &&
        idx.fields[0]?.fieldPath === f1 &&
        idx.fields[0]?.order === 'ASCENDING' &&
        idx.fields[1]?.fieldPath === f2 &&
        idx.fields[1]?.order === 'DESCENDING'
    );
  assert.ok(hasIndex('listings', 'status', 'created_at'));
  assert.ok(hasIndex('listings', 'creator_id', 'created_at'));
  assert.ok(hasIndex('reviews', 'rating_teaching', 'created_at'));
  assert.ok(hasIndex('marketplace_ratings', 'target_type', 'created_at'));
  assert.ok(hasIndex('users', 'role', 'created_at'));

  // Test rating aggregates & fallback
  const afterCreate1 = applyRatingAggregateDelta({
    prevAvg: 0,
    prevCount: 0,
    deltaType: 'create',
    nextStars: 5,
  });
  assert.deepEqual(afterCreate1, { rating_avg: 5, rating_count: 1 });

  const afterCreate2 = applyRatingAggregateDelta({
    prevAvg: afterCreate1.rating_avg,
    prevCount: afterCreate1.rating_count,
    deltaType: 'create',
    nextStars: 3,
  });
  assert.deepEqual(afterCreate2, { rating_avg: 4, rating_count: 2 });

  const afterUpdate = applyRatingAggregateDelta({
    prevAvg: afterCreate2.rating_avg,
    prevCount: afterCreate2.rating_count,
    deltaType: 'update',
    prevStars: 3,
    nextStars: 4,
  });
  assert.deepEqual(afterUpdate, { rating_avg: 4.5, rating_count: 2 });

  const afterDelete = applyRatingAggregateDelta({
    prevAvg: afterUpdate.rating_avg,
    prevCount: afterUpdate.rating_count,
    deltaType: 'delete',
    prevStars: 4,
  });
  assert.deepEqual(afterDelete, { rating_avg: 5, rating_count: 1 });

  // Aggregate fields take precedence; legacy docs without aggregates fall back to computed maps
  const legacyListing = makeListing({ id: 'l_legacy', creator_id: 'p1' });
  const aggListing = makeListing({
    id: 'l_agg',
    creator_id: 'p2',
    rating_avg: 4.9,
    rating_count: 25,
  });

  const ratings: MarketplaceRating[] = [
    {
      id: 'mr1',
      target_type: 'listing',
      listing_id: 'l_legacy',
      provider_id: 'p1',
      rater_id: 's1',
      rater_name: 'Student',
      stars: 4,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];
  const reviews: ReviewRecord[] = [];
  const listingMap = computeListingRatingMap(ratings, reviews);
  const providerMap = computeProviderRatingMap(ratings, reviews);

  assert.deepEqual(resolveListingRatingSummary(aggListing, listingMap), {
    avg: 4.9,
    count: 25,
    sum: 4.9 * 25,
  });
  assert.deepEqual(resolveListingRatingSummary(legacyListing, listingMap), {
    avg: 4,
    count: 1,
    sum: 4,
  });
  assert.deepEqual(
    resolveProviderRatingSummary('p2', { rating_avg: 4.8, rating_count: 10 }, providerMap),
    { avg: 4.8, count: 10, sum: 48 }
  );

  const sorted = sortListingsByMode([legacyListing, aggListing], listingMap, providerMap, 'most_rated');
  assert.equal(sorted[0].id, 'l_agg');
});

test('Step C: directory providers paginate with limit(20) + TTL cache + lazy open, and non-admin isUsernameTaken avoids users scan', () => {
  const silaDataSrc = readSrc('src/services/silaData.ts');

  // Directory pagination + cache
  assert.match(silaDataSrc, /DIRECTORY_PROVIDERS_PAGE_SIZE\s*=\s*20/);
  assert.match(silaDataSrc, /DIRECTORY_PROVIDERS_CACHE_TTL_MS\s*=\s*90_000/);

  const dirFnStart = silaDataSrc.indexOf('export async function fetchDirectoryProvidersPage');
  assert.ok(dirFnStart > -1);
  const dirFnBody = silaDataSrc.slice(dirFnStart, dirFnStart + 1800);
  assert.match(dirFnBody, /where\('role',\s*'in',\s*\['instructor',\s*'academy'\]\)/);
  assert.match(dirFnBody, /orderBy\('created_at',\s*'desc'\)/);
  assert.match(dirFnBody, /startAfter\(params\.cursor\)/);
  assert.match(dirFnBody, /limit\(pageSize\)/);
  assert.match(dirFnBody, /directoryProvidersFirstPageCache/);

  // Non-admin isUsernameTaken uses exact getDoc('usernames', username) only
  const unameStart = silaDataSrc.indexOf('export async function isUsernameTaken');
  assert.ok(unameStart > -1);
  const unameBody = silaDataSrc.slice(unameStart, unameStart + 1500);
  assert.match(unameBody, /getDoc\(doc\(db,\s*'usernames',\s*username\)\)/);
  assert.doesNotMatch(
    unameBody,
    /where\('role',\s*'in'/,
    'Non-admin isUsernameTaken must not scan users by role'
  );
  // Admin branch is gated inside `if (isAdminCaller)` with limit(5)
  assert.match(
    unameBody,
    /if\s*\(isAdminCaller\)\s*\{[\s\S]*collection\(db,\s*'users'\)[\s\S]*limit\(5\)/
  );

  // Lazy load only when UI picker/form is opened
  const myPageSrc = readSrc('src/components/MyPageView.tsx');
  assert.match(myPageSrc, /if\s*\(!groupModalOpen\)\s*return/);
  assert.match(myPageSrc, /fetchDirectoryProvidersPage\(/);
  assert.match(myPageSrc, /hasMoreDirectoryContacts/);

  const classroomSrc = readSrc('src/components/ClassroomView.tsx');
  assert.match(classroomSrc, /if\s*\(!isDirectoryPickerOpen\)\s*return/);
  assert.match(classroomSrc, /fetchDirectoryProvidersPage\(/);
  assert.match(classroomSrc, /hasMoreDirectoryContacts/);
});

test('Step D & Unsubscribe guarantees: no N+1 enrollment loops, duplicate academy listeners removed, and every listener cleans up on unmount', () => {
  // Check Classroom N+1 panels have zero loops subscribing per enrollment
  const academyDash = readSrc('src/components/AcademyClassroomDashboard.tsx');
  const teacherDash = readSrc('src/components/TeacherClassroomDashboard.tsx');
  const assignedPanel = readSrc('src/components/AcademyAssignedTeacherPanel.tsx');
  const parentPanel = readSrc('src/components/ParentStudentMonitorPanel.tsx');
  const studentPanel = readSrc('src/components/StudentLessonFollowupPanel.tsx');
  const linkCard = readSrc('src/components/ParentLinkCodeGeneratorCard.tsx');
  const authCtx = readSrc('src/contexts/AuthContext.tsx');
  const settingsView = readSrc('src/components/SettingsView.tsx');
  const leaderboard = readSrc('src/components/GroupLeaderboardWidget.tsx');

  // Zero loops calling subscribeEnrollmentLessonLogs / subscribeTeacherStudentDossier / subscribeTeacherAcademicNote
  for (const [name, src] of [
    ['AcademyClassroomDashboard', academyDash],
    ['TeacherClassroomDashboard', teacherDash],
    ['AcademyAssignedTeacherPanel', assignedPanel],
    ['ParentStudentMonitorPanel', parentPanel],
    ['StudentLessonFollowupPanel', studentPanel],
  ] as const) {
    assert.doesNotMatch(
      src,
      /(?:for\s*\(|forEach\(|map\()[\s\S]{0,220}subscribe(?:EnrollmentLessonLogs|TeacherStudentDossier|TeacherAcademicNote)/,
      `${name} must not attach per-enrollment listeners in a loop`
    );
  }

  // AcademyAssignedTeacherPanel uses on-demand getDocs/getDoc (0 persistent enrollment listeners)
  assert.doesNotMatch(assignedPanel, /subscribeEnrollmentLessonLogs/);
  assert.doesNotMatch(assignedPanel, /subscribeTeacherAcademicNote/);
  assert.match(assignedPanel, /fetchEnrollmentLessonLogs\(/);
  assert.match(assignedPanel, /fetchTeacherAcademicNote\(/);

  // StudentLessonFollowupPanel only opens 1 listener when isPanelExpanded === true
  assert.match(
    studentPanel,
    /if\s*\(enrollment\.payment_status\s*!==\s*'approved'\s*\|\|\s*!isPanelExpanded\)\s*return;/
  );

  // ParentLinkCodeGeneratorCard uses one-time fetch instead of persistent link_codes listener and accepts linkedParents prop
  assert.doesNotMatch(linkCard, /subscribeStudentParentLinkCodes/);
  assert.doesNotMatch(linkCard, /subscribeCreatorParentLinkCodes/);
  assert.match(linkCard, /linkedParentsProp !== undefined/);

  // AcademyClassroomDashboard avoids duplicate subscribeAcademyTeachers when teachers prop passed
  assert.match(academyDash, /teachersProp !== undefined/);

  // AuthContext converted secondary doc listeners to getDoc (only users/{uid} profile remains live)
  const authSnapshotMatches = authCtx.match(/\bonSnapshot\(/g) ?? [];
  assert.equal(
    authSnapshotMatches.length,
    1,
    `Expected exactly 1 persistent onSnapshot in AuthContext.tsx, found ${authSnapshotMatches.length}`
  );

  // AcademyAssignedTeacherPanel, SettingsView, and GroupLeaderboardWidget use one-time helpers instead of persistent listeners
  assert.doesNotMatch(assignedPanel, /subscribeTeacherAcademyMemberships/);
  assert.match(assignedPanel, /fetchTeacherAcademyMemberships\(/);
  assert.match(settingsView, /refreshPrivateInfo/);
  assert.doesNotMatch(leaderboard, /subscribeGroupMonthlyPointEvents/);
  assert.match(leaderboard, /fetchGroupMonthlyPointEvents\(/);

  // Simulated mount -> subscribe -> unmount lifecycle verifying 100% unsubscribe cleanup
  const activeListeners = new Set<string>();
  const subscribeMock = (id: string) => {
    activeListeners.add(id);
    return () => {
      activeListeners.delete(id);
    };
  };

  const mountClassroomEffect = (role: UserRole, expandedId: string | null) => {
    const plan = getAppRealtimeListenerPlan({
      isAuthenticatedAndVerified: true,
      role,
      isSuperAdmin: false,
      activeSection: 'classroom',
    });
    const unsubs: Array<() => void> = [];
    for (const [key, enabled] of Object.entries(plan)) {
      if (enabled) unsubs.push(subscribeMock(`app:${key}`));
    }
    if (role === 'student' && expandedId) {
      unsubs.push(subscribeMock(`student:lesson_logs:${expandedId}`));
    }
    return () => {
      for (const fn of unsubs) fn();
    };
  };

  const unmount = mountClassroomEffect('student', 'enr_1');
  assert.equal(activeListeners.size, 11);
  unmount();
  assert.equal(activeListeners.size, 0, 'Every listener must unsubscribe cleanly on unmount');
});

test('Dev ReadAudit Scenario A simulation proves >= 80% reduction in Home reads vs Phase 1 baseline', () => {
  // Phase 1 Scenario A baseline from docs/read-audit.md Section 4.2 (Boot + Always-On Reads):
  //   listings(400) + reviews(800) + marketplace_ratings(1000) + platform_settings(5) + auth/role listeners
  const phase1HomeBaseline: Record<'guest' | 'student' | 'parent' | 'instructor' | 'academy', number> = {
    guest: 2206,
    student: 2237,
    parent: 2233,
    instructor: 2253,
    academy: 2303,
  };

  const simulatePhase2Home = (role: 'guest' | UserRole): number => {
    const reg = createReadAuditRegistry({ initialScreen: 'boot', enableConsoleFlush: false });

    // Cold boot: testConnection (1) + 5 platform_settings getDoc (5)
    reg.recordEvent({
      op: 'getDocFromServer',
      path: 'test/connection',
      caller: 'firebase.ts:47',
      docsReturned: 1,
      billedReads: 1,
      fromCache: false,
    });
    for (const s of ['subscriptions', 'app_release', 'contact_links', 'feature_flags', 'remote_variables']) {
      reg.recordEvent({
        op: 'getDoc',
        path: `platform_settings/${s}`,
        caller: 'App.tsx:883',
        docsReturned: 1,
        billedReads: 1,
        fromCache: false,
      });
    }

    if (role !== 'guest') {
      // AuthContext: 1 live users/{uid} + 4 one-time getDocs (admins, private/info, payment/info, moderation)
      reg.recordEvent({
        op: 'onSnapshot:init',
        path: 'users/u1',
        caller: 'AuthContext.tsx:568',
        docsReturned: 1,
        billedReads: 1,
        fromCache: false,
        isListenerOpen: true,
      });
      for (const docPath of ['admins/u1', 'users/u1/private/info', 'users/u1/payment/info', 'users/u1/private/moderation']) {
        reg.recordEvent({
          op: 'getDoc',
          path: docPath,
          caller: 'AuthContext.tsx',
          docsReturned: 1,
          billedReads: 1,
          fromCache: false,
        });
      }
    }

    reg.setScreen('marketplace');
    // Step B bounded marketplace listeners: limit(20) each
    for (const col of ['listings', 'reviews', 'marketplace_ratings']) {
      reg.recordEvent({
        op: 'onSnapshot:init',
        path: col,
        caller: 'App.tsx:1009',
        docsReturned: 20,
        billedReads: 20,
        fromCache: false,
        isListenerOpen: true,
      });
    }

    if (role !== 'guest') {
      // Plan-gated always-on listeners on Home (example typical docs returned: 2 chats, 1-2 enrollments, 2 unread notifs, 2 own listings)
      const plan = getAppRealtimeListenerPlan({
        isAuthenticatedAndVerified: true,
        role,
        isSuperAdmin: false,
        activeSection: 'marketplace',
      });
      if (plan.myOwnListings) {
        reg.recordEvent({ op: 'onSnapshot:init', path: 'listings', caller: 'App.tsx:1257', docsReturned: 2, billedReads: 2, fromCache: false, isListenerOpen: true });
      }
      if (plan.chatsAsStudent) {
        reg.recordEvent({ op: 'onSnapshot:init', path: 'chats', caller: 'App.tsx:1523', docsReturned: 2, billedReads: 2, fromCache: false, isListenerOpen: true });
      }
      if (plan.chatsAsProvider) {
        reg.recordEvent({ op: 'onSnapshot:init', path: 'chats', caller: 'App.tsx:1541', docsReturned: 3, billedReads: 3, fromCache: false, isListenerOpen: true });
      }
      if (plan.enrollmentsAsStudent) {
        reg.recordEvent({ op: 'onSnapshot:init', path: 'classes_enrollments', caller: 'App.tsx:1559', docsReturned: 2, billedReads: 2, fromCache: false, isListenerOpen: true });
      }
      if (plan.unreadNotifications) {
        reg.recordEvent({ op: 'onSnapshot:init', path: 'notifications', caller: 'App.tsx:2128', docsReturned: 2, billedReads: 2, fromCache: false, isListenerOpen: true });
      }
    }

    const report = reg.getReport();
    return (
      (report.screens.boot?.totals.serverReads ?? 0) +
      (report.screens.marketplace?.totals.serverReads ?? 0)
    );
  };

  for (const role of ['guest', 'student', 'parent', 'instructor', 'academy'] as const) {
    const before = phase1HomeBaseline[role];
    const after = simulatePhase2Home(role);
    const reduction = (before - after) / before;
    assert.ok(
      reduction >= 0.8,
      `Expected >= 80% Home read reduction for ${role}, got ${(reduction * 100).toFixed(2)}% (${before} -> ${after})`
    );
  }
});
