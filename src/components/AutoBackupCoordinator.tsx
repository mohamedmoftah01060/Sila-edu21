import { useCallback, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  AUTO_BACKUP_SETTINGS_EVENT,
  getAutoBackupSettings,
  saveAutoBackupSettings,
  saveVaultBackup,
  syncEnvelopeToDriveAutoFile,
  TRIGGER_MANUAL_BACKUP_EVENT,
  VaultBackupMode,
  VaultBackupReason,
} from '../services/autoBackup';
import {
  buildPlatformBackupSnapshot,
  DriveAuthExpiredError,
} from '../services/googleDriveBackup';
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

export interface AutoBackupPlatformInput {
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

interface AutoBackupCoordinatorProps {
  dataSignature: string;
  isSuperAdmin: boolean;
  platformData?: AutoBackupPlatformInput;
}

const CHANGE_DEBOUNCE_MS = 8000;
const DRIVE_MIN_SYNC_GAP_MS = 120000;

export function AutoBackupCoordinator({
  dataSignature,
  isSuperAdmin,
  platformData,
}: AutoBackupCoordinatorProps) {
  const {
    firebaseUser,
    isEmailVerified,
    profile,
    privateInfo,
    googleDriveAccessToken,
    clearGoogleDriveToken,
  } = useAuth();

  const runningRef = useRef(false);
  const lastProcessedSigRef = useRef('');
  const lastDriveAttemptRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const platformDataRef = useRef(platformData);
  platformDataRef.current = platformData;
  const dataSignatureRef = useRef(dataSignature);
  dataSignatureRef.current = dataSignature;

  // Strictly Super Admin only — clients/regular users never run backups
  const isEligible = Boolean(
    isSuperAdmin && firebaseUser && isEmailVerified && profile && platformData
  );

  const runPlatformBackup = useCallback(
    async (mode: VaultBackupMode, reason: VaultBackupReason) => {
      if (
        !isSuperAdmin ||
        !firebaseUser ||
        !isEmailVerified ||
        !profile ||
        !platformDataRef.current
      ) {
        return;
      }
      if (runningRef.current) return;

      const settings = getAutoBackupSettings(firebaseUser.uid, 'platform');
      if (mode === 'auto' && !settings.autoBackupEnabled) return;

      runningRef.current = true;
      try {
        const email = privateInfo?.email || firebaseUser.email || '';
        const envelope = await buildPlatformBackupSnapshot({
          uid: firebaseUser.uid,
          email,
          ...platformDataRef.current,
        });

        await saveVaultBackup({
          uid: firebaseUser.uid,
          scope: 'platform',
          mode,
          reason,
          envelope,
        });

        lastProcessedSigRef.current = dataSignatureRef.current;

        // Auto-sync to Admin Google Drive when connected and enabled
        if (googleDriveAccessToken && settings.autoDriveSyncEnabled) {
          const now = Date.now();
          const gapOk =
            mode === 'manual' || now - lastDriveAttemptRef.current >= DRIVE_MIN_SYNC_GAP_MS;
          if (gapOk) {
            lastDriveAttemptRef.current = now;
            try {
              await syncEnvelopeToDriveAutoFile({
                accessToken: googleDriveAccessToken,
                uid: firebaseUser.uid,
                scope: 'platform',
                envelope,
                force: mode === 'manual',
              });
            } catch (err) {
              if (err instanceof DriveAuthExpiredError) {
                clearGoogleDriveToken();
              }
              saveAutoBackupSettings(firebaseUser.uid, 'platform', {
                lastDriveError:
                  err instanceof Error ? err.message : 'Google Drive auto-sync failed.',
              });
            }
          }
        }
      } catch {
        // Non-blocking background snapshot; manual tools surface explicit errors
      } finally {
        runningRef.current = false;
      }
    },
    [
      clearGoogleDriveToken,
      firebaseUser,
      googleDriveAccessToken,
      isEmailVerified,
      isSuperAdmin,
      privateInfo?.email,
      profile,
    ]
  );

  // Debounced auto-save whenever platform data changes (Admin only)
  useEffect(() => {
    if (!isEligible) return;

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      void runPlatformBackup('auto', 'auto_change');
    }, CHANGE_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [dataSignature, isEligible, runPlatformBackup]);

  // Periodic interval auto-save (Admin only)
  useEffect(() => {
    if (!isEligible || !firebaseUser) return;

    let timerId: number | null = null;
    const setupTimer = () => {
      if (timerId !== null) window.clearInterval(timerId);
      const settings = getAutoBackupSettings(firebaseUser.uid, 'platform');
      if (!settings.autoBackupEnabled) return;
      const ms = Math.max(1, settings.intervalMinutes) * 60 * 1000;
      timerId = window.setInterval(() => {
        void runPlatformBackup('auto', 'auto_interval');
      }, ms);
    };

    setupTimer();
    const onSettingsChanged = () => setupTimer();
    window.addEventListener(AUTO_BACKUP_SETTINGS_EVENT, onSettingsChanged);
    return () => {
      if (timerId !== null) window.clearInterval(timerId);
      window.removeEventListener(AUTO_BACKUP_SETTINGS_EVENT, onSettingsChanged);
    };
  }, [isEligible, firebaseUser, runPlatformBackup]);

  // Flush snapshot when admin leaves or backgrounds the app
  useEffect(() => {
    if (!isEligible) return;

    const handleVisibilityOrExit = () => {
      if (document.visibilityState === 'hidden') {
        if (lastProcessedSigRef.current !== dataSignatureRef.current) {
          void runPlatformBackup('auto', 'auto_exit');
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrExit);
    window.addEventListener('pagehide', handleVisibilityOrExit);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrExit);
      window.removeEventListener('pagehide', handleVisibilityOrExit);
    };
  }, [isEligible, runPlatformBackup]);

  // Listen for manual admin backup trigger
  useEffect(() => {
    if (!isEligible) return;
    const onManualTrigger = () => {
      void runPlatformBackup('manual', 'manual');
    };
    window.addEventListener(TRIGGER_MANUAL_BACKUP_EVENT, onManualTrigger);
    return () => {
      window.removeEventListener(TRIGGER_MANUAL_BACKUP_EVENT, onManualTrigger);
    };
  }, [isEligible, runPlatformBackup]);

  return null;
}
