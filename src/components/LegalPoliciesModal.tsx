import { FileText, Scale, ShieldCheck, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

export type LegalDocTab = 'privacy' | 'terms' | 'disclaimer';

interface LegalPoliciesModalProps {
  activeTab: LegalDocTab | null;
  onSelectTab: (tab: LegalDocTab) => void;
  onClose: () => void;
}

export function LegalPoliciesModal({
  activeTab,
  onSelectTab,
  onClose,
}: LegalPoliciesModalProps) {
  const { t } = useLanguage();

  if (!activeTab) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[90dvh] flex flex-col overflow-hidden min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 p-1 bg-slate-100 rounded-lg text-xs font-semibold min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('privacy')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                activeTab === 'privacy'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>{t('privacyPolicyTitle')}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('terms')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                activeTab === 'terms'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>{t('termsOfServiceTitle')}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('disclaimer')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                activeTab === 'disclaimer'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Scale className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>{t('legalDisclaimerTitle')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
            aria-label={t('closeBtn')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 text-sm text-slate-700 leading-relaxed">
          {activeTab === 'privacy' ? (
            <>
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-slate-900">{t('privacyDocHeading')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('legalLastUpdatedNov2026')}</p>
              </div>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('privacySec01Title')}</h3>
                <p>{t('privacySec01Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('privacySec02Title')}</h3>
                <p>{t('privacySec02Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('privacySec03Title')}</h3>
                <p>{t('privacySec03Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('privacySec04Title')}</h3>
                <p>{t('privacySec04Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('privacySec05Title')}</h3>
                <p>{t('privacySec05Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('privacySec06Title')}</h3>
                <p>{t('privacySec06Body')}</p>
              </section>
            </>
          ) : activeTab === 'terms' ? (
            <>
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-slate-900">{t('termsDocHeading')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('legalLastUpdatedNov2026')}</p>
              </div>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('termsSec01Title')}</h3>
                <p>{t('termsSec01Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('termsSec02Title')}</h3>
                <p>{t('termsSec02Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('termsSec03Title')}</h3>
                <p>{t('termsSec03Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('termsSec04Title')}</h3>
                <p>{t('termsSec04Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('termsSec05Title')}</h3>
                <p>{t('termsSec05Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('termsSec06Title')}</h3>
                <p>{t('termsSec06Body')}</p>
              </section>
            </>
          ) : (
            <>
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-slate-900">{t('disclaimerDocHeading')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('legalLastUpdatedNov2026')}</p>
              </div>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('disclaimerSec01Title')}</h3>
                <p>{t('disclaimerSec01Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('disclaimerSec02Title')}</h3>
                <p>{t('disclaimerSec02Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('disclaimerSec03Title')}</h3>
                <p>{t('disclaimerSec03Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('disclaimerSec04Title')}</h3>
                <p>{t('disclaimerSec04Body')}</p>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{t('disclaimerSec05Title')}</h3>
                <p>{t('disclaimerSec05Body')}</p>
              </section>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
          >
            {t('closeBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
