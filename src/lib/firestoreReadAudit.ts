import {
  getDoc as rawGetDoc,
  getDocFromCache as rawGetDocFromCache,
  getDocFromServer as rawGetDocFromServer,
  getDocs as rawGetDocs,
  getDocsFromCache as rawGetDocsFromCache,
  getDocsFromServer as rawGetDocsFromServer,
  onSnapshot as rawOnSnapshot,
  runTransaction as rawRunTransaction,
} from 'firebase/firestore';
import {
  consumePendingListenerMeta,
  getDevActiveListenersReport,
  printDevActiveListenersReport,
  registerRawListenerUnsubscribe,
  setListenerRegistryScreen,
} from './listenerRegistry';

export type ReadAuditOperation =
  | 'onSnapshot:init'
  | 'onSnapshot:update'
  | 'getDocs'
  | 'getDocsFromCache'
  | 'getDocsFromServer'
  | 'getDoc'
  | 'getDocFromCache'
  | 'getDocFromServer'
  | 'tx.get';

export interface ReadAuditBucket {
  serverReads: number;
  cacheReads: number;
  docsReturned: number;
  calls: number;
  listenersOpened: number;
}

export interface ScreenReadAuditReport {
  screen: string;
  totals: ReadAuditBucket;
  byPath: Record<string, ReadAuditBucket>;
  byCaller: Record<string, ReadAuditBucket>;
}

export interface ReadAuditEvent {
  timestamp: number;
  screen: string;
  op: ReadAuditOperation;
  path: string;
  caller: string;
  docsReturned: number;
  billedReads: number;
  fromCache: boolean;
}

const IS_DEV = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
const MAX_RECENT_EVENTS = 500;

function createEmptyBucket(): ReadAuditBucket {
  return {
    serverReads: 0,
    cacheReads: 0,
    docsReturned: 0,
    calls: 0,
    listenersOpened: 0,
  };
}

function addToBucket(
  bucket: ReadAuditBucket,
  billedReads: number,
  fromCache: boolean,
  docsReturned: number,
  isListenerOpen: boolean
): void {
  bucket.calls += 1;
  bucket.docsReturned += docsReturned;
  if (isListenerOpen) {
    bucket.listenersOpened += 1;
  }
  if (fromCache) {
    bucket.cacheReads += billedReads;
  } else {
    bucket.serverReads += billedReads;
  }
}

export function extractTargetPath(target: unknown): string {
  if (!target || typeof target !== 'object') return 'unknown';
  const candidate = target as {
    path?: unknown;
    _query?: {
      collectionGroup?: string | null;
      path?: { canonicalString?: () => string };
    };
  };
  if (typeof candidate.path === 'string' && candidate.path.length > 0) {
    return candidate.path;
  }
  const qPath = candidate._query?.path?.canonicalString?.();
  if (typeof qPath === 'string' && qPath.length > 0) {
    return qPath;
  }
  if (candidate._query?.collectionGroup) {
    return `collectionGroup:${candidate._query.collectionGroup}`;
  }
  return 'unknown';
}

export function normalizeCollectionPattern(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return path;
  // Normalize document IDs at odd indices (e.g. chats/{id}/messages -> chats/*/messages)
  return parts.map((seg, idx) => (idx % 2 === 1 ? '*' : seg)).join('/');
}

function extractCallerSite(): string {
  try {
    const stack = new Error().stack;
    if (!stack) return 'unknown';
    const lines = stack.split('\n').slice(1);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.includes('firestoreReadAudit')) continue;
      // Match Vite / Chrome / Firefox stack frames
      const match =
        line.match(/(?:at\s+(?:async\s+)?([^\s(]+)\s+\()?((?:https?:\/\/[^/]+)?\/src\/[^)\s?]+)/) ||
        line.match(/([^@\s]+\/src\/[^)\s?]+)/);
      if (match) {
        const fn = match[1] ? `${match[1]} ` : '';
        const loc = (match[2] || match[1] || '').replace(/^https?:\/\/[^/]+/, '');
        return `${fn}(${loc})`.trim();
      }
      return line.replace(/^at\s+/, '').slice(0, 120);
    }
  } catch {
    // Ignore stack inspection failures
  }
  return 'unknown';
}

