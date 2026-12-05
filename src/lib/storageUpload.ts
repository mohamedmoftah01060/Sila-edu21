import { getDownloadURL, ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { getDoc } from './firestoreReadAudit';
import { auth, db, storage } from './firebase';
import { downloadFromResolvedUrl, type DownloadResult } from './fileDownloader';
import { generateDocId } from './utils';

export const MAX_STORAGE_IMAGE_BYTES = 100 * 1024 * 1024;
export const MAX_STORAGE_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_FIRESTORE_CHUNKED_FILE_BYTES = 25 * 1024 * 1024;

const FIRESTORE_RAW_CHUNK_BYTES = 330 * 1024; // ~440 KB base64 per chunk (< 500 KB rule cap)
const FIRESTORE_CHUNK_BATCH_SIZE = 6; // ~2.6 MB per batch (< 10 MB batch limit)
const MAX_FALLBACK_FILE_BYTES = 540 * 1024;
const MAX_FALLBACK_DATA_URL_CHARS = 735000;
const MAX_FALLBACK_AVATAR_CHARS = 225000;
const MAX_FALLBACK_PROFILE_ATTACHMENT_CHARS = 110000;

const STORAGE_INITIAL_STALL_MS = 10000;
const STORAGE_ACTIVE_STALL_MS = 30000;
const STORAGE_MAX_TOTAL_MS = 10 * 60 * 1000;
const STORAGE_UNAVAILABLE_CACHE_MS = 5 * 60 * 1000;
const SILA_FILE_PREFIX = 'sila-file://';

let storageKnownUnavailableUntil = 0;
const resolvedObjectUrlCache = new Map<string, string>();
const resolvedDisplayUrlPromises = new Map<string, Promise<string>>();

export type StorageFolder =
  | 'avatars'
  | 'profile_attachments'
  | 'subscriptions'
  | 'receipts'
  | 'chat_files'
  | 'homework_files';

export interface UploadedAttachment {
  url: string;
  name: string;
  contentType: string;
  size: number;
  usedFallback: boolean;
}

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'heic',
  'heif',
  'avif',
  'svg',
]);

const DOCUMENT_EXTENSIONS: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  rtf: 'application/rtf',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};

const VIDEO_EXTENSIONS: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  ogv: 'video/ogg',
  ogg: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
};

function getExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === clean.length - 1) return '';
  return clean.slice(dotIdx + 1);
}

export function isStoredFileUrl(url?: string): boolean {
  return Boolean(url && url.trim().startsWith(SILA_FILE_PREFIX));
}

export function resolveFileContentType(file: File): string {
  if (file.type && file.type.trim().length > 0) {
    return file.type.trim();
  }
  const ext = getExtension(file.name);
  if (IMAGE_EXTENSIONS.has(ext)) {
    return ext === 'jpg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
  }
  if (VIDEO_EXTENSIONS[ext]) {
    return VIDEO_EXTENSIONS[ext];
  }
  if (DOCUMENT_EXTENSIONS[ext]) {
    return DOCUMENT_EXTENSIONS[ext];
  }
  return 'application/octet-stream';
}

export function isImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return IMAGE_EXTENSIONS.has(getExtension(file.name));
}

export function isVideoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  return Boolean(VIDEO_EXTENSIONS[getExtension(file.name)]);
}

export function isImageAttachment(
  url?: string,
  contentType?: string,
  fileName?: string
): boolean {
  if (contentType && contentType.toLowerCase().startsWith('image/')) {
    return true;
  }
  if (url) {
    const lower = url.toLowerCase();
    if (lower.startsWith('data:image/')) return true;
    const cleanUrl = lower.split('?')[0].split('#')[0];
    const ext = getExtension(cleanUrl);
    if (IMAGE_EXTENSIONS.has(ext)) return true;
  }
  if (fileName && IMAGE_EXTENSIONS.has(getExtension(fileName))) {
    return true;
  }
  return false;
}

