import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Timestamp } from 'firebase/firestore';
import { getTranslation } from '../i18n/translations';
import { normalizeAppLanguage } from './languages';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

export function toDate(value: unknown): Date {
  if (value instanceof Date) {
    return isValidDate(value) ? value : new Date();
  }
  if (value instanceof Timestamp) {
    const parsed = value.toDate();
    return isValidDate(parsed) ? parsed : new Date();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      const parsed = (value as { toDate: () => Date }).toDate();
      if (isValidDate(parsed)) return parsed;
    } catch {
      return new Date();
    }
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (isValidDate(parsed)) return parsed;
  }
  return new Date();
}

export {
  detectUserTimeZone,
  isValidTimeZone,
  resolveSafeTimeZone,
  parseUtcDate,
  toUtcIsoString,
  formatTimeWithTimeZone,
  formatDateTimeWithTimeZone,
} from './timezone';

function resolveIntlLocale(lang: string): string {
  if (lang === 'ar') return 'ar-EG';
  if (lang === 'en') return 'en-US';
  return lang || 'en-US';
}

export function formatDateTime(date: Date, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (!isValidDate(date)) return getTranslation(safeLang, 'notSpecifiedLabel');
  try {
    return new Intl.DateTimeFormat(resolveIntlLocale(lang), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }
}

export function formatDateOnly(date: Date, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (!isValidDate(date)) return getTranslation(safeLang, 'notSpecifiedLabel');
  try {
    return new Intl.DateTimeFormat(resolveIntlLocale(lang), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  }
}

export function formatLocalizedList(
  items: readonly string[],
  lang: string,
  style: 'long' | 'short' | 'narrow' = 'short'
): string {
  const clean = items.map((item) => String(item || '').trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (typeof Intl !== 'undefined' && typeof Intl.ListFormat === 'function') {
    try {
      return new Intl.ListFormat(resolveIntlLocale(safeLang), {
        style,
        type: 'conjunction',
      }).format(clean);
    } catch {
      // Fallback below
    }
  }
  return clean.join(', ');
}

export function formatRelativeTimeAgo(
  date: Date,
  lang: string,
  nowMs: number = Date.now()
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (!isValidDate(date) || !Number.isFinite(nowMs)) {
    return getTranslation(safeLang, 'timeJustNow');
  }
  const diffMs = Math.max(0, nowMs - date.getTime());
  const mins = Math.floor(diffMs / 60000);

  if (mins < 1) {
    return getTranslation(safeLang, 'timeJustNow');
  }

  if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
    try {
      const rtf = new Intl.RelativeTimeFormat(resolveIntlLocale(safeLang), {
        numeric: 'auto',
      });
      if (mins < 60) return rtf.format(-mins, 'minute');
      const hours = Math.floor(mins / 60);
      if (hours < 24) return rtf.format(-hours, 'hour');
      const days = Math.floor(hours / 24);
      if (days < 7) return rtf.format(-days, 'day');
      if (days < 30) return rtf.format(-Math.max(1, Math.floor(days / 7)), 'week');
      if (days < 365) return rtf.format(-Math.min(11, Math.max(1, Math.floor(days / 30))), 'month');
      return rtf.format(-Math.max(1, Math.floor(days / 365)), 'year');
    } catch {
      // Fallback below if locale not supported by runtime ICU
    }
  }

  const hours = Math.floor(mins / 60);
  if (mins < 60) return `${mins}m`;
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.max(1, Math.floor(days / 7))}w`;
  if (days < 365) return `${Math.min(11, Math.max(1, Math.floor(days / 30)))}mo`;
  return `${Math.max(1, Math.floor(days / 365))}y`;
}

export function generateDocId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const timePart = Date.now().toString(36);
  return `${prefix}_${timePart}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function dateToDateInputValue(date?: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dateToTimeInputValue(date?: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function combineDateAndTime(dateStr: string, timeStr: string): Date | undefined {
  const cleanDate = dateStr.trim();
  if (!cleanDate) return undefined;
  const dateParts = cleanDate.split('-').map(Number);
  if (dateParts.length !== 3 || dateParts.some((n) => Number.isNaN(n))) return undefined;
  const [year, month, day] = dateParts;

  const cleanTime = timeStr.trim();
  let hours = 18;
  let minutes = 0;
  if (cleanTime) {
    const timeParts = cleanTime.split(':').map(Number);
    if (timeParts.length >= 2 && !Number.isNaN(timeParts[0]) && !Number.isNaN(timeParts[1])) {
      hours = Math.max(0, Math.min(23, timeParts[0]));
      minutes = Math.max(0, Math.min(59, timeParts[1]));
    }
  }
  const combined = new Date(year, month - 1, day, hours, minutes, 0, 0);
  return Number.isNaN(combined.getTime()) ? undefined : combined;
}

export function formatReminderLeadTime(minutes: number | undefined, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  const mins = Math.max(0, Math.round(minutes ?? 30));
  if (mins === 0) return getTranslation(safeLang, 'timeAtSession');
  if (mins < 60) {
    return getTranslation(safeLang, 'timeMinsBefore', { count: mins });
  }
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    return getTranslation(safeLang, 'timeHoursBefore', { count: hours });
  }
  const days = Math.round(hours / 24);
  return getTranslation(safeLang, 'timeDaysBefore', { count: days });
}
