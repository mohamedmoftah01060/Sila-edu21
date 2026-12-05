import { getTranslation, TranslationKey, TranslationParams } from '../i18n/translations';
import { ListingType, PricingModel, UserRole } from '../types/sila';
import { normalizeAppLanguage } from './languages';

export interface CurrencyOption {
  code: string;
  labelAr: string;
  labelEn: string;
}

export const PROVIDER_CURRENCY_OPTIONS: readonly CurrencyOption[] = [
  { code: 'EGP', labelAr: 'جنيه مصري (EGP)', labelEn: 'EGP — Egyptian Pound' },
  { code: 'USD', labelAr: 'دولار أمريكي (USD)', labelEn: 'USD — US Dollar' },
  { code: 'SAR', labelAr: 'ريال سعودي (SAR)', labelEn: 'SAR — Saudi Riyal' },
  { code: 'AED', labelAr: 'درهم إماراتي (AED)', labelEn: 'AED — UAE Dirham' },
  { code: 'KWD', labelAr: 'دينار كويتي (KWD)', labelEn: 'KWD — Kuwaiti Dinar' },
  { code: 'QAR', labelAr: 'ريال قطري (QAR)', labelEn: 'QAR — Qatari Riyal' },
  { code: 'JOD', labelAr: 'دينار أردني (JOD)', labelEn: 'JOD — Jordanian Dinar' },
  { code: 'EUR', labelAr: 'يورو (EUR)', labelEn: 'EUR — Euro' },
  { code: 'GBP', labelAr: 'جنيه إسترليني (GBP)', labelEn: 'GBP — British Pound' },
] as const;

export function getCurrencyOptionLabel(code: string, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  switch (code) {
    case 'EGP':
      return getTranslation(safeLang, 'currencyLabelEGP');
    case 'USD':
      return getTranslation(safeLang, 'currencyLabelUSD');
    case 'SAR':
      return getTranslation(safeLang, 'currencyLabelSAR');
    case 'AED':
      return getTranslation(safeLang, 'currencyLabelAED');
    case 'KWD':
      return getTranslation(safeLang, 'currencyLabelKWD');
    case 'QAR':
      return getTranslation(safeLang, 'currencyLabelQAR');
    case 'JOD':
      return getTranslation(safeLang, 'currencyLabelJOD');
    case 'EUR':
      return getTranslation(safeLang, 'currencyLabelEUR');
    case 'GBP':
      return getTranslation(safeLang, 'currencyLabelGBP');
    default:
      return code;
  }
}

export const MAX_LISTING_PRICE_SANITY = 10_000_000;

export function isProviderRole(role?: UserRole | string | null): boolean {
  return role === 'instructor' || role === 'academy';
}

export function normalizeCurrencyCode(raw: string | undefined | null): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 12);
  return cleaned;
}

export function isValidCurrencyCode(raw: string | undefined | null): boolean {
  const normalized = normalizeCurrencyCode(raw);
  return /^[A-Z]{2,12}$/.test(normalized);
}

export function isPresetCurrency(code: string | undefined | null): boolean {
  const normalized = normalizeCurrencyCode(code);
  return PROVIDER_CURRENCY_OPTIONS.some((opt) => opt.code === normalized);
}

export interface ListingPricingValidationResult {
  valid: boolean;
  price: number;
  currency: string;
  errorKey?: TranslationKey;
  errorParams?: TranslationParams;
  errorAr?: string;
  errorEn?: string;
}

export function validateListingPricing(params: {
  rawPrice: string | number;
  rawCurrency: string;
  listingType: ListingType;
  actorRole?: UserRole | string | null;
}): ListingPricingValidationResult {
  if (params.listingType === 'offer' && !isProviderRole(params.actorRole)) {
    return {
      valid: false,
      price: 0,
      currency: normalizeCurrencyCode(params.rawCurrency) || 'EGP',
      errorKey: 'pricingErrOnlyProvider',
      errorAr: 'فقط المدرس أو الأكاديمية يمكنهم تحديد ونشر أسعار الدورات والباقات.',
      errorEn: 'Only a Teacher or Academy can set prices for course or session offers.',
    };
  }

  const trimmedPrice =
    typeof params.rawPrice === 'number' ? String(params.rawPrice) : String(params.rawPrice || '').trim();
  if (!trimmedPrice) {
    return {
      valid: false,
      price: 0,
      currency: normalizeCurrencyCode(params.rawCurrency),
      errorKey: 'pricingErrEnterNumeric',
      errorAr: 'يرجى إدخال السعر رقماً.',
      errorEn: 'Please enter a numeric price.',
    };
  }

  const numericPrice = Number(trimmedPrice);
  if (!Number.isFinite(numericPrice) || numericPrice < 0) {
    return {
      valid: false,
      price: 0,
      currency: normalizeCurrencyCode(params.rawCurrency),
      errorKey: 'pricingErrNonNegative',
      errorAr: 'يرجى إدخال سعر رقمي صحيح أكبر من أو يساوي 0.',
      errorEn: 'Please enter a valid non-negative numeric price.',
    };
  }

  if (numericPrice > MAX_LISTING_PRICE_SANITY) {
    const formattedMax = MAX_LISTING_PRICE_SANITY.toLocaleString();
    return {
      valid: false,
      price: numericPrice,
      currency: normalizeCurrencyCode(params.rawCurrency),
      errorKey: 'pricingErrExceedsMax',
      errorParams: { max: formattedMax },
      errorAr: `القيمة المدخلة تتجاوز الحد الأقصى المسموح (${formattedMax}).`,
      errorEn: `Entered price exceeds maximum technical bound (${formattedMax}).`,
    };
  }

  const currency = normalizeCurrencyCode(params.rawCurrency);
  if (!isValidCurrencyCode(currency)) {
    return {
      valid: false,
      price: Math.round(numericPrice * 100) / 100,
      currency,
      errorKey: 'pricingErrInvalidCurrency',
      errorAr: 'يرجى اختيار عملة صالحة أو إدخال رمز عملة (مثل EGP أو USD أو SAR).',
      errorEn: 'Please select or enter a valid currency code (e.g. EGP, USD, SAR).',
    };
  }

  return {
    valid: true,
    price: Math.round(numericPrice * 100) / 100,
    currency,
  };
}

