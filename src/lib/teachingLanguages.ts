import type { Lang } from '../i18n/translations';

export interface TeachingLanguageOption {
  code: string;
  ar: string;
  en: string;
}

export const TEACHING_LANGUAGE_OPTIONS: TeachingLanguageOption[] = [
  { code: 'ar', ar: 'العربية', en: 'Arabic' },
  { code: 'en', ar: 'الإنجليزية', en: 'English' },
  { code: 'fr', ar: 'الفرنسية', en: 'French' },
  { code: 'de', ar: 'الألمانية', en: 'German' },
  { code: 'es', ar: 'الإسبانية', en: 'Spanish' },
  { code: 'tr', ar: 'التركية', en: 'Turkish' },
  { code: 'it', ar: 'الإيطالية', en: 'Italian' },
  { code: 'zh', ar: 'الصينية', en: 'Chinese' },
];

export const ALL_WORLD_LANGUAGES: TeachingLanguageOption[] = [
  ...TEACHING_LANGUAGE_OPTIONS,
  { code: 'pt', ar: 'البرتغالية', en: 'Portuguese' },
  { code: 'ru', ar: 'الروسية', en: 'Russian' },
  { code: 'ja', ar: 'اليابانية', en: 'Japanese' },
  { code: 'ko', ar: 'الكورية', en: 'Korean' },
  { code: 'hi', ar: 'الهندية', en: 'Hindi' },
  { code: 'ur', ar: 'الأردية', en: 'Urdu' },
  { code: 'fa', ar: 'الفارسية', en: 'Persian' },
  { code: 'id', ar: 'الإندونيسية', en: 'Indonesian' },
  { code: 'ms', ar: 'الملايوية', en: 'Malay' },
  { code: 'nl', ar: 'الهولندية', en: 'Dutch' },
  { code: 'pl', ar: 'البولندية', en: 'Polish' },
  { code: 'uk', ar: 'الأوكرانية', en: 'Ukrainian' },
  { code: 'sv', ar: 'السويدية', en: 'Swedish' },
  { code: 'no', ar: 'النرويجية', en: 'Norwegian' },
  { code: 'da', ar: 'الدنماركية', en: 'Danish' },
  { code: 'fi', ar: 'الفنلندية', en: 'Finnish' },
  { code: 'el', ar: 'اليونانية', en: 'Greek' },
  { code: 'he', ar: 'العبرية', en: 'Hebrew' },
  { code: 'cs', ar: 'التشيكية', en: 'Czech' },
  { code: 'sk', ar: 'السلوفاكية', en: 'Slovak' },
  { code: 'hu', ar: 'المجرية', en: 'Hungarian' },
  { code: 'ro', ar: 'الرومانية', en: 'Romanian' },
  { code: 'bg', ar: 'البلغارية', en: 'Bulgarian' },
  { code: 'sr', ar: 'الصربية', en: 'Serbian' },
  { code: 'hr', ar: 'الكرواتية', en: 'Croatian' },
  { code: 'bs', ar: 'البوسنية', en: 'Bosnian' },
  { code: 'sl', ar: 'السلوفينية', en: 'Slovenian' },
  { code: 'sq', ar: 'الألبانية', en: 'Albanian' },
  { code: 'mk', ar: 'المقدونية', en: 'Macedonian' },
  { code: 'lt', ar: 'الليتوانية', en: 'Lithuanian' },
  { code: 'lv', ar: 'اللاتفية', en: 'Latvian' },
  { code: 'et', ar: 'الإستونية', en: 'Estonian' },
  { code: 'is', ar: 'الآيسلندية', en: 'Icelandic' },
  { code: 'ga', ar: 'الأيرلندية', en: 'Irish' },
  { code: 'cy', ar: 'الويلزية', en: 'Welsh' },
  { code: 'gd', ar: 'الغيلية الإسكتلندية', en: 'Scottish Gaelic' },
  { code: 'ca', ar: 'الكتالونية', en: 'Catalan' },
  { code: 'eu', ar: 'الباسكية', en: 'Basque' },
  { code: 'gl', ar: 'الجاليكية', en: 'Galician' },
  { code: 'mt', ar: 'المالطية', en: 'Maltese' },
  { code: 'la', ar: 'اللاتينية', en: 'Latin' },
  { code: 'bn', ar: 'البنغالية', en: 'Bengali' },
  { code: 'pa', ar: 'البنجابية', en: 'Punjabi' },
  { code: 'ta', ar: 'التاميلية', en: 'Tamil' },
  { code: 'te', ar: 'التيلوغوية', en: 'Telugu' },
  { code: 'mr', ar: 'المراثية', en: 'Marathi' },
  { code: 'gu', ar: 'الغوجاراتية', en: 'Gujarati' },
  { code: 'kn', ar: 'الكانادا', en: 'Kannada' },
  { code: 'ml', ar: 'المالايالامية', en: 'Malayalam' },
  { code: 'si', ar: 'السنهالية', en: 'Sinhala' },
  { code: 'ne', ar: 'النيبالية', en: 'Nepali' },
  { code: 'as', ar: 'الأسامية', en: 'Assamese' },
  { code: 'or', ar: 'الأوريا', en: 'Odia' },
  { code: 'sd', ar: 'السندية', en: 'Sindhi' },
  { code: 'ks', ar: 'الكشميرية', en: 'Kashmiri' },
  { code: 'th', ar: 'التايلاندية', en: 'Thai' },
  { code: 'vi', ar: 'الفيتنامية', en: 'Vietnamese' },
  { code: 'tl', ar: 'التاغالوغية (الفلبينية)', en: 'Filipino (Tagalog)' },
  { code: 'my', ar: 'البورمية', en: 'Burmese' },
  { code: 'km', ar: 'الخميرية', en: 'Khmer' },
  { code: 'lo', ar: 'اللاوية', en: 'Lao' },
  { code: 'mn', ar: 'المنغولية', en: 'Mongolian' },
  { code: 'bo', ar: 'التبتية', en: 'Tibetan' },
  { code: 'ku', ar: 'الكردية', en: 'Kurdish' },
  { code: 'ps', ar: 'البشتوية', en: 'Pashto' },
  { code: 'az', ar: 'الأذربيجانية', en: 'Azerbaijani' },
  { code: 'uz', ar: 'الأوزبكية', en: 'Uzbek' },
  { code: 'kk', ar: 'الكازاخية', en: 'Kazakh' },
  { code: 'ky', ar: 'القرغيزية', en: 'Kyrgyz' },
  { code: 'tg', ar: 'الطاجيكية', en: 'Tajik' },
  { code: 'tk', ar: 'التركمانية', en: 'Turkmen' },
  { code: 'ka', ar: 'الجورجية', en: 'Georgian' },
  { code: 'hy', ar: 'الأرمينية', en: 'Armenian' },
  { code: 'sw', ar: 'السواحيلية', en: 'Swahili' },
  { code: 'am', ar: 'الأمهرية', en: 'Amharic' },
  { code: 'so', ar: 'الصومالية', en: 'Somali' },
  { code: 'ti', ar: 'التغرينية', en: 'Tigrinya' },
  { code: 'om', ar: 'الأورومو', en: 'Oromo' },
  { code: 'ha', ar: 'الهوسا', en: 'Hausa' },
  { code: 'yo', ar: 'اليوروبا', en: 'Yoruba' },
  { code: 'ig', ar: 'الإيغبو', en: 'Igbo' },
  { code: 'zu', ar: 'الزولو', en: 'Zulu' },
  { code: 'xh', ar: 'الخوسا', en: 'Xhosa' },
  { code: 'af', ar: 'الأفريكانية', en: 'Afrikaans' },
  { code: 'rw', ar: 'الكينيارواندا', en: 'Kinyarwanda' },
  { code: 'sn', ar: 'الشونا', en: 'Shona' },
  { code: 'mg', ar: 'الملغاشية', en: 'Malagasy' },
  { code: 'ny', ar: 'الشيشيوا', en: 'Chichewa' },
  { code: 'st', ar: 'السيسوتو', en: 'Sesotho' },
  { code: 'tn', ar: 'التسوانا', en: 'Tswana' },
  { code: 'wo', ar: 'الولوف', en: 'Wolof' },
  { code: 'ff', ar: 'الفولانية', en: 'Fula' },
  { code: 'ln', ar: 'اللينغالا', en: 'Lingala' },
  { code: 'jv', ar: 'الجاوية', en: 'Javanese' },
  { code: 'su', ar: 'السوندانية', en: 'Sundanese' },
  { code: 'ceb', ar: 'السيبيوانو', en: 'Cebuano' },
  { code: 'mi', ar: 'الماورية', en: 'Maori' },
  { code: 'sm', ar: 'الساموية', en: 'Samoan' },
  { code: 'haw', ar: 'الهاوائية', en: 'Hawaiian' },
  { code: 'ht', ar: 'الكريولية الهايتية', en: 'Haitian Creole' },
  { code: 'yi', ar: 'اليديشية', en: 'Yiddish' },
  { code: 'eo', ar: 'الإسبرانتو', en: 'Esperanto' },
  { code: 'lb', ar: 'اللوكسمبورغية', en: 'Luxembourgish' },
  { code: 'be', ar: 'البيلاروسية', en: 'Belarusian' },
  { code: 'tt', ar: 'التترية', en: 'Tatar' },
  { code: 'ug', ar: 'الأويغورية', en: 'Uyghur' },
  { code: 'gn', ar: 'الغوارانية', en: 'Guarani' },
  { code: 'qu', ar: 'الكيتشوا', en: 'Quechua' },
  { code: 'ay', ar: 'الأيمارا', en: 'Aymara' },
  { code: 'co', ar: 'الكورسيكية', en: 'Corsican' },
  { code: 'fy', ar: 'الفريزية', en: 'Western Frisian' },
  { code: 'sa', ar: 'السنسكريتية', en: 'Sanskrit' },
];

