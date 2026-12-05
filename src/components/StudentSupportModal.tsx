import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Headphones, Loader2, Send, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_MAX_MESSAGE_LENGTH,
  SUPPORT_TICKET_MAX_SUBJECT_LENGTH,
  sortSupportTickets,
} from '../lib/supportTickets';
import { formatDateTimeWithTimeZone } from '../lib/timezone';
import { createSupportTicket } from '../services/silaData';
import type {
  CourseGroup,
  SupportTicket,
  SupportTicketCategory,
  UserProfile,
} from '../types/sila';

export interface SupportAcademyOption {
  academyId: string;
  academyName: string;
}

interface StudentSupportModalProps {
  open: boolean;
  onClose: () => void;
  student: UserProfile;
  academies: SupportAcademyOption[];
  studentGroups: CourseGroup[];
  tickets: SupportTicket[];
  initialAcademyId?: string;
  initialGroupId?: string;
  onSubmitted?: (msg: string) => void;
}

export function StudentSupportModal({
  open,
  onClose,
  student,
  academies,
  studentGroups,
  tickets,
  initialAcademyId,
  initialGroupId,
  onSubmitted,
}: StudentSupportModalProps) {
  const { lang, t } = useLanguage();

  const resolvedAcademies = useMemo(() => {
    const map = new Map<string, SupportAcademyOption>();
    academies.forEach((a) => {
      if (a.academyId && !map.has(a.academyId)) {
        map.set(a.academyId, a);
      }
    });
    studentGroups.forEach((g) => {
      if (g.provider_id && !map.has(g.provider_id)) {
        map.set(g.provider_id, {
          academyId: g.provider_id,
          academyName: g.provider_name || t('fallbackAcademyLabel'),
        });
      }
    });
    return Array.from(map.values());
  }, [academies, studentGroups, t]);

  const [academyId, setAcademyId] = useState(
    initialAcademyId || resolvedAcademies[0]?.academyId || ''
  );
  const [groupId, setGroupId] = useState(initialGroupId || '');
  const [category, setCategory] = useState<SupportTicketCategory>('schedule_change');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuccessMsg('');
    if (initialAcademyId) {
      setAcademyId(initialAcademyId);
    } else if (!academyId && resolvedAcademies[0]?.academyId) {
      setAcademyId(resolvedAcademies[0].academyId);
    }
    if (initialGroupId !== undefined) {
      setGroupId(initialGroupId);
    }
  }, [open, initialAcademyId, initialGroupId, resolvedAcademies, academyId]);

  const groupsForSelectedAcademy = useMemo(
    () => studentGroups.filter((g) => g.provider_id === academyId),
    [studentGroups, academyId]
  );

  const sortedTickets = useMemo(() => sortSupportTickets(tickets), [tickets]);

  if (!open) return null;

  const categoryLabel = (cat: SupportTicketCategory): string => {
    switch (cat) {
      case 'technical_issue':
        return t('supportCategoryTechnical');
      case 'schedule_change':
        return t('supportCategorySchedule');
      case 'package_renewal':
        return t('supportCategoryRenewal');
      default:
        return t('supportCategoryOther');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');
    const selectedAcademy = resolvedAcademies.find((a) => a.academyId === academyId);
    const selectedGroup = groupsForSelectedAcademy.find((g) => g.id === groupId);

    setSubmitting(true);
    try {
      await createSupportTicket({
        student,
        academyId,
        academyName: selectedAcademy?.academyName || t('fallbackAcademyLabel'),
        groupId: selectedGroup?.id,
        groupTitle: selectedGroup?.title,
        category,
        subject,
        message,
        lang,
      });
      setSubject('');
      setMessage('');
      setSuccessMsg(t('supportSubmittedMsg'));
      onSubmitted?.(t('supportSubmittedMsg'));
    } catch (err) {
      setError(formatFirestoreUiError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-support-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="student-support-modal-title" className="text-base font-bold text-slate-900">
                {t('supportModalTitle')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {t('supportModalSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeBtn')}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('supportAcademyLabel')}
                </label>
                <select
                  value={academyId}
                  onChange={(e) => {
                    setAcademyId(e.target.value);
                    setGroupId('');
                  }}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {resolvedAcademies.length === 0 ? (
                    <option value="">
                      {t('noAcademyAvailableOption')}
                    </option>
                  ) : (
                    resolvedAcademies.map((a) => (
                      <option key={a.academyId} value={a.academyId}>
                        {a.academyName}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('supportCategoryLabel')}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {SUPPORT_TICKET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {categoryLabel(cat)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {groupsForSelectedAcademy.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('supportGroupOptionalLabel')}
                </label>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">{t('supportGeneralAcademyOption')}</option>
                  {groupsForSelectedAcademy.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t('supportSubjectLabel')}
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={SUPPORT_TICKET_MAX_SUBJECT_LENGTH}
                placeholder={t('supportSubjectPlaceholder')}
                dir="auto"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t('supportMessageLabel')}
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={SUPPORT_TICKET_MAX_MESSAGE_LENGTH}
                placeholder={t('supportMessagePlaceholder')}
                dir="auto"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 font-medium">
                {error}
              </div>
            )}

            {successMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || !academyId}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {t('supportSubmitBtn')}
              </button>
            </div>
          </form>

          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-xs font-bold text-slate-900 mb-3">
              {t('supportMyRequestsTitle')} ({sortedTickets.length})
            </h3>
            {sortedTickets.length === 0 ? (
              <p className="text-xs text-slate-500">{t('supportNoRequestsYet')}</p>
            ) : (
              <div className="space-y-2.5">
                {sortedTickets.map((ticket) => {
                  const isOpen = ticket.status === 'open';
                  return (
                    <div
                      key={ticket.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-slate-900" dir="auto">
                            {ticket.subject}
                          </h4>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {ticket.academyName}
                            {ticket.groupTitle ? ` · ${ticket.groupTitle}` : ''}
                            {' · '}
                            {categoryLabel(ticket.category)}
                            {' · '}
                            <span className="tabular-nums">
                              {formatDateTimeWithTimeZone(ticket.createdAt, lang)}
                            </span>
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            isOpen ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {isOpen ? (
                            <Clock className="w-3.5 h-3.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {isOpen ? t('supportStatusOpen') : t('supportStatusResolved')}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed" dir="auto">
                        {ticket.message}
                      </p>

                      {ticket.adminReply && (
                        <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-950">
                          <div className="font-semibold text-teal-900 mb-0.5">
                            {t('supportAdminReplyLabel')}
                            {ticket.repliedAt ? (
                              <span className="font-normal text-teal-700 tabular-nums">
                                {' · '}
                                {formatDateTimeWithTimeZone(ticket.repliedAt, lang)}
                              </span>
                            ) : null}
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed" dir="auto">
                            {ticket.adminReply}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
