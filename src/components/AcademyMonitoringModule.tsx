import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Search,
  Send,
  UserCheck,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  buildTeacherComplianceSummaries,
  DailySessionMonitorItem,
  DailySessionMonitorSummary,
} from '../lib/sessionMonitoring';
import { formatDateTimeWithTimeZone } from '../lib/utils';
import type { AcademyTeacher, CourseGroup } from '../types/sila';

interface AcademyMonitoringModuleProps {
  monitorSummary: DailySessionMonitorSummary;
  teachers: AcademyTeacher[];
  courseGroups: CourseGroup[];
  monitorFilter:
    | 'all'
    | 'approaching'
    | 'pending_link'
    | 'link_uploaded'
    | 'missing_eval'
    | 'eval_completed';
  onChangeMonitorFilter: (
    next:
      | 'all'
      | 'approaching'
      | 'pending_link'
      | 'link_uploaded'
      | 'missing_eval'
      | 'eval_completed'
  ) => void;
  linkDrafts: Record<string, string>;
  onChangeLinkDraft: (key: string, value: string) => void;
  savingMonitorKey: string | null;
  onSaveLink: (item: DailySessionMonitorItem) => Promise<void> | void;
  onReviewGroupEvaluation: (group: CourseGroup) => void;
  onReviewEnrollmentFollowUp: (enrollmentId: string) => void;
}