function isAllowedUpload(file: File, contentType: string): boolean {
  if (isImageFile(file)) return true;
  const lowerMime = contentType.toLowerCase();
  if (
    lowerMime.startsWith('application/') ||
    lowerMime.startsWith('text/') ||
    lowerMime.startsWith('audio/') ||
    lowerMime.startsWith('video/')
  ) {
    return true;
  }
  const ext = getExtension(file.name);
  return Boolean(DOCUMENT_EXTENSIONS[ext]);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file data.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(new ArrayBuffer(len));
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function decodeImageSource(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  const isSvg = (file.type || '').toLowerCase().includes('svg') || getExtension(file.name) === 'svg';
  if (!isSvg && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement below
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Image has invalid dimensions.'));
        return;
      }
      resolve({
        width: w,
        height: h,
        draw: (ctx, dw, dh) => ctx.drawImage(img, 0, 0, dw, dh),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode the selected image file.'));
    };
    img.src = objectUrl;
  });
}

async function compressImageToDataUrl(
  file: File,
  maxDimension: number,
  maxChars: number
): Promise<string> {
  const source = await decodeImageSource(file);
  try {
    let baseWidth = source.width;
    let baseHeight = source.height;

    if (baseWidth > maxDimension || baseHeight > maxDimension) {
      const ratio = Math.min(maxDimension / baseWidth, maxDimension / baseHeight);
      baseWidth = Math.max(1, Math.round(baseWidth * ratio));
      baseHeight = Math.max(1, Math.round(baseHeight * ratio));
    }

    // Draw once onto an initial bounded canvas so huge images release source bitmap memory immediately
    const masterCanvas = document.createElement('canvas');
    masterCanvas.width = baseWidth;
    masterCanvas.height = baseHeight;
    const masterCtx = masterCanvas.getContext('2d');
    if (!masterCtx) {
      throw new Error('Canvas context unavailable for image compression.');
    }
    masterCtx.fillStyle = '#ffffff';
    masterCtx.fillRect(0, 0, baseWidth, baseHeight);
    source.draw(masterCtx, baseWidth, baseHeight);
    source.cleanup();

    const scales = [1.0, 0.8, 0.64, 0.5, 0.38, 0.28, 0.2, 0.14, 0.09];
    const qualities = [0.84, 0.72, 0.58, 0.44, 0.3];

    const workCanvas = document.createElement('canvas');
    const workCtx = workCanvas.getContext('2d');
    if (!workCtx) {
      throw new Error('Canvas context unavailable for image compression.');
    }

    for (const scale of scales) {
      const w = Math.max(1, Math.round(baseWidth * scale));
      const h = Math.max(1, Math.round(baseHeight * scale));
      workCanvas.width = w;
      workCanvas.height = h;
      workCtx.fillStyle = '#ffffff';
      workCtx.fillRect(0, 0, w, h);
      workCtx.drawImage(masterCanvas, 0, 0, w, h);

      for (const q of qualities) {
        const dataUrl = workCanvas.toDataURL('image/jpeg', q);
        if (dataUrl.length <= maxChars) {
          return dataUrl;
        }
      }
    }

    throw new Error('Image is too large even after compression.');
  } finally {
    source.cleanup();
  }
}

async function ensureFreshVerifiedToken(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const tokenRes = await auth.currentUser.getIdTokenResult();
    if (auth.currentUser.emailVerified && !tokenRes.claims.email_verified) {
      await auth.currentUser.getIdToken(true);
    }
  } catch {
    // Continue with current session
  }
}

function isBucketMissingOrPermanentStorageError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    code.includes('bucket-not-found') ||
    code.includes('project-not-found') ||
    code.includes('unimplemented') ||
    code === 'storage/unknown' ||
    msg.includes('404') ||
    msg.includes('not found')
  );
}

