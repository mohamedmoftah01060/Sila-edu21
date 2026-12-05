import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areSoftDeleteOptionsEqual,
  buildBackupPreviewEntries,
  buildChatPartyRecoveryPatch,
  buildChatPartySoftHidePatch,
  buildEnrollmentPartyPatch,
  buildSingleUserInspectionSummary,
  DEFAULT_SOFT_DELETE_OPTIONS,
  extractSingleUserBackupPreview,
  filterActiveCourseGroups,
  filterActiveMeetingRooms,
  filterActiveNonDeletedListings,
  filterSelectedRecoverableItems,
  filterVisibleEnrollmentsForUser,
  makeRecoverableItemKey,
  normalizeSoftDeleteOptions,
  readCachedSoftDeleteOptions,
  resolveSubscriptionExpiryDate,
  resolveUserRestoreAccountStatus,
  sanitizeAuditSnapshot,
  selectAllRecoverableItems,
  toggleRecoverableSelection,
  validateAdminActionReason,
} from './userRecovery';
import { ChatThread, ClassEnrollment, CourseGroup, Listing, MeetingRoom, UserProfile } from '../types/sila';

const baseChat: ChatThread = {
  id: 'chat_1',
  listing_id: 'lst_1',
  listing_title: 'Arabic Grammar',
  student_id: 'stu_1',
  student_name: 'Student One',
  provider_id: 'prov_1',
  provider_name: 'Teacher One',
  agreement_status: 'agreed',
  agreed_price: 200,
  agreed_sessions_count: 4,
  last_message: 'See you tomorrow',
  student_hidden: true,
  provider_hidden: true,
  student_cleared_at: new Date('2026-11-20T10:00:00Z'),
  provider_cleared_at: new Date('2026-11-21T10:00:00Z'),
  created_at: new Date('2026-11-01T10:00:00Z'),
  updated_at: new Date('2026-11-21T10:00:00Z'),
};

test('validateAdminActionReason requires at least 3 chars and clamps at 600', () => {
  assert.equal(validateAdminActionReason('').valid, false);
  assert.equal(validateAdminActionReason('  ab ').valid, false);
  const ok = validateAdminActionReason('  Restored accidental deletion per support ticket #42 ');
  assert.equal(ok.valid, true);
  assert.equal(ok.cleanReason, 'Restored accidental deletion per support ticket #42');
  const longReason = validateAdminActionReason('x'.repeat(700));
  assert.equal(longReason.valid, true);
  assert.equal(longReason.cleanReason.length, 600);
});

test('buildChatPartyRecoveryPatch touches ONLY target party visibility without overwriting other party', () => {
  const studentPatch = buildChatPartyRecoveryPatch(baseChat, 'stu_1');
  assert.ok(studentPatch);
  assert.equal(studentPatch.role, 'student');
  assert.deepEqual(studentPatch.patch, { student_hidden: false });
  assert.equal('provider_hidden' in studentPatch.patch, false);
  assert.equal('provider_cleared_at' in studentPatch.patch, false);
  assert.equal('agreed_price' in studentPatch.patch, false);

  const providerPatch = buildChatPartyRecoveryPatch(baseChat, 'prov_1');
  assert.ok(providerPatch);
  assert.equal(providerPatch.role, 'provider');
  assert.deepEqual(providerPatch.patch, { provider_hidden: false });
  assert.equal('student_hidden' in providerPatch.patch, false);

  assert.equal(buildChatPartyRecoveryPatch(baseChat, 'unrelated_user'), null);
});

test('buildChatPartySoftHidePatch isolates hide to single party', () => {
  const visibleChat: ChatThread = {
    ...baseChat,
    student_hidden: false,
    provider_hidden: false,
  };
  const res = buildChatPartySoftHidePatch(visibleChat, 'prov_1');
  assert.ok(res);
  assert.deepEqual(res.patch, { provider_hidden: true });
  assert.equal('student_hidden' in res.patch, false);
});

