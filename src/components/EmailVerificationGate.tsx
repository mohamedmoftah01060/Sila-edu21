import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatAuthError } from '../lib/authErrors';
import { isTooManyRequestsAuthError } from '../lib/emailVerification';
import { SafeInput } from './SafeTextField';
import { SilaLogo } from './SilaLogo';

function GoogleGlyph() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function EmailVerificationGate() {
  const { lang, t } = useLanguage();
  const {
    firebaseUser,
    authVerificationChecked,
    verificationEmailError,
    clearVerificationEmailError,
    verificationEmailSentAt,
    verificationEmailSending,
    verificationCooldownUntil,
    resendVerificationEmail,
    refreshAuthUser,
    applyVerificationCodeOrLink,
    signInWithGoogle,
    signOut,
  } = useAuth();
  const isNativeApp = Capacitor.isNativePlatform();

  const [busyAction, setBusyAction] = useState<'refresh' | 'resend' | 'code' | 'google' | 'signout' | null>(null);
  const actionLockRef = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCodeEntry, setShowCodeEntry] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!verificationCooldownUntil) {
      setCooldownSeconds(0);
      return;
    }
    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((verificationCooldownUntil - Date.now()) / 1000));
      setCooldownSeconds(remaining);
    };
    updateRemaining();
    if (verificationCooldownUntil <= Date.now()) return;
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [verificationCooldownUntil]);

  const isBusy = busyAction !== null || verificationEmailSending;
  const isResending = busyAction === 'resend' || verificationEmailSending;
  const isRateLimited =
    isTooManyRequestsAuthError(verificationEmailError) ||
    error.includes('auth/too-many-requests');
  const displayedError =
    error || (verificationEmailError ? formatAuthError(verificationEmailError, lang) : '');
  const displayedNotice =
    notice ||
    (!displayedError && verificationEmailSentAt && firebaseUser?.email
      ? t('emailSentNotice', { email: firebaseUser.email })
      : '');
  const formattedCooldown =
    cooldownSeconds >= 60
      ? `${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, '0')}`
      : `${cooldownSeconds} ${t('secondsShortUnit')}`;

  if (!firebaseUser) return null;

  if (!authVerificationChecked) {
    return (
      <main
        data-testid="email-verification-checking"
        className="flex-1 w-full max-w-full min-w-0 overflow-x-hidden flex items-center justify-center px-4 py-10 sm:py-16 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] bg-slate-50"
      >
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-lg p-6 sm:p-8 text-center space-y-4">
          <div className="flex items-center justify-center">
            <SilaLogo size={36} />
          </div>
          <div className="w-11 h-11 mx-auto rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-bold text-slate-900">
              {t('emailCheckingTitle')}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('emailCheckingDesc')}
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              setBusyAction('signout');
              void signOut().finally(() => setBusyAction(null));
            }}
            className="inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('signOutSwitchBtn')}</span>
          </button>
        </div>
      </main>
    );
  }

  const handleRefresh = async () => {
    if (isBusy || actionLockRef.current) return;
    actionLockRef.current = true;
    setError('');
    setNotice('');
    clearVerificationEmailError();
    setBusyAction('refresh');
    try {
      const verified = await refreshAuthUser();
      if (!verified) {
        setError(t('emailNotVerifiedYetError'));
      }
    } catch (err) {
      console.error('[EmailVerificationGate] Refresh verification status failed:', err);
      setError(formatAuthError(err, lang));
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handleResend = async () => {
    if (isBusy || actionLockRef.current || cooldownSeconds > 0) return;
    actionLockRef.current = true;
    setError('');
    setNotice('');
    clearVerificationEmailError();
    setBusyAction('resend');
    try {
      await resendVerificationEmail();
      setNotice(
        firebaseUser.email
          ? t('emailResentNotice', { email: firebaseUser.email })
          : t('verificationResent')
      );
    } catch (err) {
      if (isTooManyRequestsAuthError(err)) {
        console.warn('[EmailVerificationGate] Resend verification rate-limited (auth/too-many-requests)');
      } else {
        console.error('[EmailVerificationGate] Resend verification email failed:', err);
      }
      setError(formatAuthError(err, lang));
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handleApplyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || actionLockRef.current) return;
    const trimmed = codeInput.trim();
    if (!trimmed) {
      setError(t('emailPasteLinkOrCodeError'));
      return;
    }
    actionLockRef.current = true;
    setError('');
    setNotice('');
    clearVerificationEmailError();
    setBusyAction('code');
    try {
      const verified = await applyVerificationCodeOrLink(trimmed);
      if (!verified) {
        setError(t('emailNotVerifiedCodeError'));
      }
    } catch (err) {
      setError(formatAuthError(err, lang));
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handlePasteCode = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setCodeInput(text.trim());
      }
    } catch {
      setError(t('emailLongPressPasteHint'));
    }
  };

  const handleGoogleVerify = async () => {
    if (isBusy || actionLockRef.current) return;
    actionLockRef.current = true;
    setError('');
    setNotice('');
    setBusyAction('google');
    try {
      await signInWithGoogle(true);
    } catch (err) {
      setError(formatAuthError(err, lang));
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    if (busyAction) return;
    setError('');
    setNotice('');
    setBusyAction('signout');
    try {
      await signOut();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <main
      data-testid="email-verification-gate"
      className="flex-1 w-full max-w-full min-w-0 overflow-x-hidden flex items-center justify-center px-4 py-10 sm:py-16 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] bg-slate-50"
    >
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-amber-200 bg-amber-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SilaLogo size={32} />
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                <MailCheck className="w-4 h-4 shrink-0" />
                <span>{t('emailVerifyTitle')}</span>
              </span>
              {firebaseUser.email && (
                <p dir="ltr" className="text-xs text-slate-700 font-mono-tabular truncate mt-0.5">
                  {firebaseUser.email}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs sm:text-sm text-amber-950 leading-relaxed space-y-1.5">
            <p className="font-semibold">
              {t('emailVerifyLockedTitle')}
            </p>
            <p className="text-xs text-amber-900">
              {t('verifyEmailNotice')}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <span>
              {t('emailVerifyBlockedDesc')}
            </span>
          </div>

          {displayedError && (
            <div className="space-y-2">
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed min-w-0 break-words">{displayedError}</span>
              </div>
              {isRateLimited && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 leading-relaxed space-y-1">
                  <p className="font-semibold text-slate-900">
                    {t('emailDelayedHeading')}
                  </p>
                  <ul className="list-disc ps-4 space-y-0.5">
                    <li>{t('emailDelayedSpamTip')}</li>
                    <li>{t('emailDelayedRateTip')}</li>
                    {!isNativeApp && (
                      <li>{t('emailDelayedGoogleTip')}</li>
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}

          {displayedNotice && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed min-w-0 break-words">{displayedNotice}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleRefresh()}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busyAction === 'refresh' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 shrink-0" />
              )}
              <span>{t('refreshVerificationBtn')}</span>
            </button>

            <button
              type="button"
              disabled={isBusy || cooldownSeconds > 0}
              aria-busy={isResending}
              onClick={() => void handleResend()}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-teal-300 bg-teal-50/60 hover:bg-teal-100/70 text-teal-900 text-xs sm:text-sm font-semibold cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isResending ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Send className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isResending
                  ? t('emailSendingBtn')
                  : cooldownSeconds > 0
                    ? t('emailResendInBtn', { cooldown: formattedCooldown })
                    : t('resendVerificationBtn')}
              </span>
            </button>
          </div>

          <div className="pt-1 border-t border-slate-100 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setShowCodeEntry((prev) => !prev);
                setError('');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>{t('emailHaveCodeBtn')}</span>
            </button>

            {showCodeEntry && (
              <form onSubmit={(e) => void handleApplyCode(e)} className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold text-slate-700">
                    {t('emailLinkOrCodeLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handlePasteCode()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>{t('pasteBtn')}</span>
                  </button>
                </div>
                <SafeInput
                  type="text"
                  value={codeInput}
                  onValueChange={setCodeInput}
                  placeholder="https://.../auth/action?mode=verifyEmail&oobCode=..."
                  className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-200 bg-white rounded-lg focus:outline-none focus:border-teal-700 font-mono-tabular"
                />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full min-h-[40px] py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {busyAction === 'code' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{t('emailConfirmCodeBtn')}</span>
                </button>
              </form>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5">
            {!isNativeApp && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleGoogleVerify()}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60"
              >
                {busyAction === 'google' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                ) : (
                  <GoogleGlyph />
                )}
                <span>{t('authGoogleBtn')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleSignOut()}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl border border-slate-300 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60"
            >
              {busyAction === 'signout' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogOut className="w-4 h-4 shrink-0" />
              )}
              <span>{t('signOutSwitchBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
