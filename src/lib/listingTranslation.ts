import { AppLanguage, getLanguageMeta } from './languages';

export interface TranslatedListingContent {
  translatedTitle: string;
  translatedDescription: string;
  sourceLanguage: string;
  targetLang: AppLanguage;
}

const translationCache = new Map<string, TranslatedListingContent>();

function simpleHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function buildTranslationCacheKey(
  listingId: string,
  targetLang: AppLanguage,
  title: string,
  description: string
): string {
  return `${listingId}::${targetLang}::${simpleHash(`${title}\n---\n${description}`)}`;
}

export function parseTranslateApiResponse(
  raw: unknown,
  fallbackTargetLang: AppLanguage
): TranslatedListingContent {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid translation response.');
  }
  const data = raw as Record<string, unknown>;
  const translatedDescription =
    typeof data.translatedDescription === 'string' ? data.translatedDescription.trim() : '';
  const translatedTitle =
    typeof data.translatedTitle === 'string' ? data.translatedTitle.trim() : '';
  const sourceLanguage =
    typeof data.sourceLanguage === 'string' ? data.sourceLanguage.trim() : '';

  if (!translatedDescription && !translatedTitle) {
    throw new Error('Translation returned empty content.');
  }

  return {
    translatedTitle,
    translatedDescription,
    sourceLanguage,
    targetLang: fallbackTargetLang,
  };
}

export function getCachedListingTranslation(
  listingId: string,
  targetLang: AppLanguage,
  title: string,
  description: string
): TranslatedListingContent | null {
  const key = buildTranslationCacheKey(listingId, targetLang, title, description);
  return translationCache.get(key) ?? null;
}

export async function translateListingContent(params: {
  listingId: string;
  title?: string;
  description: string;
  targetLang: AppLanguage;
}): Promise<TranslatedListingContent> {
  const title = (params.title || '').trim();
  const description = (params.description || '').trim();
  const key = buildTranslationCacheKey(
    params.listingId,
    params.targetLang,
    title,
    description
  );

  const cached = translationCache.get(key);
  if (cached) return cached;

  const response = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title,
      description,
      targetLang: params.targetLang,
    }),
  });

  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const serverError =
      json && typeof json.error === 'string' && json.error.trim()
        ? json.error.trim()
        : `Translation request failed (${response.status})`;
    throw new Error(serverError);
  }

  const parsed = parseTranslateApiResponse(json, params.targetLang);
  translationCache.set(key, parsed);
  return parsed;
}

export function formatTranslatedBadgeLabel(
  targetLang: AppLanguage,
  template: string
): string {
  const meta = getLanguageMeta(targetLang);
  return template.replace('{lang}', meta.nativeName);
}
