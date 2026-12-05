import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { Capacitor } from '@capacitor/core';

export interface AppCheckInitContext {
  isBrowser: boolean;
  isNativePlatform: boolean;
  hostname: string;
  recaptchaEnterpriseSiteKey: string;
  debugToken?: string;
}

export type AppCheckInitPlan =
  | {
      mode: 'web_recaptcha_enterprise';
      siteKey: string;
      debugToken?: string;
    }
  | {
      mode: 'native_play_integrity';
    }
  | {
      mode: 'disabled';
      reason: 'non_browser' | 'missing_site_key' | 'local_loopback_without_debug_token';
    };

export function resolveAppCheckInitPlan(ctx: AppCheckInitContext): AppCheckInitPlan {
  if (!ctx.isBrowser) {
    return { mode: 'disabled', reason: 'non_browser' };
  }

  // Native Android installs Play Integrity via FirebaseAppCheck in MainActivity.java;
  // WebView JS SDK requests continue in monitor mode until Play Integrity custom bridging or rollout completes.
  if (ctx.isNativePlatform) {
    return { mode: 'native_play_integrity' };
  }

  const siteKey = ctx.recaptchaEnterpriseSiteKey.trim();
  const debugToken = String(ctx.debugToken || '').trim();
  if (!siteKey) {
    return { mode: 'disabled', reason: 'missing_site_key' };
  }

  const host = ctx.hostname.trim().toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLoopback && !debugToken) {
    return { mode: 'disabled', reason: 'local_loopback_without_debug_token' };
  }

  return {
    mode: 'web_recaptcha_enterprise',
    siteKey,
    ...(debugToken ? { debugToken } : {}),
  };
}

let cachedAppCheck: AppCheck | null = null;
let appCheckAttempted = false;

/**
 * Initializes Firebase App Check in MONITOR mode (no client-side or server-side enforcement).
 * Returns null safely in non-browser/test/emulator contexts or when site key is unconfigured.
 */
export function initClientAppCheck(app: FirebaseApp): AppCheck | null {
  if (appCheckAttempted) {
    return cachedAppCheck;
  }
  appCheckAttempted = true;

  const isBrowser = typeof window !== 'undefined';
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const plan = resolveAppCheckInitPlan({
    isBrowser,
    isNativePlatform: isBrowser ? Capacitor.isNativePlatform() : false,
    hostname: isBrowser ? window.location?.hostname || '' : '',
    recaptchaEnterpriseSiteKey: String(env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || ''),
    debugToken: String(env.VITE_APP_CHECK_DEBUG_TOKEN || ''),
  });

  if (plan.mode !== 'web_recaptcha_enterprise') {
    return null;
  }

  try {
    if (plan.debugToken) {
      (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        plan.debugToken;
    }
    cachedAppCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(plan.siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    return cachedAppCheck;
  } catch (err) {
    console.warn('App Check web initialization skipped in monitor mode:', err);
    return null;
  }
}
