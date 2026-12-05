import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  BookOpen,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Info,
  Languages,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';
import { ListingFormModal } from './ListingFormModal';
import { MarketplaceListingCard } from './MarketplaceListingCard';
import { PaymentReceivingGroupsDisplay } from './PaymentReceivingGroupsDisplay';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useListingTranslation } from '../hooks/useListingTranslation';
import { formatAuthError } from '../lib/authErrors';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { getNextListingExpiryDelayMs, isListingExpired } from '../lib/listingQuotas';
import {
  computeCombinedRankingScore,
  computeListingRatingMap,
  computeProviderRatingMap,
  ListingSortMode,
  resolveListingRatingSummary,
  sortListingsByMode,
} from '../lib/ratings';
import {
  DEFAULT_MARKETPLACE_FILTERS,
  type MarketplaceFilterState,
} from '../lib/marketplaceQuery';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getFeatureDisabledMessage,
  getSafeRemoteHttpUrl,
  getSafeRemoteNumber,
  isFeatureEnabled,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import { findQualifyingEnrollmentForRating } from '../lib/securityValidation';
import { formatPriceWithCurrency, getPricingModelDisplayLabel } from '../lib/pricing';
import { uploadAttachmentToStorage } from '../lib/storageUpload';
import {
  ALL_WORLD_LANGUAGES,
  formatTeachingLanguageLabel,
  listingMatchesLanguageFilter,
  normalizeTeachingLanguageKey,
} from '../lib/teachingLanguages';
import { formatDateTime } from '../lib/utils';
import { formatScheduleDays } from '../lib/weekdays';
import {
  createEnrollmentFromBooking,
  deleteMarketplaceRating,
  fetchProviderPaymentInfo,
  renewPaidListing,
  startOrOpenChat,
  upsertMarketplaceRating,
} from '../services/silaData';
import {
  ClassEnrollment,
  Listing,
  ListingSector,
  ListingType,
  MarketplaceRating,
  PlatformFeatureFlagsConfig,
  RemoteVariablesConfig,
  ReviewRecord,
  SubscriptionSettings,
} from '../types/sila';

interface MarketplaceViewProps {
  listings: Listing[];
  reviews: ReviewRecord[];
  marketplaceRatings: MarketplaceRating[];
  enrollments?: ClassEnrollment[];
  loadingListings: boolean;
  hasMoreListings?: boolean;
  loadingMoreListings?: boolean;
  onLoadMoreListings?: () => Promise<void> | void;
  filters?: MarketplaceFilterState;
  onFiltersChange?: (next: MarketplaceFilterState) => void;
  activeOwnListingsCountOverride?: number;
  subscriptionSettings: SubscriptionSettings;
  featureFlags?: PlatformFeatureFlagsConfig;
  remoteVariables?: RemoteVariablesConfig;
  rolloutContext?: {
    uid?: string | null;
    deviceId?: string | null;
  };
  onOpenAuth: () => void;
  onOpenChat: (chatId: string) => void;
  onOpenProviderProfile: (providerId: string, fallbackListing?: Listing) => void;
  onGoToSubscription: () => void;
  onGoToClassroom: () => void;
}

const SECTOR_CARDS: {
  id: ListingSector;
  image: string;
  titleKey: 'sectorAcademic' | 'sectorVocational' | 'sectorSoftSkills';
  descKey: 'sectorAcademicDesc' | 'sectorVocationalDesc' | 'sectorSoftSkillsDesc';
}[] = [
  {
    id: 'academic',
    image: '/src/assets/images/sector_academic_1795045395347.jpg',
    titleKey: 'sectorAcademic',
    descKey: 'sectorAcademicDesc',
  },
  {
    id: 'vocational',
    image: '/src/assets/images/sector_vocational_1795045396368.jpg',
    titleKey: 'sectorVocational',
    descKey: 'sectorVocationalDesc',
  },
  {
    id: 'soft_skills',
    image: '/src/assets/images/sector_soft_skills_1795355992780.jpg',
    titleKey: 'sectorSoftSkills',
    descKey: 'sectorSoftSkillsDesc',
  },
];

