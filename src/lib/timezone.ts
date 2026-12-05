import { getTranslation } from '../i18n/translations';
import { normalizeAppLanguage } from './languages';

export type TimeZoneLang = string;

export function detectUserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && tz.trim().length > 0) {
      return tz.trim();
    }
  } catch {
    // Fallback to UTC when Intl timeZone is unavailable
  }
  return 'UTC';
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function resolveSafeTimeZone(preferredTimeZone?: string | null): string {
  if (preferredTimeZone && isValidTimeZone(preferredTimeZone)) {
    return preferredTimeZone.trim();
  }
  const detected = detectUserTimeZone();
  return isValidTimeZone(detected) ? detected : 'UTC';
}

export function parseUtcDate(value: unknown): Date | undefined {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value;
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      const d = (value as { toDate: () => Date }).toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : undefined;
    } catch {
      return undefined;
    }
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

export function toUtcIsoString(value?: Date | string | number | null): string | undefined {
  if (value === null || value === undefined) return undefined;
  const parsed = parseUtcDate(value);
  return parsed ? parsed.toISOString() : undefined;
}

export function formatTimeWithTimeZone(
  value: Date | string | number | null | undefined,
  lang: TimeZoneLang,
  timeZoneOverride?: string
): string {
  const date = parseUtcDate(value);
  if (!date) return getTranslation(normalizeAppLanguage(lang, 'en'), 'notSpecifiedLabel');
  const tz = resolveSafeTimeZone(timeZoneOverride);
  const locale = lang === 'ar' ? 'ar-EG' : lang === 'en' ? 'en-US' : lang || 'en-US';
  let timeText: string;
  try {
    timeText = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    }).format(date);
  } catch {
    timeText = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    }).format(date);
  }
  return `${timeText} (${tz})`;
}

export function formatDateTimeWithTimeZone(
  value: Date | string | number | null | undefined,
  lang: TimeZoneLang,
  timeZoneOverride?: string
): string {
  const date = parseUtcDate(value);
  if (!date) return getTranslation(normalizeAppLanguage(lang, 'en'), 'notSpecifiedLabel');
  const tz = resolveSafeTimeZone(timeZoneOverride);
  const locale = lang === 'ar' ? 'ar-EG' : lang === 'en' ? 'en-US' : lang || 'en-US';
  let dateTimeText: string;
  try {
    dateTimeText = new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    }).format(date);
  } catch {
    dateTimeText = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    }).format(date);
  }
  return `${dateTimeText} (${tz})`;
}
