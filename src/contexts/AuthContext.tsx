import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  applyActionCode,
  browserLocalPersistence,
  browserSessionPersistence,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updatePassword,
  User as FirebaseUser,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { getDoc, onSnapshot, runTransaction } from '../lib/firestoreReadAudit';
import { registerListener } from '../lib/listenerRegistry';
import { auth, db, firebaseConfig, googleProvider } from '../lib/firebase';
import {
  ActionCodeSettingsLike,
  buildActionCodeSettings,
  buildEmailCooldownKeys,
  clearStaleAuthStorageKeys,
  EmailCooldownKind,
  extractFirebaseAuthCode,
  isContinueUriAuthError,
  isDeletedOrInvalidAuthError,
  isTooManyRequestsAuthError,
  isTransientNetworkAuthError,
  MinimalStorage,
  readEmailCooldown,
  recordEmailCooldown,
  resolveEmailVerificationGateState,
} from '../lib/emailVerification';
import { formatFirestoreUiError, handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { clearBackgroundAuthSession } from '../lib/notificationsBridge';
import { toDate } from '../lib/utils';
import {
  parseProfileSetupStatus,
  resolveEffectiveProfileSetupStatus,
} from '../lib/userBootstrap';
import {
  ProfileSetupStatus,
  UserGender,
  UserPrivateInfo,
  UserProfile,
  UserRole,
} from '../types/sila';
import {
  assertUsernameAvailable,
  clearDirectoryProvidersCache,
  clearProviderActiveListingsCache,
  clearPublicUserProfileCache,
  ensureUserFirestoreRecord,
  generateRecoveryCode,
  isValidUsernameFormat,
  logUserActivity,
  maskEmailAddress,
  normalizeUsername,
  parseProfileAttachments,
  parseSingleProfileAttachment,
  recordUserLoginTimestamp,
  resolveIdentifierToEmail,
  skipProfileOnboarding as skipProfileOnboardingDoc,
  switchStandardRole,
  syncUserEmailLookup,
} from '../services/silaData';

// TRANSITIONAL (Phase 7 Item 8): fallback for bootstrap owner until custom claims are rolled out
const PRIMARY_OWNER_EMAIL = 'moftahm7174@gmail.com';
const isTransitionalOwnerEmail = (email?: string | null): boolean =>
  Boolean(email && email.trim().toLowerCase() === PRIMARY_OWNER_EMAIL);
const PRODUCTION_WEB_ORIGIN = `https://${firebaseConfig.authDomain}`;
const VERIFICATION_COOLDOWN_STORAGE_PREFIX = 'sila_verify_cooldown_';
const RESET_COOLDOWN_STORAGE_PREFIX = 'sila_reset_cooldown_';

function getBrowserStorages(): Array<MinimalStorage | null> {
  if (typeof window === 'undefined') return [];
  return [
    (() => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    })(),
    (() => {
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    })(),
  ];
}

function syncFirebaseAuthLanguage(): void {
  try {
    if (typeof document !== 'undefined') {
      const docLang = (document.documentElement.lang || '').trim().toLowerCase();
      auth.languageCode = docLang === 'en' ? 'en' : 'ar';
      return;
    }
    auth.languageCode = 'ar';
  } catch {
    // Ignore read-only environments
  }
}

function getEmailActionCodeSettings(rejectedOrigins?: ReadonlySet<string> | null): ActionCodeSettingsLike {
  const browserOrigin =
    typeof window !== 'undefined' && window.location ? window.location.origin : null;
  return buildActionCodeSettings({
    origin: browserOrigin,
    authDomain: firebaseConfig.authDomain,
    isNative: Capacitor.isNativePlatform(),
    rejectedOrigins,
  });
}

