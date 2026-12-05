import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  FileCheck2,
  Loader2,
  Send,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { downloadAttachment } from '../lib/storageUpload';
import { formatDateTime } from '../lib/utils';
import { gradeStudentHomework } from '../services/silaData';
import type {
  ClassEnrollment,
  HomeworkGradeStatus,
  LessonAttendanceLog,
  UserProfile,
} from '../types/sila';

interface HomeworkGradingBoxProps {
  enrollment: ClassEnrollment;
  log: LessonAttendanceLog;
  grader: UserProfile;
  canGrade: boolean;
  onGraded?: (msg: string) => void;
  onError?: (err: string) => void;
}

export function HomeworkGradingBox({
  enrollment,
  log,
  grader,
  canGrade,
  onGraded,
  onError,
}: HomeworkGradingBoxProps) {
  const { lang, t } = useLanguage();
  const [gradeStatus, setGradeStatus] = useState<HomeworkGradeStatus>(
    log.homework_grade_status === 'needs_revision' ? 'needs_revision' : 'graded'
  );
  const [scoreInput, setScoreInput] = useState(
    log.homework_score !== undefined ? String(log.homework_score) : ''
  );
  const [maxScoreInput, setMaxScoreInput] = useState(
    log.homework_max_score !== undefined ? String(log.homework_max_score) : '10'
  );
  const [feedbackInput, setFeedbackInput] = useState(log.homework_grade_feedback || '');
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    setGradeStatus(log.homework_grade_status === 'needs_revision' ? 'needs_revision' : 'graded');
    setScoreInput(log.homework_score !== undefined ? String(log.homework_score) : '');
    setMaxScoreInput(log.homework_max_score !== undefined ? String(log.homework_max_score) : '10');
    setFeedbackInput(log.homework_grade_feedback || '');
  }, [
    log.id,
    log.homework_grade_status,
    log.homework_score,
    log.homework_max_score,
    log.homework_grade_feedback,
  ]);

  const hasSubmission = Boolean(
    log.homework_submitted_at || log.homework_submission_notes || log.homework_submission_url
  );
  const hasHomework = Boolean(
    log.homework_title || log.homework_instructions || log.homework_attachment_url
  );

  if (!hasSubmission && !hasHomework && !log.homework_graded_at) {
    return null;
  }

  const handleDownloadSubmission = async () => {
    if (!log.homework_submission_url) return;
    setDownloading(true);
    try {
      await downloadAttachment(
        log.homework_submission_url,
        log.homework_submission_name || `submission_session_${log.session_number}`
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('downloadSubmissionError'));
    } finally {
      setDownloading(false);
    }
  };

  const handleSubmitGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGrade) return;
    setSaving(true);
    try {
      const parsedScore = scoreInput.trim() !== '' ? Number(scoreInput) : null;
      const parsedMax = maxScoreInput.trim() !== '' ? Number(maxScoreInput) : 10;
      await gradeStudentHomework({
        enrollment,
        log,
        grader,
        gradeStatus,
        score: parsedScore,
        maxScore: parsedMax,
        feedback: feedbackInput,
      });
      setFormOpen(false);
      onGraded?.(t('homeworkGradedMsg'));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('saveHomeworkGradeError'));
    } finally {
      setSaving(false);
    }
  };

  const gradeBadge =
    log.homework_grade_status === 'graded'
      ? {
          cls: 'bg-emerald-100 text-emerald-900',
          label: t('homeworkGradedBadge'),
        }
      : log.homework_grade_status === 'needs_revision'
      ? {
          cls: 'bg-amber-100 text-amber-900',
          label: t('homeworkNeedsRevisionBadge'),
        }
      : hasSubmission
      ? {
          cls: 'bg-blue-100 text-blue-900',
          label: t('homeworkPendingGradeBadge'),
        }
      : null;

  return (
    <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <FileCheck2 className="w-3.5 h-3.5 text-teal-700" />
          <span className="font-bold text-slate-800">{t('homeworkSubmissionTitle')}</span>
          {gradeBadge && (
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${gradeBadge.cls}`}>
              {gradeBadge.label}
            </span>
          )}
          {typeof log.homework_score === 'number' && (
            <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold tabular-nums">
              {log.homework_score}/{log.homework_max_score || 10}
            </span>
          )}
        </div>

        {canGrade && (
          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-bold cursor-pointer"
          >
            <Award className="w-3 h-3" />
            <span>{formOpen ? t('cancelBtn') : t('gradeHomeworkTitle')}</span>
          </button>
        )}
      </div>

      {hasSubmission ? (
        <div className="space-y-1.5 bg-white p-2 rounded-lg border border-slate-200">
          {log.homework_submitted_at && (
            <p className="text-[10px] text-slate-500 tabular-nums">
              {t('homeworkSubmittedBadge')}: {formatDateTime(log.homework_submitted_at, lang)}
            </p>
          )}
          {log.homework_submission_notes && (
            <p dir="auto" className="text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
              {log.homework_submission_notes}
            </p>
          )}
          {log.homework_submission_url && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadSubmission()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 hover:border-teal-500 text-slate-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>{log.homework_submission_name || t('homeworkSubmissionFileLabel')}</span>
            </button>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          {t('noStudentSubmissionYetMsg')}
        </p>
      )}

      {log.homework_grade_feedback && (
        <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200 text-emerald-950 space-y-0.5">
          <div className="flex items-center gap-1 font-bold text-[10px]">
            <CheckCircle2 className="w-3 h-3 text-emerald-700" />
            <span>
              {t('homeworkGradeFeedbackLabel')}
              {log.homework_graded_by_name ? ` (${log.homework_graded_by_name})` : ''}
            </span>
          </div>
          <p dir="auto" className="break-words">{log.homework_grade_feedback}</p>
        </div>
      )}

      {formOpen && canGrade && (
        <form
          onSubmit={(e) => void handleSubmitGrade(e)}
          className="p-3 rounded-lg bg-white border border-teal-200 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="space-y-0.5">
              <label className="block text-[10px] font-semibold text-slate-700">
                {t('gradeStatusLabel')}
              </label>
              <select
                value={gradeStatus}
                onChange={(e) => setGradeStatus(e.target.value as HomeworkGradeStatus)}
                className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="graded">{t('homeworkGradedBadge')}</option>
                <option value="needs_revision">{t('homeworkNeedsRevisionBadge')}</option>
              </select>
            </div>
            <div className="space-y-0.5">
              <label className="block text-[10px] font-semibold text-slate-700">
                {t('homeworkScoreLabel')}
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                step="any"
                value={scoreInput}
                onChange={(e) => setScoreInput(e.target.value)}
                placeholder="10"
                className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div className="space-y-0.5">
              <label className="block text-[10px] font-semibold text-slate-700">
                {t('homeworkMaxScoreLabel')}
              </label>
              <input
                type="number"
                min={1}
                max={1000}
                step="any"
                value={maxScoreInput}
                onChange={(e) => setMaxScoreInput(e.target.value)}
                className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-0.5">
            <label className="block text-[10px] font-semibold text-slate-700">
              {t('homeworkGradeFeedbackLabel')}
            </label>
            <textarea
              rows={2}
              value={feedbackInput}
              onChange={(e) => setFeedbackInput(e.target.value)}
              placeholder={t('homeworkGradeFeedbackPlaceholder')}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{saving ? '...' : t('saveAndNotifyGradeBtn')}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
