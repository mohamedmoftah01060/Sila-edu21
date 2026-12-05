export type AppLanguage =
  | 'ar'
  | 'en'
  | 'fr'
  | 'es'
  | 'de'
  | 'tr'
  | 'ru'
  | 'zh'
  | 'hi'
  | 'ur'
  | 'id'
  | 'ms'
  | 'pt'
  | 'it'
  | 'ja'
  | 'ko'
  | 'fa'
  | 'bn'
  | 'nl'
  | 'pl';

export type TextDirection = 'rtl' | 'ltr';

export interface SupportedLanguageMeta {
  code: AppLanguage;
  nativeName: string;
  englishName: string;
  dir: TextDirection;
}

export const LANGUAGE_STORAGE_KEY = 'sila_lang';
export const LANGUAGE_CONFIRMED_STORAGE_KEY = 'sila_language_confirmed_v1';

export const RTL_LANGUAGE_CODES: ReadonlySet<AppLanguage> = new Set<AppLanguage>([
  'ar',
  'ur',
  'fa',
]);

export const SUPPORTED_LANGUAGES: readonly SupportedLanguageMeta[] = [
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', dir: 'rtl' },
  { code: 'en', nativeName: 'English', englishName: 'English', dir: 'ltr' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', dir: 'ltr' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', dir: 'ltr' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', dir: 'ltr' },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', dir: 'ltr' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', dir: 'ltr' },
  { code: 'zh', nativeName: '中文', englishName: 'Chinese', dir: 'ltr' },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', dir: 'ltr' },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', dir: 'rtl' },
  { code: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', dir: 'ltr' },
  { code: 'ms', nativeName: 'Bahasa Melayu', englishName: 'Malay', dir: 'ltr' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', dir: 'ltr' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian', dir: 'ltr' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', dir: 'ltr' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', dir: 'ltr' },
  { code: 'fa', nativeName: 'فارسی', englishName: 'Persian', dir: 'rtl' },
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', dir: 'ltr' },
  { code: 'nl', nativeName: 'Nederlands', englishName: 'Dutch', dir: 'ltr' },
  { code: 'pl', nativeName: 'Polski', englishName: 'Polish', dir: 'ltr' },
] as const;

const LANGUAGE_BY_CODE = new Map<AppLanguage, SupportedLanguageMeta>(
  SUPPORTED_LANGUAGES.map((item) => [item.code, item])
);

export function isSupportedLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && LANGUAGE_BY_CODE.has(value as AppLanguage);
}

export function normalizeAppLanguage(
  raw: unknown,
  fallback: AppLanguage = 'en'
): AppLanguage {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return fallback;
  if (isSupportedLanguage(trimmed)) return trimmed;
  const base = trimmed.split(/[-_]/)[0];
  if (isSupportedLanguage(base)) return base;
  return fallback;
}

export function getLanguageDirection(code: AppLanguage): TextDirection {
  return RTL_LANGUAGE_CODES.has(code) ? 'rtl' : 'ltr';
}

export function isRtlLanguage(code: AppLanguage): boolean {
  return RTL_LANGUAGE_CODES.has(code);
}

export function getLanguageMeta(code: AppLanguage): SupportedLanguageMeta {
  return LANGUAGE_BY_CODE.get(code) ?? SUPPORTED_LANGUAGES[1];
}

export function filterSupportedLanguages(query: string): SupportedLanguageMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SUPPORTED_LANGUAGES];
  return SUPPORTED_LANGUAGES.filter(
    (item) =>
      item.nativeName.toLowerCase().includes(q) ||
      item.englishName.toLowerCase().includes(q) ||
      item.code.toLowerCase().includes(q)
  );
}

export function readStoredOrInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved && isSupportedLanguage(saved)) return saved;
    const browserLang = navigator.language || navigator.languages?.[0];
    if (browserLang) return normalizeAppLanguage(browserLang, 'en');
  } catch {
    // Ignore storage access restrictions
  }
  return 'en';
}

export function applyDocumentLanguageDirection(code: AppLanguage): TextDirection {
  const dir = getLanguageDirection(code);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = code;
    document.documentElement.dir = dir;
    if (document.body) {
      document.body.dir = dir;
    }
  }
  return dir;
}

