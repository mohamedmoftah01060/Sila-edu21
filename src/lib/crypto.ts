// Client-side AES-GCM encryption for Virtual Classroom meeting URLs.
// Uses a per-vault random 256-bit AES-GCM content key (v2) stored strictly inside
// the rule-protected `vault` subcollection so possession of public IDs (enrollmentId,
// providerId, roomId, senderId) alone can never derive the decryption key.
// Legacy v1 (without `vault_key`) remains supported read-only for backward compatibility.

async function deriveLegacyV1Key(scopeId: string, ownerId: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const seedMaterial = enc.encode(`sila-classroom-vault::${scopeId}::${ownerId}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', seedMaterial);
  return crypto.subtle.importKey('raw', hashBuffer, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const view = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    view[i] = binary.charCodeAt(i);
  }
  return buffer;
}

async function generateRandomVaultKey(): Promise<{ key: CryptoKey; vault_key: string }> {
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
  return {
    key,
    vault_key: bytesToBase64(keyBytes),
  };
}

async function importVaultKey(vaultKeyBase64: string): Promise<CryptoKey> {
  const rawBuffer = base64ToArrayBuffer(vaultKeyBase64);
  if (rawBuffer.byteLength !== 32) {
    throw new Error('Invalid vault encryption key length.');
  }
  return crypto.subtle.importKey('raw', rawBuffer, { name: 'AES-GCM' }, false, ['decrypt']);
}

export function normalizeAndValidateMeetingUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('يرجى إدخال رابط الاجتماع. / Please enter a meeting URL.');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    throw new Error('يُسمح فقط بروابط http أو https. / Only http or https URLs are allowed.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('رابط الاجتماع غير صالح. / Invalid meeting URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('يُسمح فقط بروابط http أو https. / Only http or https URLs are allowed.');
  }
  return parsed.toString();
}

export async function encryptMeetingUrl(
  rawUrl: string,
  _enrollmentId?: string,
  _providerId?: string
): Promise<{ encrypted_meeting_url: string; iv: string; vault_key: string }> {
  const safeUrl = normalizeAndValidateMeetingUrl(rawUrl);
  const { key, vault_key } = await generateRandomVaultKey();
  const ivBuffer = new ArrayBuffer(12);
  const ivBytes = new Uint8Array(ivBuffer);
  crypto.getRandomValues(ivBytes);
  const encoded = new TextEncoder().encode(safeUrl);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBuffer },
    key,
    encoded
  );

  return {
    encrypted_meeting_url: bytesToBase64(new Uint8Array(cipherBuffer)),
    iv: bytesToBase64(ivBytes),
    vault_key,
  };
}

export async function decryptMeetingUrl(
  encryptedBase64: string,
  ivBase64: string,
  enrollmentId: string,
  providerId: string,
  vaultKeyBase64?: string
): Promise<string> {
  const key =
    vaultKeyBase64 && vaultKeyBase64.trim()
      ? await importVaultKey(vaultKeyBase64.trim())
      : await deriveLegacyV1Key(enrollmentId, providerId);
  const ivBuffer = base64ToArrayBuffer(ivBase64);
  const cipherBuffer = base64ToArrayBuffer(encryptedBase64);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBuffer },
    key,
    cipherBuffer
  );
  const decoded = new TextDecoder().decode(plainBuffer);
  return normalizeAndValidateMeetingUrl(decoded);
}

export async function encryptMeetingRoomUrl(
  rawUrl: string,
  _roomId?: string,
  _senderId?: string
): Promise<{ encrypted_url: string; iv: string; vault_key: string }> {
  const { encrypted_meeting_url, iv, vault_key } = await encryptMeetingUrl(rawUrl);
  return { encrypted_url: encrypted_meeting_url, iv, vault_key };
}

export async function decryptMeetingRoomUrl(
  encryptedBase64: string,
  ivBase64: string,
  roomId: string,
  senderId: string,
  vaultKeyBase64?: string
): Promise<string> {
  return decryptMeetingUrl(
    encryptedBase64,
    ivBase64,
    `room::${roomId}`,
    senderId,
    vaultKeyBase64
  );
}
