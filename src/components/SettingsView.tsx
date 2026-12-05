import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Headphones,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  User,
} from 'lucide-react';
import type { LegalDocTab } from './LegalPoliciesModal';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatAuthError } from '../lib/authErrors';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { AppLanguage, getLanguageMeta, SUPPORTED_LANGUAGES } from '../lib/languages';
import {
  getListingAlertPreferences,
  getNotificationSystemStatus,
  ListingAlertPreferences,
  NotificationSystemStatus,
  openDeviceNotificationSettings,
  requestFullNotificationAccess,
  sendTestSystemNotification,
  setListingAlertPreferences,
  triggerImmediateBackgroundCheck,
  usePWAInstallPrompt,
} from '../lib/notificationsBridge';
import {
  checkUsernameAvailable,
  claimOrUpdateUsernameAndRecovery,
  generateRecoveryCode,
  isValidUsernameFormat,
  normalizeUsername,
} from '../services/silaData';
import { flushFieldValue, SafeInput } from './SafeTextField';

interface SettingsViewProps {
  installedAppVersion: string;
  manualCheckFeedback: string;
  notifStatus: NotificationSystemStatus | null;
  onNotifStatusUpdated: (next: NotificationSystemStatus) => void;
  onOpenLanguageSettings: () => void;
  onOpenProfileSettings: () => void;
  onOpenSubscription: () => void;
  onOpenAuth: () => void;
  onOpenContact: () => void;
  onOpenLegal: (tab: LegalDocTab) => void;
  onCheckForUpdates: () => void;
}

type SettingsSectionKey = 'language' | 'notifications' | 'account' | 'security' | 'support';

