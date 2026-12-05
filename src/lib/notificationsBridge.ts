import { useEffect, useState } from 'react';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { User } from 'firebase/auth';
import { getMessaging, getToken, isSupported as isMessagingSupported } from 'firebase/messaging';
import { app, firebaseConfig } from './firebase';
import { getTranslation } from '../i18n/translations';
import { normalizeAppLanguage } from './languages';
import { saveNotificationDeviceState } from '../services/silaData';
import { AppNotification, NotificationType } from '../types/sila';
import {
  AllPermissionsStatus,
  DEFAULT_LISTING_ALERT_PREFS,
  ListingAlertPreferences,
  normalizeNotificationSection,
  NotificationPermState,
  NotificationSystemStatus,
  sanitizeFcmToken,
  shouldDeliverPhoneAlertForType,
} from './notificationPolicy';

export type {
  AllPermissionsStatus,
  ListingAlertPreferences,
  NotificationPermState,
  NotificationSystemStatus,
};
export { DEFAULT_LISTING_ALERT_PREFS };

export const NOTIF_STATUS_EVENT = 'sila:notif-status-changed';
const ALERT_PREFS_STORAGE_KEY = 'sila_phone_alert_prefs_v1';
const PHONE_NOTIFIED_KEY_PREFIX = 'sila_phone_notified_v1_';

export interface NotificationTapPayload {
  section: AppNotification['target_section'];
  relatedId?: string;
  type?: AppNotification['type'];
}

interface NativeAllPermissionsResult {
  supported: boolean;
  platform: 'android';
  permission: NotificationPermState;
  sdkInt: number;
  notifications: NotificationPermState;
  camera: NotificationPermState;
  microphone: NotificationPermState;
  media: NotificationPermState;
  allCoreGranted: boolean;
  initialPromptCompleted: boolean;
}

interface SilaNotificationsPluginInterface {
  checkStatus(): Promise<{
    supported: boolean;
    platform: 'android';
    permission: NotificationPermState;
    sdkInt: number;
  }>;
  checkAllPermissionsStatus(): Promise<NativeAllPermissionsResult>;
  requestAllRequiredPermissions(): Promise<NativeAllPermissionsResult>;
  markInitialPermissionsPrompted(): Promise<NativeAllPermissionsResult>;
  requestNotificationPermission(): Promise<{
    supported: boolean;
    platform: 'android';
    permission: NotificationPermState;
    sdkInt: number;
  }>;
  showLocalNotification(options: {
    id?: string;
    title: string;
    body: string;
    section?: string;
    relatedId?: string;
    type?: string;
  }): Promise<void>;
  saveBackgroundSession(options: {
    uid: string;
    refreshToken: string;
    apiKey: string;
    projectId: string;
    databaseId?: string;
    lang?: string;
  }): Promise<void>;
  clearBackgroundSession(): Promise<void>;
  markSeenIds(options: { ids: string[] }): Promise<void>;
  syncNow(): Promise<void>;
  getFcmToken(): Promise<{ token?: string }>;
  openNotificationSettings(): Promise<void>;
  openAppPermissionsSettings(): Promise<void>;
  getPendingTapNavigation(): Promise<{
    hasNavigation: boolean;
    section?: string;
    relatedId?: string;
    type?: string;
  }>;
  addListener(
    eventName: 'notificationTapped',
    listenerFunc: (data: { section?: string; relatedId?: string; type?: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'fcmTokenReceived',
    listenerFunc: (data: { token?: string }) => void
  ): Promise<PluginListenerHandle>;
}

const SilaNotifications =
  registerPlugin<SilaNotificationsPluginInterface>('SilaNotifications');

const DEVICE_ID_STORAGE_KEY = 'sila_notification_device_id';
const SW_SYNC_TAG = 'sila-notifications-sync';

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let cachedRegistration: ServiceWorkerRegistration | null = null;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    installListeners.forEach((cb) => cb());
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installListeners.forEach((cb) => cb());
  });
}