export function AcademyMonitoringModule({
  monitorSummary,
  teachers,
  courseGroups,
  monitorFilter,
  onChangeMonitorFilter,
  linkDrafts,
  onChangeLinkDraft,
  savingMonitorKey,
  onSaveLink,
  onReviewGroupEvaluation,
  onReviewEnrollmentFollowUp,
}: AcademyMonitoringModuleProps) {
  const { lang, t } = useLanguage();
  const [teacherFilter, setTeacherFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const items = monitorSummary.items;

  const groupSessionsCount = useMemo(
    () => items.filter((i) => i.sourceType === 'course_group').length,
    [items]
  );
  const enrollmentSessionsCount = items.length - groupSessionsCount;

  const teacherOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const tch of teachers) {
      if (tch.status === 'inactive') continue;
      map.set(`id:${tch.id}`, tch.teacher_name);
    }
    let hasUnassigned = false;
    for (const item of items) {
      if (item.teacherId && !map.has(`id:${item.teacherId}`)) {
        map.set(`id:${item.teacherId}`, item.teacherName || t('noTeacherAssignedLabel'));
      } else if (!item.teacherId && item.teacherUid && !map.has(`uid:${item.teacherUid}`)) {
        map.set(`uid:${item.teacherUid}`, item.teacherName || t('noTeacherAssignedLabel'));
      } else if (!item.teacherId && !item.teacherUid) {
        hasUnassigned = true;
      }
    }
    return {
      entries: Array.from(map.entries()).map(([key, label]) => ({ key, label })),
      hasUnassigned,
    };
  }, [teachers, items, t]);

  const groupOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      const key = item.groupId ? `grp:${item.groupId}` : `title:${item.title}`;
      if (!map.has(key)) {
        map.set(key, item.title);
      }
    }
    return Array.from(map.entries()).map(([key, title]) => ({ key, title }));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (teacherFilter !== 'all') {
        if (teacherFilter === 'unassigned') {
          if (item.teacherId || item.teacherUid) return false;
        } else if (teacherFilter.startsWith('id:')) {
          const targetId = teacherFilter.slice(3);
          const matchedTeacher = teachers.find((tch) => tch.id === targetId);
          const matchesId = item.teacherId === targetId;
          const matchesUid =
            matchedTeacher?.teacher_uid && item.teacherUid === matchedTeacher.teacher_uid;
          if (!matchesId && !matchesUid) return false;
        } else if (teacherFilter.startsWith('uid:')) {
          if (item.teacherUid !== teacherFilter.slice(4)) return false;
        }
      }

      if (groupFilter !== 'all') {
        const itemGroupKey = item.groupId ? `grp:${item.groupId}` : `title:${item.title}`;
        if (itemGroupKey !== groupFilter) return false;
      }

      if (monitorFilter === 'approaching' && item.alertLevel !== 'approaching_missing_link') {
        return false;
      }
      if (monitorFilter === 'pending_link' && item.linkStatus !== 'pending_link') {
        return false;
      }
      if (monitorFilter === 'link_uploaded' && item.linkStatus !== 'link_uploaded') {
        return false;
      }
      if (monitorFilter === 'missing_eval' && !item.missingEvaluationAlert) {
        return false;
      }
      if (
        monitorFilter === 'eval_completed' &&
        item.evaluationStatus !== 'completed'
      ) {
        return false;
      }

      if (q) {
        const hay = `${item.teacherName || ''} ${item.title} ${item.participantLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [items, teacherFilter, groupFilter, monitorFilter, searchQuery, teachers]);

  const teacherCompliance = useMemo(
    () =>
      buildTeacherComplianceSummaries({
        monitorItems: items,
        teachers,
        unassignedLabel: t('noTeacherAssignedLabel'),
      }),
    [items, teachers, t]
  );

  const renderEvaluationBadge = (item: DailySessionMonitorItem) => {
    const ratio = `${item.completedEvaluationsCount}/${item.expectedEvaluationsCount}`;
    if (item.evaluationStatus === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 tabular-nums">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>
            {t('evalStatusCompleted')} ({ratio})
          </span>
        </span>
      );
    }
    if (item.evaluationStatus === 'partial') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 tabular-nums">
          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
          <span>
            {t('evalStatusPartial')} ({ratio})
          </span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 tabular-nums">
        <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        <span>
          {t('evalStatusPending')} ({ratio})
        </span>
      </span>
    );
  };

  const renderAlertCell = (item: DailySessionMonitorItem) => {
    if (item.alertLevel === 'approaching_missing_link') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-bold whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
          <span>{t('approachingMissingLinkAlert')}</span>
        </span>
      );
    }
    if (item.missingEvaluationAlert) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
          <span>{t('pastSessionMissingEvalAlert')}</span>
        </span>
      );
    }
    return (
      <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
        {t('onTrackStatusLabel')}
      </span>
    );
  };

  const handleReviewEvaluation = (item: DailySessionMonitorItem) => {
    if (item.sourceType === 'course_group') {
      const grp = courseGroups.find((g) => g.id === item.sourceId);
      if (grp) onReviewGroupEvaluation(grp);
    } else {
      onReviewEnrollmentFollowUp(item.sourceId);
    }
  };

  const handleSelectTeacherFromSummary = (summaryTeacherId?: string, summaryTeacherUid?: string) => {
    if (summaryTeacherId) {
      setTeacherFilter(`id:${summaryTeacherId}`);
    } else if (summaryTeacherUid) {
      setTeacherFilter(`uid:${summaryTeacherUid}`);
    } else {
      setTeacherFilter('unassigned');
    }
  };

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            {t('teacherSessionMonitoringTab')}
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            {t('dailySessionsMonitoringSubtitle')}
          </p>
        </div>
      </div>

      {/* 1. Academy Monitoring Overview Cards */}
      <div
        aria-label={t('teacherSessionMonitoringTab')}
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="bg-white p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500">
            {t('monitoringOverviewToday')}
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums">
            {monitorSummary.totalCount}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {groupSessionsCount} {t('academyGroupsTabLabel')} · {enrollmentSessionsCount}{' '}
            {t('oneOnOneShortLabel')}
          </p>
        </div>

        <div className="bg-white p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500">
            {t('monitoringLinksCardLabel')}
          </p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums">
            {monitorSummary.uploadedCount}
            <span className="text-sm font-semibold text-amber-700 ms-1.5">
              / {monitorSummary.pendingCount} {t('pendingLinkBadge')}
            </span>
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {t('linkUploadedBadge')} vs. {t('pendingLinkBadge')}
          </p>
        </div>

        <div className="bg-white p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500">
            {t('monitoringEvaluationsCardLabel')}
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums">
            {monitorSummary.completedEvaluationsCount}
            <span className="text-sm font-semibold text-slate-500 ms-1.5">
              / {monitorSummary.pendingEvaluationsCount} {t('evalStatusPending')}
            </span>
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {monitorSummary.evaluatedSessionsCount}/{monitorSummary.totalCount}{' '}
            {t('evalStatusCompleted')}
          </p>
        </div>

        <div
          className={`p-4 space-y-1 ${
            monitorSummary.approachingMissingCount > 0 ? 'bg-rose-50/70' : 'bg-white'
          }`}
        >
          <p className="text-[11px] font-medium text-slate-600">
            {t('monitoringUrgentAlertsCardLabel')}
          </p>
          <p
            className={`text-2xl font-bold tabular-nums ${
              monitorSummary.approachingMissingCount > 0
                ? 'text-rose-700'
                : 'text-slate-900'
            }`}
          >
            {monitorSummary.approachingMissingCount}
          </p>
          <p className="text-[11px] text-slate-600 tabular-nums">
            {monitorSummary.pastMissingEvalCount > 0
              ? `${monitorSummary.pastMissingEvalCount} ${t('pastSessionMissingEvalAlert')}`
              : t('onTrackStatusLabel')}
          </p>
        </div>
      </div>

      {/* 2. Daily Sessions & Teacher Compliance Table */}
      <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3 bg-slate-50/40">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('searchStudentsPlaceholder')}
                  aria-label={t('searchStudentsPlaceholder')}
                  className="w-full ps-8 pe-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:border-teal-600 focus:outline-none"
                />
              </div>

              <select
                value={teacherFilter}
                onChange={(e) => setTeacherFilter(e.target.value)}
                aria-label={t('monitoringColTeacher')}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 font-medium"
              >
                <option value="all">{t('monitoringFilterByTeacher')}</option>
                {teacherOptions.entries.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
                {teacherOptions.hasUnassigned && (
                  <option value="unassigned">{t('noTeacherAssignedLabel')}</option>
                )}
              </select>

              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                aria-label={t('monitoringColGroupSession')}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 font-medium max-w-[220px]"
              >
                <option value="all">{t('monitoringFilterByGroup')}</option>
                {groupOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { key: 'all', label: t('allTodayFilter'), count: monitorSummary.totalCount },
                  {
                    key: 'approaching',
                    label: t('approachingOnlyFilter'),
                    count: monitorSummary.approachingMissingCount,
                  },
                  {
                    key: 'pending_link',
                    label: t('pendingOnlyFilter'),
                    count: monitorSummary.pendingCount,
                  },
                  {
                    key: 'link_uploaded',
                    label: t('uploadedOnlyFilter'),
                    count: monitorSummary.uploadedCount,
                  },
                  {
                    key: 'missing_eval',
                    label: t('monitoringFilterMissingEval'),
                    count: monitorSummary.pastMissingEvalCount,
                  },
                  {
                    key: 'eval_completed',
                    label: t('monitoringFilterEvalCompleted'),
                    count: monitorSummary.evaluatedSessionsCount,
                  },
                ] as const
              ).map((tab) => {
                const active = monitorFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => onChangeMonitorFilter(tab.key)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : tab.key === 'approaching' && tab.count > 0
                        ? 'text-rose-800 hover:bg-rose-100/70'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono tabular-nums">({tab.count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {t('noDailySessionsMatch')}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-start border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-3 text-start">{t('monitoringColTeacher')}</th>
                    <th className="py-2.5 px-3 text-start">{t('monitoringColGroupSession')}</th>
                    <th className="py-2.5 px-3 text-start">{t('monitoringColScheduledTime')}</th>
                    <th className="py-2.5 px-3 text-start">{t('monitoringColLinkStatus')}</th>
                    <th className="py-2.5 px-3 text-start">{t('monitoringColEvaluationStatus')}</th>
                    <th className="py-2.5 px-3 text-start">{t('monitoringColAlert')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => {
                    const draftVal = linkDrafts[item.key] || '';
                    const isSaving = savingMonitorKey === item.key;
                    const rowBg =
                      item.alertLevel === 'approaching_missing_link'
                        ? 'bg-rose-50/40 hover:bg-rose-50/70'
                        : item.missingEvaluationAlert
                        ? 'bg-amber-50/30 hover:bg-amber-50/60'
                        : 'hover:bg-slate-50/70';

                    return (
                      <tr key={item.key} className={`transition-colors ${rowBg}`}>
                        <td className="py-3 px-3 align-top">
                          <span dir="auto" className="font-semibold text-slate-900 block">
                            {item.teacherName || t('noTeacherAssignedLabel')}
                          </span>
                        </td>

                        <td className="py-3 px-3 align-top max-w-[240px]">
                          <p dir="auto" className="font-semibold text-slate-900 truncate">
                            {item.title}
                          </p>
                          <p dir="auto" className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.participantLabel}
                          </p>
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span className="font-mono font-semibold text-slate-900 tabular-nums block">
                            {formatDateTimeWithTimeZone(item.scheduledAt, lang)}
                          </span>
                          {!item.isPastSession &&
                            item.minutesUntilStart >= 0 &&
                            item.minutesUntilStart <= 60 && (
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                {t('startsInMinutesLabel')} {item.minutesUntilStart}
                                {t('minutesUnitShort')}
                              </span>
                            )}
                        </td>

                        <td className="py-3 px-3 align-top min-w-[260px]">
                          <div className="space-y-1.5">
                            {item.linkStatus === 'link_uploaded' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 tabular-nums">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {t('linkUploadedBadge')}
                                  {item.linkUploadedAt
                                    ? ` · ${formatDateTimeWithTimeZone(item.linkUploadedAt, lang)}`
                                    : ''}
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span>{t('pendingLinkBadge')}</span>
                              </span>
                            )}

                            <div className="flex items-center gap-1.5">
                              <input
                                type="url"
                                value={draftVal}
                                onChange={(e) => onChangeLinkDraft(item.key, e.target.value)}
                                placeholder={t('sessionLinkInputPlaceholder')}
                                aria-label={`${t('sessionLinkFieldLabel')} - ${item.title}`}
                                className="flex-1 min-w-0 px-2.5 py-1 text-[11px] border border-slate-200 rounded-md bg-white focus:border-teal-600 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isSaving || !draftVal.trim()}
                                onClick={() => void onSaveLink(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-45"
                              >
                                <Send className="w-3 h-3" />
                                <span>{isSaving ? '...' : t('saveAndSendLinkBtn')}</span>
                              </button>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            {renderEvaluationBadge(item)}
                            <button
                              type="button"
                              onClick={() => handleReviewEvaluation(item)}
                              className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              {t('reviewEvalBtn')}
                            </button>
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top">{renderAlertCell(item)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Rows */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredItems.map((item) => {
                const draftVal = linkDrafts[item.key] || '';
                const isSaving = savingMonitorKey === item.key;
                return (
                  <div
                    key={item.key}
                    className={`p-3.5 space-y-2.5 ${
                      item.alertLevel === 'approaching_missing_link'
                        ? 'bg-rose-50/50'
                        : item.missingEvaluationAlert
                        ? 'bg-amber-50/30'
                        : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p dir="auto" className="text-xs font-bold text-slate-900 truncate">
                          {item.title}
                        </p>
                        <p dir="auto" className="text-[11px] text-slate-600 truncate">
                          {item.teacherName || t('noTeacherAssignedLabel')} · {item.participantLabel}
                        </p>
                      </div>
                      {renderAlertCell(item)}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-slate-800 tabular-nums">
                        {formatDateTimeWithTimeZone(item.scheduledAt, lang)}
                      </span>
                      <div className="flex items-center gap-2">
                        {renderEvaluationBadge(item)}
                        <button
                          type="button"
                          onClick={() => handleReviewEvaluation(item)}
                          className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          {t('reviewEvalBtn')}
                        </button>
                      </div>
                    </div>

                    <div className="text-[11px]">
                      {item.linkStatus === 'link_uploaded' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {t('linkUploadedBadge')}
                            {item.linkUploadedAt
                              ? ` · ${formatDateTimeWithTimeZone(item.linkUploadedAt, lang)}`
                              : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{t('pendingLinkBadge')}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={draftVal}
                        onChange={(e) => onChangeLinkDraft(item.key, e.target.value)}
                        placeholder={t('sessionLinkInputPlaceholder')}
                        aria-label={`${t('sessionLinkFieldLabel')} - ${item.title}`}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                      />
                      <button
                        type="button"
                        disabled={isSaving || !draftVal.trim()}
                        onClick={() => void onSaveLink(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-45"
                      >
                        <Send className="w-3 h-3" />
                        <span>{isSaving ? '...' : t('saveAndSendLinkBtn')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* 3. Teacher Accountability Summary */}
      <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/40">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-teal-700 shrink-0" />
            <h4 className="text-sm font-bold text-slate-900">
              {t('teacherAccountabilityTitle')}
            </h4>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            {t('teacherAccountabilitySubtitle')}
          </p>
        </div>

        {teacherCompliance.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {t('noTeachersYet')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-3 text-start">{t('monitoringColTeacher')}</th>
                  <th className="py-2.5 px-3 text-start">{t('monitoringOverviewToday')}</th>
                  <th className="py-2.5 px-3 text-start">{t('onTimeLinksRateLabel')}</th>
                  <th className="py-2.5 px-3 text-start">{t('evalCompletionRateLabel')}</th>
                  <th className="py-2.5 px-3 text-start">{t('recentAlertsColLabel')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teacherCompliance.map((tc) => (
                  <tr
                    key={tc.teacherKey}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectTeacherFromSummary(tc.teacherId, tc.teacherUid)
                        }
                        className="text-start group cursor-pointer"
                      >
                        <span
                          dir="auto"
                          className="font-bold text-slate-900 group-hover:text-teal-700 transition-colors block"
                        >
                          {tc.teacherName}
                        </span>
                        {tc.specialty && (
                          <span className="text-[11px] text-slate-500 block">
                            {tc.specialty}
                          </span>
                        )}
                      </button>
                    </td>

                    <td className="py-3 px-3 tabular-nums font-semibold text-slate-800">
                      {tc.totalSessionsToday > 0
                        ? tc.totalSessionsToday
                        : t('noScheduledTodayMuted')}
                    </td>

                    <td className="py-3 px-3 min-w-[160px]">
                      {tc.onTimeLinkRatePercent === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-semibold text-slate-800">
                              {tc.onTimeLinkUploadsCount}/{tc.totalSessionsToday}
                            </span>
                            <span
                              className={`font-bold ${
                                tc.onTimeLinkRatePercent >= 90
                                  ? 'text-emerald-700'
                                  : tc.onTimeLinkRatePercent >= 50
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {tc.onTimeLinkRatePercent}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                tc.onTimeLinkRatePercent >= 90
                                  ? 'bg-emerald-600'
                                  : tc.onTimeLinkRatePercent >= 50
                                  ? 'bg-amber-500'
                                  : 'bg-rose-600'
                              }`}
                              style={{ width: `${tc.onTimeLinkRatePercent}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 min-w-[160px]">
                      {tc.evaluationCompletionRatePercent === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-semibold text-slate-800">
                              {tc.completedEvaluationsCount}/{tc.expectedEvaluationsCount}
                            </span>
                            <span
                              className={`font-bold ${
                                tc.evaluationCompletionRatePercent >= 90
                                  ? 'text-emerald-700'
                                  : tc.evaluationCompletionRatePercent >= 50
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {tc.evaluationCompletionRatePercent}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                tc.evaluationCompletionRatePercent >= 90
                                  ? 'bg-emerald-600'
                                  : tc.evaluationCompletionRatePercent >= 50
                                  ? 'bg-amber-500'
                                  : 'bg-rose-600'
                              }`}
                              style={{ width: `${tc.evaluationCompletionRatePercent}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      {tc.totalAlertsCount > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {tc.approachingMissingLinkCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-bold tabular-nums">
                              <AlertTriangle className="w-3 h-3 text-rose-600" />
                              <span>
                                {tc.approachingMissingLinkCount} {t('pendingLinkBadge')}
                              </span>
                            </span>
                          )}
                          {tc.pastMissingEvaluationCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold tabular-nums">
                              <ClipboardCheck className="w-3 h-3 text-amber-700" />
                              <span>
                                {tc.pastMissingEvaluationCount} {t('monitoringFilterMissingEval')}
                              </span>
                            </span>
                          )}
                        </div>
                      ) : tc.complianceState === 'attention' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('complianceStatusAttention')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('complianceStatusGood')}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