async function uploadToFirebaseStorageResumable(
  folder: StorageFolder,
  userId: string,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void,
  allowedUserId?: string,
  secondaryAllowedUserId?: string
): Promise<string> {
  if (Date.now() < storageKnownUnavailableUntil) {
    throw new Error('STORAGE_TEMP_UNAVAILABLE');
  }

  await ensureFreshVerifiedToken();

  const ext = getExtension(file.name);
  const baseSafe =
    file.name
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 50) || 'file';
  const safeName = ext ? `${baseSafe}.${ext}` : baseSafe;
  const objectPath = `${folder}/${userId}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, objectPath);

  const customMetadata: Record<string, string> = {
    uploadedBy: userId,
    originalName: file.name.slice(0, 120),
  };
  if (allowedUserId && /^[a-zA-Z0-9_-]{1,128}$/.test(allowedUserId)) {
    customMetadata.allowedUserId = allowedUserId;
  }
  if (
    secondaryAllowedUserId &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(secondaryAllowedUserId) &&
    secondaryAllowedUserId !== userId &&
    secondaryAllowedUserId !== customMetadata.allowedUserId
  ) {
    customMetadata.secondaryAllowedUserId = secondaryAllowedUserId;
  }

  const uploadTask: UploadTask = uploadBytesResumable(storageRef, file, {
    contentType,
    customMetadata,
  });

  return new Promise<string>((resolve, reject) => {
    const startedAt = Date.now();
    let lastProgressAt = startedAt;
    let lastBytesTransferred = 0;
    let settled = false;

    const cleanupTimers = () => {
      window.clearInterval(watchdogId);
    };

    const failAndCancel = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      try {
        uploadTask.cancel();
      } catch {
        // ignore cancel errors
      }
      reject(err);
    };

    const watchdogId = window.setInterval(() => {
      if (settled) return;
      const now = Date.now();
      if (now - startedAt > STORAGE_MAX_TOTAL_MS) {
        failAndCancel(new Error('STORAGE_MAX_TIMEOUT'));
        return;
      }
      if (lastBytesTransferred === 0 && now - startedAt > STORAGE_INITIAL_STALL_MS) {
        storageKnownUnavailableUntil = now + STORAGE_UNAVAILABLE_CACHE_MS;
        failAndCancel(new Error('STORAGE_INITIAL_STALL'));
        return;
      }
      if (lastBytesTransferred > 0 && now - lastProgressAt > STORAGE_ACTIVE_STALL_MS) {
        failAndCancel(new Error('STORAGE_ACTIVE_STALL'));
      }
    }, 1500);

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (settled) return;
        if (snapshot.bytesTransferred > lastBytesTransferred) {
          lastBytesTransferred = snapshot.bytesTransferred;
          lastProgressAt = Date.now();
        }
        if (snapshot.totalBytes > 0) {
          const pct = Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          onProgress?.(pct);
        }
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        if (isBucketMissingOrPermanentStorageError(error)) {
          storageKnownUnavailableUntil = Date.now() + STORAGE_UNAVAILABLE_CACHE_MS;
        }
        reject(error);
      },
      () => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        onProgress?.(100);
        void getDownloadURL(uploadTask.snapshot.ref)
          .then(resolve)
          .catch(reject);
      }
    );
  });
}

async function uploadChunkedFileToFirestore(
  folder: StorageFolder,
  userId: string,
  file: File,
  displayName: string,
  contentType: string,
  allowedUserId?: string,
  onProgress?: (percent: number) => void,
  secondaryAllowedUserId?: string
): Promise<UploadedAttachment> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    throw new Error('يرجى تسجيل الدخول أولاً لرفع الملفات الكبيرة. / Please sign in to upload large files.');
  }
  await ensureFreshVerifiedToken();

  if (file.size > MAX_FIRESTORE_CHUNKED_FILE_BYTES) {
    throw new Error(
      'حجم الملف يتجاوز الحد الأقصى المسموح به للحفظ السحابي المباشر (25 ميجابايت). / File size exceeds the 25 MB limit.'
    );
  }
  if (file.size <= 0) {
    throw new Error('الملف المحدد فارغ. / The selected file is empty.');
  }

  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  const chunkCount = Math.max(1, Math.ceil(rawBytes.length / FIRESTORE_RAW_CHUNK_BYTES));
  const fileId = generateDocId('sf');
  const visibility =
    folder === 'avatars' || folder === 'profile_attachments' ? 'signed_in' : 'restricted';

  const cleanAllowedId =
    allowedUserId && /^[a-zA-Z0-9_-]{1,128}$/.test(allowedUserId) ? allowedUserId : undefined;
  const cleanSecondaryAllowedId =
    secondaryAllowedUserId &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(secondaryAllowedUserId) &&
    secondaryAllowedUserId !== userId &&
    secondaryAllowedUserId !== cleanAllowedId
      ? secondaryAllowedUserId
      : undefined;

  const metaPayload: Record<string, unknown> = {
    id: fileId,
    owner_id: userId,
    folder,
    file_name: displayName,
    content_type: contentType.slice(0, 160),
    file_size: file.size,
    chunk_count: chunkCount,
    visibility,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (cleanAllowedId) {
    metaPayload.allowed_user_id = cleanAllowedId;
  }
  if (cleanSecondaryAllowedId) {
    metaPayload.secondary_allowed_user_id = cleanSecondaryAllowedId;
  }

  onProgress?.(2);
  await setDoc(doc(db, 'stored_files', fileId), metaPayload);

  try {
    for (let startIdx = 0; startIdx < chunkCount; startIdx += FIRESTORE_CHUNK_BATCH_SIZE) {
      const batch = writeBatch(db);
      const endIdx = Math.min(chunkCount, startIdx + FIRESTORE_CHUNK_BATCH_SIZE);
      for (let i = startIdx; i < endIdx; i += 1) {
        const startByte = i * FIRESTORE_RAW_CHUNK_BYTES;
        const endByte = Math.min(rawBytes.length, startByte + FIRESTORE_RAW_CHUNK_BYTES);
        const sliceBase64 = uint8ArrayToBase64(rawBytes.subarray(startByte, endByte));
        const chunkRef = doc(collection(db, 'stored_files', fileId, 'chunks'), String(i));
        batch.set(chunkRef, {
          index: i,
          owner_id: userId,
          data: sliceBase64,
          created_at: serverTimestamp(),
        });
      }
      await batch.commit();
      const pct = Math.min(99, Math.round((endIdx / chunkCount) * 100));
      onProgress?.(pct);
    }

    onProgress?.(100);
    return {
      url: `${SILA_FILE_PREFIX}${fileId}`,
      name: displayName,
      contentType,
      size: file.size,
      usedFallback: true,
    };
  } catch (err) {
    try {
      await deleteDoc(doc(db, 'stored_files', fileId));
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

export interface UploadAttachmentOptions {
  maxFallbackFileBytes?: number;
  maxFallbackDataUrlChars?: number;
  maxFallbackImageDim?: number;
  allowedUserId?: string;
  secondaryAllowedUserId?: string;
  onProgress?: (percent: number) => void;
}

export async function uploadAttachmentToStorage(
  folder: StorageFolder,
  userId: string,
  file: File,
  options?: UploadAttachmentOptions
): Promise<UploadedAttachment> {
  const isImage = isImageFile(file);
  const contentType = resolveFileContentType(file);
  const displayName = (file.name || (isImage ? 'image.jpg' : 'attachment')).slice(0, 160);

  if (folder === 'avatars' && !isImage) {
    throw new Error('يرجى اختيار ملف صورة صالح للصورة الشخصية / Please select a valid image file.');
  }

  if (!isAllowedUpload(file, contentType)) {
    throw new Error(
      'نوع الملف غير مدعوم. يُسمح بالصور وملفات PDF وWord وExcel وPowerPoint والنصوص والملفات المضغوطة والوسائط. / Unsupported file type.'
    );
  }

  const maxStorageBytes = isImage ? MAX_STORAGE_IMAGE_BYTES : MAX_STORAGE_FILE_BYTES;
  if (file.size > maxStorageBytes) {
    throw new Error(
      'حجم الملف يتجاوز الحد الأقصى المسموح به (100 ميجابايت). / File size must be 100 MB or less.'
    );
  }

  // Primary attempt: Firebase Cloud Storage (supports up to 100 MB)
  try {
    const url = await uploadToFirebaseStorageResumable(
      folder,
      userId,
      file,
      contentType,
      options?.onProgress,
      options?.allowedUserId,
      options?.secondaryAllowedUserId
    );
    return {
      url,
      name: displayName,
      contentType,
      size: file.size,
      usedFallback: false,
    };
  } catch (storageErr) {
    console.warn('Firebase Storage upload unavailable, switching to adaptive fallback:', storageErr);
  }

  // Fallback 1: Client-side progressive image compression
  const fallbackCharsLimit = options?.maxFallbackDataUrlChars ?? MAX_FALLBACK_DATA_URL_CHARS;
  const fallbackFileBytesLimit = options?.maxFallbackFileBytes ?? MAX_FALLBACK_FILE_BYTES;

  if (isImage) {
    const isAvatar = folder === 'avatars';
    const isProfileDoc = folder === 'profile_attachments';
    const maxDim = options?.maxFallbackImageDim ?? (isAvatar ? 480 : isProfileDoc ? 960 : 1600);
    const maxChars = isAvatar
      ? Math.min(MAX_FALLBACK_AVATAR_CHARS, fallbackCharsLimit)
      : fallbackCharsLimit;
    try {
      options?.onProgress?.(40);
      const dataUrl = await compressImageToDataUrl(file, maxDim, maxChars);
      options?.onProgress?.(100);
      return {
        url: dataUrl,
        name: displayName,
        contentType: 'image/jpeg',
        size: dataUrl.length,
        usedFallback: true,
      };
    } catch (imgErr) {
      // If browser couldn't decode the image (e.g. HEIC) and it's not an avatar, store chunked file in Firestore
      if (!isAvatar && file.size <= MAX_FIRESTORE_CHUNKED_FILE_BYTES) {
        try {
          return await uploadChunkedFileToFirestore(
            folder,
            userId,
            file,
            displayName,
            contentType,
            options?.allowedUserId,
            options?.onProgress,
            options?.secondaryAllowedUserId
          );
        } catch {
          // Fall through to standard image error below
        }
      }
      console.warn('Image fallback compression failed:', imgErr);
      throw new Error(
        'تعذر معالجة الصورة المحددة. جرب صورة بصيغة JPG أو PNG. / Could not process the selected image.'
      );
    }
  }

  // Fallback 2: Small inline non-image files (for instant chat/receipt loading when under inline limit)
  const shouldInlineDirectly =
    folder !== 'profile_attachments' && file.size <= fallbackFileBytesLimit;

  if (shouldInlineDirectly) {
    const fileDataUrl = await readFileAsDataUrl(file);
    if (fileDataUrl.length <= fallbackCharsLimit) {
      options?.onProgress?.(100);
      return {
        url: fileDataUrl,
        name: displayName,
        contentType,
        size: file.size,
        usedFallback: true,
      };
    }
  }

  // Fallback 3: Chunked Firestore file storage (supports large files up to 25 MB without Cloud Storage)
  if (file.size <= MAX_FIRESTORE_CHUNKED_FILE_BYTES) {
    try {
      return await uploadChunkedFileToFirestore(
        folder,
        userId,
        file,
        displayName,
        contentType,
        options?.allowedUserId,
        options?.onProgress,
        options?.secondaryAllowedUserId
      );
    } catch (chunkErr) {
      // If Firestore rules for stored_files aren't deployed yet and file fits inline, fall back gracefully
      if (file.size <= fallbackFileBytesLimit) {
        const fileDataUrl = await readFileAsDataUrl(file);
        if (fileDataUrl.length <= fallbackCharsLimit) {
          options?.onProgress?.(100);
          return {
            url: fileDataUrl,
            name: displayName,
            contentType,
            size: file.size,
            usedFallback: true,
          };
        }
      }
      console.warn('Chunked Firestore upload failed:', chunkErr);
      throw new Error(
        'تعذر حفظ الملف الكبير حالياً. تأكد من تفعيل تخزين الملفات أو تحديث قواعد Firestore. / Could not upload large file right now.'
      );
    }
  }

  throw new Error(
    'حجم الملف يتجاوز الحد الأقصى المتاح بدون خدمة التخزين السحابي (25 ميجابايت). / File size exceeds the 25 MB limit while Cloud Storage is unavailable.'
  );
}

export async function uploadProfileAttachmentToStorage(
  userId: string,
  file: File,
  options?: Pick<UploadAttachmentOptions, 'onProgress' | 'maxFallbackDataUrlChars'>
): Promise<UploadedAttachment> {
  return uploadAttachmentToStorage('profile_attachments', userId, file, {
    maxFallbackImageDim: 960,
    maxFallbackDataUrlChars: options?.maxFallbackDataUrlChars ?? MAX_FALLBACK_PROFILE_ATTACHMENT_CHARS,
    maxFallbackFileBytes: 100 * 1024,
    onProgress: options?.onProgress,
  });
}

export async function uploadImageToStorage(
  folder: StorageFolder,
  userId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const result = await uploadAttachmentToStorage(folder, userId, file, { onProgress });
  return result.url;
}

export async function uploadIntroVideoToStorage(
  userId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedAttachment> {
  if (!isVideoFile(file)) {
    throw new Error(
      'يرجى اختيار ملف فيديو صالح (MP4 أو WebM أو MOV). / Please select a valid video file (MP4, WebM, MOV).'
    );
  }
  return uploadAttachmentToStorage('profile_attachments', userId, file, {
    maxFallbackFileBytes: 150 * 1024,
    maxFallbackDataUrlChars: 220000,
    onProgress,
  });
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const isBase64 = /;base64/i.test(header);

    if (!isBase64) {
      return new Blob([decodeURIComponent(body)], { type: mime });
    }

    return new Blob([base64ToUint8Array(body)], { type: mime });
  } catch {
    return null;
  }
}

export async function fetchStoredFileBlob(
  url: string
): Promise<{ blob: Blob; fileName: string; contentType: string }> {
  const fileId = url.trim().slice(SILA_FILE_PREFIX.length).trim();
  if (!fileId) {
    throw new Error('Invalid stored file identifier.');
  }

  const metaSnap = await getDoc(doc(db, 'stored_files', fileId));
  if (!metaSnap.exists()) {
    throw new Error('الملف المرفق غير موجود أو تم حذفه. / Attached file not found.');
  }

  const meta = metaSnap.data() as {
    file_name?: string;
    content_type?: string;
    chunk_count?: number;
  };
  const chunkCount = Math.max(1, Number(meta.chunk_count) || 1);
  const contentType = meta.content_type || 'application/octet-stream';
  const fileName = meta.file_name || 'attachment';

  const parts: BlobPart[] = new Array(chunkCount);
  for (let start = 0; start < chunkCount; start += FIRESTORE_CHUNK_BATCH_SIZE) {
    const end = Math.min(chunkCount, start + FIRESTORE_CHUNK_BATCH_SIZE);
    const indices = Array.from({ length: end - start }, (_, offset) => start + offset);
    const snaps = await Promise.all(
      indices.map((idx) => getDoc(doc(db, 'stored_files', fileId, 'chunks', String(idx))))
    );
    snaps.forEach((snap, offset) => {
      if (!snap.exists()) {
        throw new Error('تعذر استرجاع جزء من الملف. / Incomplete stored file chunks.');
      }
      const dataStr = String((snap.data() as { data?: string }).data || '');
      parts[start + offset] = base64ToUint8Array(dataStr);
    });
  }

  return {
    blob: new Blob(parts, { type: contentType }),
    fileName,
    contentType,
  };
}

export async function resolveAttachmentDisplayUrl(url: string): Promise<string> {
  const clean = (url || '').trim();
  if (!clean || !isStoredFileUrl(clean)) {
    return clean;
  }
  const cached = resolvedObjectUrlCache.get(clean);
  if (cached) return cached;

  const existingPromise = resolvedDisplayUrlPromises.get(clean);
  if (existingPromise) return existingPromise;

  const loadPromise = fetchStoredFileBlob(clean)
    .then(({ blob }) => {
      const objUrl = URL.createObjectURL(blob);
      resolvedObjectUrlCache.set(clean, objUrl);
      resolvedDisplayUrlPromises.delete(clean);
      return objUrl;
    })
    .catch((err) => {
      resolvedDisplayUrlPromises.delete(clean);
      throw err;
    });

  resolvedDisplayUrlPromises.set(clean, loadPromise);
  return loadPromise;
}

export async function downloadAttachment(
  url: string,
  fileName = 'attachment'
): Promise<DownloadResult> {
  return downloadFromResolvedUrl({
    url,
    fileName,
    fetchStoredBlob: fetchStoredFileBlob,
    parseDataUrlToBlob: dataUrlToBlob,
  });
}