export function usePWAInstallPrompt() {
  const [canInstall, setCanInstall] = useState<boolean>(() => Boolean(deferredInstallPrompt));

  useEffect(() => {
    const sync = () => setCanInstall(Boolean(deferredInstallPrompt));
    installListeners.add(sync);
    sync();
    return () => {
      installListeners.delete(sync);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferredInstallPrompt) return false;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installListeners.forEach((cb) => cb());
      return choice.outcome === 'accepted';
    } catch {
      return false;
    }
  };

  return { canInstall, promptInstall };
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function getListingAlertPreferences(): ListingAlertPreferences {
  try {
    const raw = localStorage.getItem(ALERT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LISTING_ALERT_PREFS };
    const parsed = JSON.parse(raw) as Partial<ListingAlertPreferences>;
    return {
      comments: parsed.comments !== false,
      chats: parsed.chats !== false,
      enrollments: parsed.enrollments !== false,
      classReminders: parsed.classReminders !== false,
      listingUpdates: parsed.listingUpdates !== false,
    };
  } catch {
    return { ...DEFAULT_LISTING_ALERT_PREFS };
  }
}

export function setListingAlertPreferences(next: ListingAlertPreferences): void {
  try {
    localStorage.setItem(ALERT_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore restricted storage contexts
  }
  void postMessageToServiceWorker({
    type: 'SYNC_ALERT_PREFS',
    prefs: next,
  });
}

export function shouldDispatchPhoneAlertForType(type: NotificationType): boolean {
  return shouldDeliverPhoneAlertForType(type, getListingAlertPreferences());
}

export function getPhoneNotifiedState(uid: string): { initialized: boolean; ids: Set<string> } {
  if (!uid) return { initialized: false, ids: new Set() };
  try {
    const raw = localStorage.getItem(`${PHONE_NOTIFIED_KEY_PREFIX}${uid}`);
    if (!raw) return { initialized: false, ids: new Set() };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { initialized: false, ids: new Set() };
    return { initialized: true, ids: new Set(parsed.map(String)) };
  } catch {
    return { initialized: false, ids: new Set() };
  }
}

export function markPhoneNotifiedIds(uid: string, ids: string[]): void {
  if (!uid) return;
  try {
    const existing = getPhoneNotifiedState(uid).ids;
    ids.forEach((id) => {
      if (id) existing.add(id);
    });
    const merged = Array.from(existing).slice(-250);
    localStorage.setItem(`${PHONE_NOTIFIED_KEY_PREFIX}${uid}`, JSON.stringify(merged));
  } catch {
    // Ignore storage failures
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export async function registerServiceWorkerAndSync(): Promise<ServiceWorkerRegistration | null> {
  if (Capacitor.isNativePlatform()) return null;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;

  if (!swRegistrationPromise) {
    swRegistrationPromise = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        cachedRegistration = reg;
        try {
          const ready = await navigator.serviceWorker.ready;
          cachedRegistration = ready;
        } catch {
          // Keep initial registration
        }
        return cachedRegistration;
      } catch {
        return null;
      }
    })();
  }

  const reg = await swRegistrationPromise;
  if (!reg) return null;

  if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
    await registerBackgroundSyncTasks(reg);
  }

  return reg;
}

async function registerBackgroundSyncTasks(reg: ServiceWorkerRegistration): Promise<boolean> {
  let registered = false;
  const extendedReg = reg as ServiceWorkerRegistration & {
    periodicSync?: {
      register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
    };
    sync?: {
      register: (tag: string) => Promise<void>;
    };
  };

  if (extendedReg.periodicSync) {
    try {
      await extendedReg.periodicSync.register(SW_SYNC_TAG, {
        minInterval: 15 * 60 * 1000,
      });
      registered = true;
    } catch {
      // Browser may require PWA installation or site engagement for periodicSync
    }
  }

  if (extendedReg.sync) {
    try {
      await extendedReg.sync.register(SW_SYNC_TAG);
      registered = true;
    } catch {
      // Background Sync may be restricted in some browsers
    }
  }

  return registered;
}

