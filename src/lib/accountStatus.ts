import { AccountStatus, UserProfile } from '../types/sila';
import { compareVersions } from './appVersion';

export interface AccountRestrictionEvaluation {
  restricted: boolean;
  status: AccountStatus;
  isDeleted: boolean;
  expiredSuspension: boolean;
  suspendedUntil: Date | null;
  reason: string;
}

export type SuspensionDurationPreset = '24h' | '7d' | '30d' | 'indefinite';

export function normalizeAccountStatus(raw: unknown): AccountStatus {
  if (raw === 'suspended' || raw === 'banned') return raw;
  return 'active';
}

export function getSuspensionEndDateFromPreset(
  preset: SuspensionDurationPreset,
  now: Date = new Date()
): Date | null {
  const baseMs = now.getTime();
  if (preset === '24h') return new Date(baseMs + 24 * 60 * 60 * 1000);
  if (preset === '7d') return new Date(baseMs + 7 * 24 * 60 * 60 * 1000);
  if (preset === '30d') return new Date(baseMs + 30 * 24 * 60 * 60 * 1000);
  return null;
}

export function evaluateAccountRestriction(
  profile:
    | Pick<
        UserProfile,
        'role' | 'account_status' | 'suspended_until' | 'moderation_reason' | 'is_deleted' | 'delete_reason'
      >
    | null
    | undefined,
  now: Date = new Date()
): AccountRestrictionEvaluation {
  if (!profile) {
    return {
      restricted: false,
      status: 'active',
      isDeleted: false,
      expiredSuspension: false,
      suspendedUntil: null,
      reason: '',
    };
  }

  // Super Admin owner account cannot be locked out by moderation or soft-delete flags
  if (profile.role === 'super_admin') {
    return {
      restricted: false,
      status: 'active',
      isDeleted: false,
      expiredSuspension: false,
      suspendedUntil: null,
      reason: '',
    };
  }

  const status = normalizeAccountStatus(profile.account_status);
  const reason = (profile.moderation_reason || '').trim();
  const deleteReason = (profile.delete_reason || '').trim();
  const suspendedUntil =
    profile.suspended_until instanceof Date && !Number.isNaN(profile.suspended_until.getTime())
      ? profile.suspended_until
      : null;

  if (profile.is_deleted === true) {
    return {
      restricted: true,
      status,
      isDeleted: true,
      expiredSuspension: false,
      suspendedUntil: null,
      reason: deleteReason || reason,
    };
  }

  if (status === 'banned') {
    return {
      restricted: true,
      status: 'banned',
      isDeleted: false,
      expiredSuspension: false,
      suspendedUntil: null,
      reason,
    };
  }

  if (status === 'suspended') {
    if (suspendedUntil && suspendedUntil.getTime() <= now.getTime()) {
      return {
        restricted: false,
        status: 'active',
        isDeleted: false,
        expiredSuspension: true,
        suspendedUntil,
        reason,
      };
    }
    return {
      restricted: true,
      status: 'suspended',
      isDeleted: false,
      expiredSuspension: false,
      suspendedUntil,
      reason,
    };
  }

  return {
    restricted: false,
    status: 'active',
    isDeleted: false,
    expiredSuspension: false,
    suspendedUntil: null,
    reason: '',
  };
}

export interface VersionGateEvaluation {
  blocked: boolean;
  belowMinSupported: boolean;
  forceCritical: boolean;
  effectiveTargetVersion: string;
}

export function evaluateAppVersionGate(params: {
  installedVersion: string;
  minSupportedVersion: string;
  latestVersion: string;
  forceUpdate: boolean;
  serverVersion?: string | null;
  deltaVersion?: string | null;
}): VersionGateEvaluation {
  const candidates = [
    params.latestVersion,
    params.minSupportedVersion,
    params.serverVersion || '',
    params.deltaVersion || '',
  ]
    .map((v) => String(v || '').trim().replace(/^v/i, ''))
    .filter(Boolean);

  let effectiveTargetVersion = params.latestVersion || '1.0.0';
  for (const candidate of candidates) {
    if (compareVersions(candidate, effectiveTargetVersion) > 0) {
      effectiveTargetVersion = candidate;
    }
  }

  const belowMinSupported =
    compareVersions(params.installedVersion, params.minSupportedVersion || '1.0.0') < 0;
  const forceCritical =
    Boolean(params.forceUpdate) &&
    compareVersions(params.installedVersion, effectiveTargetVersion) < 0;

  return {
    blocked: belowMinSupported || forceCritical,
    belowMinSupported,
    forceCritical,
    effectiveTargetVersion,
  };
}
