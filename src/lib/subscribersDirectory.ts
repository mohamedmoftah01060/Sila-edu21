import { getTranslation, TranslationKey } from '../i18n/translations';
import {
  AccountStatus,
  Listing,
  ListingStatus,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  UserProfile,
  UserRole,
} from '../types/sila';
import { evaluateAccountRestriction } from './accountStatus';
import { normalizeAppLanguage } from './languages';
import { isListingExpired } from './listingQuotas';
import {
  validateListingStatusTransition,
  validateUserPlanActivationGuard,
} from './userRecovery';

export type SubscriberStatusFilter = 'all' | AccountStatus | 'deleted';

export type SubscriberPlanFilter =
  | 'all'
  | SubscriptionPlan
  | 'sub_active'
  | 'sub_pending'
  | 'sub_expired';

export interface PrivateContactSummary {
  email: string;
  phone: string;
  username?: string;
  recovery_code?: string;
}

export interface SubscriberDirectoryEntry {
  user: UserProfile;
  privateInfo?: PrivateContactSummary | null;
  listingsCount: number;
  activeListingsCount: number;
  subscriptionsCount: number;
}

export interface SubscriberDirectoryFilterOptions {
  searchQuery: string;
  statusFilter: SubscriberStatusFilter;
  planFilter: SubscriberPlanFilter;
  now?: Date;
}