async function postMessageToServiceWorker(message: Record<string, unknown>): Promise<void> {
  if (Capacitor.isNativePlatform()) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = cachedRegistration || (await registerServiceWorkerAndSync());
    const target = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker.controller;
    target?.postMessage(message);
  } catch {
    // Ignore restricted SW contexts
  }
}

export async function getNotificationSystemStatus(): Promise<NotificationSystemStatus> {
  const isNative = Capacitor.isNativePlatform();
  const isStandalone = detectStandalone();
  const isIOS = detectIOS();

  if (isNative) {
    try {
      const nativeStatus = await SilaNotifications.checkStatus();
      return {
        supported: Boolean(nativeStatus.supported),
        platform: 'android',
        isNative: true,
        isStandalone: true,
        isIOS: false,
        permission: nativeStatus.permission || 'default',
        backgroundSyncReady: nativeStatus.permission === 'granted',
        periodicSyncSupported: true,
      };
    } catch {
      return {
        supported: true,
        platform: 'android',
        isNative: true,
        isStandalone: true,
        isIOS: false,
        permission: 'default',
        backgroundSyncReady: false,
        periodicSyncSupported: true,
      };
    }
  }

  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const permission: NotificationPermState = supported
    ? (window.Notification.permission as NotificationPermState)
    : 'unsupported';

  let reg: ServiceWorkerRegistration | null = null;
  if ('serviceWorker' in navigator) {
    reg = cachedRegistration || (await navigator.serviceWorker.getRegistration('/')) || null;
  }
  const periodicSyncSupported = Boolean(reg && 'periodicSync' in reg);

  return {
    supported,
    platform: isStandalone ? 'pwa' : 'web',
    isNative: false,
    isStandalone,
    isIOS,
    permission,
    backgroundSyncReady: permission === 'granted' && Boolean(reg),
    periodicSyncSupported,
  };
}

async function tryFetchNativeFcmToken(): Promise<string | undefined> {
  if (!Capacitor.isNativePlatform()) return undefined;
  try {
    const res = await SilaNotifications.getFcmToken();
    return sanitizeFcmToken(res?.token);
  } catch {
    return undefined;
  }
}

async function tryFetchWebFcmToken(reg: ServiceWorkerRegistration | null): Promise<string | undefined> {
  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
  if (!vapidKey || !reg) return undefined;
  try {
    const supported = await isMessagingSupported();
    if (!supported) return undefined;
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: reg,
    });
    return sanitizeFcmToken(token);
  } catch {
    return undefined;
  }
}

export async function resolveActiveFcmToken(): Promise<string | undefined> {
  if (Capacitor.isNativePlatform()) {
    return tryFetchNativeFcmToken();
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return undefined;
  if (window.Notification.permission !== 'granted') return undefined;
  const reg = cachedRegistration || (await registerServiceWorkerAndSync());
  return tryFetchWebFcmToken(reg);
}

export async function syncBackgroundAuthSession(firebaseUser: User | null, lang: string): Promise<void> {
  if (!firebaseUser) return;
  const sessionPayload = {
    uid: firebaseUser.uid,
    refreshToken: firebaseUser.refreshToken,
    apiKey: firebaseConfig.apiKey,
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
    lang,
  };

  if (!sessionPayload.refreshToken) return;

  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.saveBackgroundSession(sessionPayload);
    } catch {
      // Ignore native bridge unavailable
    }
    return;
  }

  await postMessageToServiceWorker({
    type: 'SYNC_SESSION',
    session: sessionPayload,
  });
}

export async function clearBackgroundAuthSession(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.clearBackgroundSession();
    } catch {
      // Ignore
    }
    return;
  }

  await postMessageToServiceWorker({ type: 'CLEAR_SESSION' });
}

export async function markNotificationsSeenInBackground(ids: string[]): Promise<void> {
  const cleanIds = ids.filter(Boolean).slice(0, 250);
  if (cleanIds.length === 0) return;

  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.markSeenIds({ ids: cleanIds });
    } catch {
      // Ignore
    }
    return;
  }

  await postMessageToServiceWorker({
    type: 'MARK_SEEN_IDS',
    ids: cleanIds,
  });
}