export function createReadAuditRegistry(options?: {
  initialScreen?: string;
  enableConsoleFlush?: boolean;
  onScreenSummary?: (report: ScreenReadAuditReport) => void;
}) {
  let activeScreen = options?.initialScreen || 'boot';
  const screenStats = new Map<string, ScreenReadAuditReport>();
  const recentEvents: ReadAuditEvent[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const enableConsoleFlush = options?.enableConsoleFlush ?? IS_DEV;

  function getOrCreateScreenReport(screen: string): ScreenReadAuditReport {
    let report = screenStats.get(screen);
    if (!report) {
      report = {
        screen,
        totals: createEmptyBucket(),
        byPath: {},
        byCaller: {},
      };
      screenStats.set(screen, report);
    }
    return report;
  }

  function printSummary(screenFilter?: string): void {
    const targets = screenFilter
      ? ([screenStats.get(screenFilter)].filter(Boolean) as ScreenReadAuditReport[])
      : Array.from(screenStats.values());

    for (const report of targets) {
      if (report.totals.calls === 0) continue;
      if (options?.onScreenSummary) {
        options.onScreenSummary(report);
        continue;
      }
      if (!IS_DEV) continue;
      const topPaths = Object.entries(report.byPath)
        .sort((a, b) => b[1].serverReads + b[1].cacheReads - (a[1].serverReads + a[1].cacheReads))
        .slice(0, 8)
        .map(([path, b]) => ({
          path,
          serverReads: b.serverReads,
          cacheReads: b.cacheReads,
          docs: b.docsReturned,
          calls: b.calls,
          listeners: b.listenersOpened,
        }));

      console.info(
        `[ReadAudit][${report.screen}] serverReads=${report.totals.serverReads} cacheReads=${report.totals.cacheReads} docs=${report.totals.docsReturned} listenersOpened=${report.totals.listenersOpened} calls=${report.totals.calls}`
      );
      if (typeof console.table === 'function' && topPaths.length > 0) {
        console.table(topPaths);
      }
    }
  }

  function scheduleConsoleFlush(): void {
    if (!enableConsoleFlush || flushTimer !== null) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      printSummary(activeScreen);
    }, 1500);
  }

  function recordEvent(params: {
    screen?: string;
    op: ReadAuditOperation;
    path: string;
    caller: string;
    docsReturned: number;
    billedReads: number;
    fromCache: boolean;
    isListenerOpen?: boolean;
  }): void {
    const targetScreen = params.screen || activeScreen;
    const report = getOrCreateScreenReport(targetScreen);
    const pattern = normalizeCollectionPattern(params.path);
    const isListenerOpen = Boolean(params.isListenerOpen);

    addToBucket(
      report.totals,
      params.billedReads,
      params.fromCache,
      params.docsReturned,
      isListenerOpen
    );

    if (!report.byPath[pattern]) {
      report.byPath[pattern] = createEmptyBucket();
    }
    addToBucket(
      report.byPath[pattern],
      params.billedReads,
      params.fromCache,
      params.docsReturned,
      isListenerOpen
    );

    const callerKey = `${params.op} @ ${params.caller}`;
    if (!report.byCaller[callerKey]) {
      report.byCaller[callerKey] = createEmptyBucket();
    }
    addToBucket(
      report.byCaller[callerKey],
      params.billedReads,
      params.fromCache,
      params.docsReturned,
      isListenerOpen
    );

    recentEvents.push({
      timestamp: Date.now(),
      screen: targetScreen,
      op: params.op,
      path: params.path,
      caller: params.caller,
      docsReturned: params.docsReturned,
      billedReads: params.billedReads,
      fromCache: params.fromCache,
    });
    if (recentEvents.length > MAX_RECENT_EVENTS) {
      recentEvents.shift();
    }

    scheduleConsoleFlush();
  }

  function setScreen(screen: string): void {
    const next = (screen || 'unknown').trim() || 'unknown';
    if (!enableConsoleFlush) {
      activeScreen = next;
      return;
    }
    if (activeScreen !== next) {
      const prevReport = screenStats.get(activeScreen);
      if (prevReport && prevReport.totals.calls > 0) {
        printSummary(activeScreen);
      }
      activeScreen = next;
      if (IS_DEV) {
        console.info(`[ReadAudit] Active screen -> ${activeScreen}`);
      }
    }
  }

  function getScreen(): string {
    return activeScreen;
  }

  function getReport(): {
    activeScreen: string;
    screens: Record<string, ScreenReadAuditReport>;
    recentEvents: ReadAuditEvent[];
  } {
    const screens: Record<string, ScreenReadAuditReport> = {};
    screenStats.forEach((value, key) => {
      screens[key] = {
        screen: value.screen,
        totals: { ...value.totals },
        byPath: { ...value.byPath },
        byCaller: { ...value.byCaller },
      };
    });
    return {
      activeScreen,
      screens,
      recentEvents: [...recentEvents],
    };
  }

  function reset(): void {
    screenStats.clear();
    recentEvents.length = 0;
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }

  return {
    recordEvent,
    setScreen,
    getScreen,
    getReport,
    reset,
    printSummary,
  };
}

