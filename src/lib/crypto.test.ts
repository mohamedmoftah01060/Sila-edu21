import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptMeetingRoomUrl,
  decryptMeetingUrl,
  encryptMeetingRoomUrl,
  encryptMeetingUrl,
  normalizeAndValidateMeetingUrl,
} from './crypto';

test('encryptMeetingUrl generates random per-vault keys and round-trips safely', async () => {
  const url = 'https://meet.google.com/abc-defg-hij';
  const a = await encryptMeetingUrl(url, 'enr_1', 'prov_1');
  const b = await encryptMeetingUrl(url, 'enr_1', 'prov_1');

  assert.ok(a.vault_key.length >= 40);
  assert.notEqual(a.vault_key, b.vault_key);
  assert.notEqual(a.iv, b.iv);

  const decrypted = await decryptMeetingUrl(
    a.encrypted_meeting_url,
    a.iv,
    'enr_1',
    'prov_1',
    a.vault_key
  );
  assert.equal(decrypted, url);

  // Public IDs alone without vault_key must NOT decrypt v2 ciphertexts
  await assert.rejects(() =>
    decryptMeetingUrl(a.encrypted_meeting_url, a.iv, 'enr_1', 'prov_1')
  );
});

test('encryptMeetingRoomUrl and decryptMeetingRoomUrl round-trip with vault_key', async () => {
  const raw = 'zoom.us/j/123456789';
  const enc = await encryptMeetingRoomUrl(raw, 'room_1', 'teacher_1');
  const plain = await decryptMeetingRoomUrl(
    enc.encrypted_url,
    enc.iv,
    'room_1',
    'teacher_1',
    enc.vault_key
  );
  assert.equal(plain, 'https://zoom.us/j/123456789');
});

test('decryptMeetingUrl retains legacy v1 deterministic key compatibility when vault_key is absent', async () => {
  const enc = new TextEncoder();
  const seed = enc.encode('sila-classroom-vault::enr_legacy::prov_legacy');
  const hash = await crypto.subtle.digest('SHA-256', seed);
  const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode('https://meet.jit.si/sila-legacy-room')
  );

  const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
  const plain = await decryptMeetingUrl(
    b64(new Uint8Array(cipher)),
    b64(iv),
    'enr_legacy',
    'prov_legacy'
  );
  assert.equal(plain, 'https://meet.jit.si/sila-legacy-room');
});

test('normalizeAndValidateMeetingUrl rejects unsafe schemes and empty values', () => {
  assert.throws(() => normalizeAndValidateMeetingUrl(''));
  assert.throws(() => normalizeAndValidateMeetingUrl('javascript:alert(1)'));
  assert.throws(() => normalizeAndValidateMeetingUrl('data:text/html,<script>alert(1)</script>'));
  assert.throws(() => normalizeAndValidateMeetingUrl('ftp://example.com/meeting'));
  assert.equal(
    normalizeAndValidateMeetingUrl('https://teams.microsoft.com/l/meetup-join/xyz'),
    'https://teams.microsoft.com/l/meetup-join/xyz'
  );
});
