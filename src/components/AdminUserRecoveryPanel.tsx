import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Database,
  FileJson,
  History,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import {
  getLocalizedCollectionLabel,
  getLocalizedListingTypeLabel,
  getLocalizedPlanLabel,
  getLocalizedRoleLabel,
  getLocalizedStatusLabel,
} from '../i18n/translations';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { isListingExpired } from '../lib/listingQuotas';
import {
  areSoftDeleteOptionsEqual,
  buildBackupPreviewEntries,
  BackupSelectablePreviewItem,
  DEFAULT_SOFT_DELETE_OPTIONS,
  extractSingleUserBackupPreview,
  formatRecoverableSafeguardNote,
  formatUserRecoveryError,
  isSubscriptionExpiredAt,
  makeRecoverableItemKey,
  normalizeSoftDeleteOptions,
  readCachedSoftDeleteOptions,
  RecoverablePreviewItem,
  resolveSafeListingRecovery,
  resolveSafeSubscriptionRecovery,
  resolveUserRestoreAccountStatus,
  SingleUserBackupPreview,
  toggleRecoverableSelection,
  validateAdminActionReason,
} from '../lib/userRecovery';
import { RecoverableItemsPreviewList } from './RecoverableItemsPreviewList';
import { formatDateOnly, formatDateTime } from '../lib/utils';
import {
  adminReplayUserBackup,
  AdminUserBackupReplayResult,
  parseBackupEnvelopeFromJson,
  SilaBackupEnvelope,
  verifyBackupIntegrity,
} from '../services/googleDriveBackup';
import {
  adminInspectUserByUid,
  adminRecoverChatForParty,
  adminRecoverCourseGroup,
  adminRecoverEnrollmentForUser,
  adminRecoverListing,
  adminRecoverMeetingRoom,
  adminRecoverSubscription,
  adminRecoverUserAccount,
  adminSoftDeleteCourseGroup,
  adminSoftDeleteListing,
  adminSoftDeleteMeetingRoom,
  adminSoftDeleteSubscription,
  adminSoftDeleteUser,
  adminSoftHideChatForParty,
  adminSoftHideEnrollmentForParty,
  AdminUserInspectionResult,
  fetchAdminAuditLogs,
  saveSoftDeleteDefaults,
  subscribeSoftDeleteDefaults,
} from '../services/silaData';
import { AdminAuditLog, SoftDeleteOptionsConfig, UserProfile } from '../types/sila';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';

interface AdminUserRecoveryPanelProps {
  users: UserProfile[];
  auditLogs: AdminAuditLog[];
  initialTargetUid?: string;
  onClearInitialTargetUid?: () => void;
}

type InspectionItemTab = 'subscriptions' | 'listings' | 'chats' | 'enrollments' | 'groups' | 'rooms';

