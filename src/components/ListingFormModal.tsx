import React, { useEffect, useRef, useState } from 'react';
import { BellRing, CheckCircle2, Languages, Lock, Plus, Settings, ShieldCheck, X } from 'lucide-react';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { getUserFreeListingQuota, resolvePaidListingDuration } from '../lib/listingQuotas';
import {
  getNotificationSystemStatus,
  NotificationSystemStatus,
  openDeviceNotificationSettings,
  requestFullNotificationAccess,
} from '../lib/notificationsBridge';
import {
  ALL_WORLD_LANGUAGES,
  formatTeachingLanguageLabel,
  normalizeTeachingLanguageKey,
  TEACHING_LANGUAGE_OPTIONS,
} from '../lib/teachingLanguages';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getFeatureDisabledMessage,
  getSafeRemoteNumber,
  isFeatureEnabled,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import {
  createEmptyDraftPaymentGroup,
  DraftPaymentReceivingGroup,
  formatPaymentReceivingGroupsError,
  toDraftPaymentReceivingGroups,
  validatePaymentReceivingGroups,
} from '../lib/paymentMethodsByCountry';
import {
  formatListingPricingError,
  getCurrencyOptionLabel,
  isPresetCurrency,
  isProviderRole,
  MAX_LISTING_PRICE_SANITY,
  normalizeCurrencyCode,
  PROVIDER_CURRENCY_OPTIONS,
  validateListingPricing,
} from '../lib/pricing';
import {
  FLEXIBLE_SCHEDULE_KEY,
  formatScheduleDaysForInput,
  parseScheduleDaysInput,
} from '../lib/weekdays';
import { createListing, updateListing } from '../services/silaData';
import {
  Listing,
  ListingSector,
  ListingType,
  PlatformFeatureFlagsConfig,
  PricingModel,
  RemoteVariablesConfig,
  SessionFormat,
  SubscriptionSettings,
} from '../types/sila';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';
import { PaymentReceivingGroupsEditor } from './PaymentReceivingGroupsEditor';

interface ListingFormModalProps {
  open: boolean;
  editingListing?: Listing | null;
  subscriptionSettings: SubscriptionSettings;
  featureFlags?: PlatformFeatureFlagsConfig;
  remoteVariables?: RemoteVariablesConfig;
  rolloutContext?: {
    uid?: string | null;
    deviceId?: string | null;
  };
  activeOwnListingsCount?: number;
  onClose: () => void;
  onSaved?: (mode: 'create' | 'edit') => void;
  onGoToSubscription?: () => void;
}