const defaultRegistry = createReadAuditRegistry();

function recordReadEvent(params: {
  screen: string;
  op: ReadAuditOperation;
  path: string;
  caller: string;
  docsReturned: number;
  billedReads: number;
  fromCache: boolean;
  isListenerOpen?: boolean;
}): void {
  defaultRegistry.recordEvent(params);
}

export function setReadAuditScreen(screen: string): void {
  defaultRegistry.setScreen(screen);
  setListenerRegistryScreen(screen);
}

export function getReadAuditScreen(): string {
  return defaultRegistry.getScreen();
}

export function getReadAuditReport() {
  return defaultRegistry.getReport();
}

export function resetReadAudit(): void {
  defaultRegistry.reset();
}

export function printReadAuditSummary(screenFilter?: string): void {
  if (!IS_DEV) return;
  defaultRegistry.printSummary(screenFilter);
}

// Expose read-only inspection API on window in dev mode (no UI elements rendered).
if (IS_DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__SILA_READ_AUDIT__ = {
    getReport: getReadAuditReport,
    reset: resetReadAudit,
    printSummary: printReadAuditSummary,
    getScreen: getReadAuditScreen,
    setScreen: setReadAuditScreen,
    getActiveListenersReport: getDevActiveListenersReport,
    printActiveListenersReport: printDevActiveListenersReport,
  };
}

function isQuerySnapshotLike(snap: unknown): snap is {
  size: number;
  metadata?: { fromCache?: boolean };
  docChanges?: () => Array<{ type: string }>;
} {
  return Boolean(
    snap &&
      typeof snap === 'object' &&
      typeof (snap as { size?: unknown }).size === 'number' &&
      typeof (snap as { docChanges?: unknown }).docChanges === 'function'
  );
}

function isDocSnapshotLike(snap: unknown): snap is {
  exists: () => boolean;
  metadata?: { fromCache?: boolean };
} {
  return Boolean(
    snap &&
      typeof snap === 'object' &&
      typeof (snap as { exists?: unknown }).exists === 'function'
  );
}

export const getDoc: typeof rawGetDoc = (IS_DEV
  ? async (...args: Parameters<typeof rawGetDoc>) => {
      const targetScreen = getReadAuditScreen();
      const path = extractTargetPath(args[0]);
      const caller = extractCallerSite();
      const snap = await rawGetDoc(...args);
      const fromCache = Boolean(snap?.metadata?.fromCache);
      recordReadEvent({
        screen: targetScreen,
        op: 'getDoc',
        path,
        caller,
        docsReturned: snap.exists() ? 1 : 0,
        billedReads: 1,
        fromCache,
      });
      return snap;
    }
  : rawGetDoc) as typeof rawGetDoc;

