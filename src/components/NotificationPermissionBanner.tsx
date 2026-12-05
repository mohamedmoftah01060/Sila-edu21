import { useState } from 'react';
import { BellRing, RefreshCw, Settings, ShieldCheck, X } from 'lucide-react';
import { User } from 'firebase/auth';
import { useLanguage } from '../contexts/LanguageContext';
import { shouldShowNotificationBanner } from '../lib/notificationPolicy';
import {
  getNotificationSystemStatus,
  NotificationSystemStatus,
  openDeviceNotificationSettings,
  requestFullNotificationAccess,
} from '../lib/notificationsBridge';

const BANNER_DISMISSED_UNTIL_KEY = 'sila_notif_banner_snoozed_until';
const SNOOZE_MS = 24 * 60 * 60 * 1000;

interface NotificationPermissionBannerProps {
  firebaseUser: User | null;
  status: NotificationSystemStatus | null;
  onStatusUpdated: (next: NotificationSystemStatus) => void;
}

export function NotificationPermissionBanner({
  firebaseUser,
  status,
  onStatusUpdated,
}: NotificationPermissionBannerProps) {
  const { lang, t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(BANNER_DISMISSED_UNTIL_KEY);
      if (!raw) return false;
      return Number(raw) > Date.now();
    } catch {
      return false;
    }
  });

  if (
    !firebaseUser ||
    !firebaseUser.emailVerified ||
    !status ||
    !shouldShowNotificationBanner(status) ||
    dismissed
  ) {
    return null;
  }

  const needsPermissionPrompt = status.permission === 'default';
  const isDenied = status.permission === 'denied';

  const handleDismiss = () => {
    try {
      localStorage.setItem(BANNER_DISMISSED_UNTIL_KEY, String(Date.now() + SNOOZE_MS));
    } catch {
      // Ignore storage failures
    }
    setDismissed(true);
  };

  const handleEnableNotifications = async () => {
    setBusy(true);
    try {
      const next = await requestFullNotificationAccess(firebaseUser, lang);
      onStatusUpdated(next);
    } finally {
      setBusy(false);
    }
  };

  const handleRecheckPermission = async () => {
    setBusy(true);
    try {
      const current = await getNotificationSystemStatus();
      if (current.permission === 'granted') {
        const next = await requestFullNotificationAccess(firebaseUser, lang);
        onStatusUpdated(next);
      } else {
        onStatusUpdated(current);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSettings = async () => {
    await openDeviceNotificationSettings();
  };

  return (
    <div className="bg-teal-50/90 border-b border-teal-200 px-4 sm:px-6 py-2.5 w-full">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs min-w-0">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <BellRing className="w-4 h-4 text-teal-800 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            {needsPermissionPrompt && (
              <p className="font-semibold text-teal-950 leading-relaxed">
                {t('notifBannerPrompt')}
              </p>
            )}
            {isDenied && (
              <p className="font-semibold text-amber-950 leading-relaxed">
                {status.isNative
                  ? t('notifBannerBlockedNative')
                  : t('notifBannerBlockedWeb')}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {needsPermissionPrompt && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnableNotifications()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                {busy
                  ? t('settingsEnablingBtn')
                  : t('notifEnablePhoneBtn')}
              </span>
            </button>
          )}

          {isDenied && status.isNative && (
            <button
              type="button"
              onClick={() => void handleOpenSettings()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              <span>{t('settingsDeviceSettingsBtn')}</span>
            </button>
          )}

          {isDenied && !status.isNative && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRecheckPermission()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${busy ? 'animate-spin' : ''}`} />
              <span>{t('notifRecheckPermBtn')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t('closeBtn')}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-teal-100/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
