export const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d';

export interface RatingAggregate {
  rating_avg: number;
  rating_count: number;
}

export interface MarketplaceRatingDocLike {
  target_type?: unknown;
  listing_id?: unknown;
  provider_id?: unknown;
  stars?: unknown;
}

export interface ReviewDocLike {
  listing_id?: unknown;
  provider_id?: unknown;
  rating_teaching?: unknown;
  rating_punctuality?: unknown;
  rating_material?: unknown;
}

export function roundRatingAvg(avg: number): number {
  if (!Number.isFinite(avg) || avg <= 0) return 0;
  return Number(avg.toFixed(4));
}

export function extractValidStars(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > 5) return null;
  return n;
}

export function extractReviewAverageStars(doc: ReviewDocLike | null | undefined): number | null {
  if (!doc) return null;
  const t = extractValidStars(doc.rating_teaching);
  const p = extractValidStars(doc.rating_punctuality);
  const m = extractValidStars(doc.rating_material);
  if (t === null || p === null || m === null) return null;
  return (t + p + m) / 3;
}

export function computeListingAggregateFromDocs(
  listingId: string,
  marketplaceRatings: MarketplaceRatingDocLike[],
  reviews: ReviewDocLike[]
): RatingAggregate {
  let sum = 0;
  let count = 0;

  for (const mr of marketplaceRatings) {
    if (mr.target_type !== 'listing' || mr.listing_id !== listingId) continue;
    const stars = extractValidStars(mr.stars);
    if (stars === null) continue;
    sum += stars;
    count += 1;
  }

  for (const rev of reviews) {
    if (rev.listing_id !== listingId) continue;
    const avgStars = extractReviewAverageStars(rev);
    if (avgStars === null) continue;
    sum += avgStars;
    count += 1;
  }

  if (count === 0) {
    return { rating_avg: 0, rating_count: 0 };
  }
  return {
    rating_avg: roundRatingAvg(sum / count),
    rating_count: count,
  };
}

export function computeProviderAggregateFromDocs(
  providerId: string,
  marketplaceRatings: MarketplaceRatingDocLike[],
  reviews: ReviewDocLike[]
): RatingAggregate {
  let sum = 0;
  let count = 0;

  for (const mr of marketplaceRatings) {
    if (mr.target_type !== 'provider' || mr.provider_id !== providerId) continue;
    const stars = extractValidStars(mr.stars);
    if (stars === null) continue;
    sum += stars;
    count += 1;
  }

  for (const rev of reviews) {
    if (rev.provider_id !== providerId) continue;
    const avgStars = extractReviewAverageStars(rev);
    if (avgStars === null) continue;
    sum += avgStars;
    count += 1;
  }

  if (count === 0) {
    return { rating_avg: 0, rating_count: 0 };
  }
  return {
    rating_avg: roundRatingAvg(sum / count),
    rating_count: count,
  };
}

export interface AffectedAggregateTargets {
  listingIds: string[];
  providerIds: string[];
}

export function collectAffectedTargetsFromMarketplaceRating(
  before: MarketplaceRatingDocLike | undefined,
  after: MarketplaceRatingDocLike | undefined
): AffectedAggregateTargets {
  const listingIds = new Set<string>();
  const providerIds = new Set<string>();

  for (const snap of [before, after]) {
    if (!snap) continue;
    if (snap.target_type === 'listing' && typeof snap.listing_id === 'string' && snap.listing_id.trim()) {
      listingIds.add(snap.listing_id.trim());
    }
    if (snap.target_type === 'provider' && typeof snap.provider_id === 'string' && snap.provider_id.trim()) {
      providerIds.add(snap.provider_id.trim());
    }
  }

  return {
    listingIds: Array.from(listingIds),
    providerIds: Array.from(providerIds),
  };
}

export function collectAffectedTargetsFromReview(
  before: ReviewDocLike | undefined,
  after: ReviewDocLike | undefined
): AffectedAggregateTargets {
  const listingIds = new Set<string>();
  const providerIds = new Set<string>();

  for (const snap of [before, after]) {
    if (!snap) continue;
    if (typeof snap.listing_id === 'string' && snap.listing_id.trim()) {
      listingIds.add(snap.listing_id.trim());
    }
    if (typeof snap.provider_id === 'string' && snap.provider_id.trim()) {
      providerIds.add(snap.provider_id.trim());
    }
  }

  return {
    listingIds: Array.from(listingIds),
    providerIds: Array.from(providerIds),
  };
}

