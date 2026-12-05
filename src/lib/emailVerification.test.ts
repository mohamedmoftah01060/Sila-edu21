import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAuthError } from './authErrors';
import {
  buildActionCodeSettings,
  buildEmailCooldownKeys,
  clearStaleAuthStorageKeys,
  computeRateLimitCooldownMs,
  EMAIL_SENT_COOLDOWN_MS,
  extractFirebaseAuthCode,
  isContinueUriAuthError,
  isDeletedOrInvalidAuthError,
  isEphemeralPreviewOrigin,
  isTooManyRequestsAuthError,
  isTransientNetworkAuthError,
  MinimalStorage,
  readEmailCooldown,
  recordEmailCooldown,
  resolveEmailVerificationGateState,
} from './emailVerification';

function createMemoryStorage(): MinimalStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('resolveEmailVerificationGateState denies access until verification is checked and emailVerified is true', () => {
  assert.deepEqual(
    resolveEmailVerificationGateState({
      hasUser: false,
      verificationChecked: true,
      emailVerified: false,
    }),
    {
      isAuthenticatedAndVerified: false,
      needsEmailVerification: false,
      isPendingVerificationGate: false,
    }
  );

  // Stale cached user before server reload finishes must stay gated
  assert.deepEqual(
    resolveEmailVerificationGateState({
      hasUser: true,
      verificationChecked: false,
      emailVerified: true,
    }),
    {
      isAuthenticatedAndVerified: false,
      needsEmailVerification: false,
      isPendingVerificationGate: true,
    }
  );

  // Unverified user after reload/login must be forced onto verification gate
  assert.deepEqual(
    resolveEmailVerificationGateState({
      hasUser: true,
      verificationChecked: true,
      emailVerified: false,
    }),
    {
      isAuthenticatedAndVerified: false,
      needsEmailVerification: true,
      isPendingVerificationGate: true,
    }
  );

  // Verified user after server check passes gate
  assert.deepEqual(
    resolveEmailVerificationGateState({
      hasUser: true,
      verificationChecked: true,
      emailVerified: true,
    }),
    {
      isAuthenticatedAndVerified: true,
      needsEmailVerification: false,
      isPendingVerificationGate: false,
    }
  );
});

test('isDeletedOrInvalidAuthError detects deleted/disabled/revoked Firebase Auth sessions', () => {
  assert.equal(isDeletedOrInvalidAuthError({ code: 'auth/user-not-found' }), true);
  assert.equal(isDeletedOrInvalidAuthError({ code: 'auth/user-token-expired' }), true);
  assert.equal(isDeletedOrInvalidAuthError({ code: 'auth/user-disabled' }), true);
  assert.equal(isDeletedOrInvalidAuthError({ code: 'auth/invalid-user-token' }), true);
  assert.equal(isDeletedOrInvalidAuthError(new Error('Firebase: Error (auth/token-expired).')), true);
  assert.equal(isDeletedOrInvalidAuthError({ code: 'auth/network-request-failed' }), false);
  assert.equal(isTransientNetworkAuthError({ code: 'auth/network-request-failed' }), true);
});

test('clearStaleAuthStorageKeys clears stale pending registration state', () => {
  const store = new Map<string, string>([
    ['sila_pending_username', '{"username":"old_user","email":"a@b.com"}'],
    ['sila_language', 'ar'],
  ]);
  clearStaleAuthStorageKeys({
    removeItem: (k: string) => {
      store.delete(k);
    },
  });
  assert.equal(store.has('sila_pending_username'), false);
  assert.equal(store.get('sila_language'), 'ar');
});

test('buildActionCodeSettings uses authDomain for ephemeral preview URLs and rejected origins', () => {
  assert.deepEqual(
    buildActionCodeSettings({
      origin: 'https://sila-edu.web.app',
      authDomain: 'sila-38c44.firebaseapp.com',
      isNative: false,
    }),
    { url: 'https://sila-edu.web.app', handleCodeInApp: false }
  );

  assert.deepEqual(
    buildActionCodeSettings({
      origin: 'https://ais-dev-rtbpqwsgjov2zhfzblcv7n-1011785930552.europe-west2.run.app',
      authDomain: 'sila-38c44.firebaseapp.com',
      isNative: false,
    }),
    { url: 'https://sila-38c44.firebaseapp.com', handleCodeInApp: false }
  );

  assert.deepEqual(
    buildActionCodeSettings({
      origin: 'https://custom-cloudrun-service-abc.a.run.app',
      authDomain: 'sila-38c44.firebaseapp.com',
      isNative: false,
    }),
    { url: 'https://sila-38c44.firebaseapp.com', handleCodeInApp: false }
  );

  assert.equal(
    isEphemeralPreviewOrigin('https://ais-dev-rtbpqwsgjov2zhfzblcv7n-1011785930552.europe-west2.run.app'),
    true
  );
  assert.equal(isEphemeralPreviewOrigin('http://192.168.1.24:3000'), true);
  assert.equal(isEphemeralPreviewOrigin('http://127.0.0.1:3000'), false);
  assert.equal(isEphemeralPreviewOrigin('https://sila-38c44.firebaseapp.com'), false);

  assert.deepEqual(
    buildActionCodeSettings({
      origin: 'https://custom-unlisted.example.com',
      authDomain: 'sila-38c44.firebaseapp.com',
      isNative: false,
      rejectedOrigins: new Set(['https://custom-unlisted.example.com']),
    }),
    { url: 'https://sila-38c44.firebaseapp.com', handleCodeInApp: false }
  );

  assert.deepEqual(
    buildActionCodeSettings({
      origin: 'http://localhost:3000',
      authDomain: 'sila-38c44.firebaseapp.com',
      isNative: false,
    }),
    { url: 'http://localhost:3000', handleCodeInApp: false }
  );

  assert.deepEqual(
    buildActionCodeSettings({
      origin: 'capacitor://localhost',
      authDomain: 'sila-38c44.firebaseapp.com',
      isNative: true,
    }),
    { url: 'https://sila-38c44.firebaseapp.com', handleCodeInApp: false }
  );
});

