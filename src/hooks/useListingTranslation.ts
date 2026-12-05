import { useCallback, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  formatTranslatedBadgeLabel,
  getCachedListingTranslation,
  TranslatedListingContent,
  translateListingContent,
} from '../lib/listingTranslation';

export function useListingTranslation() {
  const { lang, t } = useLanguage();
  const [showTranslatedMap, setShowTranslatedMap] = useState<Record<string, boolean>>({});
  const [translatedByKey, setTranslatedByKey] = useState<
    Record<string, TranslatedListingContent>
  >({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});

  const getKey = useCallback((listingId: string) => `${listingId}::${lang}`, [lang]);

  const getTranslationState = useCallback(
    (listing: { id: string; title: string; description: string }) => {
      const key = getKey(listing.id);
      const cached =
        translatedByKey[key] ??
        getCachedListingTranslation(listing.id, lang, listing.title, listing.description);
      const isShowingTranslated = Boolean(showTranslatedMap[key] && cached);
      const isLoading = loadingKey === key;
      const error = errorByKey[key] || '';
      const badgeText = isShowingTranslated
        ? formatTranslatedBadgeLabel(lang, t('translatedToLabel'))
        : '';

      return {
        isShowingTranslated,
        isLoading,
        error,
        translatedTitle:
          isShowingTranslated && cached?.translatedTitle
            ? cached.translatedTitle
            : listing.title,
        translatedDescription:
          isShowingTranslated && cached?.translatedDescription
            ? cached.translatedDescription
            : listing.description,
        badgeText,
      };
    },
    [getKey, translatedByKey, lang, showTranslatedMap, loadingKey, errorByKey, t]
  );

  const toggleTranslate = useCallback(
    async (listing: { id: string; title: string; description: string }) => {
      const key = getKey(listing.id);
      if (loadingKey === key) return;

      const existing =
        translatedByKey[key] ??
        getCachedListingTranslation(listing.id, lang, listing.title, listing.description);

      if (existing) {
        setErrorByKey((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
        setShowTranslatedMap((prev) => ({ ...prev, [key]: !prev[key] }));
        return;
      }

      setErrorByKey((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setLoadingKey(key);
      try {
        const result = await translateListingContent({
          listingId: listing.id,
          title: listing.title,
          description: listing.description,
          targetLang: lang,
        });
        setTranslatedByKey((prev) => ({ ...prev, [key]: result }));
        setShowTranslatedMap((prev) => ({ ...prev, [key]: true }));
      } catch (err) {
        const detail = err instanceof Error && err.message ? err.message : '';
        const msg = detail ? `${t('translationErrorMsg')} (${detail})` : t('translationErrorMsg');
        setErrorByKey((prev) => ({ ...prev, [key]: msg }));
      } finally {
        setLoadingKey((prev) => (prev === key ? null : prev));
      }
    },
    [getKey, loadingKey, translatedByKey, lang, t]
  );

  return { getTranslationState, toggleTranslate };
}