export const getDocFromCache: typeof rawGetDocFromCache = (IS_DEV
  ? async (...args: Parameters<typeof rawGetDocFromCache>) => {
      const targetScreen = getReadAuditScreen();
      const path = extractTargetPath(args[0]);
      const caller = extractCallerSite();
      const snap = await rawGetDocFromCache(...args);
      recordReadEvent({
        screen: targetScreen,
        op: 'getDocFromCache',
        path,
        caller,
        docsReturned: snap.exists() ? 1 : 0,
        billedReads: 1,
        fromCache: true,
      });
      return snap;
    }
  : rawGetDocFromCache) as typeof rawGetDocFromCache;

export const getDocFromServer: typeof rawGetDocFromServer = (IS_DEV
  ? async (...args: Parameters<typeof rawGetDocFromServer>) => {
      const targetScreen = getReadAuditScreen();
      const path = extractTargetPath(args[0]);
      const caller = extractCallerSite();
      const snap = await rawGetDocFromServer(...args);
      recordReadEvent({
        screen: targetScreen,
        op: 'getDocFromServer',
        path,
        caller,
        docsReturned: snap.exists() ? 1 : 0,
        billedReads: 1,
        fromCache: false,
      });
      return snap;
    }
  : rawGetDocFromServer) as typeof rawGetDocFromServer;

export const getDocs: typeof rawGetDocs = (IS_DEV
  ? async (...args: Parameters<typeof rawGetDocs>) => {
      const targetScreen = getReadAuditScreen();
      const path = extractTargetPath(args[0]);
      const caller = extractCallerSite();
      const snap = await rawGetDocs(...args);
      const fromCache = Boolean(snap?.metadata?.fromCache);
      const docsReturned = snap.size;
      // Firestore charges at least 1 read even when a query returns 0 matching docs.
      const billedReads = Math.max(1, docsReturned);
      recordReadEvent({
        screen: targetScreen,
        op: 'getDocs',
        path,
        caller,
        docsReturned,
        billedReads,
        fromCache,
      });
      return snap;
    }
  : rawGetDocs) as typeof rawGetDocs;

export const getDocsFromCache: typeof rawGetDocsFromCache = (IS_DEV
  ? async (...args: Parameters<typeof rawGetDocsFromCache>) => {
      const targetScreen = getReadAuditScreen();
      const path = extractTargetPath(args[0]);
      const caller = extractCallerSite();
      const snap = await rawGetDocsFromCache(...args);
      const docsReturned = snap.size;
      const billedReads = Math.max(1, docsReturned);
      recordReadEvent({
        screen: targetScreen,
        op: 'getDocsFromCache',
        path,
        caller,
        docsReturned,
        billedReads,
        fromCache: true,
      });
      return snap;
    }
  : rawGetDocsFromCache) as typeof rawGetDocsFromCache;

export const getDocsFromServer: typeof rawGetDocsFromServer = (IS_DEV
  ? async (...args: Parameters<typeof rawGetDocsFromServer>) => {
      const targetScreen = getReadAuditScreen();
      const path = extractTargetPath(args[0]);
      const caller = extractCallerSite();
      const snap = await rawGetDocsFromServer(...args);
      const docsReturned = snap.size;
      const billedReads = Math.max(1, docsReturned);
      recordReadEvent({
        screen: targetScreen,
        op: 'getDocsFromServer',
        path,
        caller,
        docsReturned,
        billedReads,
        fromCache: false,
      });
      return snap;
    }
  : rawGetDocsFromServer) as typeof rawGetDocsFromServer;

