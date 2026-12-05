export const PUBLIC_USER_PROFILE_CACHE_TTL_MS = 60_000;
export const PROVIDER_LISTINGS_CACHE_TTL_MS = 60_000;
export const DEFAULT_TTL_MAX_ENTRIES = 250;

export interface TtlCacheEntry<T> {
  value: T;
  fetchedAt: number;
  expired: boolean;
}

export interface TtlMemoryCache<T> {
  readonly ttlMs: number;
  get: (key: string) => TtlCacheEntry<T> | null;
  getFresh: (key: string) => T | null;
  set: (key: string, value: T, fetchedAt?: number) => void;
  delete: (key: string) => void;
  clear: () => void;
  size: () => number;
}

export function createTtlMemoryCache<T>(options?: {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
}): TtlMemoryCache<T> {
  const ttlMs = Math.max(0, options?.ttlMs ?? PUBLIC_USER_PROFILE_CACHE_TTL_MS);
  const maxEntries = Math.max(1, options?.maxEntries ?? DEFAULT_TTL_MAX_ENTRIES);
  const now = options?.now ?? (() => Date.now());
  const store = new Map<string, { value: T; fetchedAt: number }>();

  return {
    ttlMs,
    get(key: string): TtlCacheEntry<T> | null {
      const entry = store.get(key);
      if (!entry) return null;
      const expired = now() - entry.fetchedAt >= ttlMs;
      return {
        value: entry.value,
        fetchedAt: entry.fetchedAt,
        expired,
      };
    },
    getFresh(key: string): T | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (now() - entry.fetchedAt >= ttlMs) return null;
      return entry.value;
    },
    set(key: string, value: T, fetchedAt?: number): void {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, {
        value,
        fetchedAt: fetchedAt ?? now(),
      });
    },
    delete(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    size(): number {
      return store.size;
    },
  };
}

export type CacheFirstSource = 'memory' | 'cache' | 'server' | 'stale';

export interface CacheFirstReadResult<T> {
  value: T;
  source: CacheFirstSource;
}

export interface DocSnapLike<TData = Record<string, unknown>> {
  id: string;
  exists: () => boolean;
  data: () => TData | undefined;
}

export interface QuerySnapLike<TDoc = unknown> {
  empty?: boolean;
  docs: TDoc[];
}

export async function readDocCacheFirst<
  TValue,
  TSnap extends DocSnapLike<unknown> = DocSnapLike<Record<string, unknown>>,
>(params: {
  key: string;
  memCache: TtlMemoryCache<TValue>;
  getFromCache: () => Promise<TSnap>;
  getFromServer: () => Promise<TSnap>;
  mapSnap: (snap: TSnap) => TValue;
  bypassCache?: boolean;
  now?: () => number;
}): Promise<CacheFirstReadResult<TValue>> {
  const now = params.now ?? (() => Date.now());
  const existing = params.memCache.get(params.key);

  if (!params.bypassCache && existing && !existing.expired) {
    return { value: existing.value, source: 'memory' };
  }

  let cacheAttempted = false;
  if (!params.bypassCache && !existing) {
    cacheAttempted = true;
    try {
      const cachedSnap = await params.getFromCache();
      if (cachedSnap && cachedSnap.exists()) {
        const mapped = params.mapSnap(cachedSnap);
        params.memCache.set(params.key, mapped, now());
        return { value: mapped, source: 'cache' };
      }
    } catch {
      // Cache miss (unavailable/not-found) -> fall back to server below.
    }
  }

  try {
    const serverSnap = await params.getFromServer();
    const mapped = params.mapSnap(serverSnap);
    params.memCache.set(params.key, mapped, now());
    return { value: mapped, source: 'server' };
  } catch (serverError) {
    if (existing) {
      return { value: existing.value, source: 'stale' };
    }
    if (!cacheAttempted) {
      try {
        const cachedSnap = await params.getFromCache();
        if (cachedSnap && cachedSnap.exists()) {
          const mapped = params.mapSnap(cachedSnap);
          params.memCache.set(params.key, mapped, now());
          return { value: mapped, source: 'stale' };
        }
      } catch {
        // Ignore secondary cache miss and surface original server error.
      }
    }
    throw serverError;
  }
}

export async function readQueryCacheFirst<
  TValue,
  TSnap extends QuerySnapLike<unknown> = QuerySnapLike<unknown>,
>(params: {
  key: string;
  memCache: TtlMemoryCache<TValue>;
  getFromCache: () => Promise<TSnap>;
  getFromServer: () => Promise<TSnap>;
  mapSnap: (snap: TSnap) => TValue;
  isCacheSnapUsable?: (snap: TSnap) => boolean;
  bypassCache?: boolean;
  now?: () => number;
}): Promise<CacheFirstReadResult<TValue>> {
  const now = params.now ?? (() => Date.now());
  const isUsable =
    params.isCacheSnapUsable ??
    ((snap: TSnap) => Array.isArray(snap.docs) && snap.docs.length > 0 && snap.empty !== true);
  const existing = params.memCache.get(params.key);

  if (!params.bypassCache && existing && !existing.expired) {
    return { value: existing.value, source: 'memory' };
  }

  let cacheAttempted = false;
  if (!params.bypassCache && !existing) {
    cacheAttempted = true;
    try {
      const cachedSnap = await params.getFromCache();
      if (cachedSnap && isUsable(cachedSnap)) {
        const mapped = params.mapSnap(cachedSnap);
        params.memCache.set(params.key, mapped, now());
        return { value: mapped, source: 'cache' };
      }
    } catch {
      // Cache miss -> fall back to server below.
    }
  }

  try {
    const serverSnap = await params.getFromServer();
    const mapped = params.mapSnap(serverSnap);
    params.memCache.set(params.key, mapped, now());
    return { value: mapped, source: 'server' };
  } catch (serverError) {
    if (existing) {
      return { value: existing.value, source: 'stale' };
    }
    if (!cacheAttempted) {
      try {
        const cachedSnap = await params.getFromCache();
        if (cachedSnap && isUsable(cachedSnap)) {
          const mapped = params.mapSnap(cachedSnap);
          params.memCache.set(params.key, mapped, now());
          return { value: mapped, source: 'stale' };
        }
      } catch {
        // Ignore secondary cache miss and surface original server error.
      }
    }
    throw serverError;
  }
}
