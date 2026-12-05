import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInitialPrivateInfoPayload,
  buildInitialUserDocPayload,
  buildLegacyUserRepairPatch,
  collectOrphanUserCandidates,
  filterBranch3AllowedUserPatch,
  getAdminUserSortTimestampMs,
  hasAllRequiredUserDocKeys,
  normalizeBootUsername,
  parseOptionalFirestoreDate,
  resolveEffectiveProfileSetupStatus,
  resolveSafeFullName,
  resolveSafeTimezone,
  sortUsersForAdmin,
} from './userBootstrap';

test('resolveSafeFullName prefers displayName, then username, then email prefix, then fallback', () => {
  assert.equal(
    resolveSafeFullName({ displayName: 'Ahmed Hassan', username: 'ahmad_h', email: 'a@example.com' }),
    'Ahmed Hassan'
  );
  assert.equal(
    resolveSafeFullName({ displayName: 'A', username: '@ahmad_h', email: 'a@example.com' }),
    'ahmad_h'
  );
  assert.equal(
    resolveSafeFullName({ displayName: '', username: '', email: 'nour.ali@example.com' }),
    'nour.ali'
  );
  assert.equal(
    resolveSafeFullName({ displayName: '', username: '', email: 'x@y.com', isOwner: false }),
    'Sila edu User'
  );
  assert.equal(
    resolveSafeFullName({ displayName: '', username: '', email: 'x@y.com', isOwner: true }),
    'Sila edu Super Admin'
  );
});

test('normalizeBootUsername validates format and strips @ prefix', () => {
  assert.equal(normalizeBootUsername('  @Student_One '), 'student_one');
  assert.equal(normalizeBootUsername('ab'), undefined);
  assert.equal(normalizeBootUsername('invalid-name!'), undefined);
});

test('resolveSafeTimezone returns provided or valid fallback timezone', () => {
  assert.equal(resolveSafeTimezone('Africa/Cairo'), 'Africa/Cairo');
  const fallback = resolveSafeTimezone('');
  assert.ok(fallback.length >= 2);
});

test('buildInitialUserDocPayload creates active standard student record even before email verification', () => {
  const token = { __ts: 'SERVER_TIMESTAMP' };
  const payload = buildInitialUserDocPayload({
    uid: 'uid_new_123',
    email: 'new.student@example.com',
    username: '@New_Student',
    emailVerified: false,
    agreedLegal: true,
    isOwner: true, // Must be ignored when emailVerified is false
    nowToken: token,
  });

  assert.equal(payload.uid, 'uid_new_123');
  assert.equal(payload.role, 'student');
  assert.equal(payload.is_verified, false);
  assert.equal(payload.email_verified, false);
  assert.equal(payload.account_status, 'active');
  assert.equal(payload.is_deleted, false);
  assert.equal(payload.disclaimer_accepted, true);
  assert.equal(payload.terms_accepted, true);
  assert.equal(payload.privacy_accepted, true);
  assert.equal(payload.profile_setup_status, 'pending');
  assert.equal(payload.subscription_status, 'none');
  assert.equal(payload.subscription_plan, undefined);
  assert.equal(payload.username, 'new_student');
  assert.equal(payload.full_name, 'new_student');
  assert.equal(payload.last_login_at, token);
  assert.equal(payload.created_at, token);
  assert.equal(payload.updated_at, token);
});

test('buildInitialUserDocPayload grants super_admin only when isOwner && emailVerified', () => {
  const token = { __ts: 'SERVER_TIMESTAMP' };
  const ownerPayload = buildInitialUserDocPayload({
    uid: 'owner_uid',
    email: 'moftahm7174@gmail.com',
    emailVerified: true,
    isOwner: true,
    nowToken: token,
  });

  assert.equal(ownerPayload.role, 'super_admin');
  assert.equal(ownerPayload.is_verified, true);
  assert.equal(ownerPayload.email_verified, true);
  assert.equal(ownerPayload.subscription_status, 'active');
  assert.equal(ownerPayload.disclaimer_accepted, true);
  assert.equal(ownerPayload.profile_setup_status, 'completed');
});

test('buildInitialPrivateInfoPayload includes uid, email, phone, optional username, and timestamps', () => {
  const token = { __ts: 'SERVER_TIMESTAMP' };
  const info = buildInitialPrivateInfoPayload({
    uid: 'uid_1',
    email: 'user@example.com',
    phone: '',
    username: '@User_One',
    nowToken: token,
  });

  assert.equal(info.uid, 'uid_1');
  assert.equal(info.email, 'user@example.com');
  assert.equal(info.phone, '');
  assert.equal(info.username, 'user_one');
  assert.equal(info.last_login_at, token);
  assert.equal(info.updated_at, token);
});