test('buildEnrollmentPartyPatch never modifies payment/attendance or other party flags', () => {
  const enr: ClassEnrollment = {
    id: 'enr_1',
    listing_id: 'lst_1',
    listing_title: 'Physics',
    student_id: 'stu_1',
    student_name: 'Student One',
    provider_id: 'prov_1',
    provider_name: 'Teacher One',
    scheduled_time: new Date('2026-12-01T12:00:00Z'),
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: true,
    student_hidden: true,
    provider_hidden: true,
    is_deleted: false,
    created_at: new Date(),
    updated_at: new Date(),
  };

  const stuRecover = buildEnrollmentPartyPatch(enr, 'stu_1', 'recover');
  assert.ok(stuRecover);
  assert.deepEqual(stuRecover.patch, { student_hidden: false });
  assert.equal('provider_hidden' in stuRecover.patch, false);
  assert.equal('payment_status' in stuRecover.patch, false);
  assert.equal('attendance_status' in stuRecover.patch, false);
});

test('buildSingleUserInspectionSummary strictly scopes owned items to targetUid', () => {
  const user: UserProfile = {
    uid: 'u_target',
    role: 'instructor',
    full_name: 'Test User',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'none',
    subscription_plan: 'none',
    is_deleted: true,
    created_at: new Date(),
    updated_at: new Date(),
  };

  const makeListing = (id: string, creatorId: string, isDeleted: boolean): Listing => ({
    id,
    creator_id: creatorId,
    creator_name: 'Name',
    creator_role: 'instructor',
    creator_verified: true,
    listing_type: 'offer',
    sector: 'academic',
    title: `Course ${id}`,
    description: 'Detailed curriculum',
    session_format: '1_on_1',
    pricing_model: 'per_session',
    price: 100,
    currency: 'EGP',
    current_participants: 0,
    max_capacity: 1,
    schedule_days: ['Mon'],
    total_duration: '4 Weeks',
    status: isDeleted ? 'closed' : 'active',
    is_deleted: isDeleted,
    created_at: new Date(),
    updated_at: new Date(),
  });

  const summary = buildSingleUserInspectionSummary({
    targetUid: 'u_target',
    user,
    listings: [
      makeListing('l1', 'u_target', true),
      makeListing('l2', 'u_target', false),
      makeListing('l3', 'other_user', true),
    ],
    chats: [
      { ...baseChat, id: 'c1', student_id: 'u_target', student_hidden: true, provider_hidden: false },
      { ...baseChat, id: 'c2', student_id: 'other_a', provider_id: 'other_b', student_hidden: true },
    ],
    enrollments: [],
    courseGroups: [],
    meetingRooms: [],
  });

  assert.equal(summary.isSoftDeletedUser, true);
  assert.equal(summary.ownedListingsCount, 2);
  assert.equal(summary.softDeletedListings.length, 1);
  assert.equal(summary.softDeletedListings[0].id, 'l1');
  assert.equal(summary.hiddenChatsForUser.length, 1);
  assert.equal(summary.recoverableItems.length, 3);
});

test('extractSingleUserBackupPreview excludes foreign records and skips shared records', () => {
  const envelope = {
    backup_scope: 'platform',
    owner_uid: 'admin_1',
    data: {
      users: [
        { uid: 'u_target', full_name: 'Target' },
        { uid: 'u_other', full_name: 'Other' },
      ],
      listings: [
        { creator_id: 'u_target', title: 'Owned Math' },
        { creator_id: 'u_other', title: 'Foreign Science' },
      ],
      course_groups: [
        { provider_id: 'u_target', title: 'Group A' },
        { provider_id: 'u_other', title: 'Group B' },
      ],
      chats: [{ id: 'chat_shared' }],
      enrollments: [{ id: 'enr_shared' }],
    },
  };

  const preview = extractSingleUserBackupPreview(envelope, 'u_target');
  assert.equal(preview.valid, true);
  assert.equal(preview.profileMatched, true);
  assert.equal(preview.ownedListings.length, 1);
  assert.equal(preview.ownedCourseGroups.length, 1);
  assert.equal(preview.excludedForeignRecordsCount, 3);
  assert.equal(preview.skippedSharedRecordsCount, 2);
});

test('sanitizeAuditSnapshot enforces <= 25 scalar fields', () => {
  const large: Record<string, unknown> = {};
  for (let i = 0; i < 40; i += 1) {
    large[`k_${i}`] = `val_${i}`;
  }
  large.nested = { ignore: true };
  const clean = sanitizeAuditSnapshot(large);
  assert.equal(Object.keys(clean).length, 25);
  assert.equal('nested' in clean, false);
});

