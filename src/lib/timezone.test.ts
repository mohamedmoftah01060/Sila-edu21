import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectUserTimeZone,
  formatDateTimeWithTimeZone,
  formatTimeWithTimeZone,
  isValidTimeZone,
  parseUtcDate,
  resolveSafeTimeZone,
  toUtcIsoString,
} from './timezone';

test('detectUserTimeZone and resolveSafeTimeZone return valid IANA zones', () => {
  const detected = detectUserTimeZone();
  assert.ok(detected.length > 0);
  assert.equal(isValidTimeZone(detected), true);
  assert.equal(resolveSafeTimeZone('Africa/Cairo'), 'Africa/Cairo');
  assert.equal(resolveSafeTimeZone('Asia/Riyadh'), 'Asia/Riyadh');
  assert.equal(isValidTimeZone('Invalid/Zone_999'), false);
  assert.equal(resolveSafeTimeZone('Invalid/Zone_999'), detected);
});

test('toUtcIsoString and parseUtcDate round-trip UTC timestamps cleanly', () => {
  const sample = new Date('2026-11-28T18:00:00.000Z');
  const iso = toUtcIsoString(sample);
  assert.equal(iso, '2026-11-28T18:00:00.000Z');
  const parsed = parseUtcDate(iso);
  assert.ok(parsed);
  assert.equal(parsed.getTime(), sample.getTime());
  assert.equal(parseUtcDate('not-a-date'), undefined);
});

test('formatTimeWithTimeZone displays localized time with explicit timezone label', () => {
  const utcDate = new Date('2026-11-28T18:00:00.000Z');
  const cairo = formatTimeWithTimeZone(utcDate, 'en', 'Africa/Cairo');
  const riyadh = formatTimeWithTimeZone(utcDate, 'en', 'Asia/Riyadh');

  assert.equal(cairo, '08:00 PM (Africa/Cairo)');
  assert.equal(riyadh, '09:00 PM (Asia/Riyadh)');
  assert.equal(formatTimeWithTimeZone(undefined, 'en'), 'N/A');
  assert.equal(formatTimeWithTimeZone(undefined, 'ar'), 'غير محدد');
});

test('formatDateTimeWithTimeZone includes local date, time, and timezone suffix', () => {
  const utcDate = new Date('2026-11-28T18:00:00.000Z');
  const formatted = formatDateTimeWithTimeZone(utcDate, 'en', 'Africa/Cairo');
  assert.ok(formatted.includes('Nov 28'));
  assert.ok(formatted.includes('08:00 PM'));
  assert.ok(formatted.endsWith('(Africa/Cairo)'));
});
