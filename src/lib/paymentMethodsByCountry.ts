import { getTranslation, TranslationKey, TranslationParams } from '../i18n/translations';
import { PaymentReceivingGroup } from '../types/sila';
import { normalizeAppLanguage } from './languages';

export const MAX_PAYMENT_GROUPS = 15;
export const MAX_METHODS_PER_GROUP = 15;
export const MAX_COUNTRY_SCOPE_LENGTH = 160;
export const MAX_PAYMENT_METHOD_LENGTH = 160;

export interface DraftPaymentReceivingGroup {
  id: string;
  country: string;
  methods: string[];
  pendingMethod: string;
}

export interface PaymentReceivingValidationResult {
  valid: boolean;
  cleaned: PaymentReceivingGroup[];
  errorKey?: TranslationKey;
  errorParams?: TranslationParams;
  errorAr?: string;
  errorEn?: string;
}

let draftGroupCounter = 0;

export function createDraftGroupId(): string {
  draftGroupCounter += 1;
  return `prg_${Date.now().toString(36)}_${draftGroupCounter}`;
}

export function createEmptyDraftPaymentGroup(id?: string): DraftPaymentReceivingGroup {
  return {
    id: id || createDraftGroupId(),
    country: '',
    methods: [],
    pendingMethod: '',
  };
}

export function clampCodePoints(value: string, maxLen: number): string {
  return Array.from(value.trim()).slice(0, maxLen).join('').trim();
}

export function parsePaymentMethodsInput(raw: string): string[] {
  if (typeof raw !== 'string') return [];
  const parts = raw.split(/[,،;\n\r]+/);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const clean = clampCodePoints(part, MAX_PAYMENT_METHOD_LENGTH);
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= MAX_METHODS_PER_GROUP) break;
  }

  return result;
}

export function addPaymentMethodTags(existing: string[], rawInput: string): string[] {
  const incoming = parsePaymentMethodsInput(rawInput);
  if (incoming.length === 0) return existing;

  const seen = new Set(existing.map((m) => m.trim().toLocaleLowerCase()).filter(Boolean));
  const next = [...existing];

  for (const item of incoming) {
    if (next.length >= MAX_METHODS_PER_GROUP) break;
    const key = item.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(item);
  }

  return next;
}

export function removePaymentMethodTagAt(existing: string[], index: number): string[] {
  return existing.filter((_, idx) => idx !== index);
}

export function removePaymentMethodTag(existing: string[], methodToRemove: string): string[] {
  const targetKey = methodToRemove.trim().toLocaleLowerCase();
  return existing.filter((item) => item.trim().toLocaleLowerCase() !== targetKey);
}

export function commitDraftGroupPendingMethod(
  group: DraftPaymentReceivingGroup
): DraftPaymentReceivingGroup {
  const pending = group.pendingMethod ?? '';
  if (!pending.trim()) {
    return {
      ...group,
      pendingMethod: '',
    };
  }
  return {
    ...group,
    methods: addPaymentMethodTags(group.methods, pending),
    pendingMethod: '',
  };
}

export function toDraftPaymentReceivingGroups(
  groups?: PaymentReceivingGroup[] | null
): DraftPaymentReceivingGroup[] {
  if (!Array.isArray(groups) || groups.length === 0) return [];
  return normalizePaymentReceivingGroups(groups).map((g, idx) => ({
    id: `prg_init_${idx}_${createDraftGroupId()}`,
    country: g.country,
    methods: [...g.methods],
    pendingMethod: '',
  }));
}

export function normalizePaymentReceivingGroups(raw: unknown): PaymentReceivingGroup[] {
  if (!Array.isArray(raw)) return [];
  const normalized: PaymentReceivingGroup[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const country = clampCodePoints(
      typeof record.country === 'string' ? record.country : '',
      MAX_COUNTRY_SCOPE_LENGTH
    );
    if (!country) continue;

    let methods: string[] = [];
    if (Array.isArray(record.methods)) {
      const seen = new Set<string>();
      for (const m of record.methods) {
        if (typeof m !== 'string') continue;
        const cleanMethod = clampCodePoints(m, MAX_PAYMENT_METHOD_LENGTH);
        if (!cleanMethod) continue;
        const key = cleanMethod.toLocaleLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        methods.push(cleanMethod);
        if (methods.length >= MAX_METHODS_PER_GROUP) break;
      }
    } else if (typeof record.methods === 'string') {
      methods = parsePaymentMethodsInput(record.methods);
    }

    if (typeof record.pendingMethod === 'string' && record.pendingMethod.trim()) {
      methods = addPaymentMethodTags(methods, record.pendingMethod);
    }

    if (methods.length === 0) continue;

    normalized.push({
      country,
      methods,
    });
    if (normalized.length >= MAX_PAYMENT_GROUPS) break;
  }

  return normalized;
}

export function validatePaymentReceivingGroups(
  draftGroups: DraftPaymentReceivingGroup[]
): PaymentReceivingValidationResult {
  if (!Array.isArray(draftGroups) || draftGroups.length === 0) {
    return { valid: true, cleaned: [] };
  }

  const cleaned: PaymentReceivingGroup[] = [];

  for (let i = 0; i < draftGroups.length; i += 1) {
    const committed = commitDraftGroupPendingMethod(draftGroups[i]);
    const country = clampCodePoints(committed.country || '', MAX_COUNTRY_SCOPE_LENGTH);
    const methods = addPaymentMethodTags([], committed.methods.join(','));

    if (!country && methods.length === 0) {
      continue;
    }

    if (!country && methods.length > 0) {
      return {
        valid: false,
        cleaned: [],
        errorKey: 'paymentGroupsErrMissingCountry',
        errorParams: { index: i + 1 },
        errorAr: `يرجى كتابة الدولة أو النطاق الجغرافي للمجموعة رقم ${i + 1}، أو حذف المجموعة إذا لم تكن مطلوبة.`,
        errorEn: `Please enter the country or geographic scope for payment group #${i + 1}, or delete that group.`,
      };
    }

    if (country && methods.length === 0) {
      return {
        valid: false,
        cleaned: [],
        errorKey: 'paymentGroupsErrMissingMethods',
        errorParams: { country },
        errorAr: `يرجى إضافة طريقة استلام مدفوعات واحدة على الأقل للدولة/النطاق "${country}"، أو حذف المجموعة.`,
        errorEn: `Please add at least one payment receiving method for "${country}", or delete that group.`,
      };
    }

    if (cleaned.length >= MAX_PAYMENT_GROUPS) {
      return {
        valid: false,
        cleaned: [],
        errorKey: 'paymentGroupsErrMaxGroups',
        errorParams: { max: MAX_PAYMENT_GROUPS },
        errorAr: `الحد الأقصى هو ${MAX_PAYMENT_GROUPS} مجموعة للدول وطرق الدفع.`,
        errorEn: `Maximum ${MAX_PAYMENT_GROUPS} country and payment method groups allowed.`,
      };
    }

    cleaned.push({
      country,
      methods,
    });
  }

  return {
    valid: true,
    cleaned,
  };
}

export function formatPaymentReceivingGroupsError(
  check: PaymentReceivingValidationResult,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (check.errorKey) {
    return getTranslation(safeLang, check.errorKey, check.errorParams);
  }
  return safeLang === 'ar' ? check.errorAr || '' : check.errorEn || '';
}