test('visibility filters hide soft-deleted and single-party-hidden items without affecting other party', () => {
  const enrBase: ClassEnrollment = {
    id: 'e1',
    listing_id: 'l1',
    listing_title: 'Math',
    student_id: 'stu_1',
    student_name: 'Student',
    provider_id: 'prov_1',
    provider_name: 'Provider',
    scheduled_time: new Date(),
    duration_minutes: 60,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: false,
    student_hidden: true,
    provider_hidden: false,
    is_deleted: false,
    created_at: new Date(),
    updated_at: new Date(),
  };
  const enrDeleted: ClassEnrollment = { ...enrBase, id: 'e2', student_hidden: false, is_deleted: true };

  assert.equal(filterVisibleEnrollmentsForUser([enrBase, enrDeleted], 'stu_1').length, 0);
  const provVisible = filterVisibleEnrollmentsForUser([enrBase, enrDeleted], 'prov_1');
  assert.equal(provVisible.length, 1);
  assert.equal(provVisible[0].id, 'e1');

  const listings: Listing[] = [
    {
      id: 'l1',
      creator_id: 'u1',
      creator_name: 'N',
      creator_role: 'instructor',
      creator_verified: true,
      listing_type: 'offer',
      sector: 'academic',
      title: 'Visible',
      description: 'Desc 123',
      session_format: '1_on_1',
      pricing_model: 'per_session',
      price: 50,
      currency: 'EGP',
      current_participants: 0,
      max_capacity: 1,
      schedule_days: ['Mon'],
      total_duration: '1h',
      status: 'active',
      is_deleted: false,
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: 'l2',
      creator_id: 'u1',
      creator_name: 'N',
      creator_role: 'instructor',
      creator_verified: true,
      listing_type: 'offer',
      sector: 'academic',
      title: 'Deleted',
      description: 'Desc 123',
      session_format: '1_on_1',
      pricing_model: 'per_session',
      price: 50,
      currency: 'EGP',
      current_participants: 0,
      max_capacity: 1,
      schedule_days: ['Mon'],
      total_duration: '1h',
      status: 'closed',
      is_deleted: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];
  assert.deepEqual(
    filterActiveNonDeletedListings(listings).map((x) => x.id),
    ['l1']
  );

  const groups: CourseGroup[] = [
    {
      id: 'g1',
      provider_id: 'p1',
      provider_name: 'P',
      title: 'G1',
      member_ids: ['s1'],
      member_names: ['S'],
      working_days: ['Mon'],
      working_hours: '10:00',
      is_deleted: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];
  assert.equal(filterActiveCourseGroups(groups).length, 0);

  const rooms: MeetingRoom[] = [
    {
      id: 'r1',
      title: 'R1',
      sender_id: 'p1',
      sender_name: 'P',
      target_type: 'individual',
      recipient_ids: ['s1'],
      recipient_names: ['S'],
      has_link: true,
      is_deleted: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];
  assert.equal(filterActiveMeetingRooms(rooms).length, 0);

  assert.equal(
    resolveUserRestoreAccountStatus({ pre_delete_account_status: 'suspended', account_status: 'active' }),
    'suspended'
  );
  assert.equal(resolveUserRestoreAccountStatus({ account_status: 'active' }), 'active');
});

import {
  filterActiveSubscriptions,
  isSubscriptionExpiredAt,
  reconcileUserSubscriptionProfilePatch,
  resolveSafeListingRecovery,
  resolveSafeSubscriptionRecovery,
  validateListingStatusTransition,
  validateSubscriptionApprovalGuard,
  validateUserPlanActivationGuard,
} from './userRecovery';
import { SubscriptionRecord } from '../types/sila';

const makeSub = (overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord => ({
  id: 'sub_1',
  user_id: 'u_1',
  user_name: 'Teacher',
  user_role: 'instructor',
  plan_type: 'monthly',
  status: 'active',
  price_amount: 100,
  currency: 'EGP',
  duration_days: 30,
  payment_method: 'vodafone_cash',
  start_date: new Date('2026-10-01T00:00:00Z'),
  end_date: new Date('2026-10-31T00:00:00Z'),
  created_at: new Date('2026-10-01T00:00:00Z'),
  updated_at: new Date('2026-10-01T00:00:00Z'),
  ...overrides,
});

test('expired subscription recovery safeguard never reactivates an expired subscription', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();

  // Soft-deleted subscription whose end_date has passed must restore as 'expired'
  const expiredSoftDeleted = makeSub({
    id: 'sub_exp',
    status: 'expired',
    pre_delete_status: 'active',
    is_deleted: true,
    start_date: new Date('2026-10-01T00:00:00Z'),
    end_date: new Date('2026-10-31T00:00:00Z'),
  });
  const resExpired = resolveSafeSubscriptionRecovery(expiredSoftDeleted, nowMs);
  assert.equal(resExpired.expired, true);
  assert.equal(resExpired.restoredStatus, 'expired');
  assert.equal(resExpired.wasExpiredSafeguardTriggered, true);

  // Elapsed start_date + duration_days without explicit end_date also resolves as expired
  const durationElapsed = makeSub({
    id: 'sub_dur',
    status: 'expired',
    pre_delete_status: 'active',
    is_deleted: true,
    start_date: new Date('2026-10-01T00:00:00Z'),
    end_date: undefined,
    duration_days: 30,
  });
  assert.equal(isSubscriptionExpiredAt(durationElapsed, nowMs), true);
  assert.equal(resolveSafeSubscriptionRecovery(durationElapsed, nowMs).restoredStatus, 'expired');

  // Unexpired soft-deleted subscription restores cleanly to pre_delete_status
  const validSoftDeleted = makeSub({
    id: 'sub_ok',
    status: 'expired',
    pre_delete_status: 'active',
    is_deleted: true,
    start_date: new Date('2026-11-20T00:00:00Z'),
    end_date: new Date('2026-12-20T00:00:00Z'),
  });
  const resValid = resolveSafeSubscriptionRecovery(validSoftDeleted, nowMs);
  assert.equal(resValid.expired, false);
  assert.equal(resValid.restoredStatus, 'active');
  assert.equal(resValid.wasExpiredSafeguardTriggered, false);
});

test('reconcileUserSubscriptionProfilePatch prevents expired subscriptions from remaining active on user profile', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const user: UserProfile = {
    uid: 'u_1',
    role: 'instructor',
    full_name: 'Teacher',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'active',
    subscription_plan: 'annual',
    active_subscription_id: 'sub_old_annual',
    listing_credits: 0,
    created_at: new Date(),
    updated_at: new Date(),
  };

  const expiredSub = makeSub({
    id: 'sub_old_annual',
    user_id: 'u_1',
    plan_type: 'annual',
    status: 'active',
    end_date: new Date('2026-11-01T00:00:00Z'),
  });

  const reconciled = reconcileUserSubscriptionProfilePatch({
    user,
    subscriptions: [expiredSub],
    nowMs,
  });
  assert.equal(reconciled.subscription_status, 'expired');
  assert.equal(reconciled.expiredSafeguardApplied, true);

  // Soft-deleted subscriptions are hidden from regular subscriber view
  assert.deepEqual(
    filterActiveSubscriptions([
      makeSub({ id: 's1', is_deleted: false }),
      makeSub({ id: 's2', is_deleted: true }),
    ]).map((s) => s.id),
    ['s1']
  );
});

test('resolveSafeListingRecovery & validateListingStatusTransition enforce outdated, moderated, and restricted-owner ad safeguards', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const activeOwner: UserProfile = {
    uid: 'u_1',
    role: 'instructor',
    full_name: 'Teacher',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'active',
    subscription_plan: 'annual',
    account_status: 'active',
    created_at: new Date(),
    updated_at: new Date(),
  };
  const suspendedOwner: UserProfile = { ...activeOwner, account_status: 'suspended' };

  const baseListing: Listing = {
    id: 'l_1',
    creator_id: 'u_1',
    creator_name: 'Teacher',
    creator_role: 'instructor',
    creator_verified: true,
    listing_type: 'offer',
    sector: 'academic',
    title: 'Arabic Class',
    description: 'Detailed Arabic lessons',
    session_format: '1_on_1',
    pricing_model: 'per_session',
    price: 100,
    currency: 'EGP',
    current_participants: 0,
    max_capacity: 1,
    schedule_days: ['Mon'],
    total_duration: '4 Weeks',
    status: 'closed',
    pre_delete_status: 'active',
    is_deleted: true,
    expires_at: new Date('2026-12-20T00:00:00Z'),
    created_at: new Date(),
    updated_at: new Date(),
  };

  // Expired listing must recover as 'closed'
  const expiredRes = resolveSafeListingRecovery(
    { ...baseListing, expires_at: new Date('2026-11-01T00:00:00Z') },
    activeOwner,
    nowMs
  );
  assert.equal(expiredRes.restoredStatus, 'closed');
  assert.equal(expiredRes.blockedAutoActivate, true);

  // Moderated inappropriate listing must remain 'moderated'
  const modRes = resolveSafeListingRecovery(
    { ...baseListing, pre_delete_status: 'moderated' },
    activeOwner,
    nowMs
  );
  assert.equal(modRes.restoredStatus, 'moderated');
  assert.equal(modRes.blockedAutoActivate, true);

  // Restricted owner listing must recover as 'paused', not 'active'
  const restrictedRes = resolveSafeListingRecovery(baseListing, suspendedOwner, nowMs);
  assert.equal(restrictedRes.restoredStatus, 'paused');
  assert.equal(restrictedRes.blockedAutoActivate, true);

  // Active valid listing with active owner restores cleanly to 'active'
  assert.equal(resolveSafeListingRecovery(baseListing, activeOwner, nowMs).restoredStatus, 'active');

  // Cannot transition an expired ad to active directly
  assert.equal(
    validateListingStatusTransition({
      listing: { status: 'paused', is_deleted: false, expires_at: new Date('2026-11-01T00:00:00Z') },
      nextStatus: 'active',
      ownerProfile: activeOwner,
      isAdminActor: true,
      nowMs,
    }).allowed,
    false
  );
});

test('buildSingleUserInspectionSummary includes subscriptions with expired recovery warnings strictly for targetUid', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const user: UserProfile = {
    uid: 'u_target',
    role: 'instructor',
    full_name: 'Subscriber',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'expired',
    subscription_plan: 'monthly',
    created_at: new Date(),
    updated_at: new Date(),
  };

  const summary = buildSingleUserInspectionSummary({
    targetUid: 'u_target',
    user,
    subscriptions: [
      makeSub({
        id: 'sub_target_deleted_exp',
        user_id: 'u_target',
        status: 'expired',
        pre_delete_status: 'active',
        is_deleted: true,
        end_date: new Date('2026-11-10T00:00:00Z'),
      }),
      makeSub({
        id: 'sub_other_deleted',
        user_id: 'u_other',
        is_deleted: true,
      }),
    ],
    listings: [],
    chats: [],
    enrollments: [],
    courseGroups: [],
    meetingRooms: [],
    nowMs,
  });

  assert.equal(summary.userSubscriptionsCount, 1);
  assert.equal(summary.softDeletedSubscriptions.length, 1);
  assert.equal(summary.expiredSubscriptionsCount, 1);
  assert.equal(summary.recoverableItems.length, 1);
  assert.equal(summary.recoverableItems[0].collection, 'subscriptions');
  assert.equal(summary.recoverableItems[0].docId, 'sub_target_deleted_exp');
  assert.equal(summary.recoverableItems[0].safeguardFlag, 'expired_sub');
});

