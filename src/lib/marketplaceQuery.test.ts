import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_MARKETPLACE_FILTERS,
  buildMarketplaceListingQueryPlan,
  executeListingQueryPlanInMemory,
  mergeListingPagesDeduplicated,
  normalizeMarketplaceFilterState,
} from './marketplaceQuery.ts';
import {
  MARKETPLACE_PAGE_SIZE,
  computeListingRatingMap,
  computeProviderRatingMap,
  sortListingsByMode,
} from './ratings.ts';
import type { Listing } from '../types/sila.ts';

const ROOT_DIR = process.cwd();

function makeCatalogListing(indexNewestFirst: number, overrides: Partial<Listing> = {}): Listing {
  // indexNewestFirst = 0 is the newest listing, 29 is the oldest
  const createdAt = new Date(Date.UTC(2026, 10, 30, 12, 0, 0) - indexNewestFirst * 3600_000);
  return {
    id: `listing_${String(indexNewestFirst + 1).padStart(2, '0')}`,
    creator_id: `provider_${(indexNewestFirst % 5) + 1}`,
    creator_name: `Provider ${(indexNewestFirst % 5) + 1}`,
    creator_role: 'instructor',
    creator_verified: true,
    listing_type: 'offer',
    sector: 'academic',
    title: `Course ${indexNewestFirst + 1}`,
    description: `Description for course ${indexNewestFirst + 1}`,
    session_format: '1_on_1',
    pricing_model: 'per_session',
    price: 25,
    currency: 'USD',
    current_participants: 0,
    max_capacity: 10,
    schedule_days: ['Sat'],
    total_duration: '4 weeks',
    teaching_languages: ['ar', 'en'],
    status: 'active',
    created_at: createdAt,
    updated_at: createdAt,
    rating_avg: 3.5,
    rating_count: 2,
    ...overrides,
  };
}

function buildThirtyListingCatalog(): {
  catalog: Listing[];
  newest20Ids: Set<string>;
} {
  // First 20 newest listings are all academic offers in ar/en with moderate ratings (<= 4.2, <= 5 reviews)
  const catalog: Listing[] = [];
  for (let i = 0; i < 30; i += 1) {
    catalog.push(makeCatalogListing(i));
  }

  // Items beyond index 19 (NOT in the 20 newest listings) have distinct filter/sort attributes:
  // index 22 (id listing_23): request in academic
  catalog[22] = makeCatalogListing(22, { listing_type: 'request', title: 'Hidden Request #23' });
  // index 24 (id listing_25): vocational sector
  catalog[24] = makeCatalogListing(24, { sector: 'vocational', title: 'Hidden Vocational #25' });
  // index 25 (id listing_26): French teaching language
  catalog[25] = makeCatalogListing(25, {
    teaching_languages: ['fr'],
    title: 'Hidden French #26',
  });
  // index 26 (id listing_27): combined request + soft_skills + German
  catalog[26] = makeCatalogListing(26, {
    listing_type: 'request',
    sector: 'soft_skills',
    teaching_languages: ['de'],
    title: 'Hidden Combined #27',
  });
  // index 27 (id listing_28): highest stored rating_avg (5.0)
  catalog[27] = makeCatalogListing(27, {
    rating_avg: 5.0,
    rating_count: 4,
    title: 'Oldest Top Rated #28',
  });
  // index 28 (id listing_29): highest stored rating_count (50)
  catalog[28] = makeCatalogListing(28, {
    rating_avg: 4.1,
    rating_count: 50,
    title: 'Oldest Most Rated #29',
  });
  // index 29 (id listing_30): paused listing must NEVER appear in public queries
  catalog[29] = makeCatalogListing(29, {
    status: 'paused',
    rating_avg: 5.0,
    rating_count: 100,
    title: 'Paused Listing #30',
  });

  const newestPlan = buildMarketplaceListingQueryPlan({
    ...DEFAULT_MARKETPLACE_FILTERS,
    sortBy: 'newest',
  });
  const newestPage = executeListingQueryPlanInMemory(catalog, newestPlan);
  const newest20Ids = new Set(newestPage.items.map((x) => x.id));

  return { catalog, newest20Ids };
}