export function formatListingPricingError(
  check: ListingPricingValidationResult,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (check.errorKey) {
    return getTranslation(safeLang, check.errorKey, check.errorParams);
  }
  return safeLang === 'ar' ? check.errorAr || '' : check.errorEn || '';
}

export interface CustomOfferValidationResult {
  valid: boolean;
  price: number;
  currency: string;
  sessionsCount: number;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
}

export function validateCustomPriceOffer(params: {
  actorUid?: string | null;
  providerId?: string | null;
  rawPrice: string | number;
  rawCurrency: string;
  rawSessionsCount: string | number;
}): CustomOfferValidationResult {
  if (!params.actorUid || !params.providerId || params.actorUid !== params.providerId) {
    return {
      valid: false,
      price: 0,
      currency: normalizeCurrencyCode(params.rawCurrency) || 'EGP',
      sessionsCount: 1,
      errorKey: 'customOfferErrOnlyProvider',
      errorAr: 'فقط المدرس أو الأكاديمية يملك صلاحية تحديد أو إرسال عرض سعر مخصص.',
      errorEn: 'Only the Teacher or Academy owner can set or send a custom price offer.',
    };
  }

  const trimmedPrice =
    typeof params.rawPrice === 'number' ? String(params.rawPrice) : String(params.rawPrice || '').trim();
  const numPrice = Number(trimmedPrice);
  if (!trimmedPrice || !Number.isFinite(numPrice) || numPrice < 0 || numPrice > MAX_LISTING_PRICE_SANITY) {
    return {
      valid: false,
      price: 0,
      currency: normalizeCurrencyCode(params.rawCurrency) || 'EGP',
      sessionsCount: 1,
      errorKey: 'customOfferErrInvalidPrice',
      errorAr: 'يرجى إدخال قيمة سعر صالحة للعرض المخصص.',
      errorEn: 'Please enter a valid numeric price for the custom offer.',
    };
  }

  const currency = normalizeCurrencyCode(params.rawCurrency);
  if (!isValidCurrencyCode(currency)) {
    return {
      valid: false,
      price: Math.round(numPrice * 100) / 100,
      currency,
      sessionsCount: 1,
      errorKey: 'customOfferErrInvalidCurrency',
      errorAr: 'يرجى اختيار عملة صالحة للعرض المخصص.',
      errorEn: 'Please select a valid currency for the custom offer.',
    };
  }

  const numSessions = Math.round(Number(params.rawSessionsCount));
  if (!Number.isFinite(numSessions) || numSessions < 1 || numSessions > 200) {
    return {
      valid: false,
      price: Math.round(numPrice * 100) / 100,
      currency,
      sessionsCount: 1,
      errorKey: 'customOfferErrInvalidSessions',
      errorAr: 'يرجى إدخال عدد حصص صحيح بين 1 و 200.',
      errorEn: 'Please enter a valid session count between 1 and 200.',
    };
  }

  return {
    valid: true,
    price: Math.round(numPrice * 100) / 100,
    currency,
    sessionsCount: numSessions,
  };
}

export function formatCustomOfferError(
  check: CustomOfferValidationResult,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (check.errorKey) {
    return getTranslation(safeLang, check.errorKey);
  }
  return safeLang === 'ar' ? check.errorAr || '' : check.errorEn || '';
}

export function formatPriceWithCurrency(price: number, currency?: string | null): string {
  const safePrice = Number.isFinite(price) ? Math.max(0, price) : 0;
  const formattedNumber = safePrice.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });
  const code = normalizeCurrencyCode(currency) || 'EGP';
  return `${formattedNumber} ${code}`;
}

export function getPricingModelDisplayLabel(
  model: PricingModel,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (model === 'per_session') return getTranslation(safeLang, 'perSession');
  if (model === 'monthly') return getTranslation(safeLang, 'monthly');
  if (model === 'full_course') return getTranslation(safeLang, 'fullCourse');
  return getTranslation(safeLang, 'negotiable');
}

export interface DirectTuitionSummary {
  grossAmount: number;
  currency: string;
  platformCommissionRate: 0;
  platformCommissionAmount: 0;
  providerNetAmount: number;
  settlementMode: 'direct_off_platform';
}

export function computeDirectTuitionSummary(
  amount: number,
  currency?: string | null
): DirectTuitionSummary {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
  return {
    grossAmount: safeAmount,
    currency: normalizeCurrencyCode(currency) || 'EGP',
    platformCommissionRate: 0,
    platformCommissionAmount: 0,
    providerNetAmount: safeAmount,
    settlementMode: 'direct_off_platform',
  };
}
