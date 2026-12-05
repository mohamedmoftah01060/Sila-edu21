import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudUpload,
  Download,
  ExternalLink,
  Eye,
  FileJson,
  FolderCheck,
  HardDrive,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatAuthError } from '../lib/authErrors';
import { formatDateTime, formatLocalizedList } from '../lib/utils';
import {
  AUTO_BACKUP_SETTINGS_EVENT,
  AUTO_BACKUP_UPDATED_EVENT,
  AutoBackupIntervalMinutes,
  AutoBackupSettings,
  deleteVaultBackup,
  getAutoBackupSettings,
  listVaultBackups,
  LocalVaultBackupRecord,
  saveAutoBackupSettings,
  saveVaultBackup,
  syncEnvelopeToDriveAutoFile,
} from '../services/autoBackup';
import {
  buildPlatformBackupSnapshot,
  buildUserBackupSnapshot,
  deleteDriveBackupFile,
  downloadDriveBackupContent,
  DriveAuthExpiredError,
  DriveBackupFileInfo,
  listDriveBackupFiles,
  overwriteDriveBackup,
  parseBackupEnvelopeFromJson,
  RestoreBackupOptions,
  restorePlatformFromBackup,
  restoreUserAccountFromBackup,
  sanitizeDriveWebUrl,
  SilaBackupEnvelope,
  SilaBackupScope,
  SilaUserBackupData,
  triggerLocalBackupDownload,
  uploadNewDriveBackup,
  verifyBackupIntegrity,
} from '../services/googleDriveBackup';
import { DEFAULT_SUBSCRIPTION_SETTINGS } from '../services/silaData';
import {
  ActivityLog,
  AppReleaseConfig,
  ChatThread,
  ClassEnrollment,
  ContactLinksConfig,
  Listing,
  MarketplaceRating,
  PlatformFeatureFlagsConfig,
  RemoteVariablesConfig,
  ReviewRecord,
  SubscriptionRecord,
  SubscriptionSettings,
  UserProfile,
} from '../types/sila';

interface PlatformSnapshotInput {
  subscriptionSettings: SubscriptionSettings;
  appReleaseConfig: AppReleaseConfig;
  contactLinksConfig: ContactLinksConfig;
  featureFlagsConfig?: PlatformFeatureFlagsConfig;
  remoteVariablesConfig?: RemoteVariablesConfig;
  users: UserProfile[];
  subscriptions: SubscriptionRecord[];
  listings: Listing[];
  enrollments: ClassEnrollment[];
  reviews: ReviewRecord[];
  marketplaceRatings: MarketplaceRating[];
  chats: ChatThread[];
  activityLogs: ActivityLog[];
}

interface GoogleDriveBackupPanelProps {
  scope: SilaBackupScope;
  subscriptionSettings?: SubscriptionSettings;
  platformData?: PlatformSnapshotInput;
}

type ConfirmDialogState =
  | { kind: 'overwrite'; file: DriveBackupFileInfo }
  | { kind: 'delete'; file: DriveBackupFileInfo }
  | { kind: 'delete_vault'; record: LocalVaultBackupRecord }
  | {
      kind: 'restore';
      envelope: SilaBackupEnvelope;
      fileName: string;
      options: RestoreBackupOptions;
    }
  | null;

interface InspectedBackupState {
  sourceLabel: string;
  fileName: string;
  driveWebViewLink?: string;
  envelope: SilaBackupEnvelope;
  integrityValid: boolean;
}

function GoogleDriveLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GoogleDriveBackupPanel({
  scope,
  subscriptionSettings,
  platformData,
}: GoogleDriveBackupPanelProps) {
  const { lang, t } = useLanguage();
  const isNative = Capacitor.isNativePlatform();

  const {
    firebaseUser,
    profile,
    privateInfo,
    isSuperAdmin,
    googleDriveAccessToken,
    googleDriveConnectedEmail,
    connectGoogleDrive,
    disconnectGoogleDrive,
    clearGoogleDriveToken,
  } = useAuth();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [connecting, setConnecting] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [savingVaultNow, setSavingVaultNow] = useState(false);
  const [downloadingLocal, setDownloadingLocal] = useState(false);
  const [downloadingVaultId, setDownloadingVaultId] = useState<string | null>(null);
  const [downloadingInspected, setDownloadingInspected] = useState(false);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [files, setFiles] = useState<DriveBackupFileInfo[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const [vaultRecords, setVaultRecords] = useState<LocalVaultBackupRecord[]>([]);
  const [loadingVault, setLoadingVault] = useState(false);
  const [autoSettings, setAutoSettings] = useState<AutoBackupSettings>(() =>
    firebaseUser
      ? getAutoBackupSettings(firebaseUser.uid, scope)
      : { autoBackupEnabled: true, autoDriveSyncEnabled: true, intervalMinutes: 5 }
  );

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [inspectedBackup, setInspectedBackup] = useState<InspectedBackupState | null>(null);
  const [restoreOpts, setRestoreOpts] = useState<RestoreBackupOptions>({
    restoreProfile: true,
    restoreChildren: true,
    restoreListings: true,
    restoreCourseGroups: true,
    restorePlatformSettings: true,
    allowEmailMatchMigration: true,
  });

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const effectiveSubscriptionSettings =
    platformData?.subscriptionSettings ||
    subscriptionSettings ||
    DEFAULT_SUBSCRIPTION_SETTINGS;

  const loadVaultAndSettings = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingVault(true);
    try {
      setAutoSettings(getAutoBackupSettings(firebaseUser.uid, scope));
      const list = await listVaultBackups(firebaseUser.uid, scope);
      setVaultRecords(list);
    } finally {
      setLoadingVault(false);
    }
  }, [firebaseUser, scope]);

  useEffect(() => {
    void loadVaultAndSettings();
  }, [loadVaultAndSettings]);

  useEffect(() => {
    if (!firebaseUser) return;
    const onVaultUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ uid?: string; scope?: SilaBackupScope }>).detail;
      if (!detail || (detail.uid === firebaseUser.uid && detail.scope === scope)) {
        void loadVaultAndSettings();
      }
    };
    const onSettingsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ uid?: string; scope?: SilaBackupScope }>).detail;
      if (!detail || (detail.uid === firebaseUser.uid && detail.scope === scope)) {
        setAutoSettings(getAutoBackupSettings(firebaseUser.uid, scope));
      }
    };
    window.addEventListener(AUTO_BACKUP_UPDATED_EVENT, onVaultUpdated);
    window.addEventListener(AUTO_BACKUP_SETTINGS_EVENT, onSettingsUpdated);
    return () => {
      window.removeEventListener(AUTO_BACKUP_UPDATED_EVENT, onVaultUpdated);
      window.removeEventListener(AUTO_BACKUP_SETTINGS_EVENT, onSettingsUpdated);
    };
  }, [firebaseUser, scope, loadVaultAndSettings]);

  const formatDriveError = useCallback(
    (err: unknown): string => {
      if (err instanceof DriveAuthExpiredError) {
        clearGoogleDriveToken();
        return t('driveSessionExpiredErr');
      }
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const rawMsg = err instanceof Error ? err.message : String(err || '');

      if (code === 'auth/user-mismatch') {
        return t('driveUserMismatchErr');
      }
      if (code === 'auth/credential-already-in-use') {
        return t('driveCredentialInUseErr');
      }
      if (rawMsg.includes('auth/drive-token-missing')) {
        return t('drivePermissionDeniedErr');
      }
      if (code.startsWith('auth/') || rawMsg.includes('auth/')) {
        return formatAuthError(err, lang);
      }
      return rawMsg || t('unexpectedErrorMsg');
    },
    [clearGoogleDriveToken, lang, t]
  );

  const buildSnapshot = useCallback(async (): Promise<SilaBackupEnvelope> => {
    if (!firebaseUser) {
      throw new Error(t('mustSignInFirstErr'));
    }
    const email = privateInfo?.email || firebaseUser.email || '';
    if (scope === 'platform' && platformData) {
      return buildPlatformBackupSnapshot({
        uid: firebaseUser.uid,
        email,
        ...platformData,
      });
    }
    return buildUserBackupSnapshot({
      uid: firebaseUser.uid,
      email,
    });
  }, [firebaseUser, platformData, privateInfo?.email, scope, t]);

  const refreshFiles = useCallback(
    async (tokenOverride?: string) => {
      const token = tokenOverride || googleDriveAccessToken;
      if (!token) return;
      setLoadingFiles(true);
      setErrorMsg('');
      try {
        const list = await listDriveBackupFiles(token);
        const filtered =
          scope === 'platform'
            ? list
            : list.filter(
                (f) =>
                  !f.appProperties?.silaScope ||
                  f.appProperties.silaScope === 'user' ||
                  f.name.includes('user-rights') ||
                  f.name.includes('sila-auto-backup')
              );
        setFiles(filtered);
        setHasLoadedOnce(true);
      } catch (err) {
        setErrorMsg(formatDriveError(err));
      } finally {
        setLoadingFiles(false);
      }
    },
    [formatDriveError, googleDriveAccessToken, scope]
  );

  useEffect(() => {
    if (googleDriveAccessToken && !hasLoadedOnce) {
      void refreshFiles(googleDriveAccessToken);
    }
    if (!googleDriveAccessToken) {
      setFiles([]);
      setHasLoadedOnce(false);
    }
  }, [googleDriveAccessToken, hasLoadedOnce, refreshFiles]);

  const handleToggleAutoBackup = (enabled: boolean) => {
    if (!firebaseUser) return;
    const next = saveAutoBackupSettings(firebaseUser.uid, scope, {
      autoBackupEnabled: enabled,
    });
    setAutoSettings(next);
  };

  const handleToggleAutoDriveSync = (enabled: boolean) => {
    if (!firebaseUser) return;
    const next = saveAutoBackupSettings(firebaseUser.uid, scope, {
      autoDriveSyncEnabled: enabled,
    });
    setAutoSettings(next);
  };

  const handleIntervalChange = (minutes: AutoBackupIntervalMinutes) => {
    if (!firebaseUser) return;
    const next = saveAutoBackupSettings(firebaseUser.uid, scope, {
      intervalMinutes: minutes,
    });
    setAutoSettings(next);
  };

  const handleConnectDrive = async () => {
    setConnecting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const token = await connectGoogleDrive();
      setStatusMsg(t('driveConnectedSuccess'));
      await refreshFiles(token);
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleSaveInstantManualSnapshot = async () => {
    if (!firebaseUser) return;
    setSavingVaultNow(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const snapshot = await buildSnapshot();
      await saveVaultBackup({
        uid: firebaseUser.uid,
        scope,
        mode: 'manual',
        reason: 'manual',
        envelope: snapshot,
      });

      let driveSyncedNote = '';
      if (googleDriveAccessToken) {
        try {
          const syncRes = await syncEnvelopeToDriveAutoFile({
            accessToken: googleDriveAccessToken,
            uid: firebaseUser.uid,
            scope,
            envelope: snapshot,
            force: true,
          });
          if (syncRes.synced) {
            driveSyncedNote = t('driveSyncedSuffix');
            await refreshFiles(googleDriveAccessToken);
          }
        } catch (driveErr) {
          driveSyncedNote = t('driveSyncSkippedSuffix', {
            error: formatDriveError(driveErr),
          });
        }
      }

      await loadVaultAndSettings();
      setStatusMsg(
        t('savedInstantSnapshotMsg', {
          count: snapshot.summary.listings,
          note: driveSyncedNote,
        })
      );
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setSavingVaultNow(false);
    }
  };

  const handleCreateNewBackup = async () => {
    if (!googleDriveAccessToken) {
      await handleConnectDrive();
      return;
    }
    setBackingUp(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const snapshot = await buildSnapshot();
      const uploaded = await uploadNewDriveBackup(googleDriveAccessToken, snapshot);
      if (firebaseUser) {
        await saveVaultBackup({
          uid: firebaseUser.uid,
          scope,
          mode: 'manual',
          reason: 'manual',
          envelope: snapshot,
        });
      }
      setFiles((prev) => [uploaded, ...prev.filter((f) => f.id !== uploaded.id)]);
      setStatusMsg(t('savedDriveBackupMsg', { name: uploaded.name }));
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadLocal = async () => {
    setDownloadingLocal(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const snapshot = await buildSnapshot();
      if (firebaseUser) {
        await saveVaultBackup({
          uid: firebaseUser.uid,
          scope,
          mode: 'manual',
          reason: 'manual',
          envelope: snapshot,
        });
      }
      const res = await triggerLocalBackupDownload(snapshot);
      setStatusMsg(
        res.mode === 'native_downloads' && res.location
          ? t('backupSavedNativeMsg', { name: res.fileName, location: res.location })
          : t('backupDownloadedLocalMsg', { name: res.fileName })
      );
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setDownloadingLocal(false);
    }
  };

  const handleDownloadVaultRecord = async (rec: LocalVaultBackupRecord) => {
    if (downloadingVaultId) return;
    setDownloadingVaultId(rec.id);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await triggerLocalBackupDownload(rec.envelope);
      setStatusMsg(
        res.mode === 'native_downloads' && res.location
          ? t('vaultSavedNativeMsg', { name: res.fileName, location: res.location })
          : t('backupDownloadedSimpleMsg', { name: res.fileName })
      );
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setDownloadingVaultId(null);
    }
  };

  const handleDownloadInspectedBackup = async () => {
    if (!inspectedBackup || downloadingInspected) return;
    setDownloadingInspected(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await triggerLocalBackupDownload(inspectedBackup.envelope);
      setStatusMsg(
        res.mode === 'native_downloads' && res.location
          ? t('vaultSavedNativeMsg', { name: res.fileName, location: res.location })
          : t('backupDownloadedSimpleMsg', { name: res.fileName })
      );
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setDownloadingInspected(false);
    }
  };

  const openInspectionModal = async (params: {
    envelope: SilaBackupEnvelope;
    fileName: string;
    sourceLabel: string;
    driveWebViewLink?: string;
  }) => {
    const integrity = await verifyBackupIntegrity(params.envelope);
    setRestoreOpts({
      restoreProfile: true,
      restoreChildren: true,
      restoreListings: true,
      restoreCourseGroups: true,
      restorePlatformSettings: true,
      allowEmailMatchMigration: true,
    });
    setInspectedBackup({
      sourceLabel: params.sourceLabel,
      fileName: params.fileName,
      driveWebViewLink: params.driveWebViewLink,
      envelope: params.envelope,
      integrityValid: integrity.valid,
    });
  };

  const handleInspectFile = async (file: DriveBackupFileInfo) => {
    if (!googleDriveAccessToken) return;
    setBusyFileId(file.id);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const envelope = await downloadDriveBackupContent(googleDriveAccessToken, file.id);
      await openInspectionModal({
        envelope,
        fileName: file.name,
        sourceLabel: 'Google Drive',
        driveWebViewLink: file.webViewLink,
      });
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setBusyFileId(null);
    }
  };

  const handleInspectVaultRecord = async (record: LocalVaultBackupRecord) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      await openInspectionModal({
        envelope: record.envelope,
        fileName: `${record.mode === 'auto' ? 'auto' : 'manual'}-${record.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.json`,
        sourceLabel: t('localSafeVaultLabel'),
      });
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    }
  };

  const handleLocalJsonFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const text = await file.text();
      const envelope = parseBackupEnvelopeFromJson(text);
      await openInspectionModal({
        envelope,
        fileName: file.name,
        sourceLabel: t('localJsonFileLabel'),
      });
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    }
  };

  const formatRestoreResultMessage = (
    fileName: string,
    res: Awaited<ReturnType<typeof restoreUserAccountFromBackup>>
  ): string => {
    const parts: string[] = [];
    if (res.restoredProfile) parts.push(t('restorePartProfile'));
    if (res.restoredChildrenCount > 0) {
      parts.push(t('restorePartChildren', { count: res.restoredChildrenCount }));
    }
    if (res.restoredListingsCount > 0) {
      parts.push(t('restorePartListings', { count: res.restoredListingsCount }));
    }
    if (res.restoredCourseGroupsCount > 0) {
      parts.push(t('restorePartGroups', { count: res.restoredCourseGroupsCount }));
    }
    if (res.restoredPlatformSettingsCount > 0) {
      parts.push(t('restorePartSettings', { count: res.restoredPlatformSettingsCount }));
    }
    const mainText =
      parts.length > 0
        ? t('restoreSummaryMsg', {
            parts: formatLocalizedList(parts, lang, 'long'),
            name: fileName,
          })
        : t('restoreUpToDateMsg', { name: fileName });
    const extras: string[] = [];
    if (res.skippedExistingListingsCount > 0) {
      extras.push(t('restoreSkippedExistingExtra', { count: res.skippedExistingListingsCount }));
    }
    if (res.blockedByQuotaListingsCount > 0) {
      extras.push(t('restoreBlockedQuotaExtra', { count: res.blockedByQuotaListingsCount }));
    }
    return extras.length > 0
      ? `${mainText} (${formatLocalizedList(extras, lang, 'short')}).`
      : mainText;
  };

  const executeConfirmedAction = async () => {
    if (!confirmDialog || !firebaseUser) return;
    setConfirmBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      if (confirmDialog.kind === 'overwrite') {
        if (!googleDriveAccessToken) throw new DriveAuthExpiredError();
        const snapshot = await buildSnapshot();
        const updated = await overwriteDriveBackup(
          googleDriveAccessToken,
          confirmDialog.file.id,
          snapshot,
          confirmDialog.file.name
        );
        setFiles((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        setStatusMsg(t('backupUpdatedDriveMsg', { name: updated.name }));
      } else if (confirmDialog.kind === 'delete') {
        if (!googleDriveAccessToken) throw new DriveAuthExpiredError();
        await deleteDriveBackupFile(googleDriveAccessToken, confirmDialog.file.id);
        setFiles((prev) => prev.filter((item) => item.id !== confirmDialog.file.id));
        if (inspectedBackup?.fileName === confirmDialog.file.name) {
          setInspectedBackup(null);
        }
        setStatusMsg(t('backupDeletedDriveMsg', { name: confirmDialog.file.name }));
      } else if (confirmDialog.kind === 'delete_vault') {
        await deleteVaultBackup(firebaseUser.uid, scope, confirmDialog.record.id);
        await loadVaultAndSettings();
        setStatusMsg(t('vaultSnapshotDeletedMsg'));
      } else if (confirmDialog.kind === 'restore') {
        const currentEmail = privateInfo?.email || firebaseUser.email || '';
        const res =
          confirmDialog.envelope.backup_scope === 'platform'
            ? await restorePlatformFromBackup({
                adminUid: firebaseUser.uid,
                isSuperAdmin,
                currentProfile: profile,
                subscriptionSettings: effectiveSubscriptionSettings,
                contactLinksConfig: platformData?.contactLinksConfig,
                envelope: confirmDialog.envelope,
                options: confirmDialog.options,
              })
            : await restoreUserAccountFromBackup({
                uid: firebaseUser.uid,
                currentEmail,
                currentProfile: profile,
                isSuperAdmin,
                subscriptionSettings: effectiveSubscriptionSettings,
                envelope: confirmDialog.envelope,
                options: confirmDialog.options,
              });
        setStatusMsg(formatRestoreResultMessage(confirmDialog.fileName, res));
        setInspectedBackup(null);
      }
      setConfirmDialog(null);
    } catch (err) {
      setErrorMsg(formatDriveError(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  if (!firebaseUser || !isSuperAdmin || scope !== 'platform') return null;

  const userInspectData =
    inspectedBackup?.envelope.backup_scope === 'user'
      ? (inspectedBackup.envelope.data as SilaUserBackupData)
      : null;

  const currentEmailLower = (privateInfo?.email || firebaseUser.email || '').trim().toLowerCase();
  const canRestoreInspected =
    inspectedBackup &&
    inspectedBackup.integrityValid &&
    ((inspectedBackup.envelope.backup_scope === 'user' &&
      (inspectedBackup.envelope.owner_uid === firebaseUser.uid ||
        (Boolean(currentEmailLower) &&
          inspectedBackup.envelope.owner_email?.trim().toLowerCase() === currentEmailLower))) ||
      (inspectedBackup.envelope.backup_scope === 'platform' && isSuperAdmin));

  const inspectedOwnerDiffers =
    inspectedBackup &&
    inspectedBackup.envelope.backup_scope === 'user' &&
    inspectedBackup.envelope.owner_uid !== firebaseUser.uid;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 min-w-0">
      {/* Hidden File Input for Local JSON Restore */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleLocalJsonFileSelected(e)}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5 text-teal-700" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              {t('backupCenterTitle')}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('backupCenterDesc')}
            </p>
          </div>
        </div>

        {/* Connection Status & Official Google Drive Button */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {googleDriveAccessToken ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                <FolderCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span className="truncate max-w-[180px]" dir="ltr">
                  {googleDriveConnectedEmail || t('driveConnectedLabel')}
                </span>
              </div>
              <button
                type="button"
                onClick={disconnectGoogleDrive}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
                title={t('disconnectDriveTitle')}
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>{t('disconnectBtn')}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={connecting || isNative}
              onClick={() => void handleConnectDrive()}
              style={{
                backgroundColor: '#ffffff',
                borderColor: '#747775',
                color: '#1f1f1f',
              }}
              className="inline-flex items-center justify-center gap-2.5 min-h-[40px] px-4 py-2 rounded-full border text-xs font-semibold shadow-xs hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {connecting ? (
                <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
              ) : (
                <GoogleDriveLogo />
              )}
              <span>
                {connecting ? t('connectingDriveBtn') : t('connectDriveBtn')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Auto-Backup Status & Controls Card */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${
                autoSettings.autoBackupEnabled ? 'bg-emerald-600' : 'bg-slate-400'
              }`}
            />
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-bold text-slate-900">
                {autoSettings.autoBackupEnabled
                  ? t('autoBackupActiveTitle')
                  : t('autoBackupPausedTitle')}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-teal-700" />
                  {autoSettings.lastAutoBackupAt
                    ? t('lastAutoSaveLabel', {
                        date: formatDateTime(new Date(autoSettings.lastAutoBackupAt), lang),
                      })
                    : t('waitingAutoSnapshotLabel')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <History className="w-3.5 h-3.5 text-teal-700" />
                  {t('deviceVaultCountLabel', { count: vaultRecords.length })}
                </span>
                {googleDriveAccessToken && autoSettings.lastDriveSyncAt && (
                  <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                    <Cloud className="w-3.5 h-3.5" />
                    {t('driveSyncDateLabel', {
                      date: formatDateTime(new Date(autoSettings.lastDriveSyncAt), lang),
                    })}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={savingVaultNow}
            onClick={() => void handleSaveInstantManualSnapshot()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            {savingVaultNow ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{t('saveSnapshotNowBtn')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-teal-200/70 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={autoSettings.autoBackupEnabled}
              onChange={(e) => handleToggleAutoBackup(e.target.checked)}
              className="w-4 h-4 accent-teal-700 rounded cursor-pointer"
            />
            <span>{t('enableAutoSaveLabel')}</span>
          </label>

          {!isNative && (
            <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={autoSettings.autoDriveSyncEnabled}
                onChange={(e) => handleToggleAutoDriveSync(e.target.checked)}
                className="w-4 h-4 accent-teal-700 rounded cursor-pointer"
              />
              <span>{t('enableAutoDriveSyncLabel')}</span>
            </label>
          )}

          {autoSettings.autoBackupEnabled && (
            <div className="inline-flex items-center gap-1.5">
              <span className="text-[11px] text-slate-600 font-medium">
                {t('autoBackupIntervalLabel')}
              </span>
              {([5, 15, 30] as AutoBackupIntervalMinutes[]).map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleIntervalChange(mins)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    autoSettings.intervalMinutes === mins
                      ? 'bg-teal-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t('intervalMinutesShort', { mins })}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {isNative && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{t('nativeBackupNote')}</p>
        </div>
      )}

      {/* Primary Action Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        {!isNative && (
          <button
            type="button"
            disabled={backingUp || connecting}
            onClick={() => void handleCreateNewBackup()}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            {backingUp ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <CloudUpload className="w-4 h-4 shrink-0" />
            )}
            <span>
              {backingUp
                ? t('preparingUploadingBtn')
                : googleDriveAccessToken
                ? t('saveManualBackupDriveBtn')
                : t('connectAndSaveDriveBtn')}
            </span>
          </button>
        )}

        <button
          type="button"
          disabled={downloadingLocal}
          onClick={() => void handleDownloadLocal()}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          {downloadingLocal ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : (
            <Download className="w-4 h-4 text-teal-700 shrink-0" />
          )}
          <span>
            {downloadingLocal ? t('preparingBtn') : t('downloadLocalJsonBtn')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border border-teal-300 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-xs font-bold transition-colors cursor-pointer"
        >
          <Upload className="w-4 h-4 text-teal-700 shrink-0" />
          <span>{t('restoreFromJsonBtn')}</span>
        </button>

        {googleDriveAccessToken && (
          <button
            type="button"
            disabled={loadingFiles}
            onClick={() => void refreshFiles()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
            <span>{t('refreshDriveBtn')}</span>
          </button>
        )}
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div
          dir="auto"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div
          dir="auto"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{statusMsg}</span>
        </div>
      )}

      {/* Local Safe Vault Snapshots List */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <History className="w-4 h-4 text-teal-700 shrink-0" />
            <span>{t('localVaultTitle')}</span>
          </h3>
          <span className="text-[11px] font-semibold text-slate-500 font-mono-tabular">
            {vaultRecords.length}
          </span>
        </div>

        {loadingVault && vaultRecords.length === 0 ? (
          <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
            <span>{t('loadingLocalVault')}</span>
          </div>
        ) : vaultRecords.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 text-center space-y-1">
            <p className="text-xs font-semibold text-slate-700">
              {t('noVaultSnapshotsTitle')}
            </p>
            <p className="text-[11px] text-slate-500">
              {t('noVaultSnapshotsDesc')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white max-h-[340px] overflow-y-auto">
            {vaultRecords.map((rec) => (
              <div
                key={rec.id}
                className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                        rec.mode === 'manual'
                          ? 'bg-teal-50 text-teal-800 border-teal-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {rec.mode === 'manual'
                        ? t('backupModeManual')
                        : rec.reason === 'auto_interval'
                        ? t('backupModeAutoPeriodic')
                        : rec.reason === 'auto_exit'
                        ? t('backupModeAutoExit')
                        : t('backupModeAutoChange')}
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      {formatDateTime(new Date(rec.createdAt), lang)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>SHA-256</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <span className="font-mono-tabular">{formatBytes(rec.sizeBytes)}</span>
                    <span>
                      {t('statListingsLabel')}{' '}
                      <strong className="text-slate-800 font-mono-tabular">
                        {rec.summary.listings}
                      </strong>
                    </span>
                    <span>
                      {t('statChatsLabel')}{' '}
                      <strong className="text-slate-800 font-mono-tabular">
                        {rec.summary.chats}
                      </strong>
                    </span>
                    <span>
                      {t('statGroupsLabel')}{' '}
                      <strong className="text-slate-800 font-mono-tabular">
                        {rec.summary.course_groups}
                      </strong>
                    </span>
                    {rec.summary.children > 0 && (
                      <span>
                        {t('statChildrenLabel')}{' '}
                        <strong className="text-slate-800 font-mono-tabular">
                          {rec.summary.children}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleInspectVaultRecord(rec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-teal-700" />
                    <span>{t('inspectAndRestoreBtn')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingVaultId === rec.id}
                    onClick={() => void handleDownloadVaultRecord(rec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    {downloadingVaultId === rec.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-teal-700" />
                    )}
                    <span>{downloadingVaultId === rec.id ? t('downloadingLabel') : 'JSON'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDialog({ kind: 'delete_vault', record: rec })}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('deleteBtn')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Drive Files List */}
      {googleDriveAccessToken && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{t('driveBackupsHeading')}</span>
            </h3>
            <span className="text-[11px] font-semibold text-slate-500 font-mono-tabular">
              {files.length}
            </span>
          </div>

          {loadingFiles && files.length === 0 ? (
            <div className="p-6 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
              <span>{t('loadingDriveBackups')}</span>
            </div>
          ) : files.length === 0 ? (
            <div className="p-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 text-center space-y-1.5">
              <FileJson className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                {t('noDriveBackupsTitle')}
              </p>
              <p className="text-[11px] text-slate-500">
                {t('noDriveBackupsDesc')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {files.map((file) => {
                const isBusy = busyFileId === file.id;
                const safeLink = sanitizeDriveWebUrl(file.webViewLink);
                return (
                  <div
                    key={file.id}
                    className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <FileJson className="w-4 h-4 text-teal-700 shrink-0" />
                        <span
                          className="text-xs font-bold text-slate-900 font-mono-tabular break-all"
                          dir="ltr"
                        >
                          {file.name}
                        </span>
                        {file.appProperties?.silaChecksum && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>SHA-256</span>
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        <span className="font-mono-tabular">{formatBytes(file.size)}</span>
                        {file.modifiedTime && (
                          <span>
                            {t('updatedPrefixLabel')}{' '}
                            {formatDateTime(new Date(file.modifiedTime), lang)}
                          </span>
                        )}
                        {file.appProperties?.silaVersion && (
                          <span className="font-mono-tabular">
                            v{file.appProperties.silaVersion}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleInspectFile(file)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-teal-700" />
                        )}
                        <span>{t('inspectAndRestoreBtn')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDialog({ kind: 'overwrite', file })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50/60 hover:bg-teal-100 text-xs font-semibold text-teal-800 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t('overwriteBackupBtn')}</span>
                      </button>

                      {safeLink && (
                        <a
                          href={safeLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{t('openInDriveBtn')}</span>
                        </a>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDialog({ kind: 'delete', file })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('deleteBtn')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Inspected Backup Modal */}
      {inspectedBackup && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setInspectedBackup(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-4 my-auto max-h-[90dvh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  {t('inspectModalTitle')}
                </h3>
                <p className="text-xs font-mono-tabular text-slate-500 break-all" dir="ltr">
                  {inspectedBackup.fileName} ({inspectedBackup.sourceLabel})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedBackup(null)}
                aria-label={t('closeBtn')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Integrity Banner */}
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                inspectedBackup.integrityValid
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {inspectedBackup.integrityValid ? (
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 min-w-0">
                <p className="font-bold">
                  {inspectedBackup.integrityValid
                    ? t('integrityVerifiedTitle')
                    : t('integrityMismatchWarning')}
                </p>
                <p className="text-[11px] opacity-80 font-mono-tabular break-all" dir="ltr">
                  {inspectedBackup.envelope.integrity.sha256}
                </p>
              </div>
            </div>

            {inspectedOwnerDiffers && (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-950">
                {t('inspectedOwnerDiffersNote')}
              </div>
            )}

            {/* Snapshot Metadata & Counts */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('exportedAtLabel')}</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {formatDateTime(new Date(inspectedBackup.envelope.exported_at), lang)}
                </p>
              </div>
              {inspectedBackup.envelope.backup_scope === 'platform' && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">{t('usersStatLabel')}</p>
                  <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                    {inspectedBackup.envelope.summary.users ?? 0}
                  </p>
                </div>
              )}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('listingsStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspectedBackup.envelope.summary.listings}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('courseGroupsStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspectedBackup.envelope.summary.course_groups}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('subscriptionsStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspectedBackup.envelope.summary.subscriptions}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('chatsAgreementsStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspectedBackup.envelope.summary.chats}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('messagesStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspectedBackup.envelope.summary.messages}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('enrollmentsStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspectedBackup.envelope.summary.enrollments}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('notificationsReviewsStatLabel')}</p>
                <p className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {`${inspectedBackup.envelope.summary.notifications} / ${inspectedBackup.envelope.summary.reviews}`}
                </p>
              </div>
            </div>

            {typeof userInspectData?.private_info?.recovery_code === 'string' &&
              userInspectData.private_info.recovery_code.length > 0 && (
              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-teal-900">
                  {t('savedRecoveryCodeLabel')}
                </span>
                <span className="font-mono-tabular font-bold text-teal-900" dir="ltr">
                  {userInspectData.private_info.recovery_code}
                </span>
              </div>
            )}

            {/* Selective Restore Options */}
            {canRestoreInspected && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
                <p className="font-bold text-slate-800">
                  {t('chooseRestoreItemsLabel')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {inspectedBackup.envelope.backup_scope === 'user' ? (
                    <>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreOpts.restoreListings !== false}
                          onChange={(e) =>
                            setRestoreOpts((prev) => ({
                              ...prev,
                              restoreListings: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>
                          {t('restoreMissingListingsCount', {
                            count: inspectedBackup.envelope.summary.listings,
                          })}
                        </span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreOpts.restoreProfile !== false}
                          onChange={(e) =>
                            setRestoreOpts((prev) => ({
                              ...prev,
                              restoreProfile: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>{t('restoreProfileAttachmentsOpt')}</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreOpts.restoreChildren !== false}
                          onChange={(e) =>
                            setRestoreOpts((prev) => ({
                              ...prev,
                              restoreChildren: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>
                          {t('restoreChildrenCount', {
                            count: inspectedBackup.envelope.summary.children,
                          })}
                        </span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreOpts.restoreCourseGroups !== false}
                          onChange={(e) =>
                            setRestoreOpts((prev) => ({
                              ...prev,
                              restoreCourseGroups: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>
                          {t('restoreCourseGroupsCount', {
                            count: inspectedBackup.envelope.summary.course_groups,
                          })}
                        </span>
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreOpts.restorePlatformSettings !== false}
                          onChange={(e) =>
                            setRestoreOpts((prev) => ({
                              ...prev,
                              restorePlatformSettings: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>{t('restorePlatformSettingsOpt')}</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreOpts.restoreListings !== false}
                          onChange={(e) =>
                            setRestoreOpts((prev) => ({
                              ...prev,
                              restoreListings: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>{t('restoreAdminListingsOpt')}</span>
                      </label>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={downloadingInspected}
                onClick={() => void handleDownloadInspectedBackup()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
              >
                {downloadingInspected ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-teal-700" />
                )}
                <span>
                  {downloadingInspected
                    ? t('downloadingLabel')
                    : t('downloadJsonShortBtn')}
                </span>
              </button>

              {canRestoreInspected && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDialog({
                      kind: 'restore',
                      envelope: inspectedBackup.envelope,
                      fileName: inspectedBackup.fileName,
                      options: restoreOpts,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('restoreSelectedDataBtn')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Overwrite, Delete, or Restore */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!confirmBusy) setConfirmDialog(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmDialog.kind === 'delete' || confirmDialog.kind === 'delete_vault'
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  {confirmDialog.kind === 'overwrite'
                    ? t('confirmOverwriteTitle')
                    : confirmDialog.kind === 'delete'
                    ? t('confirmDeleteDriveTitle')
                    : confirmDialog.kind === 'delete_vault'
                    ? t('confirmDeleteVaultTitle')
                    : t('confirmRestoreTitle')}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {confirmDialog.kind === 'overwrite'
                    ? t('confirmOverwriteDesc', { name: confirmDialog.file.name })
                    : confirmDialog.kind === 'delete'
                    ? t('confirmDeleteDriveDesc', { name: confirmDialog.file.name })
                    : confirmDialog.kind === 'delete_vault'
                    ? t('confirmDeleteVaultDesc')
                    : t('confirmRestoreDesc', { name: confirmDialog.fileName })}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                {t('cancelBtn')}
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void executeConfirmedAction()}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  confirmDialog.kind === 'delete' || confirmDialog.kind === 'delete_vault'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {confirmBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {confirmDialog.kind === 'delete'
                    ? t('confirmDeleteDriveBtn')
                    : confirmDialog.kind === 'delete_vault'
                    ? t('confirmDeleteVaultBtn')
                    : confirmDialog.kind === 'overwrite'
                    ? t('confirmOverwriteBtn')
                    : t('confirmRestoreBtn')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