test('Marketplace query planner normalizes language aliases and generates server orderBy clauses', () => {
  const norm = normalizeMarketplaceFilterState({
    typeFilter: 'request',
    sectorFilter: 'vocational',
    languageFilter: 'فرنسي',
    sortBy: 'top_rated',
  });
  assert.equal(norm.languageFilter, 'fr');

  const topRatedPlan = buildMarketplaceListingQueryPlan(norm, { phase: 'rated' });
  assert.deepEqual(
    topRatedPlan.whereClauses,
    [
      { field: 'status', op: '==', value: 'active' },
      { field: 'listing_type', op: '==', value: 'request' },
      { field: 'sector', op: '==', value: 'vocational' },
      { field: 'teaching_languages', op: 'array-contains', value: 'fr' },
    ]
  );
  assert.deepEqual(topRatedPlan.orderByClauses, [
    { field: 'rating_avg', direction: 'desc' },
    { field: 'created_at', direction: 'desc' },
  ]);

  const highestAvgPlan = buildMarketplaceListingQueryPlan({ sortBy: 'highest_avg' }, { phase: 'rated' });
  assert.deepEqual(highestAvgPlan.orderByClauses, [
    { field: 'rating_avg', direction: 'desc' },
    { field: 'created_at', direction: 'desc' },
  ]);

  const mostRatedPlan = buildMarketplaceListingQueryPlan({ sortBy: 'most_rated' }, { phase: 'rated' });
  assert.deepEqual(mostRatedPlan.orderByClauses, [
    { field: 'rating_count', direction: 'desc' },
    { field: 'created_at', direction: 'desc' },
  ]);

  const newestPlan = buildMarketplaceListingQueryPlan({ sortBy: 'newest' });
  assert.equal(newestPlan.phase, 'newest');
  assert.deepEqual(newestPlan.orderByClauses, [{ field: 'created_at', direction: 'desc' }]);
});

test('Server-side filters and sorts return matching items NOT in the first 20 newest listings', () => {
  const { catalog, newest20Ids } = buildThirtyListingCatalog();
  assert.equal(newest20Ids.size, MARKETPLACE_PAGE_SIZE);

  // Confirm none of the hidden items are in the initial 20 newest listings
  for (const hiddenId of ['listing_23', 'listing_25', 'listing_26', 'listing_27', 'listing_28', 'listing_29']) {
    assert.equal(newest20Ids.has(hiddenId), false, `${hiddenId} should not be in first 20 newest`);
  }

  // 1. Listing type filter ('request') finds listing_23 and listing_27 on page 1
  const requestPage = executeListingQueryPlanInMemory(
    catalog,
    buildMarketplaceListingQueryPlan({ typeFilter: 'request', sortBy: 'newest' })
  );
  assert.deepEqual(
    requestPage.items.map((x) => x.id),
    ['listing_23', 'listing_27']
  );

  // 2. Sector filter ('vocational') finds listing_25 on page 1
  const sectorPage = executeListingQueryPlanInMemory(
    catalog,
    buildMarketplaceListingQueryPlan({ sectorFilter: 'vocational', sortBy: 'newest' })
  );
  assert.deepEqual(
    sectorPage.items.map((x) => x.id),
    ['listing_25']
  );

  // 3. Language filter ('French' -> 'fr') finds listing_26 on page 1
  const langPage = executeListingQueryPlanInMemory(
    catalog,
    buildMarketplaceListingQueryPlan({ languageFilter: 'French', sortBy: 'newest' })
  );
  assert.deepEqual(
    langPage.items.map((x) => x.id),
    ['listing_26']
  );

  // 4. Combined filters (request + soft_skills + de) finds listing_27 on page 1
  const combinedPage = executeListingQueryPlanInMemory(
    catalog,
    buildMarketplaceListingQueryPlan({
      typeFilter: 'request',
      sectorFilter: 'soft_skills',
      languageFilter: 'German',
      sortBy: 'top_rated',
    })
  );
  assert.deepEqual(
    combinedPage.items.map((x) => x.id),
    ['listing_27']
  );

  // 5. Top rated & highest_avg sort by stored rating_avg on server -> listing_28 (#1) is first
  for (const mode of ['top_rated', 'highest_avg'] as const) {
    const page = executeListingQueryPlanInMemory(
      catalog,
      buildMarketplaceListingQueryPlan({ sortBy: mode })
    );
    assert.equal(page.items.length, MARKETPLACE_PAGE_SIZE);
    assert.equal(page.items[0].id, 'listing_28');
    assert.equal(page.items.some((x) => x.id === 'listing_30'), false, 'Paused listings excluded');
  }

  // 6. Most rated sorts by stored rating_count on server -> listing_29 is first
  const mostRatedPage = executeListingQueryPlanInMemory(
    catalog,
    buildMarketplaceListingQueryPlan({ sortBy: 'most_rated' })
  );
  assert.equal(mostRatedPage.items[0].id, 'listing_29');
});

