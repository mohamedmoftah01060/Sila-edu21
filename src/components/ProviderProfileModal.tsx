import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  FileBadge2,
  Languages,
  Loader2,
  MapPin,
  MessageSquare,
  Pencil,
  Star,
  Trash2,
  User,
  Video,
  X,
} from 'lucide-react';
import { PaymentReceivingGroupsDisplay } from './PaymentReceivingGroupsDisplay';
import { ProfileAttachmentsGallery } from './ProfileAttachmentsGallery';
import { ResolvedAttachmentVideo } from './ResolvedAttachmentVideo';
import { flushFieldValue, SafeTextarea } from './SafeTextField';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useListingTranslation } from '../hooks/useListingTranslation';
import { formatAuthError } from '../lib/authErrors';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { isListingExpired } from '../lib/listingQuotas';
import {
  computeListingRatingMap,
  computeProviderRatingMap,
  resolveListingRatingSummary,
  resolveProviderRatingSummary,
} from '../lib/ratings';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  getFeatureDisabledMessage,
  isFeatureEnabled,
} from '../lib/remoteConfig';
import { findQualifyingEnrollmentForRating } from '../lib/securityValidation';
import { formatTeachingLanguageLabel } from '../lib/teachingLanguages';
import { formatPriceWithCurrency, getPricingModelDisplayLabel } from '../lib/pricing';
import { formatDateTime, formatRelativeTimeAgo } from '../lib/utils';
import { formatScheduleDays } from '../lib/weekdays';
import {
  deleteMarketplaceRating,
  fetchProviderActiveListings,
  fetchPublicUserProfile,
  upsertMarketplaceRating,
} from '../services/silaData';
import { mergeListingPagesDeduplicated } from '../lib/marketplaceQuery';
import {
  ClassEnrollment,
  Listing,
  MarketplaceRating,
  PlatformFeatureFlagsConfig,
  ReviewRecord,
  UserProfile,
} from '../types/sila';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';

interface ProviderProfileModalProps {
  providerId: string | null;
  fallbackListing?: Listing | null;
  allListings: Listing[];
  reviews: ReviewRecord[];
  marketplaceRatings: MarketplaceRating[];
  enrollments?: ClassEnrollment[];
  hasMoreReviews?: boolean;
  loadingMoreReviews?: boolean;
  onLoadMoreReviews?: () => Promise<void> | void;
  hasMoreMarketplaceRatings?: boolean;
  loadingMoreMarketplaceRatings?: boolean;
  onLoadMoreMarketplaceRatings?: () => Promise<void> | void;
  featureFlags?: PlatformFeatureFlagsConfig;
  rolloutContext?: {
    uid?: string | null;
    deviceId?: string | null;
  };
  onOpenAuth?: () => void;
  onClose: () => void;
  onStartChat?: (listing: Listing) => Promise<void> | void;
}

