import { getTranslation, TranslationKey } from '../i18n/translations';
import {
  FeatureFlagKey,
  FeatureFlagRule,
  PlatformFeatureFlagsConfig,
  RemoteAnnouncementTone,
  RemoteVariablesConfig,
} from '../types/sila';
import { normalizeAppLanguage } from './languages';

export interface FeatureFlagDescriptor {
  key: FeatureFlagKey;
  titleKey: TranslationKey;
  descriptionKey: TranslationKey;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: 'marketplace' | 'workspace' | 'classroom';
}

export const FEATURE_FLAG_DESCRIPTORS: readonly FeatureFlagDescriptor[] = [
  {
    key: 'marketplace_create_listing',
    titleKey: 'flagMarketplaceCreateListingTitle',
    descriptionKey: 'flagMarketplaceCreateListingDesc',
    titleAr: 'نشر الإعلانات والطلبات',
    titleEn: 'Create & Publish Listings',
    descriptionAr: 'السماح للمستخدمين بإنشاء ونشر إعلانات تعليمية أو طلبات تعلم جديدة.',
    descriptionEn: 'Allow users to create and publish new teaching offers or learning requests.',
    category: 'marketplace',
  },
  {
    key: 'marketplace_booking',
    titleKey: 'flagMarketplaceBookingTitle',
    descriptionKey: 'flagMarketplaceBookingDesc',
    titleAr: 'الحجز المباشر من السوق',
    titleEn: 'Direct Marketplace Booking',
    descriptionAr: 'تفعيل زر الحجز الفوري وإرسال طلبات الالتحاق وإيصالات الدفع.',
    descriptionEn: 'Enable direct session booking and payment receipt submission from listings.',
    category: 'marketplace',
  },
  {
    key: 'marketplace_comments',
    titleKey: 'flagMarketplaceCommentsTitle',
    descriptionKey: 'flagMarketplaceCommentsDesc',
    titleAr: 'التعليقات والأسئلة على الإعلانات',
    titleEn: 'Listing Comments & Q&A',
    descriptionAr: 'إظهار وإتاحة إضافة التعليقات والأسئلة العامة أسفل الإعلانات.',
    descriptionEn: 'Allow viewing and posting public questions and comments on listings.',
    category: 'marketplace',
  },
  {
    key: 'marketplace_ratings',
    titleKey: 'flagMarketplaceRatingsTitle',
    descriptionKey: 'flagMarketplaceRatingsDesc',
    titleAr: 'التقييمات العامة بالنجوم',
    titleEn: 'Public Star Ratings',
    descriptionAr: 'السماح بإضافة تقييمات النجوم العامة للإعلانات ومقدمي الخدمة.',
    descriptionEn: 'Allow users to submit public star ratings for providers and listings.',
    category: 'marketplace',
  },
  {
    key: 'workspace_chats',
    titleKey: 'flagWorkspaceChatsTitle',
    descriptionKey: 'flagWorkspaceChatsDesc',
    titleAr: 'المراسلات والتفاوض المباشر',
    titleEn: 'Direct Chats & Negotiation',
    descriptionAr: 'تفعيل بدء المحادثات الجديدة وإرسال الرسائل والاتفاقيات في مساحة العمل.',
    descriptionEn: 'Enable starting new chats, sending messages, and locking agreements.',
    category: 'workspace',
  },
  {
    key: 'classroom_meeting_rooms',
    titleKey: 'flagClassroomMeetingRoomsTitle',
    descriptionKey: 'flagClassroomMeetingRoomsDesc',
    titleAr: 'غرف الاجتماعات المحمية',
    titleEn: 'Protected Meeting Rooms',
    descriptionAr: 'السماح بإنشاء ومشاركة غرف الاجتماعات المشفرة داخل قسم الفصول.',
    descriptionEn: 'Allow creating and sharing encrypted meeting rooms in Classes.',
    category: 'classroom',
  },
  {
    key: 'classroom_course_groups',
    titleKey: 'flagClassroomCourseGroupsTitle',
    descriptionKey: 'flagClassroomCourseGroupsDesc',
    titleAr: 'مجموعات الدورات الموحدة',
    titleEn: 'Course Groups',
    descriptionAr: 'تفعيل إنشاء وإدارة مجموعات الطلاب الموحدة وجداولها.',
    descriptionEn: 'Enable creating and managing unified student course groups and schedules.',
    category: 'classroom',
  },
  {
    key: 'classroom_verified_reviews',
    titleKey: 'flagClassroomVerifiedReviewsTitle',
    descriptionKey: 'flagClassroomVerifiedReviewsDesc',
    titleAr: 'التقييمات الموثقة للجلسات',
    titleEn: 'Verified Session Reviews',
    descriptionAr: 'تفعيل إرسال وتعديل التقييمات الموثقة بعد إتمام الجلسات.',
    descriptionEn: 'Allow submitting verified multi-metric reviews after completed sessions.',
    category: 'classroom',
  },
] as const;