export function ListingFormModal({
  open,
  editingListing = null,
  subscriptionSettings,
  featureFlags,
  remoteVariables,
  rolloutContext,
  activeOwnListingsCount,
  onClose,
  onSaved,
  onGoToSubscription,
}: ListingFormModalProps) {
  const { lang, t } = useLanguage();
  const { firebaseUser, isEmailVerified, profile, effectiveRole, isSuperAdmin } = useAuth();
  const isEditing = Boolean(editingListing);

  const [listingType, setListingType] = useState<ListingType>('offer');
  const [sector, setSector] = useState<ListingSector>('academic');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sessionFormat, setSessionFormat] = useState<SessionFormat>('1_on_1');
  const [pricingModel, setPricingModel] = useState<PricingModel>('per_session');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('EGP');
  const [useCustomCurrency, setUseCustomCurrency] = useState(false);
  const [maxCapacity, setMaxCapacity] = useState('1');
  const [totalDuration, setTotalDuration] = useState('');
  const [scheduleDaysInput, setScheduleDaysInput] = useState('');
  const [teachingLanguages, setTeachingLanguages] = useState<string[]>(['en']);
  const [customLanguageInput, setCustomLanguageInput] = useState('');
  const [paymentReceivingGroups, setPaymentReceivingGroups] = useState<
    DraftPaymentReceivingGroup[]
  >([]);
  const [publishBillingChoice, setPublishBillingChoice] = useState<'paid' | 'free'>('free');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notifStatus, setNotifStatus] = useState<NotificationSystemStatus | null>(null);
  const [notifBusy, setNotifBusy] = useState(false);
  const [autoEnablePhoneAlerts, setAutoEnablePhoneAlerts] = useState(true);

  const [restoredDraftNotice, setRestoredDraftNotice] = useState(false);

  const initKeyRef = useRef<string | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const customLanguageRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const currencyRef = useRef<HTMLInputElement>(null);
  const maxCapacityRef = useRef<HTMLInputElement>(null);
  const totalDurationRef = useRef<HTMLInputElement>(null);
  const scheduleDaysRef = useRef<HTMLInputElement>(null);
  const paymentGroupsFlushRef = useRef<(() => DraftPaymentReceivingGroup[]) | null>(null);

  const draftStorageKey = profile?.uid ? `sila_listing_draft_v1_${profile.uid}` : '';

  const clearSavedDraft = () => {
    if (!draftStorageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors
    }
    setRestoredDraftNotice(false);
  };

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null;
      return;
    }
    let active = true;
    void getNotificationSystemStatus().then((st) => {
      if (active) setNotifStatus(st);
    });
    setFormError('');
    setCustomLanguageInput('');
    setPublishBillingChoice('free');
    setAutoEnablePhoneAlerts(true);
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const nextKey = editingListing ? `edit:${editingListing.id}` : `new:${effectiveRole}`;
    if (initKeyRef.current === nextKey) return;
    initKeyRef.current = nextKey;

    if (editingListing) {
      setRestoredDraftNotice(false);
      setListingType(editingListing.listing_type);
      setSector(editingListing.sector);
      setTitle(editingListing.title);
      setDescription(editingListing.description);
      setSessionFormat(editingListing.session_format);
      setPricingModel(editingListing.pricing_model);
      setPrice(String(editingListing.price));
      const editCurr = normalizeCurrencyCode(editingListing.currency) || 'EGP';
      setCurrency(editCurr);
      setUseCustomCurrency(!isPresetCurrency(editCurr));
      setMaxCapacity(String(editingListing.max_capacity || 1));
      setTotalDuration(editingListing.total_duration || t('defaultCourseDuration'));
      setScheduleDaysInput(
        editingListing.schedule_days.length > 0
          ? formatScheduleDaysForInput(editingListing.schedule_days, lang)
          : formatScheduleDaysForInput([FLEXIBLE_SCHEDULE_KEY], lang)
      );
      setTeachingLanguages(
        editingListing.teaching_languages && editingListing.teaching_languages.length > 0
          ? editingListing.teaching_languages.map((l) => normalizeTeachingLanguageKey(l) || l)
          : []
      );
      setPaymentReceivingGroups(
        toDraftPaymentReceivingGroups(editingListing.payment_receiving_groups)
      );
    } else {
      let loadedDraft = false;
      if (draftStorageKey && typeof window !== 'undefined') {
        try {
          const raw = window.localStorage.getItem(draftStorageKey);
          if (raw) {
            const d = JSON.parse(raw) as Partial<{
              listingType: ListingType;
              sector: ListingSector;
              title: string;
              description: string;
              sessionFormat: SessionFormat;
              pricingModel: PricingModel;
              price: string;
              currency: string;
              maxCapacity: string;
              totalDuration: string;
              scheduleDaysInput: string;
              teachingLanguages: string[];
              paymentReceivingGroups: DraftPaymentReceivingGroup[];
            }>;
            const hasDraftPaymentGroups =
              Array.isArray(d.paymentReceivingGroups) &&
              d.paymentReceivingGroups.some(
                (g) =>
                  Boolean(g?.country?.trim()) ||
                  (Array.isArray(g?.methods) && g.methods.length > 0) ||
                  Boolean(g?.pendingMethod?.trim())
              );
            if ((d.title && d.title.trim()) || (d.description && d.description.trim()) || hasDraftPaymentGroups) {
              const canOffer = isProviderRole(profile?.role);
              setListingType(canOffer ? 'offer' : 'request');
              setSector(
                d.sector === 'vocational' || d.sector === 'soft_skills' ? d.sector : 'academic'
              );
              setTitle(d.title || '');
              setDescription(d.description || '');
              setSessionFormat(d.sessionFormat === 'group' ? 'group' : '1_on_1');
              setPricingModel(
                d.pricingModel === 'monthly' ||
                  d.pricingModel === 'full_course' ||
                  d.pricingModel === 'negotiable'
                  ? d.pricingModel
                  : 'per_session'
              );
              setPrice(d.price !== undefined && d.price !== '350' ? String(d.price) : '');
              const draftCurr = normalizeCurrencyCode(d.currency) || 'EGP';
              setCurrency(draftCurr);
              setUseCustomCurrency(!isPresetCurrency(draftCurr));
              setMaxCapacity(d.maxCapacity || '1');
              setTotalDuration(d.totalDuration || t('defaultCourseDuration'));
              setScheduleDaysInput(
                d.scheduleDaysInput || formatScheduleDaysForInput(['Sun', 'Tue', 'Thu'], lang)
              );
              setTeachingLanguages(
                Array.isArray(d.teachingLanguages) && d.teachingLanguages.length > 0
                  ? d.teachingLanguages
                  : [normalizeTeachingLanguageKey(lang) || 'en']
              );
              setPaymentReceivingGroups(
                Array.isArray(d.paymentReceivingGroups) && d.paymentReceivingGroups.length > 0
                  ? d.paymentReceivingGroups.map((g, idx) => ({
                      id: typeof g.id === 'string' && g.id ? g.id : `prg_draft_${idx}`,
                      country: typeof g.country === 'string' ? g.country : '',
                      methods: Array.isArray(g.methods) ? g.methods.map(String) : [],
                      pendingMethod: typeof g.pendingMethod === 'string' ? g.pendingMethod : '',
                    }))
                  : canOffer
                  ? [createEmptyDraftPaymentGroup()]
                  : []
              );
              setRestoredDraftNotice(true);
              loadedDraft = true;
            }
          }
        } catch {
          // Ignore invalid draft JSON
        }
      }

      if (!loadedDraft) {
        const canOffer = isProviderRole(profile?.role);
        setRestoredDraftNotice(false);
        setListingType(canOffer ? 'offer' : 'request');
        setSector('academic');
        setTitle('');
        setDescription('');
        setSessionFormat('1_on_1');
        setPricingModel('per_session');
        setPrice('');
        setCurrency('EGP');
        setUseCustomCurrency(false);
        setMaxCapacity('1');
        setTotalDuration(t('defaultCourseDuration'));
        setScheduleDaysInput(formatScheduleDaysForInput(['Sun', 'Tue', 'Thu'], lang));
        setTeachingLanguages([normalizeTeachingLanguageKey(lang) || 'en']);
        setPaymentReceivingGroups(canOffer ? [createEmptyDraftPaymentGroup()] : []);
      }
    }
  }, [open, editingListing, effectiveRole, profile?.role, lang, draftStorageKey, t]);

  // Auto-save unsaved new listing draft every 400ms
  useEffect(() => {
    if (!open || isEditing || !draftStorageKey || typeof window === 'undefined') return;
    const hasPaymentDraft = paymentReceivingGroups.some(
      (g) => g.country.trim().length > 0 || g.methods.length > 0 || g.pendingMethod.trim().length > 0
    );
    const hasContent =
      title.trim().length > 0 || description.trim().length > 0 || hasPaymentDraft;
    const timer = window.setTimeout(() => {
      try {
        if (!hasContent) return;
        window.localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            listingType,
            sector,
            title,
            description,
            sessionFormat,
            pricingModel,
            price,
            currency,
            maxCapacity,
            totalDuration,
            scheduleDaysInput,
            teachingLanguages,
            paymentReceivingGroups,
            updatedAt: new Date().toISOString(),
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    open,
    isEditing,
    draftStorageKey,
    listingType,
    sector,
    title,
    description,
    sessionFormat,
    pricingModel,
    price,
    currency,
    maxCapacity,
    totalDuration,
    scheduleDaysInput,
    teachingLanguages,
    paymentReceivingGroups,
  ]);

  if (!open || !profile || !firebaseUser || !isEmailVerified) return null;

  const hasActiveListingCredit =
    (profile.subscription_status === 'active' &&
      (profile.subscription_plan === 'annual' ||
        profile.listing_credits === undefined ||
        profile.listing_credits >= 1)) ||
    (profile.listing_credits !== undefined && profile.listing_credits >= 1);

  const freeQuota = getUserFreeListingQuota(profile, subscriptionSettings);
  const paidDuration = resolvePaidListingDuration(
    subscriptionSettings,
    profile.subscription_plan
  );

  const safeFlags = featureFlags ?? DEFAULT_FEATURE_FLAGS_CONFIG;
  const safeRemoteVars = remoteVariables ?? DEFAULT_REMOTE_VARIABLES_CONFIG;
  const effectiveRolloutCtx = rolloutContext ?? { uid: profile.uid };
  const canCreateByFlag = isFeatureEnabled(
    safeFlags,
    'marketplace_create_listing',
    effectiveRolloutCtx
  );
  const createFlagDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'marketplace_create_listing',
    lang
  );
  const maxActiveListingsLimit = getSafeRemoteNumber(
    safeRemoteVars.max_active_listings_per_user,
    REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.fallback,
    REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.min,
    REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.max
  );
  const reachedActiveListingsCap =
    !isEditing &&
    !isSuperAdmin &&
    activeOwnListingsCount !== undefined &&
    activeOwnListingsCount >= maxActiveListingsLimit;

  const canPublishOffer =
    isSuperAdmin ||
    !subscriptionSettings.subscriptions_enabled ||
    hasActiveListingCredit ||
    freeQuota.canUseFree;

  const canChooseBilling =
    !isEditing &&
    listingType === 'offer' &&
    !isSuperAdmin &&
    subscriptionSettings.subscriptions_enabled &&
    hasActiveListingCredit &&
    freeQuota.canUseFree;

  const useFreeQuota =
    !isEditing &&
    listingType === 'offer' &&
    !isSuperAdmin &&
    subscriptionSettings.subscriptions_enabled &&
    freeQuota.canUseFree &&
    (!hasActiveListingCredit || publishBillingChoice === 'free');

  const toggleLanguage = (codeOrName: string) => {
    const normalized = normalizeTeachingLanguageKey(codeOrName);
    if (!normalized) return;
    setTeachingLanguages((prev) => {
      const exists = prev.some((item) => normalizeTeachingLanguageKey(item) === normalized);
      if (exists) {
        return prev.filter((item) => normalizeTeachingLanguageKey(item) !== normalized);
      }
      if (prev.length >= 10) return prev;
      return [...prev, normalized];
    });
  };

  const handleAddCustomLanguage = () => {
    const raw = flushFieldValue(customLanguageRef, customLanguageInput).trim();
    const clean = Array.from(raw).slice(0, 60).join('').trim();
    if (!clean) return;
    const normalized = normalizeTeachingLanguageKey(clean) || clean;
    setTeachingLanguages((prev) => {
      const exists = prev.some((item) => normalizeTeachingLanguageKey(item) === normalized);
      if (exists || prev.length >= 10) return prev;
      return [...prev, normalized];
    });
    setCustomLanguageInput('');
  };

  const customSelectedLanguages = teachingLanguages.filter(
    (item) => !TEACHING_LANGUAGE_OPTIONS.some((opt) => opt.code === normalizeTeachingLanguageKey(item))
  );

  const handleGrantPhoneAlerts = async () => {
    if (!firebaseUser) return;
    setNotifBusy(true);
    try {
      const next = await requestFullNotificationAccess(firebaseUser, lang);
      setNotifStatus(next);
    } finally {
      setNotifBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!isEditing && !canCreateByFlag) {
      setFormError(createFlagDisabledMsg);
      return;
    }
    if (reachedActiveListingsCap) {
      setFormError(
        t('listingMaxActiveLimitError', {
          count: activeOwnListingsCount ?? 0,
          max: maxActiveListingsLimit,
        })
      );
      return;
    }
    if (!isEditing && listingType === 'offer' && !canPublishOffer) {
      setFormError(t('subscriptionRequiredWarn'));
      return;
    }

    const finalTitle = flushFieldValue(titleRef, title).trim();
    const finalDescription = flushFieldValue(descriptionRef, description).trim();
    const finalPrice = flushFieldValue(priceRef, price).trim();
    const finalCurrency = useCustomCurrency
      ? flushFieldValue(currencyRef, currency).trim().toUpperCase()
      : normalizeCurrencyCode(currency);
    const finalMaxCapacity = flushFieldValue(maxCapacityRef, maxCapacity).trim();
    const finalTotalDuration =
      flushFieldValue(totalDurationRef, totalDuration).trim() || t('defaultCourseDuration');
    const finalScheduleDays = flushFieldValue(scheduleDaysRef, scheduleDaysInput).trim();

    if (Array.from(finalTitle).length < 2) {
      setFormError(t('listingTitleRequiredError'));
      return;
    }
    if (Array.from(finalDescription).length < 5) {
      setFormError(t('listingDescMinError'));
      return;
    }
    const pricingCheck = validateListingPricing({
      rawPrice: finalPrice,
      rawCurrency: finalCurrency,
      listingType,
      actorRole: profile.role,
    });
    if (!pricingCheck.valid) {
      setFormError(
        formatListingPricingError(pricingCheck, lang) ||
          t('listingInvalidPricingFallback')
      );
      return;
    }

    const flushedPaymentGroups =
      listingType === 'offer'
        ? paymentGroupsFlushRef.current?.() ?? paymentReceivingGroups
        : [];
    const paymentGroupsCheck =
      listingType === 'offer'
        ? validatePaymentReceivingGroups(flushedPaymentGroups)
        : { valid: true, cleaned: [] };

    if (!paymentGroupsCheck.valid) {
      setFormError(
        formatPaymentReceivingGroupsError(paymentGroupsCheck, lang) ||
          t('listingInvalidPaymentGroupsFallback')
      );
      return;
    }

    // Preserve user gesture by requesting phone notification permission synchronously on publish if opted in
    const pendingNotifRequest =
      firebaseUser &&
      autoEnablePhoneAlerts &&
      notifStatus?.supported &&
      notifStatus.permission === 'default'
        ? requestFullNotificationAccess(firebaseUser, lang)
            .then((next) => setNotifStatus(next))
            .catch(() => undefined)
        : Promise.resolve();

    setFormError('');
    setSubmitting(true);
    try {
      await pendingNotifRequest;
      const days = parseScheduleDaysInput(finalScheduleDays);

      if (isEditing && editingListing) {
        await updateListing(editingListing.id, {
          editorUid: profile.uid,
          sector,
          title: finalTitle,
          description: finalDescription,
          session_format: sessionFormat,
          pricing_model: pricingModel,
          price: pricingCheck.price,
          currency: pricingCheck.currency,
          max_capacity: Number(finalMaxCapacity) || 1,
          schedule_days: days.length > 0 ? days : [FLEXIBLE_SCHEDULE_KEY],
          total_duration: finalTotalDuration,
          teaching_languages: teachingLanguages,
          payment_receiving_groups:
            listingType === 'offer' ? paymentGroupsCheck.cleaned : [],
        });
        onSaved?.('edit');
      } else {
        const isFreeOrOpenOffer =
          listingType === 'offer' &&
          (isSuperAdmin || !subscriptionSettings.subscriptions_enabled || useFreeQuota);

        await createListing({
          creator: profile,
          listing_type: listingType,
          sector,
          title: finalTitle,
          description: finalDescription,
          session_format: sessionFormat,
          pricing_model: pricingModel,
          price: pricingCheck.price,
          currency: pricingCheck.currency,
          max_capacity: Number(finalMaxCapacity) || 1,
          schedule_days: days.length > 0 ? days : [FLEXIBLE_SCHEDULE_KEY],
          total_duration: finalTotalDuration,
          teaching_languages: teachingLanguages,
          payment_receiving_groups:
            listingType === 'offer' ? paymentGroupsCheck.cleaned : [],
          consumeListingCredit: Boolean(
            listingType === 'offer' &&
              !isSuperAdmin &&
              subscriptionSettings.subscriptions_enabled &&
              !useFreeQuota &&
              profile.subscription_plan !== 'annual'
          ),
          consumeFreeListing: useFreeQuota,
          listing_tier:
            listingType === 'offer'
              ? isFreeOrOpenOffer
                ? 'free'
                : paidDuration.tier
              : undefined,
          duration_days:
            listingType === 'offer' && !isFreeOrOpenOffer
              ? paidDuration.durationDays
              : undefined,
        });
        clearSavedDraft();
        onSaved?.('create');
      }
      onClose();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : t('listingInvalidPricingFallback');
      if (rawMsg.includes('Missing or insufficient permissions')) {
        setFormError(
          !isEditing && listingType === 'offer' && subscriptionSettings.subscriptions_enabled
            ? t('subscriptionRequiredWarn')
            : t('listingPermissionsSaveError')
        );
      } else {
        setFormError(rawMsg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92dvh] overflow-y-auto min-w-0 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-lg font-bold text-slate-900">
            {isEditing ? t('editListingFormTitle') : t('listingFormTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeBtn')}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isEditing && !canCreateByFlag && (
          <FeatureDisabledNotice compact message={createFlagDisabledMsg} />
        )}

        {reachedActiveListingsCap && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed font-medium">
              {t('listingMaxActiveLimitBanner', {
                count: activeOwnListingsCount ?? 0,
                max: maxActiveListingsLimit,
              })}
            </p>
          </div>
        )}

        {!isEditing && restoredDraftNotice && (
          <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-950 flex items-center justify-between gap-2">
            <span className="font-medium">
              {t('listingDraftRestoredNotice')}
            </span>
            <button
              type="button"
              onClick={() => {
                clearSavedDraft();
                setTitle('');
                setDescription('');
                setPaymentReceivingGroups(
                  isProviderRole(profile?.role) ? [createEmptyDraftPaymentGroup()] : []
                );
              }}
              className="px-2.5 py-1 rounded-lg bg-white border border-teal-300 text-[11px] font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer shrink-0"
            >
              {t('discardDraftBtn')}
            </button>
          </div>
        )}

        {!isEditing && !subscriptionSettings.subscriptions_enabled && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <p className="font-bold">{t('freeUnrestrictedBannerTitle')}</p>
              <p className="text-emerald-900 leading-relaxed">{t('freeUnrestrictedBannerDesc')}</p>
            </div>
          </div>
        )}

        {!isEditing &&
          listingType === 'offer' &&
          subscriptionSettings.subscriptions_enabled &&
          !isSuperAdmin &&
          canChooseBilling && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
              <p className="font-bold text-slate-900">
                {t('choosePublishOptionLabel')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPublishBillingChoice('free')}
                  className={`p-2.5 rounded-lg border text-start cursor-pointer transition-colors ${
                    publishBillingChoice === 'free'
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  <div>{t('freePublishBanner')}</div>
                  <div className="text-[11px] opacity-80 font-mono-tabular mt-0.5">
                    {t('freeListingsRemainingLabel')}: {freeQuota.remaining} / {freeQuota.effectiveLimit}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPublishBillingChoice('paid')}
                  className={`p-2.5 rounded-lg border text-start cursor-pointer transition-colors ${
                    publishBillingChoice === 'paid'
                      ? 'bg-teal-50 border-teal-700 text-teal-950 font-semibold'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  <div>
                    {paidDuration.tier === 'annual' ? t('listingTierAnnual') : t('listingTierMonthly')}
                  </div>
                  <div className="text-[11px] opacity-80 font-mono-tabular mt-0.5">
                    {paidDuration.durationDays} {t('durationDaysUnit')}
                  </div>
                </button>
              </div>
            </div>
          )}

        {!isEditing &&
          listingType === 'offer' &&
          subscriptionSettings.subscriptions_enabled &&
          !isSuperAdmin &&
          !canChooseBilling &&
          useFreeQuota && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                {t('freePublishBanner')} ({t('freeListingsRemainingLabel')}:{' '}
                <strong className="font-mono-tabular">
                  {freeQuota.remaining} / {freeQuota.effectiveLimit}
                </strong>
                )
              </span>
            </div>
          )}

        {!isEditing &&
          listingType === 'offer' &&
          subscriptionSettings.subscriptions_enabled &&
          !isSuperAdmin &&
          canPublishOffer &&
          !useFreeQuota && (
            <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>
                {t('paidDurationNotice')}:{' '}
                <strong className="font-mono-tabular">
                  {paidDuration.durationDays} {t('durationDaysUnit')}
                </strong>{' '}
                ({paidDuration.tier === 'annual' ? t('listingTierAnnual') : t('listingTierMonthly')})
                {profile.subscription_plan !== 'annual' && profile.listing_credits !== undefined
                  ? t('paidListingBalanceHint', { count: profile.listing_credits })
                  : ''}
              </span>
            </div>
          )}

        {!isEditing && listingType === 'offer' && !canPublishOffer && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-3">
            <div className="flex items-start gap-2">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>{t('subscriptionRequiredWarn')}</p>
                {freeQuota.enabledForUser && freeQuota.remaining === 0 && (
                  <p className="font-semibold text-amber-900 font-mono-tabular">
                    {t('freeListingsUsedLabel')}: {freeQuota.used} / {freeQuota.effectiveLimit}
                  </p>
                )}
              </div>
            </div>
            {onGoToSubscription && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToSubscription();
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer"
              >
                {t('subTitle')}
              </button>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('listingTypeLabel')}
              </label>
              <div className="w-full px-3 py-2 text-sm border border-emerald-200 rounded-lg bg-emerald-50/60 text-emerald-950 font-semibold flex items-center justify-between gap-2">
                <span>
                  {t(
                    `role_${
                      isEditing && editingListing
                        ? editingListing.creator_role
                        : profile.role
                    }`
                  )}
                </span>
                <span className="text-[11px] font-medium text-emerald-800">
                  {listingType === 'offer' ? t('filterOffer') : t('filterRequest')}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">
                {t('autoListingRoleNote')}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('sectorLabel')}
              </label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value as ListingSector)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="academic">{t('sectorAcademic')}</option>
                <option value="vocational">{t('sectorVocational')}</option>
                <option value="soft_skills">{t('sectorSoftSkills')}</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">{t('titleLabel')}</label>
              <span className="text-[11px] font-mono-tabular text-slate-400">
                {Array.from(title).length.toLocaleString()} / 2,000
              </span>
            </div>
            <SafeTextarea
              ref={titleRef}
              required
              rows={3}
              value={title}
              onValueChange={setTitle}
              placeholder={t('listingTitlePlaceholder')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 resize-y min-h-[78px] leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">
                {t('descriptionLabel')}
              </label>
              <span className="text-[11px] font-mono-tabular text-slate-400">
                {Array.from(description).length.toLocaleString()} / 15,000
              </span>
            </div>
            <SafeTextarea
              ref={descriptionRef}
              required
              rows={7}
              value={description}
              onValueChange={setDescription}
              placeholder={t('listingDescPlaceholder')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 resize-y min-h-[160px] leading-relaxed"
            />
          </div>

          {/* Teaching Languages Multi-Select & Custom Input */}
          <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-1.5">
              <Languages className="w-4 h-4 text-teal-700 shrink-0" />
              <label className="text-xs font-bold text-slate-800">
                {t('teachingLanguagesLabel')}
              </label>
            </div>
            <p className="text-[11px] text-slate-500">{t('teachingLanguagesHint')}</p>

            <div className="flex flex-wrap gap-1.5">
              {TEACHING_LANGUAGE_OPTIONS.map((opt) => {
                const active = teachingLanguages.some(
                  (item) => normalizeTeachingLanguageKey(item) === opt.code
                );
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => toggleLanguage(opt.code)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-teal-600'
                    }`}
                  >
                    {formatTeachingLanguageLabel(opt.code, lang)}
                  </button>
                );
              })}
              {customSelectedLanguages.map((customLang) => (
                <span
                  key={customLang}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-teal-700 text-white border border-teal-700"
                >
                  <span>{formatTeachingLanguageLabel(customLang, lang)}</span>
                  <button
                    type="button"
                    onClick={() => toggleLanguage(customLang)}
                    aria-label={t('removeLanguageAriaLabel')}
                    className="hover:text-teal-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>

            <div className="pt-1 space-y-2">
              <select
                aria-label={t('teachingLanguagesLabel')}
                value=""
                onChange={(e) => {
                  const chosen = e.target.value;
                  if (!chosen) return;
                  const normalized = normalizeTeachingLanguageKey(chosen);
                  setTeachingLanguages((prev) => {
                    if (
                      prev.some((item) => normalizeTeachingLanguageKey(item) === normalized) ||
                      prev.length >= 10
                    ) {
                      return prev;
                    }
                    return [...prev, normalized];
                  });
                }}
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 text-slate-700 cursor-pointer"
              >
                <option value="">
                  {t('chooseAllWorldLanguagesOption')}
                </option>
                {ALL_WORLD_LANGUAGES.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {formatTeachingLanguageLabel(opt.code, lang)}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <SafeInput
                  ref={customLanguageRef}
                  type="text"
                  value={customLanguageInput}
                  onValueChange={setCustomLanguageInput}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomLanguage();
                    }
                  }}
                  placeholder={t('addCustomLanguagePlaceholder')}
                  className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                />
              <button
                type="button"
                onClick={handleAddCustomLanguage}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('addLanguageBtn')}</span>
              </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">{t('formatLabel')}</label>
              <select
                value={sessionFormat}
                onChange={(e) => setSessionFormat(e.target.value as SessionFormat)}
                className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="1_on_1">{t('format1on1')}</option>
                <option value="group">{t('formatGroup')}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('pricingModelLabel')}
              </label>
              <select
                value={pricingModel}
                onChange={(e) => setPricingModel(e.target.value as PricingModel)}
                className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="per_session">{t('perSession')}</option>
                <option value="monthly">{t('monthly')}</option>
                <option value="full_course">{t('fullCourse')}</option>
                <option value="negotiable">{t('negotiable')}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('priceLabel')} <span className="text-red-600">*</span>
              </label>
              <SafeInput
                ref={priceRef}
                type="number"
                step="any"
                min={0}
                max={MAX_LISTING_PRICE_SANITY}
                required
                value={price}
                onValueChange={setPrice}
                placeholder={t('priceExamplePlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums bg-white focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('currencyLabel')} <span className="text-red-600">*</span>
              </label>
              <select
                aria-label={t('currencyLabel')}
                value={useCustomCurrency ? 'CUSTOM' : normalizeCurrencyCode(currency) || 'EGP'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'CUSTOM') {
                    setUseCustomCurrency(true);
                    if (isPresetCurrency(currency)) setCurrency('');
                  } else {
                    setUseCustomCurrency(false);
                    setCurrency(val);
                  }
                }}
                className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white font-medium"
              >
                {PROVIDER_CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {getCurrencyOptionLabel(opt.code, lang)}
                  </option>
                ))}
                <option value="CUSTOM">{t('customCurrencyOption')}</option>
              </select>
              {useCustomCurrency && (
                <SafeInput
                  ref={currencyRef}
                  type="text"
                  required
                  maxLength={12}
                  value={currency}
                  onValueChange={(v) => setCurrency(v.toUpperCase())}
                  placeholder={t('customCurrencyCodePlaceholder')}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg uppercase font-mono-tabular"
                />
              )}
            </div>
          </div>

          <div className="px-3 py-2 rounded-lg bg-teal-50/70 border border-teal-200/80 text-[11px] text-teal-900 flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>
              {listingType === 'offer' ? t('providerOnlyPricingHint') : t('zeroCommissionNotice')}
            </span>
          </div>

          {listingType === 'offer' && (
            <PaymentReceivingGroupsEditor
              groups={paymentReceivingGroups}
              onChange={setPaymentReceivingGroups}
              flushRef={paymentGroupsFlushRef}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('maxCapacityLabel')}
              </label>
              <SafeInput
                ref={maxCapacityRef}
                type="number"
                min={1}
                max={500}
                value={maxCapacity}
                onValueChange={setMaxCapacity}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('durationLabel')}
              </label>
              <SafeInput
                ref={totalDurationRef}
                type="text"
                required
                value={totalDuration}
                onValueChange={setTotalDuration}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t('scheduleDaysLabel')}
              </label>
              <SafeInput
                ref={scheduleDaysRef}
                type="text"
                required
                value={scheduleDaysInput}
                onValueChange={setScheduleDaysInput}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {notifStatus?.supported && notifStatus.permission !== 'granted' && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                  notifStatus.permission === 'denied'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-teal-50/70 border-teal-200 text-teal-950'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5 flex-wrap">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <BellRing className="w-4 h-4 shrink-0 mt-0.5 text-teal-800" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold">
                        {t('listingPhoneAlertsTitle')}
                      </p>
                      <p className="text-[11px] leading-relaxed opacity-90">
                        {notifStatus.permission === 'default'
                          ? t('listingPhoneAlertsDefaultDesc')
                          : notifStatus.isNative
                          ? t('listingPhoneAlertsNativeDeniedDesc')
                          : t('listingPhoneAlertsBrowserDeniedDesc')}
                      </p>
                    </div>
                  </div>

                  {notifStatus.permission === 'default' && (
                    <button
                      type="button"
                      disabled={notifBusy}
                      onClick={() => void handleGrantPhoneAlerts()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {notifBusy ? t('enablingBusyLabel') : t('grantPermissionBtn')}
                      </span>
                    </button>
                  )}

                  {notifStatus.permission === 'denied' && notifStatus.isNative && (
                    <button
                      type="button"
                      onClick={() => void openDeviceNotificationSettings()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>{t('deviceSettingsBtn')}</span>
                    </button>
                  )}

                  {notifStatus.permission === 'denied' && !notifStatus.isNative && (
                    <button
                      type="button"
                      disabled={notifBusy}
                      onClick={() => {
                        setNotifBusy(true);
                        void getNotificationSystemStatus()
                          .then((st) => {
                            if (st.permission === 'granted' && firebaseUser) {
                              return requestFullNotificationAccess(firebaseUser, lang);
                            }
                            return st;
                          })
                          .then(setNotifStatus)
                          .finally(() => setNotifBusy(false));
                      }}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {t('recheckPermissionBtn')}
                    </button>
                  )}

                </div>

                {notifStatus.permission === 'default' && (
                  <label className="flex items-center gap-2 text-[11px] font-medium text-teal-900 cursor-pointer select-none pt-1 border-t border-teal-200/60">
                    <input
                      type="checkbox"
                      checked={autoEnablePhoneAlerts}
                      onChange={(e) => setAutoEnablePhoneAlerts(e.target.checked)}
                      className="accent-teal-700"
                    />
                    <span>{t('autoEnablePhoneAlertsLabel')}</span>
                  </label>
                )}
              </div>
            )}

          {formError && <p className="text-xs text-red-600 font-medium">{formError}</p>}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={
                submitting ||
                (!isEditing && (!canCreateByFlag || reachedActiveListingsCap)) ||
                (!isEditing && listingType === 'offer' && !canPublishOffer)
              }
              className="flex-1 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? '...'
                : isEditing
                ? t('saveListingChangesBtn')
                : t('publishNowBtn')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
            >
              {t('closeBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
