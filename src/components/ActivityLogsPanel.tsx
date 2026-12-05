import React, { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileJson,
  FileSpreadsheet,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
} from 'lucide-react';
import { getTranslation, Lang } from '../i18n/translations';
import {
  ALL_ACTIVITY_CATEGORIES,
  ActivityCategory,
  ActivityDateRange,
  ActivityTone,
  buildActivityLogsCsv,
  buildActivityLogsJson,
  computeActivityLogStats,
  enrichActivityLogs,
  filterActivityLogs,
  getActivityActionLabel,
  getActivityCategoryLabel,
  groupActivityLogsByDay,
} from '../lib/activityLogs';
import { downloadTextFile, formatBackupDateStamp } from '../lib/fileDownloader';
import { formatDateTime, formatRelativeTimeAgo, isValidDate } from '../lib/utils';
import { ActivityLog, UserProfile } from '../types/sila';

export interface ActivityLogsPanelProps {
  mode: 'admin' | 'user';
  lang: Lang;
  title?: string;
  logs: ActivityLog[];
  users?: UserProfile[];
  loading?: boolean;
  onRefresh?: () => void | Promise<void>;
  hasMoreOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void | Promise<void>;
}

const TONE_BADGE_CLASSES: Record<ActivityTone, string> = {
  teal: 'bg-teal-50 text-teal-800 border-teal-200',
  sky: 'bg-sky-50 text-sky-800 border-sky-200',
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-50 text-amber-900 border-amber-200',
  rose: 'bg-rose-50 text-rose-800 border-rose-200',
  indigo: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
};

const TONE_DOT_CLASSES: Record<ActivityTone, string> = {
  teal: 'bg-teal-600',
  sky: 'bg-sky-600',
  emerald: 'bg-emerald-600',
  amber: 'bg-amber-500',
  rose: 'bg-rose-600',
  indigo: 'bg-indigo-600',
  slate: 'bg-slate-500',
};

