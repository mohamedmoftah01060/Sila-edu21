import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAccountRestriction,
  evaluateAppVersionGate,
  getSuspensionEndDateFromPreset,
  normalizeAccountStatus,
} from './accountStatus';

test('normalizeAccountStatus defaults invalid/empty values to active', () => {
  assert.equal(normalizeAccountStatus(undefined), 'active');
  assert.equal(normalizeAccountStatus('unknown'), 'active');
  assert.equal(normalizeAccountStatus('suspended'), 'suspended');
  assert.equal(normalizeAccountStatus('banned'), 'banned');
});

test('evaluateAccountRestriction handles banned, active suspension, expired suspension, and super_admin immunity', () => {
  const now = new Date('2026-11-25T12:00:00.000Z');

  // Super admin is never locked out even if stale flag exists
  const adminRes = evaluateAccountRestriction(
    {
      role: 'super_admin',
      account_status: 'banned',
      moderation_reason: 'test',
    },
    now
  );
  assert.equal(adminRes.restricted, false);
  assert.equal(adminRes.status, 'active');

  // Permanent ban
  const bannedRes = evaluateAccountRestriction(
    {
      role: 'instructor',
      account_status: 'banned',
      moderation_reason: 'Repeated policy violations',
    },
    now
  );
  assert.equal(bannedRes.restricted, true);
  assert.equal(bannedRes.status, 'banned');
  assert.equal(bannedRes.reason, 'Repeated policy violations');

  // Active timed suspension
  const futureDate = getSuspensionEndDateFromPreset('24h', now)!;
  const suspendedRes = evaluateAccountRestriction(
    {
      role: 'student',
      account_status: 'suspended',
      suspended_until: futureDate,
      moderation_reason: 'Temporary review',
    },
    now
  );
  assert.equal(suspendedRes.restricted, true);
  assert.equal(suspendedRes.status, 'suspended');
  assert.equal(suspendedRes.expiredSuspension, false);

  // Indefinite suspension (no suspended_until)
  const indefiniteRes = evaluateAccountRestriction(
    {
      role: 'student',
      account_status: 'suspended',
    },
    now
  );
  assert.equal(indefiniteRes.restricted, true);
  assert.equal(indefiniteRes.status, 'suspended');

  // Expired suspension auto-lifts on client
  const pastDate = new Date('2026-11-24T12:00:00.000Z');
  const expiredRes = evaluateAccountRestriction(
    {
      role: 'student',
      account_status: 'suspended',
      suspended_until: pastDate,
    },
    now
  );
  assert.equal(expiredRes.restricted, false);
  assert.equal(expiredRes.status, 'active');
  assert.equal(expiredRes.expiredSuspension, true);
  assert.equal(expiredRes.isDeleted, false);

  // Soft-deleted regular account is restricted while preserving underlying status
  const deletedRes = evaluateAccountRestriction(
    {
      role: 'instructor',
      account_status: 'active',
      is_deleted: true,
      delete_reason: 'Archived upon user request',
    },
    now
  );
  assert.equal(deletedRes.restricted, true);
  assert.equal(deletedRes.isDeleted, true);
  assert.equal(deletedRes.status, 'active');
  assert.equal(deletedRes.reason, 'Archived upon user request');

  // Super admin remains immune even if is_deleted is present
  const adminDeletedRes = evaluateAccountRestriction(
    {
      role: 'super_admin',
      account_status: 'active',
      is_deleted: true,
      delete_reason: 'Should never block admin',
    },
    now
  );
  assert.equal(adminDeletedRes.restricted, false);
  assert.equal(adminDeletedRes.isDeleted, false);
});

test('evaluateAppVersionGate blocks below minSupportedVersion even if latestVersion is lower', () => {
  const gate = evaluateAppVersionGate({
    installedVersion: '1.1.0',
    minSupportedVersion: '1.2.0',
    latestVersion: '1.1.0',
    forceUpdate: false,
  });
  assert.equal(gate.belowMinSupported, true);
  assert.equal(gate.blocked, true);
  assert.equal(gate.effectiveTargetVersion, '1.2.0');
});

test('evaluateAppVersionGate blocks when forceUpdate is enabled and newer release exists', () => {
  const gate = evaluateAppVersionGate({
    installedVersion: '1.1.0',
    minSupportedVersion: '1.0.0',
    latestVersion: '1.1.5',
    forceUpdate: true,
  });
  assert.equal(gate.belowMinSupported, false);
  assert.equal(gate.forceCritical, true);
  assert.equal(gate.blocked, true);

  const upToDate = evaluateAppVersionGate({
    installedVersion: '1.1.5',
    minSupportedVersion: '1.0.0',
    latestVersion: '1.1.5',
    forceUpdate: true,
  });
  assert.equal(upToDate.blocked, false);
});
