import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGroupInvitePreviewPayload,
  buildGroupInviteUrl,
  canManageGroupInvite,
  extractInviteCodeFromSearch,
  generateGroupInviteCode,
  isGroupInviteUsable,
  isValidGroupInviteCodeFormat,
  normalizeGroupInviteCode,
  parseGroupInviteDoc,
} from './groupInvites';

test('generateGroupInviteCode produces high-entropy uppercase GRP-XXXXXXXXXX codes without ambiguous chars', () => {
  for (let i = 0; i < 25; i++) {
    const code = generateGroupInviteCode();
    assert.match(code, /^GRP-[A-Z0-9]{10}$/);
    assert.equal(isValidGroupInviteCodeFormat(code), true);
  }
});

test('normalizeGroupInviteCode handles bare codes, missing hyphen, whitespace, and pasted URLs', () => {
  assert.equal(normalizeGroupInviteCode(' grp-x92a '), 'GRP-X92A');
  assert.equal(normalizeGroupInviteCode('grpx92a'), 'GRP-X92A');
  assert.equal(
    normalizeGroupInviteCode('https://sila-edu.app/?invite=grp-k4m9'),
    'GRP-K4M9'
  );
  assert.equal(normalizeGroupInviteCode('?invite=GRP-AB12&lang=ar'), 'GRP-AB12');
  assert.equal(normalizeGroupInviteCode('invalid'), null);
  assert.equal(normalizeGroupInviteCode('GRP-12'), null);
  assert.equal(normalizeGroupInviteCode(''), null);
});

test('extractInviteCodeFromSearch reads ?invite= query safely', () => {
  assert.equal(extractInviteCodeFromSearch('?invite=grp-x92a'), 'GRP-X92A');
  assert.equal(extractInviteCodeFromSearch('foo=bar&invite=GRP-9Z7B'), 'GRP-9Z7B');
  assert.equal(extractInviteCodeFromSearch('?invite=bad'), null);
  assert.equal(extractInviteCodeFromSearch(''), null);
});

test('buildGroupInviteUrl constructs deep link URL cleanly', () => {
  assert.equal(
    buildGroupInviteUrl('grp-x92a', 'https://sila.example.com/'),
    'https://sila.example.com/?invite=GRP-X92A'
  );
  assert.equal(buildGroupInviteUrl('bad-code', 'https://sila.example.com'), '');
});

test('canManageGroupInvite restricts management to group owner or assigned teacher (excludes substitute)', () => {
  const group = {
    provider_id: 'acad_1',
    assigned_teacher_uid: 'teacher_1',
    substitute_teacher_uid: 'sub_1',
  };
  assert.equal(canManageGroupInvite(group, 'acad_1'), true);
  assert.equal(canManageGroupInvite(group, 'teacher_1'), true);
  assert.equal(canManageGroupInvite(group, 'sub_1'), false);
  assert.equal(canManageGroupInvite(group, 'student_1'), false);
  assert.equal(canManageGroupInvite(group, null), false);
});

test('isGroupInviteUsable checks active state and format', () => {
  assert.equal(isGroupInviteUsable({ code: 'GRP-X92A', isActive: true }), true);
  assert.equal(isGroupInviteUsable({ code: 'GRP-X92A', isActive: false }), false);
  assert.equal(isGroupInviteUsable({ code: 'BAD', isActive: true }), false);
  assert.equal(isGroupInviteUsable(null), false);
});

test('buildGroupInvitePreviewPayload strips student PII and formats public preview cleanly', () => {
  const sessionDate = new Date('2026-12-01T18:00:00.000Z');
  const payload = buildGroupInvitePreviewPayload({
    code: 'grp-x92a',
    groupId: 'grp_123',
    providerId: 'acad_1',
    providerName: 'Al-Noor Academy',
    teacherUid: 'tch_1',
    teacherName: 'Ustadha Mariam',
    title: 'Tajweed Intensive',
    listing: {
      id: 'lst_1',
      title: 'Tajweed Mastery',
      price: 450,
      currency: 'egp',
      pricing_model: 'monthly',
    },
    workingDays: ['Sat', 'Tue'],
    workingHours: '08:00 PM',
    nextSessionAt: sessionDate,
    durationMinutes: 60,
    isActive: true,
    usesCount: 3,
  });

  assert.equal(payload.code, 'GRP-X92A');
  assert.equal(payload.currency, 'EGP');
  assert.equal(payload.price, 450);
  assert.equal(payload.usesCount, 3);
  assert.equal('member_ids' in payload, false);
  assert.equal('member_names' in payload, false);
  assert.equal('notes' in payload, false);

  const parsed = parseGroupInviteDoc('GRP-X92A', {
    ...payload,
    createdAt: new Date('2026-11-28T10:00:00.000Z'),
    updatedAt: new Date('2026-11-28T10:00:00.000Z'),
  });
  assert.equal(parsed.code, 'GRP-X92A');
  assert.equal(parsed.nextSessionAt?.toISOString(), '2026-12-01T18:00:00.000Z');
  assert.equal(parsed.pricingModel, 'monthly');
});

test('buildGroupInvitePreviewPayload and parseGroupInviteDoc preserve full_course and negotiable pricing models', () => {
  for (const model of ['full_course', 'negotiable'] as const) {
    const payload = buildGroupInvitePreviewPayload({
      code: 'GRP-M5N2',
      groupId: 'grp_2',
      providerId: 'acad_2',
      providerName: 'Sila Academy',
      title: 'Arabic Track',
      listing: {
        id: 'lst_2',
        title: 'Arabic Mastery',
        price: 1200,
        currency: 'USD',
        pricing_model: model,
      },
      workingDays: ['Mon', 'Thu'],
      workingHours: '07:00 PM',
      isActive: true,
    });
    assert.equal(payload.pricingModel, model);
    const parsed = parseGroupInviteDoc('GRP-M5N2', payload);
    assert.equal(parsed.pricingModel, model);
  }
});
