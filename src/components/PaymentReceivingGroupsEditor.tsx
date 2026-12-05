import React, { useEffect, useRef } from 'react';
import { Globe, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  commitDraftGroupPendingMethod,
  createEmptyDraftPaymentGroup,
  DraftPaymentReceivingGroup,
  MAX_COUNTRY_SCOPE_LENGTH,
  MAX_METHODS_PER_GROUP,
  MAX_PAYMENT_GROUPS,
  MAX_PAYMENT_METHOD_LENGTH,
  removePaymentMethodTagAt,
} from '../lib/paymentMethodsByCountry';
import { flushFieldValue, SafeInput } from './SafeTextField';

interface PaymentReceivingGroupsEditorProps {
  groups: DraftPaymentReceivingGroup[];
  onChange: (next: DraftPaymentReceivingGroup[]) => void;
  flushRef?: React.MutableRefObject<(() => DraftPaymentReceivingGroup[]) | null>;
}

export function PaymentReceivingGroupsEditor({
  groups,
  onChange,
  flushRef,
}: PaymentReceivingGroupsEditorProps) {
  const { t } = useLanguage();
  const countryRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const methodRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = () =>
      groups.map((group) => {
        const countryVal = flushFieldValue(
          { current: countryRefs.current[group.id] ?? null },
          group.country
        );
        const methodVal = flushFieldValue(
          { current: methodRefs.current[group.id] ?? null },
          group.pendingMethod
        );
        return {
          ...group,
          country: countryVal,
          pendingMethod: methodVal,
        };
      });
    return () => {
      flushRef.current = null;
    };
  }, [flushRef, groups]);

  const handleAddGroup = () => {
    if (groups.length >= MAX_PAYMENT_GROUPS) return;
    onChange([...groups, createEmptyDraftPaymentGroup()]);
  };

  const handleDeleteGroup = (groupId: string) => {
    delete countryRefs.current[groupId];
    delete methodRefs.current[groupId];
    onChange(groups.filter((g) => g.id !== groupId));
  };

  const handleCountryChange = (groupId: string, nextCountry: string) => {
    onChange(
      groups.map((g) => (g.id === groupId ? { ...g, country: nextCountry } : g))
    );
  };

  const handlePendingMethodChange = (groupId: string, nextPending: string) => {
    onChange(
      groups.map((g) => (g.id === groupId ? { ...g, pendingMethod: nextPending } : g))
    );
  };

  const handleCommitMethod = (groupId: string) => {
    onChange(
      groups.map((g) => {
        if (g.id !== groupId) return g;
        const flushed = flushFieldValue(
          { current: methodRefs.current[groupId] ?? null },
          g.pendingMethod
        );
        const committed = commitDraftGroupPendingMethod({
          ...g,
          pendingMethod: flushed,
        });
        if (methodRefs.current[groupId]) {
          methodRefs.current[groupId]!.value = '';
        }
        return committed;
      })
    );
  };

  const handleRemoveMethodAt = (groupId: string, methodIndex: number) => {
    onChange(
      groups.map((g) =>
        g.id === groupId
          ? { ...g, methods: removePaymentMethodTagAt(g.methods, methodIndex) }
          : g
      )
    );
  };

  return (
    <div className="space-y-3 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <Globe className="w-4 h-4 text-teal-700 shrink-0" />
          <h4 className="text-xs font-bold text-slate-900">
            {t('paymentCountryGroupsTitle')}
          </h4>
        </div>
        <p className="text-[11px] text-slate-600 leading-relaxed">
          {t('paymentCountryGroupsSubtitle')}
        </p>
      </div>

      <div className="px-3 py-2 rounded-lg bg-teal-50/80 border border-teal-200/80 text-[11px] text-teal-950 flex items-start gap-2">
        <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
        <span className="leading-relaxed">{t('paymentNonInterventionNotice')}</span>
      </div>

      {groups.length === 0 ? (
        <p className="text-[11px] text-slate-500 bg-white border border-dashed border-slate-300 rounded-lg p-3 leading-relaxed">
          {t('paymentEmptyGroupsHint')}
        </p>
      ) : (
        <div className="space-y-3">
          {groups.map((group, idx) => {
            const atMethodsCap = group.methods.length >= MAX_METHODS_PER_GROUP;
            return (
              <div
                key={group.id}
                data-testid={`payment-group-${idx}`}
                className="p-3 rounded-xl bg-white border border-slate-200 space-y-3 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-900">
                    <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>
                      {t('paymentCountryGroupBadge')} #{idx + 1}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(group.id)}
                    aria-label={`${t('removePaymentGroupBtn')} ${idx + 1}`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 bg-red-50/50 hover:bg-red-100/70 text-[11px] font-semibold text-red-700 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{t('removePaymentGroupBtn')}</span>
                  </button>
                </div>

                {/* Country / Geographic Scope (Free-Text Input, No Dropdown) */}
                <div className="space-y-1">
                  <label
                    htmlFor={`prg-country-${group.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    {t('paymentCountryScopeLabel')}
                  </label>
                  <SafeInput
                    id={`prg-country-${group.id}`}
                    ref={(el) => {
                      countryRefs.current[group.id] = el;
                    }}
                    type="text"
                    maxLength={MAX_COUNTRY_SCOPE_LENGTH}
                    value={group.country}
                    onValueChange={(val) => handleCountryChange(group.id, val)}
                    placeholder={t('paymentCountryScopePlaceholder')}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>

                {/* Payment Receiving Methods (Open Text Input + Optional Tag Chips) */}
                <div className="space-y-1.5">
                  <label
                    htmlFor={`prg-method-${group.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    {t('paymentMethodsFieldLabel')}
                  </label>

                  {group.methods.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pb-0.5">
                      {group.methods.map((method, methodIdx) => (
                        <span
                          key={`${group.id}-m-${methodIdx}-${method}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-950 text-xs font-medium"
                        >
                          <span dir="auto" className="break-words">
                            {method}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveMethodAt(group.id, methodIdx)}
                            aria-label={`${t('removePaymentMethodAria')}: ${method}`}
                            className="text-teal-700 hover:text-red-700 transition-colors cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <SafeInput
                      id={`prg-method-${group.id}`}
                      ref={(el) => {
                        methodRefs.current[group.id] = el;
                      }}
                      type="text"
                      maxLength={MAX_PAYMENT_METHOD_LENGTH * 2}
                      disabled={atMethodsCap}
                      value={group.pendingMethod}
                      onValueChange={(val) => handlePendingMethodChange(group.id, val)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCommitMethod(group.id);
                        }
                      }}
                      placeholder={t('paymentMethodsFieldPlaceholder')}
                      className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 disabled:bg-slate-100"
                    />
                    <button
                      type="button"
                      disabled={atMethodsCap}
                      onClick={() => handleCommitMethod(group.id)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('addPaymentMethodBtn')}</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-snug">
                    {t('paymentMethodsFieldHint')}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {groups.length < MAX_PAYMENT_GROUPS && (
        <button
          type="button"
          onClick={handleAddGroup}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-dashed border-teal-600 bg-white hover:bg-teal-50/70 text-xs font-bold text-teal-800 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>{t('addPaymentCountryGroupBtn')}</span>
        </button>
      )}
    </div>
  );
}
