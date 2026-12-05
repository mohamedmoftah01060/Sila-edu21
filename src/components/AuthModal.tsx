import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MailCheck,
  X,
} from 'lucide-react';
import { extractAuthActionFromInput, useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatAuthError } from '../lib/authErrors';
import { isTooManyRequestsAuthError } from '../lib/emailVerification';
import { firebaseConfig } from '../lib/firebase';
import {
  checkUsernameAvailable,
  isValidUsernameFormat,
  normalizeUsername,
} from '../services/silaData';
import { LegalDocTab } from './LegalPoliciesModal';
import { SafeInput, flushFieldValue } from './SafeTextField';
import { SilaLogo } from './SilaLogo';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onOpenLegal: (tab: LegalDocTab) => void;
}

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

const REMEMBER_ME_KEY = 'sila_remember_me_enabled';
const REMEMBERED_IDENTIFIER_KEY = 'sila_remembered_identifier';

export function AuthModal({ open, onClose, onOpenLegal }: AuthModalProps) {
  const { lang, dir, t } = useLanguage();
  const isNativeApp = Capacitor.isNativePlatform();
  const {
    firebaseUser,
    authVerificationChecked,
    needsEmailVerification,
    authRedirectError,
    clearAuthRedirectError,
    pendingPasswordResetCode,
    clearPendingPasswordResetCode,
    verificationEmailSending,
    verificationCooldownUntil,
    resetCooldownUntil,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerificationEmail,
    resetPassword,
    verifyPasswordResetActionCode,
    completePasswordResetInApp,
    refreshAuthUser,
    signOut,
  } = useAuth();
  const [mode, setMode] = useState<'signin' | 'register' | 'forgot'>('signin');
  const [forgotStep, setForgotStep] = useState<'request' | 'confirm'>('request');
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REMEMBER_ME_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [identifier, setIdentifier] = useState<string>(() => {
    try {
      if (localStorage.getItem(REMEMBER_ME_KEY) === 'false') return '';
      return localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [resetSentMaskedEmail, setResetSentMaskedEmail] = useState('');
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [verifiedResetEmail, setVerifiedResetEmail] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreedLegal, setAgreedLegal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [verificationCooldownSeconds, setVerificationCooldownSeconds] = useState(0);
  const [resetCooldownSeconds, setResetCooldownSeconds] = useState(0);
  const actionLockRef = useRef(false);

  useEffect(() => {
    const syncRemaining = (until: number | null, setter: (val: number) => void) => {
      if (!until || until <= Date.now()) {
        setter(0);
        return false;
      }
      setter(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
      return true;
    };
    const needVerifyTimer = syncRemaining(verificationCooldownUntil, setVerificationCooldownSeconds);
    const needResetTimer = syncRemaining(resetCooldownUntil, setResetCooldownSeconds);
    if (!needVerifyTimer && !needResetTimer) return;
    const timer = window.setInterval(() => {
      syncRemaining(verificationCooldownUntil, setVerificationCooldownSeconds);
      syncRemaining(resetCooldownUntil, setResetCooldownSeconds);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [verificationCooldownUntil, resetCooldownUntil]);

  const formatCooldown = (secs: number) =>
    secs >= 60
      ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
      : `${secs} ${t('secondsShortUnit')}`;

  const forgotIdentifierRef = useRef<HTMLInputElement | null>(null);
  const resetCodeInputRef = useRef<HTMLInputElement | null>(null);
  const newResetPasswordRef = useRef<HTMLInputElement | null>(null);
  const confirmResetPasswordRef = useRef<HTMLInputElement | null>(null);
  const identifierRef = useRef<HTMLInputElement | null>(null);
  const fullNameRef = useRef<HTMLInputElement | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (authRedirectError) {
      setError(formatAuthError(authRedirectError, lang));
    }
  }, [authRedirectError, lang]);

  useEffect(() => {
    if (!pendingPasswordResetCode) return;
    setMode('forgot');
    setForgotStep('confirm');
    setResetCodeInput(pendingPasswordResetCode);
    setError('');
    setInfoMessage('');
    let cancelled = false;
    void verifyPasswordResetActionCode(pendingPasswordResetCode)
      .then((resolvedEmail) => {
        if (!cancelled) {
          setVerifiedResetEmail(resolvedEmail);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setVerifiedResetEmail('');
          setError(formatAuthError(err, lang));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pendingPasswordResetCode, verifyPasswordResetActionCode, lang]);

  const prevOpenRef = useRef(false);

  useEffect(() => {
    setPassword('');
    setConfirmPassword('');
    if (!firebaseUser) {
      setFullName('');
      setUsername('');
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    setPassword('');
    setConfirmPassword('');
    try {
      const enabled = localStorage.getItem(REMEMBER_ME_KEY) !== 'false';
      setRememberMe(enabled);
      setIdentifier(enabled ? localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) || '' : '');
    } catch {
      // Ignore storage restriction
    }
    if (!pendingPasswordResetCode && !authRedirectError) {
      setError('');
      setInfoMessage('');
    }
  }, [open, pendingPasswordResetCode, authRedirectError]);

  useEffect(() => {
    if (open && firebaseUser && authVerificationChecked && !loading && mode !== 'forgot') {
      onClose();
    }
  }, [open, firebaseUser, authVerificationChecked, loading, mode, onClose]);

  useEffect(() => {
    if (mode !== 'register') {
      setUsernameStatus('idle');
      return;
    }
    const clean = normalizeUsername(username);
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!isValidUsernameFormat(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    const timer = window.setTimeout(() => {
      void checkUsernameAvailable(clean)
        .then((ok) => {
          if (!cancelled) setUsernameStatus(ok ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus('idle');
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, mode]);

  if (!open) return null;

  const handleClose = () => {
    clearAuthRedirectError();
    clearPendingPasswordResetCode();
    setError('');
    setInfoMessage('');
    setMode('signin');
    setForgotStep('request');
    onClose();
  };

  const persistRememberPreference = (enabled: boolean, savedId?: string) => {
    try {
      localStorage.setItem(REMEMBER_ME_KEY, enabled ? 'true' : 'false');
      if (enabled && savedId) {
        localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, savedId);
      } else if (!enabled) {
        localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY);
      }
    } catch {
      // Ignore storage restriction
    }
  };

  const handleGoogle = async () => {
    if (loading) return;
    setError('');
    setInfoMessage('');
    clearAuthRedirectError();
    setLoading(true);
    try {
      persistRememberPreference(rememberMe);
      await signInWithGoogle(rememberMe);
      onClose();
    } catch (err) {
      setError(formatAuthError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setInfoMessage('');
    clearAuthRedirectError();

    const committedIdentifier = flushFieldValue(identifierRef, identifier);
    const committedFullName = flushFieldValue(fullNameRef, fullName).trim();
    const committedUsername = flushFieldValue(usernameRef, username);
    const committedEmail = flushFieldValue(emailRef, email);
    const committedPassword = flushFieldValue(passwordRef, password);
    const committedConfirmPassword = flushFieldValue(confirmPasswordRef, confirmPassword);

    setLoading(true);
    try {
      if (mode === 'register') {
        if (committedFullName && Array.from(committedFullName).length < 2) {
          setError(t('authDisplayNameMinError'));
          return;
        }
        const cleanUname = normalizeUsername(committedUsername);
        if (!isValidUsernameFormat(cleanUname)) {
          setError(t('usernameInvalid'));
          return;
        }
        if (usernameStatus === 'taken') {
          setError(t('usernameTaken'));
          return;
        }
        if (committedPassword !== committedConfirmPassword) {
          setError(t('passwordMismatch'));
          return;
        }
        if (!agreedLegal) {
          setError(t('agreeLegalDocs'));
          return;
        }
        const cleanEmail = committedEmail.trim();
        try {
          localStorage.setItem(
            'sila_pending_username',
            JSON.stringify({
              username: cleanUname,
              ...(committedFullName ? { fullName: committedFullName } : {}),
              email: cleanEmail.toLowerCase(),
            })
          );
        } catch {
          // Ignore storage restriction
        }
        persistRememberPreference(true, cleanEmail);
        await registerWithEmail(cleanEmail, committedPassword, {
          username: cleanUname,
          fullName: committedFullName || undefined,
          agreedLegal,
        });
        onClose();
      } else if (mode === 'signin') {
        const cleanIdentifier = committedIdentifier.trim();
        persistRememberPreference(rememberMe, cleanIdentifier);
        await signInWithEmail(cleanIdentifier, committedPassword, rememberMe);
        onClose();
      }
    } catch (err) {
      setError(formatAuthError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenForgotMode = () => {
    setError('');
    setInfoMessage('');
    clearAuthRedirectError();
    setForgotIdentifier(flushFieldValue(identifierRef, identifier).trim());
    setResetSentMaskedEmail('');
    setVerifiedResetEmail('');
    setResetCodeInput('');
    setNewResetPassword('');
    setConfirmResetPassword('');
    setForgotStep('request');
    setMode('forgot');
  };

  const handleRequestResetEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || actionLockRef.current || resetCooldownSeconds > 0) return;
    const cleanForgotId = flushFieldValue(forgotIdentifierRef, forgotIdentifier).trim();
    if (!cleanForgotId) {
      setError(t('authEnterEmailOrUsernameError'));
      return;
    }
    actionLockRef.current = true;
    setError('');
    setInfoMessage('');
    setLoading(true);
    try {
      const masked = await resetPassword(cleanForgotId);
      setResetSentMaskedEmail(masked);
      setForgotStep('confirm');
      setInfoMessage(t('authResetEmailSentDetailed', { email: masked }));
    } catch (err) {
      if (isTooManyRequestsAuthError(err)) {
        console.warn('[AuthModal] Password reset email request rate-limited (auth/too-many-requests)');
      } else {
        console.error('[AuthModal] Password reset email request failed:', err);
      }
      setError(formatAuthError(err, lang));
    } finally {
      actionLockRef.current = false;
      setLoading(false);
    }
  };

  const tryVerifyResetCode = async (rawValue: string) => {
    const { oobCode } = extractAuthActionFromInput(rawValue);
    if (!oobCode || oobCode.length < 8) {
      setVerifiedResetEmail('');
      return;
    }
    try {
      const accountEmail = await verifyPasswordResetActionCode(oobCode);
      setVerifiedResetEmail(accountEmail);
      setError('');
    } catch (err) {
      setVerifiedResetEmail('');
      setError(formatAuthError(err, lang));
    }
  };

  const handlePasteResetInput = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const trimmed = text.trim();
        setResetCodeInput(trimmed);
        await tryVerifyResetCode(trimmed);
      }
    } catch {
      setError(t('emailLongPressPasteHint'));
    }
  };

  const handleConfirmResetInApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setInfoMessage('');

    const committedResetInput = flushFieldValue(resetCodeInputRef, resetCodeInput).trim();
    const committedNewPassword = flushFieldValue(newResetPasswordRef, newResetPassword);
    const committedConfirmResetPassword = flushFieldValue(
      confirmResetPasswordRef,
      confirmResetPassword
    );

    const { oobCode } = extractAuthActionFromInput(committedResetInput);
    if (!oobCode) {
      setError(t('authPasteResetCodeError'));
      return;
    }
    if (committedNewPassword.length < 6) {
      setError(t('authNewPasswordMinLengthError'));
      return;
    }
    if (committedNewPassword !== committedConfirmResetPassword) {
      setError(t('passwordMismatch'));
      return;
    }

    setLoading(true);
    try {
      const res = await completePasswordResetInApp(oobCode, committedNewPassword);
      setInfoMessage(
        res.emailVerified
          ? t('authPasswordUpdatedSuccess')
          : t('authPasswordUpdatedVerifyNotice')
      );
      setTimeout(() => {
        onClose();
      }, 450);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.includes('auth/post-reset-signin-failed')) {
        if (verifiedResetEmail) {
          setIdentifier(verifiedResetEmail);
        }
        setMode('signin');
        setForgotStep('request');
        setInfoMessage(formatAuthError(err, lang));
      } else {
        setError(formatAuthError(err, lang));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 sm:p-5 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))] overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92dvh] overflow-y-auto min-w-0 shadow-xl">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SilaLogo size={30} />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {mode === 'forgot' ? t('authResetModalTitle') : t('authTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
            aria-label={t('closeBtn')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'forgot' ? (
          <div className="space-y-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                clearPendingPasswordResetCode();
                setError('');
                setInfoMessage('');
                setMode('signin');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
              <span>{t('authBackToSignInBtn')}</span>
            </button>

            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-xs font-semibold gap-1">
              <button
                type="button"
                onClick={() => {
                  setForgotStep('request');
                  setError('');
                }}
                className={`min-h-[38px] py-2 rounded-lg cursor-pointer transition-colors ${
                  forgotStep === 'request' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('authForgotStep1Btn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setForgotStep('confirm');
                  setError('');
                }}
                className={`min-h-[38px] py-2 rounded-lg cursor-pointer transition-colors ${
                  forgotStep === 'confirm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('authForgotStep2Btn')}
              </button>
            </div>

            {forgotStep === 'request' ? (
              <form onSubmit={(e) => void handleRequestResetEmail(e)} className="space-y-4 min-w-0">
                <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3">
                  {t('authForgotRequestDesc')}
                </p>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    {t('authIdentifierLabel')}
                  </label>
                  <SafeInput
                    ref={forgotIdentifierRef}
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={forgotIdentifier}
                    onValueChange={setForgotIdentifier}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                    placeholder={t('authIdentifierPlaceholder')}
                  />
                </div>

                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed min-w-0 break-words">{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || resetCooldownSeconds > 0}
                  aria-busy={loading}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {loading
                      ? t('sendingBusyLabel')
                      : resetCooldownSeconds > 0
                        ? t('authRetryInCooldownBtn', {
                            time: formatCooldown(resetCooldownSeconds),
                          })
                        : t('authSendRecoveryEmailBtn')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setForgotStep('confirm');
                  }}
                  className="w-full text-center text-xs font-semibold text-teal-700 hover:underline py-1 cursor-pointer"
                >
                  {t('authAlreadyHaveResetCodeBtn')}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleConfirmResetInApp(e)} className="space-y-4 min-w-0">
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-950 space-y-1.5 leading-relaxed">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <KeyRound className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>{t('authCompleteResetTitle')}</span>
                  </div>
                  <p>
                    {resetSentMaskedEmail
                      ? t('authCompleteResetSentHint', { email: resetSentMaskedEmail })
                      : t('authCompleteResetDefaultHint')}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-slate-700">
                      {t('authResetLinkOrCodeLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={() => void handlePasteResetInput()}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>{t('authPasteFromClipboardBtn')}</span>
                    </button>
                  </div>
                  <SafeInput
                    ref={resetCodeInputRef}
                    type="text"
                    required
                    value={resetCodeInput}
                    onValueChange={(val) => {
                      setResetCodeInput(val);
                      if (/oobCode(?:=|%3D)/i.test(val)) {
                        void tryVerifyResetCode(val);
                      }
                    }}
                    onBlur={(e) => {
                      const val = e.currentTarget.value.trim();
                      if (val) {
                        void tryVerifyResetCode(val);
                      }
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 font-mono-tabular"
                    placeholder={`https://${firebaseConfig.authDomain}/__/auth/action?...`}
                  />
                  {verifiedResetEmail && (
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {t('authVerifiedAccountLabel', { email: verifiedResetEmail })}
                      </span>
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    {t('authNewPasswordLabel')}
                  </label>
                  <div className="relative">
                    <SafeInput
                      ref={newResetPasswordRef}
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newResetPassword}
                      onValueChange={setNewResetPassword}
                      className="w-full min-h-[44px] px-3 pe-10 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 end-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPassword ? t('hideCodeBtn') : t('showCodeBtn')}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    {t('authConfirmPasswordLabel')}
                  </label>
                  <SafeInput
                    ref={confirmResetPasswordRef}
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmResetPassword}
                    onValueChange={setConfirmResetPassword}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                    placeholder="••••••••"
                  />
                </div>

                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed min-w-0 break-words">{error}</span>
                  </div>
                )}

                {infoMessage && (
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed min-w-0">{infoMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('authSaveNewPasswordSignInBtn')}</span>
                </button>
              </form>
            )}
          </div>
        ) : (
          <>
            {/* Unified Google Sign-In across Sign-In & Registration */}
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogle()}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2.5 shadow-2xs"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin text-teal-700" /> : <GoogleGlyph />}
                <span>{t('authGoogleBtn')}</span>
              </button>

              {isNativeApp && (
                <p className="text-[11px] text-slate-500 text-center leading-relaxed px-1">
                  {t('authNativeLoginHint')}
                </p>
              )}
            </div>

            <div className="relative flex items-center justify-center">
              <span className="border-t border-slate-200 w-full" />
              <span className="bg-white px-3 text-xs text-slate-400 whitespace-nowrap">
                {t('authOrEmail')}
              </span>
              <span className="border-t border-slate-200 w-full" />
            </div>

            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-xs font-semibold gap-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setInfoMessage('');
                  clearAuthRedirectError();
                }}
                className={`min-h-[38px] py-2 rounded-lg cursor-pointer transition-colors ${
                  mode === 'signin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('authSignInBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setInfoMessage('');
                  clearAuthRedirectError();
                }}
                className={`min-h-[38px] py-2 rounded-lg cursor-pointer transition-colors ${
                  mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('authCreateBtn')}
              </button>
            </div>

            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-4 min-w-0">
          {mode === 'signin' ? (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('authIdentifierLabel')}
              </label>
              <SafeInput
                ref={identifierRef}
                type="text"
                required
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={identifier}
                onValueChange={setIdentifier}
                className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                placeholder={t('authIdentifierPlaceholder')}
              />
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('authFullNameLabel')}
                </label>
                <SafeInput
                  ref={fullNameRef}
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onValueChange={setFullName}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  placeholder={t('authFullNameExamplePlaceholder')}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('authUsernameLabel')}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 start-3 flex items-center text-xs text-slate-400 select-none">
                    @
                  </span>
                  <SafeInput
                    ref={usernameRef}
                    type="text"
                    required
                    minLength={3}
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onValueChange={setUsername}
                    className="w-full min-h-[44px] ps-7 pe-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 font-mono-tabular"
                    placeholder={t('authUsernamePlaceholder')}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                  <span className="text-slate-500">{t('usernameHint')}</span>
                  {usernameStatus === 'checking' && (
                    <span className="text-slate-500 font-medium">
                      {t('settingsCheckingUsername')}
                    </span>
                  )}
                  {usernameStatus === 'available' && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-3 h-3" />
                      {t('usernameAvailable')}
                    </span>
                  )}
                  {usernameStatus === 'taken' && (
                    <span className="text-red-600 font-semibold">{t('usernameTaken')}</span>
                  )}
                  {usernameStatus === 'invalid' && (
                    <span className="text-amber-700 font-semibold">{t('usernameInvalid')}</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('authEmailLabel')}
                </label>
                <SafeInput
                  ref={emailRef}
                  type="email"
                  required
                  autoCapitalize="none"
                  value={email}
                  onValueChange={setEmail}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  placeholder="name@example.com"
                />
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">
                {t('authPasswordLabel')}
              </label>
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={handleOpenForgotMode}
                  className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  {t('forgotPasswordBtn')}
                </button>
              )}
            </div>
            <div className="relative">
              <SafeInput
                ref={passwordRef}
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onValueChange={setPassword}
                className="w-full min-h-[44px] px-3 pe-10 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 end-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label={showPassword ? t('hideCodeBtn') : t('showCodeBtn')}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'signin' && (
            <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-700 cursor-pointer hover:bg-slate-100/70 transition-colors">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => {
                  const next = e.target.checked;
                  setRememberMe(next);
                  persistRememberPreference(next, next ? identifier.trim() : undefined);
                }}
                className="mt-0.5 w-4 h-4 accent-teal-700 shrink-0 cursor-pointer"
              />
              <span className="leading-snug min-w-0">
                <span className="font-semibold text-slate-900 block">{t('rememberMeLabel')}</span>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  {t('rememberMeHint')}
                </span>
              </span>
            </label>
          )}

          {mode === 'register' && (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('authConfirmPasswordLabel')}
                </label>
                <SafeInput
                  ref={confirmPasswordRef}
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onValueChange={setConfirmPassword}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  placeholder="••••••••"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={agreedLegal}
                  onChange={(e) => setAgreedLegal(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-teal-700 shrink-0"
                />
                <span className="leading-relaxed min-w-0">
                  {t('agreeLegalDocs')}{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLegal('terms');
                    }}
                    className="text-teal-700 font-semibold hover:underline cursor-pointer"
                  >
                    {t('termsOfServiceTitle')}
                  </button>
                  {' · '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLegal('privacy');
                    }}
                    className="text-teal-700 font-semibold hover:underline cursor-pointer"
                  >
                    {t('privacyPolicyTitle')}
                  </button>
                  {' · '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLegal('disclaimer');
                    }}
                    className="text-teal-700 font-semibold hover:underline cursor-pointer"
                  >
                    {t('legalDisclaimerTitle')}
                  </button>
                </span>
              </label>
            </>
          )}

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed min-w-0 break-words">{error}</span>
            </div>
          )}

          {infoMessage && (
            <div className="space-y-2.5 p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900">
              <div className="flex items-start gap-2">
                <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed min-w-0">{infoMessage}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={async () => {
                    setError('');
                    setLoading(true);
                    try {
                      const ok = await refreshAuthUser();
                      if (ok) {
                        onClose();
                      } else {
                        setError(t('emailNotVerifiedYetError'));
                      }
                    } catch (err) {
                      setError(formatAuthError(err, lang));
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="px-3 py-2 rounded-lg bg-teal-700 text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {t('refreshVerificationBtn')}
                </button>
                {firebaseUser && needsEmailVerification && (
                  <>
                    <button
                      type="button"
                      disabled={loading || verificationEmailSending || verificationCooldownSeconds > 0}
                      aria-busy={loading || verificationEmailSending}
                      onClick={async () => {
                        if (loading || verificationEmailSending || actionLockRef.current || verificationCooldownSeconds > 0) return;
                        actionLockRef.current = true;
                        setError('');
                        setLoading(true);
                        try {
                          await resendVerificationEmail();
                          setInfoMessage(t('verificationResent'));
                        } catch (err) {
                          if (isTooManyRequestsAuthError(err)) {
                            console.warn('[AuthModal] Verification email resend rate-limited (auth/too-many-requests)');
                          } else {
                            console.error('[AuthModal] Verification email resend failed:', err);
                          }
                          setError(formatAuthError(err, lang));
                        } finally {
                          actionLockRef.current = false;
                          setLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-teal-300 bg-white text-teal-900 font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {(loading || verificationEmailSending) && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                      <span>
                        {loading || verificationEmailSending
                          ? t('sendingBusyLabel')
                          : verificationCooldownSeconds > 0
                            ? t('authResendInCooldownBtn', {
                                time: formatCooldown(verificationCooldownSeconds),
                              })
                            : t('resendVerificationBtn')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={async () => {
                        setError('');
                        setInfoMessage('');
                        await signOut();
                      }}
                      className="px-2.5 py-2 rounded-lg text-slate-700 hover:underline font-medium cursor-pointer"
                    >
                      {t('signOutSwitchBtn')}
                    </button>
                  </>
                )}
                {!isNativeApp && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleGoogle()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-teal-300 bg-white text-teal-900 font-semibold cursor-pointer"
                  >
                    <GoogleGlyph />
                    <span>{t('authGoogleBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{mode === 'signin' ? t('authSignInBtn') : t('authCreateBtn')}</span>
          </button>
        </form>
          </>
        )}
      </div>
    </div>
  );
}
