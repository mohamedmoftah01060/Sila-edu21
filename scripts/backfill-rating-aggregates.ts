/**
 * One-time rating_avg & rating_count backfill script for Sila Edu.
 *
 * Usage (Application Default Credentials):
 *   gcloud auth application-default login
 *   npx tsx scripts/backfill-rating-aggregates.ts --dry-run
 *   npx tsx scripts/backfill-rating-aggregates.ts
 *
 * Against Firestore Emulator:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/backfill-rating-aggregates.ts
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  DEFAULT_FIRESTORE_DATABASE_ID,
  extractReviewAverageStars,
  extractValidStars,
  roundRatingAvg,
  type MarketplaceRatingDocLike,
  type ReviewDocLike,
} from '../functions/src/ratingAggregates.ts';

function readArgValue(prefix: string): string | undefined {
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

export interface ComputedBackfillMaps {
  listings: Map<string, { rating_avg: number; rating_count: number }>;
  providers: Map<string, { rating_avg: number; rating_count: number }>;
}

export function computeBackfillAggregateMaps(
  marketplaceRatings: MarketplaceRatingDocLike[],
  reviews: ReviewDocLike[]
): ComputedBackfillMaps {
  const listingAcc = new Map<string, { sum: number; count: number }>();
  const providerAcc = new Map<string, { sum: number; count: number }>();

  const addSample = (
    acc: Map<string, { sum: number; count: number }>,
    key: string,
    stars: number
  ) => {
    const cur = acc.get(key) ?? { sum: 0, count: 0 };
    acc.set(key, { sum: cur.sum + stars, count: cur.count + 1 });
  };

  for (const mr of marketplaceRatings) {
    const stars = extractValidStars(mr.stars);
    if (stars === null) continue;
    if (mr.target_type === 'listing' && typeof mr.listing_id === 'string' && mr.listing_id) {
      addSample(listingAcc, mr.listing_id, stars);
    } else if (
      mr.target_type === 'provider' &&
      typeof mr.provider_id === 'string' &&
      mr.provider_id
    ) {
      addSample(providerAcc, mr.provider_id, stars);
    }
  }

  for (const rev of reviews) {
    const avgStars = extractReviewAverageStars(rev);
    if (avgStars === null) continue;
    if (typeof rev.listing_id === 'string' && rev.listing_id) {
      addSample(listingAcc, rev.listing_id, avgStars);
    }
    if (typeof rev.provider_id === 'string' && rev.provider_id) {
      addSample(providerAcc, rev.provider_id, avgStars);
    }
  }

  const toOut = (acc: Map<string, { sum: number; count: number }>) => {
    const out = new Map<string, { rating_avg: number; rating_count: number }>();
    acc.forEach((v, k) => {
      out.set(k, {
        rating_avg: v.count > 0 ? roundRatingAvg(v.sum / v.count) : 0,
        rating_count: v.count,
      });
    });
    return out;
  };

  return {
    listings: toOut(listingAcc),
    providers: toOut(providerAcc),
  };
}

export async function runRatingAggregatesBackfill(options?: {
  db?: Firestore;
  projectId?: string;
  databaseId?: string;
  dryRun?: boolean;
}): Promise<{
  listingsScanned: number;
  listingsUpdated: number;
  usersScanned: number;
  usersUpdated: number;
}> {
  const dryRun = Boolean(options?.dryRun);
  const projectId =
    options?.projectId ??
    readArgValue('--project=') ??
    process.env.GOOGLE_CLOUD_PROJECT ??
    'sila-38c44';
  const databaseId =
    options?.databaseId ??
    readArgValue('--database=') ??
    process.env.FIRESTORE_DATABASE_ID ??
    DEFAULT_FIRESTORE_DATABASE_ID;

  let db = options?.db;
  if (!db) {
    const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId });
    db =
      databaseId && databaseId !== '(default)'
        ? getFirestore(app, databaseId)
        : getFirestore(app);
  }

  const [mrSnap, revSnap, listingsSnap, usersSnap] = await Promise.all([
    db.collection('marketplace_ratings').get(),
    db.collection('reviews').get(),
    db.collection('listings').get(),
    db.collection('users').get(),
  ]);

  const maps = computeBackfillAggregateMaps(
    mrSnap.docs.map((d) => d.data() as MarketplaceRatingDocLike),
    revSnap.docs.map((d) => d.data() as ReviewDocLike)
  );

  const BATCH_LIMIT = 400;
  let batch = db.batch();
  let opsInBatch = 0;
  const commitIfNeeded = async (force = false) => {
    if (dryRun || opsInBatch === 0) return;
    if (force || opsInBatch >= BATCH_LIMIT) {
      await batch.commit();
      batch = db.batch();
      opsInBatch = 0;
    }
  };

  let listingsUpdated = 0;
  for (const docSnap of listingsSnap.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    const target = maps.listings.get(docSnap.id) ?? { rating_avg: 0, rating_count: 0 };
    if (data.rating_avg !== target.rating_avg || data.rating_count !== target.rating_count) {
      listingsUpdated += 1;
      if (!dryRun) {
        batch.update(docSnap.ref, {
          rating_avg: target.rating_avg,
          rating_count: target.rating_count,
          rating_updated_at: FieldValue.serverTimestamp(),
        });
        opsInBatch += 1;
        await commitIfNeeded(false);
      }
    }
  }

  let usersUpdated = 0;
  for (const docSnap of usersSnap.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    const target = maps.providers.get(docSnap.id) ?? { rating_avg: 0, rating_count: 0 };
    if (data.rating_avg !== target.rating_avg || data.rating_count !== target.rating_count) {
      usersUpdated += 1;
      if (!dryRun) {
        batch.update(docSnap.ref, {
          rating_avg: target.rating_avg,
          rating_count: target.rating_count,
          rating_updated_at: FieldValue.serverTimestamp(),
        });
        opsInBatch += 1;
        await commitIfNeeded(false);
      }
    }
  }

  await commitIfNeeded(true);

  return {
    listingsScanned: listingsSnap.size,
    listingsUpdated,
    usersScanned: usersSnap.size,
    usersUpdated,
  };
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('backfill-rating-aggregates.ts');

if (isCliEntry) {
  const dryRun = process.argv.includes('--dry-run');
  void runRatingAggregatesBackfill({ dryRun })
    .then((summary) => {
      console.log(JSON.stringify({ dryRun, ...summary }, null, 2));
    })
    .catch((err) => {
      console.error('Rating aggregate backfill failed:', err);
      process.exit(1);
    });
}
