import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectAffectedTargetsFromMarketplaceRating,
  collectAffectedTargetsFromReview,
  computeListingAggregateFromDocs,
  computeProviderAggregateFromDocs,
  recomputeListingAggregateTransactional,
  recomputeProviderAggregateTransactional,
  type AdminDocRefLike,
  type AdminFirestoreLike,
  type AdminQueryLike,
  type AdminTransactionLike,
} from './ratingAggregates.ts';
import { computeBackfillAggregateMaps } from '../../scripts/backfill-rating-aggregates.ts';

class InMemoryAdminDb implements AdminFirestoreLike {
  collections = new Map<string, Map<string, Record<string, unknown>>>();

  seed(col: string, id: string, data: Record<string, unknown>) {
    let map = this.collections.get(col);
    if (!map) {
      map = new Map();
      this.collections.set(col, map);
    }
    map.set(id, { ...data });
  }

  getDoc(col: string, id: string): Record<string, unknown> | undefined {
    return this.collections.get(col)?.get(id);
  }

  deleteDoc(col: string, id: string) {
    this.collections.get(col)?.delete(id);
  }

  collection(name: string) {
    const db = this;
    const makeQuery = (filters: Array<{ field: string; op: string; value: unknown }>): AdminQueryLike => ({
      where(field: string, op: string, value: unknown) {
        return makeQuery([...filters, { field, op, value }]);
      },
      // Attach internal execution helper
      ...({
        _execute: () => {
          const entries = Array.from((db.collections.get(name) ?? new Map()).values());
          const matched = entries.filter((doc) =>
            filters.every((f) => (f.op === '==' ? doc[f.field] === f.value : false))
          );
          return {
            docs: matched.map((d) => ({ data: () => ({ ...d }) })),
          };
        },
      } as Record<string, unknown>),
    });

    return {
      where(field: string, op: string, value: unknown) {
        return makeQuery([{ field, op, value }]);
      },
      doc(id: string): AdminDocRefLike & { _col: string; _id: string } {
        return { path: `${name}/${id}`, _col: name, _id: id };
      },
    };
  }

  async runTransaction<T>(fn: (tx: AdminTransactionLike) => Promise<T>): Promise<T> {
    const db = this;
    const tx: AdminTransactionLike = {
      async get(refOrQuery: unknown) {
        const ref = refOrQuery as { _col?: string; _id?: string };
        if (ref._col && ref._id) {
          const data = db.getDoc(ref._col, ref._id);
          return {
            exists: Boolean(data),
            data: () => (data ? { ...data } : undefined),
          };
        }
        const q = refOrQuery as { _execute: () => { docs: Array<{ data: () => Record<string, unknown> }> } };
        return q._execute();
      },
      update(refOrUnknown: AdminDocRefLike, patch: Record<string, unknown>) {
        const ref = refOrUnknown as { _col: string; _id: string };
        const existing = db.getDoc(ref._col, ref._id) ?? {};
        db.seed(ref._col, ref._id, { ...existing, ...patch });
      },
    };
    return fn(tx);
  }
}

test('computeListingAggregateFromDocs and computeProviderAggregateFromDocs match client fallback math', () => {
  const mrDocs = [
    { target_type: 'listing', listing_id: 'L1', provider_id: 'P1', stars: 5 },
    { target_type: 'listing', listing_id: 'L1', provider_id: 'P1', stars: 3 },
    { target_type: 'provider', provider_id: 'P1', stars: 4 },
    { target_type: 'listing', listing_id: 'L2', provider_id: 'P1', stars: 1 },
  ];
  const revDocs = [
    {
      listing_id: 'L1',
      provider_id: 'P1',
      rating_teaching: 4,
      rating_punctuality: 5,
      rating_material: 3, // avg = 4
    },
    {
      listing_id: 'L2',
      provider_id: 'P1',
      rating_teaching: 5,
      rating_punctuality: 5,
      rating_material: 5, // avg = 5
    },
  ];

  // L1 has mr(5), mr(3), rev(4) => (5 + 3 + 4) / 3 = 4, count = 3
  assert.deepEqual(computeListingAggregateFromDocs('L1', mrDocs, revDocs), {
    rating_avg: 4,
    rating_count: 3,
  });

  // P1 has provider mr(4), rev1(4), rev2(5) => 13 / 3 = 4.3333, count = 3
  assert.deepEqual(computeProviderAggregateFromDocs('P1', mrDocs, revDocs), {
    rating_avg: 4.3333,
    rating_count: 3,
  });

  // Unrated entity returns 0/0
  assert.deepEqual(computeListingAggregateFromDocs('L_NONE', mrDocs, revDocs), {
    rating_avg: 0,
    rating_count: 0,
  });
});

