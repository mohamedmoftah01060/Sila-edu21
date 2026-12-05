import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySubscriptionApprovalTransactional,
  FunctionValidationError,
  publishOrRenewOfferTransactional,
  type SubscriptionAdminFirestoreLike,
  type SubscriptionAdminTxLike,
} from './subscriptions.js';

function createInMemoryFirestore(initialDocs: Record<string, Record<string, unknown>>): {
  db: SubscriptionAdminFirestoreLike;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  for (const [k, v] of Object.entries(initialDocs)) {
    store.set(k, structuredClone(v));
  }

  const db: SubscriptionAdminFirestoreLike = {
    collection(name: string) {
      return {
        doc(id: string) {
          return { path: `${name}/${id}`, id };
        },
      };
    },
    async runTransaction<T>(fn: (tx: SubscriptionAdminTxLike) => Promise<T>): Promise<T> {
      const tx: SubscriptionAdminTxLike = {
        async get(ref) {
          const path = ref.path || '';
          const val = store.get(path);
          return {
            exists: val !== undefined,
            data: () => (val ? structuredClone(val) : undefined),
          };
        },
        set(ref, data, options) {
          const path = ref.path || '';
          if (options?.merge) {
            const prev = store.get(path) || {};
            store.set(path, { ...prev, ...structuredClone(data) });
          } else {
            store.set(path, structuredClone(data));
          }
        },
        update(ref, data) {
          const path = ref.path || '';
          const prev = store.get(path);
          if (!prev) throw new Error(`Missing doc ${path}`);
          store.set(path, { ...prev, ...structuredClone(data) });
        },
      };
      return fn(tx);
    },
  };

  return { db, store };
}

test('applySubscriptionApprovalTransactional activates monthly user, grants 1 credit, and is idempotent on retry', async () => {
  const { db, store } = createInMemoryFirestore({
    'users/u1': {
      uid: 'u1',
      role: 'instructor',
      subscription_status: 'pending_approval',
      subscription_plan: 'none',
      listing_credits: 0,
    },
    'subscriptions/sub_1': {
      user_id: 'u1',
      plan_type: 'monthly',
      status: 'active',
    },
  });

  const first = await applySubscriptionApprovalTransactional({
    db,
    subscriptionId: 'sub_1',
    before: { user_id: 'u1', plan_type: 'monthly', status: 'pending_approval' },
    after: { user_id: 'u1', plan_type: 'monthly', status: 'active' },
    nowValue: 'NOW',
  });
  assert.equal(first.applied, true);
  assert.equal(first.nextCredits, 1);
  assert.equal(store.get('users/u1')?.subscription_status, 'active');
  assert.equal(store.get('users/u1')?.subscription_plan, 'monthly');
  assert.equal(store.get('users/u1')?.listing_credits, 1);

  // Simulated retry of same event must NOT double-grant credits
  const retry = await applySubscriptionApprovalTransactional({
    db,
    subscriptionId: 'sub_1',
    before: { user_id: 'u1', plan_type: 'monthly', status: 'pending_approval' },
    after: { user_id: 'u1', plan_type: 'monthly', status: 'active' },
    nowValue: 'NOW_2',
  });
  assert.equal(retry.applied, false);
  assert.equal(store.get('users/u1')?.listing_credits, 1);
});

