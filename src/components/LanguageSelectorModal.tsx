import { useEffect, useMemo, useState } from 'react';
import { Check, Globe, Search, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  AppLanguage,
  filterSupportedLanguages,
  getLanguageMeta,
} from '../lib/languages';
import { SilaLogo } from './SilaLogo';

interface LanguageSelectorModalProps {
  open: boolean;
  mode: 'first-launch' | 'settings';
  onClose?: () => void;
}

export function LanguageSelectorModal({
  open,
  mode,
  onClose,
}: LanguageSelectorModalProps) {
  const { lang, setLang, confirmInitialLanguage, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingLang, setPendingLang] = useState<AppLanguage>(lang);

  useEffect(() => {
    if (open) {
      setSearchQuery('');
      setPendingLang(lang);
    }
  }, [open, lang]);

  const filteredLanguages = useMemo(
    () => filterSupportedLanguages(searchQuery),
    [searchQuery]
  );

  if (!open) return null;

  const activeMeta = getLanguageMeta(pendingLang);

  const handleSelectItem = (code: AppLanguage) => {
    setPendingLang(code);
    setLang(code);
    if (mode === 'settings') {
      confirmInitialLanguage(code);
      onClose?.();
    }
  };

  const handleContinue = () => {
    confirmInitialLanguage(pendingLang);
    onClose?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sila-language-modal-title"
      data-testid="language-selector-modal"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 sm:p-5 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))] overflow-y-auto"
      onClick={mode === 'settings' ? onClose : undefined}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92dvh] flex flex-col shadow-xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
              {mode === 'first-launch' ? (
                <SilaLogo size={24} />
              ) : (
                <Globe className="w-5 h-5 text-teal-700" />
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <h2
                id="sila-language-modal-title"
                className="text-lg sm:text-xl font-bold text-slate-900"
              >
                {t('selectLanguageTitle')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {t('selectLanguageSubtitle')}
              </p>
            </div>
          </div>

          {mode === 'settings' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('closeBtn')}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('searchLanguagePlaceholder')}
            aria-label={t('searchLanguagePlaceholder')}
            data-testid="language-search-input"
            className="w-full ps-10 pe-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-teal-700"
          />
        </div>

        {/* 20-Language Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto pe-1">
          {filteredLanguages.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
              {t('noLanguagesFound')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredLanguages.map((item) => {
                const isSelected = pendingLang === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    data-testid={`language-option-${item.code}`}
                    aria-pressed={isSelected}
                    onClick={() => handleSelectItem(item.code)}
                    className={`w-full text-start p-3 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer min-w-0 ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        <bdi dir={item.dir}>{item.nativeName}</bdi>
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {item.englishName} · {item.dir === 'rtl' ? t('rtlBadge') : t('ltrBadge')}
                      </p>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="truncate">
              {t('currentLanguageLabel')}:{' '}
              <strong className="text-slate-900">{activeMeta.nativeName}</strong> (
              {activeMeta.dir === 'rtl' ? t('rtlBadge') : t('ltrBadge')})
            </span>
          </div>

          {mode === 'first-launch' ? (
            <button
              type="button"
              data-testid="language-continue-btn"
              onClick={handleContinue}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer shrink-0"
            >
              {t('continueLanguageBtn')}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer shrink-0"
            >
              {t('closeBtn')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