/**
 * Minimal Admin SDK Firestore structural interface for dependency injection & testing.
 */
export interface AdminQuerySnapshotLike {
  docs: Array<{ data: () => Record<string, unknown> }>;
}

export interface AdminDocSnapshotLike {
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
}

export interface AdminDocRefLike {
  path?: string;
}

export interface AdminQueryLike {
  where(field: string, op: string, value: unknown): AdminQueryLike;
}

export interface AdminTransactionLike {
  get(refOrQuery: AdminDocRefLike | AdminQueryLike): Promise<AdminDocSnapshotLike | AdminQuerySnapshotLike>;
  update(ref: AdminDocRefLike, data: Record<string, unknown>): unknown;
}

export interface AdminFirestoreLike {
  collection(name: string): AdminQueryLike & { doc(id: string): AdminDocRefLike };
  runTransaction<T>(fn: (tx: AdminTransactionLike) => Promise<T>): Promise<T>;
}

export async function recomputeListingAggregateTransactional(
  db: AdminFirestoreLike,
  listingId: string,
  nowValue: unknown
): Promise<RatingAggregate | null> {
  const listingRef = db.collection('listings').doc(listingId);
  const mrQuery = db
    .collection('marketplace_ratings')
    .where('target_type', '==', 'listing')
    .where('listing_id', '==', listingId);
  const revQuery = db.collection('reviews').where('listing_id', '==', listingId);

  return db.runTransaction(async (tx) => {
    const listingSnap = (await tx.get(listingRef)) as AdminDocSnapshotLike;
    if (!listingSnap.exists) return null;

    const [mrSnap, revSnap] = (await Promise.all([
      tx.get(mrQuery),
      tx.get(revQuery),
    ])) as [AdminQuerySnapshotLike, AdminQuerySnapshotLike];

    const agg = computeListingAggregateFromDocs(
      listingId,
      mrSnap.docs.map((d) => d.data() as MarketplaceRatingDocLike),
      revSnap.docs.map((d) => d.data() as ReviewDocLike)
    );

    const existing = listingSnap.data() ?? {};
    if (
      existing.rating_avg !== agg.rating_avg ||
      existing.rating_count !== agg.rating_count
    ) {
      tx.update(listingRef, {
        rating_avg: agg.rating_avg,
        rating_count: agg.rating_count,
        rating_updated_at: nowValue,
      });
    }
    return agg;
  });
}

export async function recomputeProviderAggregateTransactional(
  db: AdminFirestoreLike,
  providerId: string,
  nowValue: unknown
): Promise<RatingAggregate | null> {
  const userRef = db.collection('users').doc(providerId);
  const mrQuery = db
    .collection('marketplace_ratings')
    .where('target_type', '==', 'provider')
    .where('provider_id', '==', providerId);
  const revQuery = db.collection('reviews').where('provider_id', '==', providerId);

  return db.runTransaction(async (tx) => {
    const userSnap = (await tx.get(userRef)) as AdminDocSnapshotLike;
    if (!userSnap.exists) return null;

    const [mrSnap, revSnap] = (await Promise.all([
      tx.get(mrQuery),
      tx.get(revQuery),
    ])) as [AdminQuerySnapshotLike, AdminQuerySnapshotLike];

    const agg = computeProviderAggregateFromDocs(
      providerId,
      mrSnap.docs.map((d) => d.data() as MarketplaceRatingDocLike),
      revSnap.docs.map((d) => d.data() as ReviewDocLike)
    );

    const existing = userSnap.data() ?? {};
    if (
      existing.rating_avg !== agg.rating_avg ||
      existing.rating_count !== agg.rating_count
    ) {
      tx.update(userRef, {
        rating_avg: agg.rating_avg,
        rating_count: agg.rating_count,
        rating_updated_at: nowValue,
      });
    }
    return agg;
  });
}
