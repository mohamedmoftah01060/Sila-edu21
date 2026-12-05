import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getTranslation,
  Lang,
  TranslationKey,
  TranslationParams,
} from '../i18n/translations';
import { auth } from '../lib/firebase';
import {
  applyDocumentLanguageDirection,
  getLanguageDirection,
  isRtlLanguage,
  isSupportedLanguage,
  LANGUAGE_CONFIRMED_STORAGE_KEY,
  LANGUAGE_STORAGE_KEY,
  readStoredOrInitialLanguage,
  TextDirection,
} from '../lib/languages';

interface LanguageContextValue {
  lang: Lang;
  dir: TextDirection;
  isRtl: boolean;
  hasConfirmedInitialLanguage: boolean;
  setLang: (lang: Lang) => void;
  confirmInitialLanguage: (lang?: Lang) => void;
  toggleLang: () => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readHasConfirmedInitialLanguage(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(LANGUAGE_CONFIRMED_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const initial = readStoredOrInitialLanguage();
    applyDocumentLanguageDirection(initial);
    return initial;
  });
  const [hasConfirmedInitialLanguage, setHasConfirmedInitialLanguage] = useState<boolean>(
    readHasConfirmedInitialLanguage
  );

  const dir: TextDirection = getLanguageDirection(lang);
  const isRtl = isRtlLanguage(lang);

  useEffect(() => {
    applyDocumentLanguageDirection(lang);
    auth.languageCode = lang;
    if (hasConfirmedInitialLanguage) {
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      } catch {
        // Ignore storage restriction
      }
    }
  }, [lang, dir, hasConfirmedInitialLanguage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LANGUAGE_STORAGE_KEY && event.newValue && isSupportedLanguage(event.newValue)) {
        applyDocumentLanguageDirection(event.newValue);
        auth.languageCode = event.newValue;
        setLangState(event.newValue);
      } else if (event.key === LANGUAGE_CONFIRMED_STORAGE_KEY) {
        setHasConfirmedInitialLanguage(event.newValue === '1');
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setLang = useCallback((next: Lang) => {
    applyDocumentLanguageDirection(next);
    auth.languageCode = next;
    setLangState(next);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Ignore storage restriction
    }
  }, []);

  const confirmInitialLanguage = useCallback(
    (next?: Lang) => {
      const target = next ?? lang;
      applyDocumentLanguageDirection(target);
      auth.languageCode = target;
      setLangState(target);
      setHasConfirmedInitialLanguage(true);
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, target);
        localStorage.setItem(LANGUAGE_CONFIRMED_STORAGE_KEY, '1');
      } catch {
        // Ignore storage restriction
      }
    },
    [lang]
  );

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: Lang = prev === 'en' ? 'ar' : 'en';
      applyDocumentLanguageDirection(next);
      auth.languageCode = next;
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => getTranslation(lang, key, params),
    [lang]
  );

  return (
    <LanguageContext.Provider
      value={{
        lang,
        dir,
        isRtl,
        hasConfirmedInitialLanguage,
        setLang,
        confirmInitialLanguage,
        toggleLang,
        t,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider');
  return ctx;
}