export async function triggerImmediateBackgroundCheck(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.syncNow();
    } catch {
      // Ignore
    }
    return;
  }
  await postMessageToServiceWorker({ type: 'CHECK_NOW' });
}

export async function requestFullNotificationAccess(
  firebaseUser: User | null,
  lang: string
): Promise<NotificationSystemStatus> {
  let fcmToken: string | undefined;

  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.requestNotificationPermission();
      fcmToken = await tryFetchNativeFcmToken();
    } catch {
      // Ignore
    }
  } else if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      const result = await window.Notification.requestPermission();
      const reg = await registerServiceWorkerAndSync();
      if (result === 'granted' && reg) {
        await registerBackgroundSyncTasks(reg);
        fcmToken = await tryFetchWebFcmToken(reg);
      }
    } catch {
      // Ignore browser permission errors
    }
  }

  if (firebaseUser) {
    await syncBackgroundAuthSession(firebaseUser, lang);
  }

  const status = await getNotificationSystemStatus();
  if (fcmToken) {
    status.fcmToken = fcmToken;
  }

  if (firebaseUser) {
    void saveNotificationDeviceState({
      uid: firebaseUser.uid,
      deviceId: getOrCreateDeviceId(),
      platform: status.platform,
      permissionStatus: status.permission,
      backgroundEnabled: status.backgroundSyncReady,
      fcmToken,
    });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<NotificationSystemStatus>(NOTIF_STATUS_EVENT, { detail: status }));
  }

  return status;
}

export async function syncCurrentDeviceStatusToCloud(firebaseUser: User | null): Promise<void> {
  if (!firebaseUser) return;
  const status = await getNotificationSystemStatus();
  const fcmToken = status.permission === 'granted' ? await resolveActiveFcmToken() : undefined;
  void saveNotificationDeviceState({
    uid: firebaseUser.uid,
    deviceId: getOrCreateDeviceId(),
    platform: status.platform,
    permissionStatus: status.permission,
    backgroundEnabled: status.backgroundSyncReady,
    fcmToken,
  });
}

export function subscribeToFcmTokenRefresh(
  onToken: (token: string) => void
): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  let active = true;
  let handle: PluginListenerHandle | null = null;
  void SilaNotifications.addListener('fcmTokenReceived', (data) => {
    if (!active) return;
    const clean = sanitizeFcmToken(data?.token);
    if (clean) onToken(clean);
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
      void handle.remove();
    }
  };
}

export async function openDeviceNotificationSettings(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.openNotificationSettings();
    } catch {
      // Ignore
    }
  }
}

export async function openAppPermissionsSettings(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.openAppPermissionsSettings();
    } catch {
      // Ignore
    }
  }
}

const INITIAL_PERMS_DONE_KEY = 'sila_install_permissions_done_v1';
const WEB_CAMERA_PERM_KEY = 'sila_web_camera_perm_v1';
const WEB_MIC_PERM_KEY = 'sila_web_mic_perm_v1';

export function hasCompletedInitialInstallPermissions(): boolean {
  try {
    return localStorage.getItem(INITIAL_PERMS_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

function setLocalInitialPermissionsDone(): void {
  try {
    localStorage.setItem(INITIAL_PERMS_DONE_KEY, '1');
  } catch {
    // Ignore storage restrictions
  }
}

export async function markInitialInstallPermissionsHandled(): Promise<void> {
  setLocalInitialPermissionsDone();
  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.markInitialPermissionsPrompted();
    } catch {
      // Ignore
    }
  }
}

async function queryWebMediaPermission(
  name: 'camera' | 'microphone',
  fallbackStorageKey: string
): Promise<NotificationPermState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      const res = await navigator.permissions.query({ name: name as PermissionName });
      if (res.state === 'granted') return 'granted';
      if (res.state === 'denied') return 'denied';
      return 'default';
    }
  } catch {
    // Safari / Firefox throw for camera/microphone in navigator.permissions.query
  }
  try {
    const saved = localStorage.getItem(fallbackStorageKey);
    if (saved === 'granted' || saved === 'denied') return saved;
  } catch {
    // Ignore
  }
  return 'default';
}