test('publishOrRenewOfferTransactional deducts 1 credit atomically and flips status to none when reaching 0', async () => {
  const { db, store } = createInMemoryFirestore({
    'users/inst_1': {
      uid: 'inst_1',
      role: 'instructor',
      full_name: 'Nour Teacher',
      is_verified: true,
      account_status: 'active',
      is_deleted: false,
      subscription_status: 'active',
      subscription_plan: 'monthly',
      listing_credits: 1,
    },
    'platform_settings/subscriptions': {
      subscriptions_enabled: true,
      free_listings_enabled: false,
      monthly_duration_days: 30,
      annual_duration_days: 365,
      paid_listing_duration_unit: 'monthly',
    },
  });

  const res = await publishOrRenewOfferTransactional({
    db,
    callerUid: 'inst_1',
    emailVerified: true,
    input: {
      mode: 'create',
      listingId: 'lst_credit_1',
      listing: {
        sector: 'academic',
        title: 'Physics Course',
        description: 'Comprehensive mechanics & electromagnetism prep.',
        session_format: '1_on_1',
        pricing_model: 'per_session',
        price: 120,
        currency: 'EGP',
        max_capacity: 5,
        schedule_days: ['Sat', 'Tue'],
        total_duration: '6 weeks',
      },
    },
    nowMs: Date.UTC(2026, 11, 5, 12, 0, 0),
    nowValue: 'NOW',
    toTimestamp: (d) => d,
    generateListingId: () => 'lst_generated',
  });

  assert.equal(res.consumed, 'credit');
  assert.equal(res.remainingCredits, 0);
  assert.equal(store.get('users/inst_1')?.listing_credits, 0);
  assert.equal(store.get('users/inst_1')?.subscription_status, 'none');
  assert.equal(store.get('listings/lst_credit_1')?.status, 'active');

  // Second publish attempt with 0 credits must fail
  await assert.rejects(
    () =>
      publishOrRenewOfferTransactional({
        db,
        callerUid: 'inst_1',
        emailVerified: true,
        input: {
          mode: 'create',
          listingId: 'lst_credit_2',
          listing: {
            sector: 'academic',
            title: 'Second Course',
            description: 'Should be rejected for zero credits.',
            session_format: '1_on_1',
            pricing_model: 'per_session',
            price: 100,
            currency: 'EGP',
            max_capacity: 4,
            schedule_days: ['Mon'],
            total_duration: '4 weeks',
          },
        },
        nowMs: Date.UTC(2026, 11, 5, 12, 1, 0),
        nowValue: 'NOW',
        toTimestamp: (d) => d,
        generateListingId: () => 'lst_generated_2',
      }),
    (err: unknown) => err instanceof FunctionValidationError && err.code === 'failed-precondition'
  );
});

test('publishOrRenewOfferTransactional enforces free listing quota and renews with credit', async () => {
  const { db, store } = createInMemoryFirestore({
    'users/inst_free': {
      uid: 'inst_free',
      role: 'academy',
      full_name: 'Sila Academy',
      is_verified: true,
      account_status: 'active',
      is_deleted: false,
      subscription_status: 'none',
      subscription_plan: 'none',
      free_listings_used: 0,
      listing_credits: 1,
    },
    'platform_settings/subscriptions': {
      subscriptions_enabled: true,
      free_listings_enabled: true,
      free_listings_limit: 1,
      monthly_duration_days: 30,
    },
    'listings/lst_existing': {
      creator_id: 'inst_free',
      listing_type: 'offer',
      status: 'expired',
    },
  });

  const freeRes = await publishOrRenewOfferTransactional({
    db,
    callerUid: 'inst_free',
    emailVerified: true,
    input: {
      mode: 'create',
      listingId: 'lst_free_1',
      listing: {
        sector: 'vocational',
        title: 'Web Design Bootcamp',
        description: 'Hands-on responsive UI bootcamp for beginners.',
        session_format: 'group',
        pricing_model: 'per_course',
        price: 500,
        currency: 'EGP',
        max_capacity: 15,
        schedule_days: ['Sun'],
        total_duration: '4 weeks',
        listing_tier: 'free',
      },
    },
    nowMs: Date.UTC(2026, 11, 5, 12, 0, 0),
    nowValue: 'NOW',
    toTimestamp: (d) => d,
    generateListingId: () => 'lst_gen',
  });

  assert.equal(freeRes.consumed, 'free_quota');
  assert.equal(freeRes.freeListingsUsed, 1);
  assert.equal(store.get('users/inst_free')?.free_listings_used, 1);

  const renewRes = await publishOrRenewOfferTransactional({
    db,
    callerUid: 'inst_free',
    emailVerified: true,
    input: {
      mode: 'renew',
      listingId: 'lst_existing',
    },
    nowMs: Date.UTC(2026, 11, 5, 12, 0, 0),
    nowValue: 'NOW',
    toTimestamp: (d) => d,
    generateListingId: () => 'lst_gen',
  });

  assert.equal(renewRes.consumed, 'credit');
  assert.equal(renewRes.remainingCredits, 0);
  assert.equal(store.get('listings/lst_existing')?.status, 'active');
  assert.equal(store.get('users/inst_free')?.subscription_status, 'none');
});
