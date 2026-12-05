import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { compareVersions } from './appVersion';

export interface DeltaManifestFileEntry {
  hash: string;
  size: number;
}

export interface DeltaManifest {
  version: string;
  buildId: string;
  builtAt?: string;
  algorithm: 'sha256';
  minNativeVersion?: string;
  maxNativeVersion?: string;
  rolloutPercentage?: number;
  totalSize: number;
  fileCount: number;
  files: Record<string, DeltaManifestFileEntry>;
  signatureAlg?: string;
  signature?: string;
}

export interface DeltaDiffPlan {
  unchangedPaths: string[];
  changedOrAddedPaths: string[];
  removedPaths: string[];
  totalFiles: number;
  changedFiles: number;
  totalBytes: number;
  downloadBytes: number;
  savedBytes: number;
  savingsPercent: number;
}

export interface DeltaProgress {
  phase: 'diffing' | 'reusing' | 'downloading' | 'verifying' | 'committing';
  completedFiles: number;
  totalFiles: number;
  downloadedBytes: number;
  totalBytes: number;
  currentFile?: string;
}

export interface DeltaUpdateResult {
  buildId: string;
  downloadedFiles: number;
  reusedFiles: number;
  resumedFiles: number;
  downloadedBytes: number;
  savedBytes: number;
}

export interface DeltaRollbackReport {
  buildId: string;
  reason: string;
  timestamp: string;
}

export interface NativeCompatibilityResult {
  compatible: boolean;
  reason?: 'native_too_old' | 'native_too_new';
  requiredMinVersion?: string;
  installedNativeVersion?: string;
}

interface DeltaLocalState {
  activeBuildId?: string;
  activeManifest?: DeltaManifest;
  previousBuildId?: string;
  previousManifest?: DeltaManifest;
  pendingBootBuildId?: string;
  bootAttempts?: number;
  lastRollbackReport?: DeltaRollbackReport;
}