export async function getAllPermissionsStatus(): Promise<AllPermissionsStatus> {
  const localDone = hasCompletedInitialInstallPermissions();

  if (Capacitor.isNativePlatform()) {
    try {
      const native = await SilaNotifications.checkAllPermissionsStatus();
      const notifications = native.notifications || native.permission || 'default';
      const camera = native.camera || 'default';
      const microphone = native.microphone || 'default';
      const media = native.media || 'default';
      return {
        isNative: true,
        notifications,
        camera,
        microphone,
        media,
        allCoreGranted: Boolean(native.allCoreGranted),
        initialPromptCompleted: Boolean(native.initialPromptCompleted) || localDone,
      };
    } catch {
      return {
        isNative: true,
        notifications: 'default',
        camera: 'default',
        microphone: 'default',
        media: 'default',
        allCoreGranted: false,
        initialPromptCompleted: localDone,
      };
    }
  }

  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const notifications: NotificationPermState = notifSupported
    ? (window.Notification.permission as NotificationPermState)
    : 'unsupported';
  const [camera, microphone] = await Promise.all([
    queryWebMediaPermission('camera', WEB_CAMERA_PERM_KEY),
    queryWebMediaPermission('microphone', WEB_MIC_PERM_KEY),
  ]);

  const allCoreGranted =
    (notifications === 'granted' || notifications === 'unsupported') &&
    (camera === 'granted' || camera === 'unsupported') &&
    (microphone === 'granted' || microphone === 'unsupported');

  return {
    isNative: false,
    notifications,
    camera,
    microphone,
    media: 'granted',
    allCoreGranted,
    initialPromptCompleted: localDone,
  };
}

function saveWebMediaState(key: string, val: 'granted' | 'denied'): void {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore
  }
}

async function requestWebCameraAndMic(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    stream.getTracks().forEach((t) => t.stop());
    saveWebMediaState(WEB_CAMERA_PERM_KEY, 'granted');
    saveWebMediaState(WEB_MIC_PERM_KEY, 'granted');
    return;
  } catch (err) {
    const errName = err instanceof DOMException ? err.name : '';
    if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
      saveWebMediaState(WEB_CAMERA_PERM_KEY, 'denied');
      saveWebMediaState(WEB_MIC_PERM_KEY, 'denied');
      return;
    }
    // If combined request failed (e.g. desktop without webcam), try audio and video separately
  }

  try {
    const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioStream.getTracks().forEach((t) => t.stop());
    saveWebMediaState(WEB_MIC_PERM_KEY, 'granted');
  } catch (err) {
    const errName = err instanceof DOMException ? err.name : '';
    if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
      saveWebMediaState(WEB_MIC_PERM_KEY, 'denied');
    }
  }

  try {
    const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
    videoStream.getTracks().forEach((t) => t.stop());
    saveWebMediaState(WEB_CAMERA_PERM_KEY, 'granted');
  } catch (err) {
    const errName = err instanceof DOMException ? err.name : '';
    if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
      saveWebMediaState(WEB_CAMERA_PERM_KEY, 'denied');
    }
  }
}

export async function requestAllInitialPermissions(
  firebaseUser: User | null,
  lang: string,
  options?: { requestMedia?: boolean }
): Promise<AllPermissionsStatus> {
  setLocalInitialPermissionsDone();

  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.requestAllRequiredPermissions();
    } catch {
      // Ignore bridge error
    }
    if (firebaseUser) {
      await syncBackgroundAuthSession(firebaseUser, lang);
      await syncCurrentDeviceStatusToCloud(firebaseUser);
    }
    const notifStatus = await getNotificationSystemStatus();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<NotificationSystemStatus>(NOTIF_STATUS_EVENT, { detail: notifStatus })
      );
    }
    return getAllPermissionsStatus();
  }

  await requestFullNotificationAccess(firebaseUser, lang);
  if (options?.requestMedia !== false) {
    await requestWebCameraAndMic();
  }
  return getAllPermissionsStatus();
}