test('validateSubscriptionApprovalGuard blocks expired, deleted, past-end, and restricted-owner subscriptions', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const activeOwner: UserProfile = {
    uid: 'u_1',
    role: 'instructor',
    full_name: 'Teacher',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'pending_approval',
    subscription_plan: 'monthly',
    account_status: 'active',
    created_at: new Date(),
    updated_at: new Date(),
  };

  assert.equal(
    validateSubscriptionApprovalGuard(
      makeSub({ status: 'expired' }),
      activeOwner,
      nowMs
    ).allowed,
    false
  );
  assert.equal(
    validateSubscriptionApprovalGuard(
      makeSub({ status: 'pending_approval', is_deleted: true }),
      activeOwner,
      nowMs
    ).allowed,
    false
  );
  assert.equal(
    validateSubscriptionApprovalGuard(
      makeSub({
        status: 'rejected',
        end_date: new Date('2026-11-01T00:00:00Z'),
      }),
      activeOwner,
      nowMs
    ).allowed,
    false
  );
  assert.equal(
    validateSubscriptionApprovalGuard(
      makeSub({ status: 'pending_approval', start_date: undefined, end_date: undefined }),
      { ...activeOwner, account_status: 'suspended' },
      nowMs
    ).allowed,
    false
  );
  assert.equal(
    validateSubscriptionApprovalGuard(
      makeSub({ status: 'pending_approval', start_date: undefined, end_date: undefined }),
      { ...activeOwner, is_deleted: true },
      nowMs
    ).allowed,
    false
  );
  assert.equal(
    validateSubscriptionApprovalGuard(
      makeSub({ status: 'pending_approval', start_date: undefined, end_date: undefined }),
      activeOwner,
      nowMs
    ).allowed,
    true
  );
});