test('collectAffectedTargets captures both before and after targets on update/delete', () => {
  assert.deepEqual(
    collectAffectedTargetsFromMarketplaceRating(
      { target_type: 'listing', listing_id: 'L_OLD', provider_id: 'P1' },
      { target_type: 'listing', listing_id: 'L_NEW', provider_id: 'P1' }
    ),
    { listingIds: ['L_OLD', 'L_NEW'], providerIds: [] }
  );

  assert.deepEqual(
    collectAffectedTargetsFromReview(
      { listing_id: 'L1', provider_id: 'P1' },
      undefined
    ),
    { listingIds: ['L1'], providerIds: ['P1'] }
  );
});

test('Transactional recomputation updates listing and provider aggregates across create, update, and delete to zero', async () => {
  const db = new InMemoryAdminDb();
  db.seed('listings', 'L1', { title: 'Math', status: 'active' });
  db.seed('users', 'P1', { display_name: 'Teacher', role: 'instructor' });

  // 1. Create rating (5 stars on listing L1) and review (avg 4 on L1 + P1)
  db.seed('marketplace_ratings', 'mr1', {
    target_type: 'listing',
    listing_id: 'L1',
    provider_id: 'P1',
    stars: 5,
  });
  db.seed('reviews', 'rev1', {
    listing_id: 'L1',
    provider_id: 'P1',
    rating_teaching: 4,
    rating_punctuality: 4,
    rating_material: 4,
  });

  await recomputeListingAggregateTransactional(db, 'L1', 'TS_1');
  await recomputeProviderAggregateTransactional(db, 'P1', 'TS_1');

  assert.equal(db.getDoc('listings', 'L1')?.rating_avg, 4.5);
  assert.equal(db.getDoc('listings', 'L1')?.rating_count, 2);
  assert.equal(db.getDoc('users', 'P1')?.rating_avg, 4);
  assert.equal(db.getDoc('users', 'P1')?.rating_count, 1);

  // 2. Update mr1 stars from 5 -> 2 => L1 avg (2 + 4) / 2 = 3
  db.seed('marketplace_ratings', 'mr1', {
    target_type: 'listing',
    listing_id: 'L1',
    provider_id: 'P1',
    stars: 2,
  });
  await recomputeListingAggregateTransactional(db, 'L1', 'TS_2');
  assert.equal(db.getDoc('listings', 'L1')?.rating_avg, 3);
  assert.equal(db.getDoc('listings', 'L1')?.rating_count, 2);

  // 3. Delete both mr1 and rev1 => resets cleanly to 0 / 0
  db.deleteDoc('marketplace_ratings', 'mr1');
  db.deleteDoc('reviews', 'rev1');
  await recomputeListingAggregateTransactional(db, 'L1', 'TS_3');
  await recomputeProviderAggregateTransactional(db, 'P1', 'TS_3');

  assert.equal(db.getDoc('listings', 'L1')?.rating_avg, 0);
  assert.equal(db.getDoc('listings', 'L1')?.rating_count, 0);
  assert.equal(db.getDoc('users', 'P1')?.rating_avg, 0);
  assert.equal(db.getDoc('users', 'P1')?.rating_count, 0);
});

test('computeBackfillAggregateMaps computes listing and provider aggregates consistently across all ratings and reviews', () => {
  const maps = computeBackfillAggregateMaps(
    [
      { target_type: 'listing', listing_id: 'L1', provider_id: 'P1', stars: 5 },
      { target_type: 'provider', provider_id: 'P1', stars: 3 },
    ],
    [
      {
        listing_id: 'L1',
        provider_id: 'P1',
        rating_teaching: 3,
        rating_punctuality: 4,
        rating_material: 5, // avg = 4
      },
    ]
  );

  assert.deepEqual(maps.listings.get('L1'), { rating_avg: 4.5, rating_count: 2 });
  assert.deepEqual(maps.providers.get('P1'), { rating_avg: 3.5, rating_count: 2 });
});
