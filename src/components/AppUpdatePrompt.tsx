import { useCallback, useEffect, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  APP_BUILD_ID,
  APP_VERSION,
  applyWebAppReloadUpdate,
  compareVersions,
  fetchWebServerVersion,
  ServerVersionManifest,
} from '../lib/appVersion';
import {
  applyDeltaUpdate,
  checkNativeCompatibility,
  DeltaDiffPlan,
  DeltaManifest,
  DeltaProgress,
  DeltaRollbackReport,
  diffDeltaManifests,
  fetchRemoteDeltaManifest,
  formatBytes,
  getLastDeltaRollbackReport,
  getLocalDeltaManifest,
  isDeviceInStagedRollout,
  NativeCompatibilityResult,
  reloadPreservingSession,
} from '../lib/deltaUpdater';
import { evaluateAppVersionGate } from '../lib/accountStatus';
import { downloadAttachment } from '../lib/storageUpload';
import { AppReleaseConfig } from '../types/sila';
import { SilaLogo } from './SilaLogo';

const DISMISSED_UPDATE_KEY = 'sila_dismissed_update_key';

interface AppUpdateManagerProps {
  releaseConfig: AppReleaseConfig;
  manualTriggerCount: number;
  canBypassAdminLockout?: boolean;
  onManualCheckResult?: (result: { status: 'up_to_date' | 'update_found'; version: string }) => void;
  onVersionDetected?: (version: string) => void;
}