export function AdminUserRecoveryPanel({
  users,
  auditLogs,
  initialTargetUid,
  onClearInitialTargetUid,
}: AdminUserRecoveryPanelProps) {
  const { lang, t } = useLanguage();
  const { firebaseUser } = useAuth();
  const adminUid = firebaseUser?.uid || '';

  const [uidInput, setUidInput] = useState('');
  const uidInputRef = useRef<HTMLInputElement>(null);

  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState('');
  const [inspection, setInspection] = useState<AdminUserInspectionResult | null>(null);

  const [actionReason, setActionReason] = useState('');
  const actionReasonRef = useRef<HTMLTextAreaElement>(null);

  const [savedSoftDeleteOpts, setSavedSoftDeleteOpts] = useState<SoftDeleteOptionsConfig>(() =>
    readCachedSoftDeleteOptions()
  );
  const [softDeleteOpts, setSoftDeleteOpts] = useState<SoftDeleteOptionsConfig>(() =>
    readCachedSoftDeleteOptions()
  );
  const [savingSoftDeleteOpts, setSavingSoftDeleteOpts] = useState(false);
  const [softDeleteSaveFeedback, setSoftDeleteSaveFeedback] = useState<{
    kind: 'ok' | 'err';
    msg: string;
  } | null>(null);
  const softDeleteDirtyRef = useRef(false);

  const hasUnsavedSoftDeleteOpts = useMemo(
    () => !areSoftDeleteOptionsEqual(softDeleteOpts, savedSoftDeleteOpts),
    [softDeleteOpts, savedSoftDeleteOpts]
  );

  useEffect(() => {
    softDeleteDirtyRef.current = hasUnsavedSoftDeleteOpts;
  }, [hasUnsavedSoftDeleteOpts]);

  useEffect(() => {
    return subscribeSoftDeleteDefaults((next) => {
      const normalized = normalizeSoftDeleteOptions(next);
      setSavedSoftDeleteOpts(normalized);
      if (!softDeleteDirtyRef.current) {
        setSoftDeleteOpts(normalized);
      }
    });
  }, []);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: 'ok' | 'err';
    msg: string;
  } | null>(null);

  const [itemTab, setItemTab] = useState<InspectionItemTab>('subscriptions');
  const [selectedPreviewKeys, setSelectedPreviewKeys] = useState<Set<string>>(new Set());

  // Backup replay state
  const [loadedBackupEnvelope, setLoadedBackupEnvelope] = useState<SilaBackupEnvelope | null>(null);
  const [loadedBackupFileName, setLoadedBackupFileName] = useState('');
  const [backupChecksumValid, setBackupChecksumValid] = useState<boolean | null>(null);
  const [backupParseError, setBackupParseError] = useState('');
  const [selectedBackupKeys, setSelectedBackupKeys] = useState<Set<string>>(new Set());
  const [replayResult, setReplayResult] = useState<AdminUserBackupReplayResult | null>(null);

  // Audit log filter state
  const [manualAuditLogs, setManualAuditLogs] = useState<AdminAuditLog[] | null>(null);
  const [auditRefreshLoading, setAuditRefreshLoading] = useState(false);
  const [auditOnlyInspected, setAuditOnlyInspected] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const runInspection = useCallback(
    async (rawUid: string) => {
      const cleanUid = rawUid.trim();
      if (!cleanUid) {
        setInspectError(t('uidRequiredError'));
        return;
      }
      setUidInput(cleanUid);
      setInspectError('');
      setActionFeedback(null);
      setReplayResult(null);
      setSelectedPreviewKeys(new Set());
      setInspectLoading(true);
      try {
        const res = await adminInspectUserByUid(cleanUid);
        setInspection(res);
      } catch (err) {
        setInspectError(formatFirestoreUiError(err, lang));
      } finally {
        setInspectLoading(false);
      }
    },
    [lang, t]
  );

  useEffect(() => {
    if (initialTargetUid && initialTargetUid.trim()) {
      const target = initialTargetUid.trim();
      setUidInput(target);
      void runInspection(target);
      onClearInitialTargetUid?.();
    }
  }, [initialTargetUid, onClearInitialTargetUid, runInspection]);

  const reasonValidation = useMemo(
    () => validateAdminActionReason(actionReason),
    [actionReason]
  );

  const getValidatedReasonOrSetError = (): string | null => {
    const live = flushFieldValue(actionReasonRef, actionReason);
    setActionReason(live);
    const check = validateAdminActionReason(live);
    if (!check.valid) {
      setActionFeedback({
        kind: 'err',
        msg: formatUserRecoveryError(check, lang) || t('reasonRequiredError'),
      });
      return null;
    }
    return check.cleanReason;
  };

  const refreshAfterMutation = async (uid: string) => {
    const [freshInspection, freshLogs] = await Promise.all([
      adminInspectUserByUid(uid),
      fetchAdminAuditLogs(150).catch(() => null),
    ]);
    setInspection(freshInspection);
    if (freshLogs) {
      setManualAuditLogs(freshLogs);
    }
  };

  const handleSoftDeleteUser = async () => {
    if (!inspection?.user || busyAction) return;
    const reason = getValidatedReasonOrSetError();
    if (!reason) return;
    setBusyAction('soft_delete_user');
    setActionFeedback(null);
    try {
      const res = await adminSoftDeleteUser({
        adminUid,
        targetUser: inspection.user,
        reason,
        ...softDeleteOpts,
      });
      await refreshAfterMutation(inspection.targetUid);
      setActionFeedback({
        kind: 'ok',
        msg: t('recSoftDeleteAccountSuccess', {
          subs: res.softDeletedSubscriptions,
          ads: res.softDeletedListings,
          groups: res.softDeletedGroups,
          rooms: res.softDeletedRooms,
          chats: res.hiddenChats,
          enrollments: res.hiddenEnrollments,
        }),
      });
    } catch (err) {
      setActionFeedback({ kind: 'err', msg: formatFirestoreUiError(err, lang) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSoftDeleteSettings = async () => {
    if (savingSoftDeleteOpts) return;
    setSavingSoftDeleteOpts(true);
    setSoftDeleteSaveFeedback(null);
    try {
      const res = await saveSoftDeleteDefaults(adminUid, softDeleteOpts);
      setSavedSoftDeleteOpts(res.options);
      setSoftDeleteOpts(res.options);
      setSoftDeleteSaveFeedback({
        kind: 'ok',
        msg: res.syncedToCloud
          ? t('recSaveSoftDeleteCloudMsg')
          : t('recSaveSoftDeleteLocalMsg'),
      });
    } catch (err) {
      setSoftDeleteSaveFeedback({ kind: 'err', msg: formatFirestoreUiError(err, lang) });
    } finally {
      setSavingSoftDeleteOpts(false);
    }
  };

  const handleResetSoftDeleteDefaults = async () => {
    if (savingSoftDeleteOpts) return;
    setSoftDeleteOpts({ ...DEFAULT_SOFT_DELETE_OPTIONS });
    setSoftDeleteSaveFeedback(null);
  };

  const handleRecoverUser = async () => {
    if (!inspection?.user || busyAction) return;
    const reason = getValidatedReasonOrSetError();
    if (!reason) return;
    setBusyAction('recover_user');
    setActionFeedback(null);
    try {
      const res = await adminRecoverUserAccount({
        adminUid,
        targetUser: inspection.user,
        reason,
      });
      await refreshAfterMutation(inspection.targetUid);
      setActionFeedback({
        kind: 'ok',
        msg: t('recRecoverAccountSuccess', {
          status: getLocalizedStatusLabel(res.restoredAccountStatus, lang),
          closed: res.expiredListingsClosedCount,
        }),
      });
    } catch (err) {
      setActionFeedback({ kind: 'err', msg: formatFirestoreUiError(err, lang) });
    } finally {
      setBusyAction(null);
    }
  };

  const runGranularAction = async (key: string, fn: (reason: string) => Promise<unknown>, okMsg: string) => {
    if (!inspection || busyAction) return;
    const reason = getValidatedReasonOrSetError();
    if (!reason) return;
    setBusyAction(key);
    setActionFeedback(null);
    try {
      await fn(reason);
      await refreshAfterMutation(inspection.targetUid);
      setActionFeedback({
        kind: 'ok',
        msg: okMsg,
      });
    } catch (err) {
      setActionFeedback({ kind: 'err', msg: formatFirestoreUiError(err, lang) });
    } finally {
      setBusyAction(null);
    }
  };

  const executeSinglePreviewRecovery = async (
    item: RecoverablePreviewItem,
    reason: string,
    snap: AdminUserInspectionResult
  ): Promise<boolean> => {
    const targetUid = snap.targetUid;
    if (item.collection === 'users') {
      if (!snap.user) return false;
      await adminRecoverUserAccount({
        adminUid,
        targetUser: snap.user,
        reason,
      });
      return true;
    }
    if (item.collection === 'subscriptions') {
      const sub = snap.subscriptions.find((s) => s.id === item.docId);
      if (!sub) return false;
      await adminRecoverSubscription({
        adminUid,
        targetUid,
        subscription: sub,
        reason,
      });
      return true;
    }
    if (item.collection === 'listings') {
      const lst = snap.listings.find((l) => l.id === item.docId);
      if (!lst) return false;
      await adminRecoverListing({
        adminUid,
        targetUid,
        listing: lst,
        reason,
      });
      return true;
    }
    if (item.collection === 'chats') {
      const chat = snap.chats.find((c) => c.id === item.docId);
      if (!chat) return false;
      await adminRecoverChatForParty({
        adminUid,
        chat,
        targetUid,
        reason,
      });
      return true;
    }
    if (item.collection === 'classes_enrollments') {
      const enr = snap.enrollments.find((e) => e.id === item.docId);
      if (!enr) return false;
      await adminRecoverEnrollmentForUser({
        adminUid,
        enrollment: enr,
        targetUid,
        reason,
      });
      return true;
    }
    if (item.collection === 'course_groups') {
      const grp = snap.courseGroups.find((g) => g.id === item.docId);
      if (!grp) return false;
      await adminRecoverCourseGroup({
        adminUid,
        targetUid,
        group: grp,
        reason,
      });
      return true;
    }
    if (item.collection === 'meeting_rooms') {
      const room = snap.meetingRooms.find((r) => r.id === item.docId);
      if (!room) return false;
      await adminRecoverMeetingRoom({
        adminUid,
        targetUid,
        room,
        reason,
      });
      return true;
    }
    return false;
  };

  const handleRecoverPreviewItem = async (item: RecoverablePreviewItem) => {
    if (!inspection || busyAction) return;
    if (item.collection === 'users') {
      await handleRecoverUser();
      setSelectedPreviewKeys((prev) => {
        const next = new Set(prev);
        next.delete(makeRecoverableItemKey(item));
        return next;
      });
      return;
    }
    const reason = getValidatedReasonOrSetError();
    if (!reason) return;
    const itemKey = makeRecoverableItemKey(item);
    setBusyAction(`rec_preview_${item.collection}_${item.docId}`);
    setActionFeedback(null);
    try {
      await executeSinglePreviewRecovery(item, reason, inspection);
      setSelectedPreviewKeys((prev) => {
        const next = new Set(prev);
        next.delete(itemKey);
        return next;
      });
      await refreshAfterMutation(inspection.targetUid);
      setActionFeedback({
        kind: 'ok',
        msg: t('recRecoverItemSuccess', {
          label: item.label,
          collection: getLocalizedCollectionLabel(item.collection, lang),
          docId: item.docId,
          status: getLocalizedStatusLabel(item.targetStatus, lang),
        }),
      });
    } catch (err) {
      setActionFeedback({ kind: 'err', msg: formatFirestoreUiError(err, lang) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecoverSelectedPreviewItems = async (selectedItems: RecoverablePreviewItem[]) => {
    if (!inspection || busyAction || selectedItems.length === 0) return;
    const reason = getValidatedReasonOrSetError();
    if (!reason) return;
    setBusyAction('recover_selected_preview');
    setActionFeedback(null);
    let recoveredCount = 0;
    let firstError: unknown = null;
    const succeededKeys = new Set<string>();
    try {
      // Recover non-user records first, or user first so listing owner restriction doesn't block active recovery if user is also checked
      const ordered = [...selectedItems].sort((a, b) =>
        a.collection === 'users' ? -1 : b.collection === 'users' ? 1 : 0
      );
      let workingSnap = inspection;
      for (const item of ordered) {
        try {
          const done = await executeSinglePreviewRecovery(item, reason, workingSnap);
          if (done) {
            recoveredCount += 1;
            succeededKeys.add(makeRecoverableItemKey(item));
            if (item.collection === 'users' && workingSnap.user) {
              workingSnap = {
                ...workingSnap,
                user: {
                  ...workingSnap.user,
                  is_deleted: false,
                  account_status: resolveUserRestoreAccountStatus(workingSnap.user),
                },
              };
            }
          }
        } catch (err) {
          if (!firstError) firstError = err;
        }
      }
      setSelectedPreviewKeys((prev) => {
        const next = new Set(prev);
        succeededKeys.forEach((k) => next.delete(k));
        return next;
      });
      await refreshAfterMutation(inspection.targetUid);
      if (firstError) {
        setActionFeedback({
          kind: 'err',
          msg:
            recoveredCount > 0
              ? `${t('recRecoverBatchPartialErr', { count: recoveredCount })} ${formatFirestoreUiError(firstError, lang)}`
              : formatFirestoreUiError(firstError, lang),
        });
      } else {
        setActionFeedback({
          kind: 'ok',
          msg: t('recRecoverBatchSuccess', { count: recoveredCount }),
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupParseError('');
    setReplayResult(null);
    setSelectedBackupKeys(new Set());
    try {
      const text = await file.text();
      const parsed = parseBackupEnvelopeFromJson(text);
      const integrity = await verifyBackupIntegrity(parsed);
      setLoadedBackupEnvelope(parsed);
      setLoadedBackupFileName(file.name);
      setBackupChecksumValid(integrity.valid);
      if (!integrity.valid) {
        setBackupParseError(t('recShaVerifyWarn'));
      }
    } catch (err) {
      setLoadedBackupEnvelope(null);
      setLoadedBackupFileName('');
      setBackupChecksumValid(null);
      setBackupParseError(
        err instanceof Error ? err.message : t('unexpectedErrorMsg')
      );
    }
  };

  const backupPreview: SingleUserBackupPreview | null = useMemo(() => {
    if (!loadedBackupEnvelope || !inspection?.targetUid) return null;
    return extractSingleUserBackupPreview(loadedBackupEnvelope, inspection.targetUid);
  }, [loadedBackupEnvelope, inspection?.targetUid]);

  const backupPreviewEntries: BackupSelectablePreviewItem[] = useMemo(() => {
    if (!backupPreview || !backupPreview.valid) return [];
    return buildBackupPreviewEntries(backupPreview, inspection?.user);
  }, [backupPreview, inspection?.user]);

  const restorableBackupEntries = useMemo(
    () => backupPreviewEntries.filter((entry) => entry.restorable),
    [backupPreviewEntries]
  );

  const selectedRestorableBackupEntries = useMemo(
    () => restorableBackupEntries.filter((entry) => selectedBackupKeys.has(entry.key)),
    [restorableBackupEntries, selectedBackupKeys]
  );

  const handleReplayBackup = async () => {
    if (!loadedBackupEnvelope || !inspection?.targetUid || busyAction) return;
    if (!backupChecksumValid) {
      setActionFeedback({
        kind: 'err',
        msg: t('recShaRequiredErr'),
      });
      return;
    }
    if (selectedRestorableBackupEntries.length === 0) {
      setActionFeedback({
        kind: 'err',
        msg: t('recBackupSelectOneErr'),
      });
      return;
    }
    const reason = getValidatedReasonOrSetError();
    if (!reason) return;
    setBusyAction('replay_backup');
    setActionFeedback(null);
    setReplayResult(null);
    try {
      const selectedChildKeys = selectedRestorableBackupEntries
        .filter((e) => e.category === 'child')
        .map((e) => e.key);
      const selectedListingKeys = selectedRestorableBackupEntries
        .filter((e) => e.category === 'listing')
        .map((e) => e.key);
      const selectedGroupKeys = selectedRestorableBackupEntries
        .filter((e) => e.category === 'course_group')
        .map((e) => e.key);
      const restoreProfile = selectedRestorableBackupEntries.some((e) => e.category === 'profile');

      const res = await adminReplayUserBackup({
        adminUid,
        targetUid: inspection.targetUid,
        envelope: loadedBackupEnvelope,
        reason,
        options: {
          restoreProfile,
          restoreChildren: selectedChildKeys.length > 0,
          restoreListings: selectedListingKeys.length > 0,
          restoreCourseGroups: selectedGroupKeys.length > 0,
          selectedChildKeys,
          selectedListingKeys,
          selectedGroupKeys,
        },
      });
      setReplayResult(res);
      await refreshAfterMutation(inspection.targetUid);
      setActionFeedback({
        kind: 'ok',
        msg: t('recBackupReplaySuccess', {
          profile: res.restoredProfile ? t('yesLabel') : t('noLabel'),
          children: res.restoredChildrenCount,
          listings: res.restoredListingsCount,
          groups: res.restoredCourseGroupsCount,
          skipped: res.skippedSharedRecordsCount,
        }),
      });
    } catch (err) {
      setActionFeedback({ kind: 'err', msg: formatFirestoreUiError(err, lang) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshAuditLogs = async () => {
    if (auditRefreshLoading) return;
    setAuditRefreshLoading(true);
    try {
      const logs = await fetchAdminAuditLogs(150);
      setManualAuditLogs(logs);
    } finally {
      setAuditRefreshLoading(false);
    }
  };

  const combinedAuditLogs = useMemo(() => {
    const map = new Map<string, AdminAuditLog>();
    for (const item of auditLogs) map.set(item.id, item);
    if (manualAuditLogs) {
      for (const item of manualAuditLogs) map.set(item.id, item);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.created_at.getTime() - a.created_at.getTime()
    );
  }, [auditLogs, manualAuditLogs]);

  const distinctAuditActionTypes = useMemo(() => {
    const set = new Set<string>();
    combinedAuditLogs.forEach((l) => {
      if (l.action_type) set.add(l.action_type);
    });
    return Array.from(set).sort();
  }, [combinedAuditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return combinedAuditLogs.filter((log) => {
      if (auditOnlyInspected && inspection?.targetUid && log.target_user_id !== inspection.targetUid) {
        return false;
      }
      if (auditActionFilter !== 'all' && log.action_type !== auditActionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.target_user_id.toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.action_type.toLowerCase().includes(q) ||
        log.target_doc_id.toLowerCase().includes(q)
      );
    });
  }, [combinedAuditLogs, auditOnlyInspected, inspection?.targetUid, auditActionFilter, auditSearch]);

  const deletedUsersCount = useMemo(
    () => users.filter((u) => Boolean(u.is_deleted)).length,
    [users]
  );

  return (
    <div className="space-y-6">
      {/* Top Safety Reminder & UID Lookup Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <RotateCcw className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">
                {t('recPanelTitle')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('recPanelSubtitle')}
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-mono-tabular text-slate-700 shrink-0">
            <Archive className="w-3.5 h-3.5 text-amber-700" />
            <span>{t('archivedUsersCountLabel', { count: deletedUsersCount })}</span>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{t('recSandBoxTip')}</p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const liveUid = flushFieldValue(uidInputRef, uidInput);
            void runInspection(liveUid);
          }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end"
        >
          <div className="lg:col-span-5 space-y-1">
            <label
              htmlFor="recovery-uid-input"
              className="block text-xs font-semibold text-slate-700"
            >
              {t('recUidFieldLabel')}
            </label>
            <SafeInput
              id="recovery-uid-input"
              ref={uidInputRef}
              type="text"
              dir="ltr"
              value={uidInput}
              onValueChange={setUidInput}
              placeholder={t('recUidPlaceholder')}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="lg:col-span-5 space-y-1">
            <label
              htmlFor="recovery-user-picker"
              className="block text-xs font-semibold text-slate-700"
            >
              {t('recQuickPickLabel')}
            </label>
            <select
              id="recovery-user-picker"
              value={users.some((u) => u.uid === uidInput.trim()) ? uidInput.trim() : ''}
              onChange={(e) => {
                const chosen = e.target.value;
                if (chosen) {
                  void runInspection(chosen);
                }
              }}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white font-medium"
            >
              <option value="">{t('recSelectUserOpt')}</option>
              {users.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.full_name} {u.username ? `(@${u.username})` : ''} · {getLocalizedRoleLabel(u.role, lang)}
                  {u.is_deleted ? t('recSoftDeletedTag') : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={inspectLoading}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>{inspectLoading ? t('inspectingLabel') : t('inspectUidBtn')}</span>
            </button>
          </div>
        </form>

        {inspectError && (
          <p dir="auto" className="text-xs font-medium text-red-600">
            {inspectError}
          </p>
        )}
      </div>

      {/* Inspection Result Workspace */}
      {inspection && (
        <div className="space-y-6">
          {/* Profile Summary & KPI Strip */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 dir="auto" className="text-base font-bold text-slate-900">
                    {inspection.user?.full_name || t('recDocMissing')}
                  </h3>
                  {inspection.user?.is_deleted ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                      <Archive className="w-3 h-3" />
                      <span>{t('recSoftDeletedBadge')}</span>
                    </span>
                  ) : inspection.user ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[11px] font-bold">
                      {getLocalizedStatusLabel(inspection.user.account_status || 'active', lang)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-bold">
                      {t('recMissingDocBadge')}
                    </span>
                  )}
                  {inspection.user?.role && (
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {getLocalizedRoleLabel(inspection.user.role, lang)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="font-mono-tabular">UID: {inspection.targetUid}</span>
                  {inspection.user?.username && (
                    <span className="font-mono-tabular text-teal-800">@{inspection.user.username}</span>
                  )}
                  {inspection.privateInfo?.email && (
                    <span className="font-mono-tabular">{inspection.privateInfo.email}</span>
                  )}
                  {inspection.privateInfo?.phone && (
                    <span className="font-mono-tabular">{inspection.privateInfo.phone}</span>
                  )}
                  {inspection.privateInfo?.recovery_code && (
                    <span className="font-mono-tabular text-teal-700">
                      {t('recRecoveryPrefix')} {inspection.privateInfo.recovery_code}
                    </span>
                  )}
                </div>

                {inspection.user?.is_deleted && (
                  <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-0.5">
                    <p dir="auto">
                      <strong>{t('recDeleteReasonPrefix')}</strong>{' '}
                      {inspection.user.delete_reason || '—'}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-amber-800">
                      {t('recPreDeleteStatusPrefix')}{' '}
                      {getLocalizedStatusLabel(inspection.user.pre_delete_account_status || 'active', lang)}
                      {inspection.user.deleted_at
                        ? ` · ${formatDateTime(inspection.user.deleted_at, lang)}`
                        : ''}
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={inspectLoading}
                onClick={() => void runInspection(inspection.targetUid)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${inspectLoading ? 'animate-spin' : ''}`} />
                <span>{t('refreshBtn')}</span>
              </button>
            </div>

            {/* Subscription & Quota Summary Strip */}
            {inspection.user && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs p-3.5 rounded-xl bg-teal-50/70 border border-teal-200">
                <div>
                  <span className="text-slate-500 block text-[11px]">
                    {t('recSubPlanStatusCard')}
                  </span>
                  <span className="font-bold text-slate-900">
                    {getLocalizedPlanLabel(inspection.user.subscription_plan, lang)} ·{' '}
                    {getLocalizedStatusLabel(inspection.user.subscription_status, lang)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">
                    {t('recCreditsFreeCard')}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900">
                    {inspection.user.listing_credits ?? 0} {t('recCreditsUnit')} ·{' '}
                    {inspection.user.free_listings_used ?? 0} {t('recFreeUsedUnit')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">
                    {t('recSubRecordsCard')}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900">
                    {inspection.summary.userSubscriptionsCount}{' '}
                    <span className="text-amber-700 font-normal">
                      ({inspection.summary.softDeletedSubscriptions.length}{' '}
                      {t('recDeletedCountLabel')}, {inspection.summary.expiredSubscriptionsCount}{' '}
                      {t('recExpiredCountLabel')})
                    </span>
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">
                    {t('recAccountGovCard')}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900">
                    {inspection.summary.isSoftDeletedUser
                      ? t('statusDeleted')
                      : inspection.summary.isRestrictedUser
                        ? t('recRestrictedLabel')
                        : t('recActiveEligibleLabel')}
                  </span>
                </div>
              </div>
            )}

            {/* Record Counts Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('recStatSubs')}</p>
                <p className="text-lg font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspection.summary.userSubscriptionsCount}
                  <span className="text-[11px] font-normal text-amber-700 ms-1">
                    ({inspection.summary.softDeletedSubscriptions.length}{' '}
                    {t('recDeletedCountLabel')})
                  </span>
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('recStatOwnedAds')}</p>
                <p className="text-lg font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspection.summary.ownedListingsCount}
                  <span className="text-[11px] font-normal text-amber-700 ms-1">
                    ({inspection.summary.softDeletedListings.length}{' '}
                    {t('recDeletedCountLabel')})
                  </span>
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('recStatSharedChats')}</p>
                <p className="text-lg font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspection.summary.userChatsCount}
                  <span className="text-[11px] font-normal text-amber-700 ms-1">
                    ({inspection.summary.hiddenChatsForUser.length} {t('recStatHiddenCount')})
                  </span>
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('recStatEnrollments')}</p>
                <p className="text-lg font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspection.summary.userEnrollmentsCount}
                  <span className="text-[11px] font-normal text-amber-700 ms-1">
                    ({inspection.summary.recoverableEnrollments.length}{' '}
                    {t('recStatRecoverableCount')})
                  </span>
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('recStatCourseGroups')}</p>
                <p className="text-lg font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspection.summary.ownedGroupsCount}
                  <span className="text-[11px] font-normal text-amber-700 ms-1">
                    ({inspection.summary.softDeletedGroups.length}{' '}
                    {t('recDeletedCountLabel')})
                  </span>
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-slate-500">{t('recStatRoomsChildren')}</p>
                <p className="text-lg font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {inspection.summary.ownedMeetingRoomsCount} / {inspection.children.length}
                </p>
              </div>
            </div>

            {/* Mandatory Reason Input */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="admin-mandatory-reason"
                  className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('recMandatoryReasonLabel')}</span>
                </label>
                <span
                  className={`text-[11px] font-mono-tabular font-semibold ${
                    reasonValidation.valid ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {Array.from(actionReason.trim()).length} / 600{' '}
                  {reasonValidation.valid ? t('recReasonValidBadge') : t('recReasonMinHint')}
                </span>
              </div>
              <SafeTextarea
                id="admin-mandatory-reason"
                ref={actionReasonRef}
                rows={2}
                value={actionReason}
                onValueChange={setActionReason}
                placeholder={t('recReasonPlaceholder')}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            {actionFeedback && (
              <div
                className={`p-3 rounded-lg border text-xs font-medium flex items-start gap-2 ${
                  actionFeedback.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {actionFeedback.kind === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                )}
                <p dir="auto">{actionFeedback.msg}</p>
              </div>
            )}

            {/* Account Soft-Delete / Recover Controls */}
            {inspection.user && (
              <div className="border-t border-slate-100 pt-4 space-y-4">
                {!inspection.user.is_deleted ? (
                  inspection.user.role === 'super_admin' ? (
                    <p className="text-xs font-semibold text-slate-600">
                      {t('recSuperAdminProtected')}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-bold text-slate-900">
                          {t('recSoftDeleteCardTitle')}
                        </h4>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                            hasUnsavedSoftDeleteOpts
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-teal-50 text-teal-800 border border-teal-200'
                          }`}
                        >
                          {hasUnsavedSoftDeleteOpts
                            ? t('recUnsavedChangesBadge')
                            : t('recSettingsSavedBadge')}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={softDeleteOpts.softDeleteOwnedSubscriptions}
                            onChange={(e) => {
                              setSoftDeleteSaveFeedback(null);
                              setSoftDeleteOpts((p) => ({
                                ...p,
                                softDeleteOwnedSubscriptions: e.target.checked,
                              }));
                            }}
                            className="accent-teal-700"
                          />
                          <span>{t('recOptOwnedSubs')}</span>
                        </label>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={softDeleteOpts.softDeleteOwnedListings}
                            onChange={(e) => {
                              setSoftDeleteSaveFeedback(null);
                              setSoftDeleteOpts((p) => ({
                                ...p,
                                softDeleteOwnedListings: e.target.checked,
                              }));
                            }}
                            className="accent-teal-700"
                          />
                          <span>{t('recOptOwnedListings')}</span>
                        </label>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={softDeleteOpts.softDeleteOwnedGroups}
                            onChange={(e) => {
                              setSoftDeleteSaveFeedback(null);
                              setSoftDeleteOpts((p) => ({
                                ...p,
                                softDeleteOwnedGroups: e.target.checked,
                              }));
                            }}
                            className="accent-teal-700"
                          />
                          <span>{t('recOptOwnedGroups')}</span>
                        </label>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={softDeleteOpts.softDeleteOwnedRooms}
                            onChange={(e) => {
                              setSoftDeleteSaveFeedback(null);
                              setSoftDeleteOpts((p) => ({
                                ...p,
                                softDeleteOwnedRooms: e.target.checked,
                              }));
                            }}
                            className="accent-teal-700"
                          />
                          <span>{t('recOptOwnedRooms')}</span>
                        </label>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={softDeleteOpts.hideSharedChatsForUser}
                            onChange={(e) => {
                              setSoftDeleteSaveFeedback(null);
                              setSoftDeleteOpts((p) => ({
                                ...p,
                                hideSharedChatsForUser: e.target.checked,
                              }));
                            }}
                            className="accent-teal-700"
                          />
                          <span>{t('recOptHideChats')}</span>
                        </label>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={softDeleteOpts.hideSharedEnrollmentsForUser}
                            onChange={(e) => {
                              setSoftDeleteSaveFeedback(null);
                              setSoftDeleteOpts((p) => ({
                                ...p,
                                hideSharedEnrollmentsForUser: e.target.checked,
                              }));
                            }}
                            className="accent-teal-700"
                          />
                          <span>{t('recOptHideEnrollments')}</span>
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={savingSoftDeleteOpts || !hasUnsavedSoftDeleteOpts}
                          onClick={() => void handleSaveSoftDeleteSettings()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {savingSoftDeleteOpts ? '...' : t('recSaveSettingsBtn')}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={
                            savingSoftDeleteOpts ||
                            areSoftDeleteOptionsEqual(softDeleteOpts, DEFAULT_SOFT_DELETE_OPTIONS)
                          }
                          onClick={() => void handleResetSoftDeleteDefaults()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('recResetDefaultsBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null || !reasonValidation.valid}
                          onClick={() => void handleSoftDeleteUser()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Archive className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {busyAction === 'soft_delete_user'
                              ? '...'
                              : t('recArchiveAccountBtn')}
                          </span>
                        </button>
                      </div>
                      {softDeleteSaveFeedback && (
                        <p
                          role="status"
                          className={`text-xs font-semibold flex items-center gap-1.5 ${
                            softDeleteSaveFeedback.kind === 'ok'
                              ? 'text-teal-700'
                              : 'text-red-600'
                          }`}
                        >
                          {softDeleteSaveFeedback.kind === 'ok' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{softDeleteSaveFeedback.msg}</span>
                        </p>
                      )}
                    </div>
                  )
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                    <div className="text-xs text-emerald-950 space-y-0.5">
                      <p className="font-bold">{t('recReadyRestoreTitle')}</p>
                      <p>
                        {t('recReadyRestoreDesc', {
                          status: getLocalizedStatusLabel(
                            resolveUserRestoreAccountStatus(inspection.user),
                            lang
                          ),
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null || !reasonValidation.valid}
                      onClick={() => void handleRecoverUser()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {busyAction === 'recover_user'
                          ? '...'
                          : t('recRecoverAccountNowBtn')}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Preview of Recoverable Items (Individual Checkboxes + Status + Timestamps) */}
          <RecoverableItemsPreviewList
            targetUid={inspection.targetUid}
            items={inspection.summary.recoverableItems}
            selectedKeys={selectedPreviewKeys}
            onChangeSelectedKeys={setSelectedPreviewKeys}
            onRecoverSingle={(item) => void handleRecoverPreviewItem(item)}
            onRecoverSelected={(items) => void handleRecoverSelectedPreviewItems(items)}
            busy={busyAction !== null}
            reasonReady={reasonValidation.valid}
          />

          {/* Granular Records Inspector & Per-Item Soft-Delete / Party-Safe Controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold w-full sm:w-fit">
              {(
                [
                  [
                    'subscriptions',
                    t('recTabSubscriptions', { count: inspection.subscriptions.length }),
                    CreditCard,
                  ],
                  [
                    'listings',
                    t('recTabListings', { count: inspection.listings.length }),
                    BookOpen,
                  ],
                  [
                    'chats',
                    t('recTabChats', { count: inspection.chats.length }),
                    MessageSquare,
                  ],
                  [
                    'enrollments',
                    t('recTabEnrollments', { count: inspection.enrollments.length }),
                    CalendarClock,
                  ],
                  [
                    'groups',
                    t('recTabGroups', { count: inspection.courseGroups.length }),
                    Users,
                  ],
                  [
                    'rooms',
                    t('recTabRooms', { count: inspection.meetingRooms.length }),
                    Video,
                  ],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setItemTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer ${
                    itemTab === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {itemTab === 'subscriptions' && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {inspection.subscriptions.length === 0 ? (
                  <p className="p-4 text-slate-500 text-center">
                    {t('recNoSubsFound')}
                  </p>
                ) : (
                  inspection.subscriptions.map((sub) => {
                    const isExpired = isSubscriptionExpiredAt(sub);
                    const safeRec = sub.is_deleted ? resolveSafeSubscriptionRecovery(sub) : null;
                    return (
                      <div
                        key={sub.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">
                              {getLocalizedPlanLabel(sub.plan_type, lang)} · {sub.price_amount} {sub.currency || 'EGP'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                sub.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : sub.status === 'pending_approval'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {getLocalizedStatusLabel(sub.status, lang)}
                            </span>
                            {isExpired && (
                              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                                {t('recExpiredWindowBadge')}
                              </span>
                            )}
                            {sub.is_deleted && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                {t('statusDeleted')}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono-tabular text-slate-500">
                            {sub.id} · {sub.payment_method}
                            {sub.transaction_reference ? ` · ${sub.transaction_reference}` : ''}
                            {sub.start_date ? ` · ${formatDateOnly(sub.start_date, lang)}` : ''}
                            {sub.end_date ? ` -> ${formatDateOnly(sub.end_date, lang)}` : ''}
                          </p>
                          {safeRec?.wasExpiredSafeguardTriggered && (
                            <p className="text-[11px] text-amber-800 font-medium">
                              {t('recSafeguardExpiredSub')}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0">
                          {sub.is_deleted ? (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `rec_sub_${sub.id}`,
                                  (reason) =>
                                    adminRecoverSubscription({
                                      adminUid,
                                      targetUid: inspection.targetUid,
                                      subscription: sub,
                                      reason,
                                    }),
                                  t('recRecoverSubSuccess', {
                                    id: sub.id,
                                    status: getLocalizedStatusLabel(
                                      safeRec?.restoredStatus || sub.status,
                                      lang
                                    ),
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('recRecoverBtn')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `sd_sub_${sub.id}`,
                                  (reason) =>
                                    adminSoftDeleteSubscription({
                                      adminUid,
                                      targetUid: inspection.targetUid,
                                      subscription: sub,
                                      reason,
                                    }),
                                  t('recSoftDeleteSubSuccess', { id: sub.id })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{t('recSoftDeleteBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {itemTab === 'listings' && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {inspection.listings.length === 0 ? (
                  <p className="p-4 text-slate-500 text-center">
                    {t('recNoListingsFound')}
                  </p>
                ) : (
                  inspection.listings.map((lst) => {
                    const expired = isListingExpired(lst);
                    const safeRec = lst.is_deleted
                      ? resolveSafeListingRecovery(lst, inspection.user)
                      : null;
                    return (
                      <div
                        key={lst.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span dir="auto" className="font-bold text-slate-900">
                              {lst.title}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                lst.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : lst.status === 'moderated'
                                    ? 'bg-red-50 text-red-700'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {getLocalizedStatusLabel(lst.status, lang)}
                            </span>
                            {expired && (
                              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                                {t('statusExpired')}
                              </span>
                            )}
                            {lst.is_deleted && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                {t('statusDeleted')}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono-tabular text-slate-400">
                            {lst.id} · {getLocalizedListingTypeLabel(lst.listing_type, lang)} · {lst.price} {lst.currency}
                            {lst.expires_at ? ` · ${t('expiryFieldLabel')} ${formatDateOnly(lst.expires_at, lang)}` : ''}
                          </p>
                          {safeRec?.blockedAutoActivate && (
                            <p className="text-[11px] text-amber-800 font-medium">
                              {t('recSafeguardListingMsg', {
                                status: getLocalizedStatusLabel(safeRec.restoredStatus, lang),
                              })}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0">
                          {lst.is_deleted ? (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `rec_lst_${lst.id}`,
                                  (reason) =>
                                    adminRecoverListing({
                                      adminUid,
                                      targetUid: inspection.targetUid,
                                      listing: lst,
                                      reason,
                                    }),
                                  t('recRecoverListingSuccess', {
                                    title: lst.title,
                                    status: getLocalizedStatusLabel(
                                      safeRec?.restoredStatus || lst.status,
                                      lang
                                    ),
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('recRecoverBtn')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `sd_lst_${lst.id}`,
                                  (reason) =>
                                    adminSoftDeleteListing({
                                      adminUid,
                                      targetUid: inspection.targetUid,
                                      listing: lst,
                                      reason,
                                    }),
                                  t('recSoftDeleteListingSuccess', { title: lst.title })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{t('recSoftDeleteBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {itemTab === 'chats' && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {inspection.chats.length === 0 ? (
                  <p className="p-4 text-slate-500 text-center">
                    {t('recNoChatsFound')}
                  </p>
                ) : (
                  inspection.chats.map((chat) => {
                    const isStudent = chat.student_id === inspection.targetUid;
                    const hiddenForTarget = isStudent
                      ? Boolean(chat.student_hidden)
                      : Boolean(chat.provider_hidden);
                    const hiddenForOther = isStudent
                      ? Boolean(chat.provider_hidden)
                      : Boolean(chat.student_hidden);
                    const otherName = isStudent ? chat.provider_name : chat.student_name;
                    return (
                      <div
                        key={chat.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span dir="auto" className="font-bold text-slate-900">
                              {chat.listing_title}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                              {t('recUserRoleLabel', {
                                role: getLocalizedRoleLabel(
                                  isStudent ? 'student' : 'instructor',
                                  lang
                                ),
                              })}
                            </span>
                            {hiddenForTarget ? (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                {t('recHiddenForTarget')}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                                {t('recVisibleForTarget')}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                              {t('recOtherPartyLine', {
                                name: otherName,
                                state: hiddenForOther
                                  ? t('recOtherStateHidden')
                                  : t('recOtherStateVisible'),
                              })}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono-tabular text-slate-400">
                            {chat.id} · {getLocalizedStatusLabel(chat.agreement_status, lang)} · {chat.agreed_price} {chat.agreed_currency || 'EGP'}
                          </p>
                        </div>
                        <div className="shrink-0">
                          {hiddenForTarget ? (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `rec_chat_${chat.id}`,
                                  (reason) =>
                                    adminRecoverChatForParty({
                                      adminUid,
                                      chat,
                                      targetUid: inspection.targetUid,
                                      reason,
                                    }),
                                  t('recRestoreChatSuccess', { other: otherName })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('recRestorePartyBtn')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `hide_chat_${chat.id}`,
                                  (reason) =>
                                    adminSoftHideChatForParty({
                                      adminUid,
                                      chat,
                                      targetUid: inspection.targetUid,
                                      reason,
                                    }),
                                  t('recHideChatSuccess', { other: otherName })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{t('recHidePartyOnlyBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {itemTab === 'enrollments' && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {inspection.enrollments.length === 0 ? (
                  <p className="p-4 text-slate-500 text-center">
                    {t('recNoEnrollmentsFound')}
                  </p>
                ) : (
                  inspection.enrollments.map((enr) => {
                    const isStudent = enr.student_id === inspection.targetUid;
                    const hiddenForTarget = isStudent
                      ? Boolean(enr.student_hidden)
                      : Boolean(enr.provider_hidden);
                    const needsRecovery = Boolean(enr.is_deleted) || hiddenForTarget;
                    const otherName = isStudent ? enr.provider_name : enr.student_name;
                    return (
                      <div
                        key={enr.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span dir="auto" className="font-bold text-slate-900">
                              {enr.listing_title}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-tabular">
                              {getLocalizedStatusLabel(enr.payment_status, lang)} ·{' '}
                              {getLocalizedStatusLabel(enr.attendance_status, lang)}
                            </span>
                            {enr.is_deleted && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                {t('statusDeleted')}
                              </span>
                            )}
                            {hiddenForTarget && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                {t('recHiddenForPartyBadge')}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                              {t('recOtherPartyPreservedLine', { name: otherName })}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono-tabular text-slate-400">
                            {enr.id} · {formatDateTime(enr.scheduled_time, lang)}
                          </p>
                        </div>
                        <div className="shrink-0">
                          {needsRecovery ? (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `rec_enr_${enr.id}`,
                                  (reason) =>
                                    adminRecoverEnrollmentForUser({
                                      adminUid,
                                      enrollment: enr,
                                      targetUid: inspection.targetUid,
                                      reason,
                                    }),
                                  t('recRestoreEnrollSuccess', { other: otherName })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('recRecoverEnrollmentBtn')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null || !reasonValidation.valid}
                              onClick={() =>
                                void runGranularAction(
                                  `hide_enr_${enr.id}`,
                                  (reason) =>
                                    adminSoftHideEnrollmentForParty({
                                      adminUid,
                                      enrollment: enr,
                                      targetUid: inspection.targetUid,
                                      reason,
                                    }),
                                  t('recHideEnrollSuccess', { other: otherName })
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{t('recHidePartyOnlyBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {itemTab === 'groups' && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {inspection.courseGroups.length === 0 ? (
                  <p className="p-4 text-slate-500 text-center">
                    {t('recNoGroupsFound')}
                  </p>
                ) : (
                  inspection.courseGroups.map((grp) => (
                    <div
                      key={grp.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span dir="auto" className="font-bold text-slate-900">
                            {grp.title}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-tabular">
                            {t('recMembersCountLabel', { count: grp.member_ids.length })}
                          </span>
                          {grp.is_deleted && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                              {t('statusDeleted')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono-tabular text-slate-400">
                          {grp.id} · {grp.working_hours}
                        </p>
                      </div>
                      <div className="shrink-0">
                        {grp.is_deleted ? (
                          <button
                            type="button"
                            disabled={busyAction !== null || !reasonValidation.valid}
                            onClick={() =>
                              void runGranularAction(
                                `rec_grp_${grp.id}`,
                                (reason) =>
                                  adminRecoverCourseGroup({
                                    adminUid,
                                    targetUid: inspection.targetUid,
                                    group: grp,
                                    reason,
                                  }),
                                t('recRecoverGroupSuccess', { title: grp.title })
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t('recRecoverBtn')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction !== null || !reasonValidation.valid}
                            onClick={() =>
                              void runGranularAction(
                                `sd_grp_${grp.id}`,
                                (reason) =>
                                  adminSoftDeleteCourseGroup({
                                    adminUid,
                                    targetUid: inspection.targetUid,
                                    group: grp,
                                    reason,
                                  }),
                                t('recSoftDeleteGroupSuccess', { title: grp.title })
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>{t('recSoftDeleteBtn')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {itemTab === 'rooms' && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {inspection.meetingRooms.length === 0 ? (
                  <p className="p-4 text-slate-500 text-center">
                    {t('recNoRoomsFound')}
                  </p>
                ) : (
                  inspection.meetingRooms.map((room) => (
                    <div
                      key={room.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span dir="auto" className="font-bold text-slate-900">
                            {room.title}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-tabular">
                            {room.target_type} · {room.recipient_ids.length}
                          </span>
                          {room.is_deleted && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                              {t('statusDeleted')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono-tabular text-slate-400">{room.id}</p>
                      </div>
                      <div className="shrink-0">
                        {room.is_deleted ? (
                          <button
                            type="button"
                            disabled={busyAction !== null || !reasonValidation.valid}
                            onClick={() =>
                              void runGranularAction(
                                `rec_room_${room.id}`,
                                (reason) =>
                                  adminRecoverMeetingRoom({
                                    adminUid,
                                    targetUid: inspection.targetUid,
                                    room,
                                    reason,
                                  }),
                                t('recRecoverRoomSuccess', { title: room.title })
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t('recRecoverBtn')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction !== null || !reasonValidation.valid}
                            onClick={() =>
                              void runGranularAction(
                                `sd_room_${room.id}`,
                                (reason) =>
                                  adminSoftDeleteMeetingRoom({
                                    adminUid,
                                    targetUid: inspection.targetUid,
                                    room,
                                    reason,
                                  }),
                                t('recSoftDeleteRoomSuccess', { title: room.title })
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>{t('recSoftDeleteBtn')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* User-Scoped JSON Backup Replay Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <FileJson className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {t('recBackupRestoreTitle')}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('recBackupRestoreDesc')}
                  </p>
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>{t('recChooseBackupBtn')}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleSelectBackupFile(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {backupParseError && (
              <p dir="auto" className="text-xs font-medium text-red-600">
                {backupParseError}
              </p>
            )}

            {loadedBackupEnvelope && backupPreview && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 font-mono-tabular">
                      {loadedBackupFileName}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-mono-tabular">
                      {backupPreview.backupScope}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        backupChecksumValid
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {backupChecksumValid
                        ? t('recShaVerifiedBadge')
                        : t('integrityMismatchWarning')}
                    </span>
                  </div>
                </div>

                {!backupPreview.valid ? (
                  <p className="text-red-600 font-medium">{backupPreview.error}</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono-tabular">
                      <div className="p-2.5 rounded bg-white border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">
                          {t('recMatchProfileLabel')}
                        </span>
                        <span className="font-bold text-slate-900">
                          {backupPreview.profileMatched ? t('yesLabel') : t('noLabel')}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-white border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">
                          {t('recMatchChildrenLabel')}
                        </span>
                        <span className="font-bold text-slate-900">
                          {backupPreview.childrenProfiles.length}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-white border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">
                          {t('recMatchListingsLabel')}
                        </span>
                        <span className="font-bold text-slate-900">
                          {backupPreview.ownedListings.length}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-white border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">
                          {t('recMatchGroupsLabel')}
                        </span>
                        <span className="font-bold text-slate-900">
                          {backupPreview.ownedCourseGroups.length}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-white border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">
                          {t('recMatchForeignLabel')}
                        </span>
                        <span className="font-bold text-amber-800">
                          {backupPreview.excludedForeignRecordsCount}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-teal-50 border border-teal-200">
                        <span className="text-teal-800 block text-[11px]">
                          {t('recMatchSharedLabel')}
                        </span>
                        <span className="font-bold text-teal-900">
                          {backupPreview.skippedSharedRecordsCount}
                        </span>
                      </div>
                    </div>

                    {backupPreviewEntries.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">
                            {t('recBackupEntriesHeader', {
                              total: backupPreviewEntries.length,
                              selected: selectedRestorableBackupEntries.length,
                            })}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={
                                busyAction !== null ||
                                restorableBackupEntries.length === 0 ||
                                selectedRestorableBackupEntries.length === restorableBackupEntries.length
                              }
                              onClick={() =>
                                setSelectedBackupKeys(new Set(restorableBackupEntries.map((e) => e.key)))
                              }
                              className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                            >
                              {t('recBackupSelectAllLabel')}
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null || selectedBackupKeys.size === 0}
                              onClick={() => setSelectedBackupKeys(new Set())}
                              className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                            >
                              {t('recBackupClearLabel')}
                            </button>
                          </div>
                        </div>

                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white overflow-hidden">
                          {backupPreviewEntries.map((entry) => {
                            const isChecked = entry.restorable && selectedBackupKeys.has(entry.key);
                            const safeguardNote = formatRecoverableSafeguardNote(entry, lang);
                            const categoryLabel =
                              entry.category === 'profile'
                                ? getLocalizedCollectionLabel('users', lang)
                                : entry.category === 'listing'
                                  ? getLocalizedCollectionLabel('listings', lang)
                                  : entry.category === 'course_group'
                                    ? getLocalizedCollectionLabel('course_groups', lang)
                                    : entry.category === 'subscription'
                                      ? getLocalizedCollectionLabel('subscriptions', lang)
                                      : t('recMatchChildrenLabel');
                            return (
                              <div
                                key={entry.key}
                                className={`p-3 flex items-start gap-2.5 ${
                                  isChecked ? 'bg-teal-50/45' : 'bg-white'
                                }`}
                              >
                                <label className="pt-0.5 cursor-pointer shrink-0 flex items-center">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={busyAction !== null || !entry.restorable}
                                    onChange={() =>
                                      setSelectedBackupKeys((prev) =>
                                        toggleRecoverableSelection(prev, entry.key)
                                      )
                                    }
                                    aria-label={t('recBackupSelectItemAria', { label: entry.label })}
                                    className="w-4 h-4 accent-teal-700 rounded cursor-pointer disabled:opacity-40"
                                  />
                                </label>

                                <div className="space-y-1 min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                                      {categoryLabel}
                                    </span>
                                    <span dir="auto" className="font-bold text-slate-900">
                                      {entry.label}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-tabular text-[11px]">
                                      {t('recBackupStatusArrow', {
                                        current: getLocalizedStatusLabel(entry.currentStatus, lang),
                                        target: getLocalizedStatusLabel(entry.targetStatus, lang),
                                      })}
                                    </span>
                                    {entry.isExpired && (
                                      <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-bold">
                                        {t('statusExpired')}
                                      </span>
                                    )}
                                  </div>

                                  {safeguardNote && (
                                    <p dir="auto" className="text-[11px] text-amber-800 font-medium">
                                      {safeguardNote}
                                    </p>
                                  )}

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular text-slate-600">
                                    <span>
                                      {t('recBackupDeletedAtLabel')}{' '}
                                      <strong className="text-slate-800">
                                        {entry.deletedAt ? formatDateTime(entry.deletedAt, lang) : '—'}
                                      </strong>
                                    </span>
                                    <span>
                                      {t('recBackupUpdatedAtLabel')}{' '}
                                      <strong className="text-slate-800">
                                        {entry.updatedAt ? formatDateTime(entry.updatedAt, lang) : '—'}
                                      </strong>
                                    </span>
                                    {(entry.category === 'subscription' || entry.expiryDate) && (
                                      <span className={entry.isExpired ? 'text-rose-700 font-semibold' : ''}>
                                        {entry.category === 'subscription'
                                          ? t('recBackupSubExpiryLabel')
                                          : t('recBackupAdExpiryLabel')}{' '}
                                        <strong>
                                          {entry.expiryDate ? formatDateTime(entry.expiryDate, lang) : '—'}
                                        </strong>
                                      </span>
                                    )}
                                    {entry.rawId && <span className="text-slate-400">DocID: {entry.rawId}</span>}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        !reasonValidation.valid ||
                        !backupChecksumValid ||
                        selectedRestorableBackupEntries.length === 0
                      }
                      onClick={() => void handleReplayBackup()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Database className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {busyAction === 'replay_backup'
                          ? '...'
                          : t('recBackupRestoreSelectedBtn', {
                              count: selectedRestorableBackupEntries.length,
                            })}
                      </span>
                    </button>

                    {replayResult && (
                      <p className="text-emerald-800 font-semibold">
                        {t('recBackupReplayResult', {
                          skipped: replayResult.skippedExistingListingsCount,
                        })}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Immutable Admin Audit Log Viewer */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-teal-700 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {t('recAuditLogTitle', { count: filteredAuditLogs.length })}
              </h3>
              <p className="text-xs text-slate-500">
                {t('recAuditLogSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder={t('recAuditSearchPlaceholder')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-teal-600"
            />
            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              aria-label={t('recAuditActionFilterAria')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium"
            >
              <option value="all">{t('recAuditAllActionsOpt')}</option>
              {distinctAuditActionTypes.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
            {inspection?.targetUid && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={auditOnlyInspected}
                  onChange={(e) => setAuditOnlyInspected(e.target.checked)}
                  className="accent-teal-700"
                />
                <span>{t('recAuditInspectedOnlyLabel')}</span>
              </label>
            )}
            <button
              type="button"
              disabled={auditRefreshLoading}
              onClick={() => void handleRefreshAuditLogs()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${auditRefreshLoading ? 'animate-spin' : ''}`} />
              <span>{t('refreshBtn')}</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredAuditLogs.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">
              {t('recAuditEmptyMsg')}
            </p>
          ) : (
            filteredAuditLogs.map((log) => (
              <div key={log.id} className="p-4 space-y-2 text-xs hover:bg-slate-50/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono-tabular font-semibold">
                      {log.action_type}
                    </span>
                    <span className="font-mono-tabular text-teal-800 font-semibold">
                      {getLocalizedCollectionLabel(log.target_collection, lang)}/{log.target_doc_id}
                    </span>
                    {log.shared_party_preserved && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                        <ShieldCheck className="w-3 h-3" />
                        <span>{t('recAuditOtherPartyBadge')}</span>
                      </span>
                    )}
                  </div>
                  <span className="font-mono-tabular text-[11px] text-slate-500">
                    {formatDateTime(log.created_at, lang)}
                  </span>
                </div>

                <p dir="auto" className="text-slate-900 font-medium">
                  <strong>{t('recAuditReasonPrefix')}</strong> {log.reason}
                </p>
                <p dir="auto" className="text-slate-600">
                  {log.summary}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-slate-500">
                  <span>
                    {t('recAuditTargetActorMeta', {
                      target: log.target_user_id,
                      actor: log.actor_email || log.actor_uid,
                    })}{' '}
                    <button
                      type="button"
                      onClick={() => void runInspection(log.target_user_id)}
                      className="text-teal-700 hover:underline cursor-pointer"
                    >
                      ({t('inspectUidBtn')})
                    </button>
                  </span>
                </div>

                {(log.before_snapshot || log.after_snapshot) && (
                  <details className="text-[11px] text-slate-600">
                    <summary className="cursor-pointer font-semibold text-slate-700 hover:text-slate-900">
                      {t('recAuditSnapshotSummary')}
                    </summary>
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono-tabular">
                      <div className="p-2.5 rounded bg-slate-50 border border-slate-200 overflow-x-auto">
                        <p className="font-bold text-slate-700 mb-1">{t('recAuditBeforeLabel')}</p>
                        <pre className="whitespace-pre-wrap break-all">
                          {JSON.stringify(log.before_snapshot || {}, null, 2)}
                        </pre>
                      </div>
                      <div className="p-2.5 rounded bg-slate-50 border border-slate-200 overflow-x-auto">
                        <p className="font-bold text-slate-700 mb-1">{t('recAuditAfterLabel')}</p>
                        <pre className="whitespace-pre-wrap break-all">
                          {JSON.stringify(log.after_snapshot || {}, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </details>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
