import { Listing, MarketplaceRating, ReviewRecord } from '../types/sila';

export interface RatingSummary {
  avg: number;
  count: number;
  sum: number;
}

export type ListingSortMode = 'top_rated' | 'highest_avg' | 'most_rated' | 'newest';

export const MARKETPLACE_PAGE_SIZE = 20;

export function applyRatingAggregateDelta(params: {
  prevAvg?: number;
  prevCount?: number;
  deltaType: 'create' | 'update' | 'delete';
  prevStars?: number;
  nextStars?: number;
}): { rating_avg: number; rating_count: number } {
  const safeCount =
    typeof params.prevCount === 'number' && Number.isFinite(params.prevCount) && params.prevCount > 0
      ? Math.round(params.prevCount)
      : 0;
  const safeAvg =
    typeof params.prevAvg === 'number' && Number.isFinite(params.prevAvg) && params.prevAvg >= 0
      ? params.prevAvg
      : 0;
  const prevSum = safeCount * safeAvg;

  if (params.deltaType === 'create') {
    const addStars = typeof params.nextStars === 'number' && Number.isFinite(params.nextStars) ? params.nextStars : 0;
    const nextCount = safeCount + 1;
    const nextAvg = nextCount > 0 ? Number(((prevSum + addStars) / nextCount).toFixed(4)) : 0;
    return { rating_avg: nextAvg, rating_count: nextCount };
  }

  if (params.deltaType === 'update') {
    const oldStars = typeof params.prevStars === 'number' && Number.isFinite(params.prevStars) ? params.prevStars : 0;
    const newStars = typeof params.nextStars === 'number' && Number.isFinite(params.nextStars) ? params.nextStars : 0;
    if (safeCount <= 0) {
      return { rating_avg: Number(newStars.toFixed(4)), rating_count: 1 };
    }
    const nextSum = Math.max(0, prevSum - oldStars + newStars);
    return { rating_avg: Number((nextSum / safeCount).toFixed(4)), rating_count: safeCount };
  }

  // delete
  const removeStars = typeof params.prevStars === 'number' && Number.isFinite(params.prevStars) ? params.prevStars : 0;
  const nextCount = Math.max(0, safeCount - 1);
  if (nextCount === 0) {
    return { rating_avg: 0, rating_count: 0 };
  }
  const nextSum = Math.max(0, prevSum - removeStars);
  return { rating_avg: Number((nextSum / nextCount).toFixed(4)), rating_count: nextCount };
}

export function resolveListingRatingSummary(
  listing: Pick<Listing, 'id' | 'rating_avg' | 'rating_count'>,
  listingMap: Map<string, RatingSummary>
): RatingSummary | undefined {
  if (
    typeof listing.rating_count === 'number' &&
    Number.isFinite(listing.rating_count) &&
    listing.rating_count > 0 &&
    typeof listing.rating_avg === 'number' &&
    Number.isFinite(listing.rating_avg)
  ) {
    return {
      avg: listing.rating_avg,
      count: listing.rating_count,
      sum: listing.rating_avg * listing.rating_count,
    };
  }
  return listingMap.get(listing.id);
}

export function resolveProviderRatingSummary(
  providerId: string,
  providerDoc: { rating_avg?: number; rating_count?: number } | null | undefined,
  providerMap: Map<string, RatingSummary>
): RatingSummary | undefined {
  if (
    providerDoc &&
    typeof providerDoc.rating_count === 'number' &&
    Number.isFinite(providerDoc.rating_count) &&
    providerDoc.rating_count > 0 &&
    typeof providerDoc.rating_avg === 'number' &&
    Number.isFinite(providerDoc.rating_avg)
  ) {
    return {
      avg: providerDoc.rating_avg,
      count: providerDoc.rating_count,
      sum: providerDoc.rating_avg * providerDoc.rating_count,
    };
  }
  return providerMap.get(providerId);
}