test('parseOptionalFirestoreDate safely handles null, undefined, Date, and Timestamp-like objects', () => {
  assert.equal(parseOptionalFirestoreDate(null), undefined);
  assert.equal(parseOptionalFirestoreDate(undefined), undefined);
  assert.equal(parseOptionalFirestoreDate('not-a-date'), undefined);
  const d = parseOptionalFirestoreDate({ seconds: 1700000000, nanoseconds: 0 });
  assert.ok(d instanceof Date);
  assert.equal(d?.getTime(), 1700000000 * 1000);
});

test('sortUsersForAdmin sorts by created_at descending and handles null/undefined timestamps safely', () => {
  const missingCreatedUser = {
    uid: 'u_missing',
    created_at: undefined,
    updated_at: undefined,
  };
  const oldUser = {
    uid: 'u_old',
    created_at: new Date('2025-01-01T10:00:00Z'),
    updated_at: new Date('2025-01-01T10:00:00Z'),
  };
  const returningOlderSignup = {
    uid: 'u_returning',
    created_at: new Date('2025-02-01T10:00:00Z'),
    updated_at: new Date('2025-02-01T10:00:00Z'),
    last_login_at: new Date('2026-12-01T12:00:00Z'),
  };
  const brandNewUser = {
    uid: 'u_new',
    created_at: new Date('2026-12-01T15:00:00Z'),
    updated_at: new Date('2026-12-01T15:00:00Z'),
    last_login_at: new Date('2026-12-01T15:00:00Z'),
  };

  assert.equal(
    getAdminUserSortTimestampMs(brandNewUser),
    new Date('2026-12-01T15:00:00Z').getTime()
  );
  assert.equal(getAdminUserSortTimestampMs(missingCreatedUser), 0);
  const sorted = sortUsersForAdmin([
    missingCreatedUser,
    oldUser,
    returningOlderSignup,
    brandNewUser,
  ]);
  assert.deepEqual(
    sorted.map((u) => u.uid),
    ['u_new', 'u_returning', 'u_old', 'u_missing']
  );
});

test('buildLegacyUserRepairPatch backfills missing required schema fields without overwriting existing role', () => {
  const patch = buildLegacyUserRepairPatch({
    uid: 'legacy_uid_1',
    existingData: { role: 'instructor', status: 'active' },
    email: 'teacher@example.com',
    nowToken: 'SERVER_TS',
  });
  assert.equal(patch.uid, 'legacy_uid_1');
  assert.equal(patch.role, undefined);
  assert.equal(patch.full_name, 'teacher');
  assert.equal(patch.account_status, 'active');
  assert.equal(patch.subscription_status, 'none');
  assert.equal(patch.subscription_plan, undefined);
  assert.equal(patch.created_at, 'SERVER_TS');
});

test('collectOrphanUserCandidates discovers missing UIDs and includes explicit targetUid when missing', () => {
  const orphans = collectOrphanUserCandidates({
    existingUserIds: ['existing_1'],
    candidates: [
      { uid: 'existing_1', name: 'Existing User' },
      { uid: 'orphan_1', name: 'Sara Ali' },
      { uid: 'orphan_1', name: '' },
    ],
    explicitTargetUid: 'LDVcTpjRcfQHYHNVrSuCnA8DPxj2',
  });

  assert.deepEqual(orphans, [
    { uid: 'orphan_1', inferredName: 'Sara Ali' },
    { uid: 'LDVcTpjRcfQHYHNVrSuCnA8DPxj2', inferredName: undefined },
  ]);
});

test('normalizeBootUsername supports lowercase letters, digits, underscores, and dots without spaces', () => {
  assert.equal(normalizeBootUsername('  @Ahmed.Ali_2 '), 'ahmed.ali_2');
  assert.equal(normalizeBootUsername('...'), undefined);
  assert.equal(normalizeBootUsername('ahmed ali'), undefined);
});

