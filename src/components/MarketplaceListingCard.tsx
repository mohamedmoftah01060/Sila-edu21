import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Globe,
  GraduationCap,
  Languages,
  Loader2,
  MapPin,
  MessageCircle,
  Pencil,
  RefreshCw,
  Star,
  User,
  Users,
} from 'lucide-react';
import { ListingCommentsPanel } from './ListingCommentsPanel';
import { useLanguage } from '../contexts/LanguageContext';
import {
  formatRemainingDaysLabel,
  getListingRemainingDays,
  isListingExpired,
  isListingExpiringSoon,
  isPaidListing,
} from '../lib/listingQuotas';
import { normalizePaymentReceivingGroups } from '../lib/paymentMethodsByCountry';
import { formatPriceWithCurrency } from '../lib/pricing';
import {
  formatTeachingLanguageLabel,
  normalizeTeachingLanguageKey,
} from '../lib/teachingLanguages';
import { formatDateOnly, formatDateTime, formatRelativeTimeAgo } from '../lib/utils';
import { formatScheduleDayLabel, normalizeScheduleDays } from '../lib/weekdays';
import { Listing, SubscriptionSettings } from '../types/sila';

export interface ListingCardTranslationState {
  isShowingTranslated: boolean;
  isLoading: boolean;
  error: string;
  translatedTitle: string;
  translatedDescription: string;
  badgeText: string;
}

interface MarketplaceListingCardProps {
  item: Listing;
  nowMs: number;
  isOwn: boolean;
  isTopRanked: boolean;
  displayRatingAvg: number;
  displayRatingCount: number;
  hasMyRating: boolean;
  languageFilter: string;
  subscriptionSettings: SubscriptionSettings;
  translation: ListingCardTranslationState;
  chatsEnabled: boolean;
  chatsDisabledMsg: string;
  chatOpening: boolean;
  commentsEnabled: boolean;
  commentsDisabledMsg: string;
  maxCommentsPerListing: number;
  isCommentsExpanded: boolean;
  renewing: boolean;
  renewFeedback: string;
  onOpenAuth: () => void;
  onOpenProviderProfile: (providerId: string, fallbackListing?: Listing) => void;
  onOpenRatingModal: (listing: Listing) => void;
  onOpenDetails: (listing: Listing) => void;
  onOpenEdit: (listing: Listing) => void;
  onStartChat: (listing: Listing) => void;
  onToggleComments: (listingId: string) => void;
  onToggleLanguageFilter: (code: string) => void;
  onToggleTranslate: (listing: Listing) => void;
  onRenewListing: (listing: Listing) => Promise<void>;
}

const COUNTRY_FLAG_RULES: Array<[RegExp, string]> = [
  [/saudi|السعودية|المملكة العربية السعودية|\bksa\b/i, '🇸🇦'],
  [/kuwait|الكويت/i, '🇰🇼'],
  [/egypt|مصر/i, '🇪🇬'],
  [/uae|emirates|الإمارات|الامارات/i, '🇦🇪'],
  [/qatar|قطر/i, '🇶🇦'],
  [/bahrain|البحرين/i, '🇧🇭'],
  [/oman|عُمان|عمان/i, '🇴🇲'],
  [/jordan|الأردن|الاردن/i, '🇯🇴'],
  [/iraq|العراق/i, '🇮🇶'],
  [/morocco|المغرب/i, '🇲🇦'],
  [/tunisia|تونس/i, '🇹🇳'],
  [/algeria|الجزائر/i, '🇩🇿'],
  [/lebanon|لبنان/i, '🇱🇧'],
  [/palestine|فلسطين/i, '🇵🇸'],
  [/sudan|السودان/i, '🇸🇩'],
  [/yemen|اليمن/i, '🇾🇪'],
  [/libya|ليبيا/i, '🇱🇾'],
  [/syria|سوريا/i, '🇸🇾'],
  [/turkey|türkiye|تركيا/i, '🇹🇷'],
  [/united states|\busa\b|\bus\b|أمريكا|امريكا|الولايات المتحدة/i, '🇺🇸'],
  [/united kingdom|\buk\b|britain|بريطانيا|المملكة المتحدة/i, '🇬🇧'],
  [/canada|كندا/i, '🇨🇦'],
  [/germany|ألمانيا|المانيا/i, '🇩🇪'],
  [/france|فرنسا/i, '🇫🇷'],
  [/spain|إسبانيا|اسبانيا/i, '🇪🇸'],
  [/italy|إيطاليا|ايطاليا/i, '🇮🇹'],
  [/malaysia|ماليزيا/i, '🇲🇾'],
  [/indonesia|إندونيسيا|اندونيسيا/i, '🇮🇩'],
  [/pakistan|باكستان/i, '🇵🇰'],
  [/india|الهند/i, '🇮🇳'],
  [/world|global|international|all countries|جميع أنحاء العالم|العالم|دولي/i, '🌍'],
];

