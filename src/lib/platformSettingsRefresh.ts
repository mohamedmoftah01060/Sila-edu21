export const PLATFORM_SETTINGS_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
export const PLATFORM_SETTINGS_TTL_MS = 60 * 1000; // 60 seconds short TTL cache

export type PlatformSettingDocKey =
  | 'subscriptions'
  | 'app_release'
  | 'contact_links'
  | 'feature_flags'
  | 'remote_variables';

export interface PlatformSettingsRefreshSummary {
  skippedByTtl: boolean;
  deduped: boolean;
  succeededKeys: PlatformSettingDocKey[];
  failedKeys: PlatformSettingDocKey[];
}

export interface PlatformSettingsRefreshControllerOptions<TMap extends Record<PlatformSettingDocKey, unknown>> {
  keys: readonly PlatformSettingDocKey[];
  fetchDoc: <K extends PlatformSettingDocKey>(key: K) => Promise<TMap[K]>;
  onValue: <K extends PlatformSettingDocKey>(key: K, value: TMap[K]) => void;
  onError?: (key: PlatformSettingDocKey, err: unknown) => void;
  ttlMs?: number;
  now?: () => number;
}

/**
 * Coordinates bounded one-time reads for platform_settings/* documents with:
 * - Short TTL caching so rapid resume/focus switches do not spam Firestore
 * - Single-flight deduplication across overlapping triggers
 * - Strict preservation of the last known good value if any refresh attempt fails
 */
export function createPlatformSettingsRefreshController<
  TMap extends Record<PlatformSettingDocKey, unknown>,
>(options: PlatformSettingsRefreshControllerOptions<TMap>) {
  const ttlMs = options.ttlMs ?? PLATFORM_SETTINGS_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const lastGoodValues: Partial<TMap> = {};
  let lastSuccessAtMs: number | null = null;
  let inFlight: Promise<PlatformSettingsRefreshSummary> | null = null;
  let disposed = false;

  const emitCachedValues = () => {
    for (const key of options.keys) {
      if (key in lastGoodValues && lastGoodValues[key] !== undefined) {
        options.onValue(key, lastGoodValues[key] as TMap[typeof key]);
      }
    }
  };

  const refresh = async (opts?: { force?: boolean }): Promise<PlatformSettingsRefreshSummary> => {
    if (disposed) {
      return { skippedByTtl: true, deduped: false, succeededKeys: [], failedKeys: [] };
    }

    const force = Boolean(opts?.force);
    const currentNow = now();

    if (!force && lastSuccessAtMs !== null && currentNow - lastSuccessAtMs < ttlMs) {
      emitCachedValues();
      return {
        skippedByTtl: true,
        deduped: false,
        succeededKeys: [],
        failedKeys: [],
      };
    }

    if (inFlight) {
      const result = await inFlight;
      return { ...result, deduped: true };
    }

    const run = async (): Promise<PlatformSettingsRefreshSummary> => {
      const succeededKeys: PlatformSettingDocKey[] = [];
      const failedKeys: PlatformSettingDocKey[] = [];

      await Promise.all(
        options.keys.map(async (key) => {
          try {
            const value = await options.fetchDoc(key);
            if (disposed) return;
            lastGoodValues[key] = value;
            succeededKeys.push(key);
            options.onValue(key, value);
          } catch (err) {
            failedKeys.push(key);
            options.onError?.(key, err);
            // Intentionally keep lastGoodValues[key] intact on failure
            if (!disposed && key in lastGoodValues && lastGoodValues[key] !== undefined) {
              options.onValue(key, lastGoodValues[key] as TMap[typeof key]);
            }
          }
        })
      );

      if (!disposed && succeededKeys.length > 0) {
        lastSuccessAtMs = now();
      }

      return {
        skippedByTtl: false,
        deduped: false,
        succeededKeys,
        failedKeys,
      };
    };

    inFlight = run().finally(() => {
      inFlight = null;
    });

    return inFlight;
  };

  const startAutoRefresh = (opts?: {
    intervalMs?: number;
    setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
    docTarget?: {
      visibilityState?: DocumentVisibilityState;
      addEventListener: (event: string, cb: () => void) => void;
      removeEventListener: (event: string, cb: () => void) => void;
    };
    winTarget?: {
      addEventListener: (event: string, cb: () => void) => void;
      removeEventListener: (event: string, cb: () => void) => void;
    };
    subscribeNativeResume?: (onResume: () => void) => () => void;
  }): (() => void) => {
    const intervalMs = opts?.intervalMs ?? PLATFORM_SETTINGS_REFRESH_INTERVAL_MS;
    const setIntervalFn = opts?.setIntervalFn ?? globalThis.setInterval;
    const clearIntervalFn = opts?.clearIntervalFn ?? globalThis.clearInterval;

    void refresh();

    const intervalId = setIntervalFn(() => {
      void refresh();
    }, intervalMs);

    const onVisibilityChange = () => {
      if (opts?.docTarget?.visibilityState && opts.docTarget.visibilityState !== 'visible') {
        return;
      }
      void refresh();
    };

    const onFocus = () => {
      void refresh();
    };

    opts?.docTarget?.addEventListener('visibilitychange', onVisibilityChange);
    opts?.winTarget?.addEventListener('focus', onFocus);
    const unsubNative = opts?.subscribeNativeResume?.(() => {
      void refresh();
    });

    return () => {
      disposed = true;
      clearIntervalFn(intervalId);
      opts?.docTarget?.removeEventListener('visibilitychange', onVisibilityChange);
      opts?.winTarget?.removeEventListener('focus', onFocus);
      unsubNative?.();
    };
  };

  return {
    refresh,
    startAutoRefresh,
    getLastGoodValue: <K extends PlatformSettingDocKey>(key: K): TMap[K] | undefined =>
      lastGoodValues[key],
    getLastSuccessAtMs: () => lastSuccessAtMs,
    dispose: () => {
      disposed = true;
    },
  };
}
