export type SubscriptionPlanType = 'none' | 'per_listing' | 'monthly' | 'annual';
export type SubscriptionStatusType = 'none' | 'pending_approval' | 'active' | 'expired' | 'rejected';

export interface SubscriptionDocLike {
  user_id?: unknown;
  plan_type?: unknown;
  status?: unknown;
  duration_days?: unknown;
  is_deleted?: unknown;
  credit_granted_at?: unknown;
}

export interface UserSubscriptionDocLike {
  uid?: unknown;
  role?: unknown;
  full_name?: unknown;
  avatar_url?: unknown;
  bio?: unknown;
  experiences?: unknown;
  certificates?: unknown;
  academy_licenses?: unknown;
  gender?: unknown;
  is_verified?: unknown;
  account_status?: unknown;
  is_deleted?: unknown;
  subscription_status?: unknown;
  subscription_plan?: unknown;
  listing_credits?: unknown;
  free_listings_used?: unknown;
  free_listings_override?: unknown;
  active_subscription_id?: unknown;
  credit_granted_subscription_ids?: unknown;
}

export interface SubscriptionSettingsDocLike {
  subscriptions_enabled?: unknown;
  free_listings_enabled?: unknown;
  free_listings_limit?: unknown;
  paid_listing_duration_unit?: unknown;
  monthly_duration_days?: unknown;
  annual_duration_days?: unknown;
}

export interface PublishOrRenewOfferInput {
  mode: 'create' | 'renew';
  listingId?: string;
  listing?: {
    sector?: unknown;
    title?: unknown;
    description?: unknown;
    session_format?: unknown;
    pricing_model?: unknown;
    price?: unknown;
    currency?: unknown;
    max_capacity?: unknown;
    schedule_days?: unknown;
    total_duration?: unknown;
    teaching_languages?: unknown;
    payment_receiving_groups?: unknown;
    listing_tier?: unknown;
  };
}

export interface SubscriptionAdminFirestoreLike {
  collection(name: string): {
    doc(id: string): { path?: string; id?: string };
  };
  runTransaction<T>(fn: (tx: SubscriptionAdminTxLike) => Promise<T>): Promise<T>;
}

export interface SubscriptionAdminTxLike {
  get(ref: { path?: string }): Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
  set(ref: { path?: string }, data: Record<string, unknown>, options?: { merge?: boolean }): unknown;
  update(ref: { path?: string }, data: Record<string, unknown>): unknown;
}

export class FunctionValidationError extends Error {
  readonly code: 'unauthenticated' | 'permission-denied' | 'invalid-argument' | 'failed-precondition' | 'not-found';