export function ProviderProfileModal({
  providerId,
  fallbackListing,
  allListings,
  reviews,
  marketplaceRatings,
  enrollments = [],
  hasMoreReviews = false,
  loadingMoreReviews = false,
  onLoadMoreReviews,
  hasMoreMarketplaceRatings = false,
  loadingMoreMarketplaceRatings = false,
  onLoadMoreMarketplaceRatings,
  featureFlags,
  rolloutContext,
  onOpenAuth,
  onClose,
  onStartChat,
}: ProviderProfileModalProps) {
  const { lang, dir, t } = useLanguage();
  const { firebaseUser, isEmailVerified, profile: currentUser } = useAuth();
  const { getTranslationState, toggleTranslate } = useListingTranslation();
  const [liveProfile, setLiveProfile] = useState<UserProfile | null>(null);
  const [fetchedProviderListings, setFetchedProviderListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedListingIds, setExpandedListingIds] = useState<Record<string, boolean>>({});
  const [startingChatId, setStartingChatId] = useState<string | null>(null);
  const [chatErr, setChatErr] = useState('');
  const [provStars, setProvStars] = useState(5);
  const [provComment, setProvComment] = useState('');
  const [provSubmitting, setProvSubmitting] = useState(false);
  const [provErr, setProvErr] = useState('');
  const [provSuccess, setProvSuccess] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const provCommentRef = useRef<HTMLTextAreaElement>(null);
  const ratingInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!providerId) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [providerId]);

  useEffect(() => {
    setChatErr('');
    setStartingChatId(null);
  }, [providerId]);

  useEffect(() => {
    if (!providerId) {
      setLiveProfile(null);
      setFetchedProviderListings([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      fetchPublicUserProfile(providerId),
      fetchProviderActiveListings(providerId),
    ])
      .then(([res, ownActive]) => {
        if (!cancelled) {
          setLiveProfile(res);
          setFetchedProviderListings(ownActive);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [providerId]);

  const providerReviews = useMemo(
    () => (providerId ? reviews.filter((r) => r.provider_id === providerId) : []),
    [reviews, providerId]
  );

  const providerCommunityRatings = useMemo(
    () =>
      providerId
        ? marketplaceRatings
            .filter((r) => r.target_type === 'provider' && r.provider_id === providerId)
            .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())
        : [],
    [marketplaceRatings, providerId]
  );

  const myProviderRating = useMemo(() => {
    if (!currentUser || !providerId) return null;
    return (
      providerCommunityRatings.find((r) => r.rater_id === currentUser.uid) ?? null
    );
  }, [providerCommunityRatings, currentUser, providerId]);

  useEffect(() => {
    if (!providerId) {
      ratingInitKeyRef.current = null;
      return;
    }
    const initKey = `${providerId}:${myProviderRating?.id ?? 'none'}`;
    if (ratingInitKeyRef.current === initKey) return;
    ratingInitKeyRef.current = initKey;
    setProvErr('');
    setProvSuccess('');
    setProvStars(myProviderRating ? myProviderRating.stars : 5);
    setProvComment(myProviderRating?.comment || '');
  }, [providerId, myProviderRating]);

  const computedProviderRatingMap = useMemo(
    () => computeProviderRatingMap(marketplaceRatings, reviews),
    [marketplaceRatings, reviews]
  );

  const listingRatingMap = useMemo(
    () => computeListingRatingMap(marketplaceRatings, reviews),
    [marketplaceRatings, reviews]
  );

  const providerListings = useMemo(() => {
    if (!providerId) return [];
    const fromGlobal = allListings.filter(
      (l) => l.creator_id === providerId && l.status === 'active' && !isListingExpired(l, nowMs)
    );
    const fromServer = fetchedProviderListings.filter(
      (l) =>
        l.creator_id === providerId &&
        l.status === 'active' &&
        !l.is_deleted &&
        !isListingExpired(l, nowMs)
    );
    const fromFallback =
      fallbackListing &&
      fallbackListing.creator_id === providerId &&
      fallbackListing.status === 'active' &&
      !fallbackListing.is_deleted &&
      !isListingExpired(fallbackListing, nowMs)
        ? [fallbackListing]
        : [];
    const merged = mergeListingPagesDeduplicated(
      mergeListingPagesDeduplicated(fromServer, fromGlobal),
      fromFallback
    );
    merged.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    return merged;
  }, [allListings, fetchedProviderListings, fallbackListing, providerId, nowMs]);

  if (!providerId) return null;

  const safeFlags = featureFlags ?? DEFAULT_FEATURE_FLAGS_CONFIG;
  const effectiveRolloutCtx = rolloutContext ?? { uid: currentUser?.uid ?? null };
  const chatsEnabled = isFeatureEnabled(safeFlags, 'workspace_chats', effectiveRolloutCtx);
  const ratingsEnabled = isFeatureEnabled(safeFlags, 'marketplace_ratings', effectiveRolloutCtx);
  const chatsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'workspace_chats', lang);
  const ratingsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'marketplace_ratings', lang);

  const handleSaveProviderRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (provSubmitting) return;
    if (!ratingsEnabled) {
      setProvErr(ratingsDisabledMsg);
      return;
    }
    if (!firebaseUser || !currentUser) {
      onClose();
      onOpenAuth?.();
      return;
    }
    if (!isEmailVerified) {
      setProvErr(formatAuthError({ code: 'auth/email-not-verified' }, lang));
      return;
    }
    if (currentUser.uid === providerId) {
      setProvErr(t('cannotRateOwnMsg'));
      return;
    }
    const qualifyingEnrollment = findQualifyingEnrollmentForRating({
      enrollments,
      raterUid: currentUser.uid,
      providerId,
      targetType: 'provider',
    });
    if (!myProviderRating && !qualifyingEnrollment) {
      setProvErr(t('providerRatingRequiresApprovedError'));
      return;
    }
    const finalComment = flushFieldValue(provCommentRef, provComment).trim();
    setProvErr('');
    setProvSuccess('');
    setProvSubmitting(true);
    try {
      await upsertMarketplaceRating({
        targetType: 'provider',
        providerId,
        enrollmentId: qualifyingEnrollment?.id,
        rater: currentUser,
        stars: provStars,
        comment: finalComment,
      });
      setProvSuccess(t('ratingSavedMsg'));
    } catch (err) {
      setProvErr(formatFirestoreUiError(err, lang));
    } finally {
      setProvSubmitting(false);
    }
  };

  const handleDeleteProviderRating = async (ratingId: string) => {
    if (provSubmitting) return;
    setProvErr('');
    setProvSuccess('');
    setProvSubmitting(true);
    try {
      await deleteMarketplaceRating(ratingId);
      setProvStars(5);
      setProvComment('');
    } catch (err) {
      setProvErr(formatFirestoreUiError(err, lang));
    } finally {
      setProvSubmitting(false);
    }
  };

  const isSelfProfile = Boolean(currentUser && providerId && currentUser.uid === providerId);
  const resolvedProfile = isSelfProfile ? (currentUser ?? liveProfile) : liveProfile;
  const providerStat =
    resolveProviderRatingSummary(providerId, resolvedProfile, computedProviderRatingMap) ?? null;

  const displayName =
    resolvedProfile?.full_name || fallbackListing?.creator_name || t('fallbackProviderLabel');
  const avatarUrl = resolvedProfile
    ? resolvedProfile.avatar_url || ''
    : fallbackListing?.creator_avatar_url || '';
  const role = resolvedProfile?.role || fallbackListing?.creator_role || 'instructor';
  const isVerified = resolvedProfile?.is_verified ?? fallbackListing?.creator_verified ?? false;
  const gender = resolvedProfile?.gender || fallbackListing?.creator_gender;
  const bio = resolvedProfile?.bio || fallbackListing?.creator_bio || '';
  const experiences = resolvedProfile?.experiences || fallbackListing?.creator_experiences || '';
  const certificates = resolvedProfile?.certificates || fallbackListing?.creator_certificates || '';
  const certificatesAttachments = resolvedProfile?.certificates_attachments || [];
  const licenses = resolvedProfile?.academy_licenses || fallbackListing?.creator_licenses || '';
  const licensesAttachments = resolvedProfile?.academy_licenses_attachments || [];
  const introVideo = resolvedProfile?.intro_video;
  const workingDays = resolvedProfile?.working_days || [];
  const workingHours = resolvedProfile?.working_hours || '';

  const genderLabel =
    gender === 'male'
      ? t('genderMale')
      : gender === 'female'
      ? t('genderFemale')
      : gender === 'prefer_not_to_say'
      ? t('genderPreferNot')
      : '';

  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-5 sm:p-7 space-y-6 my-auto max-h-[92dvh] overflow-y-auto min-w-0 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            {t('providerProfileTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeBtn')}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Identity Header */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
          <div className="w-20 h-20 rounded-2xl border border-slate-200 bg-teal-50 text-teal-800 flex items-center justify-center overflow-hidden shrink-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xl font-bold">{initials || <User className="w-8 h-8" />}</span>
            )}
          </div>

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center flex-wrap gap-2">
              <h3 dir="auto" className="text-xl font-bold text-slate-900 break-words">{displayName}</h3>
              {isVerified && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
                  {t('verifiedProvider')}
                </span>
              )}
            </div>

            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="font-semibold text-teal-800">{t(`role_${role}`)}</span>
              {resolvedProfile?.username && (
                <span className="font-mono text-slate-500">@{resolvedProfile.username}</span>
              )}
              {genderLabel && (
                <span className="inline-flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  {t('genderLabel')}: {genderLabel}
                </span>
              )}
              {(resolvedProfile?.city || resolvedProfile?.country) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {[resolvedProfile.city, resolvedProfile.country].filter(Boolean).join(', ')}
                </span>
              )}
              {providerStat ? (
                <span className="inline-flex items-center gap-1 font-bold text-amber-700 tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                  {providerStat.avg.toFixed(1)} ({providerStat.count})
                </span>
              ) : (
                <span className="text-slate-400">{t('noRatingsYet')}</span>
              )}
            </div>

            {loading && !resolvedProfile && (
              <p className="text-[11px] text-slate-400">
                {t('loadingFullProfileMsg')}
              </p>
            )}
          </div>
        </div>

        {/* Bio / Self Description */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
          <h4 className="text-xs font-bold text-slate-800">{t('bioLabel')}</h4>
          <p dir="auto" className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
            {bio || t('noDataListed')}
          </p>
        </div>

        {/* Introductory Activity Video */}
        {introVideo && (
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
            <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Video className="w-4 h-4 text-teal-700" />
              <span>{t('introVideoLabel')}</span>
            </h4>
            <ResolvedAttachmentVideo url={introVideo.url} name={introVideo.name} />
          </div>
        )}

        {/* Structured Details Grid: Experiences, Certificates, Academy Licenses */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
            <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Briefcase className="w-4 h-4 text-teal-700" />
              <span>{t('experiencesLabel')}</span>
            </h4>
            <p dir="auto" className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
              {experiences || t('noDataListed')}
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
            <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-teal-700" />
              <span>{t('certificatesLabel')}</span>
            </h4>
            <p dir="auto" className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
              {certificates || (certificatesAttachments.length === 0 ? t('noDataListed') : '')}
            </p>
            {certificatesAttachments.length > 0 && (
              <ProfileAttachmentsGallery compact attachments={certificatesAttachments} />
            )}
          </div>

          {(licenses || licensesAttachments.length > 0 || role === 'academy') && (
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5 md:col-span-2">
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <FileBadge2 className="w-4 h-4 text-teal-700" />
                <span>{t('academyLicensesLabel')}</span>
              </h4>
              {(licenses || licensesAttachments.length === 0) && (
                <p dir="auto" className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                  {licenses || t('noDataListed')}
                </p>
              )}
              {licensesAttachments.length > 0 && (
                <ProfileAttachmentsGallery attachments={licensesAttachments} />
              )}
              {(resolvedProfile?.academy_branches?.length ?? 0) > 0 && (
                <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                  <p dir="auto" className="flex items-center gap-1.5 flex-wrap">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>{resolvedProfile?.academy_branches?.join(' · ')}</span>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Working Days/Hours */}
        <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
          <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-teal-700" />
            <span>{t('workingScheduleTitle')}</span>
          </h4>
          {workingDays.length > 0 || workingHours ? (
            <div className="space-y-1.5 text-xs text-slate-700">
              {workingDays.length > 0 && (
                <p dir="auto" className="font-medium">
                  {formatScheduleDays(workingDays, lang)}
                </p>
              )}
              {workingHours && (
                <p className="inline-flex items-center gap-1 text-slate-600">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span dir="auto">{workingHours}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">{t('noDataListed')}</p>
          )}
        </div>

        {/* Active Listings by Provider */}
        {providerListings.length > 0 && (
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-slate-900">{t('providerListingsTitle')}</h4>
            {!chatsEnabled && onStartChat && (
              <FeatureDisabledNotice compact message={chatsDisabledMsg} />
            )}
            {chatErr && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="break-words">{chatErr}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {providerListings.map((item) => {
                const isOwn = currentUser?.uid === item.creator_id;
                const isStarting = startingChatId === item.id;
                const itemStat = resolveListingRatingSummary(item, listingRatingMap);
                const translation = getTranslationState(item);
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-[11px] text-slate-500">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span title={formatDateTime(item.created_at, lang)}>
                          {t('postedLabel')} {formatRelativeTimeAgo(item.created_at, lang, nowMs)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <p
                          dir={translation.isShowingTranslated ? dir : 'auto'}
                          className={`text-sm font-bold text-slate-900 break-words whitespace-pre-line ${
                            !expandedListingIds[item.id] &&
                            (item.title.length > 140 || item.title.includes('\n'))
                              ? 'line-clamp-2'
                              : ''
                          }`}
                        >
                          {translation.translatedTitle}
                        </p>
                        {itemStat && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-700 shrink-0 tabular-nums">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                            {itemStat.avg.toFixed(1)} ({itemStat.count})
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <p
                          dir={translation.isShowingTranslated ? dir : 'auto'}
                          className={`text-xs text-slate-600 whitespace-pre-line break-words ${
                            expandedListingIds[item.id] ? '' : 'line-clamp-2'
                          }`}
                        >
                          {translation.translatedDescription}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {(item.title.length > 140 ||
                            item.title.includes('\n') ||
                            item.description.length > 120 ||
                            item.description.includes('\n')) && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedListingIds((prev) => ({
                                  ...prev,
                                  [item.id]: !prev[item.id],
                                }))
                              }
                              className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                            >
                              {expandedListingIds[item.id] ? t('showLessBtn') : t('showMoreBtn')}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={translation.isLoading}
                            onClick={() => void toggleTranslate(item)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-300 text-[11px] font-semibold text-slate-700 hover:text-teal-800 transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {translation.isLoading ? (
                              <Loader2 className="w-3 h-3 animate-spin text-teal-700 shrink-0" />
                            ) : (
                              <Languages className="w-3 h-3 text-teal-700 shrink-0" />
                            )}
                            <span>
                              {translation.isLoading
                                ? t('translatingBtn')
                                : translation.isShowingTranslated
                                ? t('showOriginalBtn')
                                : t('translateBtn')}
                            </span>
                          </button>
                        </div>
                        {translation.error && (
                          <p className="text-[11px] text-red-600">{translation.error}</p>
                        )}
                      </div>
                      {item.teaching_languages && item.teaching_languages.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <Languages className="w-3 h-3 text-teal-700 shrink-0" />
                          {item.teaching_languages.map((code) => (
                            <span
                              key={code}
                              className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 text-[10px] font-medium"
                            >
                              {formatTeachingLanguageLabel(code, lang)}
                            </span>
                          ))}
                        </div>
                      )}
                      <PaymentReceivingGroupsDisplay groups={item.payment_receiving_groups} compact />
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                      <span className="text-xs font-bold text-teal-800 font-mono-tabular">
                        {formatPriceWithCurrency(item.price, item.currency)} ·{' '}
                        {getPricingModelDisplayLabel(item.pricing_model, lang)}
                      </span>
                      {!isOwn && onStartChat && (
                        <button
                          type="button"
                          disabled={isStarting || !chatsEnabled}
                          title={!chatsEnabled ? chatsDisabledMsg : undefined}
                          onClick={async () => {
                            if (!chatsEnabled) {
                              setChatErr(chatsDisabledMsg);
                              return;
                            }
                            if (firebaseUser && !isEmailVerified) {
                              setChatErr(formatAuthError({ code: 'auth/email-not-verified' }, lang));
                              return;
                            }
                            setChatErr('');
                            setStartingChatId(item.id);
                            try {
                              await onStartChat(item);
                              onClose();
                            } catch (err) {
                              setChatErr(formatFirestoreUiError(err, lang));
                            } finally {
                              setStartingChatId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>{isStarting ? '...' : t('startChatBtn')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Interactive Rate Service Provider */}
        {currentUser?.uid !== providerId && (
          <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-3">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
              <span>{t('rateProviderTitle')}</span>
            </h4>
            {!ratingsEnabled ? (
              <FeatureDisabledNotice compact message={ratingsDisabledMsg} />
            ) : !myProviderRating &&
              !(currentUser && isEmailVerified
                ? findQualifyingEnrollmentForRating({
                    enrollments,
                    raterUid: currentUser.uid,
                    providerId,
                    targetType: 'provider',
                  })
                : null) ? (
              <p className="text-xs text-slate-700 bg-white border border-amber-200/80 rounded-lg p-3 leading-relaxed">
                {t('providerRatingUnlocksHint')}
              </p>
            ) : (
            <form onSubmit={(e) => void handleSaveProviderRating(e)} className="space-y-3">
              <div className="flex items-center gap-1.5" dir="ltr">
                {[1, 2, 3, 4, 5].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setProvStars(num)}
                    aria-label={t('starRatingAria', { count: num })}
                    className="p-1 rounded-lg hover:bg-amber-100/70 transition-colors cursor-pointer"
                  >
                    <Star
                      className={`w-6 h-6 ${
                        num <= provStars ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
                <span className="ms-2 text-xs font-bold text-slate-800 tabular-nums">
                  {provStars}/5
                </span>
              </div>

              <SafeTextarea
                ref={provCommentRef}
                rows={2}
                value={provComment}
                onValueChange={setProvComment}
                placeholder={t('ratingCommentPlaceholder')}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />

              {provErr && <p className="text-xs text-red-600">{provErr}</p>}
              {provSuccess && <p className="text-xs text-teal-700 font-semibold">{provSuccess}</p>}

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="submit"
                  disabled={provSubmitting}
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {myProviderRating ? t('editYourRatingBtn') : t('saveRatingBtn')}
                </button>
                {myProviderRating && (
                  <button
                    type="button"
                    disabled={provSubmitting}
                    onClick={() => void handleDeleteProviderRating(myProviderRating.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('deleteRatingBtn')}</span>
                  </button>
                )}
              </div>
            </form>
            )}
          </div>
        )}

        {/* Combined Provider Ratings & Verified Student Reviews */}
        {(providerCommunityRatings.length > 0 || providerReviews.length > 0) && (
          <div className="space-y-3">
            <h4 className="text-sm font-bold text-slate-900">
              {t('providerRatingsListTitle')} ({providerCommunityRatings.length + providerReviews.length})
            </h4>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-4 max-h-72 overflow-y-auto">
              {providerCommunityRatings.map((r) => {
                const isOwnRating = currentUser?.uid === r.rater_id;
                return (
                  <div key={r.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span dir="auto" className="font-bold text-slate-900 truncate">{r.rater_name}</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold tabular-nums shrink-0">
                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                          {r.stars}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-slate-400 tabular-nums">
                          {formatDateTime(r.updated_at, lang)}
                        </span>
                        {isOwnRating && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setProvStars(r.stars);
                                setProvComment(r.comment || '');
                                provCommentRef.current?.focus();
                              }}
                              aria-label={t('editBtn')}
                              title={t('editBtn')}
                              className="p-1 text-slate-400 hover:text-teal-700 rounded cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={provSubmitting}
                              onClick={() => void handleDeleteProviderRating(r.id)}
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
                    {r.comment && <p dir="auto" className="text-xs text-slate-700 break-words">{r.comment}</p>}
                  </div>
                );
              })}
              {providerReviews.map((rev) => {
                const avgRev =
                  (rev.rating_teaching + rev.rating_punctuality + rev.rating_material) / 3;
                return (
                  <div key={rev.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span dir="auto" className="font-bold text-slate-900 truncate">{rev.student_name}</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold tabular-nums shrink-0">
                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                          {avgRev.toFixed(1)}
                        </span>
                        <span className="text-[10px] font-semibold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                          {t('verifiedReviewTag')}
                        </span>
                      </div>
                      <span className="text-slate-400 tabular-nums shrink-0">
                        {formatDateTime(rev.created_at, lang)}
                      </span>
                    </div>
                    <p dir="auto" className="text-xs text-slate-700 break-words">{rev.comment}</p>
                  </div>
                );
              })}
            </div>
            {((hasMoreMarketplaceRatings && onLoadMoreMarketplaceRatings) ||
              (hasMoreReviews && onLoadMoreReviews)) && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  disabled={loadingMoreMarketplaceRatings || loadingMoreReviews}
                  onClick={() => {
                    if (hasMoreMarketplaceRatings && onLoadMoreMarketplaceRatings) {
                      void onLoadMoreMarketplaceRatings();
                    }
                    if (hasMoreReviews && onLoadMoreReviews) {
                      void onLoadMoreReviews();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
                >
                  {(loadingMoreMarketplaceRatings || loadingMoreReviews) && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                  )}
                  <span>
                    {loadingMoreMarketplaceRatings || loadingMoreReviews
                      ? t('loadingMoreBtn')
                      : t('loadMoreBtn')}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