export const ALL_FEATURE_FLAG_KEYS: readonly FeatureFlagKey[] = FEATURE_FLAG_DESCRIPTORS.map(
  (d) => d.key
);

export const DEFAULT_FEATURE_FLAG_RULE: FeatureFlagRule = {
  enabled: true,
  rollout_percentage: 100,
  disabled_message_ar: '',
  disabled_message_en: '',
};

export function createDefaultFeatureFlagsMap(): Record<FeatureFlagKey, FeatureFlagRule> {
  return {
    marketplace_create_listing: { ...DEFAULT_FEATURE_FLAG_RULE },
    marketplace_booking: { ...DEFAULT_FEATURE_FLAG_RULE },
    marketplace_comments: { ...DEFAULT_FEATURE_FLAG_RULE },
    marketplace_ratings: { ...DEFAULT_FEATURE_FLAG_RULE },
    workspace_chats: { ...DEFAULT_FEATURE_FLAG_RULE },
    classroom_meeting_rooms: { ...DEFAULT_FEATURE_FLAG_RULE },
    classroom_course_groups: { ...DEFAULT_FEATURE_FLAG_RULE },
    classroom_verified_reviews: { ...DEFAULT_FEATURE_FLAG_RULE },
  };
}

export const DEFAULT_FEATURE_FLAGS_CONFIG: PlatformFeatureFlagsConfig = {
  flags: createDefaultFeatureFlagsMap(),
};

export const REMOTE_LIMIT_BOUNDS = {
  max_active_listings_per_user: { min: 1, max: 500, fallback: 50 },
  max_listing_price: { min: 0, max: 1_000_000, fallback: 100_000 },
  max_comments_per_listing: { min: 1, max: 500, fallback: 100 },
  max_group_members: { min: 1, max: 500, fallback: 100 },
  max_attachment_mb: { min: 1, max: 25, fallback: 10 },
} as const;

export const DEFAULT_REMOTE_VARIABLES_CONFIG: RemoteVariablesConfig = {
  announcement_enabled: false,
  announcement_tone: 'info',
  announcement_text_ar: '',
  announcement_text_en: '',
  announcement_link_url: '',
  announcement_link_label_ar: '',
  announcement_link_label_en: '',
  max_active_listings_per_user: REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.fallback,
  max_listing_price: REMOTE_LIMIT_BOUNDS.max_listing_price.fallback,
  max_comments_per_listing: REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
  max_group_members: REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
  max_attachment_mb: REMOTE_LIMIT_BOUNDS.max_attachment_mb.fallback,
  help_center_url: '',
  community_url: '',
  marketplace_notice_ar: '',
  marketplace_notice_en: '',
};

function clampText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  const chars = Array.from(trimmed);
  return chars.length <= maxLen ? trimmed : chars.slice(0, maxLen).join('');
}

export function getSafeRemoteNumber(
  val: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function getSafeRemoteHttpUrl(val: unknown, maxLen = 1000): string {
  const raw = clampText(val, maxLen);
  if (!raw) return '';
  if (/^(javascript|data|vbscript|file):/i.test(raw)) return '';
  if (!/^https?:\/\/.+/i.test(raw)) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return clampText(parsed.toString(), maxLen);
  } catch {
    return '';
  }
}

export function normalizeFeatureFlagRule(raw: unknown): FeatureFlagRule {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FEATURE_FLAG_RULE };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
  const rollout = getSafeRemoteNumber(obj.rollout_percentage, 100, 0, 100);
  const disabled_message_ar = clampText(obj.disabled_message_ar, 400);
  const disabled_message_en = clampText(obj.disabled_message_en, 400);
  return {
    enabled,
    rollout_percentage: rollout,
    ...(disabled_message_ar ? { disabled_message_ar } : {}),
    ...(disabled_message_en ? { disabled_message_en } : {}),
  };
}

export function normalizeFeatureFlagsConfig(raw: unknown): PlatformFeatureFlagsConfig {
  const defaults = createDefaultFeatureFlagsMap();
  if (!raw || typeof raw !== 'object') {
    return { flags: defaults };
  }
  const obj = raw as Record<string, unknown>;
  const rawFlags =
    obj.flags && typeof obj.flags === 'object' ? (obj.flags as Record<string, unknown>) : {};

  const flags = createDefaultFeatureFlagsMap();
  for (const key of ALL_FEATURE_FLAG_KEYS) {
    if (key in rawFlags) {
      flags[key] = normalizeFeatureFlagRule(rawFlags[key]);
    }
  }

  return {
    flags,
    updated_by: typeof obj.updated_by === 'string' ? obj.updated_by : undefined,
  };
}