test('validateUserPlanActivationGuard prevents manual reactivation when subscription is expired or owner is deleted/suspended', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const expiredUser: UserProfile = {
    uid: 'u_1',
    role: 'instructor',
    full_name: 'Teacher',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'expired',
    subscription_plan: 'monthly',
    account_status: 'active',
    created_at: new Date(),
    updated_at: new Date(),
  };

  // Blocked when user has expired subscription history and no active unexpired sub
  assert.equal(
    validateUserPlanActivationGuard({
      targetUser: expiredUser,
      nextStatus: 'active',
      nextPlan: 'monthly',
      subscriptions: [
        makeSub({
          id: 'sub_exp',
          user_id: 'u_1',
          status: 'expired',
          end_date: new Date('2026-11-01T00:00:00Z'),
        }),
      ],
      nowMs,
    }).allowed,
    false
  );

  // Blocked when user is suspended or soft-deleted
  assert.equal(
    validateUserPlanActivationGuard({
      targetUser: { ...expiredUser, subscription_status: 'none', account_status: 'suspended' },
      nextStatus: 'active',
      nextPlan: 'annual',
      subscriptions: [],
      nowMs,
    }).allowed,
    false
  );
  assert.equal(
    validateUserPlanActivationGuard({
      targetUser: { ...expiredUser, subscription_status: 'none', is_deleted: true },
      nextStatus: 'active',
      nextPlan: 'annual',
      subscriptions: [],
      nowMs,
    }).allowed,
    false
  );

  // Allowed when an unexpired active subscription exists
  assert.equal(
    validateUserPlanActivationGuard({
      targetUser: { ...expiredUser, subscription_status: 'expired' },
      nextStatus: 'active',
      nextPlan: 'monthly',
      subscriptions: [
        makeSub({
          id: 'sub_valid',
          user_id: 'u_1',
          status: 'active',
          start_date: new Date('2026-11-20T00:00:00Z'),
          end_date: new Date('2026-12-20T00:00:00Z'),
        }),
      ],
      nowMs,
    }).allowed,
    true
  );
});