export const onSnapshot: typeof rawOnSnapshot = ((...args: unknown[]) => {
  const pendingMeta = consumePendingListenerMeta();
  const targetScreen = pendingMeta?.screen || getReadAuditScreen();
  const path = pendingMeta?.path || extractTargetPath(args[0]);
  const normalizedPattern = normalizeCollectionPattern(path);
  const caller = IS_DEV ? pendingMeta?.caller || extractCallerSite() : pendingMeta?.caller || 'app';

  let nextArgs = args;
  if (IS_DEV) {
    let isFirstEmission = true;

    const wrapNext = (nextFn: (snap: unknown) => void) => (snap: unknown) => {
      const first = isFirstEmission;
      isFirstEmission = false;

      if (isQuerySnapshotLike(snap)) {
        const fromCache = Boolean(snap.metadata?.fromCache);
        if (first) {
          recordReadEvent({
            screen: targetScreen,
            op: 'onSnapshot:init',
            path,
            caller,
            docsReturned: snap.size,
            billedReads: Math.max(1, snap.size),
            fromCache,
            isListenerOpen: true,
          });
        } else {
          const changes = snap.docChanges ? snap.docChanges() : [];
          const changedReads = changes.filter(
            (c) => c.type === 'added' || c.type === 'modified'
          ).length;
          if (changedReads > 0 || !fromCache) {
            recordReadEvent({
              screen: getReadAuditScreen(),
              op: 'onSnapshot:update',
              path,
              caller,
              docsReturned: changedReads,
              billedReads: changedReads,
              fromCache,
            });
          }
        }
      } else if (isDocSnapshotLike(snap)) {
        const fromCache = Boolean(snap.metadata?.fromCache);
        recordReadEvent({
          screen: first ? targetScreen : getReadAuditScreen(),
          op: first ? 'onSnapshot:init' : 'onSnapshot:update',
          path,
          caller,
          docsReturned: snap.exists() ? 1 : 0,
          billedReads: 1,
          fromCache,
          isListenerOpen: first,
        });
      }

      nextFn(snap);
    };

    const devArgs = [...args];
    const handlerIndex =
      typeof devArgs[1] === 'object' &&
      devArgs[1] !== null &&
      typeof (devArgs[1] as { next?: unknown }).next !== 'function' &&
      (typeof devArgs[2] === 'function' ||
        (typeof devArgs[2] === 'object' && devArgs[2] !== null))
        ? 2
        : 1;

    const targetHandler = devArgs[handlerIndex];
    if (typeof targetHandler === 'function') {
      devArgs[handlerIndex] = wrapNext(targetHandler as (snap: unknown) => void);
    } else if (
      targetHandler &&
      typeof targetHandler === 'object' &&
      typeof (targetHandler as { next?: unknown }).next === 'function'
    ) {
      const observer = targetHandler as { next: (snap: unknown) => void };
      devArgs[handlerIndex] = {
        ...observer,
        next: wrapNext(observer.next.bind(observer)),
      };
    }
    nextArgs = devArgs;
  }

  const rawUnsub = (rawOnSnapshot as (...a: unknown[]) => () => void)(...nextArgs);
  return registerRawListenerUnsubscribe(
    {
      key: pendingMeta?.key || normalizedPattern,
      screen: targetScreen,
      path,
      caller,
      essential: pendingMeta?.essential ?? false,
    },
    rawUnsub
  );
}) as typeof rawOnSnapshot;

export const runTransaction: typeof rawRunTransaction = (IS_DEV
  ? (dbArg, updateFunction, options) => {
      const targetScreen = getReadAuditScreen();
      const caller = extractCallerSite();
      return rawRunTransaction(
        dbArg as never,
        async (tx) => {
          const wrappedTx = new Proxy(tx, {
            get(target, prop, receiver) {
              if (prop === 'get') {
                return async (docRef: Parameters<typeof tx.get>[0]) => {
                  const snap = await target.get(docRef);
                  recordReadEvent({
                    screen: targetScreen,
                    op: 'tx.get',
                    path: extractTargetPath(docRef),
                    caller,
                    docsReturned: snap.exists() ? 1 : 0,
                    billedReads: 1,
                    fromCache: Boolean(snap?.metadata?.fromCache),
                  });
                  return snap;
                };
              }
              const value = Reflect.get(target, prop, receiver);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          });
          return updateFunction(wrappedTx as never);
        },
        options
      );
    }
  : rawRunTransaction) as typeof rawRunTransaction;