export function MarketplaceView({
  listings,
  reviews,
  marketplaceRatings,
  enrollments = [],
  loadingListings,
  hasMoreListings = false,
  loadingMoreListings = false,
  onLoadMoreListings,
  filters: controlledFilters,
  onFiltersChange,
  activeOwnListingsCountOverride,
  subscriptionSettings,
  featureFlags,
  remoteVariables,
  rolloutContext,
  onOpenAuth,
  onOpenChat,
  onOpenProviderProfile,
  onGoToSubscription,
  onGoToClassroom,
}: MarketplaceViewProps) {
  const { lang, dir, t } = useLanguage();
  const { firebaseUser, isEmailVerified, profile, profileSyncError, retryProfileSync } = useAuth();
  const { getTranslationState, toggleTranslate } = useListingTranslation();

  const [internalFilters, setInternalFilters] = useState<MarketplaceFilterState>(
    DEFAULT_MARKETPLACE_FILTERS
  );
  const activeFilters = controlledFilters ?? internalFilters;
  const typeFilter = activeFilters.typeFilter;
  const sectorFilter = activeFilters.sectorFilter;
  const languageFilter = activeFilters.languageFilter;
  const sortBy = activeFilters.sortBy;

  const updateFilters = (patch: Partial<MarketplaceFilterState>) => {
    const next: MarketplaceFilterState = {
      ...activeFilters,
      ...patch,
    };
    if (onFiltersChange) {
      onFiltersChange(next);
    } else {
      setInternalFilters(next);
    }
  };
  const setTypeFilter = (nextType: 'all' | ListingType) =>
    updateFilters({ typeFilter: nextType });
  const setSectorFilter = (nextSector: 'all' | ListingSector) =>
    updateFilters({ sectorFilter: nextSector });
  const setLanguageFilter = (updater: string | ((prev: string) => string)) => {
    const nextLang = typeof updater === 'function' ? updater(languageFilter) : updater;
    updateFilters({ languageFilter: nextLang });
  };
  const setSortBy = (nextSort: ListingSortMode) => updateFilters({ sortBy: nextSort });

  const [searchQuery, setSearchQuery] = useState('');

  const [showListingModal, setShowListingModal] = useState(false);
  const [editingListing, setEditingListing] = useState<Listing | null>(null);

  const [bookingListing, setBookingListing] = useState<Listing | null>(null);
  const [bookingProviderPaymentInfo, setBookingProviderPaymentInfo] = useState<string>('');
  const [detailsListing, setDetailsListing] = useState<Listing | null>(null);
  const [ratingListing, setRatingListing] = useState<Listing | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingSubmitting, setRatingSubmitting] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const [ratingSuccess, setRatingSuccess] = useState('');
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);
  const [chatOpeningId, setChatOpeningId] = useState<string | null>(null);
  const [chatActionError, setChatActionError] = useState('');
  const [renewingListingId, setRenewingListingId] = useState<string | null>(null);
  const [renewFeedback, setRenewFeedback] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const delay = getNextListingExpiryDelayMs(listings, nowMs);
    if (delay === null) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [listings, nowMs]);

  useEffect(() => {
    if (!bookingListing?.creator_id) {
      setBookingProviderPaymentInfo('');
      return;
    }
    let cancelled = false;
    setBookingProviderPaymentInfo('');
    void fetchProviderPaymentInfo(bookingListing.creator_id).then((val) => {
      if (!cancelled) setBookingProviderPaymentInfo(val);
    });
    return () => {
      cancelled = true;
    };
  }, [bookingListing?.creator_id]);

  // Direct booking receipt upload state
  const [scheduledDateTime, setScheduledDateTime] = useState(() => {
    const dt = new Date(Date.now() + 8 * 60 * 1000);
    const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    return localIso;
  });
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptUrlInput, setReceiptUrlInput] = useState('');
  const [bookingError, setBookingError] = useState('');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingUploadProgress, setBookingUploadProgress] = useState<number | null>(null);

  const searchQueryRef = useRef<HTMLInputElement>(null);
  const receiptUrlRef = useRef<HTMLInputElement>(null);
  const ratingCommentRef = useRef<HTMLTextAreaElement>(null);

  const providerRatingMap = useMemo(
    () => computeProviderRatingMap(marketplaceRatings, reviews),
    [marketplaceRatings, reviews]
  );

  const listingRatingMap = useMemo(
    () => computeListingRatingMap(marketplaceRatings, reviews),
    [marketplaceRatings, reviews]
  );

  const myListingRatingsById = useMemo(() => {
    const map = new Map<string, MarketplaceRating>();
    if (!profile) return map;
    for (const r of marketplaceRatings) {
      if (r.target_type === 'listing' && r.listing_id && r.rater_id === profile.uid) {
        map.set(r.listing_id, r);
      }
    }
    return map;
  }, [marketplaceRatings, profile]);

  // Aggregate language counts across active non-expired listings and include all world languages
  const teachingLanguageStats = useMemo(() => {
    const counts = new Map<string, { code: string; label: string; count: number }>();
    for (const opt of ALL_WORLD_LANGUAGES) {
      counts.set(opt.code, {
        code: opt.code,
        label: formatTeachingLanguageLabel(opt.code, lang),
        count: 0,
      });
    }
    for (const item of listings) {
      if (item.status !== 'active' || isListingExpired(item, nowMs) || !item.teaching_languages) continue;
      const seenForListing = new Set<string>();
      for (const rawLang of item.teaching_languages) {
        const key = normalizeTeachingLanguageKey(rawLang);
        if (!key || seenForListing.has(key)) continue;
        seenForListing.add(key);
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, {
            code: key,
            label: formatTeachingLanguageLabel(rawLang, lang),
            count: 1,
          });
        }
      }
    }
    const items = Array.from(counts.values());
    // Show languages that currently have active listings first, followed by all world languages
    items.sort((a, b) => {
      if (a.count > 0 && b.count === 0) return -1;
      if (a.count === 0 && b.count > 0) return 1;
      return 0;
    });
    return items;
  }, [listings, lang, nowMs]);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = listings.filter((item) => {
      if (item.status !== 'active' || isListingExpired(item, nowMs)) return false;
      if (typeFilter !== 'all' && item.listing_type !== typeFilter) return false;
      if (sectorFilter !== 'all' && item.sector !== sectorFilter) return false;
      if (!listingMatchesLanguageFilter(item.teaching_languages, languageFilter)) return false;
      if (q) {
        const langsText = (item.teaching_languages || [])
          .map((l) => `${l} ${formatTeachingLanguageLabel(l, lang)}`)
          .join(' ');
        const hay = `${item.title} ${item.description} ${item.creator_name} ${langsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortListingsByMode(matched, listingRatingMap, providerRatingMap, sortBy);
  }, [
    listings,
    typeFilter,
    sectorFilter,
    languageFilter,
    searchQuery,
    listingRatingMap,
    providerRatingMap,
    sortBy,
    lang,
    nowMs,
  ]);

  const safeFlags = featureFlags ?? DEFAULT_FEATURE_FLAGS_CONFIG;
  const safeVars = remoteVariables ?? DEFAULT_REMOTE_VARIABLES_CONFIG;
  const effectiveRolloutCtx = rolloutContext ?? {
    uid: firebaseUser && isEmailVerified ? firebaseUser.uid : null,
  };

  const createListingEnabled = isFeatureEnabled(
    safeFlags,
    'marketplace_create_listing',
    effectiveRolloutCtx
  );
  const bookingEnabled = isFeatureEnabled(
    safeFlags,
    'marketplace_booking',
    effectiveRolloutCtx
  );
  const commentsEnabled = isFeatureEnabled(
    safeFlags,
    'marketplace_comments',
    effectiveRolloutCtx
  );
  const ratingsEnabled = isFeatureEnabled(
    safeFlags,
    'marketplace_ratings',
    effectiveRolloutCtx
  );
  const chatsEnabled = isFeatureEnabled(
    safeFlags,
    'workspace_chats',
    effectiveRolloutCtx
  );

  const createListingDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'marketplace_create_listing',
    lang
  );
  const bookingDisabledMsg = getFeatureDisabledMessage(safeFlags, 'marketplace_booking', lang);
  const commentsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'marketplace_comments', lang);
  const ratingsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'marketplace_ratings', lang);
  const chatsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'workspace_chats', lang);

  const safeMaxCommentsPerListing = getSafeRemoteNumber(
    safeVars.max_comments_per_listing,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.min,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.max
  );
  const safeMaxAttachmentMb = getSafeRemoteNumber(
    safeVars.max_attachment_mb,
    REMOTE_LIMIT_BOUNDS.max_attachment_mb.fallback,
    REMOTE_LIMIT_BOUNDS.max_attachment_mb.min,
    REMOTE_LIMIT_BOUNDS.max_attachment_mb.max
  );
  const activeOwnListingsCount = useMemo(() => {
    if (typeof activeOwnListingsCountOverride === 'number') {
      return activeOwnListingsCountOverride;
    }
    return profile
      ? listings.filter(
          (l) => l.creator_id === profile.uid && l.status === 'active' && !isListingExpired(l, nowMs)
        ).length
      : 0;
  }, [activeOwnListingsCountOverride, listings, profile, nowMs]);

  const marketplaceNoticeText =
    lang === 'ar'
      ? safeVars.marketplace_notice_ar || safeVars.marketplace_notice_en
      : safeVars.marketplace_notice_en || safeVars.marketplace_notice_ar;
  const helpCenterUrl = getSafeRemoteHttpUrl(safeVars.help_center_url);
  const communityUrl = getSafeRemoteHttpUrl(safeVars.community_url);

  const handleOpenCreate = () => {
    setChatActionError('');
    if (!createListingEnabled) {
      setChatActionError(createListingDisabledMsg);
      return;
    }
    if (!firebaseUser) {
      onOpenAuth();
      return;
    }
    if (!isEmailVerified) {
      setChatActionError(formatAuthError({ code: 'auth/email-not-verified' }, lang));
      return;
    }
    if (!profile) {
      setChatActionError(
        profileSyncError
          ? formatFirestoreUiError(profileSyncError, lang)
          : t('profileSyncingWaitMsg')
      );
      void retryProfileSync().catch(() => {});
      return;
    }
    setEditingListing(null);
    setShowListingModal(true);
  };

  const handleOpenEdit = (listing: Listing) => {
    if (!firebaseUser) {
      onOpenAuth();
      return;
    }
    if (!isEmailVerified) {
      setChatActionError(formatAuthError({ code: 'auth/email-not-verified' }, lang));
      return;
    }
    if (!profile) {
      void retryProfileSync().catch(() => {});
      return;
    }
    setEditingListing(listing);
    setShowListingModal(true);
  };

  const handleToggleLanguageFilter = (code: string) => {
    setLanguageFilter((prev) => (prev === code ? 'all' : code));
  };

  const handleStartChat = async (listing: Listing) => {
    setChatActionError('');
    if (!chatsEnabled) {
      setChatActionError(chatsDisabledMsg);
      return;
    }
    if (!firebaseUser) {
      onOpenAuth();
      return;
    }
    if (!isEmailVerified) {
      setChatActionError(formatAuthError({ code: 'auth/email-not-verified' }, lang));
      return;
    }
    if (!profile) {
      setChatActionError(
        profileSyncError
          ? formatFirestoreUiError(profileSyncError, lang)
          : t('profileSyncingWaitMsg')
      );
      void retryProfileSync().catch(() => {});
      return;
    }
    setChatOpeningId(listing.id);
    try {
      const chatId = await startOrOpenChat({ listing, currentUser: profile });
      onOpenChat(chatId);
    } catch (err) {
      setChatActionError(`${t('chatStartErrorPrefix')}: ${formatFirestoreUiError(err, lang)}`);
    } finally {
      setChatOpeningId(null);
    }
  };

  const handleRenewListing = async (listing: Listing) => {
    if (!profile) return;
    setChatActionError('');
    setRenewFeedback('');
    setRenewingListingId(listing.id);
    try {
      await renewPaidListing({
        listing,
        owner: profile,
        settings: subscriptionSettings,
      });
      setRenewFeedback(t('listingRenewedSuccess'));
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_RENEWAL_CREDIT') {
        onGoToSubscription();
      } else {
        setChatActionError(formatFirestoreUiError(err, lang));
      }
    } finally {
      setRenewingListingId(null);
    }
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bookingSubmitting) return;
    if (!bookingEnabled) {
      setBookingError(bookingDisabledMsg);
      return;
    }
    if (!firebaseUser || !isEmailVerified) {
      setBookingError(formatAuthError({ code: 'auth/email-not-verified' }, lang));
      return;
    }
    if (!profile || !bookingListing) return;
    if (receiptFile && receiptFile.size > safeMaxAttachmentMb * 1024 * 1024) {
      setBookingError(t('fileSizeLimitError', { max: safeMaxAttachmentMb }));
      return;
    }
    setBookingError('');
    setBookingSubmitting(true);
    setBookingUploadProgress(receiptFile ? 0 : null);
    try {
      let finalReceiptUrl = flushFieldValue(receiptUrlRef, receiptUrlInput).trim();
      if (receiptFile) {
        const uploaded = await uploadAttachmentToStorage('receipts', profile.uid, receiptFile, {
          allowedUserId: bookingListing.creator_id,
          onProgress: (pct) => setBookingUploadProgress(pct),
        });
        finalReceiptUrl = uploaded.url;
      }
      if (!finalReceiptUrl) {
        setBookingError(t('receiptRequiredError'));
        setBookingSubmitting(false);
        setBookingUploadProgress(null);
        return;
      }

      const scheduledTime = new Date(scheduledDateTime);
      await createEnrollmentFromBooking({
        listing_id: bookingListing.id,
        listing_title: bookingListing.title,
        student: profile,
        provider_id: bookingListing.creator_id,
        provider_name: bookingListing.creator_name,
        scheduled_time: Number.isNaN(scheduledTime.getTime()) ? new Date() : scheduledTime,
        duration_minutes: 60,
        payment_receipt_url: finalReceiptUrl,
      });
      setBookingListing(null);
      setReceiptFile(null);
      setReceiptUrlInput('');
      onGoToClassroom();
    } catch (err) {
      setBookingError(formatFirestoreUiError(err, lang));
    } finally {
      setBookingSubmitting(false);
      setBookingUploadProgress(null);
    }
  };

  const handleOpenListingRatingModal = (listing: Listing) => {
    const existing = myListingRatingsById.get(listing.id);
    setRatingStars(existing ? existing.stars : 5);
    setRatingComment(existing?.comment || '');
    setRatingError('');
    setRatingSuccess('');
    setRatingListing(listing);
  };

  const handleListingRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ratingSubmitting) return;
    if (!ratingsEnabled) {
      setRatingError(ratingsDisabledMsg);
      return;
    }
    if (!ratingListing) return;
    if (!firebaseUser) {
      setRatingListing(null);
      onOpenAuth();
      return;
    }
    if (!isEmailVerified) {
      setRatingError(formatAuthError({ code: 'auth/email-not-verified' }, lang));
      return;
    }
    if (!profile) {
      setRatingError(
        profileSyncError
          ? formatFirestoreUiError(profileSyncError, lang)
          : t('profileSyncingWaitMsg')
      );
      void retryProfileSync().catch(() => {});
      return;
    }
    if (ratingListing.creator_id === profile.uid) {
      setRatingError(t('cannotRateOwnMsg'));
      return;
    }

    const myExisting = myListingRatingsById.get(ratingListing.id);
    const qualifyingEnrollment = findQualifyingEnrollmentForRating({
      enrollments,
      raterUid: profile.uid,
      providerId: ratingListing.creator_id,
      targetType: 'listing',
      listingId: ratingListing.id,
    });
    if (!myExisting && !qualifyingEnrollment) {
      setRatingError(t('ratingRequiresApprovedListingError'));
      return;
    }

    const finalComment = flushFieldValue(ratingCommentRef, ratingComment).trim();
    setRatingError('');
    setRatingSuccess('');
    setRatingSubmitting(true);
    try {
      await upsertMarketplaceRating({
        targetType: 'listing',
        providerId: ratingListing.creator_id,
        listingId: ratingListing.id,
        listingTitle: ratingListing.title,
        enrollmentId: qualifyingEnrollment?.id,
        rater: profile,
        stars: ratingStars,
        comment: finalComment,
      });
      setRatingSuccess(t('ratingSavedMsg'));
    } catch (err) {
      setRatingError(formatFirestoreUiError(err, lang));
    } finally {
      setRatingSubmitting(false);
    }
  };

  const handleDeleteMyListingRating = async (ratingId: string) => {
    if (ratingSubmitting) return;
    setRatingError('');
    setRatingSuccess('');
    setRatingSubmitting(true);
    try {
      await deleteMarketplaceRating(ratingId);
      setRatingStars(5);
      setRatingComment('');
    } catch (err) {
      setRatingError(formatFirestoreUiError(err, lang));
    } finally {
      setRatingSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-7 pb-12 w-full min-w-0">
      {/* Compact Introductory Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 sm:pt-5">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[11px] font-semibold tracking-wide text-teal-700">
              {t('heroKicker')}
            </p>
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 leading-snug text-balance">
              {t('heroTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl line-clamp-2">
              {t('heroSubtitle')}
            </p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] font-medium text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0" />
                <span>{t('statZeroFees')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0" />
                <span>{t('statEncrypted')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0" />
                <span>{t('statVerified')}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1.5">
              <a
                href="#directory"
                className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {t('heroPrimaryCta')}
              </a>
              <button
                type="button"
                disabled={!createListingEnabled}
                title={!createListingEnabled ? createListingDisabledMsg : undefined}
                onClick={handleOpenCreate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('createListingBtn')}</span>
              </button>
            </div>
          </div>

          <div className="hidden md:block w-52 lg:w-64 h-36 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
            <img
              src="/src/assets/images/sila_hero_study_1795355992996.jpg"
              alt="Sila edu study studio"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Compact Learning Sectors Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">{t('sectorsTitle')}</h2>
          {sectorFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setSectorFilter('all')}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              {t('filterAllSectors')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {SECTOR_CARDS.map((card) => {
            const active = sectorFilter === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setSectorFilter(active ? 'all' : card.id)}
                className={`text-start bg-white rounded-xl p-2.5 sm:p-3 border transition-colors cursor-pointer flex items-center gap-3 min-w-0 ${
                  active
                    ? 'border-teal-700 ring-1 ring-teal-700 bg-teal-50/30'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="w-11 h-11 rounded-lg bg-slate-100 overflow-hidden shrink-0">
                  <img
                    src={card.image}
                    alt={t(card.titleKey)}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                    {t(card.titleKey)}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">{t(card.descKey)}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Upwork-Style Marketplace Directory Feed */}
      <section id="directory" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-5">
        {/* Top Search & Publish Bar (matching screenshot header) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              {t('marketplaceTitle')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{t('marketplaceSubtitle')}</p>
          </div>
          <button
            type="button"
            disabled={!createListingEnabled}
            title={!createListingEnabled ? createListingDisabledMsg : undefined}
            onClick={handleOpenCreate}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>{t('createListingBtn')}</span>
          </button>
        </div>

        {!createListingEnabled && (
          <FeatureDisabledNotice compact message={createListingDisabledMsg} />
        )}

        {(marketplaceNoticeText.trim() || helpCenterUrl || communityUrl) && (
          <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {marketplaceNoticeText.trim() ? (
              <div className="flex items-start gap-2 min-w-0">
                <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <p dir="auto" className="font-medium leading-relaxed">
                  {marketplaceNoticeText}
                </p>
              </div>
            ) : (
              <span />
            )}
            {(helpCenterUrl || communityUrl) && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {helpCenterUrl && (
                  <a
                    href={helpCenterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-teal-200 text-teal-900 font-semibold hover:bg-teal-100/60"
                  >
                    <span>{t('helpCenterBtn')}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
                {communityUrl && (
                  <a
                    href={communityUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-teal-200 text-teal-900 font-semibold hover:bg-teal-100/60"
                  >
                    <span>{t('communityBtn')}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {/* Search Input + Secondary Filters */}
        <div className="space-y-3">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <SafeInput
              ref={searchQueryRef}
              type="text"
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder={t('searchPlaceholder')}
              className="w-full ps-10 pe-4 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-teal-700"
            />
          </div>

          {/* Underline Tab Bar (Upwork-style: Top Rated | Most Recent | Offers | Requests) */}
          <div className="flex items-center gap-3 sm:gap-6 border-b border-slate-200 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => updateFilters({ typeFilter: 'all', sortBy: 'top_rated' })}
              className={`pb-2 text-[11px] sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                typeFilter === 'all' && sortBy === 'top_rated'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t('sortTopRated')}
            </button>
            <button
              type="button"
              onClick={() => updateFilters({ typeFilter: 'all', sortBy: 'newest' })}
              className={`pb-2 text-[11px] sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                typeFilter === 'all' && sortBy === 'newest'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t('sortNewest')}
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('offer')}
              className={`pb-2 text-[11px] sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                typeFilter === 'offer'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t('filterOffer')}
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('request')}
              className={`pb-2 text-[11px] sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                typeFilter === 'request'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t('filterRequest')}
            </button>
          </div>

          {/* Sector, Teaching Language & Sort Selectors (always side-by-side, compact so full text stays visible) */}
          <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2.5 overflow-x-auto no-scrollbar">
            <div className="relative shrink-0">
              <select
                aria-label={t('sectorLabel')}
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value as 'all' | ListingSector)}
                className="appearance-none ps-2.5 sm:ps-3 pe-6 sm:pe-7 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 text-slate-800 cursor-pointer whitespace-nowrap"
              >
                <option value="all">{t('filterAllSectors')}</option>
                <option value="academic">{t('sectorAcademic')}</option>
                <option value="vocational">{t('sectorVocational')}</option>
                <option value="soft_skills">{t('sectorSoftSkills')}</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 end-1.5 sm:end-2 pointer-events-none" />
            </div>

            <div className="relative shrink-0">
              <Languages className="hidden sm:block w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
              <select
                aria-label={t('teachingLanguagesLabel')}
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value)}
                className="appearance-none ps-2.5 sm:ps-8 pe-6 sm:pe-7 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 text-slate-800 cursor-pointer whitespace-nowrap sm:max-w-[220px]"
              >
                <option value="all">{t('allLanguagesFilter')}</option>
                {teachingLanguageStats.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.count > 0 ? `${opt.label} (${opt.count})` : opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 end-1.5 sm:end-2 pointer-events-none" />
            </div>

            <div className="relative shrink-0">
              <ArrowUpDown className="hidden sm:block w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
              <select
                aria-label={t('sortLabel')}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ListingSortMode)}
                className="appearance-none ps-2.5 sm:ps-8 pe-6 sm:pe-7 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 text-slate-800 cursor-pointer whitespace-nowrap"
              >
                <option value="top_rated">{t('sortTopRated')}</option>
                <option value="highest_avg">{t('sortHighestAvg')}</option>
                <option value="most_rated">{t('sortMostRated')}</option>
                <option value="newest">{t('sortNewest')}</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 end-1.5 sm:end-2 pointer-events-none" />
            </div>
          </div>

          {searchQuery.trim().length > 0 && !loadingListings && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100/80 border border-slate-200 text-[11px] sm:text-xs text-slate-700">
              <span>
                {hasMoreListings
                  ? t('searchBoundedPageNotice', { count: listings.length })
                  : t('searchAllLoadedNotice', { count: listings.length })}
              </span>
              {hasMoreListings && onLoadMoreListings && (
                <button
                  type="button"
                  disabled={loadingMoreListings}
                  onClick={() => void onLoadMoreListings()}
                  className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline cursor-pointer disabled:opacity-60"
                >
                  {loadingMoreListings && (
                    <Loader2 className="w-3 h-3 animate-spin text-teal-700 shrink-0" />
                  )}
                  <span>
                    {loadingMoreListings ? t('loadingMoreBtn') : t('loadMoreToSearchBtn')}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {chatActionError && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span className="break-words">{chatActionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setChatActionError('')}
              className="text-red-700 hover:underline font-semibold shrink-0 cursor-pointer"
            >
              {t('closeBtn')}
            </button>
          </div>
        )}

        {/* Marketplace Listing Cards Feed */}
        {loadingListings ? (
          <div className="space-y-2.5 sm:space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="bg-white border border-emerald-900/10 rounded-2xl p-3 space-y-2 animate-pulse shadow-[0_6px_20px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-11 h-11 rounded-full bg-slate-200 shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3.5 w-36 bg-slate-200 rounded-full" />
                    <div className="h-4 w-2/3 bg-slate-200 rounded-full" />
                  </div>
                </div>
                <div className="h-14 w-full bg-slate-100 rounded-xl" />
                <div className="h-8 w-full bg-emerald-50 rounded-xl" />
              </div>
            ))}
          </div>
        ) : filteredListings.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 sm:p-12 text-center space-y-4">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-600">{t('emptyListings')}</p>
            {hasMoreListings && onLoadMoreListings && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMoreListings}
                  onClick={() => void onLoadMoreListings()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer disabled:opacity-60 shadow-xs transition-colors"
                >
                  {loadingMoreListings && (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" />
                  )}
                  <span>{loadingMoreListings ? t('loadingMoreBtn') : t('loadMoreBtn')}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5 sm:space-y-3">
            {filteredListings.map((item, rankIndex) => {
              const providerRating = providerRatingMap.get(item.creator_id);
              const listingRating = resolveListingRatingSummary(item, listingRatingMap);
              const combinedRank = computeCombinedRankingScore(listingRating, providerRating);
              const isTopRanked =
                sortBy !== 'newest' &&
                rankIndex < 3 &&
                combinedRank.totalCount > 0 &&
                combinedRank.weightedAvg >= 4.0;
              const myRatingForListing = myListingRatingsById.get(item.id);
              const isOwn = profile?.uid === item.creator_id;
              const displayRatingAvg = listingRating?.avg ?? providerRating?.avg ?? 0;
              const displayRatingCount = listingRating?.count ?? providerRating?.count ?? 0;
              const translation = getTranslationState(item);

              return (
                <MarketplaceListingCard
                  key={item.id}
                  item={item}
                  nowMs={nowMs}
                  isOwn={isOwn}
                  isTopRanked={isTopRanked}
                  displayRatingAvg={displayRatingAvg}
                  displayRatingCount={displayRatingCount}
                  hasMyRating={Boolean(myRatingForListing)}
                  languageFilter={languageFilter}
                  subscriptionSettings={subscriptionSettings}
                  translation={translation}
                  chatsEnabled={chatsEnabled}
                  chatsDisabledMsg={chatsDisabledMsg}
                  chatOpening={chatOpeningId === item.id}
                  commentsEnabled={commentsEnabled}
                  commentsDisabledMsg={commentsDisabledMsg}
                  maxCommentsPerListing={safeMaxCommentsPerListing}
                  isCommentsExpanded={expandedCommentsId === item.id}
                  renewing={renewingListingId === item.id}
                  renewFeedback={renewFeedback}
                  onOpenAuth={onOpenAuth}
                  onOpenProviderProfile={onOpenProviderProfile}
                  onOpenRatingModal={handleOpenListingRatingModal}
                  onOpenDetails={setDetailsListing}
                  onOpenEdit={handleOpenEdit}
                  onStartChat={(lst) => void handleStartChat(lst)}
                  onToggleComments={(listingId) =>
                    setExpandedCommentsId((prev) => (prev === listingId ? null : listingId))
                  }
                  onToggleLanguageFilter={handleToggleLanguageFilter}
                  onToggleTranslate={(lst) => void toggleTranslate(lst)}
                  onRenewListing={handleRenewListing}
                />
              );
            })}
            {hasMoreListings && onLoadMoreListings && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMoreListings}
                  onClick={() => void onLoadMoreListings()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer disabled:opacity-60 shadow-xs transition-colors"
                >
                  {loadingMoreListings && (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" />
                  )}
                  <span>{loadingMoreListings ? t('loadingMoreBtn') : t('loadMoreBtn')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Unified Create & Edit Listing Modal */}
      <ListingFormModal
        open={showListingModal}
        editingListing={editingListing}
        subscriptionSettings={subscriptionSettings}
        featureFlags={safeFlags}
        remoteVariables={safeVars}
        rolloutContext={effectiveRolloutCtx}
        activeOwnListingsCount={activeOwnListingsCount}
        onClose={() => {
          setShowListingModal(false);
          setEditingListing(null);
        }}
        onGoToSubscription={onGoToSubscription}
      />

      {/* Direct Booking & Payment Receipt Upload Modal */}
      {bookingListing && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">{t('bookDirectlyBtn')}</h3>
              <button
                type="button"
                onClick={() => setBookingListing(null)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
              <p dir="auto" className="font-semibold text-slate-900">{bookingListing.title}</p>
              <p dir="auto" className="font-semibold text-teal-900 font-mono-tabular">
                {bookingListing.creator_name} ·{' '}
                {formatPriceWithCurrency(bookingListing.price, bookingListing.currency)} (
                {getPricingModelDisplayLabel(bookingListing.pricing_model, lang)})
              </p>
              <p className="text-[11px] text-slate-600">{t('zeroCommissionNotice')}</p>
            </div>

            {bookingProviderPaymentInfo && (
              <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-950 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('paymentMethodsHeading')}</span>
                </p>
                <p dir="auto" className="whitespace-pre-line break-words">{bookingProviderPaymentInfo}</p>
              </div>
            )}

            <PaymentReceivingGroupsDisplay groups={bookingListing.payment_receiving_groups} />

            <form onSubmit={(e) => void handleBookSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('sessionDateTimeLabel')}
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledDateTime}
                  onChange={(e) => setScheduledDateTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('uploadReceiptLabel')} {t('receiptPaymentExamplesHint')}
                </label>
                <input
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf,.zip,.rar,.7z"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    if (picked) {
                      if (picked.size > safeMaxAttachmentMb * 1024 * 1024) {
                        setBookingError(t('fileSizeLimitError', { max: safeMaxAttachmentMb }));
                        return;
                      }
                      setBookingError('');
                      setReceiptFile(picked);
                    }
                  }}
                  className="w-full text-xs text-slate-600 file:me-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200"
                />
                {receiptFile && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900">
                    <span className="truncate font-medium">{receiptFile.name}</span>
                    <button
                      type="button"
                      onClick={() => setReceiptFile(null)}
                      className="text-teal-800 hover:text-red-600 font-semibold cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  {t('externalReceiptUrlLabel')}
                </label>
                <SafeInput
                  ref={receiptUrlRef}
                  type="url"
                  value={receiptUrlInput}
                  onValueChange={setReceiptUrlInput}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {bookingError && <p className="text-xs text-red-600">{bookingError}</p>}

              <button
                type="submit"
                disabled={bookingSubmitting}
                className="w-full py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {bookingSubmitting && bookingUploadProgress !== null
                  ? `${t('enrollFromChatBtn')} (${bookingUploadProgress}%)`
                  : t('enrollFromChatBtn')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Listing Rating & Reviews Modal */}
      {ratingListing &&
        (() => {
          const currentStat = listingRatingMap.get(ratingListing.id);
          const myExisting = myListingRatingsById.get(ratingListing.id);
          const isOwn = profile?.uid === ratingListing.creator_id;
          const listingDirectRatings = marketplaceRatings
            .filter((r) => r.target_type === 'listing' && r.listing_id === ratingListing.id)
            .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());
          const listingVerifiedReviews = reviews
            .filter((rev) => rev.listing_id === ratingListing.id)
            .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

          return (
            <div
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
              onClick={() => setRatingListing(null)}
            >
              <div
                className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92dvh] overflow-y-auto min-w-0 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                      {t('rateListingTitle')}
                    </h3>
                    <p dir="auto" className="text-xs text-slate-500 truncate mt-0.5">{ratingListing.title}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRatingListing(null)}
                    aria-label={t('closeBtn')}
                    className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="flex items-center gap-2.5">
                    <Star className="w-6 h-6 fill-amber-500 text-amber-500 shrink-0" />
                    <div>
                      <p className="text-base font-bold text-slate-900 tabular-nums">
                        {currentStat ? currentStat.avg.toFixed(1) : '0.0'} / 5
                      </p>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {currentStat
                          ? `${currentStat.count} ${t('ratingsCountSuffix')}`
                          : t('noRatingsYet')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = ratingListing;
                      setRatingListing(null);
                      onOpenProviderProfile(target.creator_id, target);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 hover:border-teal-700 text-xs font-semibold text-teal-800 cursor-pointer shrink-0"
                  >
                    {t('viewProviderProfile')}
                  </button>
                </div>

                {!ratingsEnabled ? (
                  <FeatureDisabledNotice compact message={ratingsDisabledMsg} />
                ) : isOwn ? (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    {t('cannotRateOwnMsg')}
                  </p>
                ) : !myExisting &&
                  !(profile
                    ? findQualifyingEnrollmentForRating({
                        enrollments,
                        raterUid: profile.uid,
                        providerId: ratingListing.creator_id,
                        targetType: 'listing',
                        listingId: ratingListing.id,
                      })
                    : null) ? (
                  <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                    {t('ratingUnlocksHint')}
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => void handleListingRatingSubmit(e)}
                    className="space-y-3.5"
                  >
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        {t('selectStarsLabel')}
                      </label>
                      <div className="flex items-center gap-1.5" dir="ltr">
                        {[1, 2, 3, 4, 5].map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setRatingStars(num)}
                            aria-label={t('starRatingAria', { count: num })}
                            className="p-1.5 rounded-lg hover:bg-amber-50 transition-colors cursor-pointer"
                          >
                            <Star
                              className={`w-7 h-7 ${
                                num <= ratingStars
                                  ? 'fill-amber-500 text-amber-500'
                                  : 'text-slate-300'
                              }`}
                            />
                          </button>
                        ))}
                        <span className="ms-2 text-sm font-bold text-slate-800 tabular-nums">
                          {ratingStars}/5
                        </span>
                      </div>
                    </div>

                    <SafeTextarea
                      ref={ratingCommentRef}
                      rows={2}
                      value={ratingComment}
                      onValueChange={setRatingComment}
                      placeholder={t('ratingCommentPlaceholder')}
                      className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                    />

                    {ratingError && <p className="text-xs text-red-600">{ratingError}</p>}
                    {ratingSuccess && (
                      <p className="text-xs text-teal-700 font-semibold">{ratingSuccess}</p>
                    )}

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="submit"
                        disabled={ratingSubmitting}
                        className="flex-1 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {myExisting ? t('editYourRatingBtn') : t('saveRatingBtn')}
                      </button>
                      {myExisting && (
                        <button
                          type="button"
                          disabled={ratingSubmitting}
                          onClick={() => void handleDeleteMyListingRating(myExisting.id)}
                          className="inline-flex items-center gap-1 px-3 py-2.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('deleteRatingBtn')}</span>
                        </button>
                      )}
                    </div>
                  </form>
                )}

                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <h4 className="text-xs font-bold text-slate-900">
                    {t('listingRatingsListTitle')}
                  </h4>
                  {listingDirectRatings.length === 0 && listingVerifiedReviews.length === 0 ? (
                    <p className="text-xs text-slate-500">{t('noRatingsYet')}</p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3.5 max-h-60 overflow-y-auto">
                      {listingDirectRatings.map((r) => {
                        const isOwnRating = profile?.uid === r.rater_id;
                        return (
                          <div key={r.id} className="py-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <span dir="auto" className="font-bold text-slate-900 truncate">
                                  {r.rater_name}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold tabular-nums shrink-0">
                                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                  {r.stars}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {formatDateTime(r.updated_at, lang)}
                                </span>
                                {isOwnRating && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRatingStars(r.stars);
                                        setRatingComment(r.comment || '');
                                        ratingCommentRef.current?.focus();
                                      }}
                                      aria-label={t('editBtn')}
                                      title={t('editBtn')}
                                      className="p-1 text-slate-400 hover:text-teal-700 rounded cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={ratingSubmitting}
                                      onClick={() => void handleDeleteMyListingRating(r.id)}
                                      aria-label={t('deleteBtn')}
                                      title={t('deleteBtn')}
                                      className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            {r.comment && (
                              <p dir="auto" className="text-xs text-slate-700 break-words">{r.comment}</p>
                            )}
                          </div>
                        );
                      })}
                      {listingVerifiedReviews.map((rev) => {
                        const revAvg =
                          (rev.rating_teaching + rev.rating_punctuality + rev.rating_material) / 3;
                        return (
                          <div key={rev.id} className="py-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span dir="auto" className="font-bold text-slate-900 truncate">
                                  {rev.student_name}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold tabular-nums shrink-0">
                                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                  {revAvg.toFixed(1)}
                                </span>
                                <span className="text-[10px] font-semibold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                                  {t('verifiedReviewTag')}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                {formatDateTime(rev.created_at, lang)}
                              </span>
                            </div>
                            <p dir="auto" className="text-xs text-slate-700 break-words">{rev.comment}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {/* Course Details Modal (Dynamic Provider-Set Price, Currency & Direct Payment Info) */}
      {detailsListing && (() => {
        const isOwn = profile?.uid === detailsListing.creator_id;
        const pricingDisplay = getPricingModelDisplayLabel(detailsListing.pricing_model, lang);
        const sectorText =
          detailsListing.sector === 'academic'
            ? t('sectorAcademic')
            : detailsListing.sector === 'vocational'
            ? t('sectorVocational')
            : t('sectorSoftSkills');
        const formatText =
          detailsListing.session_format === '1_on_1' ? t('format1on1') : t('formatGroup');
        const detailsTranslation = getTranslationState(detailsListing);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            onClick={() => setDetailsListing(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92dvh] overflow-y-auto min-w-0 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center flex-wrap gap-1.5 text-xs">
                    <span className="font-bold text-teal-800">
                      {t(`role_${detailsListing.creator_role}`)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600">{sectorText}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600">{formatText}</span>
                  </div>
                  <h3
                    dir={detailsTranslation.isShowingTranslated ? dir : 'auto'}
                    className="text-lg sm:text-xl font-bold text-slate-900 break-words"
                  >
                    {detailsTranslation.translatedTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsListing(null)}
                  aria-label={t('closeBtn')}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Dynamic Price & Currency Showcase */}
              <div className="p-4 rounded-xl bg-teal-50/80 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-teal-800">
                    {t('priceLabel')} ({pricingDisplay})
                  </p>
                  <p className="text-2xl font-extrabold text-teal-950 font-mono-tabular">
                    {formatPriceWithCurrency(detailsListing.price, detailsListing.currency)}
                  </p>
                </div>
                <div className="flex items-start gap-2 max-w-xs text-[11px] text-teal-900 bg-white/80 border border-teal-200/80 rounded-lg p-2.5">
                  <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>{t('zeroCommissionNotice')}</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-slate-800">{t('descriptionLabel')}</h4>
                    {detailsTranslation.badgeText && (
                      <span className="text-[11px] font-medium text-teal-700">
                        {detailsTranslation.badgeText}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`translate-details-btn-${detailsListing.id}`}
                    disabled={detailsTranslation.isLoading}
                    onClick={() => void toggleTranslate(detailsListing)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-300 text-xs font-semibold text-slate-700 hover:text-teal-800 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {detailsTranslation.isLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                    ) : (
                      <Languages className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    )}
                    <span>
                      {detailsTranslation.isLoading
                        ? t('translatingBtn')
                        : detailsTranslation.isShowingTranslated
                        ? t('showOriginalBtn')
                        : t('translateBtn')}
                    </span>
                  </button>
                </div>
                <p
                  dir={detailsTranslation.isShowingTranslated ? dir : 'auto'}
                  className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words"
                >
                  {detailsTranslation.translatedDescription}
                </p>
                {detailsTranslation.error && (
                  <p className="text-xs text-red-600">{detailsTranslation.error}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                  <p className="text-slate-500 font-medium">{t('durationLabel')}</p>
                  <p dir="auto" className="font-bold text-slate-900">{detailsListing.total_duration}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                  <p className="text-slate-500 font-medium">{t('scheduleDaysLabel')}</p>
                  <p dir="auto" className="font-bold text-slate-900">
                    {formatScheduleDays(detailsListing.schedule_days, lang, ' · ', 'flexibleScheduleLabel')}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                  <p className="text-slate-500 font-medium">{t('seatsLabel')}</p>
                  <p className="font-bold text-slate-900 tabular-nums">
                    {detailsListing.current_participants} / {detailsListing.max_capacity}
                  </p>
                </div>
              </div>

              {detailsListing.teaching_languages && detailsListing.teaching_languages.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                    <Languages className="w-3.5 h-3.5 text-teal-700" />
                    <span>{t('taughtInLabel')}:</span>
                  </span>
                  {detailsListing.teaching_languages.map((code) => (
                    <span
                      key={code}
                      className="px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium"
                    >
                      {formatTeachingLanguageLabel(code, lang)}
                    </span>
                  ))}
                </div>
              )}

              <PaymentReceivingGroupsDisplay groups={detailsListing.payment_receiving_groups} />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const target = detailsListing;
                    setDetailsListing(null);
                    onOpenProviderProfile(target.creator_id, target);
                  }}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:border-teal-700 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-teal-700" />
                  <span dir="auto">{detailsListing.creator_name}</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {isOwn ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailsListing;
                        setDetailsListing(null);
                        handleOpenEdit(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{t('editListingBtn')}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={chatOpeningId === detailsListing.id || !chatsEnabled}
                        onClick={() => {
                          const target = detailsListing;
                          setDetailsListing(null);
                          void handleStartChat(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{t('startChatBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!bookingEnabled}
                        onClick={() => {
                          if (!firebaseUser) {
                            setDetailsListing(null);
                            onOpenAuth();
                            return;
                          }
                          if (!isEmailVerified) {
                            setDetailsListing(null);
                            setChatActionError(
                              formatAuthError({ code: 'auth/email-not-verified' }, lang)
                            );
                            return;
                          }
                          if (!profile) {
                            setChatActionError(
                              profileSyncError
                                ? formatFirestoreUiError(profileSyncError, lang)
                                : t('profileSyncingWaitMsg')
                            );
                            void retryProfileSync().catch(() => {});
                            setDetailsListing(null);
                            return;
                          }
                          const target = detailsListing;
                          setDetailsListing(null);
                          setBookingError('');
                          setBookingListing(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t('bookDirectlyBtn')}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