export async function dispatchSystemNotification(payload: {
  id?: string;
  title: string;
  body: string;
  section?: AppNotification['target_section'];
  relatedId?: string;
  type?: AppNotification['type'];
}): Promise<boolean> {
  const title = payload.title || 'Sila edu';
  const body = payload.body || '';
  const section = payload.section || 'workspace';
  const relatedId = payload.relatedId || '';
  const type = payload.type || 'general';

  if (Capacitor.isNativePlatform()) {
    try {
      await SilaNotifications.showLocalNotification({
        id: payload.id,
        title,
        body,
        section,
        relatedId,
        type,
      });
      return true;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;

  const reg = cachedRegistration || (await registerServiceWorkerAndSync());
  if (reg && 'showNotification' in reg) {
    try {
      await reg.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: payload.id ? `sila-${payload.id}` : `sila-${Date.now()}`,
        data: {
          url: `/?section=${encodeURIComponent(section)}&relatedId=${encodeURIComponent(
            relatedId
          )}&type=${encodeURIComponent(type)}`,
          section,
          relatedId,
          notifType: type,
        },
      });
      return true;
    } catch {
      // Fall back to Window Notification constructor on desktop browsers if SW showNotification failed
    }
  }

  try {
    new window.Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: payload.id ? `sila-${payload.id}` : `sila-${Date.now()}`,
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendTestSystemNotification(lang: string): Promise<boolean> {
  const resolvedLang = normalizeAppLanguage(lang);
  return dispatchSystemNotification({
    id: `test_${Date.now()}`,
    title: getTranslation(resolvedLang, 'testNotificationTitle'),
    body: getTranslation(resolvedLang, 'testNotificationBody'),
    section: 'workspace',
    type: 'general',
  });
}

function normalizeSection(raw?: string): AppNotification['target_section'] {
  return normalizeNotificationSection(raw);
}

export function subscribeToNotificationTaps(
  onTap: (payload: NotificationTapPayload) => void
): () => void {
  let active = true;
  let nativeHandle: PluginListenerHandle | null = null;

  // 1. Check URL query parameters (opened from closed Web/PWA notification click)
  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href);
      const sectionParam = url.searchParams.get('section');
      const relatedIdParam = url.searchParams.get('relatedId') || undefined;
      const typeParam = (url.searchParams.get('type') as AppNotification['type'] | null) || undefined;
      if (sectionParam) {
        onTap({
          section: normalizeSection(sectionParam),
          relatedId: relatedIdParam,
          type: typeParam,
        });
        url.searchParams.delete('section');
        url.searchParams.delete('relatedId');
        url.searchParams.delete('type');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  // 2. Listen for Service Worker notificationclick postMessage
  const onSwMessage = (event: MessageEvent) => {
    const data = event.data as
      | { type?: string; section?: string; relatedId?: string; notifType?: AppNotification['type'] }
      | undefined;
    if (data && data.type === 'NOTIFICATION_CLICK') {
      onTap({
        section: normalizeSection(data.section),
        relatedId: data.relatedId || undefined,
        type: data.notifType || undefined,
      });
    }
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage);
  }

  // 3. Capacitor Native Android tap cold-start & warm-start intents
  if (Capacitor.isNativePlatform()) {
    void SilaNotifications.getPendingTapNavigation()
      .then((res) => {
        if (!active || !res?.hasNavigation) return;
        onTap({
          section: normalizeSection(res.section),
          relatedId: res.relatedId || undefined,
          type: (res.type as AppNotification['type']) || undefined,
        });
      })
      .catch(() => undefined);

    void SilaNotifications.addListener('notificationTapped', (data) => {
      if (!active) return;
      onTap({
        section: normalizeSection(data.section),
        relatedId: data.relatedId || undefined,
        type: (data.type as AppNotification['type']) || undefined,
      });
    })
      .then((handle) => {
        if (active) {
          nativeHandle = handle;
        } else {
          void handle.remove();
        }
      })
      .catch(() => undefined);
  }

  return () => {
    active = false;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
    if (nativeHandle) {
      void nativeHandle.remove();
    }
  };
}
