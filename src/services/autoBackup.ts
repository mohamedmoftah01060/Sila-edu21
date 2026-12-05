import {
  BackupSummaryCounts,
  overwriteDriveBackup,
  SilaBackupEnvelope,
  SilaBackupScope,
  uploadNewDriveBackup,
} from './googleDriveBackup';

export type AutoBackupIntervalMinutes = 5 | 15 | 30;
export type VaultBackupMode = 'auto' | 'manual';
export type VaultBackupReason = 'auto_change' | 'auto_interval' | 'auto_exit' | 'manual';

export interface AutoBackupSettings {
  autoBackupEnabled: boolean;
  autoDriveSyncEnabled: boolean;
  intervalMinutes: AutoBackupIntervalMinutes;
  lastAutoBackupAt?: string;
  lastAutoBackupSha256?: string;
  lastManualBackupAt?: string;
  lastDriveSyncAt?: string;
  lastDriveAutoFileId?: string;
  lastDriveAutoFileName?: string;
  lastDriveSyncedSha256?: string;
  lastDriveError?: string;
}

export interface LocalVaultBackupRecord {
  id: string;
  uid: string;
  scope: SilaBackupScope;
  mode: VaultBackupMode;
  reason: VaultBackupReason;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  summary: BackupSummaryCounts;
  envelope: SilaBackupEnvelope;
}

export const AUTO_BACKUP_UPDATED_EVENT = 'sila:backup-vault-updated';
export const AUTO_BACKUP_SETTINGS_EVENT = 'sila:backup-settings-updated';
export const TRIGGER_MANUAL_BACKUP_EVENT = 'sila:trigger-manual-backup-now';

const DB_NAME = 'SilaBackupVaultDB';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const SETTINGS_STORAGE_PREFIX = 'sila_auto_backup_settings_v1_';
const FALLBACK_VAULT_PREFIX = 'sila_auto_backup_vault_fallback_v1_';
const MAX_AUTO_SNAPSHOTS = 15;
const MAX_MANUAL_SNAPSHOTS = 15;

const DEFAULT_SETTINGS: AutoBackupSettings = {
  autoBackupEnabled: true,
  autoDriveSyncEnabled: true,
  intervalMinutes: 5,
};

function settingsKey(uid: string, scope: SilaBackupScope): string {
  return `${SETTINGS_STORAGE_PREFIX}${uid}_${scope}`;
}

function fallbackVaultKey(uid: string, scope: SilaBackupScope): string {
  return `${FALLBACK_VAULT_PREFIX}${uid}_${scope}`;
}