test('buildInitialUserDocPayload separates duplicate displayName from unique usernameNormalized', () => {
  const token = { __ts: 'SERVER_TIMESTAMP' };
  const userA = buildInitialUserDocPayload({
    uid: 'uid_a',
    displayName: 'Ahmed Ali',
    email: 'a@example.com',
    username: 'Ahmed.Ali',
    emailVerified: true,
    nowToken: token,
  });
  const userB = buildInitialUserDocPayload({
    uid: 'uid_b',
    displayName: 'Ahmed Ali',
    email: 'b@example.com',
    username: 'ahmed_ali_2',
    emailVerified: true,
    nowToken: token,
  });

  assert.equal(userA.full_name, 'Ahmed Ali');
  assert.equal(userA.displayName, 'Ahmed Ali');
  assert.equal(userB.full_name, 'Ahmed Ali');
  assert.equal(userB.displayName, 'Ahmed Ali');
  assert.equal(userA.username, 'ahmed.ali');
  assert.equal(userA.usernameNormalized, 'ahmed.ali');
  assert.equal(userB.usernameNormalized, 'ahmed_ali_2');
});

test('buildLegacyUserRepairPatch backfills displayName and usernameNormalized safely', () => {
  const patch = buildLegacyUserRepairPatch({
    uid: 'uid_legacy_2',
    existingData: {
      full_name: 'Sara Mohamed',
      username: 'sara.m',
    },
    nowToken: 'SERVER_TS',
  });
  assert.equal(patch.displayName, 'Sara Mohamed');
  assert.equal(patch.usernameNormalized, 'sara.m');
});

test('resolveEffectiveProfileSetupStatus respects explicit statuses, owner override, and legacy fallback', () => {
  assert.equal(resolveEffectiveProfileSetupStatus(null), 'pending');
  assert.equal(
    resolveEffectiveProfileSetupStatus({ role: 'super_admin', profile_setup_status: 'pending' }),
    'completed'
  );
  assert.equal(
    resolveEffectiveProfileSetupStatus({
      role: 'student',
      profile_setup_status: 'skipped',
      disclaimer_accepted: false,
    }),
    'skipped'
  );
  assert.equal(
    resolveEffectiveProfileSetupStatus({
      role: 'instructor',
      profile_setup_status: 'pending',
      disclaimer_accepted: true,
    }),
    'pending'
  );
  assert.equal(
    resolveEffectiveProfileSetupStatus({
      role: 'academy',
      profile_setup_status: 'completed',
      disclaimer_accepted: true,
    }),
    'completed'
  );
  assert.equal(
    resolveEffectiveProfileSetupStatus({ role: 'instructor', disclaimer_accepted: true }),
    'completed'
  );
  assert.equal(
    resolveEffectiveProfileSetupStatus({ role: 'student', disclaimer_accepted: false }),
    'pending'
  );
});

test('hasAllRequiredUserDocKeys and filterBranch3AllowedUserPatch prevent forbidden optional fields on role switches', () => {
  const existingDoc = {
    uid: '24i175b9NTSY8REBGIGTvUQ1Ejn1',
    role: 'student',
    full_name: 'Student One',
    country: '',
    city: '',
    timezone: 'Africa/Cairo',
    is_verified: false,
    disclaimer_accepted: false,
    subscription_status: 'none',
    subscription_plan: 'none',
    created_at: 'TS_OLD',
    updated_at: 'TS_OLD',
  };

  assert.equal(hasAllRequiredUserDocKeys(existingDoc), true);
  assert.equal(hasAllRequiredUserDocKeys({ ...existingDoc, created_at: undefined }), false);

  const rawPatch = buildLegacyUserRepairPatch({
    uid: '24i175b9NTSY8REBGIGTvUQ1Ejn1',
    existingData: existingDoc,
    nowToken: 'SERVER_TS',
  });
  assert.equal(rawPatch.account_status, 'active');
  assert.equal(rawPatch.is_deleted, false);

  const filtered = filterBranch3AllowedUserPatch(rawPatch);
  assert.equal('account_status' in filtered, false);
  assert.equal('is_deleted' in filtered, false);
  assert.equal('created_at' in filtered, false);
  assert.equal(filtered.displayName, 'Student One');
});

test('buildLegacyUserRepairPatch repairs missing created_at even when legacy createdAt exists', () => {
  const patch = buildLegacyUserRepairPatch({
    uid: 'legacy_uid_2',
    existingData: {
      displayName: 'Nour',
      createdAt: 'OLD_TS',
    },
    nowToken: 'SERVER_TS',
  });
  assert.equal(patch.full_name, 'Nour');
  assert.equal(patch.created_at, 'SERVER_TS');
});