export function AppUpdatePrompt({
  releaseConfig,
  manualTriggerCount,
  canBypassAdminLockout = false,
  onManualCheckResult,
  onVersionDetected,
}: AppUpdateManagerProps) {
  const { lang, t } = useLanguage();
  const isNative = Capacitor.isNativePlatform();

  const [installedVersion, setInstalledVersion] = useState<string>(APP_VERSION);
  const [serverManifest, setServerManifest] = useState<ServerVersionManifest | null>(null);
  const [localDeltaManifest, setLocalDeltaManifest] = useState<DeltaManifest | null>(null);
  const [remoteDeltaManifest, setRemoteDeltaManifest] = useState<DeltaManifest | null>(null);
  const [deltaPlan, setDeltaPlan] = useState<DeltaDiffPlan | null>(null);
  const [rolloutEligible, setRolloutEligible] = useState(true);
  const [nativeCompat, setNativeCompat] = useState<NativeCompatibilityResult>({ compatible: true });
  const [rollbackReport, setRollbackReport] = useState<DeltaRollbackReport | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string>(() => {
    try {
      return localStorage.getItem(DISMISSED_UPDATE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [forceShowModal, setForceShowModal] = useState(false);
  const [adminBypassedLockout, setAdminBypassedLockout] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [deltaProgress, setDeltaProgress] = useState<DeltaProgress | null>(null);
  const [updateError, setUpdateError] = useState('');

  // Resolve installed version (Native Android/iOS reads real package versionName via Capacitor App)
  useEffect(() => {
    let mounted = true;
    const resolveVersion = async () => {
      let resolvedVer = APP_VERSION;
      if (isNative) {
        try {
          const info = await CapacitorApp.getInfo();
          if (info?.version) {
            resolvedVer = info.version.replace(/^v/i, '');
          }
        } catch {
          // Fall back to bundled APP_VERSION
        }
      }
      if (mounted) {
        setInstalledVersion(resolvedVer);
        onVersionDetected?.(resolvedVer);
      }

      const prevRollback = await getLastDeltaRollbackReport();
      if (mounted && prevRollback) {
        setRollbackReport(prevRollback);
      }
    };
    void resolveVersion();
    return () => {
      mounted = false;
    };
  }, [isNative, onVersionDetected]);

  const checkManifest = useCallback(async (): Promise<{
    server: ServerVersionManifest | null;
    localDelta: DeltaManifest | null;
    remoteDelta: DeltaManifest | null;
    plan: DeltaDiffPlan | null;
    eligible: boolean;
    compat: NativeCompatibilityResult;
  }> => {
    const [server, localDelta, remoteDelta] = await Promise.all([
      isNative ? Promise.resolve(null) : fetchWebServerVersion(),
      getLocalDeltaManifest(),
      fetchRemoteDeltaManifest(),
    ]);

    if (server) setServerManifest(server);
    if (localDelta) setLocalDeltaManifest(localDelta);
    if (remoteDelta) setRemoteDeltaManifest(remoteDelta);

    const eligible = remoteDelta ? await isDeviceInStagedRollout(remoteDelta) : true;
    const compat = remoteDelta
      ? await checkNativeCompatibility(remoteDelta, installedVersion)
      : { compatible: true };

    setRolloutEligible(eligible);
    setNativeCompat(compat);

    const plan =
      remoteDelta &&
      (!localDelta || localDelta.buildId !== remoteDelta.buildId)
        ? diffDeltaManifests(localDelta, remoteDelta)
        : null;
    setDeltaPlan(plan);

    return { server, localDelta, remoteDelta, plan, eligible, compat };
  }, [isNative, installedVersion]);

  // Automatic update check on mount, window focus, visibility change, and every 5 min
  useEffect(() => {
    void checkManifest();

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkManifest();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const interval = window.setInterval(() => {
      void checkManifest();
    }, 5 * 60 * 1000);

    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(interval);
    };
  }, [checkManifest]);

  const activeLocalBuildId = localDeltaManifest?.buildId || APP_BUILD_ID;
  const deltaBundleOutdated =
    remoteDeltaManifest !== null &&
    remoteDeltaManifest.buildId !== activeLocalBuildId &&
    nativeCompat.compatible &&
    (deltaPlan ? deltaPlan.changedFiles > 0 : true);

  const webBundleOutdated =
    !isNative &&
    serverManifest !== null &&
    serverManifest.buildId !== activeLocalBuildId;

  const versionGate = evaluateAppVersionGate({
    installedVersion,
    minSupportedVersion: releaseConfig.min_supported_version,
    latestVersion: releaseConfig.latest_version,
    forceUpdate: releaseConfig.force_update,
    serverVersion: !isNative ? serverManifest?.version : null,
    deltaVersion: remoteDeltaManifest?.version || null,
  });

  const targetVersion = versionGate.effectiveTargetVersion;

  const versionUpgradeAvailable =
    compareVersions(installedVersion, targetVersion) < 0 ||
    (isNative && !nativeCompat.compatible && remoteDeltaManifest !== null);
  const belowMinSupported = versionGate.belowMinSupported;

  const hasDeltaOrWebUpdate = isNative
    ? versionUpgradeAvailable || (deltaBundleOutdated && rolloutEligible)
    : ((webBundleOutdated || deltaBundleOutdated) && rolloutEligible) || versionUpgradeAvailable;

  const isMandatory = versionGate.blocked || (releaseConfig.force_update && hasDeltaOrWebUpdate);

  const currentUpdateKey = `${targetVersion}|${releaseConfig.min_supported_version}|${remoteDeltaManifest?.buildId || serverManifest?.buildId || ''}`;

  // Handle manual "Check for Updates" trigger from footer
  useEffect(() => {
    if (manualTriggerCount <= 0) return;
    let active = true;

    const runManualCheck = async () => {
      const { server, localDelta, remoteDelta, plan, eligible, compat } = await checkManifest();
      if (!active) return;

      const localBuild = localDelta?.buildId || APP_BUILD_ID;
      const freshDeltaOutdated =
        remoteDelta !== null &&
        remoteDelta.buildId !== localBuild &&
        compat.compatible &&
        (plan ? plan.changedFiles > 0 : true);

      const freshWebOutdated =
        !isNative &&
        server !== null &&
        server.buildId !== localBuild;

      const freshTarget =
        remoteDelta && compareVersions(remoteDelta.version, releaseConfig.latest_version) > 0
          ? remoteDelta.version
          : !isNative && server && compareVersions(server.version, releaseConfig.latest_version) > 0
          ? server.version
          : releaseConfig.latest_version;

      const freshVersionUpgrade =
        compareVersions(installedVersion, freshTarget) < 0 ||
        (isNative && !compat.compatible && remoteDelta !== null);
      const found = isNative
        ? freshVersionUpgrade || (freshDeltaOutdated && eligible)
        : (freshWebOutdated || freshDeltaOutdated) && eligible || freshVersionUpgrade;

      if (found) {
        try {
          localStorage.removeItem(DISMISSED_UPDATE_KEY);
        } catch {
          // ignore
        }
        setDismissedKey('');
        setUpdateError('');
        setForceShowModal(true);
        onManualCheckResult?.({ status: 'update_found', version: freshTarget });
      } else {
        onManualCheckResult?.({ status: 'up_to_date', version: installedVersion });
      }
    };

    void runManualCheck();
    return () => {
      active = false;
    };
  }, [
    manualTriggerCount,
    checkManifest,
    isNative,
    releaseConfig.latest_version,
    installedVersion,
    onManualCheckResult,
  ]);

  useEffect(() => {
    if (!canBypassAdminLockout && adminBypassedLockout) {
      setAdminBypassedLockout(false);
    }
  }, [canBypassAdminLockout, adminBypassedLockout]);

  const shouldDisplay =
    !(canBypassAdminLockout && adminBypassedLockout && !forceShowModal) &&
    (isMandatory ||
      (hasDeltaOrWebUpdate && (forceShowModal || dismissedKey !== currentUpdateKey)));

  if (!shouldDisplay) return null;

  const handleDismiss = () => {
    if (isMandatory || applyingUpdate) return;
    try {
      localStorage.setItem(DISMISSED_UPDATE_KEY, currentUpdateKey);
    } catch {
      // ignore
    }
    setDismissedKey(currentUpdateKey);
    setForceShowModal(false);
  };

  const handleApplyDeltaOrReload = async () => {
    setUpdateError('');
    setApplyingUpdate(true);
    setDeltaProgress(null);

    try {
      if (remoteDeltaManifest && deltaBundleOutdated && nativeCompat.compatible) {
        await applyDeltaUpdate(remoteDeltaManifest, {
          onProgress: (p) => setDeltaProgress(p),
        });
        reloadPreservingSession();
        return;
      }
      await applyWebAppReloadUpdate();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setUpdateError(t('updateDownloadInterrupted', { msg: message }));
      setApplyingUpdate(false);
    }
  };

  const releaseNotes =
    lang === 'ar'
      ? releaseConfig.release_notes_ar || releaseConfig.release_notes_en
      : releaseConfig.release_notes_en || releaseConfig.release_notes_ar;

  const criticalReason =
    lang === 'ar'
      ? (releaseConfig.critical_reason_ar || releaseConfig.critical_reason_en || '').trim()
      : (releaseConfig.critical_reason_en || releaseConfig.critical_reason_ar || '').trim();

  const hasAndroidApkUrl = /^https?:\/\/.+/i.test(releaseConfig.android_update_url || '');

  const progressPercent =
    deltaProgress && deltaProgress.totalBytes > 0
      ? Math.min(100, Math.round((deltaProgress.downloadedBytes / deltaProgress.totalBytes) * 100))
      : deltaProgress?.phase === 'committing'
      ? 100
      : 10;

  const progressLabel = !deltaProgress
    ? ''
    : deltaProgress.phase === 'diffing'
    ? t('updateProgressDiffing')
    : deltaProgress.phase === 'reusing'
    ? t('updateProgressReusing')
    : deltaProgress.phase === 'downloading'
    ? t('updateProgressDownloading', {
        completed: deltaProgress.completedFiles,
        total: deltaProgress.totalFiles,
      })
    : deltaProgress.phase === 'verifying'
    ? t('updateProgressVerifying', {
        completed: deltaProgress.completedFiles,
        total: deltaProgress.totalFiles,
      })
    : t('updateProgressCommitting');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl my-auto max-h-[92dvh] flex flex-col min-w-0">
        {/* Top Accent Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
            isMandatory
              ? 'bg-amber-50 border-amber-200'
              : 'bg-teal-50/70 border-teal-100'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <SilaLogo size={28} />
            <div className="min-w-0">
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                  isMandatory ? 'text-amber-800' : 'text-teal-800'
                }`}
              >
                {isMandatory ? (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {isMandatory ? t('updateRequiredTitle') : t('updateDeltaBadge')}
                </span>
              </span>
            </div>
          </div>

          {!isMandatory && !applyingUpdate && (
            <button
              type="button"
              onClick={handleDismiss}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 cursor-pointer shrink-0"
              aria-label={t('updateLaterBtn')}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto min-w-0">
          <div className="space-y-1.5">
            <h2 id="app-update-title" className="text-lg font-bold text-slate-900">
              {isMandatory ? t('updateMandatoryTitle') : t('updateOptionalTitle')}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isMandatory ? t('updateMandatoryDesc') : t('updateOptionalDesc')}
            </p>
          </div>

          {/* Version transition strip */}
          <div
            dir="ltr"
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono-tabular"
          >
            <div className="text-slate-500">
              <span className="block text-[10px] uppercase tracking-wide">
                {t('updateCurrentLabel')}
              </span>
              <span className="font-semibold text-slate-700">v{installedVersion}</span>
            </div>
            <ArrowRight className="w-4 h-4 text-teal-600 shrink-0" />
            <div className="text-end">
              <span className="block text-[10px] uppercase tracking-wide text-teal-700">
                {t('updateLatestLabel')}
              </span>
              <span className="font-bold text-teal-800">v{targetVersion}</span>
            </div>
          </div>

          {/* Native Compatibility Warning (when Android APK must be updated first) */}
          {isNative && !nativeCompat.compatible && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                {t('updateNativeApkWarn', {
                  version: nativeCompat.requiredMinVersion || targetVersion,
                })}
              </span>
            </div>
          )}

          {/* Delta Size & Savings Summary */}
          {deltaPlan && remoteDeltaManifest && nativeCompat.compatible && (
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-950">
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{t('updateDeltaSummaryTitle')}</span>
                </span>
                {deltaPlan.savingsPercent > 0 && (
                  <span className="text-emerald-800 tabular-nums">
                    {t('updateSavingsPercent', { percent: deltaPlan.savingsPercent })}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-emerald-900">
                <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-emerald-100">
                  <span className="block text-slate-500">
                    {t('updateChangedFilesLabel')}
                  </span>
                  <span className="font-bold tabular-nums">
                    {deltaPlan.changedFiles} / {deltaPlan.totalFiles}
                  </span>
                </div>
                <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-emerald-100">
                  <span className="block text-slate-500">
                    {t('updateDeltaSizeLabel')}
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatBytes(deltaPlan.downloadBytes)}{' '}
                    <span className="font-normal text-slate-500">
                      / {formatBytes(deltaPlan.totalBytes)}
                    </span>
                  </span>
                </div>
              </div>
              {remoteDeltaManifest.signature && (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-800 font-semibold pt-0.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{t('updateSignedBadge')}</span>
                </div>
              )}
            </div>
          )}

          {/* Live Delta Progress Bar */}
          {applyingUpdate && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700">
                <span className="truncate">{progressLabel}</span>
                <span className="tabular-nums shrink-0">{progressPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-teal-700 transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              {deltaProgress?.currentFile && (
                <p dir="ltr" className="text-[10px] font-mono text-slate-500 truncate">
                  {deltaProgress.currentFile}
                </p>
              )}
            </div>
          )}

          {/* Release Notes */}
          {releaseNotes && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
              <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>{t('updateWhatsNewLabel')}</span>
              </p>
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {releaseNotes}
              </p>
            </div>
          )}

          {/* Previous Auto-Rollback Diagnostic Notice (if any) */}
          {rollbackReport && (
            <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold">{t('updateRollbackNoticeTitle')}</p>
                <p className="opacity-90 break-words">{rollbackReport.reason}</p>
              </div>
            </div>
          )}

          <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200/80 text-[11px] text-teal-900 leading-relaxed flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <span>{t('updateSafeSessionNote')}</span>
          </div>

          {updateError && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span className="break-words">{updateError}</span>
            </div>
          )}

          {isMandatory && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">
                  {belowMinSupported
                    ? t('updateBelowMinError', {
                        installed: installedVersion,
                        min: releaseConfig.min_supported_version,
                      })
                    : t('updateMandatoryAdminNote')}
                </p>
                {criticalReason && (
                  <p dir="auto" className="text-amber-900 leading-relaxed whitespace-pre-line">
                    {criticalReason}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-1 flex flex-col gap-2">
            {isNative ? (
              <>
                {deltaBundleOutdated && nativeCompat.compatible && (
                  <button
                    type="button"
                    disabled={applyingUpdate}
                    onClick={() => void handleApplyDeltaOrReload()}
                    className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-4 h-4 shrink-0 ${applyingUpdate ? 'animate-spin' : ''}`} />
                    <span>
                      {applyingUpdate
                        ? t('updateApplyingBtn')
                        : updateError
                        ? t('updateResumeBtn')
                        : t('updateApplyDeltaBtn')}
                    </span>
                  </button>
                )}

                {hasAndroidApkUrl && versionUpgradeAvailable && (
                  <button
                    type="button"
                    disabled={downloadingApk}
                    onClick={async () => {
                      setUpdateError('');
                      setDownloadingApk(true);
                      try {
                        const targetVer = (releaseConfig.latest_version || 'latest').replace(/[^a-zA-Z0-9._-]/g, '');
                        await downloadAttachment(
                          releaseConfig.android_update_url!,
                          `sila-edu-v${targetVer}.apk`
                        );
                      } catch (err) {
                        const msg = err instanceof Error && err.message ? err.message : String(err);
                        setUpdateError(t('updateApkDownloadFailed', { msg }));
                      } finally {
                        setDownloadingApk(false);
                      }
                    }}
                    className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors ${
                      deltaBundleOutdated && nativeCompat.compatible
                        ? 'border border-slate-300 hover:bg-slate-50 text-slate-800'
                        : 'bg-teal-700 hover:bg-teal-800 text-white'
                    }`}
                  >
                    {downloadingApk ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {downloadingApk
                        ? t('updateStartDownloadBtn')
                        : t('updateDownloadApkBtn')}
                    </span>
                  </button>
                )}

                {!deltaBundleOutdated && !hasAndroidApkUrl && (
                  <button
                    type="button"
                    disabled={applyingUpdate}
                    onClick={() => void handleApplyDeltaOrReload()}
                    className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-4 h-4 shrink-0 ${applyingUpdate ? 'animate-spin' : ''}`} />
                    <span>{t('updateRefreshNowBtn')}</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={() => void handleApplyDeltaOrReload()}
                className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-4 h-4 shrink-0 ${applyingUpdate ? 'animate-spin' : ''}`} />
                <span>
                  {applyingUpdate
                    ? t('updateApplyingBtn')
                    : updateError
                    ? t('updateRetryResumeBtn')
                    : deltaPlan
                    ? t('updateFilesBtn', { size: formatBytes(deltaPlan.downloadBytes) })
                    : t('updateNowBtn')}
                </span>
              </button>
            )}

            {!isMandatory && !applyingUpdate && (
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full py-2 px-4 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xs font-semibold cursor-pointer transition-colors"
              >
                {t('updateRemindLaterBtn')}
              </button>
            )}

            {isMandatory && canBypassAdminLockout && !applyingUpdate && (
              <button
                type="button"
                onClick={() => {
                  if (!canBypassAdminLockout) return;
                  setForceShowModal(false);
                  setAdminBypassedLockout(true);
                }}
                className="w-full py-2 px-4 rounded-xl border border-amber-300 bg-amber-50/70 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer transition-colors"
              >
                {t('updateAdminBypassBtn')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