test('buildSingleUserInspectionSummary populates status, deletedAt, updatedAt, expiryDate, and supports single-item selection', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const deletedUserAt = new Date('2026-11-24T08:00:00Z');
  const updatedUserAt = new Date('2026-11-24T09:00:00Z');
  const user: UserProfile = {
    uid: 'u_sel',
    role: 'instructor',
    full_name: 'Selective Teacher',
    country: 'EG',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'expired',
    subscription_plan: 'monthly',
    account_status: 'suspended',
    pre_delete_account_status: 'active',
    is_deleted: true,
    deleted_at: deletedUserAt,
    created_at: new Date('2026-01-01T00:00:00Z'),
    updated_at: updatedUserAt,
  };

  const subEnd = new Date('2026-11-15T00:00:00Z');
  const subDeleted = new Date('2026-11-22T10:00:00Z');
  const subUpdated = new Date('2026-11-22T11:00:00Z');
  const subDerived = makeSub({
    id: 'sub_derived',
    user_id: 'u_sel',
    status: 'active',
    pre_delete_status: 'active',
    is_deleted: true,
    start_date: new Date('2026-11-10T00:00:00Z'),
    duration_days: 30,
    end_date: undefined,
    deleted_at: subDeleted,
    updated_at: subUpdated,
  });
  const subExplicit = makeSub({
    id: 'sub_explicit',
    user_id: 'u_sel',
    status: 'expired',
    pre_delete_status: 'active',
    is_deleted: true,
    end_date: subEnd,
    deleted_at: subDeleted,
    updated_at: subUpdated,
  });

  const lstDeleted = new Date('2026-11-23T14:00:00Z');
  const lstUpdated = new Date('2026-11-23T15:00:00Z');
  const lstExpires = new Date('2026-12-30T00:00:00Z');
  const lst: Listing = {
    id: 'lst_lost',
    creator_id: 'u_sel',
    creator_name: 'Selective Teacher',
    creator_role: 'instructor',
    creator_verified: true,
    listing_type: 'offer',
    sector: 'academic',
    title: 'Lost Math Course',
    description: 'Comprehensive mathematics tutoring',
    session_format: '1_on_1',
    pricing_model: 'per_session',
    price: 150,
    currency: 'EGP',
    current_participants: 0,
    max_capacity: 5,
    schedule_days: ['Mon'],
    total_duration: '4 Weeks',
    status: 'closed',
    pre_delete_status: 'active',
    is_deleted: true,
    deleted_at: lstDeleted,
    expires_at: lstExpires,
    created_at: new Date('2026-10-01T00:00:00Z'),
    updated_at: lstUpdated,
  };

  const summary = buildSingleUserInspectionSummary({
    targetUid: 'u_sel',
    user,
    subscriptions: [subExplicit, subDerived],
    listings: [lst],
    chats: [],
    enrollments: [],
    courseGroups: [],
    meetingRooms: [],
    nowMs,
  });

  assert.equal(summary.recoverableItems.length, 4);

  const userItem = summary.recoverableItems.find((i) => i.collection === 'users')!;
  assert.equal(userItem.currentStatus, 'deleted');
  assert.equal(userItem.targetStatus, 'active');
  assert.equal(userItem.deletedAt?.getTime(), deletedUserAt.getTime());
  assert.equal(userItem.updatedAt?.getTime(), updatedUserAt.getTime());

  const expSubItem = summary.recoverableItems.find((i) => i.docId === 'sub_explicit')!;
  assert.equal(expSubItem.currentStatus, 'expired');
  assert.equal(expSubItem.targetStatus, 'expired');
  assert.equal(expSubItem.isExpired, true);
  assert.equal(expSubItem.deletedAt?.getTime(), subDeleted.getTime());
  assert.equal(expSubItem.updatedAt?.getTime(), subUpdated.getTime());
  assert.equal(expSubItem.expiryDate?.getTime(), subEnd.getTime());

  const drvSubItem = summary.recoverableItems.find((i) => i.docId === 'sub_derived')!;
  assert.equal(drvSubItem.targetStatus, 'active');
  assert.equal(drvSubItem.isExpired, false);
  assert.equal(
    drvSubItem.expiryDate?.getTime(),
    resolveSubscriptionExpiryDate(subDerived)?.getTime()
  );

  const lstItem = summary.recoverableItems.find((i) => i.docId === 'lst_lost')!;
  assert.equal(lstItem.currentStatus, 'closed');
  assert.equal(lstItem.targetStatus, 'paused');
  assert.equal(lstItem.safeguardFlag, 'restricted_owner');
  assert.equal(lstItem.isExpired, false);
  assert.equal(lstItem.deletedAt?.getTime(), lstDeleted.getTime());
  assert.equal(lstItem.updatedAt?.getTime(), lstUpdated.getTime());
  assert.equal(lstItem.expiryDate?.getTime(), lstExpires.getTime());

  const activeOwnerSummary = buildSingleUserInspectionSummary({
    targetUid: 'u_sel',
    user: { ...user, is_deleted: false, account_status: 'active' },
    subscriptions: [],
    listings: [lst],
    chats: [],
    enrollments: [],
    courseGroups: [],
    meetingRooms: [],
    nowMs,
  });
  assert.equal(activeOwnerSummary.recoverableItems[0].targetStatus, 'active');

  // Selecting only the lost listing leaves user + subscriptions unselected
  let selection = new Set<string>();
  const lostKey = makeRecoverableItemKey(lstItem);
  selection = toggleRecoverableSelection(selection, lostKey);
  assert.deepEqual(
    filterSelectedRecoverableItems(summary.recoverableItems, selection).map((i) => i.docId),
    ['lst_lost']
  );

  // Toggling off clears selection; Select All picks all 4
  selection = toggleRecoverableSelection(selection, lostKey);
  assert.equal(filterSelectedRecoverableItems(summary.recoverableItems, selection).length, 0);
  const all = selectAllRecoverableItems(summary.recoverableItems);
  assert.equal(filterSelectedRecoverableItems(summary.recoverableItems, all).length, 4);
});

