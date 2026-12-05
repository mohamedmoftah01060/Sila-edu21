import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Edit3,
  Eye,
  History,
  Lock,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import {
  evaluateAccountRestriction,
  getSuspensionEndDateFromPreset,
  SuspensionDurationPreset,
} from '../lib/accountStatus';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { getUserFreeListingQuota, isListingExpired } from '../lib/listingQuotas';
import {
  getLocalizedCollectionLabel,
  getLocalizedDurationPresetLabel,
  getLocalizedListingTierLabel,
  getLocalizedListingTypeLabel,
  getLocalizedPaymentMethodLabel,
  getLocalizedPlanLabel,
  getLocalizedRoleLabel,
  getLocalizedSectorLabel,
  getLocalizedStatusLabel,
} from '../i18n/translations';
import {
  buildListingEditPreview,
  buildSubscriberProfileEditPreview,
  countSubscriberStats,
  FieldDiffRow,
  filterSubscribersDirectory,
  formatSubscriberEditError,
  formatSubscriberFieldDiffLabel,
  ListingEditDraft,
  paginateItems,
  PrivateContactSummary,
  SubscriberDirectoryEntry,
  SubscriberPlanFilter,
  SubscriberProfileEditDraft,
  SubscriberStatusFilter,
} from '../lib/subscribersDirectory';
import {
  areSoftDeleteOptionsEqual,
  DEFAULT_SOFT_DELETE_OPTIONS,
  formatRecoverableSafeguardNote,
  formatUserRecoveryError,
  makeRecoverableItemKey,
  normalizeSoftDeleteOptions,
  readCachedSoftDeleteOptions,
  reconcileUserSubscriptionProfilePatch,
  RecoverablePreviewItem,
  resolveSafeListingRecovery,
  resolveSafeSubscriptionRecovery,
  resolveUserRestoreAccountStatus,
  validateAdminActionReason,
} from '../lib/userRecovery';
import { RecoverableItemsPreviewList } from './RecoverableItemsPreviewList';
import { formatDateOnly, formatDateTime } from '../lib/utils';
import {
  adminApproveSubscription,
  adminExpireSubscription,
  adminFetchAllUsersPrivateInfoMap,
  adminInspectUserByUid,
  adminModerateUserAccount,
  adminRecoverChatForParty,
  adminRecoverCourseGroup,
  adminRecoverEnrollmentForUser,
  adminRecoverListing,
  adminRecoverMeetingRoom,
  adminRecoverSubscription,
  adminRecoverUserAccount,
  adminRejectSubscription,
  adminSoftDeleteCourseGroup,
  adminSoftDeleteListing,
  adminSoftDeleteMeetingRoom,
  adminSoftDeleteSubscription,
  adminSoftDeleteUser,
  adminSoftHideChatForParty,
  adminSoftHideEnrollmentForParty,
  adminUpdateListingDetails,
  adminUpdateListingDuration,
  adminUpdateSubscriberProfile,
  AdminUserInspectionResult,
  saveSoftDeleteDefaults,
  subscribeSoftDeleteDefaults,
} from '../services/silaData';
import {
  AccountStatus,
  AdminAuditLog,
  Listing,
  ListingStatus,
  ListingTier,
  SoftDeleteOptionsConfig,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionSettings,
  SubscriptionStatus,
  UserProfile,
  UserRole,
} from '../types/sila';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';

interface AdminSubscribersPanelProps {
  users: UserProfile[];
  subscriptions: SubscriptionRecord[];
  listings: Listing[];
  subscriptionSettings: SubscriptionSettings;
  auditLogs: AdminAuditLog[];
}

type ProfileSubTab = 'profile' | 'subscriptions' | 'ads' | 'recovery';

interface SafeguardNote {
  tone: 'amber' | 'teal' | 'red';
  text: string;
}

interface PendingPreviewAction {
  key: string;
  title: string;
  targetCollection: string;
  targetDocId: string;
  summary: string;
  diffs: FieldDiffRow[];
  safeguardNotes: SafeguardNote[];
  sharedPartyGuaranteed: boolean;
  confirmTone?: 'teal' | 'amber' | 'emerald' | 'red';
  confirmLabel: string;
  execute: (cleanReason: string) => Promise<unknown>;
}

