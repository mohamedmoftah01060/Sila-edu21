import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildListingEditPreview,
  buildSubscriberProfileEditPreview,
  countSubscriberStats,
  filterSubscribersDirectory,
  paginateItems,
  SubscriberDirectoryEntry,
} from './subscribersDirectory';
import { Listing, SubscriptionRecord, UserProfile } from '../types/sila';

function makeUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'user_1',
    role: 'instructor',
    full_name: 'Ahmed Hassan',
    username: 'ahmed_h',
    country: 'Egypt',
    city: 'Cairo',
    timezone: 'Africa/Cairo',
    is_verified: true,
    disclaimer_accepted: true,
    subscription_status: 'active',
    subscription_plan: 'monthly',
    listing_credits: 2,
    free_listings_used: 1,
    free_listings_override: -1,
    account_status: 'active',
    created_at: new Date('2026-10-01T10:00:00Z'),
    updated_at: new Date('2026-10-05T10:00:00Z'),
    ...overrides,
  };
}

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'lst_1',
    creator_id: 'user_1',
    creator_name: 'Ahmed Hassan',
    creator_role: 'instructor',
    creator_verified: true,
    listing_type: 'offer',
    sector: 'academic',
    title: 'Advanced Math Tutoring',
    description: 'Comprehensive weekly math sessions for high school.',
    session_format: '1_on_1',
    pricing_model: 'per_session',
    price: 250,
    currency: 'EGP',
    current_participants: 0,
    max_capacity: 1,
    schedule_days: ['Mon', 'Wed'],
    total_duration: '60 mins',
    status: 'active',
    created_at: new Date('2026-10-01T10:00:00Z'),
    updated_at: new Date('2026-10-02T10:00:00Z'),
    ...overrides,
  };
}

test('filterSubscribersDirectory searches by name, email, phone, uid, and @username', () => {
  const entries: SubscriberDirectoryEntry[] = [
    {
      user: makeUser({
        uid: 'uid_alpha_101',
        full_name: 'Sara El-Masry',
        username: 'sara_tutor',
        subscription_plan: 'annual',
        subscription_status: 'active',
        created_at: new Date('2026-10-10T00:00:00Z'),
      }),
      privateInfo: { email: 'sara.masry@example.com', phone: '+20 100 555 0199' },
      listingsCount: 3,
      activeListingsCount: 2,
      subscriptionsCount: 1,
    },
    {
      user: makeUser({
        uid: 'uid_beta_202',
        full_name: 'Omar Khaled',
        username: 'omar_k',
        account_status: 'suspended',
        suspended_until: new Date('2027-01-01T00:00:00Z'),
        subscription_plan: 'none',
        subscription_status: 'none',
        created_at: new Date('2026-10-11T00:00:00Z'),
      }),
      privateInfo: { email: 'omar@academy.org', phone: '+966 55 123 4567' },
      listingsCount: 0,
      activeListingsCount: 0,
      subscriptionsCount: 0,
    },
    {
      user: makeUser({
        uid: 'uid_gamma_303',
        full_name: 'Archived Academy',
        is_deleted: true,
        subscription_plan: 'monthly',
        subscription_status: 'expired',
        created_at: new Date('2026-10-09T00:00:00Z'),
      }),
      privateInfo: { email: 'archived@sila.edu', phone: '01234567890' },
      listingsCount: 1,
      activeListingsCount: 0,
      subscriptionsCount: 2,
    },
  ];

  const now = new Date('2026-11-25T00:00:00Z');

  // Search by email
  assert.equal(
    filterSubscribersDirectory(entries, {
      searchQuery: 'sara.masry@',
      statusFilter: 'all',
      planFilter: 'all',
      now,
    }).map((e) => e.user.uid)[0],
    'uid_alpha_101'
  );

  // Search by phone ignoring spaces
  assert.equal(
    filterSubscribersDirectory(entries, {
      searchQuery: '966551234567',
      statusFilter: 'all',
      planFilter: 'all',
      now,
    }).map((e) => e.user.uid)[0],
    'uid_beta_202'
  );

  // Search by UID
  assert.equal(
    filterSubscribersDirectory(entries, {
      searchQuery: 'uid_gamma_303',
      statusFilter: 'all',
      planFilter: 'all',
      now,
    }).length,
    1
  );

  // Search by @username
  assert.equal(
    filterSubscribersDirectory(entries, {
      searchQuery: '@sara_tutor',
      statusFilter: 'all',
      planFilter: 'all',
      now,
    }).length,
    1
  );

  // Filter by status: active excludes deleted & suspended
  assert.deepEqual(
    filterSubscribersDirectory(entries, {
      searchQuery: '',
      statusFilter: 'active',
      planFilter: 'all',
      now,
    }).map((e) => e.user.uid),
    ['uid_alpha_101']
  );

  // Filter by status: suspended
  assert.deepEqual(
    filterSubscribersDirectory(entries, {
      searchQuery: '',
      statusFilter: 'suspended',
      planFilter: 'all',
      now,
    }).map((e) => e.user.uid),
    ['uid_beta_202']
  );

  // Filter by status: deleted
  assert.deepEqual(
    filterSubscribersDirectory(entries, {
      searchQuery: '',
      statusFilter: 'deleted',
      planFilter: 'all',
      now,
    }).map((e) => e.user.uid),
    ['uid_gamma_303']
  );

  // Filter by plan: annual
  assert.deepEqual(
    filterSubscribersDirectory(entries, {
      searchQuery: '',
      statusFilter: 'all',
      planFilter: 'annual',
      now,
    }).map((e) => e.user.uid),
    ['uid_alpha_101']
  );

  // Filter by subscription status: sub_expired
  assert.deepEqual(
    filterSubscribersDirectory(entries, {
      searchQuery: '',
      statusFilter: 'all',
      planFilter: 'sub_expired',
      now,
    }).map((e) => e.user.uid),
    ['uid_gamma_303']
  );
});