test('buildBackupPreviewEntries surfaces status, timestamps, and expiry date per backup item', () => {
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const preview = extractSingleUserBackupPreview(
    {
      schema_version: '1.0',
      app_name: 'Sila',
      backup_scope: 'user',
      owner_uid: 'u_1',
      data: {
        account_profile: { uid: 'u_1', full_name: 'Owner One' },
        subscriptions: [
          {
            id: 'sub_b1',
            user_id: 'u_1',
            plan_type: 'monthly',
            price_amount: 100,
            currency: 'EGP',
            status: 'active',
            is_deleted: true,
            deleted_at: '2026-11-20T10:00:00.000Z',
            updated_at: '2026-11-20T11:00:00.000Z',
            end_date: '2026-11-10T00:00:00.000Z',
          },
        ],
        listings: [
          {
            id: 'lst_b1',
            creator_id: 'u_1',
            title: 'Backup Physics',
            status: 'paused',
            updated_at: '2026-11-21T09:00:00.000Z',
            expires_at: '2026-11-05T00:00:00.000Z',
          },
        ],
        course_groups: [],
        children_profiles: [],
      },
    },
    'u_1'
  );

  const entries = buildBackupPreviewEntries(preview, null, nowMs);
  assert.equal(entries.length, 3);
  const subEntry = entries.find((e) => e.category === 'subscription')!;
  assert.equal(subEntry.restorable, false);
  assert.equal(subEntry.targetStatus, 'expired');
  assert.equal(subEntry.isExpired, true);
  assert.equal(subEntry.deletedAt?.toISOString(), '2026-11-20T10:00:00.000Z');
  assert.equal(subEntry.expiryDate?.toISOString(), '2026-11-10T00:00:00.000Z');

  const lstEntry = entries.find((e) => e.category === 'listing')!;
  assert.equal(lstEntry.restorable, true);
  assert.equal(lstEntry.currentStatus, 'paused');
  assert.equal(lstEntry.targetStatus, 'closed');
  assert.equal(lstEntry.isExpired, true);
  assert.equal(lstEntry.expiryDate?.toISOString(), '2026-11-05T00:00:00.000Z');
});