test('Dual-phase fallback handles unbackfilled listings missing rating_avg/rating_count without losing catalog items', () => {
  const unbackfilledCatalog: Listing[] = Array.from({ length: 25 }, (_, i) => {
    const base = makeCatalogListing(i, {
      rating_avg: i === 24 ? 5.0 : undefined,
      rating_count: i === 24 ? 3 : undefined,
      sector: i === 22 ? 'vocational' : 'academic',
    });
    if (i !== 24) {
      delete base.rating_avg;
      delete base.rating_count;
    }
    return base;
  });

  // Phase 1 ('rated') returns only the single backfilled listing (#25)
  const ratedPhase = executeListingQueryPlanInMemory(
    unbackfilledCatalog,
    buildMarketplaceListingQueryPlan({ sortBy: 'top_rated' }, { phase: 'rated' })
  );
  assert.deepEqual(
    ratedPhase.items.map((x) => x.id),
    ['listing_25']
  );

  // Because ratedPhase.items.length < 20, client falls back to phase 'newest' and deduplicates
  const fallbackNewest = executeListingQueryPlanInMemory(
    unbackfilledCatalog,
    buildMarketplaceListingQueryPlan({ sortBy: 'top_rated' }, { phase: 'newest' })
  );
  const merged = mergeListingPagesDeduplicated(ratedPhase.items, fallbackNewest.items);
  assert.equal(merged[0].id, 'listing_25');
  assert.equal(merged.length, 21);

  // When filtering by sector='vocational', fallback still finds listing_23 beyond the 20 newest docs
  const vocationalFallback = executeListingQueryPlanInMemory(
    unbackfilledCatalog,
    buildMarketplaceListingQueryPlan(
      { sectorFilter: 'vocational', sortBy: 'top_rated' },
      { phase: 'newest' }
    )
  );
  assert.deepEqual(
    vocationalFallback.items.map((x) => x.id),
    ['listing_23']
  );
});

test('sortListingsByMode aligns top_rated with stored listing rating_avg without scrambling by bounded providerMap', () => {
  const highListingLowProvider = makeCatalogListing(0, {
    id: 'high_listing',
    creator_id: 'p_unpopular',
    rating_avg: 5.0,
    rating_count: 1,
  });
  const lowListingHighProvider = makeCatalogListing(1, {
    id: 'low_listing',
    creator_id: 'p_popular',
    rating_avg: 4.0,
    rating_count: 20,
  });

  const emptyListingMap = computeListingRatingMap([], []);
  const skewedProviderMap = computeProviderRatingMap(
    [
      {
        id: 'r1',
        target_type: 'provider',
        provider_id: 'p_popular',
        rater_id: 'u1',
        rater_name: 'Student',
        stars: 5,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ],
    []
  );

  const sortedTopRated = sortListingsByMode(
    [lowListingHighProvider, highListingLowProvider],
    emptyListingMap,
    skewedProviderMap,
    'top_rated'
  );
  assert.equal(sortedTopRated[0].id, 'high_listing');
});

test('Client silaData.ts remains strictly read-only for rating_avg and rating_count aggregates', () => {
  const silaDataSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/silaData.ts'), 'utf8');
  assert.doesNotMatch(silaDataSrc, /syncTargetRatingAggregateTransaction/);
  assert.doesNotMatch(
    silaDataSrc,
    /runTransaction\([\s\S]{0,600}rating_avg/,
    'Client must not mutate rating_avg via transactions'
  );
});
