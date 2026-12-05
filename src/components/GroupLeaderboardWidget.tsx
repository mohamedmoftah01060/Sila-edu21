import { useEffect, useMemo, useState } from 'react';
import { Award, Eye, EyeOff, Loader2, Trophy } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  canUserToggleLeaderboard,
  computeStudentMonthlyPoints,
  computeTopMonthlyStudents,
  formatMonthKey,
  isLeaderboardEnabledForGroup,
} from '../lib/groupLeaderboard';
import {
  fetchGroupMonthlyPointEvents,
  toggleCourseGroupLeaderboard,
} from '../services/silaData';
import type { CourseGroup, GroupPointEvent, UserProfile } from '../types/sila';

interface GroupLeaderboardWidgetProps {
  group: CourseGroup;
  currentUser: UserProfile | null;
  onStatusMessage?: (msg: string) => void;
}

export function GroupLeaderboardWidget({
  group,
  currentUser,
  onStatusMessage,
}: GroupLeaderboardWidgetProps) {
  const { lang, t } = useLanguage();
  const monthKey = useMemo(() => formatMonthKey(new Date()), []);
  const enabled = isLeaderboardEnabledForGroup(group);
  const canToggle = canUserToggleLeaderboard(
    group,
    currentUser?.uid,
    currentUser?.role === 'super_admin'
  );
  const isStaff =
    canToggle ||
    Boolean(currentUser?.uid && group.substitute_teacher_uid === currentUser.uid);

  const [events, setEvents] = useState<GroupPointEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState('');

  useEffect(() => {
    if (!group.id || (!enabled && !isStaff)) {
      setEvents([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetchGroupMonthlyPointEvents(group.id, monthKey).then((list) => {
      if (cancelled) return;
      setEvents(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [group.id, monthKey, enabled, isStaff]);

  const topStudents = useMemo(
    () =>
      computeTopMonthlyStudents({
        events,
        group,
        monthKey,
        limit: 3,
      }),
    [events, group, monthKey]
  );

  const myPoints = useMemo(() => {
    if (!currentUser?.uid || !group.member_ids.includes(currentUser.uid)) return null;
    return computeStudentMonthlyPoints(events, currentUser.uid, monthKey);
  }, [events, currentUser?.uid, group.member_ids, monthKey]);

  // If disabled for students and viewer is not staff, render nothing
  if (!enabled && !isStaff) {
    return null;
  }

  const handleToggle = async () => {
    if (!currentUser || !canToggle || toggling) return;
    setToggling(true);
    setToggleError('');
    try {
      await toggleCourseGroupLeaderboard({
        group,
        actor: currentUser,
        showLeaderboard: !enabled,
        lang,
      });
      const updatedEvents = await fetchGroupMonthlyPointEvents(group.id, monthKey);
      setEvents(updatedEvents);
      onStatusMessage?.(t('leaderboardUpdatedMsg'));
    } catch (err) {
      setToggleError(formatFirestoreUiError(err, lang));
    } finally {
      setToggling(false);
    }
  };

  return (
    <section
      className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5"
      aria-label={t('leaderboardTitle')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-slate-900 truncate">{t('leaderboardTitle')}</h4>
            <p className="text-[11px] text-slate-500 leading-snug">{t('leaderboardSubtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {myPoints !== null && enabled && (
            <span className="text-xs font-semibold text-teal-800 tabular-nums whitespace-nowrap">
              {t('leaderboardYourPointsLabel')}: {myPoints} {t('leaderboardPointsUnit')}
            </span>
          )}
          {canToggle && (
            <button
              type="button"
              onClick={() => void handleToggle()}
              disabled={toggling}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              {toggling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : enabled ? (
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-teal-700" />
              )}
              {enabled ? t('leaderboardHideBtn') : t('leaderboardShowBtn')}
            </button>
          )}
        </div>
      </div>

      {toggleError && (
        <p className="mt-2 text-xs text-red-700 font-medium">{toggleError}</p>
      )}

      {!enabled ? (
        <p className="mt-2.5 text-xs text-slate-600">
          {t('leaderboardHiddenNotice')}
        </p>
      ) : loading ? (
        <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>{t('leaderboardLoadingMsg')}</span>
        </div>
      ) : topStudents.length === 0 ? (
        <p className="mt-2.5 text-xs text-slate-500">{t('leaderboardEmptyState')}</p>
      ) : (
        <ol className="mt-3 divide-y divide-slate-200/80 rounded-lg border border-slate-200 bg-white">
          {topStudents.map((entry) => {
            const rankColor =
              entry.rank === 1
                ? 'text-amber-700 bg-amber-50 border-amber-200'
                : entry.rank === 2
                ? 'text-slate-700 bg-slate-100 border-slate-200'
                : 'text-orange-800 bg-orange-50 border-orange-200';
            const isCurrentStudent = currentUser?.uid === entry.studentId;
            return (
              <li
                key={entry.studentId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-md border inline-flex items-center justify-center text-xs font-bold tabular-nums shrink-0 ${rankColor}`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="text-xs font-semibold text-slate-900 truncate"
                        dir="auto"
                      >
                        {entry.studentName}
                      </span>
                      {isCurrentStudent && (
                        <span className="text-[11px] font-semibold text-teal-700 shrink-0">
                          ({t('youShortLabel')})
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                      <span>
                        {t('leaderboardAttendanceShort')} {entry.attendancePoints}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t('leaderboardHomeworkShort')} {entry.homeworkPoints}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t('leaderboardExcellentShort')} {entry.excellentPoints}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-xs font-bold text-slate-900 tabular-nums shrink-0">
                  <Award className="w-3.5 h-3.5 text-amber-600" />
                  <span>{entry.points}</span>
                  <span className="text-[11px] font-medium text-slate-500">
                    {t('leaderboardPointsUnit')}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
