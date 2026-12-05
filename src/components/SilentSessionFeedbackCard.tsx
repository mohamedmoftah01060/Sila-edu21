import { FormEvent, useState } from 'react';
import { CheckCircle2, Loader2, Send, ShieldCheck, Star, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { submitSessionQualityFeedback } from '../services/silaData';
import type { SessionQualityFeedbackSourceType } from '../types/sila';

interface SilentSessionFeedbackCardProps {
  academyId: string;
  sourceType: SessionQualityFeedbackSourceType;
  sourceId: string;
  sourceTitle: string;
  sessionDate: string;
  studentId: string;
  teacherId?: string;
  teacherUid?: string;
  teacherName?: string;
  onSubmitted?: () => void;
}

export function SilentSessionFeedbackCard({
  academyId,
  sourceType,
  sourceId,
  sourceTitle,
  sessionDate,
  studentId,
  teacherId,
  teacherUid,
  teacherName,
  onSubmitted,
}: SilentSessionFeedbackCardProps) {
  const { lang, t } = useLanguage();
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  if (dismissed) return null;

  if (submitted) {
    return (
      <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/70 text-xs text-emerald-900 flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
        <span className="font-semibold">{t('silentFeedbackThanks')}</span>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrMsg('');
    setSubmitting(true);
    try {
      await submitSessionQualityFeedback({
        academyId,
        sourceType,
        sourceId,
        sourceTitle,
        sessionDate,
        studentId,
        rating,
        comment: comment.trim() || undefined,
        teacherId,
        teacherUid,
        teacherName,
      });
      setSubmitted(true);
      onSubmitted?.();
    } catch (err) {
      setErrMsg(formatFirestoreUiError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2.5 text-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <p className="font-bold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>{t('silentFeedbackTitle')}</span>
          </p>
          <p className="text-[11px] text-slate-500 leading-snug">
            {t('silentFeedbackSubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('closeBtn')}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="radiogroup" aria-label={t('silentFeedbackTitle')}>
          {[1, 2, 3, 4, 5].map((n) => {
            const active = n <= rating;
            return (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                aria-label={`${n} / 5`}
                aria-checked={rating === n}
                role="radio"
                className="p-1 rounded-md hover:bg-white cursor-pointer transition-colors"
              >
                <Star
                  className={`w-5 h-5 ${
                    active ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                  }`}
                />
              </button>
            );
          })}
          <span className="text-[11px] font-bold text-slate-700 tabular-nums ms-1">
            {rating}/5
          </span>
        </div>
        <span className="text-[11px] font-mono text-slate-500 tabular-nums">
          {sessionDate}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={t('silentFeedbackCommentPlaceholder')}
          className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
        />
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {submitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>{t('submitSilentFeedbackBtn')}</span>
        </button>
      </div>

      {errMsg && <p className="text-[11px] text-rose-700 font-medium">{errMsg}</p>}
    </form>
  );
}