test('paginateItems clamps pages and computes accurate range indices', () => {
  const items = Array.from({ length: 25 }, (_, i) => i + 1);
  const p1 = paginateItems(items, 1, 10);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.startIndex, 1);
  assert.equal(p1.endIndex, 10);
  assert.equal(p1.hasPrev, false);
  assert.equal(p1.hasNext, true);
  assert.deepEqual(p1.items, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const p3 = paginateItems(items, 99, 10);
  assert.equal(p3.page, 3);
  assert.equal(p3.startIndex, 21);
  assert.equal(p3.endIndex, 25);
  assert.equal(p3.hasPrev, true);
  assert.equal(p3.hasNext, false);

  const empty = paginateItems([], 1, 10);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startIndex, 0);
  assert.equal(empty.endIndex, 0);
});

test('buildSubscriberProfileEditPreview computes exact diffs and blocks self-demotion', () => {
  const adminUser = makeUser({ uid: 'admin_uid', role: 'super_admin' });
  const demoteRes = buildSubscriberProfileEditPreview({
    currentUser: adminUser,
    actingAdminUid: 'admin_uid',
    draft: {
      full_name: adminUser.full_name,
      country: adminUser.country,
      city: adminUser.city,
      bio: '',
      role: 'instructor',
      is_verified: true,
      subscription_status: 'active',
      subscription_plan: 'monthly',
      listing_credits: 2,
      free_listings_override: -1,
      free_listings_used: 1,
    },
  });
  assert.equal(demoteRes.valid, false);

  const subUser = makeUser({ uid: 'sub_1', full_name: 'Old Name', listing_credits: 1 });
  const editRes = buildSubscriberProfileEditPreview({
    currentUser: subUser,
    actingAdminUid: 'admin_uid',
    draft: {
      full_name: 'New Name',
      country: subUser.country,
      city: 'Alexandria',
      bio: subUser.bio || '',
      role: subUser.role,
      is_verified: subUser.is_verified,
      subscription_status: subUser.subscription_status,
      subscription_plan: subUser.subscription_plan,
      listing_credits: 5,
      free_listings_override: -1,
      free_listings_used: 1,
    },
  });
  assert.equal(editRes.valid, true);
  assert.deepEqual(
    editRes.diffs.map((d) => d.field),
    ['full_name', 'city', 'listing_credits']
  );

  const expiredSubUser = makeUser({
    uid: 'sub_exp_user',
    subscription_status: 'expired',
    subscription_plan: 'monthly',
  });
  const reactivateAttempt = buildSubscriberProfileEditPreview({
    currentUser: expiredSubUser,
    actingAdminUid: 'admin_uid',
    subscriptions: [
      {
        id: 'sub_old',
        user_id: 'sub_exp_user',
        user_name: 'Old',
        user_role: 'instructor',
        plan_type: 'monthly',
        status: 'expired',
        price_amount: 100,
        payment_method: 'instapay',
        start_date: new Date('2026-09-01T00:00:00Z'),
        end_date: new Date('2026-10-01T00:00:00Z'),
        created_at: new Date('2026-09-01T00:00:00Z'),
        updated_at: new Date('2026-10-01T00:00:00Z'),
      },
    ],
    nowMs: new Date('2026-11-25T00:00:00Z').getTime(),
    draft: {
      full_name: expiredSubUser.full_name,
      country: expiredSubUser.country,
      city: expiredSubUser.city,
      bio: '',
      role: expiredSubUser.role,
      is_verified: expiredSubUser.is_verified,
      subscription_status: 'active',
      subscription_plan: 'monthly',
      listing_credits: 0,
      free_listings_override: -1,
      free_listings_used: 0,
    },
  });
  assert.equal(reactivateAttempt.valid, false);
});

