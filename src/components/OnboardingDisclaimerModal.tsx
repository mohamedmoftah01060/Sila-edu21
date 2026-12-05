import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, LogOut, RefreshCw, Scale, ShieldAlert } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  checkUsernameAvailable,
  generateRecoveryCode,
  isValidUsernameFormat,
  normalizeUsername,
} from '../services/silaData';
import { UserGender, UserRole } from '../types/sila';
import { LegalDocTab } from './LegalPoliciesModal';
import { SafeInput, flushFieldValue } from './SafeTextField';

interface OnboardingDisclaimerModalProps {
  onOpenLegal: (tab: LegalDocTab) => void;
}

export function OnboardingDisclaimerModal({ onOpenLegal }: OnboardingDisclaimerModalProps) {
  const { lang, t } = useLanguage();
  const { firebaseUser, isEmailVerified, needsOnboarding, completeOnboarding, signOut } = useAuth();

  const [role, setRole] = useState<Exclude<UserRole, 'super_admin'>>('student');
  const [gender, setGender] = useState<UserGender>('prefer_not_to_say');
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [recoveryCode, setRecoveryCode] = useState(() => generateRecoveryCode());
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Egypt');
  const [city, setCity] = useState('Cairo');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'
  );
  const [agreedDisclaimer, setAgreedDisclaimer] = useState(false);
  const [agreedLegal, setAgreedLegal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const prefilledUidRef = useRef<string | null>(null);
  const fullNameRef = useRef<HTMLInputElement | null>(null);
  const phoneRef = useRef<HTMLInputElement | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const recoveryCodeRef = useRef<HTMLInputElement | null>(null);
  const countryRef = useRef<HTMLInputElement | null>(null);
  const cityRef = useRef<HTMLInputElement | null>(null);
  const timezoneRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!firebaseUser || !isEmailVerified) {
      prefilledUidRef.current = null;
      setRole('student');
      setGender('prefer_not_to_say');
      setFullName('');
      setUsername('');
      setUsernameStatus('idle');
      setRecoveryCode(generateRecoveryCode());
      setPhone('');
      setAgreedDisclaimer(false);
      setAgreedLegal(false);
      setError('');
      return;
    }
    if (prefilledUidRef.current === firebaseUser.uid) return;
    prefilledUidRef.current = firebaseUser.uid;
    setRole('student');
    setGender('prefer_not_to_say');
    setFullName(firebaseUser.displayName || '');
    setUsername('');
    setUsernameStatus('idle');
    setRecoveryCode(generateRecoveryCode());
    setPhone('');
    setAgreedDisclaimer(false);
    setAgreedLegal(false);
    setError('');

    const currentEmail = (firebaseUser.email || '').trim().toLowerCase();
    try {
      const rawPending = localStorage.getItem('sila_pending_username');
      if (rawPending) {
        let matchedUsername = '';
        let matchedFullName = '';
        if (rawPending.trim().startsWith('{')) {
          const parsed = JSON.parse(rawPending) as {
            username?: unknown;
            fullName?: unknown;
            email?: unknown;
          };
          const pendingEmail = typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase() : '';
          const pendingUname = typeof parsed.username === 'string' ? normalizeUsername(parsed.username) : '';
          const pendingFull = typeof parsed.fullName === 'string' ? parsed.fullName.trim() : '';
          if (pendingEmail && currentEmail && pendingEmail === currentEmail) {
            if (isValidUsernameFormat(pendingUname)) {
              matchedUsername = pendingUname;
            }
            if (Array.from(pendingFull).length >= 2) {
              matchedFullName = pendingFull;
            }
          }
        }
        if (matchedFullName && !firebaseUser.displayName) {
          setFullName(matchedFullName);
        }
        if (matchedUsername) {
          setUsername(matchedUsername);
          return;
        }
        localStorage.removeItem('sila_pending_username');
      }
    } catch {
      // Ignore storage error
    }
    if (firebaseUser.email) {
      const emailPrefix = firebaseUser.email
        .split('@')[0]
        .toLowerCase()
        .replace(/[^a-z0-9._]/g, '_')
        .slice(0, 20);
      if (isValidUsernameFormat(emailPrefix)) {
        setUsername(emailPrefix);
      }
    }
  }, [firebaseUser, isEmailVerified]);

  useEffect(() => {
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
    const timer = setTimeout(() => {
      void checkUsernameAvailable(clean, firebaseUser?.uid)
        .then((ok) => {
          if (!cancelled) setUsernameStatus(ok ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus('idle');
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, firebaseUser?.uid]);

  if (!needsOnboarding) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !agreedDisclaimer || !agreedLegal) return;

    const committedFullName = flushFieldValue(fullNameRef, fullName).trim();
    const committedPhone = flushFieldValue(phoneRef, phone).trim();
    const committedUsername = flushFieldValue(usernameRef, username).trim();
    const committedRecoveryCode = flushFieldValue(recoveryCodeRef, recoveryCode).trim();
    const committedCountry = flushFieldValue(countryRef, country).trim();
    const committedCity = flushFieldValue(cityRef, city).trim();
    const committedTimezone = flushFieldValue(timezoneRef, timezone).trim();

    setError('');
    setSubmitting(true);
    try {
      await completeOnboarding({
        role,
        full_name: committedFullName,
        username: committedUsername,
        recovery_code: committedRecoveryCode,
        phone: committedPhone,
        country: committedCountry,
        city: committedCity,
        timezone: committedTimezone,
        gender,
        terms_accepted: agreedLegal,
        privacy_accepted: agreedLegal,
      });
      try {
        localStorage.removeItem('sila_pending_username');
      } catch {
        // Ignore
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('This username is already taken')) {
        setError(t('usernameTaken'));
      } else if (rawMsg.includes('Username must be 3–30')) {
        setError(t('usernameInvalid'));
      } else {
        setError(formatFirestoreUiError(err, lang) || t('unableSaveProfile'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const roles: Exclude<UserRole, 'super_admin'>[] = ['student', 'parent', 'instructor', 'academy'];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-5 sm:p-8 space-y-6 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
          <div className="flex items-start gap-3 min-w-0">
            <Scale className="w-6 h-6 text-teal-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">{t('disclaimerTitle')}</h2>
              <p className="text-xs text-slate-500 mt-1 break-all">{firebaseUser?.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('signOutSwitchBtn')}</span>
          </button>
        </div>

        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-950 leading-relaxed flex gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <p>{t('disclaimerBody')}</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              {t('authRoleLabel')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {roles.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    role === r
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {t(`role_${r}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('authFullNameLabel')}
              </label>
              <SafeInput
                ref={fullNameRef}
                type="text"
                required
                minLength={2}
                value={fullName}
                onValueChange={setFullName}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
              <p className="text-[11px] text-slate-500">
                {t('publicDisplayNameHint')}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('authPhoneLabel')}
              </label>
              <SafeInput
                ref={phoneRef}
                type="tel"
                required
                value={phone}
                onValueChange={setPhone}
                placeholder="+20 100 000 0000"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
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
                  placeholder={t('authUsernamePlaceholder')}
                  className="w-full ps-7 pe-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 font-mono-tabular"
                />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">{t('usernameHint')}</span>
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
              <label className="block text-xs font-medium text-slate-700 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                <span>{t('recoveryCodeLabel')}</span>
              </label>
              <div className="flex gap-2 min-w-0">
                <SafeInput
                  ref={recoveryCodeRef}
                  type="text"
                  required
                  minLength={4}
                  value={recoveryCode}
                  onValueChange={setRecoveryCode}
                  className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setRecoveryCode(generateRecoveryCode())}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                  title={t('regenerateCodeBtn')}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('regenerateCodeBtn')}</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">{t('recoveryCodeHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('authCountryLabel')}
              </label>
              <SafeInput
                ref={countryRef}
                type="text"
                required
                value={country}
                onValueChange={setCountry}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('authCityLabel')}
              </label>
              <SafeInput
                ref={cityRef}
                type="text"
                required
                value={city}
                onValueChange={setCity}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('authTimezoneLabel')}
              </label>
              <SafeInput
                ref={timezoneRef}
                type="text"
                required
                value={timezone}
                onValueChange={setTimezone}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('genderLabel')}
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as UserGender)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-700"
              >
                <option value="male">{t('genderMale')}</option>
                <option value="female">{t('genderFemale')}</option>
                <option value="prefer_not_to_say">{t('genderPreferNot')}</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={agreedDisclaimer}
                onChange={(e) => setAgreedDisclaimer(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-teal-700 shrink-0"
              />
              <span className="text-xs font-medium text-slate-800">{t('disclaimerAgree')}</span>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={agreedLegal}
                onChange={(e) => setAgreedLegal(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-teal-700 shrink-0"
              />
              <span className="text-xs font-medium text-slate-800 leading-relaxed">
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
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={!agreedDisclaimer || !agreedLegal || submitting || usernameStatus === 'taken'}
            className="w-full py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {t('completeRegistration')}
          </button>
        </form>
      </div>
    </div>
  );
}
