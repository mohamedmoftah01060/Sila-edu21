import { Archive, Ban, Clock, Headphones, LogOut, ShieldAlert } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { AccountRestrictionEvaluation } from '../lib/accountStatus';
import { formatDateTime } from '../lib/utils';
import { UserProfile } from '../types/sila';
import { SilaLogo } from './SilaLogo';

interface AccountStatusGateProps {
  profile: UserProfile;
  restriction: AccountRestrictionEvaluation;
  onOpenContact: () => void;
  onSignOut: () => void;
}

export function AccountStatusGate({
  profile,
  restriction,
  onOpenContact,
  onSignOut,
}: AccountStatusGateProps) {
  const { lang, t } = useLanguage();
  const isDeleted = Boolean(restriction.isDeleted);
  const isBanned = !isDeleted && restriction.status === 'banned';

  return (
    <main className="flex-1 w-full max-w-full min-w-0 overflow-x-hidden flex items-center justify-center px-4 py-10 sm:py-16 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] bg-slate-50">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden">
        <div
          className={`px-6 py-5 border-b flex items-center justify-between gap-3 ${
            isDeleted
              ? 'bg-slate-100 border-slate-200'
              : isBanned
              ? 'bg-red-50 border-red-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <SilaLogo size={32} />
            <div className="min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                  isDeleted
                    ? 'text-slate-800'
                    : isBanned
                    ? 'text-red-800'
                    : 'text-amber-900'
                }`}
              >
                {isDeleted ? (
                  <Archive className="w-4 h-4 shrink-0" />
                ) : isBanned ? (
                  <Ban className="w-4 h-4 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {isDeleted
                    ? t('accountArchivedTitle')
                    : isBanned
                    ? t('accountBannedTitle')
                    : t('accountSuspendedTitle')}
                </span>
              </span>
              <p dir="auto" className="text-xs text-slate-600 truncate mt-0.5">
                {profile.full_name}
                {profile.username ? ` · @${profile.username}` : ''}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            {isDeleted
              ? t('accountArchivedDesc')
              : isBanned
              ? t('accountBannedDesc')
              : t('accountSuspendedDesc')}
          </p>

          {!isDeleted && !isBanned && (
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
              <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  {t('accountSuspensionDurationLabel')}
                </p>
                <p className="font-mono-tabular">
                  {restriction.suspendedUntil
                    ? t('accountSuspendedUntilLabel', {
                        date: formatDateTime(restriction.suspendedUntil, lang),
                      })
                    : t('accountSuspendedIndefinite')}
                </p>
              </div>
            </div>
          )}

          {restriction.reason && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
              <p className="font-bold text-slate-800">
                {t('accountAdminReasonLabel')}
              </p>
              <p dir="auto" className="text-slate-700 leading-relaxed whitespace-pre-line">
                {restriction.reason}
              </p>
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 text-[11px] text-slate-600 leading-relaxed">
            {t('accountRecordsPreservedNote')}
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={onOpenContact}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Headphones className="w-4 h-4 shrink-0" />
              <span>{t('contactPlatformSupportBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t('signOut')}</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
