import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDatedBackupFilename,
  classifyDownloadStrategy,
  ensureFilenameExtension,
  extractFilenameFromUrl,
  formatBackupDateStamp,
  inferMimeTypeFromFilename,
  isSafeDownloadableUrl,
  sanitizeDownloadFilename,
  uint8ArrayToBase64,
} from './fileDownloader';

test('sanitizeDownloadFilename removes unsafe characters and path traversal', () => {
  assert.equal(sanitizeDownloadFilename('../../etc/passwd'), 'etc_passwd');
  assert.equal(sanitizeDownloadFilename('a/b\\c:d*e?f"g<h>i|j.pdf'), 'a_b_c_d_e_f_g_h_i_j.pdf');
  assert.equal(sanitizeDownloadFilename('   '), 'sila-download');
  assert.equal(sanitizeDownloadFilename('شهادة تدريب 2026.pdf'), 'شهادة تدريب 2026.pdf');
});

test('formatBackupDateStamp and buildDatedBackupFilename include readable date and extension', () => {
  const stamp = formatBackupDateStamp('2026-11-26T18:05:30.123Z');
  assert.equal(stamp, '2026-11-26_18-05-30');

  assert.equal(
    buildDatedBackupFilename('platform', '2026-11-26T18:05:30.123Z'),
    'sila-platform-backup-2026-11-26_18-05-30.json'
  );
  assert.equal(
    buildDatedBackupFilename('user', '2026-11-26T18:05:30.123Z', 'zip'),
    'sila-user-rights-backup-2026-11-26_18-05-30.zip'
  );
});

test('inferMimeTypeFromFilename and ensureFilenameExtension resolve expected types', () => {
  assert.equal(inferMimeTypeFromFilename('backup.json'), 'application/json;charset=utf-8');
  assert.equal(inferMimeTypeFromFilename('report.csv'), 'text/csv;charset=utf-8');
  assert.equal(inferMimeTypeFromFilename('receipt.pdf'), 'application/pdf');
  assert.equal(inferMimeTypeFromFilename('app-release.apk'), 'application/vnd.android.package-archive');

  assert.equal(ensureFilenameExtension('receipt_123', 'image/jpeg'), 'receipt_123.jpg');
  assert.equal(ensureFilenameExtension('backup', 'application/json;charset=utf-8'), 'backup.json');
  assert.equal(ensureFilenameExtension('notes.pdf', 'application/pdf'), 'notes.pdf');
});

test('isSafeDownloadableUrl allows valid schemes and blocks dangerous protocols', () => {
  assert.equal(isSafeDownloadableUrl('https://firebasestorage.googleapis.com/v0/b/app/o/x.pdf'), true);
  assert.equal(isSafeDownloadableUrl('http://localhost:3000/test.json'), true);
  assert.equal(isSafeDownloadableUrl('data:application/json;base64,e30='), true);
  assert.equal(isSafeDownloadableUrl('blob:https://example.com/123'), true);
  assert.equal(isSafeDownloadableUrl('sila-file://sf_12345'), true);
  assert.equal(isSafeDownloadableUrl('/assets/test.pdf'), true);

  assert.equal(isSafeDownloadableUrl(''), false);
  assert.equal(isSafeDownloadableUrl('javascript:alert(1)'), false);
  assert.equal(isSafeDownloadableUrl('file:///etc/passwd'), false);
});

test('extractFilenameFromUrl strips Firebase timestamp prefix cleanly', () => {
  const fbUrl =
    'https://firebasestorage.googleapis.com/v0/b/sila.appspot.com/o/chat_files%2Fuid1%2F1732640000000_lesson_notes.pdf?alt=media';
  assert.equal(extractFilenameFromUrl(fbUrl), 'lesson_notes.pdf');
});

test('classifyDownloadStrategy routes native Android and browser downloads properly', () => {
  assert.equal(
    classifyDownloadStrategy({ isNative: true, sourceKind: 'bytes' }),
    'native_save_bytes'
  );
  assert.equal(
    classifyDownloadStrategy({ isNative: true, sourceKind: 'stored' }),
    'native_save_bytes'
  );
  assert.equal(
    classifyDownloadStrategy({ isNative: true, sourceKind: 'http' }),
    'native_download_url'
  );
  assert.equal(
    classifyDownloadStrategy({ isNative: false, sourceKind: 'bytes' }),
    'browser_blob'
  );
  assert.equal(
    classifyDownloadStrategy({ isNative: false, sourceKind: 'http' }),
    'browser_fetch_or_external'
  );
});

test('uint8ArrayToBase64 encodes UTF-8 JSON bytes accurately', () => {
  const text = '{"app":"Sila","ar":"صلة"}';
  const bytes = new TextEncoder().encode(text);
  const b64 = uint8ArrayToBase64(bytes);
  const decoded = Buffer.from(b64, 'base64').toString('utf8');
  assert.equal(decoded, text);
});
