import { normalizeTeachingLanguageKey } from './teachingLanguages.ts';
import { MARKETPLACE_PAGE_SIZE, type ListingSortMode } from './ratings.ts';
import type { Listing, ListingSector, ListingType } from '../types/sila.ts';

export interface MarketplaceFilterState {
  typeFilter: 'all' | ListingType;
  sectorFilter: 'all' | ListingSector;
  languageFilter: string;
  sortBy: ListingSortMode;
}

export const DEFAULT_MARKETPLACE_FILTERS: MarketplaceFilterState = {
  typeFilter: 'all',
  sectorFilter: 'all',
  languageFilter: 'all',
  sortBy: 'top_rated',
};

export type ListingQueryPhase = 'rated' | 'newest';

export interface MarketplaceWhereClause {
  field: 'status' | 'listing_type' | 'sector' | 'teaching_languages';
  op: '==' | 'array-contains';
  value: string;
}

export interface MarketplaceOrderByClause {
  field: 'rating_avg' | 'rating_count' | 'created_at';
  direction: 'desc' | 'asc';
}

export interface MarketplaceListingQueryPlan {
  isAdminView: boolean;
  phase: ListingQueryPhase;
  whereClauses: MarketplaceWhereClause[];
  orderByClauses: MarketplaceOrderByClause[];
  limitCount: number;
}

export function normalizeMarketplaceFilterState(
  filters?: Partial<MarketplaceFilterState>
): MarketplaceFilterState {
  const typeFilter: 'all' | ListingType =
    filters?.typeFilter === 'offer' || filters?.typeFilter === 'request'
      ? filters.typeFilter
      : 'all';
  const sectorFilter: 'all' | ListingSector =
    filters?.sectorFilter === 'academic' ||
    filters?.sectorFilter === 'vocational' ||
    filters?.sectorFilter === 'soft_skills'
      ? filters.sectorFilter
      : 'all';
  const rawLang = String(filters?.languageFilter || 'all').trim();
  const normalizedLang =
    !rawLang || rawLang === 'all' ? 'all' : normalizeTeachingLanguageKey(rawLang) || 'all';
  const sortBy: ListingSortMode =
    filters?.sortBy === 'highest_avg' ||
    filters?.sortBy === 'most_rated' ||
    filters?.sortBy === 'newest'
      ? filters.sortBy
      : 'top_rated';

  return {
    typeFilter,
    sectorFilter,
    languageFilter: normalizedLang,
    sortBy,
  };
}

export function buildMarketplaceQuerySignature(
  filters: MarketplaceFilterState,
  isAdminView = false
): string {
  const norm = normalizeMarketplaceFilterState(filters);
  return `${isAdminView ? 'admin' : 'pub'}|${norm.typeFilter}|${norm.sectorFilter}|${norm.languageFilter}|${norm.sortBy}`;
}

export function buildMarketplaceListingQueryPlan(
  rawFilters: Partial<MarketplaceFilterState> = DEFAULT_MARKETPLACE_FILTERS,
  options?: {
    isAdminView?: boolean;
    phase?: ListingQueryPhase;
    pageSize?: number;
  }
): MarketplaceListingQueryPlan {
  const isAdminView = Boolean(options?.isAdminView);
  const limitCount = Math.max(1, Math.min(50, options?.pageSize ?? MARKETPLACE_PAGE_SIZE));

  if (isAdminView) {
    return {
      isAdminView: true,
      phase: 'newest',
      whereClauses: [],
      orderByClauses: [{ field: 'created_at', direction: 'desc' }],
      limitCount,
    };
  }

  const filters = normalizeMarketplaceFilterState(rawFilters);
  const whereClauses: MarketplaceWhereClause[] = [
    { field: 'status', op: '==', value: 'active' },
  ];

  if (filters.typeFilter !== 'all') {
    whereClauses.push({ field: 'listing_type', op: '==', value: filters.typeFilter });
  }
  if (filters.sectorFilter !== 'all') {
    whereClauses.push({ field: 'sector', op: '==', value: filters.sectorFilter });
  }
  if (filters.languageFilter !== 'all') {
    whereClauses.push({
      field: 'teaching_languages',
      op: 'array-contains',
      value: filters.languageFilter,
    });
  }

  const resolvedPhase: ListingQueryPhase =
    filters.sortBy === 'newest' ? 'newest' : options?.phase ?? 'rated';

  let orderByClauses: MarketplaceOrderByClause[];
  if (resolvedPhase === 'newest' || filters.sortBy === 'newest') {
    orderByClauses = [{ field: 'created_at', direction: 'desc' }];
  } else if (filters.sortBy === 'most_rated') {
    orderByClauses = [
      { field: 'rating_count', direction: 'desc' },
      { field: 'created_at', direction: 'desc' },
    ];
  } else {
    // Both 'top_rated' and 'highest_avg' sort on the server by stored rating_avg
    orderByClauses = [
      { field: 'rating_avg', direction: 'desc' },
      { field: 'created_at', direction: 'desc' },
    ];
  }

  return {
    isAdminView: false,
    phase: resolvedPhase,
    whereClauses,
    orderByClauses,
    limitCount,
  };
}

export function mergeListingPagesDeduplicated(
  existing: Listing[],
  incoming: Listing[]
): Listing[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Pure Firestore-semantics query evaluator for deterministic unit testing
 * of bounded pagination, composite filter clauses, and rating_avg exclusion
 * on unbackfilled documents.
 */
export function executeListingQueryPlanInMemory(
  catalog: Listing[],
  plan: MarketplaceListingQueryPlan,
  cursorOffset = 0
): {
  items: Listing[];
  hasMore: boolean;
  nextCursorOffset: number;
} {
  const filtered = catalog.filter((item) => {
    for (const clause of plan.whereClauses) {
      if (clause.field === 'status' && item.status !== clause.value) return false;
      if (clause.field === 'listing_type' && item.listing_type !== clause.value) return false;
      if (clause.field === 'sector' && item.sector !== clause.value) return false;
      if (clause.field === 'teaching_languages') {
        const langs = Array.isArray(item.teaching_languages) ? item.teaching_languages : [];
        if (!langs.includes(clause.value)) return false;
      }
    }

    // Firestore orderBy(field) excludes documents that do not contain that field
    for (const order of plan.orderByClauses) {
      if (order.field === 'rating_avg') {
        if (typeof item.rating_avg !== 'number' || !Number.isFinite(item.rating_avg)) return false;
      } else if (order.field === 'rating_count') {
        if (typeof item.rating_count !== 'number' || !Number.isFinite(item.rating_count)) return false;
      }
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    for (const order of plan.orderByClauses) {
      let diff = 0;
      if (order.field === 'rating_avg') {
        diff = (a.rating_avg ?? 0) - (b.rating_avg ?? 0);
      } else if (order.field === 'rating_count') {
        diff = (a.rating_count ?? 0) - (b.rating_count ?? 0);
      } else {
        diff = a.created_at.getTime() - b.created_at.getTime();
      }
      if (diff !== 0) {
        return order.direction === 'desc' ? -diff : diff;
      }
    }
    return a.id.localeCompare(b.id);
  });

  const slice = sorted.slice(cursorOffset, cursorOffset + plan.limitCount);
  const nextCursorOffset = cursorOffset + slice.length;
  return {
    items: slice,
    hasMore: slice.length >= plan.limitCount && nextCursorOffset < sorted.length,
    nextCursorOffset,
  };
}