export function filterSubscribersDirectory(
  entries: SubscriberDirectoryEntry[],
  options: SubscriberDirectoryFilterOptions
): SubscriberDirectoryEntry[] {
  const q = String(options.searchQuery || '')
    .trim()
    .toLowerCase();
  const qNoAt = q.startsWith('@') ? q.slice(1) : q;
  const now = options.now ?? new Date();

  return entries
    .filter((entry) => {
      const u = entry.user;
      if (options.statusFilter === 'deleted') {
        if (!u.is_deleted) return false;
      } else if (options.statusFilter !== 'all') {
        if (u.is_deleted) return false;
        const restriction = evaluateAccountRestriction(u, now);
        if (restriction.status !== options.statusFilter) return false;
      }

      if (options.planFilter === 'sub_active') {
        if (u.subscription_status !== 'active') return false;
      } else if (options.planFilter === 'sub_pending') {
        if (u.subscription_status !== 'pending_approval') return false;
      } else if (options.planFilter === 'sub_expired') {
        if (u.subscription_status !== 'expired') return false;
      } else if (options.planFilter !== 'all') {
        if (u.subscription_plan !== options.planFilter) return false;
      }

      if (!q) return true;

      const email = (entry.privateInfo?.email || '').toLowerCase();
      const phone = (entry.privateInfo?.phone || '').toLowerCase();
      const uname = (u.username || entry.privateInfo?.username || '').toLowerCase();
      const phoneDigits = phone.replace(/[\s\-()]+/g, '');
      const qDigits = q.replace(/[\s\-()]+/g, '');

      return (
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.uid || '').toLowerCase().includes(q) ||
        uname.includes(qNoAt) ||
        email.includes(q) ||
        phone.includes(q) ||
        (qDigits.length >= 3 && phoneDigits.includes(qDigits)) ||
        (u.city || '').toLowerCase().includes(q) ||
        (u.country || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => (b.user.created_at?.getTime?.() || 0) - (a.user.created_at?.getTime?.() || 0));
}

export interface PaginationResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export function paginateItems<T>(
  allItems: T[],
  requestedPage: number,
  requestedPageSize: number
): PaginationResult<T> {
  const pageSize = Math.max(1, Math.min(100, Math.round(requestedPageSize || 12)));
  const totalItems = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.max(1, Math.min(totalPages, Math.round(requestedPage || 1)));
  const sliceStart = (page - 1) * pageSize;
  const items = allItems.slice(sliceStart, sliceStart + pageSize);
  const startIndex = totalItems === 0 ? 0 : sliceStart + 1;
  const endIndex = totalItems === 0 ? 0 : sliceStart + items.length;

  return {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}

export interface FieldDiffRow {
  field: string;
  labelKey?: TranslationKey;
  labelAr: string;
  labelEn: string;
  before: string;
  after: string;
}

export function formatSubscriberFieldDiffLabel(
  row: Pick<FieldDiffRow, 'labelKey' | 'labelAr' | 'labelEn'>,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (row.labelKey) {
    return getTranslation(safeLang, row.labelKey);
  }
  return safeLang === 'ar' ? row.labelAr : row.labelEn;
}

export function formatSubscriberEditError(
  res: { errorKey?: TranslationKey; errorAr?: string; errorEn?: string },
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (res.errorKey) {
    return getTranslation(safeLang, res.errorKey);
  }
  return safeLang === 'ar' ? res.errorAr || res.errorEn || '' : res.errorEn || res.errorAr || '';
}

export interface SubscriberProfileEditDraft {
  full_name: string;
  country: string;
  city: string;
  bio: string;
  role: UserRole;
  is_verified: boolean;
  subscription_status: SubscriptionStatus;
  subscription_plan: SubscriptionPlan;
  listing_credits: number;
  free_listings_override: number;
  free_listings_used: number;
}

export interface SubscriberProfileEditPreviewResult {
  valid: boolean;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
  diffs: FieldDiffRow[];
  sanitized: SubscriberProfileEditDraft;
}

export function buildSubscriberProfileEditPreview(params: {
  currentUser: UserProfile;
  draft: SubscriberProfileEditDraft;
  actingAdminUid: string;
  subscriptions?: SubscriptionRecord[];
  nowMs?: number;
}): SubscriberProfileEditPreviewResult {
  const { currentUser, draft, actingAdminUid, subscriptions, nowMs } = params;
  const cleanName = String(draft.full_name || '').trim();
  const cleanCountry = String(draft.country || '').trim();
  const cleanCity = String(draft.city || '').trim();
  const cleanBio = String(draft.bio || '').trim();

  const sanitized: SubscriberProfileEditDraft = {
    full_name: cleanName,
    country: cleanCountry,
    city: cleanCity,
    bio: cleanBio,
    role: draft.role,
    is_verified: Boolean(draft.is_verified),
    subscription_status: draft.subscription_status,
    subscription_plan: draft.subscription_plan,
    listing_credits: Math.max(0, Math.min(1000, Math.round(Number(draft.listing_credits) || 0))),
    free_listings_override: Math.max(
      -1,
      Math.min(1000, Math.round(Number(draft.free_listings_override)))
    ),
    free_listings_used: Math.max(
      0,
      Math.min(10000, Math.round(Number(draft.free_listings_used) || 0))
    ),
  };

  if (Number.isNaN(sanitized.free_listings_override)) {
    sanitized.free_listings_override = -1;
  }

  if (cleanName.length < 2 || cleanName.length > 480) {
    return {
      valid: false,
      errorKey: 'subscriberErrNameLen',
      errorAr: 'الاسم الكامل يجب أن يكون بين 2 و 480 حرفاً.',
      errorEn: 'Full name must be between 2 and 480 characters.',
      diffs: [],
      sanitized,
    };
  }
  if (cleanCountry.length > 160 || cleanCity.length > 160) {
    return {
      valid: false,
      errorKey: 'subscriberErrLocationLen',
      errorAr: 'الدولة والمدينة يجب ألا يتجاوزا 160 حرفاً.',
      errorEn: 'Country and city must be 160 characters or fewer.',
      diffs: [],
      sanitized,
    };
  }
  if (cleanBio.length > 12000) {
    return {
      valid: false,
      errorKey: 'subscriberErrBioLen',
      errorAr: 'النبذة التعريفية تتجاوز الحد الأقصى المسموح (12000 حرف).',
      errorEn: 'Bio exceeds maximum allowed length (12000 chars).',
      diffs: [],
      sanitized,
    };
  }
  if (currentUser.uid === actingAdminUid && sanitized.role !== 'super_admin') {
    return {
      valid: false,
      errorKey: 'subscriberErrDemoteSelf',
      errorAr: 'لا يمكن خفض صلاحية حساب الأدمن الحالي.',
      errorEn: 'Cannot demote current Super Admin account.',
      diffs: [],
      sanitized,
    };
  }

  if (
    sanitized.subscription_status === 'active' &&
    (currentUser.subscription_status !== 'active' ||
      currentUser.subscription_plan !== sanitized.subscription_plan)
  ) {
    const planGuard = validateUserPlanActivationGuard({
      targetUser: currentUser,
      nextStatus: sanitized.subscription_status,
      nextPlan: sanitized.subscription_plan,
      subscriptions,
      nowMs,
    });
    if (!planGuard.allowed) {
      return {
        valid: false,
        errorKey: planGuard.errorKey,
        errorAr: planGuard.errorAr,
        errorEn: planGuard.errorEn,
        diffs: [],
        sanitized,
      };
    }
  }

  const diffs: FieldDiffRow[] = [];
  const pushDiff = (
    field: string,
    labelKey: TranslationKey,
    labelAr: string,
    labelEn: string,
    beforeVal: unknown,
    afterVal: unknown
  ) => {
    const b = String(beforeVal ?? '');
    const a = String(afterVal ?? '');
    if (b !== a) {
      diffs.push({ field, labelKey, labelAr, labelEn, before: b, after: a });
    }
  };

  pushDiff('full_name', 'diffFieldFullName', 'الاسم الكامل', 'Full Name', currentUser.full_name, sanitized.full_name);
  pushDiff('country', 'diffFieldCountry', 'الدولة', 'Country', currentUser.country, sanitized.country);
  pushDiff('city', 'diffFieldCity', 'المدينة', 'City', currentUser.city, sanitized.city);
  pushDiff('bio', 'diffFieldBio', 'النبذة', 'Bio', currentUser.bio || '', sanitized.bio);
  pushDiff('role', 'diffFieldRole', 'الدور', 'Role', currentUser.role, sanitized.role);
  pushDiff(
    'is_verified',
    'diffFieldVerified',
    'حالة التوثيق',
    'Verified',
    Boolean(currentUser.is_verified),
    sanitized.is_verified
  );
  pushDiff(
    'subscription_status',
    'diffFieldSubStatus',
    'حالة الاشتراك',
    'Subscription Status',
    currentUser.subscription_status,
    sanitized.subscription_status
  );
  pushDiff(
    'subscription_plan',
    'diffFieldSubPlan',
    'نوع الباقة',
    'Subscription Plan',
    currentUser.subscription_plan,
    sanitized.subscription_plan
  );
  pushDiff(
    'listing_credits',
    'diffFieldCredits',
    'رصيد الإعلانات',
    'Listing Credits',
    Number(currentUser.listing_credits ?? 0),
    sanitized.listing_credits
  );
  pushDiff(
    'free_listings_override',
    'diffFieldFreeOverride',
    'تخصيص المجاني',
    'Free Quota Override',
    Number(currentUser.free_listings_override ?? -1),
    sanitized.free_listings_override
  );
  pushDiff(
    'free_listings_used',
    'diffFieldFreeUsed',
    'المجاني المستخدم',
    'Free Used',
    Number(currentUser.free_listings_used ?? 0),
    sanitized.free_listings_used
  );

  if (diffs.length === 0) {
    return {
      valid: false,
      errorKey: 'subscriberErrNoChanges',
      errorAr: 'لم يتم إجراء أي تغييرات على بيانات المشترك.',
      errorEn: 'No changes detected to save.',
      diffs: [],
      sanitized,
    };
  }

  return {
    valid: true,
    diffs,
    sanitized,
  };
}

export interface ListingEditDraft {
  title: string;
  description: string;
  status: ListingStatus;
}

export interface ListingEditPreviewResult {
  valid: boolean;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
  diffs: FieldDiffRow[];
  sanitized: ListingEditDraft;
  isExpiredAd: boolean;
}

export function buildListingEditPreview(params: {
  listing: Listing;
  draft: ListingEditDraft;
  ownerProfile?: UserProfile | null;
  nowMs?: number;
}): ListingEditPreviewResult {
  const nowMs = params.nowMs ?? Date.now();
  const cleanTitle = String(params.draft.title || '').trim();
  const cleanDescription = String(params.draft.description || '').trim();
  const sanitized: ListingEditDraft = {
    title: cleanTitle,
    description: cleanDescription,
    status: params.draft.status,
  };
  const isExpiredAd = isListingExpired(params.listing, nowMs);

  if (cleanTitle.length < 2 || cleanTitle.length > 8000) {
    return {
      valid: false,
      errorKey: 'listingEditErrTitleLen',
      errorAr: 'عنوان الإعلان يجب أن يكون حرفين على الأقل.',
      errorEn: 'Listing title must be at least 2 characters.',
      diffs: [],
      sanitized,
      isExpiredAd,
    };
  }
  if (cleanDescription.length < 5 || cleanDescription.length > 60000) {
    return {
      valid: false,
      errorKey: 'listingEditErrDescLen',
      errorAr: 'وصف الإعلان يجب أن يكون 5 أحرف على الأقل.',
      errorEn: 'Listing description must be at least 5 characters.',
      diffs: [],
      sanitized,
      isExpiredAd,
    };
  }

  if (sanitized.status !== params.listing.status) {
    const transition = validateListingStatusTransition({
      listing: params.listing,
      nextStatus: sanitized.status,
      ownerProfile: params.ownerProfile,
      isAdminActor: true,
      nowMs,
    });
    if (!transition.allowed) {
      return {
        valid: false,
        errorKey: transition.errorKey,
        errorAr: transition.errorAr,
        errorEn: transition.errorEn,
        diffs: [],
        sanitized,
        isExpiredAd,
      };
    }
  }

  const diffs: FieldDiffRow[] = [];
  if (params.listing.title !== sanitized.title) {
    diffs.push({
      field: 'title',
      labelKey: 'diffFieldTitle',
      labelAr: 'العنوان',
      labelEn: 'Title',
      before: params.listing.title,
      after: sanitized.title,
    });
  }
  if (params.listing.description !== sanitized.description) {
    diffs.push({
      field: 'description',
      labelKey: 'diffFieldDescription',
      labelAr: 'الوصف',
      labelEn: 'Description',
      before: params.listing.description.slice(0, 80),
      after: sanitized.description.slice(0, 80),
    });
  }
  if (params.listing.status !== sanitized.status) {
    diffs.push({
      field: 'status',
      labelKey: 'diffFieldStatus',
      labelAr: 'حالة الإعلان',
      labelEn: 'Status',
      before: params.listing.status,
      after: sanitized.status,
    });
  }

  if (diffs.length === 0) {
    return {
      valid: false,
      errorKey: 'listingEditErrNoChanges',
      errorAr: 'لم يتم إجراء أي تغييرات على الإعلان.',
      errorEn: 'No changes detected on this listing.',
      diffs: [],
      sanitized,
      isExpiredAd,
    };
  }

  return {
    valid: true,
    diffs,
    sanitized,
    isExpiredAd,
  };
}

export function countSubscriberStats(
  users: UserProfile[],
  subscriptions: SubscriptionRecord[],
  now = new Date()
): {
  total: number;
  active: number;
  suspendedOrBanned: number;
  softDeleted: number;
  paidSubscribers: number;
  pendingSubApprovals: number;
} {
  let active = 0;
  let suspendedOrBanned = 0;
  let softDeleted = 0;
  let paidSubscribers = 0;

  for (const u of users) {
    if (u.is_deleted) {
      softDeleted += 1;
    } else if (evaluateAccountRestriction(u, now).restricted) {
      suspendedOrBanned += 1;
    } else {
      active += 1;
    }
    if (u.subscription_status === 'active' && u.subscription_plan !== 'none') {
      paidSubscribers += 1;
    }
  }

  const pendingSubApprovals = subscriptions.filter(
    (s) => !s.is_deleted && s.status === 'pending_approval'
  ).length;

  return {
    total: users.length,
    active,
    suspendedOrBanned,
    softDeleted,
    paidSubscribers,
    pendingSubApprovals,
  };
}
