import { getTranslation } from '../i18n/translations';
import { auth } from './firebase';
import { normalizeAppLanguage } from './languages';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreUiError(err: unknown, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  const raw = err instanceof Error ? err.message : String(err || '');

  let parsedError = raw;
  let emailVerified: boolean | null | undefined = auth.currentUser?.emailVerified;
  let userId: string | null | undefined = auth.currentUser?.uid;
  let path: string | null | undefined;

  if (raw.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
      if (obj.error) parsedError = String(obj.error);
      if (obj.authInfo?.emailVerified !== undefined) {
        emailVerified = obj.authInfo.emailVerified;
      }
      if (obj.authInfo?.userId !== undefined) {
        userId = obj.authInfo.userId;
      }
      path = obj.path;
    } catch {
      // Keep raw string
    }
  }

  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const lower = `${code} ${parsedError}`.toLowerCase();
  const cleanPath = (path || '').trim();
  const rootCollection = cleanPath.split('/')[0] || '';

  if (
    lower.includes('auth/requires-recent-login') ||
    lower.includes('not authenticated') ||
    lower.includes('cannot sync firestore record without an authenticated user uid')
  ) {
    return getTranslation(safeLang, 'fsErrSignInRequired');
  }

  if (lower.includes('auth/email-not-verified') || lower.includes('email-not-verified')) {
    return getTranslation(safeLang, 'fsErrEmailVerifyRequired');
  }

  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('permission_denied')
  ) {
    if (!userId) {
      return getTranslation(safeLang, 'fsErrSignInRequired');
    }
    if (emailVerified === false) {
      return getTranslation(safeLang, 'fsErrEmailVerifyRequired');
    }
    if (
      rootCollection === 'course_groups' ||
      rootCollection === 'meeting_rooms' ||
      rootCollection === 'classes_enrollments'
    ) {
      return getTranslation(safeLang, 'fsErrClassroomRulesDenied');
    }
    if (rootCollection === 'chats' || rootCollection === 'listings') {
      return getTranslation(safeLang, 'fsErrListingChatRulesDenied');
    }
    return getTranslation(safeLang, 'fsErrGenericRulesDeniedNoPath');
  }

  if (lower.includes('not-found') || lower.includes('no document to update')) {
    return getTranslation(safeLang, 'fsErrNotFound');
  }

  if (lower.includes('client is offline') || lower.includes('unavailable') || lower.includes('network')) {
    return getTranslation(safeLang, 'fsErrNetworkOffline');
  }

  const trimmed = parsedError.trim();
  const leaksTechnicalDetails =
    !trimmed ||
    trimmed.startsWith('{') ||
    lower.includes('firestore') ||
    lower.includes('firebase') ||
    lower.includes('users/') ||
    lower.includes('chats/') ||
    lower.includes('listings/') ||
    lower.includes('course_groups/') ||
    lower.includes('permission');

  if (leaksTechnicalDetails) {
    return getTranslation(safeLang, 'fsErrUnexpected');
  }

  return trimmed;
}

