import { useEffect, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export interface AppLifecycleState {
  isBackgrounded: boolean;
  resumeCount: number;
  lastBackgroundedAt: number | null;
  lastResumedAt: number | null;
}

export interface VisibilityDocumentTarget {
  visibilityState: DocumentVisibilityState | string;
  addEventListener: (event: string, cb: () => void) => void;
  removeEventListener: (event: string, cb: () => void) => void;
}

export interface CreateAppLifecycleOptions {
  docTarget?: VisibilityDocumentTarget | null;
  subscribeNativeAppState?: (onActiveChange: (isActive: boolean) => void) => () => void;
  now?: () => number;
}

export function createAppLifecycleController(options?: CreateAppLifecycleOptions) {
  const now = options?.now ?? (() => Date.now());
  const docTarget = options?.docTarget;

  let docHidden = docTarget ? docTarget.visibilityState === 'hidden' : false;
  let nativeBackgrounded = false;
  let state: AppLifecycleState = {
    isBackgrounded: docHidden || nativeBackgrounded,
    resumeCount: 0,
    lastBackgroundedAt: docHidden ? now() : null,
    lastResumedAt: null,
  };

  const subscribers = new Set<(next: AppLifecycleState) => void>();

  const emit = () => {
    const snapshot = { ...state };
    subscribers.forEach((cb) => cb(snapshot));
  };

  const applyBackgroundState = (nextBackgrounded: boolean) => {
    if (nextBackgrounded === state.isBackgrounded) return;
    const timestamp = now();
    if (nextBackgrounded) {
      state = {
        ...state,
        isBackgrounded: true,
        lastBackgroundedAt: timestamp,
      };
    } else {
      state = {
        ...state,
        isBackgrounded: false,
        resumeCount: state.resumeCount + 1,
        lastResumedAt: timestamp,
      };
    }
    emit();
  };

  const setVisibilityHidden = (hidden: boolean) => {
    docHidden = Boolean(hidden);
    applyBackgroundState(docHidden || nativeBackgrounded);
  };

  const setNativeAppActive = (isActive: boolean) => {
    nativeBackgrounded = !isActive;
    // If native OS resumes the app, clear stale hidden state when DOM is not explicitly hidden
    if (isActive && (!docTarget || docTarget.visibilityState !== 'hidden')) {
      docHidden = false;
    }
    applyBackgroundState(docHidden || nativeBackgrounded);
  };

  const onVisibilityChange = () => {
    if (!docTarget) return;
    setVisibilityHidden(docTarget.visibilityState === 'hidden');
  };

  if (docTarget) {
    docTarget.addEventListener('visibilitychange', onVisibilityChange);
  }

  const unsubNative = options?.subscribeNativeAppState
    ? options.subscribeNativeAppState((isActive) => {
        setNativeAppActive(isActive);
      })
    : undefined;

  return {
    getState: (): AppLifecycleState => ({ ...state }),
    isBackgrounded: (): boolean => state.isBackgrounded,
    subscribe: (cb: (next: AppLifecycleState) => void): (() => void) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    setVisibilityHidden,
    setNativeAppActive,
    dispose: () => {
      if (docTarget) {
        docTarget.removeEventListener('visibilitychange', onVisibilityChange);
      }
      unsubNative?.();
      subscribers.clear();
    },
  };
}

export const defaultAppLifecycle = createAppLifecycleController({
  docTarget: typeof document !== 'undefined' ? document : null,
  subscribeNativeAppState: (onActiveChange) => {
    if (!Capacitor.isNativePlatform()) return () => {};
    let active = true;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!active) return;
      onActiveChange(Boolean(isActive));
    })
      .then((h) => {
        if (active) {
          handle = h;
        } else {
          void h.remove();
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (handle) {
        void handle.remove().catch(() => undefined);
      }
    };
  },
});

export function isAppCurrentlyBackgrounded(): boolean {
  return defaultAppLifecycle.isBackgrounded();
}

export function useAppLifecycleState(): AppLifecycleState {
  const [lifecycle, setLifecycle] = useState<AppLifecycleState>(() =>
    defaultAppLifecycle.getState()
  );

  useEffect(() => {
    setLifecycle(defaultAppLifecycle.getState());
    return defaultAppLifecycle.subscribe(setLifecycle);
  }, []);

  return lifecycle;
}