export const ActivityLogsPanel: React.FC<ActivityLogsPanelProps> = ({
  mode,
  lang,
  title,
  logs,
  users = [],
  loading = false,
  onRefresh,
  hasMoreOlder = false,
  loadingOlder = false,
  onLoadOlder,
}) => {
  const t = (key: Parameters<typeof getTranslation>[1], params?: Record<string, string | number>) =>
    getTranslation(lang, key, params);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ActivityCategory | 'all'>('all');
  const [actionType, setActionType] = useState<string>('all');
  const [userId, setUserId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<ActivityDateRange>('all');
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [exportError, setExportError] = useState<string>('');
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);

  const usersById = useMemo(() => {
    const map = new Map<string, Pick<UserProfile, 'uid' | 'full_name' | 'username' | 'role'>>();
    for (const u of users) {
      map.set(u.uid, {
        uid: u.uid,
        full_name: u.full_name,
        username: u.username,
        role: u.role,
      });
    }
    return map;
  }, [users]);

  const enrichedLogs = useMemo(
    () => enrichActivityLogs(logs, usersById),
    [logs, usersById]
  );

  const availableActionTypes = useMemo(() => {
    const set = new Set<string>();
    for (const item of enrichedLogs) {
      if (item.log.action_type) set.add(item.log.action_type);
    }
    return Array.from(set).sort();
  }, [enrichedLogs]);

  const availableUsers = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of enrichedLogs) {
      if (!item.log.user_id) continue;
      if (!map.has(item.log.user_id)) {
        const label = item.actorUsername
          ? `${item.actorName} (@${item.actorUsername})`
          : item.actorName;
        map.set(item.log.user_id, label);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [enrichedLogs]);

  const filteredLogs = useMemo(
    () =>
      filterActivityLogs(enrichedLogs, {
        search,
        category,
        actionType,
        userId,
        dateRange,
      }),
    [enrichedLogs, search, category, actionType, userId, dateRange]
  );

  const stats = useMemo(() => computeActivityLogStats(filteredLogs), [filteredLogs]);

  const hasActiveFilters =
    search.trim() !== '' ||
    category !== 'all' ||
    actionType !== 'all' ||
    userId !== 'all' ||
    dateRange !== 'all';

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, safePage, pageSize]);

  const groupedLogs = useMemo(
    () => groupActivityLogsByDay(paginatedLogs, lang),
    [paginatedLogs, lang]
  );

  const resetFilters = () => {
    setSearch('');
    setCategory('all');
    setActionType('all');
    setUserId('all');
    setDateRange('all');
    setPage(1);
  };

  const toggleDetails = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExportError('');
    setExporting(format);
    try {
      const prefix = mode === 'admin' ? 'sila-platform-activity' : 'sila-my-activity';
      const stamp = formatBackupDateStamp();
      if (format === 'csv') {
        const csv = buildActivityLogsCsv(filteredLogs, lang);
        await downloadTextFile({
          content: csv,
          fileName: `${prefix}-${stamp}.csv`,
          mimeType: 'text/csv;charset=utf-8',
          lang,
        });
      } else {
        const json = buildActivityLogsJson(filteredLogs);
        await downloadTextFile({
          content: json,
          fileName: `${prefix}-${stamp}.json`,
          mimeType: 'application/json;charset=utf-8',
          lang,
        });
      }
    } catch {
      setExportError(t('activityExportError'));
    } finally {
      setExporting(null);
    }
  };

  const panelTitle = title || t('activityLogsTitle');
  const subtitle = mode === 'admin' ? t('activityAdminSubtitle') : t('activityUserSubtitle');

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
            <Activity className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">{panelTitle}</h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRefresh && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? t('loadingShortLabel') : t('refreshBtn')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={exporting !== null || filteredLogs.length === 0}
            onClick={() => void handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            {exporting === 'csv' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            )}
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={exporting !== null || filteredLogs.length === 0}
            onClick={() => void handleExport('json')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            {exporting === 'json' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileJson className="w-3.5 h-3.5 text-indigo-700" />
            )}
            <span>JSON</span>
          </button>
        </div>
      </div>

      {exportError && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
          {exportError}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="text-[11px] font-medium text-slate-500">{t('activityKpiMatching')}</div>
          <div className="text-lg font-bold text-slate-900 font-mono-tabular mt-0.5">
            {stats.total}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="text-[11px] font-medium text-slate-500">{t('activityKpiToday')}</div>
          <div className="text-lg font-bold text-teal-800 font-mono-tabular mt-0.5">
            {stats.todayCount}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="text-[11px] font-medium text-slate-500">{t('activityKpiLast7Days')}</div>
          <div className="text-lg font-bold text-slate-900 font-mono-tabular mt-0.5">
            {stats.last7DaysCount}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="text-[11px] font-medium text-slate-500">
            {mode === 'admin' ? t('activityKpiUniqueActors') : t('activityKpiTopCategory')}
          </div>
          <div className="text-sm sm:text-base font-bold text-slate-900 mt-1 truncate">
            {mode === 'admin' ? (
              <span className="font-mono-tabular">{stats.uniqueUsersCount}</span>
            ) : stats.topCategory ? (
              getActivityCategoryLabel(stats.topCategory, lang)
            ) : (
              '—'
            )}
          </div>
        </div>
      </div>

      {/* Category Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setCategory('all');
            setPage(1);
          }}
          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
            category === 'all'
              ? 'bg-teal-700 text-white border-teal-700'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {t('activityAllEventsOption')} ({enrichedLogs.length})
        </button>
        {ALL_ACTIVITY_CATEGORIES.map((cat) => {
          const count = enrichedLogs.filter((i) => i.descriptor.category === cat).length;
          if (count === 0 && category !== cat) return null;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                category === cat
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {getActivityCategoryLabel(cat, lang)} ({count})
            </button>
          );
        })}
      </div>

      {/* Search & Facet Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <div className={`relative ${mode === 'admin' ? 'lg:col-span-5' : 'lg:col-span-6'}`}>
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label={t('activitySearchAria')}
            placeholder={
              mode === 'admin'
                ? t('activitySearchAdminPlaceholder')
                : t('activitySearchUserPlaceholder')
            }
            className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
          />
        </div>

        <div className="lg:col-span-3">
          <select
            value={actionType}
            onChange={(e) => {
              setActionType(e.target.value);
              setPage(1);
            }}
            aria-label={t('activityFilterEventAria')}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
          >
            <option value="all">{t('activityAllEventsOption')}</option>
            {availableActionTypes.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>

        {mode === 'admin' && (
          <div className="lg:col-span-2">
            <select
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value);
                setPage(1);
              }}
              aria-label={t('activityFilterUserAria')}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
            >
              <option value="all">{t('activityAllUsersOption')}</option>
              {availableUsers.map(([uid, label]) => (
                <option key={uid} value={uid}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className={mode === 'admin' ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <select
            value={dateRange}
            onChange={(e) => {
              setDateRange(e.target.value as ActivityDateRange);
              setPage(1);
            }}
            aria-label={t('activityFilterDateAria')}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
          >
            <option value="all">{t('activityDateAllOption')}</option>
            <option value="today">{t('activityDateTodayOption')}</option>
            <option value="7d">{t('activityDate7dOption')}</option>
            <option value="30d">{t('activityDate30dOption')}</option>
          </select>
        </div>
      </div>

      {/* Filter status */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-teal-50/70 border border-teal-200 text-xs text-teal-900">
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>
              {t('activityShowingFilteredMsg', {
                filtered: filteredLogs.length,
                total: enrichedLogs.length,
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:text-teal-950 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{t('clearFiltersBtn')}</span>
          </button>
        </div>
      )}

      {/* Content */}
      {loading && enrichedLogs.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          <span>{t('activityLoadingMsg')}</span>
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 space-y-2">
          <p className="text-xs font-medium text-slate-600">
            {hasActiveFilters ? t('activityEmptyFilteredMsg') : t('activityEmptyMsg')}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('resetFiltersBtn')}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedLogs.map((group) => (
            <div key={group.key} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {group.label}
                </span>
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  {group.items.length}
                </span>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                {group.items.map((item) => {
                  const isExpanded = Boolean(expandedIds[item.log.id]);
                  const actionLabel = getActivityActionLabel(item.descriptor, lang);
                  const categoryLabel = getActivityCategoryLabel(item.descriptor.category, lang);
                  const toneBadge = TONE_BADGE_CLASSES[item.descriptor.tone];
                  const toneDot = TONE_DOT_CLASSES[item.descriptor.tone];
                  const createdValid = isValidDate(item.log.created_at);

                  return (
                    <div key={item.log.id} className="p-3 sm:p-3.5 hover:bg-slate-50/60 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${toneBadge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${toneDot}`} />
                              <span>{actionLabel}</span>
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                              {categoryLabel}
                            </span>
                            {mode === 'admin' && item.log.user_id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setUserId(item.log.user_id);
                                  setPage(1);
                                }}
                                title={t('activityFilterActorTitle')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-200 text-[11px] font-medium text-slate-700 cursor-pointer"
                              >
                                <Users className="w-3 h-3 text-slate-400" />
                                <span dir="auto" className="truncate max-w-[160px]">
                                  {item.actorName}
                                </span>
                                {item.actorUsername && (
                                  <span className="text-slate-400 font-mono-tabular">
                                    @{item.actorUsername}
                                  </span>
                                )}
                              </button>
                            )}
                          </div>

                          <p dir="auto" className="text-xs text-slate-800 leading-relaxed break-words">
                            {item.log.summary}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                          <span
                            title={createdValid ? formatDateTime(item.log.created_at, lang) : ''}
                            className="text-[11px] text-slate-500 font-mono-tabular whitespace-nowrap"
                          >
                            {createdValid
                              ? `${formatRelativeTimeAgo(item.log.created_at, lang)} · ${formatDateTime(
                                  item.log.created_at,
                                  lang
                                )}`
                              : '—'}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleDetails(item.log.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer"
                          >
                            <span>{t('detailsBtn')}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1.5">
                          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono-tabular text-slate-600">
                            <span>
                              <strong className="text-slate-800">{t('activityLogIdLabel')}</strong>{' '}
                              {item.log.id}
                            </span>
                            <span>
                              <strong className="text-slate-800">{t('activityUserIdLabel')}</strong>{' '}
                              {item.log.user_id || t('activityActorUnknown')}
                            </span>
                            <span>
                              <strong className="text-slate-800">{t('activityCsvColCode')}:</strong>{' '}
                              {item.log.action_type}
                            </span>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-800 mb-1">
                              {t('activityMetadataTitle')}
                            </div>
                            {item.metadataEntries.length === 0 ? (
                              <p className="text-slate-500">{t('activityNoMetadataMsg')}</p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {item.metadataEntries.map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 font-mono-tabular text-[11px]"
                                  >
                                    <span className="text-slate-500">{k}:</span>
                                    <span dir="auto" className="text-slate-800 font-medium break-all">
                                      {v}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination & Load Older */}
      {(filteredLogs.length > 0 || hasMoreOlder) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {t('activityPaginationStatus', {
                page: safePage,
                total: totalPages,
                count: filteredLogs.length,
              })}
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label={t('activityPerPageAria')}
              className="px-2 py-1 rounded-md border border-slate-200 bg-white text-xs text-slate-700"
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size} / {t('perPageSuffix')}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasMoreOlder && onLoadOlder && (
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => void onLoadOlder()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold cursor-pointer disabled:opacity-50"
              >
                {loadingOlder ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{loadingOlder ? t('loadingShortLabel') : t('loadOlderBtn')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
              <span>{t('prevBtn')}</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer disabled:opacity-40"
            >
              <span>{t('nextBtn')}</span>
              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