test('buildListingEditPreview enforces expired/deleted transition safeguards', () => {
  const expiredListing = makeListing({
    status: 'closed',
    expires_at: new Date('2026-10-01T00:00:00Z'),
  });
  const nowMs = new Date('2026-11-25T00:00:00Z').getTime();

  const blocked = buildListingEditPreview({
    listing: expiredListing,
    draft: {
      title: expiredListing.title,
      description: expiredListing.description,
      status: 'active',
    },
    nowMs,
  });
  assert.equal(blocked.valid, false);
  assert.equal(blocked.isExpiredAd, true);

  const allowedNonPriceEdit = buildListingEditPreview({
    listing: expiredListing,
    draft: {
      title: 'Updated Math Course',
      description: expiredListing.description,
      status: 'closed',
    },
    nowMs,
  });
  assert.equal(allowedNonPriceEdit.valid, true);
  assert.deepEqual(
    allowedNonPriceEdit.diffs.map((d) => d.field),
    ['title']
  );
  assert.equal('price' in allowedNonPriceEdit.sanitized, false);
});

test('countSubscriberStats aggregates active, restricted, soft-deleted, and paid accounts', () => {
  const now = new Date('2026-11-25T00:00:00Z');
  const users: UserProfile[] = [
    makeUser({ uid: 'u1', subscription_status: 'active', subscription_plan: 'annual' }),
    makeUser({
      uid: 'u2',
      account_status: 'suspended',
      suspended_until: new Date('2027-01-01T00:00:00Z'),
      subscription_status: 'none',
      subscription_plan: 'none',
    }),
    makeUser({ uid: 'u3', is_deleted: true, subscription_status: 'expired', subscription_plan: 'monthly' }),
  ];
  const subs: SubscriptionRecord[] = [
    {
      id: 'sub1',
      user_id: 'u1',
      user_name: 'U1',
      user_role: 'instructor',
      plan_type: 'monthly',
      status: 'pending_approval',
      price_amount: 100,
      payment_method: 'instapay',
      created_at: now,
      updated_at: now,
    },
  ];
  const stats = countSubscriberStats(users, subs, now);
  assert.deepEqual(stats, {
    total: 3,
    active: 1,
    suspendedOrBanned: 1,
    softDeleted: 1,
    paidSubscribers: 1,
    pendingSubApprovals: 1,
  });
});