export function extractAuthActionFromInput(rawInput: string): {
  mode: string | null;
  oobCode: string;
} {
  const cleaned = rawInput
    .trim()
    .replace(/^<+|>+$/g, '')
    .replace(/&amp;/gi, '&')
    .trim();
  if (!cleaned) return { mode: null, oobCode: '' };

  const tryParseParams = (
    candidate: string,
    depth = 0
  ): { mode: string | null; oobCode: string } | null => {
    if (depth > 4 || !candidate) return null;
    try {
      const normalizedCandidate = candidate.replace(/&amp;/gi, '&').trim();
      const parsedUrl = /^https?:\/\//i.test(normalizedCandidate)
        ? new URL(normalizedCandidate)
        : new URL(
            normalizedCandidate.startsWith('?')
              ? `https://placeholder.local/${normalizedCandidate}`
              : `https://placeholder.local/?${normalizedCandidate}`
          );

      const oob = parsedUrl.searchParams.get('oobCode');
      const mode = parsedUrl.searchParams.get('mode');
      if (oob && oob.trim()) {
        return { mode: mode ? mode.trim() : null, oobCode: oob.trim() };
      }

      const nestedKeys = ['link', 'continueUrl', 'q', 'url', 'redirect', 'target'];
      for (const key of nestedKeys) {
        const nested = parsedUrl.searchParams.get(key);
        if (nested) {
          const nestedRes = tryParseParams(nested, depth + 1);
          if (nestedRes?.oobCode) {
            return { mode: nestedRes.mode ?? (mode ? mode.trim() : null), oobCode: nestedRes.oobCode };
          }
        }
      }
    } catch {
      return null;
    }
    return null;
  };

  const parsed = tryParseParams(cleaned);
  if (parsed?.oobCode) return parsed;

  // Fallback for partial/encoded strings containing oobCode= or oobCode%3D
  const decodedOnce = (() => {
    try {
      return decodeURIComponent(cleaned);
    } catch {
      return cleaned;
    }
  })();

  if (/[?&#]oobCode=/i.test(decodedOnce) || decodedOnce.startsWith('oobCode=')) {
    const parsedDecoded = tryParseParams(decodedOnce);
    if (parsedDecoded?.oobCode) return parsedDecoded;

    const match = decodedOnce.match(/(?:^|[?&#])oobCode=([^&#\s]+)/i);
    if (match?.[1]) {
      const modeMatch = decodedOnce.match(/(?:^|[?&#])mode=([^&#\s]+)/i);
      return {
        mode: modeMatch?.[1] ? decodeURIComponent(modeMatch[1]).trim() : null,
        oobCode: decodeURIComponent(match[1]).trim(),
      };
    }
  }

  return { mode: null, oobCode: cleaned };
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  privateInfo: UserPrivateInfo | null;
  privateInfoLoaded: boolean;
  refreshPrivateInfo: () => Promise<void>;
  effectiveRole: UserRole;
  setPerspectiveRole: (role: UserRole) => Promise<void>;
  commitAccountRole: (role: Exclude<UserRole, 'super_admin'>) => Promise<void>;
  authReady: boolean;
  authVerificationChecked: boolean;
  isEmailVerified: boolean;
  profileLoaded: boolean;
  profileSyncError: string | null;
  retryProfileSync: () => Promise<void>;
  needsEmailVerification: boolean;
  needsOnboarding: boolean;
  profileSetupStatus: ProfileSetupStatus;
  skipProfileOnboarding: () => Promise<void>;
  isSuperAdmin: boolean;
  authRedirectError: unknown | null;
  clearAuthRedirectError: () => void;
  verificationEmailError: unknown | null;
  clearVerificationEmailError: () => void;
  verificationEmailSentAt: number | null;
  verificationEmailSending: boolean;
  verificationCooldownUntil: number | null;
  resetCooldownUntil: number | null;
  pendingPasswordResetCode: string | null;
  clearPendingPasswordResetCode: () => void;
  inAppVerificationNotice: string | null;
  clearInAppVerificationNotice: () => void;
  signInWithGoogle: (rememberMe?: boolean) => Promise<boolean>;
  signInWithEmail: (identifier: string, password: string, rememberMe?: boolean) => Promise<boolean>;
  registerWithEmail: (
    email: string,
    password: string,
    options?: { username?: string; fullName?: string; agreedLegal?: boolean }
  ) => Promise<boolean>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<boolean>;
  applyVerificationCodeOrLink: (codeOrLink: string) => Promise<boolean>;
  resetPassword: (identifier: string) => Promise<string>;
  verifyPasswordResetActionCode: (codeOrLink: string) => Promise<string>;
  completePasswordResetInApp: (
    codeOrLink: string,
    newPassword: string
  ) => Promise<{ email: string; emailVerified: boolean }>;
  updateAccountPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  completeOnboarding: (data: {
    role: Exclude<UserRole, 'super_admin'>;
    full_name: string;
    username: string;
    recovery_code: string;
    phone: string;
    country: string;
    city: string;
    timezone: string;
    gender?: UserGender;
    terms_accepted: boolean;
    privacy_accepted: boolean;
  }) => Promise<void>;
  googleDriveAccessToken: string | null;
  googleDriveConnectedEmail: string | null;
  connectGoogleDrive: () => Promise<string>;
  disconnectGoogleDrive: () => void;
  clearGoogleDriveToken: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [emailVerifiedState, setEmailVerifiedState] = useState(false);
  const [authVerificationChecked, setAuthVerificationChecked] = useState(false);
  const [rawProfile, setRawProfile] = useState<UserProfile | null>(null);
  const [ownPaymentInfo, setOwnPaymentInfo] = useState<string>('');
  const [ownModerationInfo, setOwnModerationInfo] = useState<{
    suspended_until?: Date;
    moderation_reason?: string;
    moderated_at?: Date;
    moderated_by?: string;
    deleted_at?: Date;
    deleted_by?: string;
    delete_reason?: string;
    pre_delete_account_status?: 'active' | 'suspended' | 'banned';
  }>({});
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [privateInfoLoaded, setPrivateInfoLoaded] = useState(false);
  const [profileSyncError, setProfileSyncError] = useState<string | null>(null);
  const [isAdminsDocMember, setIsAdminsDocMember] = useState(false);
  const [hasAdminTokenClaim, setHasAdminTokenClaim] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [previewRole, setPreviewRole] = useState<UserRole | null>(null);
  const [authRedirectError, setAuthRedirectError] = useState<unknown | null>(null);
  const [verificationEmailError, setVerificationEmailError] = useState<unknown | null>(null);
  const [verificationEmailSentAt, setVerificationEmailSentAt] = useState<number | null>(null);
  const [verificationEmailSending, setVerificationEmailSending] = useState(false);
  const [verificationCooldownUntil, setVerificationCooldownUntil] = useState<number | null>(null);
  const [resetCooldownUntil, setResetCooldownUntil] = useState<number | null>(null);
  const [pendingPasswordResetCode, setPendingPasswordResetCode] = useState<string | null>(null);
  const [inAppVerificationNotice, setInAppVerificationNotice] = useState<string | null>(null);
  // Google Drive OAuth access token is held strictly in memory (never localStorage/sessionStorage)
  const [googleDriveAccessToken, setGoogleDriveAccessToken] = useState<string | null>(null);
  const [googleDriveConnectedEmail, setGoogleDriveConnectedEmail] = useState<string | null>(null);

  const syncedSessionUidRef = useRef<string | null>(null);
  const authEventSeqRef = useRef(0);
  const syncInFlightRef = useRef<Map<string, Promise<void>>>(new Map());
  const resendInFlightRef = useRef<Promise<void> | null>(null);
  const resetInFlightRef = useRef<Map<string, Promise<string>>>(new Map());
  const rejectedContinueOriginsRef = useRef<Set<string>>(new Set());
  const firebaseUserRef = useRef<FirebaseUser | null>(null);
  firebaseUserRef.current = firebaseUser;
  const pendingRegOptionsRef = useRef<{
    preferredUsername?: string;
    fullName?: string;
    agreedLegal?: boolean;
    isNewRegistration?: boolean;
  } | null>(null);

  const clearStaleSessionArtifacts = useCallback(() => {
    syncedSessionUidRef.current = null;
    if (typeof window !== 'undefined') {
      clearStaleAuthStorageKeys(window.localStorage);
    }
    void clearBackgroundAuthSession();
  }, []);

  const verifyFirebaseUserOnServer = useCallback(
    async (
      user: FirebaseUser
    ): Promise<{ valid: boolean; emailVerified: boolean; hasAdminClaim: boolean }> => {
      try {
        await user.reload();
        const activeUser = auth.currentUser ?? user;
        const tokenRes = await activeUser.getIdTokenResult(true);
        const verified = Boolean(
          activeUser.emailVerified && tokenRes?.claims?.email_verified === true
        );
        const hasAdminClaim = Boolean(
          verified &&
            (tokenRes?.claims?.admin === true || tokenRes?.claims?.role === 'super_admin')
        );
        return { valid: true, emailVerified: verified, hasAdminClaim };
      } catch (err) {
        if (isDeletedOrInvalidAuthError(err)) {
          pendingRegOptionsRef.current = null;
          clearStaleSessionArtifacts();
          try {
            await firebaseSignOut(auth);
          } catch {
            // Ignore secondary signOut failure
          }
          return { valid: false, emailVerified: false, hasAdminClaim: false };
        }
        if (isTransientNetworkAuthError(err)) {
          const isOffline =
            typeof navigator !== 'undefined' && navigator.onLine === false;
          const activeUser = auth.currentUser ?? user;
          return {
            valid: true,
            emailVerified: Boolean(isOffline && activeUser.emailVerified),
            hasAdminClaim: false,
          };
        }
        // Fail closed for unexpected verification check errors
        return { valid: true, emailVerified: false, hasAdminClaim: false };
      }
    },
    [clearStaleSessionArtifacts]
  );

  const readPendingStorageProfile = useCallback(
    (email?: string | null): { username?: string; fullName?: string } => {
      try {
        const rawPending = localStorage.getItem('sila_pending_username');
        if (rawPending && rawPending.trim().startsWith('{')) {
          const parsed = JSON.parse(rawPending) as {
            username?: unknown;
            fullName?: unknown;
            email?: unknown;
          };
          const pendingEmail =
            typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase() : '';
          const currentEmail = (email || '').trim().toLowerCase();
          if (!pendingEmail || !currentEmail || pendingEmail === currentEmail) {
            return {
              username: typeof parsed.username === 'string' ? parsed.username : undefined,
              fullName: typeof parsed.fullName === 'string' ? parsed.fullName : undefined,
            };
          }
        }
      } catch {
        // Ignore storage restriction
      }
      return {};
    },
    []
  );

  const syncUserRecordWithGuard = useCallback(
    async (
      user: FirebaseUser,
      options?: {
        preferredUsername?: string;
        fullName?: string;
        agreedLegal?: boolean;
        isNewRegistration?: boolean;
      }
    ) => {
      const existingPromise = syncInFlightRef.current.get(user.uid);
      if (existingPromise) {
        return existingPromise;
      }

      const task = (async () => {
        try {
          setProfileSyncError(null);
          const pending = readPendingStorageProfile(user.email);
          let tokenHasAdminClaim = false;
          try {
            const tokenRes = await user.getIdTokenResult();
            tokenHasAdminClaim = Boolean(
              tokenRes?.claims?.admin === true || tokenRes?.claims?.role === 'super_admin'
            );
          } catch {
            tokenHasAdminClaim = false;
          }
          await ensureUserFirestoreRecord({
            user,
            preferredUsername: options?.preferredUsername ?? pending.username,
            fullName: options?.fullName ?? pending.fullName,
            agreedLegal: options?.agreedLegal,
            isNewRegistration: options?.isNewRegistration,
            isOwnerEmail: Boolean(
              user.emailVerified &&
                (tokenHasAdminClaim || isTransitionalOwnerEmail(user.email))
            ),
          });
          syncedSessionUidRef.current = user.uid;
        } catch (err) {
          console.error('AuthContext Firestore user sync failed:', err);
          setProfileSyncError(formatFirestoreUiError(err, 'ar'));
          throw err;
        } finally {
          syncInFlightRef.current.delete(user.uid);
        }
      })();

      syncInFlightRef.current.set(user.uid, task);
      return task;
    },
    [readPendingStorageProfile]
  );

  useEffect(() => {
    void getRedirectResult(auth)
      .then(async (res) => {
        if (res?.user) {
          const check = await verifyFirebaseUserOnServer(res.user);
          if (!check.valid) return;
          setFirebaseUser(res.user);
          setEmailVerifiedState(check.emailVerified);
          setAuthVerificationChecked(true);
          try {
            await syncUserRecordWithGuard(res.user, { isNewRegistration: false });
          } catch (syncErr) {
            setAuthRedirectError(syncErr);
          }
          if (check.emailVerified) {
            const oauthCred = GoogleAuthProvider.credentialFromResult(res);
            if (oauthCred?.accessToken) {
              setGoogleDriveAccessToken(oauthCred.accessToken);
              setGoogleDriveConnectedEmail(res.user.email || null);
            }
          }
        }
      })
      .catch((err) => {
        console.error('Auth redirect error:', err);
        setAuthRedirectError(err);
      });
    const unsub = onAuthStateChanged(auth, async (user) => {
      const eventSeq = ++authEventSeqRef.current;

      if (!user) {
        clearStaleSessionArtifacts();
        setFirebaseUser(null);
        setEmailVerifiedState(false);
        setAuthVerificationChecked(true);
        setRawProfile(null);
        setOwnPaymentInfo('');
        setOwnModerationInfo({});
        setPrivateInfo(null);
        setProfileLoaded(true);
        setPrivateInfoLoaded(true);
        setProfileSyncError(null);
        setIsAdminsDocMember(false);
        setHasAdminTokenClaim(false);
        setPreviewRole(null);
        setGoogleDriveAccessToken(null);
        setGoogleDriveConnectedEmail(null);
        setAuthReady(true);
        return;
      }

      const isSameUid = firebaseUserRef.current?.uid === user.uid;
      setFirebaseUser(user);
      if (!isSameUid) {
        // Fail-closed until Firebase Auth server reload & token refresh confirm the user still exists and verify email status
        setEmailVerifiedState(false);
        setAuthVerificationChecked(false);
        setOwnPaymentInfo('');
        setOwnModerationInfo({});
        setProfileLoaded(false);
        setPrivateInfoLoaded(false);
        setProfileSyncError(null);
        setIsAdminsDocMember(false);
        setHasAdminTokenClaim(false);
        setPreviewRole(null);
      }
      setAuthReady(true);

      const check = await verifyFirebaseUserOnServer(user);
      if (eventSeq !== authEventSeqRef.current) return;

      if (!check.valid) {
        setFirebaseUser(null);
        setEmailVerifiedState(false);
        setAuthVerificationChecked(true);
        setHasAdminTokenClaim(false);
        setRawProfile(null);
        setPrivateInfo(null);
        setProfileLoaded(true);
        setPrivateInfoLoaded(true);
        return;
      }

      const activeUser = auth.currentUser ?? user;
      setFirebaseUser(activeUser);
      setEmailVerifiedState(check.emailVerified);
      setHasAdminTokenClaim(check.hasAdminClaim);
      setAuthVerificationChecked(true);

      // Immediate Self-Healing check inside onAuthStateChanged:
      // Always verify users/{uid} existence (handles re-login after Firebase Auth/Firestore doc deletion)
      // and auto-create or merge via setDoc(..., { merge: true }).
      let userDocExists = false;
      try {
        const userCheckSnap = await getDoc(doc(db, 'users', activeUser.uid));
        userDocExists = userCheckSnap.exists();
      } catch {
        userDocExists = false;
      }
      if (eventSeq !== authEventSeqRef.current) return;

      if (!userDocExists || syncedSessionUidRef.current !== activeUser.uid) {
        if (!userDocExists) {
          syncedSessionUidRef.current = null;
        }
        const regOpts = pendingRegOptionsRef.current;
        pendingRegOptionsRef.current = null;
        try {
          await syncUserRecordWithGuard(
            activeUser,
            regOpts ?? { isNewRegistration: !userDocExists }
          );
        } catch {
          // profileSyncError is captured inside syncUserRecordWithGuard
        }
      }
    });
    return () => unsub();
  }, [syncUserRecordWithGuard, verifyFirebaseUserOnServer, clearStaleSessionArtifacts]);

  useEffect(() => {
    if (!firebaseUser) return;

    const userRef = doc(db, 'users', firebaseUser.uid);
    const unsubProfile = registerListener(
      { key: 'auth:user_profile', path: `users/${firebaseUser.uid}`, screen: 'global', essential: true },
      () =>
        onSnapshot(
          userRef,
          (snap) => {
            if (snap.exists()) {
              const d = snap.data();
              setRawProfile({
                uid: String(d.uid || firebaseUser.uid),
                role: (d.role || 'student') as UserRole,
                full_name: String(d.full_name || d.displayName || firebaseUser.displayName || 'Sila edu User'),
                displayName: d.displayName ? String(d.displayName) : undefined,
                username: d.username ? String(d.username) : undefined,
                usernameNormalized: d.usernameNormalized ? String(d.usernameNormalized) : undefined,
                avatar_url: d.avatar_url ? String(d.avatar_url) : undefined,
                country: String(d.country || ''),
                city: String(d.city || ''),
                timezone: String(d.timezone || ''),
                bio: d.bio ? String(d.bio) : undefined,
                gender: d.gender as UserGender | undefined,
                experiences: d.experiences ? String(d.experiences) : undefined,
                certificates: d.certificates ? String(d.certificates) : undefined,
                certificates_attachments: parseProfileAttachments(d.certificates_attachments),
                academy_licenses: d.academy_licenses ? String(d.academy_licenses) : undefined,
                academy_licenses_attachments: parseProfileAttachments(d.academy_licenses_attachments),
                intro_video: parseSingleProfileAttachment(d.intro_video),
                payment_info: d.payment_info ? String(d.payment_info) : undefined,
                working_days: Array.isArray(d.working_days) ? d.working_days.map(String) : [],
                working_hours: d.working_hours ? String(d.working_hours) : undefined,
                is_verified: Boolean(d.is_verified),
                email_verified: d.email_verified !== undefined ? Boolean(d.email_verified) : undefined,
                disclaimer_accepted: Boolean(d.disclaimer_accepted),
                terms_accepted: d.terms_accepted !== undefined ? Boolean(d.terms_accepted) : undefined,
                privacy_accepted: d.privacy_accepted !== undefined ? Boolean(d.privacy_accepted) : undefined,
                profile_setup_status: parseProfileSetupStatus(d.profile_setup_status),
                subscription_status: d.subscription_status || 'none',
                subscription_plan: d.subscription_plan || 'none',
                listing_credits:
                  d.listing_credits !== undefined ? Number(d.listing_credits) : undefined,
                free_listings_used:
                  d.free_listings_used !== undefined ? Number(d.free_listings_used) : undefined,
                free_listings_override:
                  d.free_listings_override !== undefined ? Number(d.free_listings_override) : undefined,
                active_subscription_id: d.active_subscription_id
                  ? String(d.active_subscription_id)
                  : undefined,
                academy_branches: Array.isArray(d.academy_branches) ? d.academy_branches : [],
                academy_staff: Array.isArray(d.academy_staff) ? d.academy_staff : [],
                account_status:
                  d.account_status === 'suspended' || d.account_status === 'banned'
                    ? d.account_status
                    : 'active',
                suspended_until: d.suspended_until ? toDate(d.suspended_until) : undefined,
                moderation_reason: d.moderation_reason ? String(d.moderation_reason) : undefined,
                moderated_at: d.moderated_at ? toDate(d.moderated_at) : undefined,
                moderated_by: d.moderated_by ? String(d.moderated_by) : undefined,
                is_deleted: d.is_deleted !== undefined ? Boolean(d.is_deleted) : undefined,
                deleted_at: d.deleted_at ? toDate(d.deleted_at) : undefined,
                deleted_by: d.deleted_by ? String(d.deleted_by) : undefined,
                delete_reason: d.delete_reason ? String(d.delete_reason) : undefined,
                pre_delete_account_status:
                  d.pre_delete_account_status === 'active' ||
                  d.pre_delete_account_status === 'suspended' ||
                  d.pre_delete_account_status === 'banned'
                    ? d.pre_delete_account_status
                    : undefined,
                last_login_at: d.last_login_at ? toDate(d.last_login_at) : undefined,
                created_at: toDate(d.created_at),
                updated_at: toDate(d.updated_at),
              });
            } else {
              syncedSessionUidRef.current = null;
              setRawProfile(null);
            }
            setProfileLoaded(true);
          },
          (error) => {
            setProfileLoaded(true);
            console.warn('User profile listener warning:', error);
          }
        )
    );

    let cancelled = false;
    const adminDocRef = doc(db, 'admins', firebaseUser.uid);
    void getDoc(adminDocRef)
      .then((snap) => {
        if (!cancelled) {
          setIsAdminsDocMember(snap.exists());
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsAdminsDocMember(false);
        }
      });

    return () => {
      cancelled = true;
      unsubProfile();
    };
  }, [firebaseUser]);

  const refreshPrivateInfo = useCallback(async () => {
    const activeUid = firebaseUserRef.current?.uid;
    if (!activeUid) {
      setPrivateInfo(null);
      setPrivateInfoLoaded(true);
      return;
    }
    try {
      const snap = await getDoc(doc(db, 'users', activeUid, 'private', 'info'));
      if (firebaseUserRef.current?.uid !== activeUid) return;
      if (snap.exists()) {
        const d = snap.data();
        setPrivateInfo({
          uid: String(d.uid),
          email: String(d.email),
          phone: String(d.phone),
          username: d.username ? String(d.username) : undefined,
          recovery_code: d.recovery_code ? String(d.recovery_code) : undefined,
          last_login_at: d.last_login_at ? toDate(d.last_login_at) : undefined,
          notifications_last_checked_at: d.notifications_last_checked_at
            ? toDate(d.notifications_last_checked_at)
            : undefined,
          updated_at: toDate(d.updated_at),
        });
      } else {
        setPrivateInfo(null);
      }
      setPrivateInfoLoaded(true);
    } catch (error) {
      if (firebaseUserRef.current?.uid === activeUid) {
        setPrivateInfoLoaded(true);
      }
      console.warn('User private info read warning:', error);
    }
  }, []);

  const rawProfileUpdatedMs = rawProfile?.updated_at?.getTime?.() ?? 0;
  useEffect(() => {
    if (!firebaseUser) return;
    void refreshPrivateInfo();
  }, [firebaseUser?.uid, rawProfileUpdatedMs, rawProfile?.username, refreshPrivateInfo]);

  useEffect(() => {
    if (!firebaseUser || !rawProfile) {
      setOwnPaymentInfo('');
      return;
    }
    if (rawProfile.role !== 'instructor' && rawProfile.role !== 'academy') {
      setOwnPaymentInfo('');
      return;
    }
    let cancelled = false;
    void getDoc(doc(db, 'users', firebaseUser.uid, 'payment', 'info'))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const val = snap.data()?.payment_info;
          setOwnPaymentInfo(typeof val === 'string' ? val : '');
        } else {
          setOwnPaymentInfo('');
        }
      })
      .catch(() => {
        if (!cancelled) setOwnPaymentInfo('');
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, rawProfile?.role, rawProfileUpdatedMs]);

  const rawModerationKey = `${rawProfile?.account_status ?? ''}:${rawProfile?.moderated_at?.getTime?.() ?? 0}:${rawProfile?.deleted_at?.getTime?.() ?? 0}`;
  useEffect(() => {
    if (!firebaseUser) {
      setOwnModerationInfo({});
      return;
    }
    let cancelled = false;
    void getDoc(doc(db, 'users', firebaseUser.uid, 'private', 'moderation'))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const d = snap.data();
          setOwnModerationInfo({
            suspended_until: d.suspended_until ? toDate(d.suspended_until) : undefined,
            moderation_reason: d.moderation_reason ? String(d.moderation_reason) : undefined,
            moderated_at: d.moderated_at ? toDate(d.moderated_at) : undefined,
            moderated_by: d.moderated_by ? String(d.moderated_by) : undefined,
            deleted_at: d.deleted_at ? toDate(d.deleted_at) : undefined,
            deleted_by: d.deleted_by ? String(d.deleted_by) : undefined,
            delete_reason: d.delete_reason ? String(d.delete_reason) : undefined,
            pre_delete_account_status:
              d.pre_delete_account_status === 'active' ||
              d.pre_delete_account_status === 'suspended' ||
              d.pre_delete_account_status === 'banned'
                ? d.pre_delete_account_status
                : undefined,
          });
        } else {
          setOwnModerationInfo({});
        }
      })
      .catch(() => {
        if (!cancelled) setOwnModerationInfo({});
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, rawModerationKey]);

  const profile = useMemo<UserProfile | null>(() => {
    if (!rawProfile) return null;
    return {
      ...rawProfile,
      payment_info: ownPaymentInfo || rawProfile.payment_info,
      suspended_until: ownModerationInfo.suspended_until ?? rawProfile.suspended_until,
      moderation_reason: ownModerationInfo.moderation_reason ?? rawProfile.moderation_reason,
      moderated_at: ownModerationInfo.moderated_at ?? rawProfile.moderated_at,
      moderated_by: ownModerationInfo.moderated_by ?? rawProfile.moderated_by,
      deleted_at: ownModerationInfo.deleted_at ?? rawProfile.deleted_at,
      deleted_by: ownModerationInfo.deleted_by ?? rawProfile.deleted_by,
      delete_reason: ownModerationInfo.delete_reason ?? rawProfile.delete_reason,
      pre_delete_account_status:
        ownModerationInfo.pre_delete_account_status ?? rawProfile.pre_delete_account_status,
      last_login_at: rawProfile.last_login_at ?? privateInfo?.last_login_at,
    };
  }, [rawProfile, ownPaymentInfo, ownModerationInfo, privateInfo?.last_login_at]);

  // Fallback self-heal if users/{uid} disappears mid-session after onAuthStateChanged
  useEffect(() => {
    if (!firebaseUser || !authVerificationChecked || !profileLoaded) return;
    if (rawProfile && syncedSessionUidRef.current === firebaseUser.uid) return;
    if (syncInFlightRef.current.has(firebaseUser.uid) || profileSyncError) return;

    const pending = readPendingStorageProfile(firebaseUser.email);
    void syncUserRecordWithGuard(firebaseUser, {
      preferredUsername: pending.username,
      fullName: pending.fullName,
      isNewRegistration: !rawProfile,
    }).catch(() => {
      // profileSyncError state is already captured inside syncUserRecordWithGuard
    });
  }, [
    firebaseUser,
    authVerificationChecked,
    profileLoaded,
    rawProfile,
    profileSyncError,
    syncUserRecordWithGuard,
    readPendingStorageProfile,
  ]);

  useEffect(() => {
    if (!firebaseUser || !authVerificationChecked || !emailVerifiedState || !firebaseUser.email) {
      return;
    }
    void syncUserEmailLookup(firebaseUser.uid, firebaseUser.email);
  }, [firebaseUser, authVerificationChecked, emailVerifiedState]);

  useEffect(() => {
    if (
      !firebaseUser ||
      !authVerificationChecked ||
      !emailVerifiedState ||
      !rawProfile ||
      rawProfile.is_deleted ||
      rawProfile.account_status !== 'suspended' ||
      !ownModerationInfo.suspended_until
    ) {
      return;
    }
    if (ownModerationInfo.suspended_until.getTime() <= Date.now()) {
      void setDoc(
        doc(db, 'users', firebaseUser.uid),
        {
          account_status: 'active',
          updated_at: serverTimestamp(),
        },
        { merge: true }
      ).catch((err: unknown) => console.warn('Expired suspension sync skipped:', err));
    }
  }, [
    firebaseUser,
    authVerificationChecked,
    emailVerifiedState,
    rawProfile,
    ownModerationInfo.suspended_until,
  ]);

  const isOwnerAccount = Boolean(
    authVerificationChecked &&
      emailVerifiedState &&
      (hasAdminTokenClaim || isAdminsDocMember || isTransitionalOwnerEmail(firebaseUser?.email))
  );

  // Auto-bootstrap or promote Super Admin profile ONLY for verified owner account; demote any stale non-owner super_admin role
  useEffect(() => {
    if (!firebaseUser || !authVerificationChecked || !emailVerifiedState || !profileLoaded) return;

    if (!isOwnerAccount) {
      if (profile?.role === 'super_admin') {
        void setDoc(
          doc(db, 'users', firebaseUser.uid),
          {
            role: 'student',
            updated_at: serverTimestamp(),
          },
          { merge: true }
        ).catch((err) => console.error('Failed to demote non-owner super_admin role:', err));
      }
      return;
    }

    if (!profile) {
      let cancelled = false;
      const bootstrapAdmin = async () => {
        try {
          const emailStr = (firebaseUser.email ?? PRIMARY_OWNER_EMAIL).trim().slice(0, 200);
          const candidateUsername = 'moftah_admin';
          const unameSnap = await getDoc(doc(db, 'usernames', candidateUsername));
          const resolvedUsername =
            !unameSnap.exists() || unameSnap.data()?.uid === firebaseUser.uid
              ? candidateUsername
              : `admin_${firebaseUser.uid.slice(0, 8).toLowerCase()}`;

          const recoveryCode = generateRecoveryCode();
          const batch = writeBatch(db);

          const existingUnameCreatedAt =
            unameSnap.exists() && unameSnap.data()?.uid === firebaseUser.uid
              ? unameSnap.data()?.created_at
              : null;

          batch.set(doc(db, 'usernames', resolvedUsername), {
            uid: firebaseUser.uid,
            username: resolvedUsername,
            usernameNormalized: resolvedUsername,
            created_at: existingUnameCreatedAt ?? serverTimestamp(),
            updated_at: serverTimestamp(),
          });

          const clampUtf8 = (val: string, max: number) =>
            Array.from(val.trim()).slice(0, max).join('');

          const rawAdminName = (firebaseUser.displayName || '').trim();
          const resolvedAdminName =
            Array.from(rawAdminName).length >= 2 ? clampUtf8(rawAdminName, 120) : 'Sila edu Super Admin';

          batch.set(
            doc(db, 'users', firebaseUser.uid),
            {
              uid: firebaseUser.uid,
              role: 'super_admin',
              full_name: resolvedAdminName,
              displayName: resolvedAdminName,
              username: resolvedUsername,
              usernameNormalized: resolvedUsername,
              avatar_url: firebaseUser.photoURL ?? '',
              country: 'Egypt',
              city: 'Cairo',
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo',
              bio: 'Platform Owner & Super Administrator',
              is_verified: true,
              disclaimer_accepted: true,
              terms_accepted: true,
              privacy_accepted: true,
              profile_setup_status: 'completed',
              subscription_status: 'active',
              subscription_plan: 'annual',
              academy_branches: [],
              academy_staff: [],
              created_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            },
            { merge: true }
          );

          batch.set(doc(db, 'users', firebaseUser.uid, 'private', 'info'), {
            uid: firebaseUser.uid,
            email: emailStr,
            phone: 'Platform Owner',
            username: resolvedUsername,
            usernameNormalized: resolvedUsername,
            recovery_code: recoveryCode,
            last_login_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });

          if (!cancelled) {
            await batch.commit();
            await logUserActivity(
              firebaseUser.uid,
              'super_admin_activated',
              'Super Admin master account activated automatically'
            );
          }
        } catch (err) {
          console.error('Failed to auto-bootstrap super admin profile:', err);
        }
      };
      void bootstrapAdmin();
      return () => {
        cancelled = true;
      };
    }

    if (profile.role !== 'super_admin' || !profile.is_verified) {
      void setDoc(
        doc(db, 'users', firebaseUser.uid),
        {
          role: 'super_admin',
          is_verified: true,
          updated_at: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => console.error('Failed to promote owner role:', err));
    }
  }, [firebaseUser, isOwnerAccount, profileLoaded, profile]);

  const verificationGate = resolveEmailVerificationGateState({
    hasUser: Boolean(firebaseUser),
    verificationChecked: authVerificationChecked,
    emailVerified: emailVerifiedState,
  });
  const isEmailVerified = verificationGate.isAuthenticatedAndVerified;
  const needsEmailVerification = verificationGate.needsEmailVerification;

  const isSuperAdmin = Boolean(
    isEmailVerified &&
      (hasAdminTokenClaim || isAdminsDocMember || isTransitionalOwnerEmail(firebaseUser?.email))
  );

  const actualProfileRole: UserRole = isSuperAdmin
    ? profile?.role ?? 'super_admin'
    : profile?.role === 'super_admin' || !profile?.role
      ? 'student'
      : profile.role;

  const effectiveRole: UserRole =
    previewRole && (previewRole !== 'super_admin' || isSuperAdmin)
      ? previewRole
      : actualProfileRole;

  const profileSetupStatus = resolveEffectiveProfileSetupStatus(profile);

  const needsOnboarding = Boolean(
    firebaseUser &&
      isEmailVerified &&
      profileLoaded &&
      !isOwnerAccount &&
      !profileSyncError &&
      profile &&
      profileSetupStatus === 'pending'
  );

  const applyAuthPersistence = async (rememberMe = true) => {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
    } catch {
      // Fallback safely if browser/WebView restricts storage persistence
    }
  };

  const retryProfileSync = useCallback(async () => {
    if (!auth.currentUser) return;
    syncedSessionUidRef.current = null;
    await syncUserRecordWithGuard(auth.currentUser, { isNewRegistration: !rawProfile });
  }, [rawProfile, syncUserRecordWithGuard]);

  const signInWithGoogle = async (rememberMe = true): Promise<boolean> => {
    setAuthRedirectError(null);
    if (Capacitor.isNativePlatform()) {
      throw new Error('auth/native-google-disallowed');
    }
    await applyAuthPersistence(rememberMe);
    const isInIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const check = await verifyFirebaseUserOnServer(cred.user);
      if (!check.valid) {
        throw new Error('auth/user-not-found');
      }
      setFirebaseUser(cred.user);
      setEmailVerifiedState(check.emailVerified);
      setAuthVerificationChecked(true);
      syncedSessionUidRef.current = null;
      await syncUserRecordWithGuard(cred.user, { isNewRegistration: false });
      return check.emailVerified;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (
        !isInIframe &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await signInWithRedirect(auth, googleProvider);
        return false;
      }
      throw err;
    }
  };

  const signInWithEmail = async (
    identifier: string,
    password: string,
    rememberMe = true
  ): Promise<boolean> => {
    await applyAuthPersistence(rememberMe);
    const cleanEmail = (await resolveIdentifierToEmail(identifier.trim())).trim();
    syncedSessionUidRef.current = null;
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
    const check = await verifyFirebaseUserOnServer(cred.user);
    if (!check.valid) {
      throw new Error('auth/user-not-found');
    }
    setFirebaseUser(cred.user);
    setEmailVerifiedState(check.emailVerified);
    setAuthVerificationChecked(true);
    await syncUserRecordWithGuard(cred.user, { isNewRegistration: false });
    return check.emailVerified;
  };

  const recordVerificationCooldown = useCallback(
    (uid: string, email: string | null | undefined, kind: EmailCooldownKind) => {
      const keys = buildEmailCooldownKeys(VERIFICATION_COOLDOWN_STORAGE_PREFIX, { uid, email });
      const rec = recordEmailCooldown(getBrowserStorages(), keys, kind);
      setVerificationCooldownUntil(rec.until);
      return rec;
    },
    []
  );

  const readStoredVerificationCooldown = useCallback(
    (uid?: string | null, email?: string | null) => {
      const keys = buildEmailCooldownKeys(VERIFICATION_COOLDOWN_STORAGE_PREFIX, { uid, email });
      return readEmailCooldown(getBrowserStorages(), keys);
    },
    []
  );

  useEffect(() => {
    if (!firebaseUser?.uid || emailVerifiedState) {
      setVerificationCooldownUntil(null);
      return;
    }
    const stored = readStoredVerificationCooldown(firebaseUser.uid, firebaseUser.email);
    if (stored && stored.until > Date.now()) {
      setVerificationCooldownUntil(stored.until);
      if (stored.kind === 'rate_limited') {
        setVerificationEmailError((prev: unknown | null) => prev ?? new Error('auth/too-many-requests'));
      }
    } else {
      setVerificationCooldownUntil(null);
    }
  }, [firebaseUser?.uid, firebaseUser?.email, emailVerifiedState, readStoredVerificationCooldown]);

  const sendVerificationEmailWithLogging = async (user: FirebaseUser): Promise<void> => {
    const activeUser =
      auth.currentUser && auth.currentUser.uid === user.uid ? auth.currentUser : user;
    const cleanEmail = (activeUser.email || '').trim();
    if (!cleanEmail) {
      const missingErr = new Error('auth/missing-email');
      console.error('[FirebaseAuth] sendEmailVerification aborted: user has no email', {
        uid: activeUser.uid,
      });
      throw missingErr;
    }

    const activeCooldown = readStoredVerificationCooldown(activeUser.uid, cleanEmail);
    if (activeCooldown && activeCooldown.kind === 'rate_limited' && activeCooldown.until > Date.now()) {
      setVerificationCooldownUntil(activeCooldown.until);
      throw new Error('auth/too-many-requests');
    }

    setVerificationEmailSending(true);
    syncFirebaseAuthLanguage();
    const actionCodeSettings = getEmailActionCodeSettings(rejectedContinueOriginsRef.current);
    try {
      await activeUser.getIdToken();
      await sendEmailVerification(activeUser, actionCodeSettings);
      setVerificationEmailError(null);
      setVerificationEmailSentAt(Date.now());
      recordVerificationCooldown(activeUser.uid, cleanEmail, 'sent');
    } catch (err) {
      const code = extractFirebaseAuthCode(err) || 'unknown';
      const isUrlOrDomainReject =
        isContinueUriAuthError(err) || code === 'auth/unauthorized-domain';

      if (isUrlOrDomainReject) {
        rejectedContinueOriginsRef.current.add(actionCodeSettings.url);
        console.warn('[FirebaseAuth] Primary continueUrl rejected; trying fallback:', {
          code,
          continueUrl: actionCodeSettings.url,
        });

        let lastUrlError: unknown = err;

        if (actionCodeSettings.url !== PRODUCTION_WEB_ORIGIN) {
          const fallbackSettings: ActionCodeSettingsLike = {
            url: PRODUCTION_WEB_ORIGIN,
            handleCodeInApp: false,
          };
          try {
            await sendEmailVerification(activeUser, fallbackSettings);
            setVerificationEmailError(null);
            setVerificationEmailSentAt(Date.now());
            recordVerificationCooldown(activeUser.uid, cleanEmail, 'sent');
            return;
          } catch (fallbackErr) {
            lastUrlError = fallbackErr;
            if (isTooManyRequestsAuthError(fallbackErr)) {
              recordVerificationCooldown(activeUser.uid, cleanEmail, 'rate_limited');
              console.warn('[FirebaseAuth] Verification email rate-limited (auth/too-many-requests)');
              throw fallbackErr;
            }
            console.warn('[FirebaseAuth] Fallback authDomain actionCodeSettings rejected:', {
              code: extractFirebaseAuthCode(fallbackErr) || 'unknown',
              fallbackUrl: fallbackSettings.url,
            });
          }
        }

        if (
          isContinueUriAuthError(lastUrlError) ||
          extractFirebaseAuthCode(lastUrlError) === 'auth/unauthorized-domain'
        ) {
          try {
            await sendEmailVerification(activeUser);
            setVerificationEmailError(null);
            setVerificationEmailSentAt(Date.now());
            recordVerificationCooldown(activeUser.uid, cleanEmail, 'sent');
            return;
          } catch (bareErr) {
            if (isTooManyRequestsAuthError(bareErr)) {
              recordVerificationCooldown(activeUser.uid, cleanEmail, 'rate_limited');
              console.warn('[FirebaseAuth] Verification email rate-limited (auth/too-many-requests)');
            } else {
              console.error(
                '[FirebaseAuth] sendEmailVerification failed without actionCodeSettings:',
                {
                  code: extractFirebaseAuthCode(bareErr) || 'unknown',
                  email: cleanEmail,
                  uid: activeUser.uid,
                  error: bareErr,
                }
              );
            }
            throw bareErr;
          }
        }

        throw lastUrlError;
      }

      if (isTooManyRequestsAuthError(err)) {
        recordVerificationCooldown(activeUser.uid, cleanEmail, 'rate_limited');
        console.warn('[FirebaseAuth] Verification email rate-limited (auth/too-many-requests)');
      } else {
        console.error('[FirebaseAuth] sendEmailVerification failed:', {
          code,
          email: cleanEmail,
          uid: activeUser.uid,
          continueUrl: actionCodeSettings.url,
          error: err,
        });
      }
      throw err;
    } finally {
      setVerificationEmailSending(false);
    }
  };

  const registerWithEmail = async (
    email: string,
    password: string,
    options?: { username?: string; fullName?: string; agreedLegal?: boolean }
  ): Promise<boolean> => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      throw new Error('auth/missing-email');
    }

    let validatedUsername: string | undefined;
    if (options?.username && options.username.trim()) {
      validatedUsername = await assertUsernameAvailable(options.username);
    }
    const cleanFullName = options?.fullName?.trim() || undefined;

    await applyAuthPersistence(true);
    setVerificationEmailError(null);
    setVerificationEmailSentAt(null);
    syncedSessionUidRef.current = null;
    pendingRegOptionsRef.current = {
      preferredUsername: validatedUsername,
      fullName: cleanFullName,
      agreedLegal: options?.agreedLegal ?? true,
      isNewRegistration: true,
    };

    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    } catch (authErr) {
      pendingRegOptionsRef.current = null;
      throw authErr;
    }

    const createdUser = auth.currentUser ?? cred.user;
    if (!createdUser) {
      pendingRegOptionsRef.current = null;
      throw new Error('auth/user-not-found');
    }

    // Dispatch verification email immediately while auth.currentUser session is freshly created
    if (!createdUser.emailVerified) {
      const priorRateLimit = readStoredVerificationCooldown(null, cleanEmail);
      if (
        priorRateLimit &&
        priorRateLimit.kind === 'rate_limited' &&
        priorRateLimit.until > Date.now()
      ) {
        recordVerificationCooldown(createdUser.uid, cleanEmail, 'rate_limited');
        setVerificationEmailError(new Error('auth/too-many-requests'));
      } else {
        try {
          await sendVerificationEmailWithLogging(createdUser);
        } catch (verifyErr) {
          if (!isTooManyRequestsAuthError(verifyErr)) {
            console.error('[FirebaseAuth] Verification email dispatch failed during registration:', {
              code: extractFirebaseAuthCode(verifyErr) || 'unknown',
              email: cleanEmail,
              uid: createdUser.uid,
              error: verifyErr,
            });
          }
          setVerificationEmailError(verifyErr);
        }
      }
    }

    const check = await verifyFirebaseUserOnServer(createdUser);
    if (!check.valid) {
      pendingRegOptionsRef.current = null;
      throw new Error('auth/user-not-found');
    }
    setEmailVerifiedState(check.emailVerified);
    setAuthVerificationChecked(true);

    // Ensure Firestore user record syncs (with email_verified: false for Admin visibility) without blocking verification gate
    try {
      await syncUserRecordWithGuard(auth.currentUser ?? createdUser, {
        preferredUsername: validatedUsername,
        fullName: cleanFullName,
        agreedLegal: options?.agreedLegal ?? true,
        isNewRegistration: true,
      });
    } catch (syncErr) {
      console.error('[FirebaseAuth] Post-registration Firestore sync error:', syncErr);
    } finally {
      pendingRegOptionsRef.current = null;
      clearStaleAuthStorageKeys(typeof window !== 'undefined' ? window.localStorage : null);
    }

    return check.emailVerified;
  };

  const resendVerificationEmail = async () => {
    if (resendInFlightRef.current) {
      return resendInFlightRef.current;
    }

    const task = (async () => {
      const currentUser = auth.currentUser ?? firebaseUserRef.current;
      if (!currentUser) {
        const err = new Error('auth/requires-recent-login');
        console.error('[FirebaseAuth] resendVerificationEmail aborted: no active auth.currentUser');
        throw err;
      }

      const activeCooldown = readStoredVerificationCooldown(currentUser.uid, currentUser.email);
      if (
        (verificationCooldownUntil && verificationCooldownUntil > Date.now()) ||
        (activeCooldown && activeCooldown.until > Date.now())
      ) {
        if (activeCooldown && activeCooldown.until > Date.now()) {
          setVerificationCooldownUntil(activeCooldown.until);
        }
        const rateErr = new Error('auth/too-many-requests');
        setVerificationEmailError(rateErr);
        throw rateErr;
      }

      try {
        await currentUser.reload();
        await currentUser.getIdToken(true);
      } catch (reloadErr) {
        const code = extractFirebaseAuthCode(reloadErr) || 'unknown';
        console.warn('[FirebaseAuth] User reload/token refresh before verification resend failed:', {
          code,
          uid: currentUser.uid,
        });
        if (isDeletedOrInvalidAuthError(reloadErr)) {
          clearStaleSessionArtifacts();
          try {
            await firebaseSignOut(auth);
          } catch {
            // Ignore secondary signOut failure
          }
          throw reloadErr;
        }
        if (isTransientNetworkAuthError(reloadErr) || isTooManyRequestsAuthError(reloadErr)) {
          if (isTooManyRequestsAuthError(reloadErr)) {
            recordVerificationCooldown(currentUser.uid, currentUser.email, 'rate_limited');
          }
          throw reloadErr;
        }
      }

      const activeUser = auth.currentUser ?? currentUser;
      if (!activeUser) {
        const err = new Error('auth/requires-recent-login');
        console.error('[FirebaseAuth] resendVerificationEmail aborted after reload: no active user');
        throw err;
      }

      if (activeUser.emailVerified) {
        setEmailVerifiedState(true);
        setVerificationEmailError(null);
        return;
      }

      try {
        await sendVerificationEmailWithLogging(activeUser);
      } catch (err) {
        setVerificationEmailError(err);
        throw err;
      }
    })();

    resendInFlightRef.current = task;
    try {
      await task;
    } finally {
      resendInFlightRef.current = null;
    }
  };

  const lastVerifyPollRef = useRef(0);

  const refreshAuthUser = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    const check = await verifyFirebaseUserOnServer(auth.currentUser);
    if (!check.valid || !auth.currentUser) {
      setEmailVerifiedState(false);
      setAuthVerificationChecked(true);
      return false;
    }
    setEmailVerifiedState(check.emailVerified);
    setAuthVerificationChecked(true);
    if (check.emailVerified) {
      if (!rawProfile || syncedSessionUidRef.current !== auth.currentUser.uid) {
        try {
          await syncUserRecordWithGuard(auth.currentUser, {
            isNewRegistration: !rawProfile,
          });
        } catch {
          // profileSyncError is captured inside syncUserRecordWithGuard
        }
      } else {
        try {
          await recordUserLoginTimestamp(auth.currentUser.uid, {
            emailVerified: true,
            email: auth.currentUser.email,
          });
        } catch (err) {
          console.warn('Login timestamp refresh skipped:', err);
        }
      }
    }
    return check.emailVerified;
  }, [rawProfile, syncUserRecordWithGuard, verifyFirebaseUserOnServer]);

  const applyVerificationCodeOrLink = useCallback(
    async (codeOrLink: string): Promise<boolean> => {
      const { mode, oobCode } = extractAuthActionFromInput(codeOrLink);
      if (!oobCode || (mode && mode !== 'verifyEmail')) {
        throw new Error('auth/invalid-action-code');
      }
      await applyActionCode(auth, oobCode);
      const verified = await refreshAuthUser();
      if (verified) {
        setInAppVerificationNotice('verified');
      }
      return verified;
    },
    [refreshAuthUser]
  );

  useEffect(() => {
    if (!firebaseUser || emailVerifiedState) return;

    const checkVerification = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastVerifyPollRef.current < 2000) return;
      lastVerifyPollRef.current = now;
      void refreshAuthUser().catch(() => {
        // Ignore transient offline/reload errors when app resumes
      });
    };

    window.addEventListener('focus', checkVerification);
    document.addEventListener('visibilitychange', checkVerification);
    return () => {
      window.removeEventListener('focus', checkVerification);
      document.removeEventListener('visibilitychange', checkVerification);
    };
  }, [firebaseUser, emailVerifiedState, refreshAuthUser]);

  const handleIncomingActionUrl = useCallback(async (urlString: string, fromBrowserHref = false) => {
    const { mode, oobCode } = extractAuthActionFromInput(urlString);
    if (!oobCode || !mode) return;

    if (fromBrowserHref && typeof window !== 'undefined') {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('mode');
        cleanUrl.searchParams.delete('oobCode');
        cleanUrl.searchParams.delete('apiKey');
        cleanUrl.searchParams.delete('lang');
        cleanUrl.searchParams.delete('continueUrl');
        window.history.replaceState(window.history.state, '', cleanUrl.pathname + cleanUrl.search);
      } catch {
        // Ignore history restrictions
      }
    }

    if (mode === 'resetPassword') {
      setPendingPasswordResetCode(oobCode);
      return;
    }

    if (mode === 'verifyEmail') {
      try {
        await applyActionCode(auth, oobCode);
        await refreshAuthUser();
        setInAppVerificationNotice('verified');
      } catch (err) {
        setAuthRedirectError(err);
      }
    }
  }, [refreshAuthUser]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('oobCode=')) {
      void handleIncomingActionUrl(window.location.href, true);
    }

    if (!Capacitor.isNativePlatform()) return;

    let mounted = true;
    void CapacitorApp.getLaunchUrl()
      .then((launch) => {
        if (mounted && launch?.url) {
          void handleIncomingActionUrl(launch.url, false);
        }
      })
      .catch(() => {
        // Ignore launch URL lookup failure
      });

    const urlSubPromise = CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (url) {
        void handleIncomingActionUrl(url, false);
      }
    });

    const stateSubPromise = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive && auth.currentUser && !auth.currentUser.emailVerified) {
        void refreshAuthUser().catch(() => {
          // Ignore transient network errors when returning to app
        });
      }
    });

    return () => {
      mounted = false;
      void urlSubPromise.then((h) => h.remove());
      void stateSubPromise.then((h) => h.remove());
    };
  }, [handleIncomingActionUrl, refreshAuthUser]);

  const resetPassword = useCallback(async (identifier: string): Promise<string> => {
    const cleanEmail = (await resolveIdentifierToEmail(identifier.trim())).trim();
    if (!cleanEmail) {
      const missingErr = new Error('auth/missing-email');
      console.error('[FirebaseAuth] sendPasswordResetEmail aborted: empty email');
      throw missingErr;
    }

    const normalizedEmail = cleanEmail.toLowerCase();
    const existingTask = resetInFlightRef.current.get(normalizedEmail);
    if (existingTask) {
      return existingTask;
    }

    const resetKeys = buildEmailCooldownKeys(RESET_COOLDOWN_STORAGE_PREFIX, { email: cleanEmail });
    const activeCooldown = readEmailCooldown(getBrowserStorages(), resetKeys);
    if (activeCooldown && activeCooldown.until > Date.now()) {
      setResetCooldownUntil(activeCooldown.until);
      throw new Error('auth/too-many-requests');
    }

    const task = (async () => {
      syncFirebaseAuthLanguage();
      const actionCodeSettings = getEmailActionCodeSettings(rejectedContinueOriginsRef.current);
      try {
        await sendPasswordResetEmail(auth, cleanEmail, actionCodeSettings);
        const rec = recordEmailCooldown(getBrowserStorages(), resetKeys, 'sent');
        setResetCooldownUntil(rec.until);
        return maskEmailAddress(cleanEmail);
      } catch (err) {
        const code = extractFirebaseAuthCode(err) || 'unknown';
        const isUrlOrDomainReject =
          isContinueUriAuthError(err) || code === 'auth/unauthorized-domain';

        if (isUrlOrDomainReject) {
          rejectedContinueOriginsRef.current.add(actionCodeSettings.url);
          console.warn('[FirebaseAuth] Password reset primary continueUrl rejected; trying fallback:', {
            code,
            continueUrl: actionCodeSettings.url,
          });

          let lastUrlError: unknown = err;

          if (actionCodeSettings.url !== PRODUCTION_WEB_ORIGIN) {
            const fallbackSettings: ActionCodeSettingsLike = {
              url: PRODUCTION_WEB_ORIGIN,
              handleCodeInApp: false,
            };
            try {
              await sendPasswordResetEmail(auth, cleanEmail, fallbackSettings);
              const rec = recordEmailCooldown(getBrowserStorages(), resetKeys, 'sent');
              setResetCooldownUntil(rec.until);
              return maskEmailAddress(cleanEmail);
            } catch (fallbackErr) {
              lastUrlError = fallbackErr;
              if (isTooManyRequestsAuthError(fallbackErr)) {
                const rec = recordEmailCooldown(getBrowserStorages(), resetKeys, 'rate_limited');
                setResetCooldownUntil(rec.until);
                console.warn('[FirebaseAuth] sendPasswordResetEmail rate-limited (auth/too-many-requests)');
                throw fallbackErr;
              }
              console.warn('[FirebaseAuth] sendPasswordResetEmail authDomain fallback rejected:', {
                code: extractFirebaseAuthCode(fallbackErr) || 'unknown',
                fallbackUrl: fallbackSettings.url,
              });
            }
          }

          if (
            isContinueUriAuthError(lastUrlError) ||
            extractFirebaseAuthCode(lastUrlError) === 'auth/unauthorized-domain'
          ) {
            try {
              await sendPasswordResetEmail(auth, cleanEmail);
              const rec = recordEmailCooldown(getBrowserStorages(), resetKeys, 'sent');
              setResetCooldownUntil(rec.until);
              return maskEmailAddress(cleanEmail);
            } catch (bareErr) {
              if (isTooManyRequestsAuthError(bareErr)) {
                const rec = recordEmailCooldown(getBrowserStorages(), resetKeys, 'rate_limited');
                setResetCooldownUntil(rec.until);
                console.warn('[FirebaseAuth] sendPasswordResetEmail rate-limited (auth/too-many-requests)');
              } else {
                console.error(
                  '[FirebaseAuth] sendPasswordResetEmail failed without actionCodeSettings:',
                  {
                    code: extractFirebaseAuthCode(bareErr) || 'unknown',
                    email: cleanEmail,
                    error: bareErr,
                  }
                );
              }
              throw bareErr;
            }
          }

          throw lastUrlError;
        }

        if (isTooManyRequestsAuthError(err)) {
          const rec = recordEmailCooldown(getBrowserStorages(), resetKeys, 'rate_limited');
          setResetCooldownUntil(rec.until);
          console.warn('[FirebaseAuth] sendPasswordResetEmail rate-limited (auth/too-many-requests)');
        } else {
          console.error('[FirebaseAuth] sendPasswordResetEmail failed:', {
            code,
            email: cleanEmail,
            continueUrl: actionCodeSettings.url,
            error: err,
          });
        }
        throw err;
      }
    })();

    resetInFlightRef.current.set(normalizedEmail, task);
    try {
      return await task;
    } finally {
      resetInFlightRef.current.delete(normalizedEmail);
    }
  }, []);

  const verifyPasswordResetActionCode = useCallback(async (codeOrLink: string): Promise<string> => {
    const { oobCode } = extractAuthActionFromInput(codeOrLink);
    if (!oobCode) {
      throw new Error('auth/invalid-action-code');
    }
    const email = await verifyPasswordResetCode(auth, oobCode);
    return email;
  }, []);

  const completePasswordResetInApp = useCallback(
    async (
      codeOrLink: string,
      newPassword: string
    ): Promise<{ email: string; emailVerified: boolean }> => {
      const { oobCode } = extractAuthActionFromInput(codeOrLink);
      if (!oobCode) {
        throw new Error('auth/invalid-action-code');
      }
      if (newPassword.length < 6) {
        throw new Error('auth/weak-password');
      }
      await applyAuthPersistence(true);
      const email = await verifyPasswordResetCode(auth, oobCode);
      await confirmPasswordReset(auth, oobCode, newPassword);
      setPendingPasswordResetCode(null);
      try {
        syncedSessionUidRef.current = null;
        const cred = await signInWithEmailAndPassword(auth, email, newPassword);
        const check = await verifyFirebaseUserOnServer(cred.user);
        if (!check.valid) {
          throw new Error('auth/post-reset-signin-failed');
        }
        setEmailVerifiedState(check.emailVerified);
        setAuthVerificationChecked(true);
        await syncUserRecordWithGuard(cred.user, { isNewRegistration: false });
        return { email, emailVerified: check.emailVerified };
      } catch {
        throw new Error('auth/post-reset-signin-failed');
      }
    },
    [syncUserRecordWithGuard, verifyFirebaseUserOnServer]
  );

  const updateAccountPassword = async (currentPassword: string, newPassword: string) => {
    const user = auth.currentUser;
    if (!user || !user.email) throw new Error('Not authenticated');
    if (!user.emailVerified) throw new Error('auth/email-not-verified');
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
    if (hasPasswordProvider) {
      if (!currentPassword) {
        throw new Error('Please enter your current password.');
      }
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, newPassword);
    } else {
      const cred = EmailAuthProvider.credential(user.email, newPassword);
      await linkWithCredential(user, cred);
    }
    await logUserActivity(user.uid, 'password_updated', 'Updated account login password');
  };

  const completeOnboarding = async (data: {
    role: Exclude<UserRole, 'super_admin'>;
    full_name: string;
    username: string;
    recovery_code: string;
    phone: string;
    country: string;
    city: string;
    timezone: string;
    gender?: UserGender;
    terms_accepted: boolean;
    privacy_accepted: boolean;
  }) => {
    if (!firebaseUser) throw new Error('Not authenticated');
    if (!isEmailVerified) throw new Error('auth/email-not-verified');
    if (!data.terms_accepted || !data.privacy_accepted) {
      throw new Error('You must accept the Terms of Service and Privacy Policy.');
    }
    const cleanUsername = await assertUsernameAvailable(data.username, firebaseUser.uid);
    const clampUtf8 = (val: string, max: number) =>
      Array.from(val.trim()).slice(0, max).join('');
    const cleanRecoveryCode = clampUtf8(data.recovery_code || generateRecoveryCode(), 32);
    if (Array.from(cleanRecoveryCode).length < 4) {
      throw new Error('Personal secret code must be at least 4 characters.');
    }

    const isOwnerEmail =
      firebaseUser.emailVerified &&
      (hasAdminTokenClaim || isAdminsDocMember || isTransitionalOwnerEmail(firebaseUser.email));

    const assignedRole: UserRole = isOwnerEmail ? 'super_admin' : data.role;
    const cleanFullName = clampUtf8(data.full_name, 120);
    if (Array.from(cleanFullName).length < 2) {
      throw new Error('Full name must be at least 2 characters.');
    }
    const cleanCountry = clampUtf8(data.country, 80);
    const cleanCity = clampUtf8(data.city, 80);
    const cleanTimezone = clampUtf8(
      data.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo',
      80
    );
    if (Array.from(cleanCountry).length < 2 || Array.from(cleanCity).length < 2) {
      throw new Error('Please enter a valid country and city (at least 2 characters each).');
    }

    const emailStr = clampUtf8(firebaseUser.email ?? '', 200);
    const usernameRef = doc(db, 'usernames', cleanUsername);
    const userRef = doc(db, 'users', firebaseUser.uid);
    const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');

    try {
      await runTransaction(db, async (tx) => {
        const [usernameSnap, userSnap] = await Promise.all([
          tx.get(usernameRef),
          tx.get(userRef),
        ]);

        if (usernameSnap.exists() && usernameSnap.data()?.uid !== firebaseUser.uid) {
          throw new Error('This username is already taken. Please choose another.');
        }

        const existingUserUsername = userSnap.exists()
          ? normalizeUsername(String(userSnap.data()?.username || ''))
          : '';
        let oldUsernameRefToDelete: ReturnType<typeof doc> | null = null;
        if (
          existingUserUsername &&
          existingUserUsername !== cleanUsername &&
          isValidUsernameFormat(existingUserUsername)
        ) {
          const candidateOldRef = doc(db, 'usernames', existingUserUsername);
          const candidateOldSnap = await tx.get(candidateOldRef);
          if (candidateOldSnap.exists() && candidateOldSnap.data()?.uid === firebaseUser.uid) {
            oldUsernameRefToDelete = candidateOldRef;
          }
        }

        if (oldUsernameRefToDelete) {
          tx.delete(oldUsernameRefToDelete);
        }

        tx.set(usernameRef, {
          uid: firebaseUser.uid,
          username: cleanUsername,
          usernameNormalized: cleanUsername,
          created_at:
            usernameSnap.exists() && usernameSnap.data()?.created_at
              ? usernameSnap.data().created_at
              : serverTimestamp(),
          updated_at: serverTimestamp(),
        });

        const existingUserData = userSnap.exists() ? userSnap.data() : null;
        tx.set(
          userRef,
          {
            uid: firebaseUser.uid,
            role: existingUserData?.role === 'super_admin' ? 'super_admin' : assignedRole,
            full_name: cleanFullName,
            displayName: cleanFullName,
            username: cleanUsername,
            usernameNormalized: cleanUsername,
            avatar_url: existingUserData?.avatar_url ?? firebaseUser.photoURL ?? '',
            country: cleanCountry,
            city: cleanCity,
            timezone: Array.from(cleanTimezone).length >= 2 ? cleanTimezone : 'Africa/Cairo',
            bio: existingUserData?.bio ?? '',
            ...(data.gender ? { gender: data.gender } : {}),
            experiences: existingUserData?.experiences ?? '',
            certificates: existingUserData?.certificates ?? '',
            academy_licenses: existingUserData?.academy_licenses ?? '',
            working_days: Array.isArray(existingUserData?.working_days)
              ? existingUserData.working_days
              : [],
            working_hours: existingUserData?.working_hours ?? '',
            is_verified: Boolean(existingUserData?.is_verified || isOwnerEmail),
            email_verified: Boolean(firebaseUser.emailVerified),
            disclaimer_accepted: true,
            terms_accepted: true,
            privacy_accepted: true,
            ...(!existingUserData ? { subscription_status: 'none' } : {}),
            ...(existingUserData?.active_subscription_id
              ? { active_subscription_id: String(existingUserData.active_subscription_id) }
              : {}),
            account_status: existingUserData?.account_status || 'active',
            is_deleted: Boolean(existingUserData?.is_deleted),
            academy_branches: Array.isArray(existingUserData?.academy_branches)
              ? existingUserData.academy_branches
              : [],
            academy_staff: Array.isArray(existingUserData?.academy_staff)
              ? existingUserData.academy_staff
              : [],
            last_login_at: serverTimestamp(),
            created_at:
              existingUserData?.created_at
                ? existingUserData.created_at
                : serverTimestamp(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );

        tx.set(privateRef, {
          uid: firebaseUser.uid,
          email: emailStr,
          phone: clampUtf8(data.phone, 40),
          username: cleanUsername,
          usernameNormalized: cleanUsername,
          recovery_code: cleanRecoveryCode,
          last_login_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      });

      await logUserActivity(
        firebaseUser.uid,
        'disclaimer_accepted',
        'Accepted terms, privacy policy, disclaimer and activated profile',
        { role: assignedRole, username: cleanUsername }
      );
      if (emailStr) {
        void syncUserEmailLookup(firebaseUser.uid, emailStr);
      }
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('This username is already taken')
      ) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
  };

  const skipProfileOnboarding = useCallback(async () => {
    if (!firebaseUser || !isEmailVerified) return;
    await skipProfileOnboardingDoc(firebaseUser.uid);
    setRawProfile((prev) =>
      prev ? { ...prev, profile_setup_status: 'skipped' } : prev
    );
  }, [firebaseUser, isEmailVerified]);

  const setPerspectiveRole = async (nextRole: UserRole) => {
    if (!profile) return;
    if (nextRole === 'super_admin' && !isSuperAdmin) return;
    setPreviewRole(nextRole === actualProfileRole ? null : nextRole);
  };

  const commitAccountRole = useCallback(
    async (nextRole: Exclude<UserRole, 'super_admin'>): Promise<void> => {
      const currentUser = auth.currentUser;
      if (!currentUser || !profile || currentUser.uid !== profile.uid) {
        throw Object.assign(
          new Error('يرجى تسجيل الدخول أولاً لإتمام هذه العملية. / Please sign in first to continue.'),
          { code: 'auth/requires-recent-login' }
        );
      }
      if (!isEmailVerified) {
        throw Object.assign(
          new Error(
            'يرجى تأكيد بريدك الإلكتروني أولاً قبل تغيير دور الحساب. / Please verify your email address first.'
          ),
          { code: 'auth/email-not-verified' }
        );
      }
      if (isSuperAdmin || profile.role === 'super_admin') {
        throw new Error(
          'لا يمكن تبديل صلاحية المشرف العام بهذه الأداة. / Super Admin role cannot be switched here.'
        );
      }
      if (profile.role === nextRole) {
        setPreviewRole(null);
        return;
      }
      await switchStandardRole(profile.uid, nextRole);
      setRawProfile((prev) => (prev ? { ...prev, role: nextRole } : prev));
      setPreviewRole(null);
    },
    [profile, isEmailVerified, isSuperAdmin]
  );

  const clearGoogleDriveToken = useCallback(() => {
    setGoogleDriveAccessToken(null);
  }, []);

  const disconnectGoogleDrive = useCallback(() => {
    setGoogleDriveAccessToken(null);
    setGoogleDriveConnectedEmail(null);
  }, []);

  const connectGoogleDrive = useCallback(async (): Promise<string> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Not authenticated');
    }
    if (
      !currentUser.emailVerified ||
      !(hasAdminTokenClaim || isAdminsDocMember || isTransitionalOwnerEmail(currentUser.email))
    ) {
      throw new Error('auth/admin-only');
    }
    if (Capacitor.isNativePlatform()) {
      throw new Error('auth/native-google-disallowed');
    }

    const driveProvider = new GoogleAuthProvider();
    driveProvider.addScope('https://www.googleapis.com/auth/drive.file');
    driveProvider.setCustomParameters({
      prompt: 'consent select_account',
      ...(currentUser.email ? { login_hint: currentUser.email } : {}),
    });

    const hasGoogleProvider = currentUser.providerData.some((p) => p.providerId === 'google.com');
    let cred;
    try {
      cred = hasGoogleProvider
        ? await reauthenticateWithPopup(currentUser, driveProvider)
        : await linkWithPopup(currentUser, driveProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/provider-already-linked') {
        cred = await reauthenticateWithPopup(currentUser, driveProvider);
      } else {
        throw err;
      }
    }

    const oauthCredential = GoogleAuthProvider.credentialFromResult(cred);
    const token = oauthCredential?.accessToken || '';
    if (!token) {
      throw new Error('auth/drive-token-missing');
    }

    setGoogleDriveAccessToken(token);
    setGoogleDriveConnectedEmail(cred.user.email || currentUser.email || null);
    return token;
  }, []);

  const signOut = async () => {
    setGoogleDriveAccessToken(null);
    setGoogleDriveConnectedEmail(null);
    setPreviewRole(null);
    setAuthRedirectError(null);
    setVerificationEmailError(null);
    setVerificationEmailSentAt(null);
    setVerificationEmailSending(false);
    setVerificationCooldownUntil(null);
    setPendingPasswordResetCode(null);
    setInAppVerificationNotice(null);
    setEmailVerifiedState(false);
    clearStaleSessionArtifacts();
    clearPublicUserProfileCache();
    clearDirectoryProvidersCache();
    clearProviderActiveListingsCache();
    await firebaseSignOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateInfo,
        privateInfoLoaded,
        refreshPrivateInfo,
        effectiveRole,
        setPerspectiveRole,
        commitAccountRole,
        authReady,
        authVerificationChecked,
        isEmailVerified,
        profileLoaded,
        profileSyncError,
        retryProfileSync,
        needsEmailVerification,
        needsOnboarding,
        profileSetupStatus,
        skipProfileOnboarding,
        isSuperAdmin,
        authRedirectError,
        clearAuthRedirectError: () => setAuthRedirectError(null),
        verificationEmailError,
        clearVerificationEmailError: () => setVerificationEmailError(null),
        verificationEmailSentAt,
        verificationEmailSending,
        verificationCooldownUntil,
        resetCooldownUntil,
        pendingPasswordResetCode,
        clearPendingPasswordResetCode: () => setPendingPasswordResetCode(null),
        inAppVerificationNotice,
        clearInAppVerificationNotice: () => setInAppVerificationNotice(null),
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        resendVerificationEmail,
        refreshAuthUser,
        applyVerificationCodeOrLink,
        resetPassword,
        verifyPasswordResetActionCode,
        completePasswordResetInApp,
        updateAccountPassword,
        completeOnboarding,
        googleDriveAccessToken,
        googleDriveConnectedEmail,
        connectGoogleDrive,
        disconnectGoogleDrive,
        clearGoogleDriveToken,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