export function AdminSubscribersPanel({
  users,
  subscriptions,
  listings,
  subscriptionSettings,
  auditLogs,
}: AdminSubscribersPanelProps) {
  const { lang, dir, t } = useLanguage();
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const adminUid = firebaseUser?.uid || profile?.uid || '';

  // Directory filters & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [statusFilter, setStatusFilter] = useState<SubscriberStatusFilter>('all');
  const [planFilter, setPlanFilter] = useState<SubscriberPlanFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Private info index (for email & phone search)
  const [privateInfoMap, setPrivateInfoMap] = useState<
    Record<string, PrivateContactSummary | null>
  >({});
  const [loadingPrivateIndex, setLoadingPrivateIndex] = useState(false);
  const [privateIndexLoadedAt, setPrivateIndexLoadedAt] = useState<Date | null>(null);

  // Selected subscriber inspection
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [profileSubTab, setProfileSubTab] = useState<ProfileSubTab>('profile');
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState('');
  const [inspection, setInspection] = useState<AdminUserInspectionResult | null>(null);
  const [actionBanner, setActionBanner] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(
    null
  );

  // Editable Profile & Plan Draft
  const [profileDraft, setProfileDraft] = useState<SubscriberProfileEditDraft | null>(null);
  const [profileDraftError, setProfileDraftError] = useState('');

  // Account Moderation Form State
  const [modStatus, setModStatus] = useState<AccountStatus>('suspended');
  const [modDuration, setModDuration] = useState<SuspensionDurationPreset>('7d');
  const [modHideListings, setModHideListings] = useState(true);

  // Soft-Delete Options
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

  // Listing Edit & Duration State
  const [editingListing, setEditingListing] = useState<Listing | null>(null);
  const [listingDraft, setListingDraft] = useState<ListingEditDraft | null>(null);
  const [listingDraftError, setListingDraftError] = useState('');
  const [durationListing, setDurationListing] = useState<Listing | null>(null);
  const [durationTier, setDurationTier] = useState<ListingTier>('monthly');
  const [durationDays, setDurationDays] = useState('30');

  // Pre-Action Preview & Audit Reason Modal
  const [selectedRecoveryKeys, setSelectedRecoveryKeys] = useState<Set<string>>(new Set());
  const [pendingAction, setPendingAction] = useState<PendingPreviewAction | null>(null);
  const [auditReason, setAuditReason] = useState('');
  const auditReasonRef = useRef<HTMLTextAreaElement>(null);
  const [executingAction, setExecutingAction] = useState(false);
  const [modalError, setModalError] = useState('');

  const loadPrivateIndex = useCallback(async () => {
    if (!isSuperAdmin || users.length === 0) return;
    setLoadingPrivateIndex(true);
    try {
      const map = await adminFetchAllUsersPrivateInfoMap(users.map((u) => u.uid));
      setPrivateInfoMap(map);
      setPrivateIndexLoadedAt(new Date());
    } catch {
      // Non-fatal: UID/name search remains functional; individual inspection still fetches private info
    } finally {
      setLoadingPrivateIndex(false);
    }
  }, [isSuperAdmin, users]);

  useEffect(() => {
    if (!isSuperAdmin || users.length === 0) return;
    const missingUids = users.map((u) => u.uid).filter((uid) => !(uid in privateInfoMap));
    if (missingUids.length === 0) return;
    let cancelled = false;
    setLoadingPrivateIndex(true);
    void adminFetchAllUsersPrivateInfoMap(missingUids)
      .then((partial) => {
        if (cancelled) return;
        setPrivateInfoMap((prev) => ({ ...prev, ...partial }));
        setPrivateIndexLoadedAt(new Date());
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPrivateIndex(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, users, privateInfoMap]);

  const hydrateDraftsFromInspection = useCallback((res: AdminUserInspectionResult) => {
    if (!res.user) {
      setProfileDraft(null);
      return;
    }
    const u = res.user;
    setProfileDraft({
      full_name: u.full_name,
      country: u.country,
      city: u.city,
      bio: u.bio || '',
      role: u.role,
      is_verified: Boolean(u.is_verified),
      subscription_status: u.subscription_status,
      subscription_plan: u.subscription_plan,
      listing_credits: Math.max(0, u.listing_credits ?? 0),
      free_listings_override: u.free_listings_override ?? -1,
      free_listings_used: Math.max(0, u.free_listings_used ?? 0),
    });
    const evalRes = evaluateAccountRestriction(u);
    setModStatus(evalRes.status === 'active' ? 'suspended' : 'active');
    setProfileDraftError('');
  }, []);

  const openSubscriberProfile = useCallback(
    async (uid: string) => {
      setSelectedUid(uid);
      setProfileSubTab('profile');
      setInspectLoading(true);
      setInspectError('');
      setActionBanner(null);
      setEditingListing(null);
      setDurationListing(null);
      setSelectedRecoveryKeys(new Set());
      try {
        const res = await adminInspectUserByUid(uid);
        setInspection(res);
        hydrateDraftsFromInspection(res);
        if (res.privateInfo) {
          setPrivateInfoMap((prev) => ({ ...prev, [uid]: res.privateInfo }));
        }
      } catch (err) {
        setInspectError(formatFirestoreUiError(err, lang));
      } finally {
        setInspectLoading(false);
      }
    },
    [hydrateDraftsFromInspection, lang]
  );

  const refreshInspection = useCallback(async () => {
    if (!selectedUid) return;
    setInspectLoading(true);
    setInspectError('');
    try {
      const res = await adminInspectUserByUid(selectedUid);
      setInspection(res);
      hydrateDraftsFromInspection(res);
      if (res.privateInfo) {
        setPrivateInfoMap((prev) => ({ ...prev, [selectedUid]: res.privateInfo }));
      }
    } catch (err) {
      setInspectError(formatFirestoreUiError(err, lang));
    } finally {
      setInspectLoading(false);
    }
  }, [selectedUid, hydrateDraftsFromInspection, lang]);

  // Reset to page 1 when search or filters change
  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter, planFilter, pageSize]);

  const directoryEntries = useMemo<SubscriberDirectoryEntry[]>(() => {
    const listingsCountByUser = new Map<string, { total: number; active: number }>();
    for (const l of listings) {
      const cur = listingsCountByUser.get(l.creator_id) || { total: 0, active: 0 };
      cur.total += 1;
      if (!l.is_deleted && l.status === 'active' && !isListingExpired(l)) {
        cur.active += 1;
      }
      listingsCountByUser.set(l.creator_id, cur);
    }

    const subsCountByUser = new Map<string, number>();
    for (const s of subscriptions) {
      subsCountByUser.set(s.user_id, (subsCountByUser.get(s.user_id) || 0) + 1);
    }

    return users.map((u) => {
      const counts = listingsCountByUser.get(u.uid) || { total: 0, active: 0 };
      return {
        user: u,
        privateInfo: privateInfoMap[u.uid] ?? null,
        listingsCount: counts.total,
        activeListingsCount: counts.active,
        subscriptionsCount: subsCountByUser.get(u.uid) || 0,
      };
    });
  }, [users, listings, subscriptions, privateInfoMap]);

  const filteredEntries = useMemo(
    () =>
      filterSubscribersDirectory(directoryEntries, {
        searchQuery,
        statusFilter,
        planFilter,
      }),
    [directoryEntries, searchQuery, statusFilter, planFilter]
  );

  const paged = useMemo(
    () => paginateItems(filteredEntries, page, pageSize),
    [filteredEntries, page, pageSize]
  );

  const stats = useMemo(
    () => countSubscriberStats(users, subscriptions),
    [users, subscriptions]
  );

  const subscriberAuditLogs = useMemo(() => {
    if (!selectedUid) return [];
    return auditLogs.filter((l) => l.target_user_id === selectedUid).slice(0, 40);
  }, [auditLogs, selectedUid]);

  if (!isSuperAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <Lock className="w-7 h-7 text-slate-400 mx-auto" />
        <p className="text-sm font-bold text-slate-900">
          {t('subDirRestrictedMsg')}
        </p>
      </div>
    );
  }

  const openPreviewModal = (action: PendingPreviewAction) => {
    setPendingAction(action);
    setAuditReason('');
    setModalError('');
  };

  const handleConfirmPendingAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction || executingAction) return;
    const rawReason = flushFieldValue(auditReasonRef, auditReason);
    setAuditReason(rawReason);
    const reasonCheck = validateAdminActionReason(rawReason);
    if (!reasonCheck.valid) {
      setModalError(formatUserRecoveryError(reasonCheck, lang));
      return;
    }

    setExecutingAction(true);
    setModalError('');
    try {
      await pendingAction.execute(reasonCheck.cleanReason);
      const okMsg = pendingAction.summary;
      setPendingAction(null);
      setActionBanner({ kind: 'ok', msg: okMsg });
      await refreshInspection();
    } catch (err) {
      setModalError(formatFirestoreUiError(err, lang));
    } finally {
      setExecutingAction(false);
    }
  };

  // Triggers for Pre-Action Previews inside Subscriber Profile
  const triggerPreviewProfileSave = () => {
    if (!inspection?.user || !profileDraft) return;
    const res = buildSubscriberProfileEditPreview({
      currentUser: inspection.user,
      draft: profileDraft,
      actingAdminUid: adminUid,
      subscriptions: inspection.subscriptions,
    });
    if (!res.valid) {
      setProfileDraftError(formatSubscriberEditError(res, lang));
      return;
    }
    setProfileDraftError('');
    const targetUser = inspection.user;
    openPreviewModal({
      key: `edit_profile_${targetUser.uid}`,
      title: t('subDirPreviewProfileTitle'),
      targetCollection: 'users',
      targetDocId: targetUser.uid,
      summary: t('subDirPreviewProfileSummary', { name: res.sanitized.full_name }),
      diffs: res.diffs.map((d) => {
        if (d.field === 'role') {
          return {
            ...d,
            before: getLocalizedRoleLabel(d.before, lang),
            after: getLocalizedRoleLabel(d.after, lang),
          };
        }
        if (d.field === 'subscription_status') {
          return {
            ...d,
            before: getLocalizedStatusLabel(d.before, lang),
            after: getLocalizedStatusLabel(d.after, lang),
          };
        }
        if (d.field === 'subscription_plan') {
          return {
            ...d,
            before: getLocalizedPlanLabel(d.before, lang),
            after: getLocalizedPlanLabel(d.after, lang),
          };
        }
        if (d.field === 'is_verified') {
          return {
            ...d,
            before: d.before === 'true' ? t('yesLabel') : t('noLabel'),
            after: d.after === 'true' ? t('yesLabel') : t('noLabel'),
          };
        }
        return d;
      }),
      safeguardNotes: [
        {
          tone: 'teal',
          text: t('subDirPreviewProfileSafeguard'),
        },
      ],
      sharedPartyGuaranteed: true,
      confirmTone: 'teal',
      confirmLabel: t('subDirPreviewProfileConfirm'),
      execute: (cleanReason) =>
        adminUpdateSubscriberProfile({
          adminUid,
          targetUser,
          draft: res.sanitized,
          reason: cleanReason,
        }),
    });
  };

  const triggerPreviewModeration = () => {
    if (!inspection?.user) return;
    const targetUser = inspection.user;
    if (targetUser.uid === adminUid || targetUser.role === 'super_admin') {
      setActionBanner({
        kind: 'err',
        msg: t('subDirCannotSuspendAdminErr'),
      });
      return;
    }
    const currentStatus = evaluateAccountRestriction(targetUser).status;
    const suspendedUntil =
      modStatus === 'suspended' ? getSuspensionEndDateFromPreset(modDuration) : null;
    const activeOwnedAds = inspection.listings.filter(
      (l) => !l.is_deleted && l.status === 'active'
    );
    const expiredOwnedActiveAds = activeOwnedAds.filter((l) => isListingExpired(l)).length;
    const nonExpiredActiveAds = activeOwnedAds.length - expiredOwnedActiveAds;

    const safeguardNotes: SafeguardNote[] = [];
    if (modStatus === 'active') {
      const reconciled = reconcileUserSubscriptionProfilePatch({
        user: targetUser,
        subscriptions: inspection.subscriptions,
      });
      if (reconciled.expiredSafeguardApplied) {
        safeguardNotes.push({
          tone: 'amber',
          text: t('subDirPreviewModSubExpiredNote'),
        });
      }
      safeguardNotes.push({
        tone: 'teal',
        text: t('subDirPreviewModAdsHiddenNote'),
      });
    } else if (modHideListings && activeOwnedAds.length > 0) {
      safeguardNotes.push({
        tone: 'amber',
        text: t('subDirPreviewModAdsWillHideNote', {
          active: nonExpiredActiveAds,
          expired: expiredOwnedActiveAds,
        }),
      });
    }

    openPreviewModal({
      key: `mod_user_${targetUser.uid}`,
      title: t('subDirPreviewModTitle'),
      targetCollection: 'users',
      targetDocId: targetUser.uid,
      summary: t('subDirPreviewModSummary', {
        status: getLocalizedStatusLabel(modStatus, lang),
        name: targetUser.full_name,
      }),
      diffs: [
        {
          field: 'account_status',
          labelKey: 'subDirDiffFieldAccountStatus',
          labelAr: '',
          labelEn: '',
          before: getLocalizedStatusLabel(currentStatus, lang),
          after: getLocalizedStatusLabel(modStatus, lang),
        },
        ...(suspendedUntil
          ? [
              {
                field: 'suspended_until',
                labelKey: 'subDirDiffFieldSuspendedUntil' as const,
                labelAr: '',
                labelEn: '',
                before: targetUser.suspended_until
                  ? formatDateOnly(targetUser.suspended_until, lang)
                  : '-',
                after: formatDateOnly(suspendedUntil, lang),
              },
            ]
          : []),
      ],
      safeguardNotes,
      sharedPartyGuaranteed: true,
      confirmTone: modStatus === 'active' ? 'emerald' : 'amber',
      confirmLabel: t('subDirPreviewModConfirm'),
      execute: (cleanReason) =>
        adminModerateUserAccount({
          adminUid,
          targetUser,
          status: modStatus,
          reason: cleanReason,
          suspendedUntil,
          moderateActiveListings: modHideListings,
        }),
    });
  };

  const triggerPreviewSoftDeleteUser = () => {
    if (!inspection?.user) return;
    const targetUser = inspection.user;
    if (targetUser.uid === adminUid || targetUser.role === 'super_admin') return;

    const subsCount = softDeleteOpts.softDeleteOwnedSubscriptions
      ? inspection.subscriptions.filter((s) => !s.is_deleted).length
      : 0;
    const adsCount = softDeleteOpts.softDeleteOwnedListings
      ? inspection.listings.filter((l) => !l.is_deleted).length
      : 0;
    const groupsCount = softDeleteOpts.softDeleteOwnedGroups
      ? inspection.courseGroups.filter((g) => !g.is_deleted).length
      : 0;
    const roomsCount = softDeleteOpts.softDeleteOwnedRooms
      ? inspection.meetingRooms.filter((r) => !r.is_deleted).length
      : 0;

    openPreviewModal({
      key: `sd_user_${targetUser.uid}`,
      title: t('subDirPreviewSoftDelTitle'),
      targetCollection: 'users',
      targetDocId: targetUser.uid,
      summary: t('subDirPreviewSoftDelSummary', { name: targetUser.full_name }),
      diffs: [
        {
          field: 'is_deleted',
          labelKey: 'subDirDiffFieldSoftDeleted',
          labelAr: '',
          labelEn: '',
          before: t('noLabel'),
          after: t('yesLabel'),
        },
        {
          field: 'scope',
          labelKey: 'subDirDiffFieldAffectedScope',
          labelAr: '',
          labelEn: '',
          before: t('subDirPreviewSoftDelScopeBefore'),
          after: t('subDirPreviewSoftDelScope', {
            subs: subsCount,
            ads: adsCount,
            groups: groupsCount,
            rooms: roomsCount,
          }),
        },
      ],
      safeguardNotes: [
        {
          tone: 'teal',
          text: t('subDirPreviewSoftDelSafeguard'),
        },
      ],
      sharedPartyGuaranteed: true,
      confirmTone: 'amber',
      confirmLabel: t('subDirPreviewSoftDelConfirm'),
      execute: (cleanReason) =>
        adminSoftDeleteUser({
          adminUid,
          targetUser,
          reason: cleanReason,
          ...softDeleteOpts,
        }),
    });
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

  const triggerPreviewRecoverUser = () => {
    if (!inspection?.user) return;
    const targetUser = inspection.user;
    const nextAccountStatus = resolveUserRestoreAccountStatus(targetUser);
    const reconciled = reconcileUserSubscriptionProfilePatch({
      user: targetUser,
      subscriptions: inspection.subscriptions,
    });

    const notes: SafeguardNote[] = [
      {
        tone: 'teal',
        text: t('subDirPreviewRecUserSafeguard'),
      },
    ];
    if (reconciled.expiredSafeguardApplied) {
      notes.push({
        tone: 'amber',
        text: t('subDirPreviewRecUserSubExpiredNote'),
      });
    }

    openPreviewModal({
      key: `rec_user_${targetUser.uid}`,
      title: t('subDirPreviewRecUserTitle'),
      targetCollection: 'users',
      targetDocId: targetUser.uid,
      summary: t('subDirPreviewRecUserSummary', { name: targetUser.full_name }),
      diffs: [
        {
          field: 'is_deleted',
          labelKey: 'subDirDiffFieldSoftDeleted',
          labelAr: '',
          labelEn: '',
          before: t('yesLabel'),
          after: t('noLabel'),
        },
        {
          field: 'account_status',
          labelKey: 'subDirDiffFieldAccountStatus',
          labelAr: '',
          labelEn: '',
          before: getLocalizedStatusLabel(targetUser.account_status || 'active', lang),
          after: getLocalizedStatusLabel(nextAccountStatus, lang),
        },
        {
          field: 'subscription_status',
          labelKey: 'diffFieldSubStatus',
          labelAr: '',
          labelEn: '',
          before: getLocalizedStatusLabel(targetUser.subscription_status, lang),
          after: getLocalizedStatusLabel(reconciled.subscription_status, lang),
        },
      ],
      safeguardNotes: notes,
      sharedPartyGuaranteed: true,
      confirmTone: 'emerald',
      confirmLabel: t('subDirPreviewRecUserConfirm'),
      execute: (cleanReason) =>
        adminRecoverUserAccount({
          adminUid,
          targetUser,
          reason: cleanReason,
        }),
    });
  };

  const triggerPreviewListingSave = () => {
    if (!editingListing || !listingDraft || !inspection) return;
    const res = buildListingEditPreview({
      listing: editingListing,
      draft: listingDraft,
      ownerProfile: inspection.user,
    });
    if (!res.valid) {
      setListingDraftError(formatSubscriberEditError(res, lang));
      return;
    }
    setListingDraftError('');
    const targetListing = editingListing;
    openPreviewModal({
      key: `edit_lst_${targetListing.id}`,
      title: t('subDirPreviewEditAdTitle'),
      targetCollection: 'listings',
      targetDocId: targetListing.id,
      summary: t('subDirPreviewEditAdSummary', { title: res.sanitized.title }),
      diffs: res.diffs.map((d) =>
        d.field === 'status'
          ? {
              ...d,
              before: getLocalizedStatusLabel(d.before, lang),
              after: getLocalizedStatusLabel(d.after, lang),
            }
          : d
      ),
      safeguardNotes: res.isExpiredAd
        ? [
            {
              tone: 'amber',
              text: t('subDirPreviewEditAdExpiredNote'),
            },
          ]
        : [],
      sharedPartyGuaranteed: true,
      confirmTone: 'teal',
      confirmLabel: t('subDirPreviewEditAdConfirm'),
      execute: async (cleanReason) => {
        await adminUpdateListingDetails({
          adminUid,
          listing: targetListing,
          draft: res.sanitized,
          ownerProfile: inspection.user,
          reason: cleanReason,
        });
        setEditingListing(null);
        setListingDraft(null);
      },
    });
  };

  const triggerPreviewListingDuration = () => {
    if (!durationListing) return;
    const targetListing = durationListing;
    const parsedDays = Math.max(1, Math.min(3650, Math.round(Number(durationDays) || 30)));
    openPreviewModal({
      key: `dur_lst_${targetListing.id}`,
      title: t('subDirPreviewDurTitle'),
      targetCollection: 'listings',
      targetDocId: targetListing.id,
      summary: t('subDirPreviewDurSummary', {
        title: targetListing.title,
        tier: getLocalizedListingTierLabel(durationTier, lang),
      }),
      diffs: [
        {
          field: 'listing_tier',
          labelKey: 'subDirDiffFieldListingTier',
          labelAr: '',
          labelEn: '',
          before: getLocalizedListingTierLabel(targetListing.listing_tier || 'free', lang),
          after: getLocalizedListingTierLabel(durationTier, lang),
        },
        {
          field: 'duration_days',
          labelKey: 'subDirDiffFieldDurationDays',
          labelAr: '',
          labelEn: '',
          before: String(targetListing.duration_days ?? 0),
          after: durationTier === 'free' ? t('subDirPreviewDurUnlimited') : String(parsedDays),
        },
      ],
      safeguardNotes: [],
      sharedPartyGuaranteed: true,
      confirmTone: 'teal',
      confirmLabel: t('subDirPreviewDurConfirm'),
      execute: async (cleanReason) => {
        await adminUpdateListingDuration(
          targetListing.id,
          durationTier,
          durationTier === 'free' ? undefined : parsedDays,
          cleanReason,
          adminUid
        );
        setDurationListing(null);
      },
    });
  };

  const executeSinglePreviewRecover = async (
    it: RecoverablePreviewItem,
    cleanReason: string,
    snap: AdminUserInspectionResult
  ): Promise<boolean> => {
    const targetUid = snap.targetUid;
    if (it.collection === 'users') {
      if (!snap.user) return false;
      await adminRecoverUserAccount({ adminUid, targetUser: snap.user, reason: cleanReason });
      return true;
    }
    if (it.collection === 'subscriptions') {
      const sub = snap.subscriptions.find((s) => s.id === it.docId);
      if (!sub) return false;
      await adminRecoverSubscription({
        adminUid,
        targetUid,
        subscription: sub,
        reason: cleanReason,
      });
      return true;
    }
    if (it.collection === 'listings') {
      const lst = snap.listings.find((l) => l.id === it.docId);
      if (!lst) return false;
      await adminRecoverListing({
        adminUid,
        targetUid,
        listing: lst,
        reason: cleanReason,
      });
      return true;
    }
    if (it.collection === 'chats') {
      const chat = snap.chats.find((c) => c.id === it.docId);
      if (!chat) return false;
      await adminRecoverChatForParty({
        adminUid,
        chat,
        targetUid,
        reason: cleanReason,
      });
      return true;
    }
    if (it.collection === 'classes_enrollments') {
      const enr = snap.enrollments.find((e) => e.id === it.docId);
      if (!enr) return false;
      await adminRecoverEnrollmentForUser({
        adminUid,
        enrollment: enr,
        targetUid,
        reason: cleanReason,
      });
      return true;
    }
    if (it.collection === 'course_groups') {
      const grp = snap.courseGroups.find((g) => g.id === it.docId);
      if (!grp) return false;
      await adminRecoverCourseGroup({
        adminUid,
        targetUid,
        group: grp,
        reason: cleanReason,
      });
      return true;
    }
    if (it.collection === 'meeting_rooms') {
      const room = snap.meetingRooms.find((r) => r.id === it.docId);
      if (!room) return false;
      await adminRecoverMeetingRoom({
        adminUid,
        targetUid,
        room,
        reason: cleanReason,
      });
      return true;
    }
    return false;
  };

  const triggerPreviewSingleRecoverableItem = (it: RecoverablePreviewItem) => {
    if (!inspection) return;
    if (it.collection === 'users') {
      triggerPreviewRecoverUser();
      return;
    }
    const safeguardNotes: SafeguardNote[] = [];
    const safeNoteText = formatRecoverableSafeguardNote(it, lang);
    if (safeNoteText) {
      safeguardNotes.push({
        tone: 'amber',
        text: safeNoteText,
      });
    }
    const statusFieldLabel = t('subDirDiffFieldStatusLabel', { label: it.label });
    openPreviewModal({
      key: `rec_item_${it.collection}_${it.docId}`,
      title: t('subDirPreviewRecItemTitle'),
      targetCollection: it.collection,
      targetDocId: it.docId,
      summary: t('subDirPreviewRecItemSummary', {
        collection: getLocalizedCollectionLabel(it.collection, lang),
        docId: it.docId,
        status: getLocalizedStatusLabel(it.targetStatus, lang),
      }),
      diffs: [
        {
          field: 'status',
          labelAr: statusFieldLabel,
          labelEn: statusFieldLabel,
          before: getLocalizedStatusLabel(it.currentStatus, lang),
          after: getLocalizedStatusLabel(it.targetStatus, lang),
        },
        ...(it.deletedAt || it.expiryDate
          ? [
              {
                field: 'timestamps',
                labelKey: 'subDirDiffFieldTimestamps' as const,
                labelAr: '',
                labelEn: '',
                before: it.deletedAt ? formatDateTime(it.deletedAt, lang) : '—',
                after: it.expiryDate
                  ? `${t('subDirExpPrefix')} ${formatDateTime(it.expiryDate, lang)}`
                  : t('subDirDiffFieldPreserved'),
              },
            ]
          : []),
      ],
      safeguardNotes,
      sharedPartyGuaranteed: true,
      confirmTone: 'emerald',
      confirmLabel: t('subDirPreviewRecItemConfirm'),
      execute: async (cleanReason) => {
        await executeSinglePreviewRecover(it, cleanReason, inspection);
        setSelectedRecoveryKeys((prev) => {
          const next = new Set(prev);
          next.delete(makeRecoverableItemKey(it));
          return next;
        });
      },
    });
  };

  const triggerPreviewSelectedRecoverableItems = (selectedItems: RecoverablePreviewItem[]) => {
    if (!inspection || selectedItems.length === 0) return;
    if (selectedItems.length === 1) {
      triggerPreviewSingleRecoverableItem(selectedItems[0]);
      return;
    }
    const safeguardNotes: SafeguardNote[] = [];
    const seenNotes = new Set<string>();
    for (const item of selectedItems) {
      const noteText = formatRecoverableSafeguardNote(item, lang);
      if (noteText && !seenNotes.has(noteText)) {
        seenNotes.add(noteText);
        safeguardNotes.push({
          tone: 'amber',
          text: `${item.label}: ${noteText}`,
        });
      }
    }
    const diffs: FieldDiffRow[] = selectedItems.map((item) => {
      const colLabel = `${getLocalizedCollectionLabel(item.collection, lang)} · ${item.label}`;
      return {
        field: `${item.collection}_${item.docId}`,
        labelAr: colLabel,
        labelEn: colLabel,
        before: `${getLocalizedStatusLabel(item.currentStatus, lang)}${
          item.deletedAt ? ` (${formatDateOnly(item.deletedAt, lang)})` : ''
        }`,
        after: `${getLocalizedStatusLabel(item.targetStatus, lang)}${
          item.expiryDate ? ` · ${t('subDirExpPrefix')} ${formatDateOnly(item.expiryDate, lang)}` : ''
        }`,
      };
    });

    openPreviewModal({
      key: `rec_selected_${selectedItems.map((i) => i.docId).join('_')}`,
      title: t('subDirPreviewRecBatchTitle', { count: selectedItems.length }),
      targetCollection: 'selected_records',
      targetDocId: selectedItems.map((i) => i.docId).join(', '),
      summary: t('subDirPreviewRecBatchSummary', { count: selectedItems.length }),
      diffs,
      safeguardNotes,
      sharedPartyGuaranteed: true,
      confirmTone: 'emerald',
      confirmLabel: t('subDirPreviewRecBatchConfirm', { count: selectedItems.length }),
      execute: async (cleanReason) => {
        const ordered = [...selectedItems].sort((a, b) =>
          a.collection === 'users' ? -1 : b.collection === 'users' ? 1 : 0
        );
        let workingSnap = inspection;
        const doneKeys = new Set<string>();
        for (const item of ordered) {
          const ok = await executeSinglePreviewRecover(item, cleanReason, workingSnap);
          if (ok) {
            doneKeys.add(makeRecoverableItemKey(item));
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
        }
        setSelectedRecoveryKeys((prev) => {
          const next = new Set(prev);
          doneKeys.forEach((k) => next.delete(k));
          return next;
        });
      },
    });
  };

  // RENDER: Full Subscriber Profile View
  if (selectedUid) {
    const u = inspection?.user || users.find((x) => x.uid === selectedUid) || null;
    const priv = inspection?.privateInfo || privateInfoMap[selectedUid] || null;
    const restriction = u ? evaluateAccountRestriction(u) : null;

    return (
      <div className="space-y-5 min-w-0">
        {/* Top Navigation Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedUid(null);
                setInspection(null);
                setActionBanner(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
            >
              {dir === 'rtl' ? (
                <ArrowRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowLeft className="w-3.5 h-3.5" />
              )}
              <span>{t('subDirBackBtn')}</span>
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 dir="auto" className="text-base font-bold text-slate-900 truncate">
                  {u?.full_name || selectedUid}
                </h2>
                {u?.is_deleted ? (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                    {t('admSoftDeletedBadge')}
                  </span>
                ) : restriction?.status === 'banned' ? (
                  <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[11px] font-bold">
                    {getLocalizedStatusLabel('banned', lang)}
                  </span>
                ) : restriction?.status === 'suspended' ? (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                    {getLocalizedStatusLabel('suspended', lang)}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                    {getLocalizedStatusLabel('active', lang)}
                  </span>
                )}
                {u?.is_verified && (
                  <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-semibold">
                    {t('verifiedProvider')}
                  </span>
                )}
              </div>
              <p className="text-[11px] font-mono-tabular text-slate-500 truncate mt-0.5">
                UID: {selectedUid}
                {u?.username ? ` · @${u.username}` : ''}
                {priv?.email ? ` · ${priv.email}` : ''}
                {priv?.phone ? ` · ${priv.phone}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={inspectLoading}
            onClick={() => void refreshInspection()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${inspectLoading ? 'animate-spin' : ''}`} />
            <span>{t('subDirRefreshProfileBtn')}</span>
          </button>
        </div>

        {/* Phase 3 Compliance Banner */}
        <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-950 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            {t('subDirComplianceBanner')}
          </p>
        </div>

        {actionBanner && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              actionBanner.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span dir="auto">{actionBanner.msg}</span>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label={t('subDirDismissBannerAria')}
              className="p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {inspectError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
            {inspectError}
          </div>
        )}

        {inspectLoading && !inspection ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            {t('subDirLoadingProfile')}
          </div>
        ) : inspection ? (
          <>
            {/* Sub-tabs inside Subscriber Profile */}
            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold w-full sm:w-fit">
              {(
                [
                  ['profile', t('subDirTabProfile'), Users],
                  [
                    'subscriptions',
                    t('subDirTabSubscriptions', { count: inspection.subscriptions.length }),
                    CreditCard,
                  ],
                  [
                    'ads',
                    t('subDirTabAds', { count: inspection.listings.length }),
                    BookOpen,
                  ],
                  [
                    'recovery',
                    t('subDirTabRecovery', { count: inspection.summary.recoverableItems.length }),
                    History,
                  ],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setProfileSubTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-md cursor-pointer ${
                    profileSubTab === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* SUB-TAB 1: Profile, Edit, Moderation, Soft-Delete / Recovery */}
            {profileSubTab === 'profile' && inspection.user && profileDraft && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Left 2 Columns: Identity + Editable Profile & Plan Form */}
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {t('subDirProfileSectionTitle')}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t('subDirProfileSectionDesc')}
                      </p>
                    </div>
                  </div>

                  {/* Private Contact Info Readout */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div>
                      <span className="text-slate-500 flex items-center gap-1 text-[11px]">
                        <Mail className="w-3 h-3" />
                        <span>{t('subDirEmailLabel')}</span>
                      </span>
                      <p className="font-mono-tabular font-semibold text-slate-900 break-all mt-0.5">
                        {priv?.email || '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500 flex items-center gap-1 text-[11px]">
                        <Phone className="w-3 h-3" />
                        <span>{t('subDirPhoneLabel')}</span>
                      </span>
                      <p className="font-mono-tabular font-semibold text-slate-900 break-all mt-0.5">
                        {priv?.phone || '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">
                        {t('subDirJoinedRecoveryLabel')}
                      </span>
                      <p className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                        {formatDateOnly(inspection.user.created_at, lang)}
                        {priv?.recovery_code ? ` · ${priv.recovery_code}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirFullNameLabel')}
                      </label>
                      <SafeInput
                        type="text"
                        value={profileDraft.full_name}
                        onValueChange={(v) =>
                          setProfileDraft((p) => (p ? { ...p, full_name: v } : p))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirRoleLabel')}
                      </label>
                      <select
                        value={profileDraft.role}
                        disabled={inspection.user.uid === adminUid}
                        onChange={(e) =>
                          setProfileDraft((p) =>
                            p ? { ...p, role: e.target.value as UserRole } : p
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium disabled:opacity-60"
                      >
                        <option value="student">{getLocalizedRoleLabel('student', lang)}</option>
                        <option value="parent">{getLocalizedRoleLabel('parent', lang)}</option>
                        <option value="instructor">{getLocalizedRoleLabel('instructor', lang)}</option>
                        <option value="academy">{getLocalizedRoleLabel('academy', lang)}</option>
                        <option value="super_admin">{getLocalizedRoleLabel('super_admin', lang)}</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirCountryLabel')}
                      </label>
                      <SafeInput
                        type="text"
                        value={profileDraft.country}
                        onValueChange={(v) =>
                          setProfileDraft((p) => (p ? { ...p, country: v } : p))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirCityLabel')}
                      </label>
                      <SafeInput
                        type="text"
                        value={profileDraft.city}
                        onValueChange={(v) => setProfileDraft((p) => (p ? { ...p, city: v } : p))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirSubStatusLabel')}
                      </label>
                      <select
                        value={profileDraft.subscription_status}
                        onChange={(e) =>
                          setProfileDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  subscription_status: e.target.value as SubscriptionStatus,
                                }
                              : p
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                      >
                        <option value="none">{getLocalizedStatusLabel('none', lang)}</option>
                        <option value="pending_approval">{getLocalizedStatusLabel('pending_approval', lang)}</option>
                        <option value="active">{getLocalizedStatusLabel('active', lang)}</option>
                        <option value="expired">{getLocalizedStatusLabel('expired', lang)}</option>
                        <option value="rejected">{getLocalizedStatusLabel('rejected', lang)}</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirSubPlanLabel')}
                      </label>
                      <select
                        value={profileDraft.subscription_plan}
                        onChange={(e) =>
                          setProfileDraft((p) =>
                            p
                              ? { ...p, subscription_plan: e.target.value as SubscriptionPlan }
                              : p
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                      >
                        <option value="none">{getLocalizedPlanLabel('none', lang)}</option>
                        <option value="per_listing">{getLocalizedPlanLabel('per_listing', lang)}</option>
                        <option value="monthly">{getLocalizedPlanLabel('monthly', lang)}</option>
                        <option value="annual">{getLocalizedPlanLabel('annual', lang)}</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirListingCreditsLabel')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={profileDraft.listing_credits}
                        onChange={(e) =>
                          setProfileDraft((p) =>
                            p ? { ...p, listing_credits: Number(e.target.value) || 0 } : p
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirFreeOverrideLabel')}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={-1}
                          max={1000}
                          value={profileDraft.free_listings_override}
                          onChange={(e) =>
                            setProfileDraft((p) =>
                              p
                                ? { ...p, free_listings_override: Number(e.target.value) }
                                : p
                            )
                          }
                          aria-label={t('subDirFreeOverrideAria')}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                        />
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={profileDraft.free_listings_used}
                          onChange={(e) =>
                            setProfileDraft((p) =>
                              p ? { ...p, free_listings_used: Number(e.target.value) || 0 } : p
                            )
                          }
                          aria-label={t('subDirFreeUsedAria')}
                          title={t('subDirFreeUsedAria')}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label className="font-semibold text-slate-700 block">
                        {t('subDirBioLabel')}
                      </label>
                      <SafeTextarea
                        rows={2}
                        value={profileDraft.bio}
                        onValueChange={(v) => setProfileDraft((p) => (p ? { ...p, bio: v } : p))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={() =>
                          setProfileDraft((p) =>
                            p ? { ...p, is_verified: !p.is_verified } : p
                          )
                        }
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border font-semibold cursor-pointer ${
                          profileDraft.is_verified
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {profileDraft.is_verified
                            ? t('subDirAccountVerifiedBadge')
                            : t('subDirAccountNotVerifiedBadge')}
                        </span>
                      </button>
                    </div>
                  </div>

                  {profileDraftError && (
                    <p dir="auto" className="text-xs font-medium text-red-600">
                      {profileDraftError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => inspection && hydrateDraftsFromInspection(inspection)}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {t('subDirResetDraftBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={triggerPreviewProfileSave}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {t('subDirPreviewSaveBtn')}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Right Column: Account Moderation + Soft Delete / Recovery */}
                <div className="space-y-5">
                  {/* Account Status Moderation */}
                  {inspection.user.uid !== adminUid && inspection.user.role !== 'super_admin' && (
                    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>
                          {t('subDirModerationTitle')}
                        </span>
                      </h3>
                      <div className="space-y-2">
                        <label className="font-semibold text-slate-700 block">
                          {t('subDirTargetStatusLabel')}
                        </label>
                        <select
                          value={modStatus}
                          onChange={(e) => setModStatus(e.target.value as AccountStatus)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                        >
                          <option value="active">{t('subDirStatusActiveRestore')}</option>
                          <option value="suspended">{getLocalizedStatusLabel('suspended', lang)}</option>
                          <option value="banned">{getLocalizedStatusLabel('banned', lang)}</option>
                        </select>
                      </div>
                      {modStatus === 'suspended' && (
                        <div className="space-y-2">
                          <label className="font-semibold text-slate-700 block">
                            {t('subDirSuspensionDurationLabel')}
                          </label>
                          <select
                            value={modDuration}
                            onChange={(e) =>
                              setModDuration(e.target.value as SuspensionDurationPreset)
                            }
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                          >
                            <option value="24h">{getLocalizedDurationPresetLabel('24h', lang)}</option>
                            <option value="3d">{getLocalizedDurationPresetLabel('3d', lang)}</option>
                            <option value="7d">{getLocalizedDurationPresetLabel('7d', lang)}</option>
                            <option value="30d">{getLocalizedDurationPresetLabel('30d', lang)}</option>
                            <option value="indefinite">{getLocalizedDurationPresetLabel('indefinite', lang)}</option>
                          </select>
                        </div>
                      )}
                      {modStatus !== 'active' && (
                        <label className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={modHideListings}
                            onChange={(e) => setModHideListings(e.target.checked)}
                            className="mt-0.5 accent-teal-700"
                          />
                          <span className="text-slate-700">
                            {t('subDirModerateAdsOpt')}
                          </span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={triggerPreviewModeration}
                        className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                      >
                        {t('subDirPreviewStatusBtn')}
                      </button>
                    </div>
                  )}

                  {/* Soft Delete / Recovery */}
                  {inspection.user.uid !== adminUid && inspection.user.role !== 'super_admin' && (
                    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        {inspection.user.is_deleted ? (
                          <RotateCcw className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <Archive className="w-4 h-4 text-amber-700 shrink-0" />
                        )}
                        <span>
                          {inspection.user.is_deleted
                            ? t('subDirRecoverAccountTitle')
                            : t('subDirSoftDeleteTitle')}
                        </span>
                      </h3>

                      {inspection.user.is_deleted ? (
                        <div className="space-y-3">
                          <p className="text-slate-600 leading-relaxed">
                            {t('subDirSoftDeletedReasonDesc', {
                              reason: inspection.user.delete_reason || t('notSpecifiedLabel'),
                            })}
                          </p>
                          <button
                            type="button"
                            onClick={triggerPreviewRecoverUser}
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>
                              {t('subDirPreviewRecoveryBtn')}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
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
                            <button
                              type="button"
                              disabled={
                                savingSoftDeleteOpts ||
                                areSoftDeleteOptionsEqual(softDeleteOpts, DEFAULT_SOFT_DELETE_OPTIONS)
                              }
                              onClick={() => {
                                setSoftDeleteSaveFeedback(null);
                                setSoftDeleteOpts({ ...DEFAULT_SOFT_DELETE_OPTIONS });
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer disabled:opacity-40"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t('subDirResetShortBtn')}</span>
                            </button>
                          </div>
                          <label className="flex items-center gap-2 cursor-pointer">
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
                          <label className="flex items-center gap-2 cursor-pointer">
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
                            <span>{t('subDirOptSoftDeleteAds')}</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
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
                          <label className="flex items-center gap-2 cursor-pointer">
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
                          <label className="flex items-center gap-2 cursor-pointer">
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
                          <label className="flex items-center gap-2 cursor-pointer">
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
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            <button
                              type="button"
                              disabled={savingSoftDeleteOpts || !hasUnsavedSoftDeleteOpts}
                              onClick={() => void handleSaveSoftDeleteSettings()}
                              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>
                                {savingSoftDeleteOpts ? '...' : t('recSaveSettingsBtn')}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={triggerPreviewSoftDeleteUser}
                              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{t('subDirPreviewSoftDeleteBtn')}</span>
                            </button>
                          </div>
                          {softDeleteSaveFeedback && (
                            <p
                              role="status"
                              className={`text-[11px] font-semibold flex items-center gap-1 ${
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
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUB-TAB 2: Subscriber Subscriptions */}
            {profileSubTab === 'subscriptions' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {t('subDirSubsSectionTitle')}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t('subDirSubsSectionDesc')}
                    </p>
                  </div>
                </div>
                {inspection.subscriptions.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    {t('subDirNoSubsMsg')}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {inspection.subscriptions.map((sub) => {
                      const safePreview = resolveSafeSubscriptionRecovery(sub);
                      return (
                        <div
                          key={sub.id}
                          className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">
                                {getLocalizedPlanLabel(sub.plan_type, lang)}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded font-semibold ${
                                  sub.status === 'active'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : sub.status === 'pending_approval'
                                    ? 'bg-amber-50 text-amber-800'
                                    : sub.status === 'rejected'
                                    ? 'bg-red-50 text-red-700'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {getLocalizedStatusLabel(sub.status, lang)}
                              </span>
                              {sub.is_deleted && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                  {t('admSoftDeletedBadge')}
                                </span>
                              )}
                              {safePreview.expired && (
                                <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                                  {t('subDirWindowElapsedBadge')}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono-tabular text-slate-500">
                              ID: {sub.id} · {sub.price_amount} {sub.currency || 'EGP'} ·{' '}
                              {getLocalizedPaymentMethodLabel(sub.payment_method, lang)}
                              {sub.transaction_reference ? ` · Ref: ${sub.transaction_reference}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {sub.start_date
                                ? `${t('subDirStartPrefix')} ${formatDateOnly(sub.start_date, lang)}`
                                : ''}
                              {sub.end_date
                                ? ` · ${t('subDirEndPrefix')} ${formatDateOnly(sub.end_date, lang)}`
                                : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {sub.is_deleted ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openPreviewModal({
                                    key: `rec_sub_${sub.id}`,
                                    title: t('subDirPreviewRecSubTitle'),
                                    targetCollection: 'subscriptions',
                                    targetDocId: sub.id,
                                    summary: t('subDirPreviewRecSubSummary', {
                                      id: sub.id,
                                      status: getLocalizedStatusLabel(safePreview.restoredStatus, lang),
                                    }),
                                    diffs: [
                                      {
                                        field: 'is_deleted',
                                        labelKey: 'subDirDiffFieldSoftDeleted',
                                        labelAr: '',
                                        labelEn: '',
                                        before: t('yesLabel'),
                                        after: t('noLabel'),
                                      },
                                      {
                                        field: 'status',
                                        labelKey: 'subDirDiffFieldRestoredStatus',
                                        labelAr: '',
                                        labelEn: '',
                                        before: getLocalizedStatusLabel(sub.pre_delete_status || sub.status, lang),
                                        after: getLocalizedStatusLabel(safePreview.restoredStatus, lang),
                                      },
                                    ],
                                    safeguardNotes: safePreview.wasExpiredSafeguardTriggered
                                      ? [
                                          {
                                            tone: 'amber',
                                            text: t('subDirPreviewRecSubSafeguard'),
                                          },
                                        ]
                                      : [],
                                    sharedPartyGuaranteed: true,
                                    confirmTone: 'emerald',
                                    confirmLabel: t('subDirPreviewRecSubConfirm'),
                                    execute: (cleanReason) =>
                                      adminRecoverSubscription({
                                        adminUid,
                                        targetUid: inspection.targetUid,
                                        subscription: sub,
                                        reason: cleanReason,
                                      }).then(() => undefined),
                                  })
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{t('recRecoverBtn')}</span>
                              </button>
                            ) : (
                              <>
                                {sub.status === 'pending_approval' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openPreviewModal({
                                          key: `app_sub_${sub.id}`,
                                          title: t('subDirPreviewAppSubTitle'),
                                          targetCollection: 'subscriptions',
                                          targetDocId: sub.id,
                                          summary: t('subDirPreviewAppSubSummary', {
                                            plan: getLocalizedPlanLabel(sub.plan_type, lang),
                                          }),
                                          diffs: [
                                            {
                                              field: 'status',
                                              labelKey: 'diffFieldStatus',
                                              labelAr: '',
                                              labelEn: '',
                                              before: getLocalizedStatusLabel(sub.status, lang),
                                              after: getLocalizedStatusLabel('active', lang),
                                            },
                                          ],
                                          safeguardNotes: [],
                                          sharedPartyGuaranteed: true,
                                          confirmTone: 'emerald',
                                          confirmLabel: t('subDirPreviewAppSubConfirm'),
                                          execute: (cleanReason) =>
                                            adminApproveSubscription(
                                              sub,
                                              adminUid,
                                              subscriptionSettings,
                                              cleanReason
                                            ),
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>{t('subDirApproveBtn')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openPreviewModal({
                                          key: `rej_sub_${sub.id}`,
                                          title: t('subDirPreviewRejSubTitle'),
                                          targetCollection: 'subscriptions',
                                          targetDocId: sub.id,
                                          summary: t('subDirPreviewRejSubSummary', {
                                            plan: getLocalizedPlanLabel(sub.plan_type, lang),
                                          }),
                                          diffs: [
                                            {
                                              field: 'status',
                                              labelKey: 'diffFieldStatus',
                                              labelAr: '',
                                              labelEn: '',
                                              before: getLocalizedStatusLabel(sub.status, lang),
                                              after: getLocalizedStatusLabel('rejected', lang),
                                            },
                                          ],
                                          safeguardNotes: [],
                                          sharedPartyGuaranteed: true,
                                          confirmTone: 'red',
                                          confirmLabel: t('subDirPreviewRejSubConfirm'),
                                          execute: (cleanReason) =>
                                            adminRejectSubscription(sub, adminUid, cleanReason),
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold cursor-pointer"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>{t('subDirRejectBtn')}</span>
                                    </button>
                                  </>
                                )}
                                {sub.status === 'active' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPreviewModal({
                                        key: `exp_sub_${sub.id}`,
                                        title: t('subDirPreviewExpSubTitle'),
                                        targetCollection: 'subscriptions',
                                        targetDocId: sub.id,
                                        summary: t('subDirPreviewExpSubSummary', { id: sub.id }),
                                        diffs: [
                                          {
                                            field: 'status',
                                            labelKey: 'diffFieldStatus',
                                            labelAr: '',
                                            labelEn: '',
                                            before: getLocalizedStatusLabel(sub.status, lang),
                                            after: getLocalizedStatusLabel('expired', lang),
                                          },
                                        ],
                                        safeguardNotes: [],
                                        sharedPartyGuaranteed: true,
                                        confirmTone: 'amber',
                                        confirmLabel: t('subDirPreviewExpSubConfirm'),
                                        execute: (cleanReason) =>
                                          adminExpireSubscription(sub, adminUid, cleanReason),
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                                  >
                                    <CalendarClock className="w-3.5 h-3.5" />
                                    <span>{t('subDirExpireBtn')}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `sd_sub_${sub.id}`,
                                      title: t('subDirPreviewSdSubTitle'),
                                      targetCollection: 'subscriptions',
                                      targetDocId: sub.id,
                                      summary: t('subDirPreviewSdSubSummary', { id: sub.id }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('noLabel'),
                                          after: t('yesLabel'),
                                        },
                                        {
                                          field: 'status',
                                          labelKey: 'diffFieldStatus',
                                          labelAr: '',
                                          labelEn: '',
                                          before: getLocalizedStatusLabel(sub.status, lang),
                                          after: t('subDirPreviewSdSubAfter'),
                                        },
                                      ],
                                      safeguardNotes: [
                                        {
                                          tone: 'teal',
                                          text: t('subDirPreviewSdSubSafeguard'),
                                        },
                                      ],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'amber',
                                      confirmLabel: t('subDirPreviewSdSubConfirm'),
                                      execute: (cleanReason) =>
                                        adminSoftDeleteSubscription({
                                          adminUid,
                                          targetUid: inspection.targetUid,
                                          subscription: sub,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                  <span>{t('recSoftDeleteBtn')}</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* SUB-TAB 3: Subscriber Ads / Listings */}
            {profileSubTab === 'ads' && (
              <div className="space-y-4">
                {editingListing && listingDraft && (
                  <div className="bg-white border-2 border-teal-200 rounded-xl p-5 space-y-4 text-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <h4 className="text-sm font-bold text-slate-900">
                        {t('subDirEditAdTitle', { title: editingListing.title })}
                      </h4>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingListing(null);
                          setListingDraft(null);
                          setListingDraftError('');
                        }}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="font-semibold text-slate-700 block">
                          {t('subDirAdTitleLabel')}
                        </label>
                        <SafeInput
                          type="text"
                          value={listingDraft.title}
                          onValueChange={(v) =>
                            setListingDraft((p) => (p ? { ...p, title: v } : p))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-700 block">
                          {t('subDirAdPriceReadonlyLabel')}
                        </label>
                        <div className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-mono-tabular">
                          {editingListing.price} {editingListing.currency}
                        </div>
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <label className="font-semibold text-slate-700 block">
                          {t('subDirAdDescLabel')}
                        </label>
                        <SafeTextarea
                          rows={2}
                          value={listingDraft.description}
                          onValueChange={(v) =>
                            setListingDraft((p) => (p ? { ...p, description: v } : p))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-700 block">
                          {t('subDirAdStatusLabel')}
                        </label>
                        <select
                          value={listingDraft.status}
                          onChange={(e) =>
                            setListingDraft((p) =>
                              p ? { ...p, status: e.target.value as ListingStatus } : p
                            )
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                        >
                          <option value="active">{getLocalizedStatusLabel('active', lang)}</option>
                          <option value="paused">{getLocalizedStatusLabel('paused', lang)}</option>
                          <option value="closed">{getLocalizedStatusLabel('closed', lang)}</option>
                          <option value="moderated">{getLocalizedStatusLabel('moderated', lang)}</option>
                        </select>
                      </div>
                    </div>
                    {listingDraftError && (
                      <p dir="auto" className="text-xs font-medium text-red-600">
                        {listingDraftError}
                      </p>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={triggerPreviewListingSave}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{t('subDirPreviewSaveAdBtn')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {durationListing && (
                  <div className="bg-white border-2 border-indigo-200 rounded-xl p-5 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">
                        {t('subDirAdjustDurationTitle', { title: durationListing.title })}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setDurationListing(null)}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-700 block">
                          {t('subDirTierLabel')}
                        </label>
                        <select
                          value={durationTier}
                          onChange={(e) => {
                            const next = e.target.value as ListingTier;
                            setDurationTier(next);
                            if (next === 'monthly') setDurationDays('30');
                            if (next === 'annual') setDurationDays('365');
                          }}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                        >
                          <option value="free">{getLocalizedListingTierLabel('free', lang)}</option>
                          <option value="monthly">{getLocalizedListingTierLabel('monthly', lang)}</option>
                          <option value="annual">{getLocalizedListingTierLabel('annual', lang)}</option>
                        </select>
                      </div>
                      {durationTier !== 'free' && (
                        <div className="space-y-1">
                          <label className="font-semibold text-slate-700 block">
                            {t('subDirDaysLabel')}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            value={durationDays}
                            onChange={(e) => setDurationDays(e.target.value)}
                            className="w-28 px-3 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={triggerPreviewListingDuration}
                        className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-semibold cursor-pointer"
                      >
                        {t('subDirPreviewApplyBtn')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  {inspection.listings.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      {t('subDirNoAdsMsg')}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {inspection.listings.map((lst) => {
                        const expired = isListingExpired(lst);
                        const safeRec = resolveSafeListingRecovery(lst, inspection.user);
                        return (
                          <div
                            key={lst.id}
                            className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span dir="auto" className="font-bold text-slate-900">
                                  {lst.title}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded font-semibold ${
                                    lst.status === 'active'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : lst.status === 'moderated'
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {getLocalizedStatusLabel(lst.status, lang)}
                                </span>
                                {lst.is_deleted && (
                                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                    {t('admSoftDeletedBadge')}
                                  </span>
                                )}
                                {expired && (
                                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                                    {getLocalizedStatusLabel('expired', lang)}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono-tabular text-slate-500">
                                {lst.id} · {getLocalizedListingTypeLabel(lst.listing_type, lang)} ·{' '}
                                {getLocalizedSectorLabel(lst.sector, lang)} · {lst.price}{' '}
                                {lst.currency} · {getLocalizedListingTierLabel(lst.listing_tier || 'free', lang)}
                                {lst.expires_at
                                  ? ` · ${t('subDirExpPrefix')} ${formatDateOnly(lst.expires_at, lang)}`
                                  : ''}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {!lst.is_deleted && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingListing(lst);
                                      setListingDraft({
                                        title: lst.title,
                                        description: lst.description,
                                        status: lst.status,
                                      });
                                      setListingDraftError('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>{t('subDirEditBtn')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDurationListing(lst);
                                      setDurationTier(lst.listing_tier || 'monthly');
                                      setDurationDays(
                                        String(
                                          lst.duration_days ||
                                            (lst.listing_tier === 'annual' ? 365 : 30)
                                        )
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100 font-semibold cursor-pointer"
                                  >
                                    <CalendarClock className="w-3.5 h-3.5" />
                                    <span>{t('subDirDurationBtn')}</span>
                                  </button>
                                </>
                              )}
                              {lst.is_deleted ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const notes: SafeguardNote[] = [];
                                    if (safeRec.reasonCode === 'expired') {
                                      notes.push({
                                        tone: 'amber',
                                        text: t('subDirPreviewRecLstExpiredNote'),
                                      });
                                    } else if (safeRec.reasonCode === 'moderated') {
                                      notes.push({
                                        tone: 'red',
                                        text: t('subDirPreviewRecLstModeratedNote'),
                                      });
                                    } else if (safeRec.reasonCode === 'restricted_owner') {
                                      notes.push({
                                        tone: 'amber',
                                        text: t('subDirPreviewRecLstRestrictedNote'),
                                      });
                                    }
                                    openPreviewModal({
                                      key: `rec_lst_${lst.id}`,
                                      title: t('subDirPreviewRecLstTitle'),
                                      targetCollection: 'listings',
                                      targetDocId: lst.id,
                                      summary: t('subDirPreviewRecLstSummary', {
                                        title: lst.title,
                                        status: getLocalizedStatusLabel(safeRec.restoredStatus, lang),
                                      }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('yesLabel'),
                                          after: t('noLabel'),
                                        },
                                        {
                                          field: 'status',
                                          labelKey: 'subDirDiffFieldRestoredStatus',
                                          labelAr: '',
                                          labelEn: '',
                                          before: getLocalizedStatusLabel(lst.pre_delete_status || lst.status, lang),
                                          after: getLocalizedStatusLabel(safeRec.restoredStatus, lang),
                                        },
                                      ],
                                      safeguardNotes: notes,
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'emerald',
                                      confirmLabel: t('subDirPreviewRecLstConfirm'),
                                      execute: (cleanReason) =>
                                        adminRecoverListing({
                                          adminUid,
                                          targetUid: inspection.targetUid,
                                          listing: lst,
                                          reason: cleanReason,
                                        }).then(() => undefined),
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>{t('recRecoverBtn')}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `sd_lst_${lst.id}`,
                                      title: t('subDirPreviewSdLstTitle'),
                                      targetCollection: 'listings',
                                      targetDocId: lst.id,
                                      summary: t('subDirPreviewSdLstSummary', { title: lst.title }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('noLabel'),
                                          after: t('yesLabel'),
                                        },
                                        {
                                          field: 'status',
                                          labelKey: 'diffFieldStatus',
                                          labelAr: '',
                                          labelEn: '',
                                          before: getLocalizedStatusLabel(lst.status, lang),
                                          after: t('subDirPreviewSdLstAfter'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'amber',
                                      confirmLabel: t('subDirPreviewSdLstConfirm'),
                                      execute: (cleanReason) =>
                                        adminSoftDeleteListing({
                                          adminUid,
                                          targetUid: inspection.targetUid,
                                          listing: lst,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                  <span>{t('recSoftDeleteBtn')}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUB-TAB 4: Recoverable Items, Shared Records & Subscriber Audit Log */}
            {profileSubTab === 'recovery' && (
              <div className="space-y-5">
                {/* Recoverable Items Preview (Checkboxes, Statuses & Timestamps) */}
                <RecoverableItemsPreviewList
                  targetUid={inspection.targetUid}
                  items={inspection.summary.recoverableItems}
                  selectedKeys={selectedRecoveryKeys}
                  onChangeSelectedKeys={setSelectedRecoveryKeys}
                  onRecoverSingle={triggerPreviewSingleRecoverableItem}
                  onRecoverSelected={triggerPreviewSelectedRecoverableItems}
                  busy={executingAction}
                  reasonReady={true}
                  title={t('subDirRecoverableItemsTitle', {
                    count: inspection.summary.recoverableItems.length,
                  })}
                  singleButtonLabel={t('subDirPreviewRecoverSingleBtn')}
                  selectedButtonLabel={(n) =>
                    t('subDirPreviewRestoreSelectedBtn', { count: n })
                  }
                />

                {/* Shared Chats & Enrollments (Party-Safe) + Course Groups & Meeting Rooms */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Shared Chats */}
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                    <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-teal-700" />
                      <span>
                        {t('subDirSharedChatsTitle', { count: inspection.chats.length })}
                      </span>
                    </h4>
                    {inspection.chats.length === 0 ? (
                      <p className="text-slate-500">
                        {t('recNoChatsFound')}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                        {inspection.chats.map((chat) => {
                          const isStudent = chat.student_id === inspection.targetUid;
                          const hiddenForTarget = isStudent
                            ? Boolean(chat.student_hidden)
                            : Boolean(chat.provider_hidden);
                          const otherName = isStudent ? chat.provider_name : chat.student_name;
                          return (
                            <div
                              key={chat.id}
                              className="p-3 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p dir="auto" className="font-semibold text-slate-900 truncate">
                                  {chat.listing_title}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {t('subDirOtherPrefix', { name: otherName })}
                                </p>
                              </div>
                              {hiddenForTarget ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `rec_chat_${chat.id}`,
                                      title: t('subDirPreviewRecChatTitle'),
                                      targetCollection: 'chats',
                                      targetDocId: chat.id,
                                      summary: t('subDirPreviewRecChatSummary', { other: otherName }),
                                      diffs: [
                                        {
                                          field: isStudent ? 'student_hidden' : 'provider_hidden',
                                          labelKey: 'subDirDiffFieldPartyHidden',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('yesLabel'),
                                          after: t('noLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'emerald',
                                      confirmLabel: t('recRestorePartyBtn'),
                                      execute: (cleanReason) =>
                                        adminRecoverChatForParty({
                                          adminUid,
                                          chat,
                                          targetUid: inspection.targetUid,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer shrink-0"
                                >
                                  {t('subDirRestoreBtn')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `hide_chat_${chat.id}`,
                                      title: t('subDirPreviewHideChatTitle'),
                                      targetCollection: 'chats',
                                      targetDocId: chat.id,
                                      summary: t('subDirPreviewHideChatSummary', { other: otherName }),
                                      diffs: [
                                        {
                                          field: isStudent ? 'student_hidden' : 'provider_hidden',
                                          labelKey: 'subDirDiffFieldPartyHidden',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('noLabel'),
                                          after: t('yesLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'amber',
                                      confirmLabel: t('subDirPreviewHidePartyConfirm'),
                                      execute: (cleanReason) =>
                                        adminSoftHideChatForParty({
                                          adminUid,
                                          chat,
                                          targetUid: inspection.targetUid,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 font-semibold cursor-pointer shrink-0"
                                >
                                  {t('subDirHideBtn')}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Shared Enrollments */}
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                    <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <CalendarClock className="w-4 h-4 text-teal-700" />
                      <span>
                        {t('subDirSharedEnrollmentsTitle', { count: inspection.enrollments.length })}
                      </span>
                    </h4>
                    {inspection.enrollments.length === 0 ? (
                      <p className="text-slate-500">
                        {t('recNoEnrollmentsFound')}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                        {inspection.enrollments.map((enr) => {
                          const isStudent = enr.student_id === inspection.targetUid;
                          const hiddenForTarget = isStudent
                            ? Boolean(enr.student_hidden)
                            : Boolean(enr.provider_hidden);
                          const needsRec = Boolean(enr.is_deleted) || hiddenForTarget;
                          const otherName = isStudent ? enr.provider_name : enr.student_name;
                          return (
                            <div
                              key={enr.id}
                              className="p-3 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p dir="auto" className="font-semibold text-slate-900 truncate">
                                  {enr.listing_title}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {getLocalizedStatusLabel(enr.payment_status, lang)} ·{' '}
                                  {getLocalizedStatusLabel(enr.attendance_status, lang)} · {otherName}
                                </p>
                              </div>
                              {needsRec ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `rec_enr_${enr.id}`,
                                      title: t('subDirPreviewRecEnrTitle'),
                                      targetCollection: 'classes_enrollments',
                                      targetDocId: enr.id,
                                      summary: t('subDirPreviewRecEnrSummary', { other: otherName }),
                                      diffs: [
                                        {
                                          field: isStudent ? 'student_hidden' : 'provider_hidden',
                                          labelKey: 'subDirDiffFieldVisibility',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('subDirDiffFieldHiddenDeleted'),
                                          after: t('subDirDiffFieldVisibleTarget'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'emerald',
                                      confirmLabel: t('subDirPreviewRecEnrConfirm'),
                                      execute: (cleanReason) =>
                                        adminRecoverEnrollmentForUser({
                                          adminUid,
                                          enrollment: enr,
                                          targetUid: inspection.targetUid,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer shrink-0"
                                >
                                  {t('subDirRestoreBtn')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `hide_enr_${enr.id}`,
                                      title: t('subDirPreviewHideEnrTitle'),
                                      targetCollection: 'classes_enrollments',
                                      targetDocId: enr.id,
                                      summary: t('subDirPreviewHideEnrSummary', { other: otherName }),
                                      diffs: [
                                        {
                                          field: isStudent ? 'student_hidden' : 'provider_hidden',
                                          labelKey: 'subDirDiffFieldPartyHidden',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('noLabel'),
                                          after: t('yesLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'amber',
                                      confirmLabel: t('subDirHideBtn'),
                                      execute: (cleanReason) =>
                                        adminSoftHideEnrollmentForParty({
                                          adminUid,
                                          enrollment: enr,
                                          targetUid: inspection.targetUid,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 font-semibold cursor-pointer shrink-0"
                                >
                                  {t('subDirHideBtn')}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Course Groups & Meeting Rooms Quick Soft-Delete / Recovery */}
                {(inspection.courseGroups.length > 0 || inspection.meetingRooms.length > 0) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    {inspection.courseGroups.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Users className="w-4 h-4 text-teal-700" />
                          <span>
                            {t('subDirCourseGroupsTitle', { count: inspection.courseGroups.length })}
                          </span>
                        </h4>
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                          {inspection.courseGroups.map((grp) => (
                            <div
                              key={grp.id}
                              className="p-2.5 flex items-center justify-between gap-2"
                            >
                              <span dir="auto" className="font-semibold text-slate-900 truncate">
                                {grp.title}
                              </span>
                              {grp.is_deleted ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `rec_grp_${grp.id}`,
                                      title: t('subDirPreviewRecGrpTitle'),
                                      targetCollection: 'course_groups',
                                      targetDocId: grp.id,
                                      summary: t('subDirPreviewRecGrpSummary', { title: grp.title }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('yesLabel'),
                                          after: t('noLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'emerald',
                                      confirmLabel: t('recRecoverBtn'),
                                      execute: (cleanReason) =>
                                        adminRecoverCourseGroup({
                                          adminUid,
                                          group: grp,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer shrink-0"
                                >
                                  {t('recRecoverBtn')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `sd_grp_${grp.id}`,
                                      title: t('subDirPreviewSdGrpTitle'),
                                      targetCollection: 'course_groups',
                                      targetDocId: grp.id,
                                      summary: t('subDirPreviewSdGrpSummary', { title: grp.title }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('noLabel'),
                                          after: t('yesLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'amber',
                                      confirmLabel: t('recSoftDeleteBtn'),
                                      execute: (cleanReason) =>
                                        adminSoftDeleteCourseGroup({
                                          adminUid,
                                          group: grp,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 font-semibold cursor-pointer shrink-0"
                                >
                                  {t('recSoftDeleteBtn')}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {inspection.meetingRooms.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Video className="w-4 h-4 text-teal-700" />
                          <span>
                            {t('subDirMeetingRoomsTitle', { count: inspection.meetingRooms.length })}
                          </span>
                        </h4>
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                          {inspection.meetingRooms.map((room) => (
                            <div
                              key={room.id}
                              className="p-2.5 flex items-center justify-between gap-2"
                            >
                              <span dir="auto" className="font-semibold text-slate-900 truncate">
                                {room.title}
                              </span>
                              {room.is_deleted ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `rec_room_${room.id}`,
                                      title: t('subDirPreviewRecRoomTitle'),
                                      targetCollection: 'meeting_rooms',
                                      targetDocId: room.id,
                                      summary: t('subDirPreviewRecRoomSummary', { title: room.title }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('yesLabel'),
                                          after: t('noLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'emerald',
                                      confirmLabel: t('recRecoverBtn'),
                                      execute: (cleanReason) =>
                                        adminRecoverMeetingRoom({
                                          adminUid,
                                          room,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer shrink-0"
                                >
                                  {t('recRecoverBtn')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPreviewModal({
                                      key: `sd_room_${room.id}`,
                                      title: t('subDirPreviewSdRoomTitle'),
                                      targetCollection: 'meeting_rooms',
                                      targetDocId: room.id,
                                      summary: t('subDirPreviewSdRoomSummary', { title: room.title }),
                                      diffs: [
                                        {
                                          field: 'is_deleted',
                                          labelKey: 'subDirDiffFieldSoftDeleted',
                                          labelAr: '',
                                          labelEn: '',
                                          before: t('noLabel'),
                                          after: t('yesLabel'),
                                        },
                                      ],
                                      safeguardNotes: [],
                                      sharedPartyGuaranteed: true,
                                      confirmTone: 'amber',
                                      confirmLabel: t('recSoftDeleteBtn'),
                                      execute: (cleanReason) =>
                                        adminSoftDeleteMeetingRoom({
                                          adminUid,
                                          room,
                                          reason: cleanReason,
                                        }),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 font-semibold cursor-pointer shrink-0"
                                >
                                  {t('recSoftDeleteBtn')}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Immutable Audit Log for this Subscriber */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <History className="w-4 h-4 text-teal-700" />
                      <span>
                        {t('subDirAuditLogTitle', { count: subscriberAuditLogs.length })}
                      </span>
                    </h4>
                  </div>
                  {subscriberAuditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {t('subDirNoAuditLogsMsg')}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                      {subscriberAuditLogs.map((log) => (
                        <div key={log.id} className="p-3 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono-tabular font-semibold">
                                {log.action_type}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-tabular">
                                {getLocalizedCollectionLabel(log.target_collection, lang)} / {log.target_doc_id}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono-tabular text-slate-400">
                              {formatDateTime(log.created_at, lang)}
                            </span>
                          </div>
                          <p dir="auto" className="text-slate-800 font-medium">
                            {log.summary}
                          </p>
                          <p dir="auto" className="text-slate-600">
                            <span className="font-semibold">
                              {t('recAuditReasonPrefix')}
                            </span>{' '}
                            {log.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        ) : null}

        {/* Universal Pre-Action Preview & Mandatory Audit Reason Modal */}
        {pendingAction && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            onClick={() => !executingAction && setPendingAction(null)}
          >
            <form
              onSubmit={(e) => void handleConfirmPendingAction(e)}
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto shadow-xl"
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    {pendingAction.title}
                  </h3>
                  <p className="text-[11px] font-mono-tabular text-slate-500 mt-0.5">
                    {getLocalizedCollectionLabel(pendingAction.targetCollection, lang)}/{pendingAction.targetDocId}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={executingAction}
                  onClick={() => setPendingAction(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Pre-Action Diffs */}
              {pendingAction.diffs.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                  <div className="bg-slate-50 px-3 py-2 font-bold text-slate-700 border-b border-slate-200">
                    {t('subDirDiffHeader')}
                  </div>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {pendingAction.diffs.map((d) => (
                      <div key={d.field} className="p-2.5 flex flex-col gap-0.5">
                        <span className="font-semibold text-slate-800">
                          {formatSubscriberFieldDiffLabel(d, lang)}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[11px]">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 line-through">
                            {d.before || '—'}
                          </span>
                          <span aria-hidden="true">→</span>
                          <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-900 font-semibold">
                            {d.after || '—'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Safeguard Notices */}
              {pendingAction.safeguardNotes.map((note, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    note.tone === 'red'
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : note.tone === 'amber'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-teal-50 border-teal-200 text-teal-950'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{note.text}</p>
                </div>
              ))}

              {pendingAction.sharedPartyGuaranteed && (
                <p className="text-[11px] text-teal-800 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {t('subDirAuditLogNotice')}
                  </span>
                </p>
              )}

              {/* Mandatory Audit Reason */}
              <div className="space-y-1.5 text-xs">
                <label className="font-semibold text-slate-700 block">
                  {t('subDirAuditReasonPromptLabel')}
                </label>
                <SafeTextarea
                  ref={auditReasonRef}
                  rows={2}
                  required
                  value={auditReason}
                  onValueChange={setAuditReason}
                  placeholder={t('subDirAuditReasonPlaceholder')}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              {modalError && (
                <p dir="auto" className="text-xs font-medium text-red-600">
                  {modalError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={executingAction}
                  className={`flex-1 py-2.5 px-4 rounded-lg text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                    pendingAction.confirmTone === 'red'
                      ? 'bg-red-700 hover:bg-red-800'
                      : pendingAction.confirmTone === 'amber'
                      ? 'bg-amber-700 hover:bg-amber-800'
                      : pendingAction.confirmTone === 'emerald'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  {executingAction ? '...' : pendingAction.confirmLabel}
                </button>
                <button
                  type="button"
                  disabled={executingAction}
                  onClick={() => setPendingAction(null)}
                  className="px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {t('closeBtn')}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // RENDER: Subscribers Directory View (Search, Filter, Pagination)
  return (
    <div className="space-y-4 min-w-0">
      {/* KPI Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-[11px] text-slate-500 block">
            {t('subDirKpiTotal')}
          </span>
          <span className="text-lg font-bold font-mono-tabular text-slate-900">{stats.total}</span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-[11px] text-slate-500 block">
            {t('subDirKpiActive')}
          </span>
          <span className="text-lg font-bold font-mono-tabular text-emerald-700">
            {stats.active}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-[11px] text-slate-500 block">
            {t('subDirKpiSuspendedBanned')}
          </span>
          <span className="text-lg font-bold font-mono-tabular text-rose-700">
            {stats.suspendedOrBanned}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-[11px] text-slate-500 block">
            {t('subDirKpiSoftDeleted')}
          </span>
          <span className="text-lg font-bold font-mono-tabular text-amber-700">
            {stats.softDeleted}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 col-span-2 sm:col-span-1">
          <span className="text-[11px] text-slate-500 block">
            {t('subDirKpiPaidSubs')}
          </span>
          <span className="text-lg font-bold font-mono-tabular text-teal-700">
            {stats.paidSubscribers}
          </span>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-0">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <SafeInput
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onValueChange={setSearchQuery}
                aria-label={t('subDirSearchAria')}
                placeholder={t('subDirSearchPlaceholder')}
                className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70 text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <select
              value={statusFilter}
              aria-label={t('subDirFilterStatusAria')}
              onChange={(e) => setStatusFilter(e.target.value as SubscriberStatusFilter)}
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
            >
              <option value="all">{t('subDirAllStatusesOpt')}</option>
              <option value="active">{getLocalizedStatusLabel('active', lang)}</option>
              <option value="suspended">{getLocalizedStatusLabel('suspended', lang)}</option>
              <option value="banned">{getLocalizedStatusLabel('banned', lang)}</option>
              <option value="deleted">{t('admSoftDeletedBadge')}</option>
            </select>

            <select
              value={planFilter}
              aria-label={t('subDirFilterPlanAria')}
              onChange={(e) => setPlanFilter(e.target.value as SubscriberPlanFilter)}
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
            >
              <option value="all">{t('subDirAllPlansOpt')}</option>
              <option value="annual">{t('subDirPlanOptPrefix', { plan: getLocalizedPlanLabel('annual', lang) })}</option>
              <option value="monthly">{t('subDirPlanOptPrefix', { plan: getLocalizedPlanLabel('monthly', lang) })}</option>
              <option value="per_listing">{t('subDirPlanOptPrefix', { plan: getLocalizedPlanLabel('per_listing', lang) })}</option>
              <option value="none">{t('subDirPlanOptPrefix', { plan: getLocalizedPlanLabel('none', lang) })}</option>
              <option value="sub_active">{t('subDirSubStatusOptPrefix', { status: getLocalizedStatusLabel('active', lang) })}</option>
              <option value="sub_pending">{t('subDirSubStatusOptPrefix', { status: getLocalizedStatusLabel('pending_approval', lang) })}</option>
              <option value="sub_expired">{t('subDirSubStatusOptPrefix', { status: getLocalizedStatusLabel('expired', lang) })}</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingPrivateIndex}
              onClick={() => void loadPrivateIndex()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingPrivateIndex ? 'animate-spin' : ''}`} />
              <span>
                {loadingPrivateIndex
                  ? t('subDirIndexingContacts')
                  : privateIndexLoadedAt
                  ? t('subDirRefreshContactIndex')
                  : t('subDirLoadContactIndex')}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Subscribers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">
                  {t('subDirColSubscriber')}
                </th>
                <th className="py-3 px-4 text-start font-semibold">
                  {t('subDirColContact')}
                </th>
                <th className="py-3 px-4 text-start font-semibold">
                  {t('subDirColStatusRole')}
                </th>
                <th className="py-3 px-4 text-start font-semibold">
                  {t('subDirColPlanQuota')}
                </th>
                <th className="py-3 px-4 text-start font-semibold">
                  {t('subDirColAdsSubs')}
                </th>
                <th className="py-3 px-4 text-end font-semibold">
                  {t('subDirColProfile')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paged.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    {t('subDirNoMatchingAccounts')}
                  </td>
                </tr>
              ) : (
                paged.items.map((entry) => {
                  const u = entry.user;
                  const priv = entry.privateInfo;
                  const restriction = evaluateAccountRestriction(u);
                  const freeQuota = getUserFreeListingQuota(u, subscriptionSettings);
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span dir="auto" className="font-bold text-slate-900">
                            {u.full_name}
                          </span>
                          {u.is_verified && (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                              aria-label={t('verifiedProvider')}
                            />
                          )}
                        </div>
                        <p className="text-[11px] font-mono-tabular text-slate-500 mt-0.5">
                          {u.uid}
                          {u.username ? ` · @${u.username}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        {priv ? (
                          <div className="space-y-0.5 font-mono-tabular text-[11px]">
                            <p className="text-slate-800 truncate max-w-[200px]">{priv.email || '—'}</p>
                            <p className="text-slate-500">{priv.phone || '—'}</p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {loadingPrivateIndex ? '...' : t('subDirUnavailableLabel')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {u.is_deleted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              <Archive className="w-3 h-3" />
                              <span>{t('admSoftDeletedBadge')}</span>
                            </span>
                          ) : restriction.status === 'banned' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                              <Ban className="w-3 h-3" />
                              <span>{getLocalizedStatusLabel('banned', lang)}</span>
                            </span>
                          ) : restriction.status === 'suspended' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              <ShieldAlert className="w-3 h-3" />
                              <span>{getLocalizedStatusLabel('suspended', lang)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                              {getLocalizedStatusLabel('active', lang)}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {getLocalizedRoleLabel(u.role, lang)}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-800">
                          {getLocalizedPlanLabel(u.subscription_plan, lang)} ·{' '}
                          {getLocalizedStatusLabel(u.subscription_status, lang)}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500">
                          {t('subDirCreditsPrefix')} {u.listing_credits ?? 0} ·{' '}
                          {t('subDirFreePrefix')} {freeQuota.used}/{freeQuota.effectiveLimit}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular">
                        <span className="text-slate-900 font-semibold">
                          {entry.activeListingsCount}/{entry.listingsCount}
                        </span>{' '}
                        <span className="text-slate-500">
                          {t('subDirAdsUnit')} · {entry.subscriptionsCount} {t('subDirSubsUnit')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end">
                        <button
                          type="button"
                          onClick={() => void openSubscriberProfile(u.uid)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t('subDirOpenProfileBtn')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-600 font-mono-tabular">
            <span>
              {t('subDirPaginationShowing', {
                start: paged.startIndex,
                end: paged.endIndex,
                total: paged.totalItems,
              })}
            </span>
            <select
              value={pageSize}
              aria-label={t('subDirRowsPerPageAria')}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2 py-1 rounded border border-slate-200 bg-white text-xs"
            >
              <option value={10}>{t('subDirPerPageOpt', { count: 10 })}</option>
              <option value={20}>{t('subDirPerPageOpt', { count: 20 })}</option>
              <option value={50}>{t('subDirPerPageOpt', { count: 50 })}</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!paged.hasPrev}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              {dir === 'rtl' ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronLeft className="w-3.5 h-3.5" />
              )}
              <span>{t('subDirPrevBtn')}</span>
            </button>
            <span className="px-2.5 py-1 font-mono-tabular text-slate-700 font-semibold">
              {paged.page} / {paged.totalPages}
            </span>
            <button
              type="button"
              disabled={!paged.hasNext}
              onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              <span>{t('subDirNextBtn')}</span>
              {dir === 'rtl' ? (
                <ChevronLeft className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
