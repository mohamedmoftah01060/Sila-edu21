import { getTranslation, Lang, TranslationKey } from '../i18n/translations';
import { extractFirebaseAuthCode } from './emailVerification';
import { formatFirestoreUiError } from './firestoreErrors';
import { AppLanguage, normalizeAppLanguage } from './languages';

function appendErrorCode(message: string, authCode: string, safeLang: AppLanguage): string {
  if (!authCode) return message;
  const suffix = getTranslation(safeLang, 'authErrCodeSuffix', { code: authCode });
  return `${message} ${suffix}`;
}

export function formatAuthError(err: unknown, lang: Lang | AppLanguage | string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  const tr = (key: TranslationKey, params?: Record<string, string | number>) =>
    getTranslation(safeLang, key, params);

  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').trim()
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  if (rawMessage.trim().startsWith('{')) {
    return formatFirestoreUiError(err, safeLang);
  }

  const detectedCode = extractFirebaseAuthCode(err) || rawCode;
  const normalized = (detectedCode || rawMessage).toLowerCase();

  if (normalized.includes('auth/admin-only')) {
    return tr('authErrAdminOnly');
  }

  if (normalized.includes('auth/email-not-verified')) {
    return appendErrorCode(tr('authErrEmailNotVerified'), detectedCode, safeLang);
  }

  if (
    normalized.includes('auth/native-google-disallowed') ||
    rawMessage.includes('disallowed_useragent')
  ) {
    return tr('authErrNativeGoogleDisallowed');
  }

  if (normalized.includes('auth/popup-blocked')) {
    return appendErrorCode(tr('authErrPopupBlocked'), detectedCode, safeLang);
  }

  if (
    normalized.includes('auth/popup-closed-by-user') ||
    normalized.includes('auth/cancelled-popup-request')
  ) {
    return tr('authErrPopupClosed');
  }

  if (normalized.includes('auth/unauthorized-domain')) {
    return appendErrorCode(
      tr('authErrUnauthorizedDomain'),
      detectedCode || 'auth/unauthorized-domain',
      safeLang
    );
  }

  if (
    normalized.includes('auth/unauthorized-continue-uri') ||
    normalized.includes('auth/invalid-continue-uri') ||
    normalized.includes('auth/missing-continue-uri') ||
    normalized.includes('auth/invalid-dynamic-link-domain')
  ) {
    return appendErrorCode(
      tr('authErrUnauthorizedContinueUri'),
      detectedCode || 'auth/unauthorized-continue-uri',
      safeLang
    );
  }

  if (
    normalized.includes('auth/app-not-authorized') ||
    normalized.includes('auth/invalid-api-key')
  ) {
    return appendErrorCode(tr('authErrAppNotAuthorized'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/operation-not-allowed')) {
    return appendErrorCode(
      tr('authErrOperationNotAllowed'),
      detectedCode || 'auth/operation-not-allowed',
      safeLang
    );
  }

  if (normalized.includes('auth/quota-exceeded')) {
    return appendErrorCode(
      tr('authErrQuotaExceeded'),
      detectedCode || 'auth/quota-exceeded',
      safeLang
    );
  }

  if (
    normalized.includes('auth/invalid-recipient-email') ||
    normalized.includes('auth/invalid-sender') ||
    normalized.includes('auth/invalid-message-payload')
  ) {
    return appendErrorCode(tr('authErrInvalidRecipient'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/account-exists-with-different-credential')) {
    return appendErrorCode(tr('authErrAccountExistsDiffCredential'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/user-not-found')) {
    return appendErrorCode(
      tr('authErrUserNotFound'),
      detectedCode || 'auth/user-not-found',
      safeLang
    );
  }

  if (
    normalized.includes('auth/invalid-credential') ||
    normalized.includes('auth/invalid-login-credentials') ||
    normalized.includes('auth/wrong-password')
  ) {
    return appendErrorCode(tr('authErrInvalidCredential'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/email-already-in-use')) {
    return appendErrorCode(tr('authErrEmailAlreadyInUse'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/weak-password')) {
    return appendErrorCode(tr('authErrWeakPassword'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/invalid-email') || normalized.includes('auth/missing-email')) {
    return appendErrorCode(tr('authErrInvalidEmail'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/missing-password')) {
    return appendErrorCode(tr('authErrMissingPassword'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/too-many-requests')) {
    return appendErrorCode(
      tr('authErrTooManyRequests'),
      detectedCode || 'auth/too-many-requests',
      safeLang
    );
  }

  if (normalized.includes('auth/network-request-failed')) {
    return appendErrorCode(
      tr('authErrNetworkFailed'),
      detectedCode || 'auth/network-request-failed',
      safeLang
    );
  }

  if (normalized.includes('auth/user-disabled')) {
    return appendErrorCode(tr('authErrUserDisabled'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/requires-recent-login')) {
    return appendErrorCode(tr('authErrRequiresRecentLogin'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/expired-action-code')) {
    return appendErrorCode(tr('authErrExpiredActionCode'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/invalid-action-code')) {
    return appendErrorCode(tr('authErrInvalidActionCode'), detectedCode, safeLang);
  }

  if (normalized.includes('auth/post-reset-signin-failed')) {
    return tr('authErrPostResetSigninFailed');
  }

  if (rawMessage.includes('Invalid username or email format.')) {
    return tr('authErrInvalidUsernameEmail');
  }

  if (
    rawMessage.includes('This username is already taken') ||
    rawMessage.includes('Username is already taken')
  ) {
    return tr('authErrUsernameTaken');
  }

  if (rawMessage.includes('Username must be 3–30')) {
    return tr('authErrUsernameFormat');
  }

  if (rawMessage.includes('No account found with this username.')) {
    return tr('authErrNoAccountUsername');
  }

  if (rawMessage.includes('No email linked to this username.')) {
    return tr('authErrNoEmailLinkedUsername');
  }

  if (rawMessage.includes('New password must be at least 6 characters.')) {
    return tr('authErrNewPasswordWeak');
  }

  if (rawMessage.includes('Please enter your current password.')) {
    return tr('authErrMissingCurrentPassword');
  }

  if (detectedCode) {
    return tr('authErrGenericCode', { code: detectedCode, raw: rawMessage });
  }

  return rawMessage || tr('authErrGenericFallback');
}