export function computeProviderRatingMap(
  marketplaceRatings: MarketplaceRating[],
  reviews: ReviewRecord[]
): Map<string, RatingSummary> {
  const acc = new Map<string, { sum: number; count: number }>();

  for (const r of marketplaceRatings) {
    if (r.target_type !== 'provider') continue;
    const cur = acc.get(r.provider_id) ?? { sum: 0, count: 0 };
    acc.set(r.provider_id, { sum: cur.sum + r.stars, count: cur.count + 1 });
  }

  for (const rev of reviews) {
    const avgOne = (rev.rating_teaching + rev.rating_punctuality + rev.rating_material) / 3;
    const cur = acc.get(rev.provider_id) ?? { sum: 0, count: 0 };
    acc.set(rev.provider_id, { sum: cur.sum + avgOne, count: cur.count + 1 });
  }

  const map = new Map<string, RatingSummary>();
  acc.forEach((v, k) => {
    map.set(k, { avg: v.sum / v.count, count: v.count, sum: v.sum });
  });
  return map;
}

export function computeListingRatingMap(
  marketplaceRatings: MarketplaceRating[],
  reviews: ReviewRecord[]
): Map<string, RatingSummary> {
  const acc = new Map<string, { sum: number; count: number }>();

  for (const r of marketplaceRatings) {
    if (r.target_type !== 'listing' || !r.listing_id) continue;
    const cur = acc.get(r.listing_id) ?? { sum: 0, count: 0 };
    acc.set(r.listing_id, { sum: cur.sum + r.stars, count: cur.count + 1 });
  }

  for (const rev of reviews) {
    if (!rev.listing_id) continue;
    const avgOne = (rev.rating_teaching + rev.rating_punctuality + rev.rating_material) / 3;
    const cur = acc.get(rev.listing_id) ?? { sum: 0, count: 0 };
    acc.set(rev.listing_id, { sum: cur.sum + avgOne, count: cur.count + 1 });
  }

  const map = new Map<string, RatingSummary>();
  acc.forEach((v, k) => {
    map.set(k, { avg: v.sum / v.count, count: v.count, sum: v.sum });
  });
  return map;
}

export function computeCombinedRankingScore(
  listingStat?: RatingSummary,
  providerStat?: RatingSummary
): {
  totalCount: number;
  weightedAvg: number;
  bayesScore: number;
} {
  const lCount = listingStat?.count ?? 0;
  const lSum = listingStat?.sum ?? 0;
  const pCount = providerStat?.count ?? 0;
  const pSum = providerStat?.sum ?? 0;

  const totalCount = lCount + pCount;
  if (totalCount === 0) {
    return { totalCount: 0, weightedAvg: 0, bayesScore: -1 };
  }

  const totalSum = lSum + pSum;
  const weightedAvg = totalSum / totalCount;
  // Bayesian weighted score (C = 2, prior m = 3.0) rewards both highest stars and more ratings.
  const bayesScore = (totalSum + 2 * 3.0) / (totalCount + 2);
  return { totalCount, weightedAvg, bayesScore };
}

export function sortListingsByMode(
  items: Listing[],
  listingMap: Map<string, RatingSummary>,
  _providerMap: Map<string, RatingSummary>,
  mode: ListingSortMode
): Listing[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (mode === 'newest') {
      return b.created_at.getTime() - a.created_at.getTime();
    }

    const statA = resolveListingRatingSummary(a, listingMap);
    const statB = resolveListingRatingSummary(b, listingMap);
    const countA = statA?.count ?? 0;
    const countB = statB?.count ?? 0;
    const avgA = statA?.avg ?? 0;
    const avgB = statB?.avg ?? 0;

    if (mode === 'most_rated') {
      if (countB !== countA) {
        return countB - countA;
      }
      if (Math.abs(avgB - avgA) > 0.0001) {
        return avgB - avgA;
      }
      return b.created_at.getTime() - a.created_at.getTime();
    }

    // Rated listings always appear ahead of unrated listings in top_rated & highest_avg
    const hasA = countA > 0 ? 1 : 0;
    const hasB = countB > 0 ? 1 : 0;
    if (hasB !== hasA) return hasB - hasA;

    // Align with server orderBy('rating_avg', 'desc'), orderBy('created_at', 'desc')
    if (Math.abs(avgB - avgA) > 0.0001) {
      return avgB - avgA;
    }
    if (mode === 'highest_avg' && countB !== countA) {
      return countB - countA;
    }
    return b.created_at.getTime() - a.created_at.getTime();
  });
  return copy;
}
