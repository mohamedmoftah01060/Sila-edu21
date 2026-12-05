import { CourseGroup, GroupInvitePreview, Listing } from '../types/sila';
import { toDate } from './utils';
import { parseUtcDate, toUtcIsoString } from './timezone';

const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GROUP_INVITE_REGEX = /^GRP-[A-Z0-9]{4,10}$/;

function clampText(raw: string | undefined | null, maxLen: number): string {
  const clean = (raw || '').trim().replace(/\s+/g, ' ');
  return clean.length > maxLen ? clean.slice(0, maxLen).trim() : clean;
}

export function generateGroupInviteCode(length = 10): string {
  const safeLen = Math.max(4, Math.min(10, Math.floor(length)));
  let suffix = '';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(safeLen);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < safeLen; i++) {
      suffix += INVITE_CODE_ALPHABET[bytes[i] % INVITE_CODE_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < safeLen; i++) {
      const idx = Math.floor(Math.random() * INVITE_CODE_ALPHABET.length);
      suffix += INVITE_CODE_ALPHABET[idx];
    }
  }
  return `GRP-${suffix}`;
}

export function normalizeGroupInviteCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  if (candidate.includes('invite=')) {
    try {
      const parsedUrl = candidate.startsWith('http://') || candidate.startsWith('https://')
        ? new URL(candidate)
        : new URL(candidate.startsWith('?') ? `https://sila.local/${candidate}` : `https://sila.local/?${candidate.replace(/^\?/, '')}`);
      const param = parsedUrl.searchParams.get('invite');
      if (param) {
        candidate = param.trim();
      }
    } catch {
      const match = candidate.match(/[?&]?invite=([^&#\s]+)/i);
      if (match && match[1]) {
        try {
          candidate = decodeURIComponent(match[1]).trim();
        } catch {
          candidate = match[1].trim();
        }
      }
    }
  }

  candidate = candidate
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, '')
    .toUpperCase();

  if (/^GRP[A-Z0-9]{4,10}$/.test(candidate)) {
    candidate = `GRP-${candidate.slice(3)}`;
  }

  return GROUP_INVITE_REGEX.test(candidate) ? candidate : null;
}

export function isValidGroupInviteCodeFormat(raw: string | null | undefined): boolean {
  return normalizeGroupInviteCode(raw) !== null;
}

export function extractInviteCodeFromSearch(search: string | null | undefined): string | null {
  if (!search || typeof search !== 'string') return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    return normalizeGroupInviteCode(params.get('invite'));
  } catch {
    return null;
  }
}

export function buildGroupInviteUrl(code: string | null | undefined, origin?: string): string {
  const normalized = normalizeGroupInviteCode(code);
  if (!normalized) return '';
  const safeOrigin = (
    origin ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  ).replace(/\/+$/, '');
  if (!safeOrigin) {
    return `/?invite=${encodeURIComponent(normalized)}`;
  }
  return `${safeOrigin}/?invite=${encodeURIComponent(normalized)}`;
}

export function canManageGroupInvite(
  group: Pick<CourseGroup, 'provider_id' | 'assigned_teacher_uid'> | null | undefined,
  uid: string | null | undefined
): boolean {
  if (!group || !uid) return false;
  return group.provider_id === uid || Boolean(group.assigned_teacher_uid && group.assigned_teacher_uid === uid);
}

export function isGroupInviteUsable(
  invite: Pick<GroupInvitePreview, 'code' | 'isActive'> | null | undefined
): boolean {
  if (!invite) return false;
  return Boolean(invite.isActive && normalizeGroupInviteCode(invite.code));
}