  constructor(
    code: 'unauthenticated' | 'permission-denied' | 'invalid-argument' | 'failed-precondition' | 'not-found',
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

const VALID_SECTORS = new Set(['academic', 'religious', 'vocational', 'soft_skills']);
const VALID_SESSION_FORMATS = new Set(['1_on_1', 'group']);
const VALID_PRICING_MODELS = new Set(['per_session', 'monthly', 'per_course']);
const ALLOWED_CURRENCIES = new Set(['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP', 'KWD', 'QAR']);

function clampStr(raw: unknown, maxLen: number): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function resolvePaidDurationForServer(
  settings: SubscriptionSettingsDocLike | undefined,
  userPlan: unknown
): { tier: 'monthly' | 'annual'; durationDays: number } {
  const monthlyDays = Math.max(
    1,
    Math.min(3650, Math.round(Number(settings?.monthly_duration_days ?? 30) || 30))
  );
  const annualDays = Math.max(
    1,
    Math.min(3650, Math.round(Number(settings?.annual_duration_days ?? 365) || 365))
  );
  const unit = settings?.paid_listing_duration_unit;
  if (unit === 'annual' || (unit === 'both' && userPlan === 'annual')) {
    return { tier: 'annual', durationDays: annualDays };
  }
  return { tier: 'monthly', durationDays: monthlyDays };
}

/**
 * Idempotent Admin SDK handler for activating a user's subscription & granting
 * listing_credits when an admin transitions `subscriptions/{subscriptionId}` to `'active'`.
 */
export async function applySubscriptionApprovalTransactional(params: {
  db: SubscriptionAdminFirestoreLike;
  subscriptionId: string;
  before: SubscriptionDocLike | undefined;
  after: SubscriptionDocLike | undefined;
  nowValue: unknown;
}): Promise<{ applied: boolean; reason?: string; nextStatus?: string; nextCredits?: number }> {
  const { db, subscriptionId, before, after, nowValue } = params;
  if (!after || after.status !== 'active') {
    return { applied: false, reason: 'not_active' };
  }
  if (before?.status === 'active') {
    return { applied: false, reason: 'already_active' };
  }
  if (after.is_deleted === true) {
    return { applied: false, reason: 'subscription_deleted' };
  }

  const targetUid = clampStr(after.user_id, 128);
  if (!isValidId(targetUid)) {
    return { applied: false, reason: 'invalid_user_id' };
  }

  const planType =
    after.plan_type === 'annual' || after.plan_type === 'monthly' || after.plan_type === 'per_listing'
      ? after.plan_type
      : 'monthly';

  const subRef = db.collection('subscriptions').doc(subscriptionId);
  const userRef = db.collection('users').doc(targetUid);

  return db.runTransaction(async (tx) => {
    const [subSnap, userSnap] = await Promise.all([tx.get(subRef), tx.get(userRef)]);
    if (!userSnap.exists) {
      return { applied: false, reason: 'user_not_found' };
    }

    const subData = (subSnap.exists ? subSnap.data() : after) as SubscriptionDocLike | undefined;
    if (subData?.status !== 'active' || subData?.is_deleted === true) {
      return { applied: false, reason: 'stale_subscription_state' };
    }
    if (subData?.credit_granted_at) {
      return { applied: false, reason: 'already_granted' };
    }

    const userData = (userSnap.data() ?? {}) as UserSubscriptionDocLike;
    if (userData.is_deleted === true || userData.account_status === 'banned') {
      return { applied: false, reason: 'user_blocked' };
    }

    const grantedSet = Array.isArray(userData.credit_granted_subscription_ids)
      ? userData.credit_granted_subscription_ids.map((v) => String(v))
      : [];
    if (grantedSet.includes(subscriptionId)) {
      return { applied: false, reason: 'already_in_user_ledger' };
    }

    const keepAnnualPlan =
      userData.subscription_status === 'active' && userData.subscription_plan === 'annual';
    const currentCredits = Math.max(0, Math.round(Number(userData.listing_credits ?? 0) || 0));
    const nextCredits = planType === 'annual' ? currentCredits : currentCredits + 1;

    const userPatch: Record<string, unknown> = {
      subscription_status: 'active',
      subscription_plan: keepAnnualPlan ? 'annual' : planType,
      is_verified: true,
      active_subscription_id: subscriptionId,
      updated_at: nowValue,
    };
    if (planType !== 'annual') {
      userPatch.listing_credits = nextCredits;
      userPatch.credit_granted_subscription_ids = [...grantedSet.slice(-99), subscriptionId];
    }

    tx.set(userRef, userPatch, { merge: true });
    if (subSnap.exists) {
      tx.set(subRef, { credit_granted_at: nowValue }, { merge: true });
    }
    return {
      applied: true,
      nextStatus: 'active',
      nextCredits,
    };
  });
}

export interface PublishOrRenewResult {
  ok: true;
  listingId: string;
  mode: 'create' | 'renew';
  consumed: 'credit' | 'free_quota' | 'none';
  listingTier: 'free' | 'monthly' | 'annual';
  durationDays: number | null;
  expiresAtIso: string | null;
  remainingCredits: number | null;
  freeListingsUsed: number | null;
}

export async function publishOrRenewOfferTransactional(params: {
  db: SubscriptionAdminFirestoreLike;
  callerUid: string;
  emailVerified: boolean;
  input: PublishOrRenewOfferInput;
  nowMs: number;
  nowValue: unknown;
  toTimestamp: (date: Date) => unknown;
  generateListingId: () => string;
}): Promise<PublishOrRenewResult> {
  const { db, callerUid, emailVerified, input, nowMs, nowValue, toTimestamp, generateListingId } = params;

  if (!isValidId(callerUid)) {
    throw new FunctionValidationError('unauthenticated', 'Authentication required.');
  }
  if (!emailVerified) {
    throw new FunctionValidationError('permission-denied', 'Verified email is required.');
  }
  if (input?.mode !== 'create' && input?.mode !== 'renew') {
    throw new FunctionValidationError('invalid-argument', 'Invalid offer mode.');
  }

  const userRef = db.collection('users').doc(callerUid);
  const settingsRef = db.collection('platform_settings').doc('subscriptions');
  const requestedListingId = clampStr(input.listingId, 128);
  const listingId =
    input.mode === 'renew'
      ? requestedListingId
      : isValidId(requestedListingId)
      ? requestedListingId
      : generateListingId();

  if (!isValidId(listingId)) {
    throw new FunctionValidationError('invalid-argument', 'Invalid listing identifier.');
  }

  const listingRef = db.collection('listings').doc(listingId);

  return db.runTransaction(async (tx) => {
    const [userSnap, settingsSnap, listingSnap] = await Promise.all([
      tx.get(userRef),
      tx.get(settingsRef),
      tx.get(listingRef),
    ]);

    if (!userSnap.exists) {
      throw new FunctionValidationError('failed-precondition', 'User profile not found.');
    }

    const userData = (userSnap.data() ?? {}) as UserSubscriptionDocLike;
    if (userData.is_deleted === true || userData.account_status === 'banned' || userData.account_status === 'suspended') {
      throw new FunctionValidationError('permission-denied', 'Account is restricted.');
    }

    const role = clampStr(userData.role, 32);
    if (role !== 'instructor' && role !== 'academy' && role !== 'super_admin') {
      throw new FunctionValidationError('permission-denied', 'Only instructors and academies can publish offers.');
    }

    const settings = (settingsSnap.exists ? settingsSnap.data() : undefined) as SubscriptionSettingsDocLike | undefined;
    const subscriptionsEnabled = settings?.subscriptions_enabled !== false;
    const freeListingsEnabled = settings?.free_listings_enabled === true;
    const globalFreeLimit = Math.max(
      0,
      Math.min(1000, Math.round(Number(settings?.free_listings_limit ?? 0) || 0))
    );

    const hasAnnual =
      userData.subscription_status === 'active' && userData.subscription_plan === 'annual';
    const hasLegacyMonthly =
      userData.subscription_status === 'active' &&
      (userData.subscription_plan === 'per_listing' || userData.subscription_plan === 'monthly') &&
      userData.listing_credits === undefined;
    const isAdminOrExempt = role === 'super_admin' || !subscriptionsEnabled;

    const currentCredits =
      userData.listing_credits !== undefined
        ? Math.max(0, Math.round(Number(userData.listing_credits) || 0))
        : 0;
    const freeOverride =
      typeof userData.free_listings_override === 'number' && userData.free_listings_override >= 0
        ? Math.round(userData.free_listings_override)
        : null;
    const effectiveFreeLimit = freeOverride !== null ? freeOverride : globalFreeLimit;
    const currentFreeUsed = Math.max(0, Math.round(Number(userData.free_listings_used ?? 0) || 0));

    if (input.mode === 'create') {
      if (listingSnap.exists) {
        throw new FunctionValidationError('failed-precondition', 'Listing already exists.');
      }
      const raw = input.listing;
      if (!raw || typeof raw !== 'object') {
        throw new FunctionValidationError('invalid-argument', 'Listing payload is required.');
      }
      const title = clampStr(raw.title, 2000);
      const description = clampStr(raw.description, 15000);
      const sector = clampStr(raw.sector, 40);
      const sessionFormat = clampStr(raw.session_format, 40);
      const pricingModel = clampStr(raw.pricing_model, 40);
      const totalDuration = clampStr(raw.total_duration, 80);
      const rawPrice = Number(raw.price);
      const rawCurrency = clampStr(raw.currency || 'EGP', 16).toUpperCase();
      const maxCapacity = Math.max(1, Math.min(500, Math.round(Number(raw.max_capacity) || 1)));

      if (title.length < 2 || description.length < 5 || totalDuration.length < 1) {
        throw new FunctionValidationError('invalid-argument', 'Title, description, and duration are required.');
      }
      if (!VALID_SECTORS.has(sector) || !VALID_SESSION_FORMATS.has(sessionFormat) || !VALID_PRICING_MODELS.has(pricingModel)) {
        throw new FunctionValidationError('invalid-argument', 'Invalid sector, format, or pricing model.');
      }
      if (!Number.isFinite(rawPrice) || rawPrice < 0 || rawPrice > 1000000 || !ALLOWED_CURRENCIES.has(rawCurrency)) {
        throw new FunctionValidationError('invalid-argument', 'Invalid listing price or currency.');
      }

      const scheduleDays = Array.isArray(raw.schedule_days)
        ? raw.schedule_days.map((d) => clampStr(d, 30)).filter(Boolean).slice(0, 7)
        : [];
      const teachingLanguages = Array.isArray(raw.teaching_languages)
        ? Array.from(new Set(raw.teaching_languages.map((l) => clampStr(l, 40)).filter(Boolean))).slice(0, 10)
        : [];
      const paymentGroups = Array.isArray(raw.payment_receiving_groups)
        ? raw.payment_receiving_groups.slice(0, 10)
        : [];

      const wantsFree = raw.listing_tier === 'free';
      let consumed: 'credit' | 'free_quota' | 'none' = 'none';
      let listingTier: 'free' | 'monthly' | 'annual' = 'monthly';
      let durationDays: number | null = null;
      let expiresAtDate: Date | null = null;
      let remainingCredits: number | null = userData.listing_credits !== undefined ? currentCredits : null;
      let nextFreeUsed: number | null = currentFreeUsed;

      if (isAdminOrExempt || hasAnnual || hasLegacyMonthly) {
        const dur = resolvePaidDurationForServer(settings, userData.subscription_plan);
        listingTier = dur.tier;
        durationDays = dur.durationDays;
        expiresAtDate = new Date(nowMs + durationDays * 86400000);
      } else if (wantsFree && freeListingsEnabled && currentFreeUsed < effectiveFreeLimit) {
        consumed = 'free_quota';
        listingTier = 'free';
        nextFreeUsed = currentFreeUsed + 1;
        tx.set(
          userRef,
          {
            free_listings_used: nextFreeUsed,
            updated_at: nowValue,
          },
          { merge: true }
        );
      } else if (userData.listing_credits !== undefined && currentCredits >= 1) {
        consumed = 'credit';
        remainingCredits = currentCredits - 1;
        const dur = resolvePaidDurationForServer(settings, userData.subscription_plan);
        listingTier = dur.tier;
        durationDays = dur.durationDays;
        expiresAtDate = new Date(nowMs + durationDays * 86400000);
        tx.set(
          userRef,
          {
            listing_credits: remainingCredits,
            subscription_status: remainingCredits > 0 ? 'active' : 'none',
            updated_at: nowValue,
          },
          { merge: true }
        );
      } else {
        throw new FunctionValidationError(
          'failed-precondition',
          'Insufficient listing credits or active subscription.'
        );
      }

      const creatorName = clampStr(userData.full_name, 120) || 'Sila edu Provider';
      const payload: Record<string, unknown> = {
        creator_id: callerUid,
        creator_name: creatorName.length >= 2 ? creatorName : 'Sila edu Provider',
        creator_role: role,
        creator_verified: Boolean(userData.is_verified),
        listing_type: 'offer',
        sector,
        title,
        description,
        session_format: sessionFormat,
        pricing_model: pricingModel,
        price: rawPrice,
        currency: rawCurrency,
        current_participants: 0,
        max_capacity: maxCapacity,
        schedule_days: scheduleDays.length > 0 ? scheduleDays : ['Flexible'],
        total_duration: totalDuration,
        teaching_languages: teachingLanguages,
        payment_receiving_groups: paymentGroups,
        status: 'active',
        listing_tier: listingTier,
        rating_avg: 0,
        rating_count: 0,
        created_at: nowValue,
        updated_at: nowValue,
      };
      if (durationDays !== null && expiresAtDate) {
        payload.duration_days = durationDays;
        payload.expires_at = toTimestamp(expiresAtDate);
      }
      if (typeof userData.avatar_url === 'string' && userData.avatar_url.trim()) {
        payload.creator_avatar_url = clampStr(userData.avatar_url, 250000);
      }
      if (typeof userData.bio === 'string' && userData.bio.trim()) {
        payload.creator_bio = clampStr(userData.bio, 3000);
      }
      if (typeof userData.experiences === 'string' && userData.experiences.trim()) {
        payload.creator_experiences = clampStr(userData.experiences, 2000);
      }
      if (typeof userData.certificates === 'string' && userData.certificates.trim()) {
        payload.creator_certificates = clampStr(userData.certificates, 2000);
      }
      if (typeof userData.academy_licenses === 'string' && userData.academy_licenses.trim()) {
        payload.creator_licenses = clampStr(userData.academy_licenses, 2000);
      }
      if (userData.gender === 'male' || userData.gender === 'female' || userData.gender === 'prefer_not_to_say') {
        payload.creator_gender = userData.gender;
      }

      tx.set(listingRef, payload);
      return {
        ok: true,
        listingId,
        mode: 'create',
        consumed,
        listingTier,
        durationDays,
        expiresAtIso: expiresAtDate ? expiresAtDate.toISOString() : null,
        remainingCredits,
        freeListingsUsed: nextFreeUsed,
      };
    }

    // Renew mode
    if (!listingSnap.exists) {
      throw new FunctionValidationError('not-found', 'Listing not found.');
    }
    const existingListing = (listingSnap.data() ?? {}) as Record<string, unknown>;
    if (existingListing.creator_id !== callerUid) {
      throw new FunctionValidationError('permission-denied', 'Only the listing owner can renew.');
    }
    if (existingListing.status === 'moderated' || existingListing.is_deleted === true) {
      throw new FunctionValidationError('failed-precondition', 'Moderated or deleted listings cannot be renewed.');
    }
    if (existingListing.listing_type !== 'offer') {
      throw new FunctionValidationError('invalid-argument', 'Only offer listings support paid renewal.');
    }

    let consumed: 'credit' | 'none' = 'none';
    let remainingCredits: number | null = userData.listing_credits !== undefined ? currentCredits : null;

    if (!(isAdminOrExempt || hasAnnual || hasLegacyMonthly)) {
      if (userData.listing_credits === undefined || currentCredits < 1) {
        throw new FunctionValidationError('failed-precondition', 'NO_RENEWAL_CREDIT');
      }
      consumed = 'credit';
      remainingCredits = currentCredits - 1;
      tx.set(
        userRef,
        {
          listing_credits: remainingCredits,
          subscription_status: remainingCredits > 0 ? 'active' : 'none',
          updated_at: nowValue,
        },
        { merge: true }
      );
    }

    const dur = resolvePaidDurationForServer(settings, userData.subscription_plan);
    const existingExp = existingListing.expires_at as { toDate?: () => Date } | Date | undefined;
    const existingExpMs =
      existingExp instanceof Date
        ? existingExp.getTime()
        : existingExp && typeof existingExp.toDate === 'function'
        ? existingExp.toDate().getTime()
        : 0;
    const baseMs = Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
    const nextExpiresAt = new Date(baseMs + dur.durationDays * 86400000);

    tx.update(listingRef, {
      listing_tier: dur.tier,
      duration_days: dur.durationDays,
      expires_at: toTimestamp(nextExpiresAt),
      status: 'active',
      updated_at: nowValue,
    });

    return {
      ok: true,
      listingId,
      mode: 'renew',
      consumed,
      listingTier: dur.tier,
      durationDays: dur.durationDays,
      expiresAtIso: nextExpiresAt.toISOString(),
      remainingCredits,
      freeListingsUsed: currentFreeUsed,
    };
  });
}