function SettingsAccordionSection({
  id,
  testId,
  headerTestId,
  icon,
  title,
  statusBadge,
  isOpen,
  onToggle,
  children,
}: {
  id: SettingsSectionKey;
  testId?: string;
  headerTestId?: string;
  icon: React.ReactNode;
  title: string;
  statusBadge?: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const panelId = `settings-section-panel-${id}`;
  return (
    <section
      data-testid={testId}
      className={`bg-white border rounded-2xl overflow-hidden transition-colors min-w-0 ${
        isOpen ? 'border-teal-200 shadow-xs' : 'border-slate-200'
      }`}
    >
      <button
        type="button"
        data-testid={headerTestId}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={onToggle}
        className="w-full text-start px-4 py-3.5 sm:px-6 sm:py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">{title}</h2>
            {statusBadge}
          </div>
        </div>
        <span
          aria-hidden="true"
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
            isOpen ? 'bg-teal-50 text-teal-700' : 'text-slate-400'
          }`}
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>
      {isOpen && (
        <div
          id={panelId}
          className="px-4 pb-4 pt-4 sm:px-6 sm:pb-6 sm:pt-4 border-t border-slate-100 space-y-4"
        >
          {children}
        </div>
      )}
    </section>
  );
}

export function SettingsView({
  installedAppVersion,
  manualCheckFeedback,
  notifStatus,
  onNotifStatusUpdated,
  onOpenLanguageSettings,
  onOpenProfileSettings,
  onOpenSubscription,
  onOpenAuth,
  onOpenContact,
  onOpenLegal,
  onCheckForUpdates,
}: SettingsViewProps) {
  const { lang, dir, setLang, confirmInitialLanguage, t } = useLanguage();
  const {
    firebaseUser,
    isEmailVerified,
    profile,
    privateInfo,
    refreshPrivateInfo,
    isSuperAdmin,
    updateAccountPassword,
    signOut,
  } = useAuth();
  const effectiveVerifiedUser = firebaseUser && isEmailVerified ? firebaseUser : null;
  const { canInstall, promptInstall } = usePWAInstallPrompt();
  const [notifBusy, setNotifBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<'sent' | 'blocked' | ''>('');
  const [alertPrefs, setAlertPrefs] = useState<ListingAlertPreferences>(() =>
    getListingAlertPreferences()
  );
  const [openSections, setOpenSections] = useState<Record<SettingsSectionKey, boolean>>({
    language: false,
    notifications: false,
    account: false,
    security: false,
    support: false,
  });

  const toggleSection = (key: SettingsSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Login & Personal Security Details state
  const [usernameDraft, setUsernameDraft] = useState(profile?.username || '');
  const [usernameDraftStatus, setUsernameDraftStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [recoveryCodeDraft, setRecoveryCodeDraft] = useState(
    privateInfo?.recovery_code || generateRecoveryCode()
  );
  const [showRecoveryCode, setShowRecoveryCode] = useState(false);
  const [credSaving, setCredSaving] = useState(false);
  const [credNotice, setCredNotice] = useState('');
  const [credError, setCredError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwNotice, setPwNotice] = useState('');
  const [pwError, setPwError] = useState('');

  const usernameDraftRef = useRef<HTMLInputElement>(null);
  const recoveryCodeDraftRef = useRef<HTMLInputElement>(null);
  const currentPwRef = useRef<HTMLInputElement>(null);
  const newPwRef = useRef<HTMLInputElement>(null);
  const prevUsernameRef = useRef<string | undefined>(undefined);
  const prevRecoveryCodeRef = useRef<string | undefined>(undefined);
  const prevUidRef = useRef<string | null>(firebaseUser?.uid ?? null);

  useEffect(() => {
    setAlertPrefs(getListingAlertPreferences());
    void getNotificationSystemStatus().then(onNotifStatusUpdated);
  }, [onNotifStatusUpdated]);

  useEffect(() => {
    const nextUid = firebaseUser?.uid ?? null;
    if (prevUidRef.current !== nextUid) {
      prevUidRef.current = nextUid;
      setCredError('');
      setCredNotice('');
      setPwError('');
      setPwNotice('');
      setCurrentPw('');
      setNewPw('');
      setShowRecoveryCode(false);
      prevUsernameRef.current = undefined;
      prevRecoveryCodeRef.current = undefined;
      if (!nextUid) {
        setUsernameDraft('');
        setRecoveryCodeDraft(generateRecoveryCode());
        setOpenSections((prev) => ({ ...prev, security: false }));
      }
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (
      profile?.username &&
      profile.username !== prevUsernameRef.current &&
      document.activeElement !== usernameDraftRef.current
    ) {
      setUsernameDraft(profile.username);
    }
    prevUsernameRef.current = profile?.username;

    if (
      privateInfo?.recovery_code &&
      privateInfo.recovery_code !== prevRecoveryCodeRef.current &&
      document.activeElement !== recoveryCodeDraftRef.current
    ) {
      setRecoveryCodeDraft(privateInfo.recovery_code);
    }
    prevRecoveryCodeRef.current = privateInfo?.recovery_code;
  }, [profile?.username, privateInfo?.recovery_code]);

  useEffect(() => {
    const clean = normalizeUsername(usernameDraft);
    const currentClean = normalizeUsername(profile?.username || '');
    if (!clean || clean === currentClean) {
      setUsernameDraftStatus('idle');
      return;
    }
    if (!isValidUsernameFormat(clean)) {
      setUsernameDraftStatus('invalid');
      return;
    }
    let cancelled = false;
    setUsernameDraftStatus('checking');
    const timer = window.setTimeout(() => {
      void checkUsernameAvailable(clean, profile?.uid)
        .then((ok) => {
          if (!cancelled) setUsernameDraftStatus(ok ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setUsernameDraftStatus('idle');
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [usernameDraft, profile?.username, profile?.uid]);

  const langMeta = getLanguageMeta(lang);
  const effectiveRole = profile?.role || 'student';
  const showSubscriptionShortcut =
    Boolean(profile) &&
    (effectiveRole === 'instructor' ||
      effectiveRole === 'academy' ||
      isSuperAdmin ||
      profile?.subscription_status !== 'none' ||
      (profile?.listing_credits ?? 0) > 0);

  const hasPasswordLogin = Boolean(
    firebaseUser?.providerData.some((p) => p.providerId === 'password')
  );

  const isNotifGranted = notifStatus?.permission === 'granted';
  const isNotifDenied = notifStatus?.permission === 'denied';

  const handleToggleAlertPref = (key: keyof ListingAlertPreferences) => {
    const next = { ...alertPrefs, [key]: !alertPrefs[key] };
    setAlertPrefs(next);
    setListingAlertPreferences(next);
  };

  const handleEnableDeviceAlerts = async () => {
    setNotifBusy(true);
    try {
      const next = await requestFullNotificationAccess(effectiveVerifiedUser, lang);
      onNotifStatusUpdated(next);
    } finally {
      setNotifBusy(false);
    }
  };

  const handleRecheckPermission = async () => {
    setNotifBusy(true);
    try {
      const current = await getNotificationSystemStatus();
      if (current.permission === 'granted') {
        const next = await requestFullNotificationAccess(effectiveVerifiedUser, lang);
        onNotifStatusUpdated(next);
      } else {
        onNotifStatusUpdated(current);
      }
    } finally {
      setNotifBusy(false);
    }
  };

  const handleTestNotification = async () => {
    setTesting(true);
    setTestFeedback('');
    try {
      await triggerImmediateBackgroundCheck();
      const ok = await sendTestSystemNotification(lang);
      setTestFeedback(ok ? 'sent' : 'blocked');
    } finally {
      setTesting(false);
    }
  };

  const handleInstallPWA = async () => {
    const accepted = await promptInstall();
    if (accepted) {
      const next = await getNotificationSystemStatus();
      onNotifStatusUpdated(next);
    }
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (credSaving || !firebaseUser || !profile) return;
    const committedUsername = flushFieldValue(usernameDraftRef, usernameDraft).trim();
    const committedRecovery = flushFieldValue(recoveryCodeDraftRef, recoveryCodeDraft).trim();
    setCredError('');
    setCredNotice('');
    const cleanUname = normalizeUsername(committedUsername);
    if (!isValidUsernameFormat(cleanUname)) {
      setCredError(t('usernameInvalid'));
      return;
    }
    setCredSaving(true);
    try {
      await claimOrUpdateUsernameAndRecovery({
        uid: profile.uid,
        email: firebaseUser.email || privateInfo?.email || '',
        phone: privateInfo?.phone || '',
        newUsername: cleanUname,
        previousUsername: profile.username,
        recoveryCode: committedRecovery,
      });
      setUsernameDraft(cleanUname);
      setRecoveryCodeDraft(committedRecovery);
      await refreshPrivateInfo();
      setCredNotice(t('usernameSavedMsg'));
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('This username is already taken')) {
        setCredError(t('usernameTaken'));
      } else if (rawMsg.includes('Username must be 3–30')) {
        setCredError(t('usernameInvalid'));
      } else {
        setCredError(formatFirestoreUiError(err, lang));
      }
    } finally {
      setCredSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwSaving) return;
    const committedCurrentPw = flushFieldValue(currentPwRef, currentPw);
    const committedNewPw = flushFieldValue(newPwRef, newPw);
    setPwError('');
    setPwNotice('');
    setPwSaving(true);
    try {
      await updateAccountPassword(committedCurrentPw, committedNewPw);
      setCurrentPw('');
      setNewPw('');
      setPwNotice(t('passwordUpdatedMsg'));
    } catch (err) {
      setPwError(formatAuthError(err, lang));
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5 w-full min-w-0">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex items-start gap-3.5">
        <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
          <Settings className="w-5 h-5 text-teal-700" />
        </div>
        <div className="min-w-0 space-y-1">
          <h1 className="text-lg sm:text-2xl font-bold text-slate-900">
            {t('bottomTabSettings')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {t('settingsSubtitle')}
          </p>
        </div>
      </div>

      {/* App Language & Direction */}
      <SettingsAccordionSection
        id="language"
        headerTestId="settings-section-toggle-language"
        icon={<Globe className="w-5 h-5 text-teal-700" />}
        title={t('languageSettingsTitle')}
        statusBadge={
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[11px] font-semibold text-teal-800">
            <bdi dir={langMeta.dir}>{langMeta.nativeName}</bdi>
            <span className="text-teal-500">·</span>
            <span>{dir === 'rtl' ? t('rtlBadge') : t('ltrBadge')}</span>
          </span>
        }
        isOpen={openSections.language}
        onToggle={() => toggleSection('language')}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('languageSettingsDesc')}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">{t('currentLanguageLabel')}:</span>
              <span className="font-bold text-slate-900">
                <bdi dir={langMeta.dir}>{langMeta.nativeName}</bdi> ({langMeta.englishName})
              </span>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                {dir === 'rtl' ? t('rtlBadge') : t('ltrBadge')}
              </span>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0 self-start sm:self-center">
            <select
              value={lang}
              aria-label={t('settingsSelectLanguageAria')}
              data-testid="settings-tab-language-select"
              onChange={(e) => {
                const next = e.target.value as AppLanguage;
                setLang(next);
                confirmInitialLanguage(next);
              }}
              className="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-teal-700 cursor-pointer"
            >
              {SUPPORTED_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.nativeName} ({item.englishName}) · {item.dir === 'rtl' ? t('rtlBadge') : t('ltrBadge')}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="settings-tab-change-language-btn"
              onClick={onOpenLanguageSettings}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>{t('changeLanguageBtn')}</span>
            </button>
          </div>
        </div>
      </SettingsAccordionSection>

      {/* Alert Settings (Exclusive to Settings) */}
      <SettingsAccordionSection
        id="notifications"
        testId="settings-alert-preferences-section"
        headerTestId="settings-section-toggle-notifications"
        icon={<Bell className="w-5 h-5 text-teal-700" />}
        title={t('settingsNotificationsTitle')}
        statusBadge={
          <span
            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
              isNotifGranted
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : isNotifDenied
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-slate-100 border-slate-200 text-slate-700'
            }`}
          >
            {isNotifGranted
              ? t('settingsNotificationsEnabled')
              : isNotifDenied
              ? t('settingsNotificationsBlocked')
              : t('settingsNotificationsPending')}
          </span>
        }
        isOpen={openSections.notifications}
        onToggle={() => toggleSection('notifications')}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-slate-600 leading-relaxed min-w-0">
            {t('settingsNotificationsDesc')}
          </p>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
            {!isNotifGranted && !isNotifDenied && (
              <button
                type="button"
                disabled={notifBusy}
                onClick={() => void handleEnableDeviceAlerts()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {notifBusy
                    ? t('settingsEnablingBtn')
                    : t('enableBrowserAlertsBtn')}
                </span>
              </button>
            )}

            {isNotifGranted && (
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTestNotification()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50/60 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {testing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{t('settingsTestAlertBtn')}</span>
              </button>
            )}

            {isNotifDenied && notifStatus?.isNative && (
              <button
                type="button"
                onClick={() => void openDeviceNotificationSettings()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{t('settingsDeviceSettingsBtn')}</span>
              </button>
            )}

            {isNotifDenied && !notifStatus?.isNative && (
              <button
                type="button"
                disabled={notifBusy}
                onClick={() => void handleRecheckPermission()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${notifBusy ? 'animate-spin' : ''}`} />
                <span>{t('settingsRecheckBtn')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Feedback */}
        {isNotifGranted && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-900 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              {notifStatus?.isNative
                ? t('settingsBgAlertsNative')
                : notifStatus?.backgroundSyncReady
                ? t('settingsBgAlertsWeb')
                : t('browserAlertsEnabled')}
            </span>
          </div>
        )}

        {isNotifDenied && (
          <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-950 font-medium">
            <BellOff className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <span>
              {notifStatus?.isNative
                ? t('settingsBlockedNative')
                : t('browserAlertsBlocked')}
            </span>
          </div>
        )}

        {testFeedback === 'sent' && (
          <p className="text-xs text-emerald-800 font-medium">
            {t('settingsTestAlertSent')}
          </p>
        )}
        {testFeedback === 'blocked' && (
          <p className="text-xs text-amber-800 font-medium">
            {t('settingsTestAlertBlocked')}
          </p>
        )}

        {notifStatus && !notifStatus.isNative && !notifStatus.isStandalone && canInstall && (
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="text-slate-700 font-medium">
              {t('settingsInstallPwaHint')}
            </span>
            <button
              type="button"
              onClick={() => void handleInstallPWA()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-semibold whitespace-nowrap cursor-pointer shrink-0 self-start sm:self-center"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('settingsInstallBtn')}</span>
            </button>
          </div>
        )}

        {notifStatus && !notifStatus.isNative && !notifStatus.isStandalone && notifStatus.isIOS && (
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2 text-xs text-slate-600">
            <Smartphone className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              {t('settingsIosInstallHint')}
            </span>
          </div>
        )}

        {/* Per-category Phone Alert Permissions */}
        <div className="pt-3 border-t border-slate-100 space-y-2.5">
          <p className="text-xs font-bold text-slate-800">
            {t('settingsPhonePrefsHeading')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {(
              [
                {
                  key: 'comments',
                  labelKey: 'settingsPrefComments',
                },
                {
                  key: 'chats',
                  labelKey: 'settingsPrefChats',
                },
                {
                  key: 'enrollments',
                  labelKey: 'settingsPrefEnrollments',
                },
                {
                  key: 'classReminders',
                  labelKey: 'settingsPrefClasses',
                },
                {
                  key: 'listingUpdates',
                  labelKey: 'settingsPrefListingUpdates',
                },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100/70 border border-slate-200 text-slate-700 cursor-pointer select-none transition-colors"
              >
                <input
                  type="checkbox"
                  checked={alertPrefs[item.key]}
                  onChange={() => handleToggleAlertPref(item.key)}
                  className="accent-teal-700 w-4 h-4"
                />
                <span className="truncate font-medium">
                  {t(item.labelKey)}
                </span>
              </label>
            ))}
          </div>
        </div>
      </SettingsAccordionSection>

      {/* Account & Security */}
      <SettingsAccordionSection
        id="account"
        headerTestId="settings-section-toggle-account"
        icon={<User className="w-5 h-5 text-teal-700" />}
        title={t('settingsAccountTitle')}
        statusBadge={
          !firebaseUser ? (
            <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
              {t('settingsSignedOutBadge')}
            </span>
          ) : !isEmailVerified ? (
            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
              {t('settingsVerificationPendingBadge')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 max-w-[180px]">
              {profile?.is_verified && <ShieldCheck className="w-3 h-3 shrink-0 text-teal-700" />}
              <span className="truncate">
                {profile?.full_name || firebaseUser.email}
              </span>
            </span>
          )
        }
        isOpen={openSections.account}
        onToggle={() => toggleSection('account')}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('settingsAccountDesc')}
            </p>
            {firebaseUser && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                <span className="font-bold text-slate-900">
                  {profile?.full_name || firebaseUser.email}
                </span>
                {profile?.username && (
                  <span className="text-slate-500 font-mono-tabular">@{profile.username}</span>
                )}
                {profile?.is_verified && (
                  <span className="inline-flex items-center gap-1 text-teal-800 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t('verifiedProvider')}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          {!firebaseUser ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{t('signIn')}</span>
            </button>
          ) : !isEmailVerified ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs font-semibold">
                {t('settingsVerificationPendingDetail')}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenProfileSettings}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <User className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>{t('settingsEditProfileBtn')}</span>
              </button>
              {showSubscriptionShortcut && (
                <button
                  type="button"
                  onClick={onOpenSubscription}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CreditCard className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span>{t('settingsSubscriptionBtn')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          )}
        </div>
      </SettingsAccordionSection>

      {/* Login & Personal Security Details (Moved to Settings) */}
      <SettingsAccordionSection
        id="security"
        testId="settings-login-security-section"
        headerTestId="settings-section-toggle-security"
        icon={<KeyRound className="w-5 h-5 text-teal-700" />}
        title={t('accountSecurityTitle')}
        statusBadge={
          !firebaseUser ? (
            <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
              {t('settingsSignedOutBadge')}
            </span>
          ) : !isEmailVerified ? (
            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
              {t('settingsVerificationPendingBadge')}
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {profile?.username && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 font-mono-tabular">
                  @{profile.username}
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" />
                <span>{t('settingsVerifiedBadge')}</span>
              </span>
            </div>
          )
        }
        isOpen={openSections.security}
        onToggle={() => toggleSection('security')}
      >
        {!firebaseUser ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-slate-600 leading-relaxed min-w-0">
              {t('settingsSecuritySignedOutDesc')}
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{t('signIn')}</span>
            </button>
          </div>
        ) : !isEmailVerified || !profile ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs font-semibold self-start sm:self-center">
              {t('settingsVerificationPendingDetail')}
            </span>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{t('signOut')}</span>
            </button>
          </div>
        ) : (
          <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 min-w-0">
            <p className="text-xs text-slate-500 break-all">
              {privateInfo?.email || effectiveVerifiedUser?.email}
              {profile.username ? ` · @${profile.username}` : ''}
            </p>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{t('accountVerifiedSaved')}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0">
            {/* Left: Username + Personal Secret Recovery Code */}
            <form onSubmit={(e) => void handleSaveCredentials(e)} className="space-y-4 min-w-0">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('authUsernameLabel')}
                </label>
                <div className="flex gap-2 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <span className="absolute inset-y-0 start-3 flex items-center text-xs text-slate-400 select-none">
                      @
                    </span>
                    <SafeInput
                      ref={usernameDraftRef}
                      type="text"
                      required
                      minLength={3}
                      value={usernameDraft}
                      onValueChange={setUsernameDraft}
                      placeholder={t('authUsernamePlaceholder')}
                      className="w-full ps-7 pe-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                    />
                  </div>
                  {profile.username && (
                    <button
                      type="button"
                      onClick={() => void handleCopyText('username', `@${profile.username}`)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedKey === 'username' ? t('copiedMsg') : t('copyBtn')}</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                  <span className="text-slate-500">{t('usernameHint')}</span>
                  {usernameDraftStatus === 'checking' && (
                    <span className="text-slate-500 font-medium">
                      {t('settingsCheckingUsername')}
                    </span>
                  )}
                  {usernameDraftStatus === 'available' && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-3 h-3" />
                      {t('usernameAvailable')}
                    </span>
                  )}
                  {usernameDraftStatus === 'taken' && (
                    <span className="text-red-600 font-semibold">{t('usernameTaken')}</span>
                  )}
                  {usernameDraftStatus === 'invalid' && (
                    <span className="text-amber-700 font-semibold">{t('usernameInvalid')}</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('recoveryCodeLabel')}
                </label>
                <div className="flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[170px]">
                    <SafeInput
                      ref={recoveryCodeDraftRef}
                      type={showRecoveryCode ? 'text' : 'password'}
                      required
                      minLength={4}
                      value={recoveryCodeDraft}
                      onValueChange={setRecoveryCodeDraft}
                      className="w-full px-3 pe-10 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecoveryCode((prev) => !prev)}
                      className="absolute inset-y-0 end-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showRecoveryCode ? t('hideCodeBtn') : t('showCodeBtn')}
                    >
                      {showRecoveryCode ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        'recovery',
                        flushFieldValue(recoveryCodeDraftRef, recoveryCodeDraft)
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedKey === 'recovery' ? t('copiedMsg') : t('copyBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecoveryCodeDraft(generateRecoveryCode())}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t('regenerateCodeBtn')}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">{t('recoveryCodeHint')}</p>
              </div>

              {credError && <p dir="auto" className="text-xs text-red-600">{credError}</p>}
              {credNotice && <p dir="auto" className="text-xs text-teal-700 font-semibold">{credNotice}</p>}

              <button
                type="submit"
                disabled={credSaving}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {credSaving ? '...' : t('claimUsernameBtn')}
              </button>
            </form>

            {/* Right: Password Change / Link Form */}
            <form onSubmit={(e) => void handleUpdatePassword(e)} className="space-y-4">
              <h3 className="text-xs font-bold text-slate-800">{t('changePasswordTitle')}</h3>
              {hasPasswordLogin && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    {t('currentPasswordLabel')}
                  </label>
                  <SafeInput
                    ref={currentPwRef}
                    type="password"
                    required
                    value={currentPw}
                    onValueChange={setCurrentPw}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    placeholder="••••••••"
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('newPasswordLabel')}
                </label>
                <SafeInput
                  ref={newPwRef}
                  type="password"
                  required
                  minLength={6}
                  value={newPw}
                  onValueChange={setNewPw}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  placeholder="••••••••"
                />
              </div>

              {pwError && <p dir="auto" className="text-xs text-red-600">{pwError}</p>}
              {pwNotice && <p dir="auto" className="text-xs text-teal-700 font-semibold">{pwNotice}</p>}

              <button
                type="submit"
                disabled={pwSaving}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {pwSaving ? '...' : t('updatePasswordBtn')}
              </button>
            </form>
          </div>
          </>
        )}
        </SettingsAccordionSection>

      {/* Support, Updates & Legal Policies */}
      <SettingsAccordionSection
        id="support"
        headerTestId="settings-section-toggle-support"
        icon={<FileText className="w-5 h-5 text-teal-700" />}
        title={t('settingsSupportLegalTitle')}
        statusBadge={
          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 font-mono-tabular">
            v{installedAppVersion}
          </span>
        }
        isOpen={openSections.support}
        onToggle={() => toggleSection('support')}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('settingsSupportLegalDesc')}
            </p>
            <p className="text-xs text-slate-500 font-mono-tabular">
              {t('settingsVersionLabel')}: v{installedAppVersion}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onCheckForUpdates}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>{t('settingsCheckUpdatesBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenContact}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-teal-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Headphones className="w-3.5 h-3.5 shrink-0" />
              <span>{t('contactUsBtn')}</span>
            </button>
          </div>
        </div>

        {manualCheckFeedback && (
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-3 py-2 rounded-lg">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{manualCheckFeedback}</span>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
          >
            {t('privacyPolicyTitle')}
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
          >
            {t('termsOfServiceTitle')}
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('disclaimer')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
          >
            {t('legalDisclaimerTitle')}
          </button>
        </div>
      </SettingsAccordionSection>
    </div>
  );
}
