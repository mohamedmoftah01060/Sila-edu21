import { Capacitor, registerPlugin } from '@capacitor/core';
import { getTranslation } from '../i18n/translations';
import { normalizeAppLanguage } from './languages';

export type DownloadPhase = 'preparing' | 'downloading' | 'success' | 'external_ready' | 'error';

export interface DownloadStatusEvent {
  id: string;
  phase: DownloadPhase;
  fileName: string;
  message?: string;
  fallbackUrl?: string;
  externalUrl?: string;
  location?: string;
  timestamp: number;
}

export interface DownloadResult {
  ok: boolean;
  mode: 'browser_blob' | 'browser_external' | 'native_downloads' | 'native_external';
  fileName: string;
  location?: string;
  fallbackUrl?: string;
}

interface SilaFileDownloaderPluginInterface {
  saveFile(options: {
    fileName: string;
    mimeType?: string;
    base64Data: string;
  }): Promise<{
    saved: boolean;
    fileName: string;
    location?: string;
    uri?: string;
    openedShareSheet?: boolean;
  }>;
  downloadFromUrl(options: {
    url: string;
    fileName?: string;
    mimeType?: string;
  }): Promise<{
    enqueued: boolean;
    openedExternal?: boolean;
    downloadId?: number;
    fileName?: string;
    location?: string;
  }>;
  openExternalUrl(options: { url: string }): Promise<{ opened: boolean }>;
}

const SilaFileDownloader = registerPlugin<SilaFileDownloaderPluginInterface>('SilaFileDownloader');

export const SILA_DOWNLOAD_STATUS_EVENT = 'sila:file-download-status';

const MIME_BY_EXTENSION: Record<string, string> = {
  json: 'application/json;charset=utf-8',
  zip: 'application/zip',
  csv: 'text/csv;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  apk: 'application/vnd.android.package-archive',
};

const EXTENSION_BY_MIME: Record<string, string> = {
  'application/json': 'json',
  'application/zip': 'zip',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'application/vnd.android.package-archive': 'apk',
};

export function sanitizeDownloadFilename(
  rawName: string,
  fallbackName = 'sila-download'
): string {
  const cleaned = String(rawName || '')
    .replace(/[\r\n\t\0-\x1f]/g, ' ')
    .replace(/[/\\]+/g, '_')
    .replace(/[<>:"|?*]+/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[._\s]+/, '');

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallbackName;
  }

  if (cleaned.length <= 160) {
    return cleaned;
  }

  const dotIdx = cleaned.lastIndexOf('.');
  if (dotIdx > 0 && cleaned.length - dotIdx <= 12) {
    const ext = cleaned.slice(dotIdx);
    return `${cleaned.slice(0, 160 - ext.length)}${ext}`;
  }
  return cleaned.slice(0, 160);
}

export function formatBackupDateStamp(dateInput?: Date | string): string {
  let d = dateInput instanceof Date ? dateInput : dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) {
    d = new Date();
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

export function buildDatedBackupFilename(
  scope: 'user' | 'platform',
  exportedAt?: string | Date,
  format: 'json' | 'zip' = 'json'
): string {
  const stamp = formatBackupDateStamp(exportedAt);
  const ext = format === 'zip' ? 'zip' : 'json';
  return scope === 'platform'
    ? `sila-platform-backup-${stamp}.${ext}`
    : `sila-user-rights-backup-${stamp}.${ext}`;
}

export function inferMimeTypeFromFilename(fileName: string, explicitMime?: string): string {
  if (explicitMime && explicitMime.trim()) {
    return explicitMime.trim();
  }
  const lower = String(fileName || '').trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < lower.length - 1) {
    const ext = lower.slice(dotIdx + 1);
    if (MIME_BY_EXTENSION[ext]) {
      return MIME_BY_EXTENSION[ext];
    }
  }
  return 'application/octet-stream';
}

export function ensureFilenameExtension(fileName: string, mimeType?: string): string {
  const safe = sanitizeDownloadFilename(fileName);
  const lastDot = safe.lastIndexOf('.');
  if (lastDot > 0 && lastDot < safe.length - 1) {
    return safe;
  }
  const baseMime = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ext = EXTENSION_BY_MIME[baseMime];
  return ext ? `${safe}.${ext}` : safe;
}

export function isHttpOrHttpsUrl(url: string): boolean {
  const trimmed = String(url || '').trim().toLowerCase();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

export function isSafeDownloadableUrl(url: string): boolean {
  const trimmed = String(url || '').trim().toLowerCase();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('vbscript:') ||
    trimmed.startsWith('file:')
  ) {
    return false;
  }
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('sila-file://') ||
    trimmed.startsWith('/')
  );
}

