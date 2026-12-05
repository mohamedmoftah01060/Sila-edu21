import React from 'react';
import { CreditCard, Globe, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { normalizePaymentReceivingGroups } from '../lib/paymentMethodsByCountry';
import { PaymentReceivingGroup } from '../types/sila';

interface PaymentReceivingGroupsDisplayProps {
  groups?: PaymentReceivingGroup[];
  compact?: boolean;
  showDisclaimer?: boolean;
}

export function PaymentReceivingGroupsDisplay({
  groups,
  compact = false,
  showDisclaimer = true,
}: PaymentReceivingGroupsDisplayProps) {
  const { t } = useLanguage();
  const normalized = normalizePaymentReceivingGroups(groups);

  if (normalized.length === 0) return null;

  if (compact) {
    return (
      <div className="flex items-start flex-wrap gap-1.5 text-xs pt-0.5">
        <span className="inline-flex items-center gap-1 font-semibold text-slate-600 shrink-0 py-0.5">
          <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span>{t('paymentCountriesBadge')}:</span>
        </span>
        {normalized.slice(0, 3).map((group, idx) => (
          <span
            key={`${group.country}-${idx}`}
            dir="auto"
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-800 text-[11px] font-medium"
          >
            <strong className="font-semibold text-slate-900">{group.country}:</strong>
            <span className="text-slate-600">{group.methods.join(' · ')}</span>
          </span>
        ))}
        {normalized.length > 3 && (
          <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold tabular-nums">
            +{normalized.length - 3}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
      <div className="flex items-center gap-2">
        <CreditCard className="w-4 h-4 text-teal-700 shrink-0" />
        <h4 className="text-xs sm:text-sm font-bold text-slate-900">
          {t('listingPaymentMethodsDetailsTitle')}
        </h4>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {normalized.map((group, idx) => (
          <div
            key={`${group.country}-${idx}`}
            className="p-3 rounded-xl bg-white border border-slate-200 space-y-2"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span dir="auto" className="break-words">
                {group.country}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.methods.map((method, mIdx) => (
                <span
                  key={`${group.country}-${mIdx}-${method}`}
                  dir="auto"
                  className="inline-flex items-center px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200/80 text-teal-950 text-xs font-medium break-words"
                >
                  {method}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {showDisclaimer && (
        <div className="px-3 py-2 rounded-lg bg-white border border-slate-200/80 text-[11px] text-slate-600 flex items-start gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{t('paymentStudentNonInterventionNotice')}</span>
        </div>
      )}
    </div>
  );
}