const LANGUAGE_BY_CODE = new Map<string, TeachingLanguageOption>();
const ALIAS_TO_CODE = new Map<string, string>();
for (const opt of ALL_WORLD_LANGUAGES) {
  LANGUAGE_BY_CODE.set(opt.code, opt);
  ALIAS_TO_CODE.set(opt.code.toLowerCase(), opt.code);
  ALIAS_TO_CODE.set(opt.en.toLowerCase(), opt.code);
  ALIAS_TO_CODE.set(opt.ar.toLowerCase(), opt.code);
}
ALIAS_TO_CODE.set('عربي', 'ar');
ALIAS_TO_CODE.set('انجليزي', 'en');
ALIAS_TO_CODE.set('إنجليزي', 'en');
ALIAS_TO_CODE.set('فرنسي', 'fr');
ALIAS_TO_CODE.set('الماني', 'de');
ALIAS_TO_CODE.set('ألماني', 'de');
ALIAS_TO_CODE.set('اسباني', 'es');
ALIAS_TO_CODE.set('إسباني', 'es');
ALIAS_TO_CODE.set('تركي', 'tr');
ALIAS_TO_CODE.set('ايطالي', 'it');
ALIAS_TO_CODE.set('إيطالي', 'it');
ALIAS_TO_CODE.set('صيني', 'zh');
ALIAS_TO_CODE.set('ياباني', 'ja');
ALIAS_TO_CODE.set('روسي', 'ru');
ALIAS_TO_CODE.set('كوري', 'ko');
ALIAS_TO_CODE.set('برتغالي', 'pt');
ALIAS_TO_CODE.set('هندي', 'hi');
ALIAS_TO_CODE.set('أردو', 'ur');
ALIAS_TO_CODE.set('اردو', 'ur');
ALIAS_TO_CODE.set('فارسي', 'fa');
ALIAS_TO_CODE.set('filipino', 'tl');
ALIAS_TO_CODE.set('tagalog', 'tl');
ALIAS_TO_CODE.set('فلبيني', 'tl');
ALIAS_TO_CODE.set('الفلبينية', 'tl');

export function normalizeTeachingLanguageKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const matched = ALIAS_TO_CODE.get(trimmed.toLowerCase());
  return matched || trimmed.toLowerCase();
}

export function formatTeachingLanguageLabel(raw: string, lang: Lang): string {
  const key = normalizeTeachingLanguageKey(raw);
  const found = LANGUAGE_BY_CODE.get(key);
  if (found) {
    if (lang === 'ar') return found.ar;
    if (lang === 'en') return found.en;
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      try {
        const displayNames = new Intl.DisplayNames([lang], { type: 'language' });
        const localized = displayNames.of(found.code);
        if (localized && localized.toLowerCase() !== found.code.toLowerCase()) {
          return localized;
        }
      } catch {
        // Fallback to English label
      }
    }
    return found.en;
  }
  return raw.trim();
}

export function listingMatchesLanguageFilter(
  listingLanguages: string[] | undefined,
  filterKey: string
): boolean {
  if (!filterKey || filterKey === 'all') return true;
  if (!listingLanguages || listingLanguages.length === 0) return false;
  const target = normalizeTeachingLanguageKey(filterKey);
  return listingLanguages.some((l) => normalizeTeachingLanguageKey(l) === target);
}