export type DownloadStrategy =
  | 'native_save_bytes'
  | 'native_download_url'
  | 'browser_blob'
  | 'browser_fetch_or_external';

export function classifyDownloadStrategy(params: {
  isNative: boolean;
  sourceKind: 'bytes' | 'stored' | 'data' | 'blob' | 'http';
}): DownloadStrategy {
  if (params.isNative) {
    return params.sourceKind === 'http' ? 'native_download_url' : 'native_save_bytes';
  }
  return params.sourceKind === 'http' ? 'browser_fetch_or_external' : 'browser_blob';
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function emitDownloadStatus(event: Omit<DownloadStatusEvent, 'timestamp'>): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<DownloadStatusEvent>(SILA_DOWNLOAD_STATUS_EVENT, {
        detail: {
          ...event,
          timestamp: Date.now(),
        },
      })
    );
  } catch {
    // Ignore event dispatch failures
  }
}

function createDownloadId(): string {
  return `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getLang(): string {
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    return document.documentElement.lang;
  }
  return 'en';
}

export function extractFilenameFromUrl(url: string, fallback = 'sila-file'): string {
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://sila.local');
    const pathPart = parsed.pathname.split('/').filter(Boolean).pop() || '';
    const decoded = decodeURIComponent(pathPart);
    // Firebase Storage encodes path segments like folder%2Fuid%2F123_name.pdf
    const leaf = decoded.split('/').pop() || '';
    const cleanLeaf = leaf.replace(/^\d{10,15}_/, '');
    return cleanLeaf ? sanitizeDownloadFilename(cleanLeaf, fallback) : fallback;
  } catch {
    return fallback;
  }
}

function triggerBrowserAnchorDownload(url: string, fileName?: string, openInNewTab = false): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  if (fileName) {
    a.download = fileName;
  }
  if (openInNewTab) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function openExternalUrlSafely(url: string): Promise<boolean> {
  const clean = String(url || '').trim();
  const resolvedLang = normalizeAppLanguage(getLang());
  if (!isHttpOrHttpsUrl(clean) && !clean.startsWith('/')) {
    throw new Error(getTranslation(resolvedLang, 'downloadInvalidUrlError'));
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await SilaFileDownloader.openExternalUrl({ url: clean });
      return true;
    } catch {
      // Fallback to browser open below
    }
  }

  if (typeof window !== 'undefined') {
    const win = window.open(clean, '_blank', 'noopener,noreferrer');
    if (win) return true;
    triggerBrowserAnchorDownload(clean, undefined, true);
    return true;
  }

  return false;
}

export async function downloadBlobFile(params: {
  blob: Blob;
  fileName: string;
  mimeType?: string;
  lang?: string;
  downloadId?: string;
}): Promise<DownloadResult> {
  const resolvedLang = normalizeAppLanguage(params.lang || getLang());
  const id = params.downloadId || createDownloadId();
  const resolvedMime = inferMimeTypeFromFilename(
    params.fileName,
    params.mimeType || params.blob.type
  );
  const safeName = ensureFilenameExtension(params.fileName, resolvedMime);

  emitDownloadStatus({
    id,
    phase: 'preparing',
    fileName: safeName,
    message: getTranslation(resolvedLang, 'downloadPreparingMsg', { name: safeName }),
  });

  try {
    if (Capacitor.isNativePlatform()) {
      const arrayBuffer = await params.blob.arrayBuffer();
      const base64Data = uint8ArrayToBase64(new Uint8Array(arrayBuffer));
      const res = await SilaFileDownloader.saveFile({
        fileName: safeName,
        mimeType: resolvedMime.split(';')[0].trim(),
        base64Data,
      });

      const locationLabel = res.location || `Downloads/Sila/${res.fileName || safeName}`;
      emitDownloadStatus({
        id,
        phase: 'success',
        fileName: res.fileName || safeName,
        location: locationLabel,
        message: getTranslation(resolvedLang, 'downloadSavedNativeMsg', {
          location: locationLabel,
        }),
      });

      return {
        ok: true,
        mode: 'native_downloads',
        fileName: res.fileName || safeName,
        location: locationLabel,
      };
    }

    const objectUrl = URL.createObjectURL(params.blob);
    triggerBrowserAnchorDownload(objectUrl, safeName, false);
    // Keep object URL alive for 2 minutes so manual fallback link works if browser blocked async click
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }, 120000);

    emitDownloadStatus({
      id,
      phase: 'success',
      fileName: safeName,
      fallbackUrl: objectUrl,
      message: getTranslation(resolvedLang, 'downloadStartedBrowserMsg', {
        name: safeName,
      }),
    });

    return {
      ok: true,
      mode: 'browser_blob',
      fileName: safeName,
      fallbackUrl: objectUrl,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    const friendly =
      rawMsg || getTranslation(resolvedLang, 'downloadSaveFailedMsg', { name: safeName });
    emitDownloadStatus({
      id,
      phase: 'error',
      fileName: safeName,
      message: friendly,
    });
    throw new Error(friendly);
  }
}

export async function downloadTextFile(params: {
  content: string;
  fileName: string;
  mimeType?: string;
  lang?: string;
}): Promise<DownloadResult> {
  const mime = inferMimeTypeFromFilename(
    params.fileName,
    params.mimeType || 'application/json;charset=utf-8'
  );
  const blob = new Blob([params.content], { type: mime });
  return downloadBlobFile({
    blob,
    fileName: params.fileName,
    mimeType: mime,
    lang: params.lang,
  });
}

export async function downloadFromResolvedUrl(params: {
  url: string;
  fileName?: string;
  mimeType?: string;
  lang?: string;
  fetchStoredBlob?: (url: string) => Promise<{ blob: Blob; fileName: string; contentType: string }>;
  parseDataUrlToBlob?: (url: string) => Blob | null;
}): Promise<DownloadResult> {
  const resolvedLang = normalizeAppLanguage(params.lang || getLang());
  const id = createDownloadId();
  const cleanUrl = String(params.url || '').trim();

  if (!isSafeDownloadableUrl(cleanUrl)) {
    const msg = getTranslation(resolvedLang, 'downloadLinkMissingError');
    emitDownloadStatus({
      id,
      phase: 'error',
      fileName: params.fileName || 'download',
      message: msg,
    });
    throw new Error(msg);
  }

  const initialName = sanitizeDownloadFilename(
    params.fileName || extractFilenameFromUrl(cleanUrl, 'sila-attachment')
  );

  emitDownloadStatus({
    id,
    phase: 'downloading',
    fileName: initialName,
    message: getTranslation(resolvedLang, 'downloadFetchingMsg', { name: initialName }),
  });

  try {
    // 1. Stored chunked file in Firestore (sila-file://)
    if (cleanUrl.startsWith('sila-file://')) {
      if (!params.fetchStoredBlob) {
        throw new Error(getTranslation(resolvedLang, 'downloadStoredResolverUnavailableError'));
      }
      const fetched = await params.fetchStoredBlob(cleanUrl);
      const chosenName = params.fileName?.trim() ? params.fileName : fetched.fileName;
      return await downloadBlobFile({
        blob: fetched.blob,
        fileName: chosenName,
        mimeType: params.mimeType || fetched.contentType || fetched.blob.type,
        lang: resolvedLang,
        downloadId: id,
      });
    }

    // 2. Inline Data URL (data:...)
    if (cleanUrl.startsWith('data:')) {
      if (!params.parseDataUrlToBlob) {
        throw new Error(getTranslation(resolvedLang, 'downloadDataUrlParserUnavailableError'));
      }
      const blob = params.parseDataUrlToBlob(cleanUrl);
      if (!blob) {
        throw new Error(getTranslation(resolvedLang, 'downloadCorruptedDataError'));
      }
      return await downloadBlobFile({
        blob,
        fileName: initialName,
        mimeType: params.mimeType || blob.type,
        lang: resolvedLang,
        downloadId: id,
      });
    }

    // 3. Existing Blob URL (blob:...)
    if (cleanUrl.startsWith('blob:')) {
      const res = await fetch(cleanUrl);
      if (!res.ok) {
        throw new Error(getTranslation(resolvedLang, 'downloadTempLinkExpiredError'));
      }
      const blob = await res.blob();
      return await downloadBlobFile({
        blob,
        fileName: initialName,
        mimeType: params.mimeType || blob.type,
        lang: resolvedLang,
        downloadId: id,
      });
    }

    // 4. Native Android HTTP(S) download via DownloadManager (with external browser fallback)
    if (Capacitor.isNativePlatform()) {
      const mime = inferMimeTypeFromFilename(initialName, params.mimeType);
      const safeName = ensureFilenameExtension(initialName, mime);
      const nativeRes = await SilaFileDownloader.downloadFromUrl({
        url: cleanUrl,
        fileName: safeName,
        mimeType: mime.split(';')[0].trim(),
      });

      if (nativeRes.openedExternal) {
        emitDownloadStatus({
          id,
          phase: 'external_ready',
          fileName: safeName,
          externalUrl: cleanUrl,
          message: getTranslation(resolvedLang, 'downloadOpenedExternalMsg'),
        });
        return {
          ok: true,
          mode: 'native_external',
          fileName: safeName,
        };
      }

      const locationLabel = nativeRes.location || `Downloads/${safeName}`;
      emitDownloadStatus({
        id,
        phase: 'success',
        fileName: safeName,
        location: locationLabel,
        externalUrl: cleanUrl,
        message: getTranslation(resolvedLang, 'downloadDownloadingNativeMsg', {
          location: locationLabel,
        }),
      });
      return {
        ok: true,
        mode: 'native_downloads',
        fileName: safeName,
        location: locationLabel,
      };
    }

    // 5. Web browser HTTP(S) / relative URL: try fetching Blob first so `download` filename works cross-origin
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);
    let failedHttpStatus: number | null = null;
    try {
      const res = await fetch(cleanUrl, {
        mode: 'cors',
        credentials: 'omit',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);

      if (!res.ok) {
        failedHttpStatus = res.status;
        throw new Error(
          getTranslation(resolvedLang, 'downloadServerHttpError', { status: res.status })
        );
      }

      const blob = await res.blob();
      return await downloadBlobFile({
        blob,
        fileName: initialName,
        mimeType: params.mimeType || blob.type,
        lang: resolvedLang,
        downloadId: id,
      });
    } catch (fetchErr) {
      window.clearTimeout(timeoutId);
      const isAbort = fetchErr instanceof DOMException && fetchErr.name === 'AbortError';
      const isHttpError = failedHttpStatus !== null;

      if (isHttpError || isAbort) {
        const msg = isAbort
          ? getTranslation(resolvedLang, 'downloadTimeoutError')
          : (fetchErr as Error).message;
        emitDownloadStatus({
          id,
          phase: 'error',
          fileName: initialName,
          externalUrl: cleanUrl,
          message: msg,
        });
        throw new Error(msg);
      }

      // CORS blocked browser fetch(): open direct URL cleanly in new tab + provide direct button in toast
      await openExternalUrlSafely(cleanUrl);
      emitDownloadStatus({
        id,
        phase: 'external_ready',
        fileName: initialName,
        externalUrl: cleanUrl,
        message: getTranslation(resolvedLang, 'downloadOpenedDirectLinkMsg', {
          name: initialName,
        }),
      });
      return {
        ok: true,
        mode: 'browser_external',
        fileName: initialName,
        fallbackUrl: cleanUrl,
      };
    }
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : getTranslation(resolvedLang, 'downloadGenericFailedError');
    emitDownloadStatus({
      id,
      phase: 'error',
      fileName: initialName,
      externalUrl: isHttpOrHttpsUrl(cleanUrl) ? cleanUrl : undefined,
      message: msg,
    });
    throw err instanceof Error ? err : new Error(msg);
  }
}
