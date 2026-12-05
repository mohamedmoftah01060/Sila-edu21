import { SUPPORTED_LANGUAGES, AppLanguage, getLanguageDirection } from './languages';
import { getTranslation, TranslationKey } from '../i18n/translations';

export const CANONICAL_WEEKDAYS = [
  'Sat',
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
] as const;

export type CanonicalWeekday = (typeof CANONICAL_WEEKDAYS)[number];

export const FLEXIBLE_SCHEDULE_KEY = 'Flexible' as const;

const WEEKDAY_KEY_BY_CANONICAL: Record<CanonicalWeekday, TranslationKey> = {
  Sat: 'weekdaySat',
  Sun: 'weekdaySun',
  Mon: 'weekdayMon',
  Tue: 'weekdayTue',
  Wed: 'weekdayWed',
  Thu: 'weekdayThu',
  Fri: 'weekdayFri',
};

const WEEKDAY_ALIAS_MAP: Record<string, CanonicalWeekday> = {
  sat: 'Sat',
  saturday: 'Sat',
  السبت: 'Sat',
  سبت: 'Sat',
  sun: 'Sun',
  sunday: 'Sun',
  الاحد: 'Sun',
  الأحد: 'Sun',
  احد: 'Sun',
  أحد: 'Sun',
  mon: 'Mon',
  monday: 'Mon',
  الاثنين: 'Mon',
  الإثنين: 'Mon',
  اثنين: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  الثلاثاء: 'Tue',
  ثلاثاء: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  الاربعاء: 'Wed',
  الأربعاء: 'Wed',
  اربعاء: 'Wed',
  أربعاء: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  الخميس: 'Thu',
  خميس: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  الجمعة: 'Fri',
  جمعة: 'Fri',
  جمعه: 'Fri',
};

const FLEXIBLE_ALIASES = new Set<string>([
  'flexible',
  'مرن',
  'مواعيد مرنة',
  'flexible schedule',
]);

let localizedWeekdayAliases: Record<string, CanonicalWeekday> | null = null;
let localizedFlexibleAliases: Set<string> | null = null;

function cleanScheduleToken(raw: string): string {
  return raw.trim().replace(/[.:،,]+/g, '').toLowerCase();
}

function getLocalizedWeekdayAliasMap(): Record<string, CanonicalWeekday> {
  if (localizedWeekdayAliases) return localizedWeekdayAliases;
  const map: Record<string, CanonicalWeekday> = { ...WEEKDAY_ALIAS_MAP };
  for (const langItem of SUPPORTED_LANGUAGES) {
    for (const canonical of CANONICAL_WEEKDAYS) {
      const translated = cleanScheduleToken(
        getTranslation(langItem.code, WEEKDAY_KEY_BY_CANONICAL[canonical])
      );
      if (translated && !(translated in map)) {
        map[translated] = canonical;
      }
    }
  }
  localizedWeekdayAliases = map;
  return map;
}

function getLocalizedFlexibleAliases(): Set<string> {
  if (localizedFlexibleAliases) return localizedFlexibleAliases;
  const set = new Set<string>(FLEXIBLE_ALIASES);
  for (const langItem of SUPPORTED_LANGUAGES) {
    const translated = cleanScheduleToken(
      getTranslation(langItem.code, 'flexibleScheduleLabel')
    );
    if (translated) {
      set.add(translated);
    }
  }
  localizedFlexibleAliases = set;
  return set;
}

export function normalizeWeekdayKey(raw: unknown): CanonicalWeekday | null {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    const byJsIndex: CanonicalWeekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return byJsIndex[raw] ?? null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = cleanScheduleToken(raw);
  if (!cleaned) return null;
  return getLocalizedWeekdayAliasMap()[cleaned] ?? null;
}

export function isFlexibleScheduleToken(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const cleaned = cleanScheduleToken(raw);
  if (!cleaned) return false;
  return getLocalizedFlexibleAliases().has(cleaned);
}

export function normalizeScheduleDayToken(raw: unknown): string {
  const weekday = normalizeWeekdayKey(raw);
  if (weekday) return weekday;
  if (isFlexibleScheduleToken(raw)) return FLEXIBLE_SCHEDULE_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function normalizeScheduleDays(days: unknown): string[] {
  if (!Array.isArray(days)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of days) {
    const token = normalizeScheduleDayToken(raw);
    if (!token || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

export function parseScheduleDaysInput(raw: string): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  if (isFlexibleScheduleToken(trimmed)) {
    return [FLEXIBLE_SCHEDULE_KEY];
  }
  const parts = trimmed
    .split(/[,،/·\n|]+/)
    .map((part) => normalizeScheduleDayToken(part))
    .filter(Boolean);
  return normalizeScheduleDays(parts);
}

export function formatScheduleDayLabel(raw: string, lang: AppLanguage): string {
  const weekday = normalizeWeekdayKey(raw);
  if (weekday) {
    return getTranslation(lang, WEEKDAY_KEY_BY_CANONICAL[weekday]);
  }
  if (isFlexibleScheduleToken(raw)) {
    return getTranslation(lang, 'flexibleScheduleLabel');
  }
  return String(raw || '').trim();
}

export function formatScheduleDays(
  days: unknown,
  lang: AppLanguage,
  separator = ' · ',
  fallbackKey: TranslationKey | null = null
): string {
  const normalized = normalizeScheduleDays(days);
  if (normalized.length === 0) {
    return fallbackKey ? getTranslation(lang, fallbackKey) : '';
  }
  return normalized.map((day) => formatScheduleDayLabel(day, lang)).join(separator);
}

export function formatScheduleDaysForInput(days: unknown, lang: AppLanguage): string {
  const sep = getLanguageDirection(lang) === 'rtl' ? '، ' : ', ';
  return formatScheduleDays(days, lang, sep, null);
}
