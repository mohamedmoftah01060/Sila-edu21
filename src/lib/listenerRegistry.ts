export type ListenerCategory = 'essential' | 'non_essential';

export interface ListenerRegistrationMeta {
  key: string;
  screen?: string;
  path?: string;
  caller?: string;
  essential?: boolean;
}

export interface ActiveListenerEntry {
  id: string;
  key: string;
  screen: string;
  path: string;
  caller: string;
  essential: boolean;
  category: ListenerCategory;
  createdAt: number;
}

export interface ScreenListenerStats {
  total: number;
  essential: number;
  nonEssential: number;
  keys: string[];
}

export interface ActiveListenersReport {
  totalActive: number;
  essentialCount: number;
  nonEssentialCount: number;
  currentScreen: string;
  byScreen: Record<string, ScreenListenerStats>;
  listeners: ActiveListenerEntry[];
}

interface PendingMetadataToken extends ListenerRegistrationMeta {
  _consumed: boolean;
}

const IS_DEV = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);

export function createListenerRegistry(options?: {
  initialScreen?: string;
  isDev?: boolean;
  now?: () => number;
}) {
  let currentScreen = (options?.initialScreen || 'boot').trim() || 'boot';
  const isDevMode = options?.isDev ?? IS_DEV;
  const now = options?.now ?? (() => Date.now());
  let nextSeq = 1;
  const activeListeners = new Map<string, ActiveListenerEntry>();
  const pendingMetaStack: PendingMetadataToken[] = [];

  function setScreen(screen: string): void {
    const clean = (screen || 'unknown').trim() || 'unknown';
    currentScreen = clean;
  }

  function getScreen(): string {
    return currentScreen;
  }

  function register(
    meta: ListenerRegistrationMeta,
    rawUnsubscribe: () => void
  ): () => void {
    const id = `lst_${nextSeq++}`;
    const essential = Boolean(meta.essential);
    const entry: ActiveListenerEntry = {
      id,
      key: (meta.key || meta.path || 'unknown').trim() || 'unknown',
      screen: (meta.screen || currentScreen).trim() || currentScreen,
      path: (meta.path || meta.key || 'unknown').trim() || 'unknown',
      caller: (meta.caller || 'unknown').trim() || 'unknown',
      essential,
      category: essential ? 'essential' : 'non_essential',
      createdAt: now(),
    };
    activeListeners.set(id, entry);

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      activeListeners.delete(id);
      rawUnsubscribe();
    };
  }

  function registerManaged(
    meta: ListenerRegistrationMeta,
    subscribeFn: () => () => void
  ): () => void {
    const token: PendingMetadataToken = {
      ...meta,
      _consumed: false,
    };
    pendingMetaStack.push(token);
    let rawUnsub: () => void;
    try {
      rawUnsub = subscribeFn();
    } finally {
      const idx = pendingMetaStack.lastIndexOf(token);
      if (idx !== -1) {
        pendingMetaStack.splice(idx, 1);
      }
    }

    if (token._consumed) {
      return rawUnsub;
    }
    return register(meta, rawUnsub);
  }

  function consumePendingMetadata(): ListenerRegistrationMeta | null {
    const top = pendingMetaStack[pendingMetaStack.length - 1];
    if (!top || top._consumed) return null;
    top._consumed = true;
    return {
      key: top.key,
      screen: top.screen,
      path: top.path,
      caller: top.caller,
      essential: top.essential,
    };
  }

  function getActiveListeners(filter?: {
    screen?: string;
    essential?: boolean;
  }): ActiveListenerEntry[] {
    const items = Array.from(activeListeners.values());
    return items.filter((item) => {
      if (filter?.screen !== undefined && item.screen !== filter.screen) {
        return false;
      }
      if (filter?.essential !== undefined && item.essential !== filter.essential) {
        return false;
      }
      return true;
    });
  }

  function getActiveCount(filter?: {
    screen?: string;
    essential?: boolean;
  }): number {
    if (!filter) return activeListeners.size;
    return getActiveListeners(filter).length;
  }

  function getReport(): ActiveListenersReport {
    const listeners = Array.from(activeListeners.values()).map((item) => ({ ...item }));
    const byScreen: Record<string, ScreenListenerStats> = {};
    let essentialCount = 0;
    let nonEssentialCount = 0;

    for (const item of listeners) {
      if (item.essential) {
        essentialCount += 1;
      } else {
        nonEssentialCount += 1;
      }
      if (!byScreen[item.screen]) {
        byScreen[item.screen] = {
          total: 0,
          essential: 0,
          nonEssential: 0,
          keys: [],
        };
      }
      const bucket = byScreen[item.screen];
      bucket.total += 1;
      if (item.essential) {
        bucket.essential += 1;
      } else {
        bucket.nonEssential += 1;
      }
      bucket.keys.push(item.key);
    }

    return {
      totalActive: listeners.length,
      essentialCount,
      nonEssentialCount,
      currentScreen,
      byScreen,
      listeners,
    };
  }

  function getDevReport(): ActiveListenersReport | null {
    if (!isDevMode) return null;
    return getReport();
  }

  function printDevReport(screenFilter?: string): ActiveListenersReport | null {
    if (!isDevMode) return null;
    const report = getReport();
    const rows = Object.entries(report.byScreen)
      .filter(([screen]) => !screenFilter || screen === screenFilter)
      .map(([screen, stats]) => ({
        screen,
        total: stats.total,
        essential: stats.essential,
        nonEssential: stats.nonEssential,
        listeners: stats.keys.join(', '),
      }));

    console.info(
      `[ListenerRegistry] active=${report.totalActive} essential=${report.essentialCount} nonEssential=${report.nonEssentialCount} currentScreen=${report.currentScreen}`
    );
    if (typeof console.table === 'function' && rows.length > 0) {
      console.table(rows);
    }
    return report;
  }

  function reset(): void {
    activeListeners.clear();
    pendingMetaStack.length = 0;
    nextSeq = 1;
  }

  return {
    setScreen,
    getScreen,
    register,
    registerManaged,
    consumePendingMetadata,
    getActiveListeners,
    getActiveCount,
    getReport,
    getDevReport,
    printDevReport,
    reset,
  };
}