export function buildGroupInvitePreviewPayload(params: {
  code: string;
  groupId: string;
  providerId: string;
  providerName: string;
  teacherUid?: string;
  teacherName?: string;
  title: string;
  listing?: Pick<Listing, 'id' | 'title' | 'price' | 'currency' | 'pricing_model'> | null;
  listingId?: string;
  listingTitle?: string;
  workingDays: string[];
  workingHours: string;
  nextSessionAt?: Date | null;
  nextSessionUtcIso?: string;
  durationMinutes?: number;
  price?: number;
  currency?: string;
  pricingModel?: Listing['pricing_model'];
  isActive: boolean;
  usesCount?: number;
}): Record<string, unknown> {
  const code = normalizeGroupInviteCode(params.code);
  if (!code) {
    throw new Error('Invalid group invite code.');
  }
  const safeDays = params.workingDays
    .map((d) => clampText(d, 40))
    .filter(Boolean)
    .slice(0, 7);

  const safeTitle = clampText(params.title, 160) || 'Course Group';
  const safeProviderName = clampText(params.providerName, 120) || 'Academy';
  const safeHours = clampText(params.workingHours, 160) || '-';

  const payload: Record<string, unknown> = {
    code,
    groupId: params.groupId,
    providerId: params.providerId,
    providerName: safeProviderName,
    title: safeTitle,
    workingDays: safeDays.length > 0 ? safeDays : ['Sat'],
    workingHours: safeHours,
    isActive: Boolean(params.isActive),
    usesCount: Math.max(0, Math.floor(Number(params.usesCount ?? 0) || 0)),
  };

  if (params.teacherUid) {
    payload.teacherUid = params.teacherUid;
  }
  if (params.teacherName) {
    const cleanTeacher = clampText(params.teacherName, 120);
    if (cleanTeacher) payload.teacherName = cleanTeacher;
  }

  const effectiveListingId = params.listing?.id || params.listingId;
  const effectiveListingTitle = params.listing?.title || params.listingTitle;
  if (effectiveListingId) {
    payload.listingId = effectiveListingId;
  }
  if (effectiveListingTitle) {
    const cleanListingTitle = clampText(effectiveListingTitle, 160);
    if (cleanListingTitle) payload.listingTitle = cleanListingTitle;
  }

  const nextUtc =
    params.nextSessionUtcIso ||
    (params.nextSessionAt ? toUtcIsoString(params.nextSessionAt) : undefined);
  if (nextUtc) {
    payload.nextSessionUtcIso = nextUtc.slice(0, 64);
  }
  if (
    params.durationMinutes !== undefined &&
    Number.isFinite(params.durationMinutes) &&
    params.durationMinutes >= 15 &&
    params.durationMinutes <= 480
  ) {
    payload.durationMinutes = Math.round(params.durationMinutes);
  }

  const rawPrice = params.listing?.price ?? params.price;
  if (rawPrice !== undefined && Number.isFinite(Number(rawPrice)) && Number(rawPrice) >= 0) {
    payload.price = Math.min(1000000, Number(rawPrice));
  }
  const rawCurrency = params.listing?.currency || params.currency;
  if (rawCurrency) {
    const cleanCurr = clampText(rawCurrency, 12).toUpperCase();
    if (cleanCurr) payload.currency = cleanCurr;
  }
  const rawPricingModel = params.listing?.pricing_model || params.pricingModel;
  if (
    rawPricingModel === 'per_session' ||
    rawPricingModel === 'monthly' ||
    rawPricingModel === 'full_course' ||
    rawPricingModel === 'negotiable'
  ) {
    payload.pricingModel = rawPricingModel;
  }

  return payload;
}

export function parseGroupInviteDoc(
  docId: string,
  data: Record<string, unknown>
): GroupInvitePreview {
  const code = normalizeGroupInviteCode(String(data.code || docId)) || docId.toUpperCase();
  const nextUtc = data.nextSessionUtcIso ? String(data.nextSessionUtcIso) : undefined;
  return {
    code,
    groupId: String(data.groupId || ''),
    providerId: String(data.providerId || ''),
    providerName: String(data.providerName || ''),
    teacherUid: data.teacherUid ? String(data.teacherUid) : undefined,
    teacherName: data.teacherName ? String(data.teacherName) : undefined,
    title: String(data.title || ''),
    listingId: data.listingId ? String(data.listingId) : undefined,
    listingTitle: data.listingTitle ? String(data.listingTitle) : undefined,
    workingDays: Array.isArray(data.workingDays) ? data.workingDays.map(String) : [],
    workingHours: String(data.workingHours || ''),
    nextSessionUtcIso: nextUtc,
    nextSessionAt: nextUtc ? parseUtcDate(nextUtc) : undefined,
    durationMinutes:
      data.durationMinutes !== undefined ? Number(data.durationMinutes) : undefined,
    price: data.price !== undefined ? Number(data.price) : undefined,
    currency: data.currency ? String(data.currency) : undefined,
    pricingModel:
      data.pricingModel === 'per_session' ||
      data.pricingModel === 'monthly' ||
      data.pricingModel === 'full_course' ||
      data.pricingModel === 'negotiable'
        ? data.pricingModel
        : undefined,
    isActive: data.isActive !== false,
    usesCount: Math.max(0, Number(data.usesCount ?? 0) || 0),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}