interface SilaDeltaUpdatePluginInterface {
  getLocalManifest(): Promise<{
    manifestJson: string;
    source: 'ota' | 'bundled' | 'none';
    activePath: string;
    activeBuildId: string;
  }>;
  applyDeltaUpdate(options: {
    baseUrl: string;
    manifestJson: string;
    publicKeyPem?: string;
  }): Promise<{
    buildId: string;
    activePath: string;
    downloadedFiles: number;
    reusedFiles: number;
    resumedFiles: number;
    downloadedBytes: number;
  }>;
  markBootHealthy(): Promise<void>;
  rollbackToPrevious(options?: { reason?: string }): Promise<{ restored: 'backup' | 'bundled' }>;
  getRollbackReport(): Promise<{
    buildId: string;
    reason: string;
    timestamp: string;
  } | null>;
  addListener(
    eventName: 'deltaProgress',
    listenerFunc: (progress: DeltaProgress) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const SilaDeltaUpdate = registerPlugin<SilaDeltaUpdatePluginInterface>('SilaDeltaUpdate');

const DELTA_ACTIVE_CACHE = 'sila-delta-active-v1';
const DELTA_BACKUP_CACHE = 'sila-delta-backup-v1';
const DELTA_STAGING_PREFIX = 'sila-delta-staging-';
const DELTA_STATE_KEY = 'sila_delta_state_v1';
const DEVICE_INSTALL_ID_KEY = 'sila_device_install_id';
const DEFAULT_NATIVE_DELTA_BASE_URL =
  'https://ais-pre-orxjruj4lzjw2bjrbvdquo-673363937547.europe-west3.run.app';

let cleanupBootWatchers: (() => void) | null = null;

export function resolveDeltaBaseUrl(overrideUrl?: string): string {
  if (overrideUrl && /^https:\/\/.+/i.test(overrideUrl.trim())) {
    return overrideUrl.trim().replace(/\/+$/, '');
  }
  if (!Capacitor.isNativePlatform() && typeof window !== 'undefined') {
    return window.location.origin;
  }
  const envUrl = import.meta.env.VITE_DELTA_UPDATE_BASE_URL;
  if (typeof envUrl === 'string' && /^https:\/\/.+/i.test(envUrl.trim())) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  return DEFAULT_NATIVE_DELTA_BASE_URL;
}

export function getPinnedDeltaPublicKey(): string {
  const key = import.meta.env.VITE_DELTA_PUBLIC_KEY;
  if (typeof key !== 'string') return '';
  const normalized = key
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();
  if (
    normalized.includes('-----BEGIN PUBLIC KEY-----') &&
    normalized.includes('-----END PUBLIC KEY-----')
  ) {
    return normalized;
  }
  return '';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isSafeAssetPath(relPath: string): boolean {
  return (
    typeof relPath === 'string' &&
    relPath.startsWith('/') &&
    relPath.length >= 2 &&
    !relPath.includes('..') &&
    !relPath.includes('\\') &&
    !relPath.includes('\0')
  );
}

function readLocalState(): DeltaLocalState {
  try {
    const raw = localStorage.getItem(DELTA_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DeltaLocalState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalState(next: DeltaLocalState): void {
  try {
    localStorage.setItem(DELTA_STATE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota restrictions
  }
}

export async function getLastDeltaRollbackReport(): Promise<DeltaRollbackReport | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const nativeReport = await SilaDeltaUpdate.getRollbackReport();
      if (nativeReport && nativeReport.reason) {
        return nativeReport;
      }
    } catch {
      // Ignore native query failure
    }
  }
  return readLocalState().lastRollbackReport ?? null;
}

function getCryptoApi(): Crypto | undefined {
  if (typeof window !== 'undefined' && window.crypto) return window.crypto;
  if (typeof globalThis !== 'undefined' && globalThis.crypto) return globalThis.crypto;
  return undefined;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const cryptoApi = getCryptoApi();
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto subtle API unavailable');
  }
  const hashBuffer = await cryptoApi.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildCanonicalSigningPayload(manifest: DeltaManifest): string {
  const sortedFiles: Record<string, { hash: string; size: number }> = {};
  for (const key of Object.keys(manifest.files || {}).sort()) {
    const entry = manifest.files[key];
    sortedFiles[key] = {
      hash: String(entry.hash).toLowerCase(),
      size: Number(entry.size),
    };
  }
  return JSON.stringify({
    version: String(manifest.version),
    buildId: String(manifest.buildId),
    builtAt: String(manifest.builtAt || ''),
    algorithm: 'sha256',
    minNativeVersion: String(manifest.minNativeVersion || '1.0.0'),
    maxNativeVersion: manifest.maxNativeVersion ? String(manifest.maxNativeVersion) : null,
    rolloutPercentage: Number(manifest.rolloutPercentage ?? 100),
    totalSize: Number(manifest.totalSize),
    fileCount: Number(manifest.fileCount),
    files: sortedFiles,
  });
}

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const decode =
    typeof window !== 'undefined' && typeof window.atob === 'function'
      ? window.atob.bind(window)
      : typeof globalThis.atob === 'function'
      ? globalThis.atob.bind(globalThis)
      : null;
  if (!decode) {
    throw new Error('Base64 decoder unavailable');
  }
  const bin = decode(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function spkiPemToArrayBuffer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const bytes = base64ToUint8Array(body);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Converts an ASN.1 DER-encoded ECDSA (P-256) signature into the 64-byte IEEE P1363 (r || s)
 * format required by Web Crypto's SubtleCrypto.verify().
 */
function derEcdsaToP1363(derBytes: Uint8Array, coordinateSize = 32): Uint8Array {
  if (derBytes.length < 8 || derBytes[0] !== 0x30) {
    throw new Error('Invalid DER ECDSA signature header');
  }
  let offset = 2;
  if ((derBytes[1] & 0x80) !== 0) {
    const lenBytes = derBytes[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (derBytes[offset] !== 0x02) throw new Error('Invalid DER r integer marker');
  const rLen = derBytes[offset + 1];
  const rStart = offset + 2;
  const rBytes = derBytes.subarray(rStart, rStart + rLen);

  const sMarkerOffset = rStart + rLen;
  if (derBytes[sMarkerOffset] !== 0x02) throw new Error('Invalid DER s integer marker');
  const sLen = derBytes[sMarkerOffset + 1];
  const sStart = sMarkerOffset + 2;
  const sBytes = derBytes.subarray(sStart, sStart + sLen);

  const out = new Uint8Array(coordinateSize * 2);
  const copyTrimmed = (src: Uint8Array, dstOffset: number) => {
    let start = 0;
    while (start < src.length && src[start] === 0 && src.length - start > coordinateSize) {
      start += 1;
    }
    const trimmed = src.subarray(start);
    if (trimmed.length > coordinateSize) {
      throw new Error('DER coordinate exceeds P-256 field size');
    }
    out.set(trimmed, dstOffset + (coordinateSize - trimmed.length));
  };

  copyTrimmed(rBytes, 0);
  copyTrimmed(sBytes, coordinateSize);
  return out;
}

/**
 * Verifies ECDSA P-256 digital signature on the manifest.
 * Fail-closed in production: when `isProd` is true (default `import.meta.env.PROD`),
 * missing `VITE_DELTA_PUBLIC_KEY`, missing signature, or invalid signature are all rejected.
 * Dev builds without a pinned key allow unsigned manifests for local iteration only.
 */
export async function verifyManifestSignature(
  manifest: DeltaManifest,
  publicKeyPem = getPinnedDeltaPublicKey(),
  options?: { isProd?: boolean }
): Promise<{ valid: boolean; enforced: boolean; reason?: string }> {
  const isProd =
    typeof options?.isProd === 'boolean'
      ? options.isProd
      : Boolean((import.meta as { env?: { PROD?: boolean } })?.env?.PROD);

  if (!publicKeyPem) {
    if (isProd) {
      return {
        valid: false,
        enforced: true,
        reason: 'Missing VITE_DELTA_PUBLIC_KEY in production build (fail-closed)',
      };
    }
    return { valid: true, enforced: false };
  }
  if (!manifest.signature) {
    return { valid: false, enforced: true, reason: 'Missing manifest digital signature' };
  }
  const cryptoApi = getCryptoApi();
  if (!cryptoApi?.subtle) {
    return { valid: false, enforced: true, reason: 'Web Crypto unavailable for signature check' };
  }

  try {
    const spkiBuf = spkiPemToArrayBuffer(publicKeyPem);
    const key = await cryptoApi.subtle.importKey(
      'spki',
      spkiBuf,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const canonicalBytes = new TextEncoder().encode(buildCanonicalSigningPayload(manifest));
    const derSig = base64ToUint8Array(manifest.signature);
    const p1363Sig = derEcdsaToP1363(derSig, 32);
    const sigBuf = p1363Sig.buffer.slice(
      p1363Sig.byteOffset,
      p1363Sig.byteOffset + p1363Sig.byteLength
    ) as ArrayBuffer;

    const ok = await cryptoApi.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigBuf,
      canonicalBytes
    );
    return ok
      ? { valid: true, enforced: true }
      : { valid: false, enforced: true, reason: 'ECDSA signature verification failed' };
  } catch (err) {
    return {
      valid: false,
      enforced: true,
      reason: err instanceof Error ? err.message : 'Invalid signature format',
    };
  }
}

export function getOrCreateDeviceInstallId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_INSTALL_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    const created = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    localStorage.setItem(DEVICE_INSTALL_ID_KEY, created);
    return created;
  } catch {
    return 'ephemeral-device-id';
  }
}

/**
 * Deterministic per-device percentage bucketing (0..99) for staged rollout control.
 */
export async function isDeviceInStagedRollout(manifest: DeltaManifest): Promise<boolean> {
  const pct = Number(manifest.rolloutPercentage ?? 100);
  if (!Number.isFinite(pct) || pct >= 100) return true;
  if (pct <= 0) return false;

  const installId = getOrCreateDeviceInstallId();
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const input = new TextEncoder().encode(`${installId}:${manifest.buildId}`);
    const digest = await window.crypto.subtle.digest('SHA-256', input);
    const view = new DataView(digest);
    const bucket = view.getUint32(0, false) % 100;
    return bucket < pct;
  }
  return true;
}

/**
 * Prevents loading a web/OTA update that targets an incompatible Capacitor native APK binary.
 */
export async function checkNativeCompatibility(
  manifest: DeltaManifest,
  installedNativeVersionOverride?: string
): Promise<NativeCompatibilityResult> {
  if (!Capacitor.isNativePlatform()) {
    return { compatible: true };
  }

  let installedNative = installedNativeVersionOverride || manifest.version;
  if (!installedNativeVersionOverride) {
    try {
      const info = await CapacitorApp.getInfo();
      if (info?.version) {
        installedNative = info.version.replace(/^v/i, '');
      }
    } catch {
      // Fallback
    }
  }

  if (manifest.minNativeVersion && compareVersions(installedNative, manifest.minNativeVersion) < 0) {
    return {
      compatible: false,
      reason: 'native_too_old',
      requiredMinVersion: manifest.minNativeVersion,
      installedNativeVersion: installedNative,
    };
  }

  if (manifest.maxNativeVersion && compareVersions(installedNative, manifest.maxNativeVersion) > 0) {
    return {
      compatible: false,
      reason: 'native_too_new',
      requiredMinVersion: manifest.minNativeVersion,
      installedNativeVersion: installedNative,
    };
  }

  return { compatible: true, installedNativeVersion: installedNative };
}

function isValidDeltaManifest(data: unknown): data is DeltaManifest {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<DeltaManifest>;
  if (
    typeof candidate.version !== 'string' ||
    typeof candidate.buildId !== 'string' ||
    !candidate.files ||
    typeof candidate.files !== 'object'
  ) {
    return false;
  }
  if (!candidate.files['/index.html']) return false;
  for (const [key, entry] of Object.entries(candidate.files)) {
    if (!isSafeAssetPath(key)) return false;
    if (!entry || typeof entry.hash !== 'string' || typeof entry.size !== 'number') {
      return false;
    }
  }
  return true;
}

export async function fetchRemoteDeltaManifest(baseUrl?: string): Promise<DeltaManifest | null> {
  try {
    const root = resolveDeltaBaseUrl(baseUrl);
    const res = await fetch(`${root}/delta-manifest.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!isValidDeltaManifest(data)) return null;

    const sigCheck = await verifyManifestSignature(data);
    if (!sigCheck.valid) {
      console.error('[DeltaUpdater] Rejected manifest signature:', sigCheck.reason);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export async function getLocalDeltaManifest(): Promise<DeltaManifest | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await SilaDeltaUpdate.getLocalManifest();
      if (!res?.manifestJson) return null;
      const parsed = JSON.parse(res.manifestJson) as unknown;
      return isValidDeltaManifest(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  const state = readLocalState();
  if (state.activeManifest && isValidDeltaManifest(state.activeManifest)) {
    return state.activeManifest;
  }

  try {
    const res = await fetch('/delta-manifest.json', { cache: 'default' });
    if (!res.ok) return null;
    const parsed = (await res.json()) as unknown;
    return isValidDeltaManifest(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function diffDeltaManifests(
  localManifest: DeltaManifest | null,
  remoteManifest: DeltaManifest
): DeltaDiffPlan {
  const unchangedPaths: string[] = [];
  const changedOrAddedPaths: string[] = [];
  const removedPaths: string[] = [];

  let totalBytes = 0;
  let downloadBytes = 0;

  const localFiles = localManifest?.files ?? {};

  for (const [assetPath, remoteEntry] of Object.entries(remoteManifest.files)) {
    totalBytes += Math.max(0, remoteEntry.size);
    const localEntry = localFiles[assetPath];
    if (localEntry && localEntry.hash.toLowerCase() === remoteEntry.hash.toLowerCase()) {
      unchangedPaths.push(assetPath);
    } else {
      changedOrAddedPaths.push(assetPath);
      downloadBytes += Math.max(0, remoteEntry.size);
    }
  }

  for (const localPath of Object.keys(localFiles)) {
    if (!remoteManifest.files[localPath]) {
      removedPaths.push(localPath);
    }
  }

  const savedBytes = Math.max(0, totalBytes - downloadBytes);
  const savingsPercent =
    totalBytes > 0 ? Math.round((savedBytes / totalBytes) * 100) : 0;

  return {
    unchangedPaths,
    changedOrAddedPaths,
    removedPaths,
    totalFiles: Object.keys(remoteManifest.files).length,
    changedFiles: changedOrAddedPaths.length,
    totalBytes,
    downloadBytes,
    savedBytes,
    savingsPercent,
  };
}

function guessContentType(assetPath: string, fallbackType?: string | null): string {
  if (fallbackType) return fallbackType;
  const lower = assetPath.toLowerCase();
  if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.json') || lower.endsWith('.webmanifest')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

async function copyCacheContents(fromCacheName: string, toCacheName: string): Promise<void> {
  await caches.delete(toCacheName);
  const srcCache = await caches.open(fromCacheName);
  const keys = await srcCache.keys();
  if (keys.length === 0) return;

  const dstCache = await caches.open(toCacheName);
  for (const req of keys) {
    const res = await srcCache.match(req);
    if (res) {
      await dstCache.put(req, res.clone());
    }
  }
}

async function cleanupObsoleteStagingCaches(keepStagingName: string): Promise<void> {
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((n) => n.startsWith(DELTA_STAGING_PREFIX) && n !== keepStagingName)
        .map((n) => caches.delete(n))
    );
  } catch {
    // Ignore cleanup errors
  }
}

function getAdaptiveBatchConcurrency(): number {
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  };
  if (nav.connection?.saveData) return 1;
  const eff = nav.connection?.effectiveType;
  if (eff === 'slow-2g' || eff === '2g' || eff === '3g') return 2;
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4) {
    return 2;
  }
  return 4;
}

async function fetchVerifiedAssetWithRetry(
  url: string,
  expectedHash: string,
  expectedSize: number,
  maxAttempts = 3
): Promise<{ buffer: ArrayBuffer; contentType: string | null }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'Cache-Control': 'no-cache',
        },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength !== expectedSize) {
        throw new Error(`Size mismatch (expected ${expectedSize}, got ${buffer.byteLength})`);
      }
      const actualHash = await computeSha256Hex(buffer);
      if (actualHash !== expectedHash.toLowerCase()) {
        // Integrity mismatch is never retried blindly without throwing cleanly on final fail
        throw new Error(`SHA-256 mismatch`);
      }
      return {
        buffer,
        contentType: response.headers.get('Content-Type'),
      };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const backoffMs = 800 * Math.pow(2, attempt - 1) + Math.round(Math.random() * 250);
        await new Promise((resolve) => window.setTimeout(resolve, backoffMs));
      }
    } finally {
      window.clearTimeout(timeoutId);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function applyDeltaUpdate(
  remoteManifest: DeltaManifest,
  options?: {
    baseUrl?: string;
    onProgress?: (progress: DeltaProgress) => void;
  }
): Promise<DeltaUpdateResult> {
  const baseUrl = resolveDeltaBaseUrl(options?.baseUrl);
  const onProgress = options?.onProgress;

  const sigCheck = await verifyManifestSignature(remoteManifest);
  if (!sigCheck.valid) {
    throw new Error(`Manifest digital signature rejected: ${sigCheck.reason || 'invalid'}`);
  }

  const compat = await checkNativeCompatibility(remoteManifest);
  if (!compat.compatible) {
    throw new Error(
      `Incompatible native binary (requires v${compat.requiredMinVersion}, installed v${compat.installedNativeVersion})`
    );
  }

  if (Capacitor.isNativePlatform()) {
    onProgress?.({
      phase: 'diffing',
      completedFiles: 0,
      totalFiles: remoteManifest.fileCount,
      downloadedBytes: 0,
      totalBytes: remoteManifest.totalSize,
    });

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    try {
      listenerHandle = await SilaDeltaUpdate.addListener('deltaProgress', (p) => {
        onProgress?.(p);
      });
      const res = await SilaDeltaUpdate.applyDeltaUpdate({
        baseUrl,
        manifestJson: JSON.stringify(remoteManifest),
        publicKeyPem: getPinnedDeltaPublicKey(),
      });
      return {
        buildId: res.buildId,
        downloadedFiles: res.downloadedFiles,
        reusedFiles: res.reusedFiles,
        resumedFiles: res.resumedFiles ?? 0,
        downloadedBytes: res.downloadedBytes,
        savedBytes: Math.max(0, remoteManifest.totalSize - res.downloadedBytes),
      };
    } finally {
      if (listenerHandle) {
        await listenerHandle.remove().catch(() => {});
      }
    }
  }

  if (typeof window === 'undefined' || !('caches' in window) || !window.crypto?.subtle) {
    throw new Error('Delta cache or Web Crypto API is unavailable in this browser context.');
  }

  onProgress?.({
    phase: 'diffing',
    completedFiles: 0,
    totalFiles: remoteManifest.fileCount,
    downloadedBytes: 0,
    totalBytes: remoteManifest.totalSize,
  });

  const localManifest = await getLocalDeltaManifest();
  const plan = diffDeltaManifests(localManifest, remoteManifest);
  const stagingCacheName = `${DELTA_STAGING_PREFIX}${remoteManifest.buildId}`;

  // Clean up any older abandoned staging caches while keeping THIS buildId's staging cache so interrupted downloads can resume!
  await cleanupObsoleteStagingCaches(stagingCacheName);

  const stagingCache = await caches.open(stagingCacheName);
  const activeCache = await caches.open(DELTA_ACTIVE_CACHE);

  const candidateDownloads = [...plan.changedOrAddedPaths];
  const filesToDownload: string[] = [];
  let reusedCount = 0;
  let resumedCount = 0;

  // 1. Reuse unchanged files from active cache (0 network bytes)
  onProgress?.({
    phase: 'reusing',
    completedFiles: 0,
    totalFiles: remoteManifest.fileCount,
    downloadedBytes: 0,
    totalBytes: plan.downloadBytes,
  });

  for (const unchangedPath of plan.unchangedPaths) {
    const expected = remoteManifest.files[unchangedPath];
    const stagedAlready = await stagingCache.match(unchangedPath);
    if (stagedAlready) {
      const buf = await stagedAlready.clone().arrayBuffer();
      const actualHash = await computeSha256Hex(buf);
      if (actualHash === expected.hash.toLowerCase() && buf.byteLength === expected.size) {
        reusedCount += 1;
        continue;
      }
    }
    const cached = await activeCache.match(unchangedPath);
    if (cached) {
      const buf = await cached.clone().arrayBuffer();
      const actualHash = await computeSha256Hex(buf);
      if (actualHash === expected.hash.toLowerCase() && buf.byteLength === expected.size) {
        await stagingCache.put(unchangedPath, cached.clone());
        reusedCount += 1;
        continue;
      }
    }
    candidateDownloads.push(unchangedPath);
  }

  // 2. Check staging cache for files already verified before a network disconnect (Resumable Staging!)
  for (const assetPath of candidateDownloads) {
    const expected = remoteManifest.files[assetPath];
    const stagedHit = await stagingCache.match(assetPath);
    if (stagedHit) {
      const buf = await stagedHit.clone().arrayBuffer();
      const actualHash = await computeSha256Hex(buf);
      if (actualHash === expected.hash.toLowerCase() && buf.byteLength === expected.size) {
        resumedCount += 1;
        continue;
      }
      await stagingCache.delete(assetPath);
    }
    filesToDownload.push(assetPath);
  }

  // 3. Download remaining changed/missing files with adaptive concurrency + exponential backoff retry
  const totalToDownloadBytes = filesToDownload.reduce(
    (sum, p) => sum + (remoteManifest.files[p]?.size ?? 0),
    0
  );
  let completedDownloads = 0;
  let downloadedBytes = 0;
  const batchSize = getAdaptiveBatchConcurrency();

  for (let i = 0; i < filesToDownload.length; i += batchSize) {
    const batch = filesToDownload.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (assetPath) => {
        const expected = remoteManifest.files[assetPath];
        onProgress?.({
          phase: 'downloading',
          completedFiles: completedDownloads,
          totalFiles: Math.max(1, filesToDownload.length),
          downloadedBytes,
          totalBytes: Math.max(1, totalToDownloadBytes),
          currentFile: assetPath,
        });

        const { buffer, contentType } = await fetchVerifiedAssetWithRetry(
          `${baseUrl}${assetPath}`,
          expected.hash,
          expected.size,
          3
        );

        await stagingCache.put(
          assetPath,
          new Response(buffer, {
            status: 200,
            headers: {
              'Content-Type': guessContentType(assetPath, contentType),
              'X-Delta-Sha256': expected.hash.toLowerCase(),
            },
          })
        );

        completedDownloads += 1;
        downloadedBytes += buffer.byteLength;
        onProgress?.({
          phase: 'verifying',
          completedFiles: completedDownloads,
          totalFiles: Math.max(1, filesToDownload.length),
          downloadedBytes,
          totalBytes: Math.max(1, totalToDownloadBytes),
          currentFile: assetPath,
        });
      })
    );
  }

  // Ensure /index.html exists in staging before atomic commit
  const stagedIndex = await stagingCache.match('/index.html');
  if (!stagedIndex) {
    throw new Error('Staged delta bundle is missing /index.html');
  }

  // 4. Atomic Commit: backup current active bundle, then promote staging -> active
  onProgress?.({
    phase: 'committing',
    completedFiles: filesToDownload.length,
    totalFiles: Math.max(1, filesToDownload.length),
    downloadedBytes,
    totalBytes: Math.max(1, totalToDownloadBytes),
  });

  await copyCacheContents(DELTA_ACTIVE_CACHE, DELTA_BACKUP_CACHE);
  await copyCacheContents(stagingCacheName, DELTA_ACTIVE_CACHE);
  await caches.delete(stagingCacheName);

  const prevState = readLocalState();
  writeLocalState({
    activeBuildId: remoteManifest.buildId,
    activeManifest: remoteManifest,
    previousBuildId: prevState.activeBuildId,
    previousManifest: prevState.activeManifest,
    pendingBootBuildId: remoteManifest.buildId,
    bootAttempts: 0,
    lastRollbackReport: prevState.lastRollbackReport,
  });

  return {
    buildId: remoteManifest.buildId,
    downloadedFiles: completedDownloads,
    reusedFiles: reusedCount,
    resumedFiles: resumedCount,
    downloadedBytes,
    savedBytes: Math.max(0, remoteManifest.totalSize - downloadedBytes),
  };
}

export async function rollbackDeltaUpdate(reason = 'Unexpected error after update'): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await SilaDeltaUpdate.rollbackToPrevious({ reason });
    } catch {
      // Ignore native rollback errors
    }
    window.location.reload();
    return;
  }

  try {
    if ('caches' in window) {
      await copyCacheContents(DELTA_BACKUP_CACHE, DELTA_ACTIVE_CACHE);
    }
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'ROLLBACK_DELTA_CACHE' });
    }
  } catch {
    if ('caches' in window) {
      await caches.delete(DELTA_ACTIVE_CACHE).catch(() => {});
    }
  }

  const prev = readLocalState();
  const report: DeltaRollbackReport = {
    buildId: prev.pendingBootBuildId || prev.activeBuildId || 'unknown',
    reason: reason.slice(0, 300),
    timestamp: new Date().toISOString(),
  };

  writeLocalState({
    activeBuildId: prev.previousBuildId,
    activeManifest: prev.previousManifest,
    pendingBootBuildId: undefined,
    bootAttempts: 0,
    lastRollbackReport: report,
  });

  console.error('[DeltaUpdater] Auto-rollback executed:', report);

  const url = new URL(window.location.href);
  url.searchParams.set('rollback', String(Date.now()));
  window.location.replace(url.toString());
}

/**
 * Call before React renders to detect a crashed/boot-looping delta bundle and
 * automatically roll back to the previous stable version while logging the reason.
 */
export function verifyDeltaBootOrRollback(): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;
  const state = readLocalState();
  if (!state.pendingBootBuildId) return;

  const attempts = (state.bootAttempts ?? 0) + 1;
  if (attempts >= 2) {
    void rollbackDeltaUpdate(
      `Boot watchdog triggered after ${attempts} failed launch attempts for build ${state.pendingBootBuildId}`
    );
    return;
  }

  writeLocalState({
    ...state,
    bootAttempts: attempts,
  });

  const onBootError = (event: ErrorEvent) => {
    const current = readLocalState();
    if (!current.pendingBootBuildId) return;
    const msg = String(event.message || 'Boot runtime error');
    if (
      /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|SyntaxError|ReferenceError|TypeError/i.test(
        msg
      )
    ) {
      cleanupBootWatchers?.();
      void rollbackDeltaUpdate(`Boot runtime error: ${msg}`);
    }
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const current = readLocalState();
    if (!current.pendingBootBuildId) return;
    const reasonText =
      event.reason instanceof Error ? event.reason.message : String(event.reason || '');
    if (/ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed/i.test(reasonText)) {
      cleanupBootWatchers?.();
      void rollbackDeltaUpdate(`Boot module load rejection: ${reasonText}`);
    }
  };

  window.addEventListener('error', onBootError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);
  cleanupBootWatchers = () => {
    window.removeEventListener('error', onBootError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    cleanupBootWatchers = null;
  };
}

/**
 * Call once React has mounted cleanly to confirm the newly activated delta bundle is healthy.
 */
export function markDeltaBootHealthy(): void {
  if (typeof window === 'undefined') return;
  cleanupBootWatchers?.();

  if (Capacitor.isNativePlatform()) {
    void SilaDeltaUpdate.markBootHealthy().catch(() => {});
    return;
  }
  const state = readLocalState();
  if (!state.pendingBootBuildId && !state.bootAttempts) return;
  writeLocalState({
    ...state,
    pendingBootBuildId: undefined,
    bootAttempts: 0,
  });
}

export function reloadPreservingSession(): void {
  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
}