test('extractFirebaseAuthCode, isContinueUriAuthError, and isTooManyRequestsAuthError parse Firebase errors', () => {
  assert.equal(extractFirebaseAuthCode({ code: 'auth/too-many-requests' }), 'auth/too-many-requests');
  assert.equal(isTooManyRequestsAuthError({ code: 'auth/too-many-requests' }), true);
  assert.equal(
    isTooManyRequestsAuthError(new Error('Firebase: Error (auth/too-many-requests).')),
    true
  );
  assert.equal(
    extractFirebaseAuthCode(new Error('Firebase: Error (auth/unauthorized-domain).')),
    'auth/unauthorized-domain'
  );
  assert.equal(isContinueUriAuthError({ code: 'auth/unauthorized-continue-uri' }), true);
  assert.equal(
    isContinueUriAuthError(new Error('Firebase: Error (auth/invalid-continue-uri).')),
    true
  );
  assert.equal(isContinueUriAuthError({ code: 'auth/invalid-dynamic-link-domain' }), true);
  assert.equal(isContinueUriAuthError({ code: 'auth/too-many-requests' }), false);
});

test('email cooldown persists by both UID and email and escalates/resets cleanly on rate limits', () => {
  assert.equal(computeRateLimitCooldownMs(1), 120_000);
  assert.equal(computeRateLimitCooldownMs(2), 300_000);
  assert.equal(computeRateLimitCooldownMs(3), 600_000);
  assert.equal(computeRateLimitCooldownMs(4), 900_000);
  assert.equal(computeRateLimitCooldownMs(10), 900_000);

  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const storages = [localStore, sessionStore];
  const baseNow = 1_700_000_000_000;

  const firstKeys = buildEmailCooldownKeys('sila_verify_cooldown_', {
    uid: 'uid_old',
    email: 'User@Example.com',
  });
  const strike1 = recordEmailCooldown(storages, firstKeys, 'rate_limited', baseNow);
  assert.equal(strike1.kind, 'rate_limited');
  assert.equal(strike1.strikes, 1);
  assert.equal(strike1.until, baseNow + 120_000);

  // Deleting & recreating the account assigns a new UID, yet email key preserves active rate-limit block
  const recreatedKeys = buildEmailCooldownKeys('sila_verify_cooldown_', {
    uid: 'uid_new',
    email: 'user@example.com',
  });
  const readRecreated = readEmailCooldown(storages, recreatedKeys, baseNow + 30_000);
  assert.ok(readRecreated);
  assert.equal(readRecreated.kind, 'rate_limited');
  assert.equal(readRecreated.until, baseNow + 120_000);

  // Second rate limit after first expires escalates to 5 minutes (300_000ms)
  const strike2 = recordEmailCooldown(storages, recreatedKeys, 'rate_limited', baseNow + 125_000);
  assert.equal(strike2.strikes, 2);
  assert.equal(strike2.until, baseNow + 125_000 + 300_000);

  // Successful email send resets strikes back to 0 and applies standard 60s cooldown
  const sentRec = recordEmailCooldown(storages, recreatedKeys, 'sent', baseNow + 500_000);
  assert.equal(sentRec.kind, 'sent');
  assert.equal(sentRec.strikes, 0);
  assert.equal(sentRec.until, baseNow + 500_000 + EMAIL_SENT_COOLDOWN_MS);
});

test('formatAuthError displays clear Arabic message with actual Firebase error code for email failures', () => {
  const opMsg = formatAuthError({ code: 'auth/operation-not-allowed' }, 'ar');
  assert.match(opMsg, /auth\/operation-not-allowed/);

  const domainMsg = formatAuthError({ code: 'auth/unauthorized-domain' }, 'ar');
  assert.match(domainMsg, /auth\/unauthorized-domain/);

  const rateMsg = formatAuthError({ code: 'auth/too-many-requests' }, 'ar');
  assert.match(rateMsg, /auth\/too-many-requests/);

  const continueUriMsg = formatAuthError({ code: 'auth/unauthorized-continue-uri' }, 'ar');
  assert.match(continueUriMsg, /auth\/unauthorized-continue-uri/);
  assert.doesNotMatch(continueUriMsg, /تم إرسال رسالة الاستعادة/);

  const appAuthMsg = formatAuthError({ code: 'auth/app-not-authorized' }, 'ar');
  assert.match(appAuthMsg, /auth\/app-not-authorized/);
});
