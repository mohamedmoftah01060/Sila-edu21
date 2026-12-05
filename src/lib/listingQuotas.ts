import { getTranslation } from '../i18n/translations';
import {
  Listing,
  ListingTier,
  PaidListingDurationUnit,
  SubscriptionSettings,
  UserProfile,
} from '../types/sila';
import { normalizeAppLanguage } from './languages';

export interface FreeListingQuotaStatus {
  globalEnabled: boolean;
  hasOverride: boolean;
  effectiveLimit: number;
  enabledForUser: boolean;
  used: number;
  remaining: number;
  canUseFree: boolean;
}

export function getUserFreeListingQuota(
  user: Pick<UserProfile, 'free_listings_used' | 'free_listings_override'> | null | undefined,
  settings: Pick<
    SubscriptionSettings,
    'free_listings_enabled' | 'free_listings_limit'
  >
): FreeListingQuotaStatus {
  const globalEnabled = Boolean(settings.free_listings_enabled);
  const globalLimit = Math.max(0, Math.round(Number(settings.free_listings_limit ?? 0)));
  const hasOverride =
    user?.free_listings_override !== undefined && user.free_listings_override >= 0;
  const effectiveLimit = hasOverride
    ? Math.max(0, Math.round(Number(user!.free_listings_override)))
    : globalLimit;
  const used = Math.max(0, Math.round(Number(user?.free_listings_used ?? 0)));
  const enabledForUser = globalEnabled && effectiveLimit > 0;
  const remaining = enabledForUser ? Math.max(0, effectiveLimit - used) : 0;

  return {
    globalEnabled,
    hasOverride,
    effectiveLimit,
    enabledForUser,
    used,
    remaining,
    canUseFree: enabledForUser && remaining > 0,
  };
}

export function resolvePaidListingDuration(
  settings: Pick<
    SubscriptionSettings,
    'paid_listing_duration_unit' | 'monthly_duration_days' | 'annual_duration_days'
  >,
  userPlan?: UserProfile['subscription_plan']
): { tier: Exclude<ListingTier, 'free'>; durationDays: number } {
  const unit: PaidListingDurationUnit = settings.paid_listing_duration_unit || 'both';
  const monthlyDays = Math.max(1, Math.round(Number(settings.monthly_duration_days) || 30));
  const annualDays = Math.max(1, Math.round(Number(settings.annual_duration_days) || 365));

  if (unit === 'monthly') {
    return { tier: 'monthly', durationDays: monthlyDays };
  }
  if (unit === 'annual') {
    return { tier: 'annual', durationDays: annualDays };
  }
  if (userPlan === 'annual') {
    return { tier: 'annual', durationDays: annualDays };
  }
  return { tier: 'monthly', durationDays: monthlyDays };
}

export function isListingExpired(
  listing: Pick<Listing, 'expires_at'>,
  nowMs = Date.now()
): boolean {
  if (!listing.expires_at) return false;
  const expMs = listing.expires_at.getTime();
  if (Number.isNaN(expMs)) return false;
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return expMs <= safeNow;
}

export function getNextListingExpiryDelayMs(
  listings: Pick<Listing, 'status' | 'expires_at'>[],
  nowMs = Date.now()
): number | null {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  let minDelay: number | null = null;
  for (const item of listings) {
    if (item.status !== 'active' || !item.expires_at) continue;
    const expMs = item.expires_at.getTime();
    if (Number.isNaN(expMs)) continue;
    const diff = expMs - safeNow;
    if (diff > 0 && diff <= 86_400_000) {
      const candidate = Math.max(250, diff + 150);
      if (minDelay === null || candidate < minDelay) {
        minDelay = candidate;
      }
    }
  }
  return minDelay;
}

export function isPaidListing(listing: Pick<Listing, 'listing_tier'>): boolean {
  return listing.listing_tier === 'monthly' || listing.listing_tier === 'annual';
}

export function getListingRemainingDays(
  listing: Pick<Listing, 'expires_at'>,
  nowMs = Date.now()
): number | null {
  if (!listing.expires_at) return null;
  const expMs = listing.expires_at.getTime();
  if (Number.isNaN(expMs)) return null;
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const diffMs = expMs - safeNow;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 86400000);
}

export function getListingExpiryWarningWindowDays(
  listing: Pick<Listing, 'listing_tier' | 'duration_days'>
): number {
  const baseWindow = listing.listing_tier === 'annual' ? 14 : 7;
  if (listing.duration_days && listing.duration_days > 0 && listing.duration_days < baseWindow) {
    return listing.duration_days;
  }
  return baseWindow;
}

export function isListingExpiringSoon(
  listing: Pick<Listing, 'listing_tier' | 'duration_days' | 'expires_at'>,
  nowMs = Date.now()
): boolean {
  if (!isPaidListing(listing) || !listing.expires_at) return false;
  const rem = getListingRemainingDays(listing, nowMs);
  if (rem === null || rem <= 0) return false;
  return rem <= getListingExpiryWarningWindowDays(listing);
}

export function formatRemainingDaysLabel(days: number, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (days <= 0) return getTranslation(safeLang, 'daysRemainingExpired');
  if (days === 1) return getTranslation(safeLang, 'daysRemainingOne');
  if (days === 2) return getTranslation(safeLang, 'daysRemainingTwo');
  if (days <= 10) return getTranslation(safeLang, 'daysRemainingFew', { days });
  return getTranslation(safeLang, 'daysRemainingMany', { days });
}