function getCountryFlagEmoji(countryName: string): string | null {
  const trimmed = countryName.trim();
  if (!trimmed) return null;
  for (const [pattern, flag] of COUNTRY_FLAG_RULES) {
    if (pattern.test(trimmed)) return flag;
  }
  return null;
}

interface CollapsibleSectionProps {
  title: string;
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

function CollapsibleSection({
  title,
  icon,
  isOpen,
  onToggle,
  children,
}: CollapsibleSectionProps) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-[#d9efe5] hover:bg-[#cde8dc] text-[#115e43] transition-colors cursor-pointer"
      >
        <span className="flex items-center justify-center w-4 h-4 text-[#117a54] shrink-0">
          {icon}
        </span>
        <span className="text-[11px] sm:text-xs font-bold text-slate-800 text-center truncate">
          {title}
        </span>
        <span className="flex items-center justify-center w-4 h-4 text-[#117a54] shrink-0">
          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>

      {isOpen && <div className="pt-1.5">{children}</div>}
    </div>
  );
}

export function MarketplaceListingCard({
  item,
  nowMs,
  isOwn,
  isTopRanked,
  displayRatingAvg,
  displayRatingCount,
  hasMyRating,
  languageFilter,
  subscriptionSettings,
  translation,
  chatsEnabled,
  chatsDisabledMsg,
  chatOpening,
  commentsEnabled,
  commentsDisabledMsg,
  maxCommentsPerListing,
  isCommentsExpanded,
  renewing,
  renewFeedback,
  onOpenAuth,
  onOpenProviderProfile,
  onOpenRatingModal,
  onOpenDetails,
  onOpenEdit,
  onStartChat,
  onToggleComments,
  onToggleLanguageFilter,
  onToggleTranslate,
  onRenewListing,
}: MarketplaceListingCardProps) {
  const { lang, dir, t } = useLanguage();

  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [openSections, setOpenSections] = useState({
    languages: false,
    days: false,
    payments: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const sectorLabel =
    item.sector === 'academic'
      ? t('sectorAcademic')
      : item.sector === 'vocational'
      ? t('sectorVocational')
      : t('sectorSoftSkills');

  const formatLabel =
    item.session_format === '1_on_1' ? t('format1on1') : t('formatGroup');

  const pricingLabel =
    item.pricing_model === 'per_session'
      ? t('perSession')
      : item.pricing_model === 'monthly'
      ? t('monthly')
      : item.pricing_model === 'full_course'
      ? t('fullCourse')
      : t('negotiable');

  const initials = item.creator_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();

  const teachingLanguages = useMemo(
    () => (Array.isArray(item.teaching_languages) ? item.teaching_languages.filter(Boolean) : []),
    [item.teaching_languages]
  );

  const normalizedScheduleDays = useMemo(
    () => normalizeScheduleDays(item.schedule_days),
    [item.schedule_days]
  );

  const normalizedPaymentGroups = useMemo(
    () => normalizePaymentReceivingGroups(item.payment_receiving_groups),
    [item.payment_receiving_groups]
  );

  return (
    <article className="bg-white rounded-2xl border border-emerald-900/10 shadow-[0_6px_20px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_26px_rgba(15,23,42,0.08)] transition-shadow p-2.5 sm:p-3 space-y-1.5 min-w-0">
      {/* Top Metadata Strip (Sector, Posted Time, Top Rated, Tier Expiry) */}
      <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] sm:text-[11px] text-slate-500 pb-1 border-b border-slate-100 leading-tight">
        <span className="font-semibold text-[#117a54]">{sectorLabel}</span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1" title={formatDateTime(item.created_at, lang)}>
          <Clock className="w-3 h-3 text-slate-400 shrink-0" />
          <span>
            {t('postedLabel')} {formatRelativeTimeAgo(item.created_at, lang, nowMs)}
          </span>
        </span>
        {isTopRanked && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-bold text-amber-700">
              <Award className="w-3 h-3 text-amber-600 shrink-0" />
              <span>{t('topRatedBadge')}</span>
            </span>
          </>
        )}
        {isOwn && (item.listing_tier === 'annual' || item.listing_tier === 'monthly') && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-slate-600">
              {item.listing_tier === 'annual'
                ? t('listingTierAnnual')
                : t('listingTierMonthly')}
            </span>
            {subscriptionSettings.subscriptions_enabled &&
              item.expires_at &&
              (() => {
                const remDays = getListingRemainingDays(item, nowMs);
                if (remDays === null) return null;
                return (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        isListingExpired(item, nowMs)
                          ? 'text-red-700'
                          : isListingExpiringSoon(item, nowMs)
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {formatRemainingDaysLabel(remDays, lang)}
                    </span>
                  </>
                );
              })()}
          </>
        )}
      </div>

      {/* 1. Header: Avatar + Identity + Rating + Verified Pill + Title & Price Pill */}
      <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
        {/* Provider Avatar with Verified Corner Badge */}
        <button
          type="button"
          onClick={() => onOpenProviderProfile(item.creator_id, item)}
          className="relative shrink-0 cursor-pointer group mt-0.5"
          title={item.creator_name}
        >
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 border-white ring-1.5 ring-emerald-700/20 bg-[#eef7f3] text-[#107c59] flex items-center justify-center overflow-hidden shadow-xs group-hover:ring-[#107c59]/50 transition-all">
            {item.creator_avatar_url ? (
              <img
                src={item.creator_avatar_url}
                alt={item.creator_name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-sm font-extrabold">
                {initials || <User className="w-5 h-5" />}
              </span>
            )}
          </div>
          {item.creator_verified && (
            <span
              className="absolute -bottom-0.5 -end-0.5 w-4 h-4 rounded-full bg-[#2ca676] border-2 border-white text-white flex items-center justify-center shadow-xs"
              aria-hidden="true"
            >
              <Check className="w-2 h-2 stroke-[3]" />
            </span>
          )}
        </button>

        {/* Main Header Content */}
        <div className="flex-1 min-w-0 space-y-1">
          {/* Sub-row A: Provider Name + Role | Rating + Time | Verified Badge */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <button
                type="button"
                onClick={() => onOpenProviderProfile(item.creator_id, item)}
                className="text-start group cursor-pointer min-w-0"
              >
                <p
                  dir="auto"
                  className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-[#107c59] transition-colors leading-tight truncate max-w-[160px] sm:max-w-[220px]"
                >
                  {item.creator_name}
                </p>
                <div className="flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-slate-600 leading-tight">
                  <GraduationCap className="w-3 h-3 text-[#117a54] shrink-0" />
                  <span>{t(`role_${item.creator_role}`)}</span>
                </div>
              </button>

              <span className="hidden sm:block w-px h-5 bg-slate-200 shrink-0" aria-hidden="true" />

              {/* Rating & Timestamp Trigger */}
              <button
                type="button"
                onClick={() => onOpenRatingModal(item)}
                title={hasMyRating ? t('editYourRatingBtn') : t('rateListingBtn')}
                className="inline-flex items-center gap-1 text-start cursor-pointer group shrink-0"
              >
                <Star
                  className={`w-3.5 h-3.5 shrink-0 ${
                    displayRatingCount > 0 || hasMyRating
                      ? 'fill-[#22a06b] text-[#22a06b]'
                      : 'text-slate-300'
                  }`}
                />
                <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                  {displayRatingCount > 0 ? displayRatingAvg.toFixed(1) : '—'}
                </span>
                <span className="text-[10px] font-medium text-slate-500 tabular-nums group-hover:text-[#107c59] transition-colors">
                  {displayRatingCount > 0
                    ? `(${displayRatingCount} ${t('ratingsCountSuffix')})`
                    : t('noRatingsYet')}
                </span>
                <span
                  className="inline-flex items-center text-slate-400"
                  title={`${t('postedLabel')} ${formatRelativeTimeAgo(item.created_at, lang, nowMs)} (${formatDateTime(item.created_at, lang)})`}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                </span>
              </button>
            </div>

            {/* Verified Pill */}
            <div className="flex items-center gap-1 shrink-0">
              {item.creator_verified ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e6f5ee] border border-[#cde9dc] text-[#117a54] text-[10px] sm:text-[11px] font-bold">
                  <span className="w-3.5 h-3.5 rounded-full bg-[#2ca676] text-white flex items-center justify-center shrink-0">
                    <Check className="w-2 h-2 stroke-[3]" />
                  </span>
                  <span>{t('verifiedProvider')}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] sm:text-[11px] font-semibold">
                  <span>{t('pendingVerification')}</span>
                </span>
              )}
            </div>
          </div>

          {/* Sub-row B: Subject Title (Specialization) + Divider + Price Pill */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <button
              type="button"
              onClick={() => onOpenDetails(item)}
              className="flex items-center gap-1.5 text-start group cursor-pointer min-w-0 flex-1"
            >
              <BookOpen className="w-4 h-4 text-[#117a54] shrink-0" />
              <h3
                dir={translation.isShowingTranslated ? dir : 'auto'}
                className="text-[13px] sm:text-base font-extrabold text-slate-900 group-hover:text-[#107c59] transition-colors leading-snug break-words"
              >
                {translation.translatedTitle}
              </h3>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:block w-px h-4 bg-slate-200" aria-hidden="true" />
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#d3efe2] border border-[#bfe5d4] text-[#0e6b4d]">
                <span className="text-xs sm:text-sm font-extrabold font-mono-tabular">
                  {formatPriceWithCurrency(item.price, item.currency)}
                </span>
                <span className="text-[10px] font-bold opacity-85">· {pricingLabel}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Description & Syllabus Directly Below Specialization + Duration, Seats & Format Strip */}
      <div className="bg-[#f4f7f9] border border-slate-200/80 rounded-xl overflow-hidden">
        {/* Description & Syllabus (Collapsible) */}
        <div className="px-2.5 py-1.5 sm:px-3 space-y-1 min-w-0 border-b border-slate-200/80">
          <button
            type="button"
            onClick={() => setIsDescExpanded((prev) => !prev)}
            aria-expanded={isDescExpanded}
            className="w-full flex items-center justify-between gap-2 text-start cursor-pointer group"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <FileText className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
              <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 group-hover:text-[#107c59] transition-colors truncate">
                {t('descriptionLabel')}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-slate-600 group-hover:text-[#107c59] transition-colors shrink-0">
              {isDescExpanded ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>{t('showLessBtn')}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>{t('showMoreBtn')}</span>
                </>
              )}
            </span>
          </button>

          {isDescExpanded && (
            <div className="space-y-1 pt-0.5">
              <p
                dir={translation.isShowingTranslated ? dir : 'auto'}
                className="text-[11px] sm:text-xs text-slate-700 leading-relaxed break-words whitespace-pre-line"
              >
                {translation.translatedDescription}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid={`translate-listing-btn-${item.id}`}
                  disabled={translation.isLoading}
                  onClick={() => onToggleTranslate(item)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-[#eef7f3] hover:border-[#bfe5d4] text-[10px] sm:text-[11px] font-semibold text-slate-700 hover:text-[#117a54] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {translation.isLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[#117a54] shrink-0" />
                  ) : (
                    <Languages className="w-3 h-3 text-[#117a54] shrink-0" />
                  )}
                  <span>
                    {translation.isLoading
                      ? t('translatingBtn')
                      : translation.isShowingTranslated
                      ? t('showOriginalBtn')
                      : t('translateBtn')}
                  </span>
                </button>
                {translation.badgeText && (
                  <span className="text-[10px] sm:text-[11px] font-medium text-[#117a54]">
                    {translation.badgeText}
                  </span>
                )}
              </div>
              {translation.error && (
                <p className="text-[10px] sm:text-[11px] text-red-600">{translation.error}</p>
              )}
            </div>
          )}
        </div>

        {/* Duration, Seats & Session Format Row */}
        <div className="grid grid-cols-3">
          <div className="py-1.5 px-1.5 sm:px-2 flex flex-col items-center justify-center text-center border-e border-slate-200/80 min-w-0">
            <div className="inline-flex items-center justify-center gap-1 max-w-full">
              <Calendar className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
              <span dir="auto" className="text-[11px] sm:text-xs font-extrabold text-slate-900 leading-tight truncate">
                {item.total_duration}
              </span>
            </div>
            <span className="text-[10px] font-medium text-slate-500 leading-tight mt-0.5 truncate max-w-full">
              {t('durationLabel')}
            </span>
          </div>

          <div className="py-1.5 px-1.5 sm:px-2 flex flex-col items-center justify-center text-center border-e border-slate-200/80 min-w-0">
            <div className="inline-flex items-center justify-center gap-1 max-w-full">
              <Users className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
              <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 leading-tight tabular-nums">
                {item.current_participants}/{item.max_capacity}
              </span>
            </div>
            <span className="text-[10px] font-medium text-slate-500 leading-tight mt-0.5 truncate max-w-full">
              {t('seatsLabel')}
            </span>
          </div>

          <div className="py-1.5 px-1.5 sm:px-2 flex flex-col items-center justify-center text-center min-w-0">
            <div className="inline-flex items-center justify-center gap-1 max-w-full">
              <Clock className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
              <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 leading-tight truncate">
                {formatLabel}
              </span>
            </div>
            <span className="text-[10px] font-medium text-slate-500 leading-tight mt-0.5 truncate max-w-full">
              {t('formatLabel')}
            </span>
          </div>
        </div>
      </div>

      {(teachingLanguages.length > 0 ||
        normalizedScheduleDays.length > 0 ||
        normalizedPaymentGroups.length > 0) && (
        <div className="space-y-1">
          {/* 3. Collapsible Section: Teaching Languages */}
          {teachingLanguages.length > 0 && (
            <CollapsibleSection
              title={t('teachingLanguagesLabel')}
              icon={<Globe className="w-3.5 h-3.5" />}
              isOpen={openSections.languages}
              onToggle={() => toggleSection('languages')}
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {teachingLanguages.map((langItem) => {
                  const code = normalizeTeachingLanguageKey(langItem);
                  const isFiltered = languageFilter === code;
                  return (
                    <button
                      key={langItem}
                      type="button"
                      onClick={() => onToggleLanguageFilter(code)}
                      className={`rounded-full px-2.5 py-1 border flex items-center gap-1.5 text-[11px] font-bold transition-colors cursor-pointer min-w-0 ${
                        isFiltered
                          ? 'bg-[#107c59] text-white border-[#107c59]'
                          : 'bg-[#eef7f3] hover:bg-[#e1f2ea] border-[#d6ebe1] text-slate-800'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                          isFiltered
                            ? 'bg-white text-[#107c59]'
                            : 'bg-[#2ca676] text-white'
                        }`}
                      >
                        <Check className="w-2 h-2 stroke-[3]" />
                      </span>
                      <span className="truncate">
                        {formatTeachingLanguageLabel(langItem, lang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </CollapsibleSection>
          )}

          {/* 4. Collapsible Section: Teaching Days */}
          {normalizedScheduleDays.length > 0 && (
            <CollapsibleSection
              title={t('scheduleDaysLabel')}
              icon={<Calendar className="w-3.5 h-3.5" />}
              isOpen={openSections.days}
              onToggle={() => toggleSection('days')}
            >
              <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(92px,1fr))] gap-1.5">
                {normalizedScheduleDays.map((day) => (
                  <div
                    key={day}
                    className="rounded-full px-2.5 py-1 bg-[#eef7f3] border border-[#d6ebe1] flex items-center gap-1.5 text-[11px] font-bold text-slate-800 min-w-0"
                  >
                    <span className="w-3.5 h-3.5 rounded-full bg-[#2ca676] text-white flex items-center justify-center shrink-0">
                      <Check className="w-2 h-2 stroke-[3]" />
                    </span>
                    <span className="truncate">{formatScheduleDayLabel(day, lang)}</span>
                  </div>
                ))}
              </div>
            </CollapsibleSection>
          )}

          {/* 5. Collapsible Section: Payment Receiving Methods */}
          {normalizedPaymentGroups.length > 0 && (
            <CollapsibleSection
              title={t('listingPaymentMethodsDetailsTitle')}
              icon={<MapPin className="w-3.5 h-3.5" />}
              isOpen={openSections.payments}
              onToggle={() => toggleSection('payments')}
            >
              <div className="space-y-1.5">
                {normalizedPaymentGroups.map((group, idx) => {
                  const flagEmoji = getCountryFlagEmoji(group.country);
                  return (
                    <div
                      key={`${group.country}-${idx}`}
                      className="rounded-xl sm:rounded-full bg-[#eef7f3] border border-[#d6ebe1] px-2 py-1 flex flex-wrap items-center gap-1.5"
                    >
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="w-3.5 h-3.5 rounded-full bg-[#2ca676] text-white flex items-center justify-center shrink-0">
                          <Check className="w-2 h-2 stroke-[3]" />
                        </span>
                        {flagEmoji ? (
                          <span className="text-sm leading-none shrink-0" aria-hidden="true">
                            {flagEmoji}
                          </span>
                        ) : (
                          <Globe className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
                        )}
                        <span dir="auto" className="text-[11px] sm:text-xs font-bold text-slate-900">
                          {group.country}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                        {group.methods.map((method, mIdx) => (
                          <span
                            key={`${group.country}-${mIdx}-${method}`}
                            dir="auto"
                            className="inline-flex items-center px-2 py-0.5 rounded-full bg-white border border-slate-200/90 text-[11px] font-semibold text-slate-800 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                          >
                            {method}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CollapsibleSection>
          )}
        </div>
      )}

      {/* Owner-Only Paid Listing Expiration & Renewal Alert */}
      {isOwn &&
        subscriptionSettings.subscriptions_enabled &&
        isPaidListing(item) &&
        item.expires_at &&
        (isListingExpiringSoon(item, nowMs) || isListingExpired(item, nowMs)) &&
        (() => {
          const remDays = getListingRemainingDays(item, nowMs) ?? 0;
          const expired = isListingExpired(item, nowMs);
          return (
            <div
              className={`p-3 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                expired
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <Clock
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    expired ? 'text-red-700' : 'text-amber-700'
                  }`}
                />
                <div className="space-y-0.5 min-w-0">
                  <p className="font-bold">
                    {expired
                      ? t('expiredListingBannerTitle')
                      : `${t('expiringSoonBannerTitle')} · ${formatRemainingDaysLabel(
                          remDays,
                          lang
                        )}`}
                  </p>
                  <p className="text-[11px] opacity-90">
                    {t('expiresAtLabel')}: {formatDateOnly(item.expires_at, lang)}
                    {!expired &&
                      ` (${formatRemainingDaysLabel(remDays, lang)} ${t(
                        'daysLeftToRenewLabel'
                      )})`}
                  </p>
                  {renewFeedback && (
                    <p className="text-[11px] font-semibold text-emerald-700">
                      {renewFeedback}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={renewing}
                onClick={() => void onRenewListing(item)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  expired ? 'bg-red-700 hover:bg-red-800' : 'bg-amber-700 hover:bg-amber-800'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${renewing ? 'animate-spin' : ''}`} />
                <span>{t('renewListingBtn')}</span>
              </button>
            </div>
          );
        })()}

      {/* 6. Bottom 3-Button Action Bar */}
      <div className="grid grid-cols-[1.35fr_1.05fr_0.85fr] sm:grid-cols-3 gap-1.5 pt-0.5">
        {!isOwn ? (
          <button
            type="button"
            disabled={chatOpening || !chatsEnabled}
            title={!chatsEnabled ? chatsDisabledMsg : t('startChatBtn')}
            onClick={() => onStartChat(item)}
            className="min-w-0 bg-[#107c59] hover:bg-[#0c6548] text-white rounded-xl py-1.5 px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{chatOpening ? '...' : t('startChatBtn')}</span>
          </button>
        ) : (
          <button
            type="button"
            title={t('editListingBtn')}
            onClick={() => onOpenEdit(item)}
            className="min-w-0 bg-[#107c59] hover:bg-[#0c6548] text-white rounded-xl py-1.5 px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer shadow-xs"
          >
            <Pencil className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('editListingBtn')}</span>
          </button>
        )}

        <button
          type="button"
          title={t('courseDetailsBtn')}
          onClick={() => onOpenDetails(item)}
          className="min-w-0 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-xl py-1.5 px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
          <span className="truncate">{t('courseDetailsBtn')}</span>
        </button>

        <button
          type="button"
          title={t('commentsTitle')}
          onClick={() => onToggleComments(item.id)}
          aria-expanded={isCommentsExpanded}
          className={`min-w-0 rounded-xl py-1.5 px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer border ${
            isCommentsExpanded
              ? 'bg-[#eef7f3] border-[#107c59] text-[#0e6b4d]'
              : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5 text-[#117a54] shrink-0" />
          <span className="truncate">{t('commentsTitle')}</span>
        </button>
      </div>

      {isCommentsExpanded && (
        <div className="pt-1">
          <ListingCommentsPanel
            listing={item}
            onOpenAuth={onOpenAuth}
            defaultExpanded
            commentsEnabled={commentsEnabled}
            disabledMessage={commentsDisabledMsg}
            maxCommentsPerListing={maxCommentsPerListing}
          />
        </div>
      )}
    </article>
  );
}