export function getAutoBackupSettings(
  uid: string,
  scope: SilaBackupScope
): AutoBackupSettings {
  if (typeof window === 'undefined' || !uid) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(settingsKey(uid, scope));
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AutoBackupSettings>;
    const interval =
      parsed.intervalMinutes === 15 || parsed.intervalMinutes === 30
        ? parsed.intervalMinutes
        : 5;
    return {
      autoBackupEnabled: parsed.autoBackupEnabled !== false,
      autoDriveSyncEnabled: parsed.autoDriveSyncEnabled !== false,
      intervalMinutes: interval,
      lastAutoBackupAt: parsed.lastAutoBackupAt,
      lastAutoBackupSha256: parsed.lastAutoBackupSha256,
      lastManualBackupAt: parsed.lastManualBackupAt,
      lastDriveSyncAt: parsed.lastDriveSyncAt,
      lastDriveAutoFileId: parsed.lastDriveAutoFileId,
      lastDriveAutoFileName: parsed.lastDriveAutoFileName,
      lastDriveSyncedSha256: parsed.lastDriveSyncedSha256,
      lastDriveError: parsed.lastDriveError,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveAutoBackupSettings(
  uid: string,
  scope: SilaBackupScope,
  patch: Partial<AutoBackupSettings>
): AutoBackupSettings {
  const current = getAutoBackupSettings(uid, scope);
  const next: AutoBackupSettings = {
    ...current,
    ...patch,
  };
  if (typeof window !== 'undefined' && uid) {
    try {
      window.localStorage.setItem(settingsKey(uid, scope), JSON.stringify(next));
      window.dispatchEvent(
        new CustomEvent(AUTO_BACKUP_SETTINGS_EVENT, {
          detail: { uid, scope, settings: next },
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('uid_scope', ['uid', 'scope'], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function readFallbackList(uid: string, scope: SilaBackupScope): LocalVaultBackupRecord[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(fallbackVaultKey(uid, scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalVaultBackupRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFallbackList(
  uid: string,
  scope: SilaBackupScope,
  records: LocalVaultBackupRecord[]
): void {
  if (typeof window === 'undefined' || !uid) return;
  const trimmed = [...records];
  while (trimmed.length > 0) {
    try {
      window.localStorage.setItem(fallbackVaultKey(uid, scope), JSON.stringify(trimmed));
      return;
    } catch {
      trimmed.pop();
    }
  }
}

export async function listVaultBackups(
  uid: string,
  scope: SilaBackupScope
): Promise<LocalVaultBackupRecord[]> {
  if (!uid) return [];
  try {
    const db = await openVaultDb();
    const records = await new Promise<LocalVaultBackupRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('uid_scope');
      const req = index.getAll(IDBKeyRange.only([uid, scope]));
      req.onsuccess = () => resolve((req.result || []) as LocalVaultBackupRecord[]);
      req.onerror = () => reject(req.error || new Error('Failed to read vault backups'));
    });
    db.close();
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return readFallbackList(uid, scope).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }
}

async function putVaultRecord(record: LocalVaultBackupRecord): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save vault record'));
  });
  db.close();
}

async function deleteVaultRecordFromIdb(id: string): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to delete vault record'));
  });
  db.close();
}

function emitVaultUpdated(uid: string, scope: SilaBackupScope): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(AUTO_BACKUP_UPDATED_EVENT, {
      detail: { uid, scope },
    })
  );
}

export async function saveVaultBackup(params: {
  uid: string;
  scope: SilaBackupScope;
  mode: VaultBackupMode;
  reason: VaultBackupReason;
  envelope: SilaBackupEnvelope;
}): Promise<{ saved: boolean; record: LocalVaultBackupRecord; deduplicated: boolean }> {
  const { uid, scope, mode, reason, envelope } = params;
  const existing = await listVaultBackups(uid, scope);
  const sha256 = envelope.integrity.sha256;
  const nowIso = new Date().toISOString();

  // Deduplicate automatic snapshots when exact content SHA-256 hasn't changed
  if (mode === 'auto' && existing.length > 0 && existing[0].sha256 === sha256) {
    saveAutoBackupSettings(uid, scope, {
      lastAutoBackupAt: nowIso,
      lastAutoBackupSha256: sha256,
    });
    return { saved: false, record: existing[0], deduplicated: true };
  }

  const serialized = JSON.stringify(envelope);
  const sizeBytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(serialized).length
      : serialized.length;

  const record: LocalVaultBackupRecord = {
    id: `${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    uid,
    scope,
    mode,
    reason,
    createdAt: nowIso,
    sizeBytes,
    sha256,
    summary: envelope.summary,
    envelope,
  };

  try {
    await putVaultRecord(record);

    // Prune rolling history separately for auto & manual snapshots
    const updatedAll = [record, ...existing];
    const autoToDelete = updatedAll
      .filter((r) => r.mode === 'auto')
      .slice(MAX_AUTO_SNAPSHOTS);
    const manualToDelete = updatedAll
      .filter((r) => r.mode === 'manual')
      .slice(MAX_MANUAL_SNAPSHOTS);
    for (const oldRec of [...autoToDelete, ...manualToDelete]) {
      await deleteVaultRecordFromIdb(oldRec.id).catch(() => undefined);
    }
  } catch {
    // Fallback to localStorage (keep up to 4 snapshots when IDB is unavailable)
    const combined = [record, ...existing].slice(0, 4);
    writeFallbackList(uid, scope, combined);
  }

  saveAutoBackupSettings(
    uid,
    scope,
    mode === 'auto'
      ? {
          lastAutoBackupAt: nowIso,
          lastAutoBackupSha256: sha256,
        }
      : {
          lastManualBackupAt: nowIso,
          lastAutoBackupSha256: sha256,
        }
  );
  emitVaultUpdated(uid, scope);

  return { saved: true, record, deduplicated: false };
}

export async function deleteVaultBackup(
  uid: string,
  scope: SilaBackupScope,
  id: string
): Promise<void> {
  try {
    await deleteVaultRecordFromIdb(id);
  } catch {
    const existing = readFallbackList(uid, scope).filter((r) => r.id !== id);
    writeFallbackList(uid, scope, existing);
  }
  emitVaultUpdated(uid, scope);
}

export function buildAutoDriveBackupFilename(scope: SilaBackupScope): string {
  return scope === 'platform'
    ? 'sila-platform-auto-backup-latest.json'
    : 'sila-auto-backup-latest.json';
}

export async function syncEnvelopeToDriveAutoFile(params: {
  accessToken: string;
  uid: string;
  scope: SilaBackupScope;
  envelope: SilaBackupEnvelope;
  force?: boolean;
}): Promise<{ synced: boolean; fileId?: string; fileName?: string }> {
  const { accessToken, uid, scope, envelope, force = false } = params;
  const settings = getAutoBackupSettings(uid, scope);
  const sha256 = envelope.integrity.sha256;

  if (!force && settings.lastDriveSyncedSha256 === sha256 && settings.lastDriveAutoFileId) {
    return {
      synced: false,
      fileId: settings.lastDriveAutoFileId,
      fileName: settings.lastDriveAutoFileName,
    };
  }

  const targetName = buildAutoDriveBackupFilename(scope);
  let uploaded;

  if (settings.lastDriveAutoFileId) {
    try {
      uploaded = await overwriteDriveBackup(
        accessToken,
        settings.lastDriveAutoFileId,
        envelope,
        targetName
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // If file was deleted from Drive by user, recreate it cleanly
      if (msg.includes('404') || msg.toLowerCase().includes('not found')) {
        uploaded = await uploadNewDriveBackup(accessToken, envelope, targetName);
      } else {
        throw err;
      }
    }
  } else {
    uploaded = await uploadNewDriveBackup(accessToken, envelope, targetName);
  }

  saveAutoBackupSettings(uid, scope, {
    lastDriveSyncAt: new Date().toISOString(),
    lastDriveAutoFileId: uploaded.id,
    lastDriveAutoFileName: uploaded.name,
    lastDriveSyncedSha256: sha256,
    lastDriveError: undefined,
  });

  return {
    synced: true,
    fileId: uploaded.id,
    fileName: uploaded.name,
  };
}