export function normalizeRemoteVariablesConfig(raw: unknown): RemoteVariablesConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_REMOTE_VARIABLES_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const tone: RemoteAnnouncementTone =
    obj.announcement_tone === 'warning' || obj.announcement_tone === 'success'
      ? obj.announcement_tone
      : 'info';

  return {
    announcement_enabled: Boolean(obj.announcement_enabled),
    announcement_tone: tone,
    announcement_text_ar: clampText(obj.announcement_text_ar, 500),
    announcement_text_en: clampText(obj.announcement_text_en, 500),
    announcement_link_url: getSafeRemoteHttpUrl(obj.announcement_link_url, 1000),
    announcement_link_label_ar: clampText(obj.announcement_link_label_ar, 80),
    announcement_link_label_en: clampText(obj.announcement_link_label_en, 80),
    max_active_listings_per_user: getSafeRemoteNumber(
      obj.max_active_listings_per_user,
      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.fallback,
      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.min,
      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.max
    ),
    max_listing_price: getSafeRemoteNumber(
      obj.max_listing_price,
      REMOTE_LIMIT_BOUNDS.max_listing_price.fallback,
      REMOTE_LIMIT_BOUNDS.max_listing_price.min,
      REMOTE_LIMIT_BOUNDS.max_listing_price.max
    ),
    max_comments_per_listing: getSafeRemoteNumber(
      obj.max_comments_per_listing,
      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.min,
      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.max
    ),
    max_group_members: getSafeRemoteNumber(
      obj.max_group_members,
      REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
      REMOTE_LIMIT_BOUNDS.max_group_members.min,
      REMOTE_LIMIT_BOUNDS.max_group_members.max
    ),
    max_attachment_mb: getSafeRemoteNumber(
      obj.max_attachment_mb,
      REMOTE_LIMIT_BOUNDS.max_attachment_mb.fallback,
      REMOTE_LIMIT_BOUNDS.max_attachment_mb.min,
      REMOTE_LIMIT_BOUNDS.max_attachment_mb.max
    ),
    help_center_url: getSafeRemoteHttpUrl(obj.help_center_url, 1000),
    community_url: getSafeRemoteHttpUrl(obj.community_url, 1000),
    marketplace_notice_ar: clampText(obj.marketplace_notice_ar, 400),
    marketplace_notice_en: clampText(obj.marketplace_notice_en, 400),
    updated_by: typeof obj.updated_by === 'string' ? obj.updated_by : undefined,
  };
}

/**
 * Deterministic 0..99 bucket using FNV-1a 32-bit hash.
 * Combined with the feature key so different features stagger independently.
 */
export function computeRolloutBucket(seed: string): number {
  const input = seed || 'anonymous_seed';
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 100;
}

export function isFeatureEnabled(
  config: PlatformFeatureFlagsConfig | null | undefined,
  key: FeatureFlagKey,
  context?: {
    uid?: string | null;
    deviceId?: string | null;
  }
): boolean {
  const rule = config?.flags?.[key] ?? DEFAULT_FEATURE_FLAG_RULE;
  if (!rule.enabled) return false;
  const pct = getSafeRemoteNumber(rule.rollout_percentage, 100, 0, 100);
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  const actorId = context?.uid?.trim() || context?.deviceId?.trim() || 'guest';
  const bucket = computeRolloutBucket(`${key}:${actorId}`);
  return bucket < pct;
}

export function getFeatureFlagTitle(
  desc: Pick<FeatureFlagDescriptor, 'titleKey' | 'titleAr' | 'titleEn'>,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  return getTranslation(safeLang, desc.titleKey);
}

export function getFeatureFlagDescription(
  desc: Pick<FeatureFlagDescriptor, 'descriptionKey' | 'descriptionAr' | 'descriptionEn'>,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  return getTranslation(safeLang, desc.descriptionKey);
}

export function getFeatureDisabledMessage(
  config: PlatformFeatureFlagsConfig | null | undefined,
  key: FeatureFlagKey,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  const rule = config?.flags?.[key];
  const custom =
    safeLang === 'ar'
      ? rule?.disabled_message_ar?.trim()
      : rule?.disabled_message_en?.trim() || rule?.disabled_message_ar?.trim();
  if (custom) return custom;

  const desc = FEATURE_FLAG_DESCRIPTORS.find((d) => d.key === key);
  const label = desc
    ? getTranslation(safeLang, desc.titleKey)
    : getTranslation(safeLang, 'featureDisabledDefaultLabel');
  return getTranslation(safeLang, 'featureDisabledDefaultMsg', { feature: label });
}
