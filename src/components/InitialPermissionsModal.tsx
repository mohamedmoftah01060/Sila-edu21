import { useEffect, useState } from 'react';
import {
  BellRing,
  Camera,
  CheckCircle2,
  FolderOpen,
  Mic,
  Settings,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { useLanguage } from '../contexts/LanguageContext';
import { isCorePermissionsReady } from '../lib/notificationPolicy';
import {
  AllPermissionsStatus,
  getAllPermissionsStatus,
  NotificationPermState,
  openAppPermissionsSettings,
  requestAllInitialPermissions,
} from '../lib/notificationsBridge';
import { SilaLogo } from './SilaLogo';

interface InitialPermissionsModalProps {
  open: boolean;
  firebaseUser: User | null;
  status: AllPermissionsStatus | null;
  onStatusUpdated: (next: AllPermissionsStatus) => void;
  onClose: () => void;
}

export function InitialPermissionsModal({
  open,
  firebaseUser,
  status,
  onStatusUpdated,
  onClose,
}: InitialPermissionsModalProps) {
  const { lang, t } = useLanguage();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const refreshOnReturn = async () => {
      if (document.visibilityState !== 'visible') return;
      const refreshed = await getAllPermissionsStatus();
      if (active) {
        onStatusUpdated(refreshed);
      }
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [open, onStatusUpdated]);

  if (!open || !status) return null;

  const renderStateBadge = (state: NotificationPermState) => {
    if (state === 'granted') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{t('permStateActive')}</span>
        </span>
      );
    }
    if (state === 'denied') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{t('permStateBlocked')}</span>
        </span>
      );
    }
    if (state === 'unsupported') {
      return (
        <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
          {t('permStateAuto')}
        </span>
      );
    }
    return (
      <span className="text-xs font-semibold text-teal-800 whitespace-nowrap shrink-0">
        {t('permStateRequired')}
      </span>
    );
  };

  const hasDeniedPermissions =
    status.notifications === 'denied' ||
    status.camera === 'denied' ||
    status.microphone === 'denied' ||
    (status.isNative && status.media === 'denied');

  const everythingReady = isCorePermissionsReady(status);

  const handleEnableAll = async () => {
    setBusy(true);
    try {
      const next = await requestAllInitialPermissions(firebaseUser, lang, {
        requestMedia: true,
      });
      onStatusUpdated(next);
      if (isCorePermissionsReady(next)) {
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  const permissionItems: {
    key: string;
    icon: typeof BellRing;
    title: string;
    desc: string;
    state: NotificationPermState;
  }[] = [
    {
      key: 'notifications',
      icon: BellRing,
      title: t('permsNotifTitle'),
      desc: t('permsNotifDesc'),
      state: status.notifications,
    },
    {
      key: 'camera',
      icon: Camera,
      title: t('permsCameraTitle'),
      desc: t('permsCameraDesc'),
      state: status.camera,
    },
    {
      key: 'microphone',
      icon: Mic,
      title: t('permsMicTitle'),
      desc: t('permsMicDesc'),
      state: status.microphone,
    },
  ];

  if (status.isNative) {
    permissionItems.push({
      key: 'media',
      icon: FolderOpen,
      title: t('permsMediaTitle'),
      desc: t('permsMediaDesc'),
      state: status.media,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sila-perms-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 pt-[env(safe-area-inset-top,0px)] overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-5 shadow-2xl my-auto max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start gap-3.5">
          <div className="p-2 rounded-xl bg-teal-50 border border-teal-100 shrink-0">
            <SilaLogo size={36} animated={false} />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="sila-perms-title"
              className="text-lg font-bold text-slate-900 leading-snug"
            >
              {t('permsModalTitle')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
              {t('permsModalSubtitle')}
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-slate-50/60">
          {permissionItems.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.key} className="flex items-start gap-3 p-3.5">
                <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-teal-800 shrink-0 mt-0.5">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">
                      {item.title}
                    </h3>
                    {renderStateBadge(item.state)}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}

        </div>

        {hasDeniedPermissions && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
            {status.isNative
              ? t('permsDeniedNativeWarning')
              : t('permsDeniedWebWarning')}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          {!everythingReady && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnableAll()}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {busy
                  ? t('permsRequestingBtn')
                  : t('permsEnableAllBtn')}
              </span>
            </button>
          )}

          {status.isNative && hasDeniedPermissions && (
            <button
              type="button"
              onClick={() => void openAppPermissionsSettings()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>{t('permsAppSettingsBtn')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className={`min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              everythingReady
                ? 'flex-1 bg-teal-700 hover:bg-teal-800 text-white'
                : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            {everythingReady
              ? t('permsEnterAppBtn')
              : t('permsSkipNowBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