export const defaultListenerRegistry = createListenerRegistry({
  initialScreen: 'boot',
  isDev: IS_DEV,
});

export function setListenerRegistryScreen(screen: string): void {
  defaultListenerRegistry.setScreen(screen);
}

export function getListenerRegistryScreen(): string {
  return defaultListenerRegistry.getScreen();
}

export function registerListener(
  meta: ListenerRegistrationMeta,
  subscribeFn: () => () => void
): () => void {
  return defaultListenerRegistry.registerManaged(meta, subscribeFn);
}

export function registerRawListenerUnsubscribe(
  meta: ListenerRegistrationMeta,
  unsubscribe: () => void
): () => void {
  return defaultListenerRegistry.register(meta, unsubscribe);
}

export function consumePendingListenerMeta(): ListenerRegistrationMeta | null {
  return defaultListenerRegistry.consumePendingMetadata();
}

export function getActiveListenersCount(filter?: {
  screen?: string;
  essential?: boolean;
}): number {
  return defaultListenerRegistry.getActiveCount(filter);
}

export function getDevActiveListenersReport(): ActiveListenersReport | null {
  return defaultListenerRegistry.getDevReport();
}

export function printDevActiveListenersReport(
  screenFilter?: string
): ActiveListenersReport | null {
  return defaultListenerRegistry.printDevReport(screenFilter);
}

if (IS_DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__SILA_LISTENER_REGISTRY__ = {
    getReport: getDevActiveListenersReport,
    printReport: printDevActiveListenersReport,
    getActiveListeners: () => defaultListenerRegistry.getActiveListeners(),
    getActiveCount: getActiveListenersCount,
    getScreen: getListenerRegistryScreen,
  };
}