test('normalizeSoftDeleteOptions preserves booleans and falls back safely for malformed inputs', () => {
  assert.deepEqual(normalizeSoftDeleteOptions(null), DEFAULT_SOFT_DELETE_OPTIONS);
  assert.deepEqual(normalizeSoftDeleteOptions(undefined), DEFAULT_SOFT_DELETE_OPTIONS);

  const partial = normalizeSoftDeleteOptions({
    softDeleteOwnedSubscriptions: false,
    softDeleteOwnedGroups: true,
    hideSharedChatsForUser: 'yes',
    extraUnknownKey: 123,
  });

  assert.deepEqual(partial, {
    softDeleteOwnedSubscriptions: false,
    softDeleteOwnedListings: true,
    softDeleteOwnedGroups: true,
    softDeleteOwnedRooms: false,
    hideSharedChatsForUser: false,
    hideSharedEnrollmentsForUser: false,
  });

  assert.equal(
    areSoftDeleteOptionsEqual(
      { ...partial, updated_by: 'admin1' },
      { ...partial, updated_by: 'admin2', updated_at: new Date() }
    ),
    true
  );
  assert.equal(
    areSoftDeleteOptionsEqual(partial, { ...partial, hideSharedEnrollmentsForUser: true }),
    false
  );
  assert.deepEqual(readCachedSoftDeleteOptions(), DEFAULT_SOFT_DELETE_OPTIONS);
});



