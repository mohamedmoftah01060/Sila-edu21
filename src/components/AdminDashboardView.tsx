import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Ban,
  BarChart3,
  Bell,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  Gift,
  Globe,
  HardDrive,
  Headphones,
  History,
  Loader2,
  Megaphone,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ToggleLeft,
  Trash2,
  UserCheck,
  Users,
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
import { APP_VERSION, compareVersions } from '../lib/appVersion';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { getUserFreeListingQuota, isListingExpired } from '../lib/listingQuotas';
import {
  getLocalizedDurationPresetLabel,
  getLocalizedListingTierLabel,
  getLocalizedPaymentMethodLabel,
  getLocalizedPlanLabel,
  getLocalizedRoleLabel,
  getLocalizedStatusLabel,
} from '../i18n/translations';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  FEATURE_FLAG_DESCRIPTORS,
  getFeatureFlagDescription,
  getFeatureFlagTitle,
  getSafeRemoteNumber,
  normalizeFeatureFlagsConfig,
  normalizeRemoteVariablesConfig,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import { sortUsersForAdmin } from '../lib/userBootstrap';
import {
  formatUserRecoveryError,
  isSubscriptionExpiredAt,
  readCachedSoftDeleteOptions,
  resolveSafeListingRecovery,
  resolveSafeSubscriptionRecovery,
  validateAdminActionReason,
  validateListingStatusTransition,
  validateSubscriptionApprovalGuard,
} from '../lib/userRecovery';
import { formatDateOnly, formatDateTime, formatRelativeTimeAgo, isValidDate } from '../lib/utils';
import {
  adminApproveSubscription,
  adminDeleteReview,
  adminExpireSubscription,
  adminFetchUserPrivateInfo,
  adminModerateUserAccount,
  adminRecoverChatForParty,
  adminRecoverEnrollmentForUser,
  adminRecoverListing,
  adminRecoverSubscription,
  adminRecoverUserAccount,
  adminRejectSubscription,
  adminSendTargetedNotifications,
  adminSoftDeleteListing,
  adminSoftDeleteSubscription,
  adminSoftDeleteUser,
  adminSoftHideChatForParty,
  adminSoftHideEnrollmentForParty,
  adminSyncAndAuditUsers,
  adminUpdateListingDuration,
  adminUpdateUserPlanAndPermissions,
  adminUpdateUserQuota,
  adminUpdateUserRole,
  adminVerifyUser,
  approveEnrollmentPayment,
  deleteMarketplaceRating,
  fetchMoreAdminActivityLogs,
  fetchUserModerationInfo,
  markEnrollmentCompleted,
  saveAppReleaseConfigPatch,
  saveContactLinksPatch,
  saveFeatureFlagPatch,
  saveRemoteVariablesPatch,
  saveSubscriptionSettingPatch,
  subscribeSoftDeleteDefaults,
  updateListingStatus,
} from '../services/silaData';
import {
  AccountStatus,
  ActivityLog,
  AdminAuditLog,
  AppNotification,
  AppReleaseConfig,
  ChatThread,
  ClassEnrollment,
  ContactLinksConfig,
  FeatureFlagKey,
  FeatureFlagRule,
  Listing,
  MarketplaceRating,
  PaidListingDurationUnit,
  PaymentMethod,
  PlatformFeatureFlagsConfig,
  RemoteAnnouncementTone,
  RemoteVariablesConfig,
  ReviewRecord,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionSettings,
  SubscriptionStatus,
  UserProfile,
  UserRole,
} from '../types/sila';
import { mergeActivityLogLists } from '../lib/activityLogs';
import { ActivityLogsPanel } from './ActivityLogsPanel';
import { AdminSubscribersPanel } from './AdminSubscribersPanel';
import { AdminUserRecoveryPanel } from './AdminUserRecoveryPanel';
import { SOCIAL_PLATFORMS, SocialIconsBar } from './ContactUsModal';
import { GoogleDriveBackupPanel } from './GoogleDriveBackupPanel';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import {
  buildPlatformBackupSnapshot,
  triggerLocalBackupDownload,
} from '../services/googleDriveBackup';

interface AdminDashboardViewProps {
  subscriptions: SubscriptionRecord[];
  subscriptionSettings: SubscriptionSettings;
  appReleaseConfig: AppReleaseConfig;
  contactLinksConfig: ContactLinksConfig;
  featureFlagsConfig?: PlatformFeatureFlagsConfig;
  remoteVariablesConfig?: RemoteVariablesConfig;
  users: UserProfile[];
  usersFetchError?: string | null;
  onUsersSynced?: (freshUsers: UserProfile[]) => void;
  listings: Listing[];
  enrollments: ClassEnrollment[];
  reviews: ReviewRecord[];
  marketplaceRatings: MarketplaceRating[];
  hasMoreListings?: boolean;
  loadingMoreListings?: boolean;
  onLoadMoreListings?: () => Promise<void> | void;
  hasMoreReviews?: boolean;
  loadingMoreReviews?: boolean;
  onLoadMoreReviews?: () => Promise<void> | void;
  hasMoreMarketplaceRatings?: boolean;
  loadingMoreMarketplaceRatings?: boolean;
  onLoadMoreMarketplaceRatings?: () => Promise<void> | void;
  chats: ChatThread[];
  activityLogs: ActivityLog[];
  auditLogs?: AdminAuditLog[];
}

export function AdminDashboardView({
  subscriptions,
  subscriptionSettings,
  appReleaseConfig,
  contactLinksConfig,
  featureFlagsConfig,
  remoteVariablesConfig,
  users,
  usersFetchError = null,
  onUsersSynced,
  listings,
  enrollments,
  reviews,
  marketplaceRatings,
  hasMoreListings = false,
  loadingMoreListings = false,
  onLoadMoreListings,
  hasMoreReviews = false,
  loadingMoreReviews = false,
  onLoadMoreReviews,
  hasMoreMarketplaceRatings = false,
  loadingMoreMarketplaceRatings = false,
  onLoadMoreMarketplaceRatings,
  chats,
  activityLogs,
  auditLogs = [],
}: AdminDashboardViewProps) {
  const { lang, t } = useLanguage();
  const { firebaseUser, isEmailVerified, profile, isSuperAdmin } = useAuth();
  const safeFlagsConfig = useMemo(
    () => normalizeFeatureFlagsConfig(featureFlagsConfig ?? DEFAULT_FEATURE_FLAGS_CONFIG),
    [featureFlagsConfig]
  );
  const safeVarsConfig = useMemo(
    () => normalizeRemoteVariablesConfig(remoteVariablesConfig ?? DEFAULT_REMOTE_VARIABLES_CONFIG),
    [remoteVariablesConfig]
  );
  const [tab, setTab] = useState<
    | 'subscribers'
    | 'subs'
    | 'flags'
    | 'contact'
    | 'updates'
    | 'backups'
    | 'users'
    | 'recovery'
    | 'listings'
    | 'operations'
    | 'logs'
    | 'analytics'
  >('subs');
  const [recoveryTargetUid, setRecoveryTargetUid] = useState('');
  const [olderActivityLogs, setOlderActivityLogs] = useState<ActivityLog[]>([]);
  const [hasMoreActivityLogs, setHasMoreActivityLogs] = useState(true);
  const [loadingOlderActivityLogs, setLoadingOlderActivityLogs] = useState(false);
  const mergedActivityLogs = useMemo(
    () => mergeActivityLogLists(activityLogs, olderActivityLogs),
    [activityLogs, olderActivityLogs]
  );
  const handleLoadOlderActivityLogs = async () => {
    if (loadingOlderActivityLogs || mergedActivityLogs.length === 0) return;
    const oldest = mergedActivityLogs[mergedActivityLogs.length - 1];
    if (!oldest?.created_at) return;
    setLoadingOlderActivityLogs(true);
    try {
      const res = await fetchMoreAdminActivityLogs(oldest.created_at, 200);
      setOlderActivityLogs((prev) => mergeActivityLogLists(prev, res.logs));
      setHasMoreActivityLogs(res.hasMore);
    } catch (err) {
      console.error('Failed to load older activity logs:', err);
    } finally {
      setLoadingOlderActivityLogs(false);
    }
  };
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inspectedUser, setInspectedUser] = useState<{
    user: UserProfile;
    privateInfo: {
      email: string;
      phone: string;
      username?: string;
      recovery_code?: string;
      last_login_at?: Date;
    } | null;
  } | null>(null);

  const [settingsDraft, setSettingsDraft] = useState<SubscriptionSettings>(() => ({
    ...subscriptionSettings,
    auto_unlock_enabled: false,
  }));
  const [freeListingsLimitInput, setFreeListingsLimitInput] = useState(
    String(subscriptionSettings.free_listings_limit ?? 1)
  );
  const [monthlyPriceInput, setMonthlyPriceInput] = useState(
    String(subscriptionSettings.monthly_price)
  );
  const [monthlyDaysInput, setMonthlyDaysInput] = useState(
    String(subscriptionSettings.monthly_duration_days)
  );
  const [annualPriceInput, setAnnualPriceInput] = useState(
    String(subscriptionSettings.annual_price)
  );
  const [annualDaysInput, setAnnualDaysInput] = useState(
    String(subscriptionSettings.annual_duration_days)
  );
  const [savingSettingKey, setSavingSettingKey] = useState<string | null>(null);
  const [settingFeedback, setSettingFeedback] = useState<
    Record<string, { kind: 'ok' | 'err'; msg: string }>
  >({});

  const [quotaModalUser, setQuotaModalUser] = useState<UserProfile | null>(null);
  const [quotaOverrideMode, setQuotaOverrideMode] = useState<'global' | 'custom'>('global');
  const [quotaOverrideValue, setQuotaOverrideValue] = useState('1');
  const [quotaUsedValue, setQuotaUsedValue] = useState('0');
  const [quotaCreditsValue, setQuotaCreditsValue] = useState('0');
  const [quotaReason, setQuotaReason] = useState('');
  const quotaReasonRef = useRef<HTMLTextAreaElement>(null);
  const [quotaSaving, setQuotaSaving] = useState(false);
  const [quotaError, setQuotaError] = useState('');

  // Phase 2 & 3: Users filters, Sync/Audit, Moderation, Plan & Access, Targeted Notifications, and Audited Actions
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | AccountStatus | 'deleted'>('all');
  const [syncingUsers, setSyncingUsers] = useState(false);
  const [syncUidInput, setSyncUidInput] = useState('');
  const syncUidInputRef = useRef<HTMLInputElement>(null);
  const [syncUsersFeedback, setSyncUsersFeedback] = useState<{
    kind: 'ok' | 'err';
    msg: string;
  } | null>(null);

  type AuditedModalTarget =
    | { kind: 'user_archive'; user: UserProfile }
    | { kind: 'user_recover'; user: UserProfile }
    | { kind: 'user_role'; user: UserProfile; nextRole: UserRole }
    | { kind: 'user_verify'; user: UserProfile; nextVerified: boolean }
    | { kind: 'user_quota_reset'; user: UserProfile }
    | { kind: 'sub_approve'; subscription: SubscriptionRecord }
    | { kind: 'sub_reject'; subscription: SubscriptionRecord }
    | { kind: 'sub_expire'; subscription: SubscriptionRecord }
    | { kind: 'sub_soft_delete'; subscription: SubscriptionRecord }
    | { kind: 'sub_recover'; subscription: SubscriptionRecord }
    | { kind: 'listing_soft_delete'; listing: Listing }
    | { kind: 'listing_recover'; listing: Listing }
    | {
        kind: 'listing_duration';
        listing: Listing;
        tier: 'monthly' | 'annual' | 'free';
        durationDays?: number;
      }
    | { kind: 'listing_status'; listing: Listing; nextStatus: 'active' | 'moderated' }
    | { kind: 'chat_party'; chat: ChatThread }
    | { kind: 'enrollment_party'; enrollment: ClassEnrollment };

  const [auditModalTarget, setAuditModalTarget] = useState<AuditedModalTarget | null>(null);
  const [auditModalReason, setAuditModalReason] = useState('');
  const auditModalReasonRef = useRef<HTMLTextAreaElement>(null);
  const [auditModalPartyRole, setAuditModalPartyRole] = useState<'student' | 'provider'>('student');
  const [auditModalPartyAction, setAuditModalPartyAction] = useState<'hide' | 'recover'>('hide');
  const [auditModalSaving, setAuditModalSaving] = useState(false);
  const [auditModalError, setAuditModalError] = useState('');
  const [savedSoftDeleteDefaults, setSavedSoftDeleteDefaults] = useState(() =>
    readCachedSoftDeleteOptions()
  );

  useEffect(() => {
    return subscribeSoftDeleteDefaults((next) => {
      setSavedSoftDeleteDefaults(next);
    });
  }, []);

  const [moderationModalUser, setModerationModalUser] = useState<UserProfile | null>(null);
  const [moderationStatus, setModerationStatus] = useState<AccountStatus>('suspended');
  const [moderationDuration, setModerationDuration] = useState<SuspensionDurationPreset>('7d');
  const [moderationReason, setModerationReason] = useState('');
  const [moderationHideListings, setModerationHideListings] = useState(true);
  const [moderationSaving, setModerationSaving] = useState(false);
  const [moderationError, setModerationError] = useState('');

  const [accessModalUser, setAccessModalUser] = useState<UserProfile | null>(null);
  const [accessRole, setAccessRole] = useState<UserRole>('student');
  const [accessVerified, setAccessVerified] = useState(false);
  const [accessSubStatus, setAccessSubStatus] = useState<SubscriptionStatus>('none');
  const [accessSubPlan, setAccessSubPlan] = useState<SubscriptionPlan>('none');
  const [accessCredits, setAccessCredits] = useState('0');
  const [accessFreeOverride, setAccessFreeOverride] = useState('-1');
  const [accessReason, setAccessReason] = useState('');
  const accessReasonRef = useRef<HTMLTextAreaElement>(null);
  const [accessSaving, setAccessSaving] = useState(false);
  const [accessError, setAccessError] = useState('');

  const [notifyModalOpen, setNotifyModalOpen] = useState(false);
  const [notifyAudience, setNotifyAudience] = useState<
    'single' | 'all' | 'students' | 'parents' | 'instructors' | 'academies' | 'subscribers'
  >('all');
  const [notifyTargetUid, setNotifyTargetUid] = useState('');
  const [notifySection, setNotifySection] =
    useState<AppNotification['target_section']>('marketplace');
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyBody, setNotifyBody] = useState('');
  const [notifySaving, setNotifySaving] = useState(false);
  const [notifyFeedback, setNotifyFeedback] = useState<{
    kind: 'ok' | 'err';
    msg: string;
  } | null>(null);

  const [releaseDraft, setReleaseDraft] = useState<AppReleaseConfig>(appReleaseConfig);
  const [contactDraft, setContactDraft] = useState<ContactLinksConfig>(contactLinksConfig);
  const [flagsDraft, setFlagsDraft] = useState<PlatformFeatureFlagsConfig>(safeFlagsConfig);
  const [varsDraft, setVarsDraft] = useState<RemoteVariablesConfig>(safeVarsConfig);
  const [limitInputsDraft, setLimitInputsDraft] = useState<{
    max_active_listings_per_user: string;
    max_comments_per_listing: string;
    max_group_members: string;
    max_attachment_mb: string;
  }>({
    max_active_listings_per_user: String(safeVarsConfig.max_active_listings_per_user),
    max_comments_per_listing: String(safeVarsConfig.max_comments_per_listing),
    max_group_members: String(safeVarsConfig.max_group_members),
    max_attachment_mb: String(safeVarsConfig.max_attachment_mb),
  });

  const freeListingsLimitInputRef = useRef<HTMLInputElement>(null);
  const monthlyPriceInputRef = useRef<HTMLInputElement>(null);
  const monthlyDaysInputRef = useRef<HTMLInputElement>(null);
  const annualPriceInputRef = useRef<HTMLInputElement>(null);
  const annualDaysInputRef = useRef<HTMLInputElement>(null);
  const currencyInputRef = useRef<HTMLInputElement>(null);
  const collectionPaymentUrlRef = useRef<HTMLInputElement>(null);
  const collectionAccountRef = useRef<HTMLInputElement>(null);
  const collectionRecipientRef = useRef<HTMLInputElement>(null);
  const collectionInstructionsRef = useRef<HTMLTextAreaElement>(null);
  const latestVersionRef = useRef<HTMLInputElement>(null);
  const minSupportedVersionRef = useRef<HTMLInputElement>(null);
  const androidUpdateUrlRef = useRef<HTMLInputElement>(null);
  const releaseNotesArRef = useRef<HTMLTextAreaElement>(null);
  const releaseNotesEnRef = useRef<HTMLTextAreaElement>(null);
  const criticalReasonArRef = useRef<HTMLTextAreaElement>(null);
  const criticalReasonEnRef = useRef<HTMLTextAreaElement>(null);
  const userSearchInputRef = useRef<HTMLInputElement>(null);
  const moderationReasonRef = useRef<HTMLTextAreaElement>(null);
  const notifyTitleRef = useRef<HTMLInputElement>(null);
  const notifyBodyRef = useRef<HTMLTextAreaElement>(null);
  const contactInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const flagMsgArRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const flagMsgEnRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const announcementTextArRef = useRef<HTMLTextAreaElement>(null);
  const announcementTextEnRef = useRef<HTMLTextAreaElement>(null);
  const announcementLinkUrlRef = useRef<HTMLInputElement>(null);
  const announcementLinkLabelArRef = useRef<HTMLInputElement>(null);
  const announcementLinkLabelEnRef = useRef<HTMLInputElement>(null);
  const marketplaceNoticeArRef = useRef<HTMLTextAreaElement>(null);
  const marketplaceNoticeEnRef = useRef<HTMLTextAreaElement>(null);
  const helpCenterUrlRef = useRef<HTMLInputElement>(null);
  const communityUrlRef = useRef<HTMLInputElement>(null);
  const limitMaxListingsRef = useRef<HTMLInputElement>(null);
  const limitMaxCommentsRef = useRef<HTMLInputElement>(null);
  const limitMaxGroupMembersRef = useRef<HTMLInputElement>(null);
  const limitMaxAttachmentMbRef = useRef<HTMLInputElement>(null);
  const quotaOverrideValueRef = useRef<HTMLInputElement>(null);
  const quotaUsedValueRef = useRef<HTMLInputElement>(null);
  const quotaCreditsValueRef = useRef<HTMLInputElement>(null);

  const prevSubRef = useRef(subscriptionSettings);
  useEffect(() => {
    const prev = prevSubRef.current;
    prevSubRef.current = subscriptionSettings;
    setSettingsDraft((draft) => ({
      ...draft,
      ...(prev.subscriptions_enabled !== subscriptionSettings.subscriptions_enabled
        ? { subscriptions_enabled: subscriptionSettings.subscriptions_enabled }
        : {}),
      auto_unlock_enabled: false,
      ...(prev.free_listings_enabled !== subscriptionSettings.free_listings_enabled
        ? { free_listings_enabled: subscriptionSettings.free_listings_enabled }
        : {}),
      ...(prev.free_listings_limit !== subscriptionSettings.free_listings_limit
        ? { free_listings_limit: subscriptionSettings.free_listings_limit }
        : {}),
      ...(prev.paid_listing_duration_unit !== subscriptionSettings.paid_listing_duration_unit
        ? { paid_listing_duration_unit: subscriptionSettings.paid_listing_duration_unit }
        : {}),
      ...(prev.currency !== subscriptionSettings.currency &&
      document.activeElement !== currencyInputRef.current
        ? { currency: subscriptionSettings.currency }
        : {}),
      ...(prev.monthly_price !== subscriptionSettings.monthly_price
        ? { monthly_price: subscriptionSettings.monthly_price }
        : {}),
      ...(prev.monthly_duration_days !== subscriptionSettings.monthly_duration_days
        ? { monthly_duration_days: subscriptionSettings.monthly_duration_days }
        : {}),
      ...(prev.annual_price !== subscriptionSettings.annual_price
        ? { annual_price: subscriptionSettings.annual_price }
        : {}),
      ...(prev.annual_duration_days !== subscriptionSettings.annual_duration_days
        ? { annual_duration_days: subscriptionSettings.annual_duration_days }
        : {}),
      ...(prev.collection_mode !== subscriptionSettings.collection_mode
        ? { collection_mode: subscriptionSettings.collection_mode }
        : {}),
      ...(prev.collection_payment_url !== subscriptionSettings.collection_payment_url &&
      document.activeElement !== collectionPaymentUrlRef.current
        ? { collection_payment_url: subscriptionSettings.collection_payment_url }
        : {}),
      ...(prev.collection_account !== subscriptionSettings.collection_account &&
      document.activeElement !== collectionAccountRef.current
        ? { collection_account: subscriptionSettings.collection_account }
        : {}),
      ...(prev.collection_recipient !== subscriptionSettings.collection_recipient &&
      document.activeElement !== collectionRecipientRef.current
        ? { collection_recipient: subscriptionSettings.collection_recipient }
        : {}),
      ...(prev.collection_instructions !== subscriptionSettings.collection_instructions &&
      document.activeElement !== collectionInstructionsRef.current
        ? { collection_instructions: subscriptionSettings.collection_instructions }
        : {}),
      ...(JSON.stringify(prev.allowed_payment_methods) !==
      JSON.stringify(subscriptionSettings.allowed_payment_methods)
        ? { allowed_payment_methods: subscriptionSettings.allowed_payment_methods }
        : {}),
    }));
    if (
      prev.free_listings_limit !== subscriptionSettings.free_listings_limit &&
      document.activeElement !== freeListingsLimitInputRef.current
    ) {
      setFreeListingsLimitInput(String(subscriptionSettings.free_listings_limit ?? 1));
    }
    if (
      prev.monthly_price !== subscriptionSettings.monthly_price &&
      document.activeElement !== monthlyPriceInputRef.current
    ) {
      setMonthlyPriceInput(String(subscriptionSettings.monthly_price));
    }
    if (
      prev.monthly_duration_days !== subscriptionSettings.monthly_duration_days &&
      document.activeElement !== monthlyDaysInputRef.current
    ) {
      setMonthlyDaysInput(String(subscriptionSettings.monthly_duration_days));
    }
    if (
      prev.annual_price !== subscriptionSettings.annual_price &&
      document.activeElement !== annualPriceInputRef.current
    ) {
      setAnnualPriceInput(String(subscriptionSettings.annual_price));
    }
    if (
      prev.annual_duration_days !== subscriptionSettings.annual_duration_days &&
      document.activeElement !== annualDaysInputRef.current
    ) {
      setAnnualDaysInput(String(subscriptionSettings.annual_duration_days));
    }
  }, [subscriptionSettings]);

  const prevReleaseRef = useRef(appReleaseConfig);
  useEffect(() => {
    const prev = prevReleaseRef.current;
    prevReleaseRef.current = appReleaseConfig;
    setReleaseDraft((draft) => ({
      ...draft,
      ...(prev.latest_version !== appReleaseConfig.latest_version &&
      document.activeElement !== latestVersionRef.current
        ? { latest_version: appReleaseConfig.latest_version }
        : {}),
      ...(prev.min_supported_version !== appReleaseConfig.min_supported_version &&
      document.activeElement !== minSupportedVersionRef.current
        ? { min_supported_version: appReleaseConfig.min_supported_version }
        : {}),
      ...(prev.force_update !== appReleaseConfig.force_update
        ? { force_update: appReleaseConfig.force_update }
        : {}),
      ...(prev.web_reload_recommended !== appReleaseConfig.web_reload_recommended
        ? { web_reload_recommended: appReleaseConfig.web_reload_recommended }
        : {}),
      ...(prev.android_update_url !== appReleaseConfig.android_update_url &&
      document.activeElement !== androidUpdateUrlRef.current
        ? { android_update_url: appReleaseConfig.android_update_url }
        : {}),
      ...(prev.release_notes_ar !== appReleaseConfig.release_notes_ar &&
      document.activeElement !== releaseNotesArRef.current
        ? { release_notes_ar: appReleaseConfig.release_notes_ar }
        : {}),
      ...(prev.release_notes_en !== appReleaseConfig.release_notes_en &&
      document.activeElement !== releaseNotesEnRef.current
        ? { release_notes_en: appReleaseConfig.release_notes_en }
        : {}),
      ...(prev.critical_reason_ar !== appReleaseConfig.critical_reason_ar &&
      document.activeElement !== criticalReasonArRef.current
        ? { critical_reason_ar: appReleaseConfig.critical_reason_ar || '' }
        : {}),
      ...(prev.critical_reason_en !== appReleaseConfig.critical_reason_en &&
      document.activeElement !== criticalReasonEnRef.current
        ? { critical_reason_en: appReleaseConfig.critical_reason_en || '' }
        : {}),
      updated_at: appReleaseConfig.updated_at,
    }));
  }, [appReleaseConfig]);

  const prevContactRef = useRef(contactLinksConfig);
  useEffect(() => {
    const prev = prevContactRef.current;
    prevContactRef.current = contactLinksConfig;
    setContactDraft((draft) => ({
      ...draft,
      ...(prev.facebook_url !== contactLinksConfig.facebook_url &&
      document.activeElement !== contactInputRefs.current.facebook_url
        ? { facebook_url: contactLinksConfig.facebook_url }
        : {}),
      ...(prev.instagram_url !== contactLinksConfig.instagram_url &&
      document.activeElement !== contactInputRefs.current.instagram_url
        ? { instagram_url: contactLinksConfig.instagram_url }
        : {}),
      ...(prev.x_url !== contactLinksConfig.x_url &&
      document.activeElement !== contactInputRefs.current.x_url
        ? { x_url: contactLinksConfig.x_url }
        : {}),
      ...(prev.youtube_url !== contactLinksConfig.youtube_url &&
      document.activeElement !== contactInputRefs.current.youtube_url
        ? { youtube_url: contactLinksConfig.youtube_url }
        : {}),
      ...(prev.tiktok_url !== contactLinksConfig.tiktok_url &&
      document.activeElement !== contactInputRefs.current.tiktok_url
        ? { tiktok_url: contactLinksConfig.tiktok_url }
        : {}),
      ...(prev.linkedin_url !== contactLinksConfig.linkedin_url &&
      document.activeElement !== contactInputRefs.current.linkedin_url
        ? { linkedin_url: contactLinksConfig.linkedin_url }
        : {}),
      ...(prev.telegram_url !== contactLinksConfig.telegram_url &&
      document.activeElement !== contactInputRefs.current.telegram_url
        ? { telegram_url: contactLinksConfig.telegram_url }
        : {}),
      ...(prev.whatsapp_url !== contactLinksConfig.whatsapp_url &&
      document.activeElement !== contactInputRefs.current.whatsapp_url
        ? { whatsapp_url: contactLinksConfig.whatsapp_url }
        : {}),
      ...(prev.support_email !== contactLinksConfig.support_email &&
      document.activeElement !== contactInputRefs.current.support_email
        ? { support_email: contactLinksConfig.support_email }
        : {}),
      updated_at: contactLinksConfig.updated_at,
    }));
  }, [contactLinksConfig]);

  const prevFlagsRef = useRef(safeFlagsConfig);
  useEffect(() => {
    const prev = prevFlagsRef.current;
    prevFlagsRef.current = safeFlagsConfig;
    setFlagsDraft((draft) => {
      const nextFlags = { ...draft.flags };
      let changed = false;
      for (const desc of FEATURE_FLAG_DESCRIPTORS) {
        const key = desc.key;
        const prevRule = prev.flags[key];
        const liveRule = safeFlagsConfig.flags[key];
        const curDraft = draft.flags[key] ?? liveRule;
        const msgArFocused = document.activeElement === flagMsgArRefs.current[key];
        const msgEnFocused = document.activeElement === flagMsgEnRefs.current[key];
        const nextRule: FeatureFlagRule = {
          ...curDraft,
          ...(prevRule.enabled !== liveRule.enabled ? { enabled: liveRule.enabled } : {}),
          ...(prevRule.rollout_percentage !== liveRule.rollout_percentage
            ? { rollout_percentage: liveRule.rollout_percentage }
            : {}),
          ...((prevRule.disabled_message_ar || '') !== (liveRule.disabled_message_ar || '') &&
          !msgArFocused
            ? { disabled_message_ar: liveRule.disabled_message_ar || '' }
            : {}),
          ...((prevRule.disabled_message_en || '') !== (liveRule.disabled_message_en || '') &&
          !msgEnFocused
            ? { disabled_message_en: liveRule.disabled_message_en || '' }
            : {}),
        };
        if (JSON.stringify(nextRule) !== JSON.stringify(curDraft)) {
          nextFlags[key] = nextRule;
          changed = true;
        }
      }
      if (!changed && draft.updated_at === safeFlagsConfig.updated_at) {
        return draft;
      }
      return {
        ...draft,
        flags: nextFlags,
        updated_by: safeFlagsConfig.updated_by,
        updated_at: safeFlagsConfig.updated_at,
      };
    });
  }, [safeFlagsConfig]);

  const prevVarsRef = useRef(safeVarsConfig);
  useEffect(() => {
    const prev = prevVarsRef.current;
    prevVarsRef.current = safeVarsConfig;
    setVarsDraft((draft) => ({
      ...draft,
      ...(prev.announcement_enabled !== safeVarsConfig.announcement_enabled
        ? { announcement_enabled: safeVarsConfig.announcement_enabled }
        : {}),
      ...(prev.announcement_tone !== safeVarsConfig.announcement_tone
        ? { announcement_tone: safeVarsConfig.announcement_tone }
        : {}),
      ...(prev.announcement_text_ar !== safeVarsConfig.announcement_text_ar &&
      document.activeElement !== announcementTextArRef.current
        ? { announcement_text_ar: safeVarsConfig.announcement_text_ar }
        : {}),
      ...(prev.announcement_text_en !== safeVarsConfig.announcement_text_en &&
      document.activeElement !== announcementTextEnRef.current
        ? { announcement_text_en: safeVarsConfig.announcement_text_en }
        : {}),
      ...(prev.announcement_link_url !== safeVarsConfig.announcement_link_url &&
      document.activeElement !== announcementLinkUrlRef.current
        ? { announcement_link_url: safeVarsConfig.announcement_link_url }
        : {}),
      ...(prev.announcement_link_label_ar !== safeVarsConfig.announcement_link_label_ar &&
      document.activeElement !== announcementLinkLabelArRef.current
        ? { announcement_link_label_ar: safeVarsConfig.announcement_link_label_ar }
        : {}),
      ...(prev.announcement_link_label_en !== safeVarsConfig.announcement_link_label_en &&
      document.activeElement !== announcementLinkLabelEnRef.current
        ? { announcement_link_label_en: safeVarsConfig.announcement_link_label_en }
        : {}),
      ...(prev.marketplace_notice_ar !== safeVarsConfig.marketplace_notice_ar &&
      document.activeElement !== marketplaceNoticeArRef.current
        ? { marketplace_notice_ar: safeVarsConfig.marketplace_notice_ar }
        : {}),
      ...(prev.marketplace_notice_en !== safeVarsConfig.marketplace_notice_en &&
      document.activeElement !== marketplaceNoticeEnRef.current
        ? { marketplace_notice_en: safeVarsConfig.marketplace_notice_en }
        : {}),
      ...(prev.help_center_url !== safeVarsConfig.help_center_url &&
      document.activeElement !== helpCenterUrlRef.current
        ? { help_center_url: safeVarsConfig.help_center_url }
        : {}),
      ...(prev.community_url !== safeVarsConfig.community_url &&
      document.activeElement !== communityUrlRef.current
        ? { community_url: safeVarsConfig.community_url }
        : {}),
      max_active_listings_per_user: safeVarsConfig.max_active_listings_per_user,
      max_listing_price: safeVarsConfig.max_listing_price,
      max_comments_per_listing: safeVarsConfig.max_comments_per_listing,
      max_group_members: safeVarsConfig.max_group_members,
      max_attachment_mb: safeVarsConfig.max_attachment_mb,
      updated_by: safeVarsConfig.updated_by,
      updated_at: safeVarsConfig.updated_at,
    }));

    setLimitInputsDraft((prevInputs) => ({
      ...prevInputs,
      ...(prev.max_active_listings_per_user !== safeVarsConfig.max_active_listings_per_user &&
      document.activeElement !== limitMaxListingsRef.current
        ? { max_active_listings_per_user: String(safeVarsConfig.max_active_listings_per_user) }
        : {}),
      ...(prev.max_comments_per_listing !== safeVarsConfig.max_comments_per_listing &&
      document.activeElement !== limitMaxCommentsRef.current
        ? { max_comments_per_listing: String(safeVarsConfig.max_comments_per_listing) }
        : {}),
      ...(prev.max_group_members !== safeVarsConfig.max_group_members &&
      document.activeElement !== limitMaxGroupMembersRef.current
        ? { max_group_members: String(safeVarsConfig.max_group_members) }
        : {}),
      ...(prev.max_attachment_mb !== safeVarsConfig.max_attachment_mb &&
      document.activeElement !== limitMaxAttachmentMbRef.current
        ? { max_attachment_mb: String(safeVarsConfig.max_attachment_mb) }
        : {}),
    }));
  }, [safeVarsConfig]);

  if (!isSuperAdmin || !isEmailVerified) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">{t('adminTitle')}</h2>
          <p className="text-xs text-slate-500">{t('admRestrictedAccountMsg')}</p>
        </div>
      </div>
    );
  }

  const pendingSubs = subscriptions.filter((s) => s.status === 'pending_approval');
  const activeProviders = users.filter((u) => u.subscription_status === 'active').length;
  const adminUid = firebaseUser?.uid || profile?.uid || '';

  const handleInspectUser = async (u: UserProfile) => {
    if (busyId !== null) return;
    setBusyId(u.uid);
    try {
      const info = await adminFetchUserPrivateInfo(u.uid);
      setInspectedUser({ user: u, privateInfo: info });
    } finally {
      setBusyId(null);
    }
  };

  const toggleAllowedMethod = (method: PaymentMethod) => {
    setSettingsDraft((prev) => {
      const exists = prev.allowed_payment_methods.includes(method);
      const next = exists
        ? prev.allowed_payment_methods.filter((m) => m !== method)
        : [...prev.allowed_payment_methods, method];
      return {
        ...prev,
        allowed_payment_methods: next.length > 0 ? next : prev.allowed_payment_methods,
      };
    });
  };

  const setSettingErrorMsg = (key: string, msg: string) => {
    setSettingFeedback((prev) => ({
      ...prev,
      [key]: { kind: 'err', msg },
    }));
  };

  const setSettingSavedMsg = (key: string) => {
    setSettingFeedback((prev) => ({
      ...prev,
      [key]: { kind: 'ok', msg: t('admSavedNotice') },
    }));
    window.setTimeout(() => {
      setSettingFeedback((prev) => {
        if (prev[key]?.kind !== 'ok') return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 3500);
  };

  const saveSubSetting = async (key: string, patch: Partial<SubscriptionSettings>) => {
    if (savingSettingKey !== null) return;
    setSavingSettingKey(key);
    setSettingFeedback((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    try {
      const saved = await saveSubscriptionSettingPatch(adminUid, subscriptionSettings, patch);
      setSettingsDraft((prev) => ({ ...prev, ...patch, ...saved }));
      setSettingSavedMsg(key);
    } catch (err) {
      setSettingErrorMsg(key, formatFirestoreUiError(err, lang));
    } finally {
      setSavingSettingKey(null);
    }
  };

  const saveReleaseSetting = async (key: string, patch: Partial<AppReleaseConfig>) => {
    if (savingSettingKey !== null) return;
    setSavingSettingKey(key);
    setSettingFeedback((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    try {
      const saved = await saveAppReleaseConfigPatch(adminUid, appReleaseConfig, patch);
      setReleaseDraft((prev) => ({ ...prev, ...patch, ...saved }));
      setSettingSavedMsg(key);
    } catch (err) {
      setSettingErrorMsg(key, formatFirestoreUiError(err, lang));
    } finally {
      setSavingSettingKey(null);
    }
  };

  const saveContactLinkSetting = async (
    key: string,
    patch: Partial<Omit<ContactLinksConfig, 'updated_by' | 'updated_at'>>
  ) => {
    if (savingSettingKey !== null) return;
    setSavingSettingKey(key);
    setSettingFeedback((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    try {
      const saved = await saveContactLinksPatch(adminUid, contactLinksConfig, patch);
      setContactDraft((prev) => ({ ...prev, ...saved }));
      setSettingSavedMsg(key);
    } catch (err) {
      setSettingErrorMsg(key, formatFirestoreUiError(err, lang));
    } finally {
      setSavingSettingKey(null);
    }
  };

  const saveFeatureFlagSetting = async (
    feedbackKey: string,
    flagKey: FeatureFlagKey,
    patch: Partial<FeatureFlagRule>
  ) => {
    if (savingSettingKey !== null) return;
    setSavingSettingKey(feedbackKey);
    setSettingFeedback((prev) => {
      const next = { ...prev };
      delete next[feedbackKey];
      return next;
    });
    try {
      const saved = await saveFeatureFlagPatch(adminUid, safeFlagsConfig, flagKey, patch);
      setFlagsDraft(saved);
      setSettingSavedMsg(feedbackKey);
    } catch (err) {
      setSettingErrorMsg(feedbackKey, formatFirestoreUiError(err, lang));
    } finally {
      setSavingSettingKey(null);
    }
  };

  const saveRemoteVarsSetting = async (
    feedbackKey: string,
    patch: Partial<RemoteVariablesConfig>
  ) => {
    if (savingSettingKey !== null) return;
    setSavingSettingKey(feedbackKey);
    setSettingFeedback((prev) => {
      const next = { ...prev };
      delete next[feedbackKey];
      return next;
    });
    try {
      const saved = await saveRemoteVariablesPatch(adminUid, safeVarsConfig, patch);
      setVarsDraft(saved);
      setLimitInputsDraft({
        max_active_listings_per_user: String(saved.max_active_listings_per_user),
        max_comments_per_listing: String(saved.max_comments_per_listing),
        max_group_members: String(saved.max_group_members),
        max_attachment_mb: String(saved.max_attachment_mb),
      });
      setSettingSavedMsg(feedbackKey);
    } catch (err) {
      setSettingErrorMsg(feedbackKey, formatFirestoreUiError(err, lang));
    } finally {
      setSavingSettingKey(null);
    }
  };

  const renderSettingFeedback = (key: string) => {
    const fb = settingFeedback[key];
    if (!fb) return null;
    if (fb.kind === 'ok') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span dir="auto">{fb.msg}</span>
        </span>
      );
    }
    return <p dir="auto" className="text-[11px] font-medium text-red-600">{fb.msg}</p>;
  };

  const renderSaveButton = (
    key: string,
    onClick: () => void,
    isDirty = false,
    label?: string
  ) => (
    <button
      type="button"
      disabled={savingSettingKey !== null}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 shrink-0 ${
        isDirty
          ? 'bg-teal-700 hover:bg-teal-800 text-white shadow-xs'
          : 'bg-slate-900 hover:bg-slate-800 text-white'
      }`}
    >
      <Save className="w-3.5 h-3.5 shrink-0" />
      <span>
        {savingSettingKey === key ? t('admSavingBtn') : label || t('admSaveBtn')}
      </span>
    </button>
  );

  const handleOpenQuotaModal = (u: UserProfile) => {
    const hasCustom =
      u.free_listings_override !== undefined && u.free_listings_override >= 0;
    setQuotaModalUser(u);
    setQuotaOverrideMode(hasCustom ? 'custom' : 'global');
    setQuotaOverrideValue(
      hasCustom
        ? String(u.free_listings_override)
        : String(subscriptionSettings.free_listings_limit ?? 1)
    );
    setQuotaUsedValue(String(Math.max(0, u.free_listings_used ?? 0)));
    setQuotaCreditsValue(String(Math.max(0, u.listing_credits ?? 0)));
    setQuotaReason('');
    setQuotaError('');
  };

  const handleSaveUserQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quotaSaving || !quotaModalUser) return;
    const rawOverride = flushFieldValue(quotaOverrideValueRef, quotaOverrideValue).trim();
    const rawUsed = flushFieldValue(quotaUsedValueRef, quotaUsedValue).trim();
    const rawCredits = flushFieldValue(quotaCreditsValueRef, quotaCreditsValue).trim();
    const rawReason = flushFieldValue(quotaReasonRef, quotaReason);
    if (rawReason !== quotaReason) setQuotaReason(rawReason);
    const reasonCheck = validateAdminActionReason(rawReason);
    if (!reasonCheck.valid) {
      setQuotaError(formatUserRecoveryError(reasonCheck, lang) || t('admSaveErrReasonReq'));
      return;
    }

    setQuotaError('');
    setQuotaSaving(true);
    try {
      const overrideVal =
        quotaOverrideMode === 'global'
          ? -1
          : Math.max(0, Math.min(1000, Math.round(Number(rawOverride) || 0)));
      const usedVal = Math.max(0, Math.min(10000, Math.round(Number(rawUsed) || 0)));
      const creditsVal = Math.max(0, Math.min(1000, Math.round(Number(rawCredits) || 0)));
      await adminUpdateUserQuota(
        quotaModalUser.uid,
        {
          free_listings_override: overrideVal,
          free_listings_used: usedVal,
          listing_credits: creditsVal,
        },
        reasonCheck.cleanReason,
        adminUid
      );
      setQuotaModalUser(null);
    } catch (err) {
      setQuotaError(formatFirestoreUiError(err, lang));
    } finally {
      setQuotaSaving(false);
    }
  };

  const [downloadingFullBackup, setDownloadingFullBackup] = useState(false);
  const [backupDownloadFeedback, setBackupDownloadFeedback] = useState<{
    kind: 'ok' | 'err';
    msg: string;
    fallbackUrl?: string;
    fileName?: string;
  } | null>(null);

  const filteredUsers = useMemo(() => {
    const q = userSearchQuery.trim().toLowerCase();
    const matched = users.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userStatusFilter === 'deleted') {
        if (!u.is_deleted) return false;
      } else if (userStatusFilter !== 'all') {
        const evalStatus = evaluateAccountRestriction(u).status;
        if (evalStatus !== userStatusFilter) return false;
      }
      if (!q) return true;
      const qHandle = q.replace(/^@+/, '');
      return (
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(qHandle) ||
        (u.usernameNormalized || '').toLowerCase().includes(qHandle) ||
        (u.uid || '').toLowerCase().includes(q) ||
        (u.city || '').toLowerCase().includes(q) ||
        (u.country || '').toLowerCase().includes(q)
      );
    });
    return sortUsersForAdmin(matched);
  }, [users, userSearchQuery, userRoleFilter, userStatusFilter]);

  const handleRunUsersSync = async (useExplicitUid: boolean) => {
    const rawTargetUid = useExplicitUid
      ? flushFieldValue(syncUidInputRef, syncUidInput).trim()
      : '';
    if (useExplicitUid && !rawTargetUid) {
      setSyncUsersFeedback({
        kind: 'err',
        msg: t('admUidRequiredSyncErr'),
      });
      return;
    }

    setSyncingUsers(true);
    setSyncUsersFeedback(null);
    try {
      const res = await adminSyncAndAuditUsers({
        targetUid: rawTargetUid || undefined,
      });
      onUsersSynced?.(res.freshUsers);
      if (rawTargetUid) {
        setSyncUidInput('');
      }

      const parts: string[] = [
        t('admSyncRefreshedCount', { count: res.serverTotalCount }),
      ];

      if (res.createdMissingUids.length > 0) {
        parts.push(t('admSyncCreatedMissing', { count: res.createdMissingUids.length }));
      }
      if (res.repairedLegacyUids.length > 0) {
        parts.push(t('admSyncRepairedLegacy', { count: res.repairedLegacyUids.length }));
      }
      if (res.targetUid) {
        if (res.targetUidStatus === 'created') {
          parts.push(t('admSyncTargetCreated', { uid: res.targetUid }));
        } else if (res.targetUidStatus === 'repaired') {
          parts.push(t('admSyncTargetRepaired', { uid: res.targetUid }));
        } else {
          parts.push(t('admSyncTargetExists', { uid: res.targetUid }));
        }
      }

      setSyncUsersFeedback({
        kind: 'ok',
        msg: parts.join(' · '),
      });
    } catch (err) {
      setSyncUsersFeedback({
        kind: 'err',
        msg: formatFirestoreUiError(err, lang),
      });
    } finally {
      setSyncingUsers(false);
    }
  };

  const openAuditModal = (target: AuditedModalTarget) => {
    setAuditModalTarget(target);
    setAuditModalReason('');
    setAuditModalError('');
    if (target.kind === 'chat_party') {
      setAuditModalPartyRole('student');
      setAuditModalPartyAction(target.chat.student_hidden ? 'recover' : 'hide');
    } else if (target.kind === 'enrollment_party') {
      setAuditModalPartyRole('student');
      setAuditModalPartyAction(
        target.enrollment.is_deleted || target.enrollment.student_hidden ? 'recover' : 'hide'
      );
    }
  };

  const auditPreviewMeta = useMemo(() => {
    if (!auditModalTarget) return null;
    if (auditModalTarget.kind === 'user_archive') {
      const enabledScopes: string[] = [];
      if (savedSoftDeleteDefaults.softDeleteOwnedSubscriptions) {
        enabledScopes.push(t('admFlagScopeSubs'));
      }
      if (savedSoftDeleteDefaults.softDeleteOwnedListings) {
        enabledScopes.push(t('admFlagScopeListings'));
      }
      if (savedSoftDeleteDefaults.softDeleteOwnedGroups) {
        enabledScopes.push(t('admFlagScopeGroups'));
      }
      if (savedSoftDeleteDefaults.softDeleteOwnedRooms) {
        enabledScopes.push(t('admFlagScopeRooms'));
      }
      if (savedSoftDeleteDefaults.hideSharedChatsForUser) {
        enabledScopes.push(t('admFlagScopeHideChats'));
      }
      if (savedSoftDeleteDefaults.hideSharedEnrollmentsForUser) {
        enabledScopes.push(t('admFlagScopeHideEnrollments'));
      }
      const scopeText =
        enabledScopes.length > 0
          ? t('admAuditScopeList', { list: enabledScopes.join(', ') })
          : t('admAuditScopeAccountOnly');
      return {
        targetUid: auditModalTarget.user.uid,
        docId: auditModalTarget.user.uid,
        summary: t('admAuditPreviewUserArchive', {
          status: getLocalizedStatusLabel(auditModalTarget.user.account_status || 'active', lang),
          scope: scopeText,
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'user_recover') {
      return {
        targetUid: auditModalTarget.user.uid,
        docId: auditModalTarget.user.uid,
        summary: t('admAuditPreviewUserRecover'),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'user_role') {
      return {
        targetUid: auditModalTarget.user.uid,
        docId: auditModalTarget.user.uid,
        summary: t('admAuditPreviewUserRole', {
          before: getLocalizedRoleLabel(auditModalTarget.user.role, lang),
          after: getLocalizedRoleLabel(auditModalTarget.nextRole, lang),
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'user_verify') {
      return {
        targetUid: auditModalTarget.user.uid,
        docId: auditModalTarget.user.uid,
        summary: t('admAuditPreviewUserVerify', {
          before: auditModalTarget.user.is_verified
            ? t('admAuditVerifiedLabel')
            : t('admAuditUnverifiedLabel'),
          after: auditModalTarget.nextVerified
            ? t('admAuditVerifiedLabel')
            : t('admAuditUnverifiedLabel'),
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'user_quota_reset') {
      return {
        targetUid: auditModalTarget.user.uid,
        docId: auditModalTarget.user.uid,
        summary: t('admAuditPreviewQuotaReset', {
          used: auditModalTarget.user.free_listings_used ?? 0,
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'sub_approve') {
      const owner = users.find((u) => u.uid === auditModalTarget.subscription.user_id) || null;
      const guard = validateSubscriptionApprovalGuard(auditModalTarget.subscription, owner);
      return {
        targetUid: auditModalTarget.subscription.user_id,
        docId: auditModalTarget.subscription.id,
        summary: t('admAuditPreviewSubApprove', {
          plan: getLocalizedPlanLabel(auditModalTarget.subscription.plan_type, lang),
          status: getLocalizedStatusLabel(auditModalTarget.subscription.status, lang),
        }),
        blockedMsg: guard.allowed
          ? ''
          : formatUserRecoveryError(guard, lang) || t('admAuditPreviewSubApproveBlocked'),
      };
    }
    if (auditModalTarget.kind === 'sub_reject') {
      return {
        targetUid: auditModalTarget.subscription.user_id,
        docId: auditModalTarget.subscription.id,
        summary: t('admAuditPreviewSubReject', {
          status: getLocalizedStatusLabel(auditModalTarget.subscription.status, lang),
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'sub_expire') {
      return {
        targetUid: auditModalTarget.subscription.user_id,
        docId: auditModalTarget.subscription.id,
        summary: t('admAuditPreviewSubExpire', {
          status: getLocalizedStatusLabel(auditModalTarget.subscription.status, lang),
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'sub_soft_delete') {
      return {
        targetUid: auditModalTarget.subscription.user_id,
        docId: auditModalTarget.subscription.id,
        summary: t('admAuditPreviewSubSoftDel', {
          status: getLocalizedStatusLabel(auditModalTarget.subscription.status, lang),
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'sub_recover') {
      const safeSub = resolveSafeSubscriptionRecovery(auditModalTarget.subscription);
      return {
        targetUid: auditModalTarget.subscription.user_id,
        docId: auditModalTarget.subscription.id,
        summary: t('admAuditPreviewSubRecover', {
          status: getLocalizedStatusLabel(safeSub.restoredStatus, lang),
          safeguard: safeSub.wasExpiredSafeguardTriggered
            ? t('admAuditPreviewSubRecoverSafeguard')
            : '',
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'listing_soft_delete') {
      return {
        targetUid: auditModalTarget.listing.creator_id,
        docId: auditModalTarget.listing.id,
        summary: t('admAuditPreviewLstSoftDel', {
          status: getLocalizedStatusLabel(auditModalTarget.listing.status, lang),
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'listing_recover') {
      const owner = users.find((u) => u.uid === auditModalTarget.listing.creator_id) || null;
      const safeListing = resolveSafeListingRecovery(auditModalTarget.listing, owner);
      return {
        targetUid: auditModalTarget.listing.creator_id,
        docId: auditModalTarget.listing.id,
        summary: t('admAuditPreviewLstRecover', {
          status: getLocalizedStatusLabel(safeListing.restoredStatus, lang),
          safeguard: safeListing.blockedAutoActivate
            ? t('admAuditPreviewLstRecoverSafeguard', { reason: safeListing.reasonCode })
            : '',
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'listing_duration') {
      return {
        targetUid: auditModalTarget.listing.creator_id,
        docId: auditModalTarget.listing.id,
        summary: t('admAuditPreviewLstDuration', {
          before: getLocalizedListingTierLabel(auditModalTarget.listing.listing_tier || 'none', lang),
          after: getLocalizedListingTierLabel(auditModalTarget.tier, lang),
          days: auditModalTarget.durationDays || 0,
        }),
        blockedMsg: '',
      };
    }
    if (auditModalTarget.kind === 'listing_status') {
      const owner = users.find((u) => u.uid === auditModalTarget.listing.creator_id) || null;
      const check = validateListingStatusTransition({
        listing: auditModalTarget.listing,
        nextStatus: auditModalTarget.nextStatus,
        ownerProfile: owner,
        isAdminActor: true,
      });
      return {
        targetUid: auditModalTarget.listing.creator_id,
        docId: auditModalTarget.listing.id,
        summary: t('admAuditPreviewLstStatus', {
          before: getLocalizedStatusLabel(auditModalTarget.listing.status, lang),
          after: getLocalizedStatusLabel(auditModalTarget.nextStatus, lang),
        }),
        blockedMsg: check.allowed
          ? ''
          : formatUserRecoveryError(check, lang) || t('admAuditPreviewLstStatusBlocked'),
      };
    }
    if (auditModalTarget.kind === 'chat_party') {
      return {
        targetUid:
          auditModalPartyRole === 'student'
            ? auditModalTarget.chat.student_id
            : auditModalTarget.chat.provider_id,
        docId: auditModalTarget.chat.id,
        summary: t('admAuditPreviewPartyAction', {
          action:
            auditModalPartyAction === 'hide'
              ? t('admAuditPartyActionHide')
              : t('admAuditPartyActionRecover'),
          role:
            auditModalPartyRole === 'student'
              ? t('admRoleStudentLabel')
              : t('admRoleProviderLabel'),
        }),
        blockedMsg: '',
      };
    }
    return {
      targetUid:
        auditModalPartyRole === 'student'
          ? auditModalTarget.enrollment.student_id
          : auditModalTarget.enrollment.provider_id,
      docId: auditModalTarget.enrollment.id,
      summary: t('admAuditPreviewPartyAction', {
        action:
          auditModalPartyAction === 'hide'
            ? t('admAuditPartyActionHide')
            : t('admAuditPartyActionRecover'),
        role:
          auditModalPartyRole === 'student'
            ? t('admRoleStudentLabel')
            : t('admRoleProviderLabel'),
      }),
      blockedMsg: '',
    };
  }, [auditModalTarget, auditModalPartyRole, auditModalPartyAction, lang, t, users, savedSoftDeleteDefaults]);

  const handleSubmitAuditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auditModalTarget || auditModalSaving) return;
    if (auditPreviewMeta?.blockedMsg) {
      setAuditModalError(auditPreviewMeta.blockedMsg);
      return;
    }
    const rawReason = flushFieldValue(auditModalReasonRef, auditModalReason);
    setAuditModalReason(rawReason);
    const check = validateAdminActionReason(rawReason);
    if (!check.valid) {
      setAuditModalError(formatUserRecoveryError(check, lang) || t('admSaveErrReasonReq'));
      return;
    }

    setAuditModalError('');
    setAuditModalSaving(true);
    try {
      if (auditModalTarget.kind === 'user_archive') {
        await adminSoftDeleteUser({
          adminUid,
          targetUser: auditModalTarget.user,
          reason: check.cleanReason,
          softDeleteOwnedSubscriptions: savedSoftDeleteDefaults.softDeleteOwnedSubscriptions,
          softDeleteOwnedListings: savedSoftDeleteDefaults.softDeleteOwnedListings,
          softDeleteOwnedGroups: savedSoftDeleteDefaults.softDeleteOwnedGroups,
          softDeleteOwnedRooms: savedSoftDeleteDefaults.softDeleteOwnedRooms,
          hideSharedChatsForUser: savedSoftDeleteDefaults.hideSharedChatsForUser,
          hideSharedEnrollmentsForUser: savedSoftDeleteDefaults.hideSharedEnrollmentsForUser,
        });
      } else if (auditModalTarget.kind === 'user_recover') {
        await adminRecoverUserAccount({
          adminUid,
          targetUser: auditModalTarget.user,
          reason: check.cleanReason,
        });
      } else if (auditModalTarget.kind === 'user_role') {
        await adminUpdateUserRole(
          auditModalTarget.user.uid,
          auditModalTarget.nextRole,
          check.cleanReason,
          adminUid
        );
      } else if (auditModalTarget.kind === 'user_verify') {
        await adminVerifyUser(
          auditModalTarget.user.uid,
          auditModalTarget.nextVerified,
          check.cleanReason,
          adminUid
        );
      } else if (auditModalTarget.kind === 'user_quota_reset') {
        await adminUpdateUserQuota(
          auditModalTarget.user.uid,
          { free_listings_used: 0 },
          check.cleanReason,
          adminUid
        );
      } else if (auditModalTarget.kind === 'sub_approve') {
        await adminApproveSubscription(
          auditModalTarget.subscription,
          adminUid,
          subscriptionSettings,
          check.cleanReason
        );
      } else if (auditModalTarget.kind === 'sub_reject') {
        await adminRejectSubscription(
          auditModalTarget.subscription,
          adminUid,
          check.cleanReason
        );
      } else if (auditModalTarget.kind === 'sub_expire') {
        await adminExpireSubscription(
          auditModalTarget.subscription,
          adminUid,
          check.cleanReason
        );
      } else if (auditModalTarget.kind === 'sub_soft_delete') {
        await adminSoftDeleteSubscription({
          adminUid,
          targetUid: auditModalTarget.subscription.user_id,
          subscription: auditModalTarget.subscription,
          reason: check.cleanReason,
        });
      } else if (auditModalTarget.kind === 'sub_recover') {
        await adminRecoverSubscription({
          adminUid,
          targetUid: auditModalTarget.subscription.user_id,
          subscription: auditModalTarget.subscription,
          reason: check.cleanReason,
        });
      } else if (auditModalTarget.kind === 'listing_soft_delete') {
        await adminSoftDeleteListing({
          adminUid,
          targetUid: auditModalTarget.listing.creator_id,
          listing: auditModalTarget.listing,
          reason: check.cleanReason,
        });
      } else if (auditModalTarget.kind === 'listing_recover') {
        await adminRecoverListing({
          adminUid,
          targetUid: auditModalTarget.listing.creator_id,
          listing: auditModalTarget.listing,
          reason: check.cleanReason,
        });
      } else if (auditModalTarget.kind === 'listing_duration') {
        await adminUpdateListingDuration(
          auditModalTarget.listing.id,
          auditModalTarget.tier,
          auditModalTarget.durationDays,
          check.cleanReason,
          adminUid
        );
      } else if (auditModalTarget.kind === 'listing_status') {
        await updateListingStatus(auditModalTarget.listing.id, auditModalTarget.nextStatus, {
          adminUid,
          reason: check.cleanReason,
        });
      } else if (auditModalTarget.kind === 'chat_party') {
        const targetPartyUid =
          auditModalPartyRole === 'student'
            ? auditModalTarget.chat.student_id
            : auditModalTarget.chat.provider_id;
        if (auditModalPartyAction === 'hide') {
          await adminSoftHideChatForParty({
            adminUid,
            chat: auditModalTarget.chat,
            targetUid: targetPartyUid,
            reason: check.cleanReason,
          });
        } else {
          await adminRecoverChatForParty({
            adminUid,
            chat: auditModalTarget.chat,
            targetUid: targetPartyUid,
            reason: check.cleanReason,
          });
        }
      } else if (auditModalTarget.kind === 'enrollment_party') {
        const targetPartyUid =
          auditModalPartyRole === 'student'
            ? auditModalTarget.enrollment.student_id
            : auditModalTarget.enrollment.provider_id;
        if (auditModalPartyAction === 'hide') {
          await adminSoftHideEnrollmentForParty({
            adminUid,
            enrollment: auditModalTarget.enrollment,
            targetUid: targetPartyUid,
            reason: check.cleanReason,
          });
        } else {
          await adminRecoverEnrollmentForUser({
            adminUid,
            enrollment: auditModalTarget.enrollment,
            targetUid: targetPartyUid,
            reason: check.cleanReason,
          });
        }
      }
      setAuditModalTarget(null);
    } catch (err) {
      setAuditModalError(formatFirestoreUiError(err, lang));
    } finally {
      setAuditModalSaving(false);
    }
  };

  const matchedNotificationUserIds = useMemo(() => {
    if (notifyAudience === 'single') {
      return notifyTargetUid ? [notifyTargetUid] : [];
    }
    if (notifyAudience === 'all') {
      return users.map((u) => u.uid);
    }
    if (notifyAudience === 'students') {
      return users.filter((u) => u.role === 'student').map((u) => u.uid);
    }
    if (notifyAudience === 'parents') {
      return users.filter((u) => u.role === 'parent').map((u) => u.uid);
    }
    if (notifyAudience === 'instructors') {
      return users.filter((u) => u.role === 'instructor').map((u) => u.uid);
    }
    if (notifyAudience === 'academies') {
      return users.filter((u) => u.role === 'academy').map((u) => u.uid);
    }
    return users.filter((u) => u.subscription_status === 'active').map((u) => u.uid);
  }, [users, notifyAudience, notifyTargetUid]);

  const handleOpenModerationModal = (u: UserProfile) => {
    const restriction = evaluateAccountRestriction(u);
    setModerationModalUser(u);
    setModerationStatus(restriction.status === 'active' ? 'suspended' : restriction.status);
    setModerationDuration('7d');
    setModerationReason(u.moderation_reason || '');
    setModerationHideListings(true);
    setModerationError('');
    void fetchUserModerationInfo(u.uid).then((info) => {
      if (info.moderation_reason) {
        setModerationReason((curr) => (curr ? curr : info.moderation_reason || ''));
      }
    });
  };

  const handleSaveModeration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (moderationSaving || !moderationModalUser) return;
    const rawReason = flushFieldValue(moderationReasonRef, moderationReason).trim();
    setModerationError('');
    setModerationSaving(true);
    try {
      const suspendedUntil =
        moderationStatus === 'suspended'
          ? getSuspensionEndDateFromPreset(moderationDuration)
          : null;
      await adminModerateUserAccount({
        adminUid,
        targetUser: moderationModalUser,
        status: moderationStatus,
        reason: rawReason,
        suspendedUntil,
        moderateActiveListings: moderationHideListings,
      });
      setModerationModalUser(null);
    } catch (err) {
      setModerationError(formatFirestoreUiError(err, lang));
    } finally {
      setModerationSaving(false);
    }
  };

  const handleOpenAccessModal = (u: UserProfile) => {
    setAccessModalUser(u);
    setAccessRole(u.role);
    setAccessVerified(u.is_verified);
    setAccessSubStatus(u.subscription_status);
    setAccessSubPlan(u.subscription_plan);
    setAccessCredits(String(Math.max(0, u.listing_credits ?? 0)));
    setAccessFreeOverride(String(u.free_listings_override ?? -1));
    setAccessReason('');
    setAccessError('');
  };

  const handleSaveAccessModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (accessSaving || !accessModalUser) return;
    const rawReason = flushFieldValue(accessReasonRef, accessReason);
    if (rawReason !== accessReason) setAccessReason(rawReason);
    const reasonCheck = validateAdminActionReason(rawReason);
    if (!reasonCheck.valid) {
      setAccessError(formatUserRecoveryError(reasonCheck, lang) || t('admSaveErrReasonReq'));
      return;
    }
    setAccessError('');
    setAccessSaving(true);
    try {
      await adminUpdateUserPlanAndPermissions({
        adminUid,
        targetUser: accessModalUser,
        role: accessRole,
        is_verified: accessVerified,
        subscription_status: accessSubStatus,
        subscription_plan: accessSubPlan,
        listing_credits: Math.max(0, Math.min(1000, Math.round(Number(accessCredits) || 0))),
        free_listings_override: Math.max(
          -1,
          Math.min(1000, Math.round(Number(accessFreeOverride)))
        ),
        reason: reasonCheck.cleanReason,
      });
      setAccessModalUser(null);
    } catch (err) {
      setAccessError(formatFirestoreUiError(err, lang));
    } finally {
      setAccessSaving(false);
    }
  };

  const handleOpenNotifyModal = (targetUser?: UserProfile) => {
    setNotifyModalOpen(true);
    setNotifyFeedback(null);
    if (targetUser) {
      setNotifyAudience('single');
      setNotifyTargetUid(targetUser.uid);
    } else {
      setNotifyAudience('all');
      setNotifyTargetUid(users[0]?.uid || '');
    }
    setNotifyTitle('');
    setNotifyBody('');
  };

  const handleSendTargetedNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (notifySaving) return;
    const cleanTitle = flushFieldValue(notifyTitleRef, notifyTitle).trim();
    const cleanBody = flushFieldValue(notifyBodyRef, notifyBody).trim();
    setNotifyFeedback(null);
    setNotifySaving(true);
    try {
      const { sentCount } = await adminSendTargetedNotifications({
        adminUid,
        senderName: profile?.full_name || 'Sila edu Admin',
        recipientIds: matchedNotificationUserIds,
        title: cleanTitle,
        body: cleanBody,
        targetSection: notifySection,
      });
      setNotifyFeedback({
        kind: 'ok',
        msg: t('admNotificationSentOk', { count: sentCount }),
      });
      setNotifyTitle('');
      setNotifyBody('');
    } catch (err) {
      setNotifyFeedback({
        kind: 'err',
        msg: formatFirestoreUiError(err, lang),
      });
    } finally {
      setNotifySaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (downloadingFullBackup || !firebaseUser) return;
    setDownloadingFullBackup(true);
    setBackupDownloadFeedback(null);
    try {
      const envelope = await buildPlatformBackupSnapshot({
        uid: firebaseUser.uid,
        email: firebaseUser.email || 'admin@sila.edu',
        subscriptionSettings,
        appReleaseConfig,
        contactLinksConfig,
        featureFlagsConfig: safeFlagsConfig,
        remoteVariablesConfig: safeVarsConfig,
        users,
        subscriptions,
        listings,
        enrollments,
        reviews,
        marketplaceRatings,
        chats,
        activityLogs,
      });
      const res = await triggerLocalBackupDownload(envelope);
      setBackupDownloadFeedback({
        kind: 'ok',
        fallbackUrl: res.fallbackUrl,
        fileName: res.fileName,
        msg:
          res.mode === 'native_downloads' && res.location
            ? t('admBackupSavedNative', {
                fileName: res.fileName,
                location: res.location,
              })
            : t('admBackupSavedBrowser', { fileName: res.fileName }),
      });
    } catch (err) {
      setBackupDownloadFeedback({
        kind: 'err',
        msg:
          err instanceof Error
            ? err.message
            : formatFirestoreUiError(err, lang),
      });
    } finally {
      setDownloadingFullBackup(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 w-full min-w-0">
      <div className="border-b border-slate-200 pb-5 flex flex-col gap-4 min-w-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-slate-900">{t('adminTitle')}</h1>
            <p className="text-sm text-slate-600 mt-1">{t('adminSubtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTab('backups')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'backups'
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span>{t('admBackupHubTitle')}</span>
            </button>
            <button
              type="button"
              disabled={downloadingFullBackup}
              onClick={() => void handleDownloadBackup()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-700 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
            >
              {downloadingFullBackup ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {downloadingFullBackup
                  ? t('admBackupPreparingBtn')
                  : t('admBackupDownloadAllBtn')}
              </span>
            </button>
            <div className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-teal-800 shrink-0">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{t('adminMasterBadge')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-slate-600 break-all">{firebaseUser?.email}</span>
            </div>
          </div>
        </div>

        {backupDownloadFeedback && (
          <div
            dir="auto"
            className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              backupDownloadFeedback.kind === 'err'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {backupDownloadFeedback.kind === 'err' ? (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              )}
              <span className="font-medium leading-relaxed break-words">
                {backupDownloadFeedback.msg}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {backupDownloadFeedback.fallbackUrl && backupDownloadFeedback.fileName && (
                <a
                  href={backupDownloadFeedback.fallbackUrl}
                  download={backupDownloadFeedback.fileName}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('admBackupSaveFileBtn')}</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setBackupDownloadFeedback(null)}
                aria-label={t('admDismissAria')}
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg text-xs font-semibold w-full sm:w-fit">
          {(
            [
              ['subscribers', t('admTabSubscribers'), UserCheck],
              ['subs', t('pendingSubsTab'), CreditCard],
              ['flags', t('admTabFlags'), ToggleLeft],
              ['contact', t('admTabContact'), Headphones],
              ['updates', t('admTabUpdates'), RefreshCw],
              ['backups', t('admTabBackups'), HardDrive],
              ['users', t('usersTab'), Users],
              ['recovery', t('admTabRecovery'), History],
              ['listings', t('listingsModTab'), ShieldCheck],
              ['operations', t('enrollmentsReviewsTab'), BookOpen],
              ['logs', t('chatsLogsTab'), Activity],
              ['analytics', t('analyticsTab'), BarChart3],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-md whitespace-nowrap cursor-pointer ${
                tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`rounded-xl p-5 border ${
            subscriptionSettings.subscriptions_enabled
              ? 'bg-white border-slate-200'
              : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <p className="text-xs text-slate-600">{t('subSystemToggleLabel')}</p>
          <p
            className={`text-base sm:text-lg font-bold mt-1 ${
              subscriptionSettings.subscriptions_enabled ? 'text-teal-700' : 'text-emerald-800'
            }`}
          >
            {subscriptionSettings.subscriptions_enabled
              ? t('subEnabledLabel')
              : t('subDisabledLabel')}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">{t('admKpiActiveProviders')}</p>
          <p className="text-2xl font-bold text-teal-700 font-mono-tabular mt-1">
            {activeProviders}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">{t('admKpiUsersListings')}</p>
          <p className="text-2xl font-bold text-slate-900 font-mono-tabular mt-1">
            {users.length} / {listings.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">
            {t('pendingSubsTab')} ({t('admKpiPendingCount', { count: pendingSubs.length })})
          </p>
          <p className="text-2xl font-bold text-slate-900 font-mono-tabular mt-1">
            {subscriptions.length}
          </p>
        </div>
      </div>

      {/* TAB 1: Subscription & Collection Controls + Receipt-Free Smart Ledger */}
      {tab === 'subs' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <SlidersHorizontal className="w-5 h-5 text-teal-700 shrink-0" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">{t('subControlTitle')}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{t('admSettingsSaveHint')}</p>
                </div>
              </div>
            </div>

            {/* 1. Primary Platform Publishing & Subscriptions Mode (Saves independently) */}
            <div
              className={`p-4 sm:p-5 rounded-xl border-2 space-y-4 min-w-0 transition-colors ${
                settingsDraft.subscriptions_enabled
                  ? 'border-teal-200 bg-slate-50/70'
                  : 'border-emerald-300 bg-emerald-50/60'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{t('adminModeCardTitle')}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {subscriptionSettings.subscriptions_enabled
                      ? t('subEnabledLabel')
                      : t('subDisabledLabel')}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold shrink-0 self-start sm:self-auto ${
                    subscriptionSettings.subscriptions_enabled
                      ? 'bg-teal-100 text-teal-900 border border-teal-200'
                      : 'bg-emerald-700 text-white'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {subscriptionSettings.subscriptions_enabled
                      ? t('admSubModePaidBadge')
                      : t('admSubModeFreeBadge')}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      subscriptions_enabled: false,
                    }))
                  }
                  className={`p-4 rounded-xl border-2 text-start transition-all cursor-pointer space-y-1.5 ${
                    !settingsDraft.subscriptions_enabled
                      ? 'border-emerald-700 bg-white shadow-xs'
                      : 'border-slate-200 bg-white/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {t('adminModeFreeTitle')}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        !settingsDraft.subscriptions_enabled
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      OFF
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {t('adminModeFreeDesc')}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      subscriptions_enabled: true,
                    }))
                  }
                  className={`p-4 rounded-xl border-2 text-start transition-all cursor-pointer space-y-1.5 ${
                    settingsDraft.subscriptions_enabled
                      ? 'border-teal-700 bg-white shadow-xs'
                      : 'border-slate-200 bg-white/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {t('adminModePaidTitle')}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        settingsDraft.subscriptions_enabled
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      ON
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {t('adminModePaidDesc')}
                  </p>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('subscriptions_enabled')}</div>
                {renderSaveButton(
                  'subscriptions_enabled',
                  () =>
                    void saveSubSetting('subscriptions_enabled', {
                      subscriptions_enabled: settingsDraft.subscriptions_enabled,
                    }),
                  settingsDraft.subscriptions_enabled !== subscriptionSettings.subscriptions_enabled,
                  t('adminSaveModeBtn')
                )}
              </div>
            </div>

            {!subscriptionSettings.subscriptions_enabled && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">
                  {t('adminPausedUnderFreeModeNotice')}
                </p>
              </div>
            )}

            {/* Setting: Subscription Verification Mode (Locked to Manual Admin Approval) */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{t('smartAutoToggleLabel')}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{t('admManualApprovalNotice')}</p>
                </div>
                <span className="px-3.5 py-2 rounded-lg text-xs font-bold bg-slate-200 text-slate-800 shrink-0">
                  MANUAL
                </span>
              </div>
            </div>

            {/* 2. Free Listings Control (Toggle & Default Count each save independently) + Paid Listing Duration Policy */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-4 min-w-0">
                {/* Setting: Free Listings Toggle */}
                <div className="space-y-2.5 pb-3 border-b border-emerald-200/80">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Gift className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>{t('freeListingsControlTitle')}</span>
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {settingsDraft.free_listings_enabled
                          ? t('freeListingsEnabledDesc')
                          : t('freeListingsDisabledDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          free_listings_enabled: !prev.free_listings_enabled,
                        }))
                      }
                      className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                        settingsDraft.free_listings_enabled
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-200 text-slate-800'
                      }`}
                    >
                      {settingsDraft.free_listings_enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">{renderSettingFeedback('free_listings_enabled')}</div>
                    {renderSaveButton(
                      'free_listings_enabled',
                      () =>
                        void saveSubSetting('free_listings_enabled', {
                          free_listings_enabled: Boolean(settingsDraft.free_listings_enabled),
                        }),
                      Boolean(settingsDraft.free_listings_enabled) !==
                        Boolean(subscriptionSettings.free_listings_enabled)
                    )}
                  </div>
                </div>

                {/* Setting: Default Free Listings Limit per User */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-[160px] space-y-1">
                      <label className="block text-xs font-medium text-slate-700">
                        {t('freeListingsLimitLabel')}
                      </label>
                      <SafeInput
                        ref={freeListingsLimitInputRef}
                        type="text"
                        inputMode="numeric"
                        value={freeListingsLimitInput}
                        onValueChange={(v) => {
                          setFreeListingsLimitInput(v);
                          const parsed = Number(v.trim());
                          if (v.trim() !== '' && Number.isFinite(parsed)) {
                            setSettingsDraft((prev) => ({
                              ...prev,
                              free_listings_limit: parsed,
                            }));
                          }
                        }}
                        placeholder="1"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular focus:outline-none focus:border-emerald-700"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[0, 1, 3, 5, 10].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setFreeListingsLimitInput(String(preset));
                            setSettingsDraft((prev) => ({
                              ...prev,
                              free_listings_limit: preset,
                            }));
                          }}
                          className={`px-2.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                            Number(freeListingsLimitInput) === preset
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">{renderSettingFeedback('free_listings_limit')}</div>
                    {renderSaveButton(
                      'free_listings_limit',
                      () => {
                        const raw = flushFieldValue(
                          freeListingsLimitInputRef,
                          freeListingsLimitInput
                        ).trim();
                        const parsed = Number(raw);
                        if (raw === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
                          setSettingErrorMsg(
                            'free_listings_limit',
                            t('admErrValidIntRange')
                          );
                          return;
                        }
                        void saveSubSetting('free_listings_limit', {
                          free_listings_limit: Math.round(parsed),
                        });
                      },
                      freeListingsLimitInput !==
                        String(subscriptionSettings.free_listings_limit ?? 1)
                    )}
                  </div>
                </div>
              </div>

              {/* Setting: Paid Listing Duration Policy */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between gap-3 min-w-0">
                <div className="space-y-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <CalendarClock className="w-4 h-4 text-teal-700 shrink-0" />
                      <span>{t('paidDurationPolicyLabel')}</span>
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">{t('admAdTierPolicyDesc')}</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        ['monthly', t('paidDurationMonthlyOnly')],
                        ['annual', t('paidDurationAnnualOnly')],
                        ['both', t('paidDurationBoth')],
                      ] as const
                    ).map(([unit, label]) => {
                      const active =
                        (settingsDraft.paid_listing_duration_unit || 'both') === unit;
                      return (
                        <button
                          key={unit}
                          type="button"
                          onClick={() =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              paid_listing_duration_unit: unit as PaidListingDurationUnit,
                            }))
                          }
                          className={`px-3 py-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                            active
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-teal-600'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                  <div className="min-w-0">
                    {renderSettingFeedback('paid_listing_duration_unit')}
                  </div>
                  {renderSaveButton(
                    'paid_listing_duration_unit',
                    () =>
                      void saveSubSetting('paid_listing_duration_unit', {
                        paid_listing_duration_unit:
                          settingsDraft.paid_listing_duration_unit || 'both',
                      }),
                    (settingsDraft.paid_listing_duration_unit || 'both') !==
                      (subscriptionSettings.paid_listing_duration_unit || 'both')
                  )}
                </div>
              </div>
            </div>

            {/* 3. Individual Price, Duration & Currency Settings (Each saves independently) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {/* Setting: Monthly / Single Pass Price */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('monthlyPriceLabel')}
                  </label>
                  <SafeInput
                    ref={monthlyPriceInputRef}
                    type="text"
                    inputMode="decimal"
                    value={monthlyPriceInput}
                    onValueChange={(v) => {
                      setMonthlyPriceInput(v);
                      const parsed = Number(v.trim());
                      if (v.trim() !== '' && Number.isFinite(parsed)) {
                        setSettingsDraft((prev) => ({
                          ...prev,
                          monthly_price: parsed,
                        }));
                      }
                    }}
                    placeholder="50"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">{renderSettingFeedback('monthly_price')}</div>
                  {renderSaveButton(
                    'monthly_price',
                    () => {
                      const raw = flushFieldValue(monthlyPriceInputRef, monthlyPriceInput).trim();
                      const parsed = Number(raw);
                      if (raw === '' || !Number.isFinite(parsed) || parsed < 0) {
                        setSettingErrorMsg(
                          'monthly_price',
                          t('admErrValidPrice')
                        );
                        return;
                      }
                      void saveSubSetting('monthly_price', {
                        monthly_price: parsed,
                      });
                    },
                    monthlyPriceInput !== String(subscriptionSettings.monthly_price)
                  )}
                </div>
              </div>

              {/* Setting: Monthly / Single Pass Duration Days */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <label className="block text-xs font-semibold text-slate-800">
                      {t('monthlyDaysLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMonthlyDaysInput('30');
                        setSettingsDraft((prev) => ({ ...prev, monthly_duration_days: 30 }));
                      }}
                      className="text-[10px] font-bold text-teal-700 hover:underline cursor-pointer"
                    >
                      {t('presetOneMonthBtn')}
                    </button>
                  </div>
                  <SafeInput
                    ref={monthlyDaysInputRef}
                    type="text"
                    inputMode="numeric"
                    value={monthlyDaysInput}
                    onValueChange={(v) => {
                      setMonthlyDaysInput(v);
                      const parsed = Number(v.trim());
                      if (v.trim() !== '' && Number.isFinite(parsed)) {
                        setSettingsDraft((prev) => ({
                          ...prev,
                          monthly_duration_days: parsed,
                        }));
                      }
                    }}
                    placeholder="30"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">{renderSettingFeedback('monthly_duration_days')}</div>
                  {renderSaveButton(
                    'monthly_duration_days',
                    () => {
                      const raw = flushFieldValue(monthlyDaysInputRef, monthlyDaysInput).trim();
                      const parsed = Number(raw);
                      if (raw === '' || !Number.isFinite(parsed) || parsed < 1) {
                        setSettingErrorMsg(
                          'monthly_duration_days',
                          t('admErrValidDays')
                        );
                        return;
                      }
                      void saveSubSetting('monthly_duration_days', {
                        monthly_duration_days: Math.round(parsed),
                      });
                    },
                    monthlyDaysInput !== String(subscriptionSettings.monthly_duration_days)
                  )}
                </div>
              </div>

              {/* Setting: Annual Unlimited Price */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('annualPriceLabel')}
                  </label>
                  <SafeInput
                    ref={annualPriceInputRef}
                    type="text"
                    inputMode="decimal"
                    value={annualPriceInput}
                    onValueChange={(v) => {
                      setAnnualPriceInput(v);
                      const parsed = Number(v.trim());
                      if (v.trim() !== '' && Number.isFinite(parsed)) {
                        setSettingsDraft((prev) => ({
                          ...prev,
                          annual_price: parsed,
                        }));
                      }
                    }}
                    placeholder="2400"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">{renderSettingFeedback('annual_price')}</div>
                  {renderSaveButton(
                    'annual_price',
                    () => {
                      const raw = flushFieldValue(annualPriceInputRef, annualPriceInput).trim();
                      const parsed = Number(raw);
                      if (raw === '' || !Number.isFinite(parsed) || parsed < 0) {
                        setSettingErrorMsg(
                          'annual_price',
                          t('admErrValidPrice')
                        );
                        return;
                      }
                      void saveSubSetting('annual_price', {
                        annual_price: parsed,
                      });
                    },
                    annualPriceInput !== String(subscriptionSettings.annual_price)
                  )}
                </div>
              </div>

              {/* Setting: Annual Plan Duration Days */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <label className="block text-xs font-semibold text-slate-800">
                      {t('annualDaysLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnualDaysInput('365');
                        setSettingsDraft((prev) => ({ ...prev, annual_duration_days: 365 }));
                      }}
                      className="text-[10px] font-bold text-teal-700 hover:underline cursor-pointer"
                    >
                      {t('presetOneYearBtn')}
                    </button>
                  </div>
                  <SafeInput
                    ref={annualDaysInputRef}
                    type="text"
                    inputMode="numeric"
                    value={annualDaysInput}
                    onValueChange={(v) => {
                      setAnnualDaysInput(v);
                      const parsed = Number(v.trim());
                      if (v.trim() !== '' && Number.isFinite(parsed)) {
                        setSettingsDraft((prev) => ({
                          ...prev,
                          annual_duration_days: parsed,
                        }));
                      }
                    }}
                    placeholder="365"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">{renderSettingFeedback('annual_duration_days')}</div>
                  {renderSaveButton(
                    'annual_duration_days',
                    () => {
                      const raw = flushFieldValue(annualDaysInputRef, annualDaysInput).trim();
                      const parsed = Number(raw);
                      if (raw === '' || !Number.isFinite(parsed) || parsed < 1) {
                        setSettingErrorMsg(
                          'annual_duration_days',
                          t('admErrValidDays')
                        );
                        return;
                      }
                      void saveSubSetting('annual_duration_days', {
                        annual_duration_days: Math.round(parsed),
                      });
                    },
                    annualDaysInput !== String(subscriptionSettings.annual_duration_days)
                  )}
                </div>
              </div>

              {/* Setting: Currency */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('currencyLabel')}
                  </label>
                  <SafeInput
                    ref={currencyInputRef}
                    type="text"
                    minLength={2}
                    value={settingsDraft.currency}
                    onValueChange={(val) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        currency: val,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">{renderSettingFeedback('currency')}</div>
                  {renderSaveButton(
                    'currency',
                    () => {
                      const raw = flushFieldValue(currencyInputRef, settingsDraft.currency)
                        .trim()
                        .toUpperCase();
                      setSettingsDraft((prev) => ({ ...prev, currency: raw }));
                      void saveSubSetting('currency', {
                        currency: raw,
                      });
                    },
                    settingsDraft.currency !== subscriptionSettings.currency
                  )}
                </div>
              </div>
            </div>

            {/* 4. Money Collection Method (Admin-Only — Hidden from Subscribers) */}
            <div className="p-4 rounded-xl border border-teal-200 bg-teal-50/40 space-y-4 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {t('admCollectionSetupTitle')}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    {t('admCollectionSetupDesc')}
                  </p>
                </div>
                <div className="grid grid-cols-2 p-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsDraft((prev) => ({ ...prev, collection_mode: 'link' }))
                    }
                    className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                      settingsDraft.collection_mode === 'link'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('admCollectionModeLink')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsDraft((prev) => ({ ...prev, collection_mode: 'account' }))
                    }
                    className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                      (settingsDraft.collection_mode || 'account') === 'account'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('admCollectionModeAccount')}
                  </button>
                </div>
              </div>

              {settingsDraft.collection_mode === 'link' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
                  <div className="lg:col-span-8 space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      {t('admCollectionLinkLabel')}
                    </label>
                    <SafeInput
                      ref={collectionPaymentUrlRef}
                      type="url"
                      value={settingsDraft.collection_payment_url || ''}
                      onValueChange={(val) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          collection_payment_url: val,
                        }))
                      }
                      placeholder="https://pay.example.com/checkout/..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular"
                    />
                  </div>

                  <div className="lg:col-span-4 space-y-1.5 min-w-0">
                    <label className="block text-xs font-medium text-slate-700">
                      {t('admInternalSettlementLabel')}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['vodafone_cash', 'instapay', 'bank_transfer'] as const).map((pm) => {
                        const checked = settingsDraft.allowed_payment_methods.includes(pm);
                        return (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => toggleAllowedMethod(pm)}
                            className={`py-2 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer bg-white ${
                              checked
                                ? 'border-teal-700 bg-teal-50 text-teal-900'
                                : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            {getLocalizedPaymentMethodLabel(pm, lang)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
                  <div className="lg:col-span-5 space-y-1.5 min-w-0">
                    <label className="block text-xs font-medium text-slate-700">
                      {t('allowedMethodsLabel')} ({t('admAdminOnlyTag')})
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(['vodafone_cash', 'instapay', 'bank_transfer'] as const).map((pm) => {
                        const checked = settingsDraft.allowed_payment_methods.includes(pm);
                        return (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => toggleAllowedMethod(pm)}
                            className={`py-2 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer bg-white ${
                              checked
                                ? 'border-teal-700 bg-teal-50 text-teal-900'
                                : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            {getLocalizedPaymentMethodLabel(pm, lang)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-4 space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      {t('collectionAccountLabel')} ({t('admHiddenFromSubTag')})
                    </label>
                    <SafeInput
                      ref={collectionAccountRef}
                      type="text"
                      minLength={2}
                      value={settingsDraft.collection_account}
                      onValueChange={(val) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          collection_account: val,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono-tabular"
                    />
                  </div>

                  <div className="lg:col-span-3 space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      {t('collectionRecipientLabel')} ({t('admHiddenFromSubTag')})
                    </label>
                    <SafeInput
                      ref={collectionRecipientRef}
                      type="text"
                      minLength={2}
                      value={settingsDraft.collection_recipient}
                      onValueChange={(val) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          collection_recipient: val,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-teal-200/70">
                <div className="min-w-0">{renderSettingFeedback('collection_account_setup')}</div>
                {renderSaveButton(
                  'collection_account_setup',
                  () =>
                    void saveSubSetting('collection_account_setup', {
                      collection_mode: settingsDraft.collection_mode || 'account',
                      collection_payment_url: flushFieldValue(
                        collectionPaymentUrlRef,
                        settingsDraft.collection_payment_url || ''
                      ).trim(),
                      allowed_payment_methods: settingsDraft.allowed_payment_methods,
                      collection_account: flushFieldValue(
                        collectionAccountRef,
                        settingsDraft.collection_account
                      ).trim(),
                      collection_recipient: flushFieldValue(
                        collectionRecipientRef,
                        settingsDraft.collection_recipient
                      ).trim(),
                    }),
                  settingsDraft.collection_mode !== subscriptionSettings.collection_mode ||
                    (settingsDraft.collection_payment_url || '') !==
                      (subscriptionSettings.collection_payment_url || '') ||
                    settingsDraft.collection_account !== subscriptionSettings.collection_account ||
                    settingsDraft.collection_recipient !== subscriptionSettings.collection_recipient ||
                    JSON.stringify(settingsDraft.allowed_payment_methods) !==
                      JSON.stringify(subscriptionSettings.allowed_payment_methods),
                  t('admSaveCollectionSetupBtn')
                )}
              </div>

              {/* 5. Collection Instructions (Saves independently) */}
              <div className="pt-3 border-t border-teal-200/70 space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  {t('collectionInstructionsLabel')}
                </label>
                <SafeTextarea
                  ref={collectionInstructionsRef}
                  rows={2}
                  value={settingsDraft.collection_instructions}
                  onValueChange={(val) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      collection_instructions: val,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">{renderSettingFeedback('collection_instructions')}</div>
                  {renderSaveButton(
                    'collection_instructions',
                    () =>
                      void saveSubSetting('collection_instructions', {
                        collection_instructions: flushFieldValue(
                          collectionInstructionsRef,
                          settingsDraft.collection_instructions
                        ).trim(),
                      }),
                    settingsDraft.collection_instructions !==
                      subscriptionSettings.collection_instructions
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Subscriptions Ledger (Receipt-Free) */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColProvider')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColPlanDuration')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColSmartPaymentRef')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColValidity')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColStatus')}</th>
                    <th className="py-3 px-4 text-end font-semibold">{t('admColActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subscriptions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        {t('admNoSubsRecorded')}
                      </td>
                    </tr>
                  ) : (
                    subscriptions.map((sub) => {
                      const subExpired = !sub.is_deleted && isSubscriptionExpiredAt(sub);
                      return (
                        <tr key={sub.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p dir="auto" className="font-semibold text-slate-900">{sub.user_name}</p>
                              {sub.is_deleted && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                  <Archive className="w-3 h-3" />
                                  <span>{t('admSoftDeletedBadge')}</span>
                                </span>
                              )}
                              {subExpired && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                                  {getLocalizedStatusLabel('expired', lang)}
                                </span>
                              )}
                            </div>
                            <p className="text-slate-500">
                              {getLocalizedRoleLabel(sub.user_role, lang)}
                              {sub.smart_payment_code ? ` · ${sub.smart_payment_code}` : ''}
                            </p>
                            {sub.is_deleted && sub.delete_reason && (
                              <p dir="auto" className="text-[10px] text-amber-800 mt-0.5">
                                {sub.delete_reason}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular">
                            {getLocalizedPlanLabel(sub.plan_type, lang)} ·{' '}
                            {sub.duration_days || (sub.plan_type === 'annual' ? 365 : 30)}{' '}
                            {t('durationDaysUnit')} · {sub.price_amount} {sub.currency || subscriptionSettings.currency} ·{' '}
                            {getLocalizedPaymentMethodLabel(sub.payment_method, lang)}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular">
                            <p dir="auto" className="text-slate-900">
                              {sub.transaction_reference || '—'}
                            </p>
                            <p dir="auto" className="text-slate-500">{sub.payer_identifier || '—'}</p>
                          </td>
                          <td className="py-3 px-4 font-mono-tabular">
                            <p className="text-teal-800 font-semibold">
                              {sub.verification_mode === 'smart_auto'
                                ? t('smartAutoBadge')
                                : t('manualAdminBadge')}
                            </p>
                            <p className="text-slate-500">
                              {sub.end_date ? formatDateOnly(sub.end_date, lang) : '—'}
                            </p>
                          </td>
                          <td className="py-3 px-4 font-semibold">
                            {getLocalizedStatusLabel(sub.status, lang)}
                          </td>
                          <td className="py-3 px-4 text-end">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!sub.is_deleted && sub.status === 'pending_approval' && (
                                <button
                                  type="button"
                                  onClick={() => openAuditModal({ kind: 'sub_approve', subscription: sub })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{t('approveSubBtn')}</span>
                                </button>
                              )}
                              {!sub.is_deleted && sub.status === 'pending_approval' && (
                                <button
                                  type="button"
                                  onClick={() => openAuditModal({ kind: 'sub_reject', subscription: sub })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>{t('rejectSubBtn')}</span>
                                </button>
                              )}
                              {!sub.is_deleted && sub.status === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => openAuditModal({ kind: 'sub_expire', subscription: sub })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold cursor-pointer"
                                >
                                  <span>{t('expireSubBtn')}</span>
                                </button>
                              )}
                              {sub.is_deleted ? (
                                <button
                                  type="button"
                                  onClick={() => openAuditModal({ kind: 'sub_recover', subscription: sub })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>{t('recRecoverBtn')}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openAuditModal({ kind: 'sub_soft_delete', subscription: sub })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                  <span>{t('recSoftDeleteBtn')}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Users, Roles, Account Status, Subscriptions & Targeted Notifications */}
      {tab === 'users' && (
        <div className="space-y-4">
          {/* Total Fetched Users Count Summary Banner + Sync Action */}
          <div className="bg-slate-900 text-white rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-teal-600/30 border border-teal-400/30 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4 text-teal-300" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold">
                    {t('admUsersTotalDocs', { count: users.length })}
                  </p>
                  <p className="text-[11px] text-slate-300 font-mono-tabular">
                    {t('admUsersFilteredCount', {
                      visible: filteredUsers.length,
                      total: users.length,
                    })}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncingUsers}
                  onClick={() => void handleRunUsersSync(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60"
                >
                  {syncingUsers ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{t('admUsersSyncBtn')}</span>
                </button>
                {(userSearchQuery.trim() || userRoleFilter !== 'all' || userStatusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserSearchQuery('');
                      setUserRoleFilter('all');
                      setUserStatusFilter('all');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    {t('admResetFiltersBtn')}
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2.5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center gap-2">
              <SafeInput
                ref={syncUidInputRef}
                type="text"
                value={syncUidInput}
                onValueChange={setSyncUidInput}
                placeholder={t('admSyncUidPlaceholder')}
                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder:text-slate-400 font-mono-tabular focus:outline-none focus:border-teal-400"
              />
              <button
                type="button"
                disabled={syncingUsers}
                onClick={() => void handleRunUsersSync(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold cursor-pointer shrink-0 transition-colors disabled:opacity-60"
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{t('admCheckSyncUidBtn')}</span>
              </button>
            </div>
          </div>

          {syncUsersFeedback && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs flex items-start justify-between gap-2 ${
                syncUsersFeedback.kind === 'err'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {syncUsersFeedback.kind === 'err' ? (
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                )}
                <p dir="auto" className="font-medium leading-relaxed">
                  {syncUsersFeedback.msg}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSyncUsersFeedback(null)}
                className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {usersFetchError && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">{t('admUsersLoadErrPrefix')}</p>
                <p dir="auto" className="mt-0.5">{usersFetchError}</p>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-0">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <SafeInput
                  ref={userSearchInputRef}
                  type="search"
                  value={userSearchQuery}
                  onValueChange={setUserSearchQuery}
                  placeholder={t('admUsersSearchPlaceholder')}
                  className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70 text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <select
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value as 'all' | UserRole)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
              >
                <option value="all">{t('admAllRolesOpt')}</option>
                <option value="student">{getLocalizedRoleLabel('student', lang)}</option>
                <option value="parent">{getLocalizedRoleLabel('parent', lang)}</option>
                <option value="instructor">{getLocalizedRoleLabel('instructor', lang)}</option>
                <option value="academy">{getLocalizedRoleLabel('academy', lang)}</option>
                <option value="super_admin">{getLocalizedRoleLabel('super_admin', lang)}</option>
              </select>
              <select
                value={userStatusFilter}
                onChange={(e) =>
                  setUserStatusFilter(e.target.value as 'all' | AccountStatus | 'deleted')
                }
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
              >
                <option value="all">{t('subDirAllStatusesOpt')}</option>
                <option value="active">{getLocalizedStatusLabel('active', lang)}</option>
                <option value="suspended">{getLocalizedStatusLabel('suspended', lang)}</option>
                <option value="banned">{getLocalizedStatusLabel('banned', lang)}</option>
                <option value="deleted">{t('admSoftDeletedArchivedOpt')}</option>
              </select>
              <span className="text-[11px] font-mono-tabular font-semibold bg-slate-100 text-slate-700 px-2 py-1 rounded-md">
                {filteredUsers.length} / {users.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleOpenNotifyModal()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shrink-0 transition-colors"
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span>{t('admSendTargetedNoticeBtn')}</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 text-start font-semibold">
                      {t('admColUserStatus')}
                    </th>
                    <th className="py-3 px-4 text-start font-semibold">
                      {t('admColRole')}
                    </th>
                    <th className="py-3 px-4 text-start font-semibold">
                      {t('admColSubscription')}
                    </th>
                    <th className="py-3 px-4 text-start font-semibold">
                      {t('userFreeQuotaLabel')}
                    </th>
                    <th className="py-3 px-4 text-start font-semibold">
                      {t('admColLocation')}
                    </th>
                    <th className="py-3 px-4 text-end font-semibold">
                      {t('admColMasterControls')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        {t('admNoUsersMatch')}
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const isSelf = u.uid === adminUid;
                      const freeQuota = getUserFreeListingQuota(u, subscriptionSettings);
                      const restriction = evaluateAccountRestriction(u);
                      return (
                        <tr key={u.uid} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p dir="auto">
                                {u.full_name || (u.username ? `@${u.username}` : u.uid)}
                              </p>
                              {u.is_deleted ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                  <Archive className="w-3 h-3" />
                                  <span>{t('admArchivedBadge')}</span>
                                </span>
                              ) : restriction.status === 'banned' ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                                  <Ban className="w-3 h-3" />
                                  <span>{getLocalizedStatusLabel('banned', lang)}</span>
                                </span>
                              ) : restriction.status === 'suspended' ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                  <ShieldAlert className="w-3 h-3" />
                                  <span>
                                    {restriction.suspendedUntil
                                      ? t('admSuspendedUntilLabel', {
                                          date: formatDateOnly(restriction.suspendedUntil, lang),
                                        })
                                      : getLocalizedStatusLabel('suspended', lang)}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                  {getLocalizedStatusLabel('active', lang)}
                                </span>
                              )}
                              {u.email_verified === true ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-semibold">
                                  {t('admEmailVerifiedBadge')}
                                </span>
                              ) : u.email_verified === false ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                                  {t('admEmailPendingBadge')}
                                </span>
                              ) : null}
                            </div>
                            {u.username && (
                              <p
                                dir="auto"
                                className="text-[11px] font-mono-tabular font-normal text-slate-500"
                              >
                                @{u.username}
                              </p>
                            )}
                            <p className="text-[10px] font-normal font-mono-tabular text-slate-500 mt-0.5">
                              {t('admLastLoginPrefix')}
                              {u.last_login_at && isValidDate(u.last_login_at) && u.last_login_at.getTime() > 0
                                ? `${formatDateTime(u.last_login_at, lang)} (${formatRelativeTimeAgo(u.last_login_at, lang)})`
                                : u.created_at && isValidDate(u.created_at) && u.created_at.getTime() > 0
                                ? formatDateTime(u.created_at, lang)
                                : '—'}
                            </p>
                            {u.created_at && isValidDate(u.created_at) && u.created_at.getTime() > 0 && (
                              <p className="text-[10px] font-normal font-mono-tabular text-slate-400">
                                {t('admJoinedPrefix')}
                                {formatDateOnly(u.created_at, lang)}
                              </p>
                            )}
                            {restriction.restricted && restriction.reason && (
                              <p
                                dir="auto"
                                className="text-[10px] font-normal text-rose-700 line-clamp-1 mt-0.5"
                                title={restriction.reason}
                              >
                                {restriction.reason}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <select
                              value={u.role}
                              disabled={isSelf}
                              onChange={(e) => {
                                const nextRole = e.target.value as UserRole;
                                if (nextRole !== u.role) {
                                  openAuditModal({ kind: 'user_role', user: u, nextRole });
                                }
                              }}
                              className="px-2 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium disabled:opacity-60"
                            >
                              <option value="student">{getLocalizedRoleLabel('student', lang)}</option>
                              <option value="parent">{getLocalizedRoleLabel('parent', lang)}</option>
                              <option value="instructor">{getLocalizedRoleLabel('instructor', lang)}</option>
                              <option value="academy">{getLocalizedRoleLabel('academy', lang)}</option>
                              <option value="super_admin">{getLocalizedRoleLabel('super_admin', lang)}</option>
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-medium">
                              {getLocalizedStatusLabel(u.subscription_status, lang)}
                            </span>
                            {u.subscription_plan !== 'none' && (
                              <span className="text-[11px] text-slate-500 block">
                                {u.subscription_plan === 'per_listing'
                                  ? t('admPerListingShort')
                                  : getLocalizedPlanLabel(u.subscription_plan, lang)}
                                {u.listing_credits !== undefined
                                  ? ` · ${t('subDirCreditsPrefix')} ${u.listing_credits}`
                                  : ''}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="space-y-1">
                              {!subscriptionSettings.subscriptions_enabled && (
                                <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                  {t('admFreeOpenShort')}
                                </span>
                              )}
                              <div className="flex items-center gap-1.5 font-mono-tabular">
                                <span
                                  className={`font-bold ${
                                    freeQuota.canUseFree
                                      ? 'text-emerald-700'
                                      : freeQuota.globalEnabled
                                      ? 'text-slate-700'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {freeQuota.used} / {freeQuota.effectiveLimit}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {freeQuota.hasOverride
                                    ? t('admCustomOverrideBadge')
                                    : t('admDefaultOverrideBadge')}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenQuotaModal(u)}
                                  className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                                >
                                  {t('admEditQuotaBtn')}
                                </button>
                                {freeQuota.used > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openAuditModal({ kind: 'user_quota_reset', user: u })}
                                    title={t('resetFreeUsedBtn')}
                                    className="inline-flex items-center gap-0.5 text-[11px] text-amber-700 hover:underline cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>0</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                          <td dir="auto" className="py-3 px-4">
                            {u.city || u.country
                              ? [u.city, u.country].filter(Boolean).join(', ')
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-end">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === u.uid}
                                onClick={() => void handleInspectUser(u)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                                title={t('inspectUserBtn')}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{t('inspectUserBtn')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAccessModal(u)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-teal-200 bg-teal-50/60 text-teal-800 hover:bg-teal-100 font-semibold cursor-pointer"
                                title={t('admPlanAccessTitle')}
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>{t('admPlanShortBtn')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenNotifyModal(u)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-sky-200 bg-sky-50/70 text-sky-800 hover:bg-sky-100 font-semibold cursor-pointer"
                                title={t('admSendNoticeTitle')}
                              >
                                <Bell className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openAuditModal({
                                    kind: 'user_verify',
                                    user: u,
                                    nextVerified: !u.is_verified,
                                  })
                                }
                                className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                                  u.is_verified
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {u.is_verified ? t('verifiedProvider') : t('verifyUserBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRecoveryTargetUid(u.uid);
                                  setTab('recovery');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100 font-semibold cursor-pointer"
                                title={t('admInspectRecoverTitle')}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{t('recRecoverBtn')}</span>
                              </button>
                              {!isSelf && u.role !== 'super_admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenModerationModal(u)}
                                  className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                                    restriction.restricted
                                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                      : 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                  }`}
                                  title={t('admModerateAccountTitle')}
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  <span>
                                    {restriction.restricted
                                      ? t('admManageBanLabel')
                                      : t('admModShortBtn')}
                                  </span>
                                </button>
                              )}
                              {!isSelf && u.role !== 'super_admin' && (
                                u.is_deleted ? (
                                  <button
                                    type="button"
                                    onClick={() => openAuditModal({ kind: 'user_recover', user: u })}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                                    title={t('admRecoverArchivedTitle')}
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>{t('subDirRestoreBtn')}</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openAuditModal({ kind: 'user_archive', user: u })}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                                    title={t('admSoftDeleteArchiveTitle')}
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Listing Moderation */}
      {tab === 'listings' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">{t('admColListingTitle')}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t('admColListingCreator')}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t('admColStatus')}</th>
                  <th className="py-3 px-4 text-start font-semibold">
                    {t('admColListingTierValidity')}
                  </th>
                  <th className="py-3 px-4 text-start font-semibold">{t('admColListingCreated')}</th>
                  <th className="py-3 px-4 text-end font-semibold">{t('admColListingModeration')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listings.map((lst) => {
                  const expired = isListingExpired(lst);
                  const tierLabel = lst.listing_tier
                    ? getLocalizedListingTierLabel(lst.listing_tier, lang)
                    : '—';

                  return (
                    <tr key={lst.id} className="hover:bg-slate-50/70">
                      <td dir="auto" className="py-3 px-4 font-semibold text-slate-900">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{lst.title}</span>
                          {lst.is_deleted && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              <Archive className="w-3 h-3" />
                              <span>{t('admSoftDeletedBadge')}</span>
                            </span>
                          )}
                        </div>
                        {lst.is_deleted && lst.delete_reason && (
                          <p dir="auto" className="text-[10px] font-normal text-amber-800 mt-0.5">
                            {lst.delete_reason}
                          </p>
                        )}
                      </td>
                      <td dir="auto" className="py-3 px-4">{lst.creator_name}</td>
                      <td className="py-3 px-4">{getLocalizedStatusLabel(lst.status, lang)}</td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-semibold text-[11px] ${
                              lst.listing_tier === 'annual'
                                ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                                : lst.listing_tier === 'monthly'
                                ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                : lst.listing_tier === 'free'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {tierLabel}
                          </span>
                          {lst.expires_at && (
                            <p
                              className={`text-[11px] font-mono-tabular ${
                                expired ? 'text-red-700 font-bold' : 'text-slate-500'
                              }`}
                            >
                              {expired
                                ? `${t('expiredBadge')} (${formatDateOnly(lst.expires_at, lang)})`
                                : `${t('expiresAtLabel')}: ${formatDateOnly(lst.expires_at, lang)}`}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular">
                        {formatDateOnly(lst.created_at, lang)}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {!lst.is_deleted && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  openAuditModal({
                                    kind: 'listing_duration',
                                    listing: lst,
                                    tier: 'monthly',
                                    durationDays: subscriptionSettings.monthly_duration_days || 30,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50/60 text-teal-800 hover:bg-teal-100 font-semibold cursor-pointer"
                              >
                                {t('setDurationMonthBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openAuditModal({
                                    kind: 'listing_duration',
                                    listing: lst,
                                    tier: 'annual',
                                    durationDays: subscriptionSettings.annual_duration_days || 365,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/60 text-indigo-800 hover:bg-indigo-100 font-semibold cursor-pointer"
                              >
                                {t('setDurationYearBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openAuditModal({
                                    kind: 'listing_status',
                                    listing: lst,
                                    nextStatus: lst.status === 'active' ? 'moderated' : 'active',
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                              >
                                {lst.status === 'active' ? t('moderateListingBtn') : t('restoreListingBtn')}
                              </button>
                            </>
                          )}
                          {lst.is_deleted ? (
                            <button
                              type="button"
                              onClick={() => openAuditModal({ kind: 'listing_recover', listing: lst })}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('admAuditTitleLstRecover')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                openAuditModal({ kind: 'listing_soft_delete', listing: lst })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{t('recSoftDeleteBtn')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMoreListings && onLoadMoreListings && (
            <div className="p-3 border-t border-slate-100 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreListings}
                onClick={() => void onLoadMoreListings()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
              >
                {loadingMoreListings && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                )}
                <span>{loadingMoreListings ? t('loadingMoreBtn') : t('loadMoreBtn')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: All Enrollments & Reviews Control */}
      {tab === 'operations' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {t('admAllEnrollmentsTitle', { count: enrollments.length })}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColClass')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColStudentProvider')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColStatus')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColScheduled')}</th>
                    <th className="py-3 px-4 text-end font-semibold">{t('admColActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {enrollments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        {t('admNoEnrollments')}
                      </td>
                    </tr>
                  ) : (
                    enrollments.map((enr) => (
                      <tr key={enr.id} className="hover:bg-slate-50/70">
                        <td dir="auto" className="py-3 px-4 font-semibold text-slate-900">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{enr.listing_title}</span>
                            {(enr.is_deleted || enr.student_hidden || enr.provider_hidden) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                {[
                                  enr.is_deleted ? t('admSoftDeletedBadge') : '',
                                  enr.student_hidden ? t('admStudentHiddenFlag') : '',
                                  enr.provider_hidden ? t('admProviderHiddenFlag') : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td dir="auto" className="py-3 px-4">
                          {enr.student_name} ↔ {enr.provider_name}
                        </td>
                        <td className="py-3 px-4">
                          {getLocalizedStatusLabel(enr.payment_status, lang)} ·{' '}
                          {getLocalizedStatusLabel(enr.attendance_status, lang)}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular">
                          {formatDateTime(enr.scheduled_time, lang)}
                        </td>
                        <td className="py-3 px-4 text-end">
                          <div className="inline-flex items-center gap-2">
                            {enr.payment_status === 'pending_approval' && (
                              <button
                                type="button"
                                onClick={() => void approveEnrollmentPayment(enr)}
                                className="px-2.5 py-1.5 rounded-lg bg-teal-700 text-white font-semibold cursor-pointer"
                              >
                                {t('approvePaymentBtn')}
                              </button>
                            )}
                            {enr.attendance_status !== 'completed' && (
                              <button
                                type="button"
                                onClick={() => void markEnrollmentCompleted(enr)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                              >
                                {t('markCompletedBtn')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openAuditModal({ kind: 'enrollment_party', enrollment: enr })}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                              title={t('admPartyVisibilityTitle')}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('admPartyVisibilityBtn')}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">{t('reviewsTitle')} ({reviews.length})</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {reviews.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">{t('admNoReviews')}</p>
              ) : (
                reviews.map((rev) => (
                  <div key={rev.id} className="p-4 flex items-start justify-between gap-4 text-xs">
                    <div className="space-y-1">
                      <p dir="auto" className="font-bold text-slate-900">
                        {rev.student_name} ·{' '}
                        <span className="font-mono-tabular text-slate-500">
                          {rev.rating_teaching}/{rev.rating_punctuality}/{rev.rating_material}
                        </span>
                      </p>
                      <p dir="auto" className="text-slate-700">{rev.comment}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void adminDeleteReview(rev.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('deleteListingBtn')}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
            {hasMoreReviews && onLoadMoreReviews && (
              <div className="p-3 border-t border-slate-100 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMoreReviews}
                  onClick={() => void onLoadMoreReviews()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
                >
                  {loadingMoreReviews && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                  )}
                  <span>{loadingMoreReviews ? t('loadingMoreBtn') : t('loadMoreBtn')}</span>
                </button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">
                {t('marketplaceRatingsTabTitle')} ({marketplaceRatings.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {marketplaceRatings.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">{t('noRatingsYet')}</p>
              ) : (
                marketplaceRatings.map((mr) => (
                  <div key={mr.id} className="p-4 flex items-start justify-between gap-4 text-xs">
                    <div className="space-y-1 min-w-0">
                      <p dir="auto" className="font-bold text-slate-900">
                        {mr.rater_name} ·{' '}
                        <span className="text-amber-700 font-mono-tabular">{mr.stars}/5 ★</span> ·{' '}
                        <span className="text-slate-500">
                          {mr.target_type === 'listing' ? t('listingRatingLabel') : t('providerRatingLabel')}
                        </span>
                      </p>
                      {mr.comment && <p dir="auto" className="text-slate-700 break-words">{mr.comment}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteMarketplaceRating(mr.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('deleteListingBtn')}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
            {hasMoreMarketplaceRatings && onLoadMoreMarketplaceRatings && (
              <div className="p-3 border-t border-slate-100 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMoreMarketplaceRatings}
                  onClick={() => void onLoadMoreMarketplaceRatings()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
                >
                  {loadingMoreMarketplaceRatings && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                  )}
                  <span>
                    {loadingMoreMarketplaceRatings ? t('loadingMoreBtn') : t('loadMoreBtn')}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: All Chats & Activity Logs */}
      {tab === 'logs' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">
                {t('admNegotiationChatsTitle', { count: chats.length })}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColChatListing')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColChatParticipants')}</th>
                    <th className="py-3 px-4 text-start font-semibold">{t('admColChatStatusPrice')}</th>
                    <th className="py-3 px-4 text-end font-semibold">{t('admColChatAction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {chats.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        {t('admNoChats')}
                      </td>
                    </tr>
                  ) : (
                    chats.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td dir="auto" className="py-3 px-4 font-semibold text-slate-900">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{c.listing_title}</span>
                            {(c.student_hidden || c.provider_hidden) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                {[
                                  c.student_hidden ? t('admStudentHiddenFlag') : '',
                                  c.provider_hidden ? t('admProviderHiddenFlag') : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td dir="auto" className="py-3 px-4">
                          {c.student_name} ↔ {c.provider_name}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular">
                          {getLocalizedStatusLabel(c.agreement_status, lang)} · {c.agreed_price}{' '}
                          {c.agreed_currency || 'EGP'} ({c.agreed_sessions_count})
                        </td>
                        <td className="py-3 px-4 text-end">
                          <button
                            type="button"
                            onClick={() => openAuditModal({ kind: 'chat_party', chat: c })}
                            title={t('admPartyVisibilityTitle')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t('admPartyVisibilityBtn')}</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <ActivityLogsPanel
            mode="admin"
            lang={lang}
            title={t('activityLogsTitle')}
            logs={mergedActivityLogs}
            users={users}
            hasMoreOlder={hasMoreActivityLogs && mergedActivityLogs.length >= 250}
            loadingOlder={loadingOlderActivityLogs}
            onLoadOlder={() => void handleLoadOlderActivityLogs()}
          />
        </div>
      )}

      {/* TAB: App Updates & Releases (Each setting saves independently) */}
      {tab === 'updates' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <Sparkles className="w-5 h-5 text-teal-700 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  {t('admUpdatesHeaderTitle')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('admUpdatesHeaderDesc')}
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-mono-tabular text-slate-700 shrink-0">
              <span>{t('admBundledBuildLabel')}</span>
              <span className="font-bold text-teal-800">v{APP_VERSION}</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-teal-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{t('admSubscriberSafetyTitle')}</span>
              </p>
              <p className="text-teal-900 leading-relaxed">
                {t('admSubscriberSafetyDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={downloadingFullBackup}
              onClick={() => void handleDownloadBackup()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-teal-300 hover:bg-teal-100 text-teal-900 text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
            >
              {downloadingFullBackup ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {downloadingFullBackup ? t('admDownloadingShort') : t('admSaveBackupShortBtn')}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Setting: Latest Version */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admLatestVersionLabel')}
                </label>
                <SafeInput
                  ref={latestVersionRef}
                  type="text"
                  value={releaseDraft.latest_version}
                  onValueChange={(val) =>
                    setReleaseDraft((p) => ({ ...p, latest_version: val }))
                  }
                  placeholder="1.2.0"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono-tabular focus:outline-none focus:border-teal-600"
                />
                <p className="text-[11px] text-slate-500">
                  {t('admLatestVersionHint')}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('latest_version')}</div>
                {renderSaveButton(
                  'latest_version',
                  () =>
                    void saveReleaseSetting('latest_version', {
                      latest_version: flushFieldValue(
                        latestVersionRef,
                        releaseDraft.latest_version
                      ).trim(),
                    }),
                  releaseDraft.latest_version !== appReleaseConfig.latest_version
                )}
              </div>
            </div>

            {/* Setting: Minimum Supported Version */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admMinSupportedLabel')}
                </label>
                <SafeInput
                  ref={minSupportedVersionRef}
                  type="text"
                  value={releaseDraft.min_supported_version}
                  onValueChange={(val) =>
                    setReleaseDraft((p) => ({ ...p, min_supported_version: val }))
                  }
                  placeholder="1.0.0"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono-tabular focus:outline-none focus:border-teal-600"
                />
                <p className="text-[11px] text-slate-500">
                  {t('admMinSupportedHint')}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('min_supported_version')}</div>
                {renderSaveButton(
                  'min_supported_version',
                  () =>
                    void saveReleaseSetting('min_supported_version', {
                      min_supported_version: flushFieldValue(
                        minSupportedVersionRef,
                        releaseDraft.min_supported_version
                      ).trim(),
                    }),
                  releaseDraft.min_supported_version !== appReleaseConfig.min_supported_version
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Setting: Force Mandatory Update */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={releaseDraft.force_update}
                  onChange={(e) =>
                    setReleaseDraft((p) => ({ ...p, force_update: e.target.checked }))
                  }
                  className="mt-1 accent-teal-700"
                />
                <div className="text-xs space-y-1">
                  <span className="font-bold text-slate-900 block">
                    {t('admForceUpdateLabel')}
                  </span>
                  <span className="text-slate-600 block">
                    {t('admForceUpdateHint')}
                  </span>
                </div>
              </label>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('force_update')}</div>
                {renderSaveButton(
                  'force_update',
                  () =>
                    void saveReleaseSetting('force_update', {
                      force_update: releaseDraft.force_update,
                    }),
                  releaseDraft.force_update !== appReleaseConfig.force_update
                )}
              </div>
            </div>

            {/* Setting: Web Reload Recommended */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={releaseDraft.web_reload_recommended}
                  onChange={(e) =>
                    setReleaseDraft((p) => ({ ...p, web_reload_recommended: e.target.checked }))
                  }
                  className="mt-1 accent-teal-700"
                />
                <div className="text-xs space-y-1">
                  <span className="font-bold text-slate-900 block">
                    {t('admRecommendWebReloadLabel')}
                  </span>
                  <span className="text-slate-600 block">
                    {t('admRecommendWebReloadHint')}
                  </span>
                </div>
              </label>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('web_reload_recommended')}</div>
                {renderSaveButton(
                  'web_reload_recommended',
                  () =>
                    void saveReleaseSetting('web_reload_recommended', {
                      web_reload_recommended: releaseDraft.web_reload_recommended,
                    }),
                  releaseDraft.web_reload_recommended !== appReleaseConfig.web_reload_recommended
                )}
              </div>
            </div>
          </div>

          {/* Setting: Android Update URL */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                {t('admAndroidUpdateUrlLabel')}
              </label>
              <SafeInput
                ref={androidUpdateUrlRef}
                type="url"
                value={releaseDraft.android_update_url}
                onValueChange={(val) =>
                  setReleaseDraft((p) => ({ ...p, android_update_url: val }))
                }
                placeholder="https://play.google.com/store/apps/details?id=com.sila.edu"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono-tabular focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
              <div className="min-w-0">{renderSettingFeedback('android_update_url')}</div>
              {renderSaveButton(
                'android_update_url',
                () =>
                  void saveReleaseSetting('android_update_url', {
                    android_update_url: flushFieldValue(
                      androidUpdateUrlRef,
                      releaseDraft.android_update_url
                    ).trim(),
                  }),
                releaseDraft.android_update_url !== appReleaseConfig.android_update_url
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Setting: Arabic Release Notes */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admReleaseNotesArLabel')}
                </label>
                <SafeTextarea
                  ref={releaseNotesArRef}
                  rows={3}
                  value={releaseDraft.release_notes_ar}
                  onValueChange={(val) =>
                    setReleaseDraft((p) => ({ ...p, release_notes_ar: val }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('release_notes_ar')}</div>
                {renderSaveButton(
                  'release_notes_ar',
                  () =>
                    void saveReleaseSetting('release_notes_ar', {
                      release_notes_ar: flushFieldValue(
                        releaseNotesArRef,
                        releaseDraft.release_notes_ar
                      ).trim(),
                    }),
                  releaseDraft.release_notes_ar !== appReleaseConfig.release_notes_ar
                )}
              </div>
            </div>

            {/* Setting: English Release Notes */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admReleaseNotesEnLabel')}
                </label>
                <SafeTextarea
                  ref={releaseNotesEnRef}
                  rows={3}
                  value={releaseDraft.release_notes_en}
                  onValueChange={(val) =>
                    setReleaseDraft((p) => ({ ...p, release_notes_en: val }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <div className="min-w-0">{renderSettingFeedback('release_notes_en')}</div>
                {renderSaveButton(
                  'release_notes_en',
                  () =>
                    void saveReleaseSetting('release_notes_en', {
                      release_notes_en: flushFieldValue(
                        releaseNotesEnRef,
                        releaseDraft.release_notes_en
                      ).trim(),
                    }),
                  releaseDraft.release_notes_en !== appReleaseConfig.release_notes_en
                )}
              </div>
            </div>
          </div>

          {/* Critical / Mandatory Update Reason (AR & EN) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-amber-950 block">
                  {t('admCriticalReasonArLabel')}
                </label>
                <SafeTextarea
                  ref={criticalReasonArRef}
                  rows={2}
                  value={releaseDraft.critical_reason_ar || ''}
                  onValueChange={(val) =>
                    setReleaseDraft((p) => ({ ...p, critical_reason_ar: val }))
                  }
                  placeholder={t('admCriticalReasonArPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-amber-200 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/60">
                <div className="min-w-0">{renderSettingFeedback('critical_reason_ar')}</div>
                {renderSaveButton(
                  'critical_reason_ar',
                  () =>
                    void saveReleaseSetting('critical_reason_ar', {
                      critical_reason_ar: flushFieldValue(
                        criticalReasonArRef,
                        releaseDraft.critical_reason_ar || ''
                      ).trim(),
                    }),
                  (releaseDraft.critical_reason_ar || '') !==
                    (appReleaseConfig.critical_reason_ar || '')
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-amber-950 block">
                  {t('admCriticalReasonEnLabel')}
                </label>
                <SafeTextarea
                  ref={criticalReasonEnRef}
                  rows={2}
                  value={releaseDraft.critical_reason_en || ''}
                  onValueChange={(val) =>
                    setReleaseDraft((p) => ({ ...p, critical_reason_en: val }))
                  }
                  placeholder={t('admCriticalReasonEnPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-amber-200 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/60">
                <div className="min-w-0">{renderSettingFeedback('critical_reason_en')}</div>
                {renderSaveButton(
                  'critical_reason_en',
                  () =>
                    void saveReleaseSetting('critical_reason_en', {
                      critical_reason_en: flushFieldValue(
                        criticalReasonEnRef,
                        releaseDraft.critical_reason_en || ''
                      ).trim(),
                    }),
                  (releaseDraft.critical_reason_en || '') !==
                    (appReleaseConfig.critical_reason_en || '')
                )}
              </div>
            </div>
          </div>

          {/* Live Version Enforcement Matrix Preview */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                {t('admReleaseMatrixTitle')}
              </p>
              {compareVersions(
                releaseDraft.min_supported_version || '1.0.0',
                releaseDraft.latest_version || '1.0.0'
              ) > 0 && (
                <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                  {t('admMinExceedsLatestWarn')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
              {[APP_VERSION, '1.0.0', releaseDraft.latest_version || APP_VERSION]
                .filter((v, idx, arr) => arr.indexOf(v) === idx)
                .map((sampleVer) => {
                  const belowMin =
                    compareVersions(sampleVer, releaseDraft.min_supported_version || '1.0.0') < 0;
                  const outdated =
                    compareVersions(sampleVer, releaseDraft.latest_version || APP_VERSION) < 0;
                  const mandatory = belowMin || (releaseDraft.force_update && outdated);
                  return (
                    <div
                      key={sampleVer}
                      className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono-tabular font-bold text-slate-800">
                        v{sampleVer}
                        {sampleVer === APP_VERSION ? t('admCurrentVersionBadge') : ''}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          mandatory
                            ? 'bg-red-100 text-red-800'
                            : outdated
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {mandatory
                          ? t('admRuleMandatoryBlock')
                          : outdated
                          ? t('admRuleOptionalUpdate')
                          : t('admRuleAllowed')}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>

          {appReleaseConfig.updated_at && (
            <div className="text-[11px] text-slate-500 pt-1">
              {`${t('admLastUpdatedPrefix')} ${formatDateTime(appReleaseConfig.updated_at, lang)}`}
            </div>
          )}
        </div>
      )}

      {/* TAB: Contact Us & Social Media Links (Admin-Only URLs, Icon-Only for Users) */}
      {tab === 'contact' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <Headphones className="w-5 h-5 text-teal-700 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  {t('admContactSectionTitle')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {t('admContactSectionDesc')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {renderSettingFeedback('contact_all')}
              {renderSaveButton(
                'contact_all',
                () =>
                  void saveContactLinkSetting('contact_all', {
                    facebook_url: (contactInputRefs.current.facebook_url?.value ?? contactDraft.facebook_url).trim(),
                    instagram_url: (contactInputRefs.current.instagram_url?.value ?? contactDraft.instagram_url).trim(),
                    x_url: (contactInputRefs.current.x_url?.value ?? contactDraft.x_url).trim(),
                    youtube_url: (contactInputRefs.current.youtube_url?.value ?? contactDraft.youtube_url).trim(),
                    tiktok_url: (contactInputRefs.current.tiktok_url?.value ?? contactDraft.tiktok_url).trim(),
                    linkedin_url: (contactInputRefs.current.linkedin_url?.value ?? contactDraft.linkedin_url).trim(),
                    telegram_url: (contactInputRefs.current.telegram_url?.value ?? contactDraft.telegram_url).trim(),
                    whatsapp_url: (contactInputRefs.current.whatsapp_url?.value ?? contactDraft.whatsapp_url).trim(),
                    support_email: (contactInputRefs.current.support_email?.value ?? contactDraft.support_email).trim(),
                  }),
                JSON.stringify({
                  ...contactDraft,
                  updated_by: undefined,
                  updated_at: undefined,
                }) !==
                  JSON.stringify({
                    ...contactLinksConfig,
                    updated_by: undefined,
                    updated_at: undefined,
                  }),
                t('admSaveAllLinksBtn')
              )}
            </div>
          </div>

          {/* Live User Preview (Icons Only) */}
          <div className="p-4 rounded-xl bg-teal-50/60 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-bold text-teal-950">
                {t('admContactPreviewTitle')}
              </p>
              <p className="text-[11px] text-teal-800">
                {t('admContactEmptyHint')}
              </p>
            </div>
            <div className="shrink-0">
              <SocialIconsBar config={contactLinksConfig} size="sm" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SOCIAL_PLATFORMS.map((platform) => {
              const Icon = platform.Icon;
              const fieldKey = platform.field;
              const currentSavedVal = String(contactLinksConfig[fieldKey] || '');
              const draftVal = String(contactDraft[fieldKey] || '');
              const isConfigured = Boolean(currentSavedVal.trim());
              const isDirty = draftVal !== currentSavedVal;
              const placeholder =
                platform.id === 'whatsapp'
                  ? t('admPlaceholderWhatsapp')
                  : platform.id === 'telegram'
                  ? t('admPlaceholderTelegram')
                  : platform.id === 'email'
                  ? 'support@sila-edu.com'
                  : `https://${platform.id === 'x' ? 'x' : platform.id}.com/yourpage`;

              return (
                <div
                  key={platform.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${platform.brandClass}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {t(platform.labelKey)}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        isConfigured
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {isConfigured ? t('admSocialShownBadge') : t('admSocialHiddenBadge')}
                    </span>
                  </div>

                  <SafeInput
                    ref={(el) => {
                      contactInputRefs.current[fieldKey] = el;
                    }}
                    type={platform.id === 'email' ? 'email' : 'text'}
                    value={draftVal}
                    onValueChange={(val) =>
                      setContactDraft((prev) => ({
                        ...prev,
                        [fieldKey]: val,
                      }))
                    }
                    placeholder={placeholder}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono-tabular focus:outline-none focus:border-teal-600"
                  />

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                    <div className="min-w-0">
                      {renderSettingFeedback(`contact_${fieldKey}`)}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {draftVal.trim() !== '' && (
                        <button
                          type="button"
                          disabled={savingSettingKey !== null}
                          onClick={() => {
                            setContactDraft((prev) => ({ ...prev, [fieldKey]: '' }));
                            void saveContactLinkSetting(`contact_${fieldKey}`, {
                              [fieldKey]: '',
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {t('recBackupClearLabel')}
                        </button>
                      )}
                      {renderSaveButton(
                        `contact_${fieldKey}`,
                        () =>
                          void saveContactLinkSetting(`contact_${fieldKey}`, {
                            [fieldKey]: (
                              contactInputRefs.current[fieldKey]?.value ?? draftVal
                            ).trim(),
                          }),
                        isDirty
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {contactLinksConfig.updated_at && (
            <div className="text-[11px] text-slate-500 pt-1">
              {`${t('admLastUpdatedPrefix')} ${formatDateTime(contactLinksConfig.updated_at, lang)}`}
            </div>
          )}
        </div>
      )}

      {/* TAB: Remote Feature Flags & Remote Variables (Phase 1) */}
      {tab === 'flags' && (
        <div className="space-y-6 min-w-0">
          {/* Section A: Feature Flags with Percentage Rollout */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <ToggleLeft className="w-5 h-5 text-teal-700 shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900">
                    {t('admFlagsSectionTitle')}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    {t('admFlagsSectionDesc')}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-teal-50 border border-teal-200 text-[11px] font-bold text-teal-900 shrink-0">
                {t('admFlagsEnabledCount', {
                  enabled: FEATURE_FLAG_DESCRIPTORS.filter((d) => safeFlagsConfig.flags[d.key]?.enabled).length,
                  total: FEATURE_FLAG_DESCRIPTORS.length,
                })}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {FEATURE_FLAG_DESCRIPTORS.map((desc) => {
                const liveRule = safeFlagsConfig.flags[desc.key];
                const draftRule = flagsDraft.flags[desc.key] ?? liveRule;
                const feedbackKey = `flag_${desc.key}`;
                const isDirty =
                  draftRule.enabled !== liveRule.enabled ||
                  draftRule.rollout_percentage !== liveRule.rollout_percentage ||
                  (draftRule.disabled_message_ar || '') !==
                    (liveRule.disabled_message_ar || '') ||
                  (draftRule.disabled_message_en || '') !==
                    (liveRule.disabled_message_en || '');
                const categoryLabel =
                  desc.category === 'marketplace'
                    ? t('admFlagCatMarketplace')
                    : desc.category === 'workspace'
                    ? t('admFlagCatWorkspace')
                    : t('admFlagCatClassroom');

                return (
                  <div
                    key={desc.key}
                    className={`p-4 rounded-xl border space-y-3 min-w-0 transition-colors ${
                      draftRule.enabled
                        ? 'border-slate-200 bg-slate-50/70'
                        : 'border-amber-300 bg-amber-50/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                            {categoryLabel}
                          </span>
                          <span className="text-[10px] font-mono-tabular text-slate-500">
                            {desc.key}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">
                          {getFeatureFlagTitle(desc, lang)}
                        </h3>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {getFeatureFlagDescription(desc, lang)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setFlagsDraft((prev) => ({
                            ...prev,
                            flags: {
                              ...prev.flags,
                              [desc.key]: {
                                ...(prev.flags[desc.key] ?? liveRule),
                                enabled: !draftRule.enabled,
                              },
                            },
                          }))
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                          draftRule.enabled
                            ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                            : 'bg-red-600 text-white hover:bg-red-700'
                        }`}
                      >
                        {draftRule.enabled ? t('admFlagEnabledBadge') : t('admFlagDisabledBadge')}
                      </button>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700">
                          {t('admFlagRolloutLabel')}
                        </span>
                        <span className="font-mono-tabular font-bold text-teal-800">
                          {draftRule.rollout_percentage}%
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          disabled={!draftRule.enabled}
                          value={draftRule.rollout_percentage}
                          onChange={(e) => {
                            const pct = getSafeRemoteNumber(e.target.value, 100, 0, 100);
                            setFlagsDraft((prev) => ({
                              ...prev,
                              flags: {
                                ...prev.flags,
                                [desc.key]: {
                                  ...(prev.flags[desc.key] ?? liveRule),
                                  rollout_percentage: pct,
                                },
                              },
                            }));
                          }}
                          className="flex-1 accent-teal-700 disabled:opacity-40"
                        />
                        <input
                          type="number"
                          min={0}
                          max={100}
                          disabled={!draftRule.enabled}
                          value={draftRule.rollout_percentage}
                          onChange={(e) => {
                            const pct = getSafeRemoteNumber(e.target.value, 0, 0, 100);
                            setFlagsDraft((prev) => ({
                              ...prev,
                              flags: {
                                ...prev.flags,
                                [desc.key]: {
                                  ...(prev.flags[desc.key] ?? liveRule),
                                  rollout_percentage: pct,
                                },
                              },
                            }));
                          }}
                          className="w-16 px-2 py-1 rounded border border-slate-300 text-xs font-mono-tabular text-center bg-white disabled:opacity-40"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 block">
                          {t('admFlagDisabledMsgArLabel')}
                        </label>
                        <SafeInput
                          ref={(el) => {
                            flagMsgArRefs.current[desc.key] = el;
                          }}
                          type="text"
                          value={draftRule.disabled_message_ar || ''}
                          onValueChange={(val) =>
                            setFlagsDraft((prev) => ({
                              ...prev,
                              flags: {
                                ...prev.flags,
                                [desc.key]: {
                                  ...(prev.flags[desc.key] ?? liveRule),
                                  disabled_message_ar: val,
                                },
                              },
                            }))
                          }
                          placeholder={t('admFlagDisabledPlaceholder')}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 block">
                          {t('admFlagDisabledMsgEnLabel')}
                        </label>
                        <SafeInput
                          ref={(el) => {
                            flagMsgEnRefs.current[desc.key] = el;
                          }}
                          type="text"
                          value={draftRule.disabled_message_en || ''}
                          onValueChange={(val) =>
                            setFlagsDraft((prev) => ({
                              ...prev,
                              flags: {
                                ...prev.flags,
                                [desc.key]: {
                                  ...(prev.flags[desc.key] ?? liveRule),
                                  disabled_message_en: val,
                                },
                              },
                            }))
                          }
                          placeholder={t('admFlagDisabledPlaceholder')}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                      <div className="min-w-0">{renderSettingFeedback(feedbackKey)}</div>
                      {renderSaveButton(
                        feedbackKey,
                        () => {
                          const msgAr = (
                            flagMsgArRefs.current[desc.key]?.value ??
                            draftRule.disabled_message_ar ??
                            ''
                          ).trim();
                          const msgEn = (
                            flagMsgEnRefs.current[desc.key]?.value ??
                            draftRule.disabled_message_en ??
                            ''
                          ).trim();
                          void saveFeatureFlagSetting(feedbackKey, desc.key, {
                            enabled: draftRule.enabled,
                            rollout_percentage: getSafeRemoteNumber(
                              draftRule.rollout_percentage,
                              100,
                              0,
                              100
                            ),
                            disabled_message_ar: msgAr,
                            disabled_message_en: msgEn,
                          });
                        },
                        isDirty
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section B: Remote Announcement Banner */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <Megaphone className="w-5 h-5 text-teal-700 shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900">
                    {t('admBannerSectionTitle')}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('admBannerSectionDesc')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setVarsDraft((prev) => ({
                    ...prev,
                    announcement_enabled: !prev.announcement_enabled,
                  }))
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                  varsDraft.announcement_enabled
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                {varsDraft.announcement_enabled
                  ? t('admBannerEnabledBadge')
                  : t('admBannerHiddenBadge')}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">
                {t('admBannerToneLabel')}
              </span>
              {(
                [
                  ['info', t('admBannerToneInfo')],
                  ['warning', t('admBannerToneWarning')],
                  ['success', t('admBannerToneSuccess')],
                ] as Array<[RemoteAnnouncementTone, string]>
              ).map(([toneKey, label]) => (
                <button
                  key={toneKey}
                  type="button"
                  onClick={() =>
                    setVarsDraft((prev) => ({ ...prev, announcement_tone: toneKey }))
                  }
                  className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                    varsDraft.announcement_tone === toneKey
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admBannerTextArLabel')}
                </label>
                <SafeTextarea
                  ref={announcementTextArRef}
                  rows={2}
                  value={varsDraft.announcement_text_ar}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, announcement_text_ar: val }))
                  }
                  placeholder={t('admBannerTextArPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admBannerTextEnLabel')}
                </label>
                <SafeTextarea
                  ref={announcementTextEnRef}
                  rows={2}
                  value={varsDraft.announcement_text_en}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, announcement_text_en: val }))
                  }
                  placeholder={t('admBannerTextEnPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admBannerUrlLabel')}
                </label>
                <SafeInput
                  ref={announcementLinkUrlRef}
                  type="url"
                  value={varsDraft.announcement_link_url}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, announcement_link_url: val }))
                  }
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono-tabular focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admBannerLinkLabelAr')}
                </label>
                <SafeInput
                  ref={announcementLinkLabelArRef}
                  type="text"
                  value={varsDraft.announcement_link_label_ar}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, announcement_link_label_ar: val }))
                  }
                  placeholder={t('admBannerLinkLabelArPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admBannerLinkLabelEn')}
                </label>
                <SafeInput
                  ref={announcementLinkLabelEnRef}
                  type="text"
                  value={varsDraft.announcement_link_label_en}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, announcement_link_label_en: val }))
                  }
                  placeholder={t('admBannerLinkLabelEnPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="min-w-0">{renderSettingFeedback('vars_announcement')}</div>
              {renderSaveButton(
                'vars_announcement',
                () =>
                  void saveRemoteVarsSetting('vars_announcement', {
                    announcement_enabled: varsDraft.announcement_enabled,
                    announcement_tone: varsDraft.announcement_tone,
                    announcement_text_ar: flushFieldValue(
                      announcementTextArRef,
                      varsDraft.announcement_text_ar
                    ).trim(),
                    announcement_text_en: flushFieldValue(
                      announcementTextEnRef,
                      varsDraft.announcement_text_en
                    ).trim(),
                    announcement_link_url: flushFieldValue(
                      announcementLinkUrlRef,
                      varsDraft.announcement_link_url
                    ).trim(),
                    announcement_link_label_ar: flushFieldValue(
                      announcementLinkLabelArRef,
                      varsDraft.announcement_link_label_ar
                    ).trim(),
                    announcement_link_label_en: flushFieldValue(
                      announcementLinkLabelEnRef,
                      varsDraft.announcement_link_label_en
                    ).trim(),
                  }),
                varsDraft.announcement_enabled !== safeVarsConfig.announcement_enabled ||
                  varsDraft.announcement_tone !== safeVarsConfig.announcement_tone ||
                  varsDraft.announcement_text_ar !== safeVarsConfig.announcement_text_ar ||
                  varsDraft.announcement_text_en !== safeVarsConfig.announcement_text_en ||
                  varsDraft.announcement_link_url !== safeVarsConfig.announcement_link_url ||
                  varsDraft.announcement_link_label_ar !==
                    safeVarsConfig.announcement_link_label_ar ||
                  varsDraft.announcement_link_label_en !==
                    safeVarsConfig.announcement_link_label_en
              )}
            </div>
          </div>

          {/* Section C: Dynamic Usage Limits */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
              <SlidersHorizontal className="w-5 h-5 text-teal-700 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {t('admLimitsSectionTitle')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('admLimitsSectionDesc')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(
                [
                  {
                    key: 'max_active_listings_per_user',
                    ref: limitMaxListingsRef,
                    labelKey: 'admLimitMaxListings',
                    bounds: REMOTE_LIMIT_BOUNDS.max_active_listings_per_user,
                  },
                  {
                    key: 'max_comments_per_listing',
                    ref: limitMaxCommentsRef,
                    labelKey: 'admLimitMaxComments',
                    bounds: REMOTE_LIMIT_BOUNDS.max_comments_per_listing,
                  },
                  {
                    key: 'max_group_members',
                    ref: limitMaxGroupMembersRef,
                    labelKey: 'admLimitMaxGroupMembers',
                    bounds: REMOTE_LIMIT_BOUNDS.max_group_members,
                  },
                  {
                    key: 'max_attachment_mb',
                    ref: limitMaxAttachmentMbRef,
                    labelKey: 'admLimitMaxAttachmentMb',
                    bounds: REMOTE_LIMIT_BOUNDS.max_attachment_mb,
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.key}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5"
                >
                  <label className="text-xs font-semibold text-slate-800 block">
                    {t(item.labelKey)}
                  </label>
                  <SafeInput
                    ref={item.ref}
                    type="number"
                    min={item.bounds.min}
                    max={item.bounds.max}
                    value={limitInputsDraft[item.key]}
                    onValueChange={(val) =>
                      setLimitInputsDraft((prev) => ({ ...prev, [item.key]: val }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono-tabular focus:outline-none focus:border-teal-600"
                  />
                  <p className="text-[11px] text-slate-500 font-mono-tabular">
                    {t('admLimitAllowedRange', {
                      min: item.bounds.min,
                      max: item.bounds.max,
                      current: safeVarsConfig[item.key],
                    })}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="min-w-0">{renderSettingFeedback('vars_limits')}</div>
              {renderSaveButton(
                'vars_limits',
                () =>
                  void saveRemoteVarsSetting('vars_limits', {
                    max_active_listings_per_user: getSafeRemoteNumber(
                      flushFieldValue(
                        limitMaxListingsRef,
                        limitInputsDraft.max_active_listings_per_user
                      ),
                      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.fallback,
                      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.min,
                      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.max
                    ),
                    max_comments_per_listing: getSafeRemoteNumber(
                      flushFieldValue(
                        limitMaxCommentsRef,
                        limitInputsDraft.max_comments_per_listing
                      ),
                      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
                      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.min,
                      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.max
                    ),
                    max_group_members: getSafeRemoteNumber(
                      flushFieldValue(
                        limitMaxGroupMembersRef,
                        limitInputsDraft.max_group_members
                      ),
                      REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
                      REMOTE_LIMIT_BOUNDS.max_group_members.min,
                      REMOTE_LIMIT_BOUNDS.max_group_members.max
                    ),
                    max_attachment_mb: getSafeRemoteNumber(
                      flushFieldValue(
                        limitMaxAttachmentMbRef,
                        limitInputsDraft.max_attachment_mb
                      ),
                      REMOTE_LIMIT_BOUNDS.max_attachment_mb.fallback,
                      REMOTE_LIMIT_BOUNDS.max_attachment_mb.min,
                      REMOTE_LIMIT_BOUNDS.max_attachment_mb.max
                    ),
                  }),
                limitInputsDraft.max_active_listings_per_user !==
                  String(safeVarsConfig.max_active_listings_per_user) ||
                  limitInputsDraft.max_comments_per_listing !==
                    String(safeVarsConfig.max_comments_per_listing) ||
                  limitInputsDraft.max_group_members !==
                    String(safeVarsConfig.max_group_members) ||
                  limitInputsDraft.max_attachment_mb !== String(safeVarsConfig.max_attachment_mb),
                t('admSaveLimitsBtn')
              )}
            </div>
          </div>

          {/* Section D: Marketplace Notice & Safe External Links */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
              <Globe className="w-5 h-5 text-teal-700 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {t('admMarketNoticeLinksTitle')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('admMarketNoticeLinksDesc')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admMarketNoticeArLabel')}
                </label>
                <SafeTextarea
                  ref={marketplaceNoticeArRef}
                  rows={2}
                  value={varsDraft.marketplace_notice_ar}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, marketplace_notice_ar: val }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admMarketNoticeEnLabel')}
                </label>
                <SafeTextarea
                  ref={marketplaceNoticeEnRef}
                  rows={2}
                  value={varsDraft.marketplace_notice_en}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, marketplace_notice_en: val }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admHelpCenterUrlLabel')}
                </label>
                <SafeInput
                  ref={helpCenterUrlRef}
                  type="url"
                  value={varsDraft.help_center_url}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, help_center_url: val }))
                  }
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono-tabular focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  {t('admCommunityUrlLabel')}
                </label>
                <SafeInput
                  ref={communityUrlRef}
                  type="url"
                  value={varsDraft.community_url}
                  onValueChange={(val) =>
                    setVarsDraft((prev) => ({ ...prev, community_url: val }))
                  }
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono-tabular focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="min-w-0">{renderSettingFeedback('vars_links_notice')}</div>
              {renderSaveButton(
                'vars_links_notice',
                () =>
                  void saveRemoteVarsSetting('vars_links_notice', {
                    marketplace_notice_ar: flushFieldValue(
                      marketplaceNoticeArRef,
                      varsDraft.marketplace_notice_ar
                    ).trim(),
                    marketplace_notice_en: flushFieldValue(
                      marketplaceNoticeEnRef,
                      varsDraft.marketplace_notice_en
                    ).trim(),
                    help_center_url: flushFieldValue(
                      helpCenterUrlRef,
                      varsDraft.help_center_url
                    ).trim(),
                    community_url: flushFieldValue(
                      communityUrlRef,
                      varsDraft.community_url
                    ).trim(),
                  }),
                varsDraft.marketplace_notice_ar !== safeVarsConfig.marketplace_notice_ar ||
                  varsDraft.marketplace_notice_en !== safeVarsConfig.marketplace_notice_en ||
                  varsDraft.help_center_url !== safeVarsConfig.help_center_url ||
                  varsDraft.community_url !== safeVarsConfig.community_url
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: Platform Cloud Backups (Google Drive) */}
      {tab === 'backups' && (
        <GoogleDriveBackupPanel
          scope="platform"
          platformData={{
            subscriptionSettings,
            appReleaseConfig,
            contactLinksConfig,
            featureFlagsConfig: safeFlagsConfig,
            remoteVariablesConfig: safeVarsConfig,
            users,
            subscriptions,
            listings,
            enrollments,
            reviews,
            marketplaceRatings,
            chats,
            activityLogs,
          }}
        />
      )}

      {/* TAB: Subscribers Management Directory & Full Profile */}
      {tab === 'subscribers' && (
        <AdminSubscribersPanel
          users={users}
          subscriptions={subscriptions}
          listings={listings}
          subscriptionSettings={subscriptionSettings}
          auditLogs={auditLogs}
        />
      )}

      {/* TAB: Phase 3 User Data Inspection, Soft Deletion & Audit Log */}
      {tab === 'recovery' && (
        <AdminUserRecoveryPanel
          users={users}
          auditLogs={auditLogs}
          initialTargetUid={recoveryTargetUid}
          onClearInitialTargetUid={() => setRecoveryTargetUid('')}
        />
      )}

      {/* TAB 6: Platform Analytics */}
      {tab === 'analytics' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">{t('analyticsTab')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-lg border border-slate-200">
              <p className="text-slate-500">{t('admAnalyticsSectors')}</p>
              <p className="text-lg font-bold font-mono-tabular mt-1">
                {listings.filter((l) => l.sector === 'academic').length} /{' '}
                {listings.filter((l) => l.sector === 'vocational').length} /{' '}
                {listings.filter((l) => l.sector === 'soft_skills').length}
              </p>
            </div>
            <div className="p-4 rounded-lg border border-slate-200">
              <p className="text-slate-500">{t('admAnalyticsApprovedEnrollments')}</p>
              <p className="text-lg font-bold font-mono-tabular mt-1">
                {t('admAnalyticsOfCount', {
                  approved: enrollments.filter((e) => e.payment_status === 'approved').length,
                  total: enrollments.length,
                })}
              </p>
            </div>
            <div className="p-4 rounded-lg border border-slate-200">
              <p className="text-slate-500">{t('admAnalyticsCompletedSessions')}</p>
              <p className="text-lg font-bold font-mono-tabular mt-1">
                {enrollments.filter((e) => e.attendance_status === 'completed').length}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Inspected User Private Details Modal */}
      {inspectedUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 dir="auto" className="text-base font-bold text-slate-900 truncate">
                {inspectedUser.user.full_name ||
                  (inspectedUser.user.username
                    ? `@${inspectedUser.user.username}`
                    : inspectedUser.user.uid)}
              </h3>
              <button
                type="button"
                onClick={() => setInspectedUser(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">UID</span>
                <span className="font-mono-tabular text-slate-900 break-all text-end">
                  {inspectedUser.user.uid}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">{t('authUsernameLabel')}</span>
                <span dir="auto" className="font-mono-tabular text-slate-900 break-all text-end">
                  {inspectedUser.user.username ? `@${inspectedUser.user.username}` : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">{t('authEmailLabel')}</span>
                <span dir="auto" className="font-mono-tabular text-slate-900 break-all text-end">
                  {inspectedUser.privateInfo?.email || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">{t('authPhoneLabel')}</span>
                <span dir="auto" className="font-mono-tabular text-slate-900 break-all text-end">
                  {inspectedUser.privateInfo?.phone || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">{t('recoveryCodeLabel')}</span>
                <span dir="auto" className="font-mono-tabular font-semibold text-teal-800 break-all text-end">
                  {inspectedUser.privateInfo?.recovery_code || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">
                  {t('admLastLoginLabel')}
                </span>
                <span className="font-mono-tabular text-slate-900 text-end">
                  {(() => {
                    const dt =
                      inspectedUser.user.last_login_at ??
                      inspectedUser.privateInfo?.last_login_at;
                    return dt && isValidDate(dt) && dt.getTime() > 0
                      ? formatDateTime(dt, lang)
                      : '—';
                  })()}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">
                  {t('admAccountCreatedLabel')}
                </span>
                <span className="font-mono-tabular text-slate-900 text-end">
                  {inspectedUser.user.created_at &&
                  isValidDate(inspectedUser.user.created_at) &&
                  inspectedUser.user.created_at.getTime() > 0
                    ? formatDateTime(inspectedUser.user.created_at, lang)
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500 shrink-0">
                  {t('admEmailVerificationLabel')}
                </span>
                <span className="font-semibold text-slate-900 text-end">
                  {inspectedUser.user.email_verified
                    ? t('admVerifiedShort')
                    : t('admNotVerifiedYet')}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const targetUid = inspectedUser.user.uid;
                setInspectedUser(null);
                setRecoveryTargetUid(targetUid);
                setTab('recovery');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('admOpenRecoveryToolBtn')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Edit User Free Quota & Paid Credits Modal */}
      {quotaModalUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setQuotaModalUser(null)}
        >
          <form
            onSubmit={(e) => void handleSaveUserQuota(e)}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto min-w-0 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 dir="auto" className="text-base font-bold text-slate-900 truncate">
                  {quotaModalUser.full_name}
                </h3>
                <p className="text-xs text-slate-500">{t('setCustomFreeLimitLabel')}</p>
              </div>
              <button
                type="button"
                onClick={() => setQuotaModalUser(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700">
                {t('userFreeQuotaLabel')}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setQuotaOverrideMode('global')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    quotaOverrideMode === 'global'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {t('useGlobalDefaultLabel')} ({subscriptionSettings.free_listings_limit ?? 1})
                </button>
                <button
                  type="button"
                  onClick={() => setQuotaOverrideMode('custom')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    quotaOverrideMode === 'custom'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {t('admQuotaCustomZeroOpt')}
                </button>
              </div>
            </div>

            {quotaOverrideMode === 'custom' && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  {t('setCustomFreeLimitLabel')}
                </label>
                <SafeInput
                  ref={quotaOverrideValueRef}
                  type="text"
                  inputMode="numeric"
                  required
                  value={quotaOverrideValue}
                  onValueChange={setQuotaOverrideValue}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  {t('freeListingsUsedLabel')}
                </label>
                <SafeInput
                  ref={quotaUsedValueRef}
                  type="text"
                  inputMode="numeric"
                  required
                  value={quotaUsedValue}
                  onValueChange={setQuotaUsedValue}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  {t('admPaidListingCreditsLabel')}
                </label>
                <SafeInput
                  ref={quotaCreditsValueRef}
                  type="text"
                  inputMode="numeric"
                  required
                  value={quotaCreditsValue}
                  onValueChange={setQuotaCreditsValue}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                />
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-slate-700 block">
                {t('admQuotaAuditReasonLabel')}
              </label>
              <SafeTextarea
                ref={quotaReasonRef}
                rows={2}
                required
                value={quotaReason}
                onValueChange={setQuotaReason}
                placeholder={t('admQuotaAuditReasonPlaceholder')}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            {quotaError && <p dir="auto" className="text-xs text-red-600 font-medium">{quotaError}</p>}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={quotaSaving}
                className="flex-1 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {quotaSaving ? '...' : t('saveProfileBtn')}
              </button>
              <button
                type="button"
                onClick={() => setQuotaModalUser(null)}
                className="px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Account Moderation Modal (Suspend / Ban / Restore) */}
      {moderationModalUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setModerationModalUser(null)}
        >
          <form
            onSubmit={(e) => void handleSaveModeration(e)}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto min-w-0 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 dir="auto" className="text-base font-bold text-slate-900 truncate">
                  {moderationModalUser.full_name}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('admModModalTitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModerationModalUser(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['active', t('admModOptActive')],
                  ['suspended', t('admModOptSuspend')],
                  ['banned', t('admModOptBan')],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setModerationStatus(st)}
                  className={`py-2 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    moderationStatus === st
                      ? st === 'active'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : st === 'suspended'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-red-700 text-white border-red-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {moderationStatus === 'suspended' && (
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">
                  {t('subDirSuspensionDurationLabel')}
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['24h', '7d', '30d', 'indefinite'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setModerationDuration(preset)}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                        moderationDuration === preset
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {getLocalizedDurationPresetLabel(preset, lang)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {moderationStatus !== 'active' && (
              <>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    {t('admModReasonVisibleLabel')}
                  </label>
                  <SafeTextarea
                    ref={moderationReasonRef}
                    rows={3}
                    required
                    value={moderationReason}
                    onValueChange={setModerationReason}
                    placeholder={t('admModReasonPlaceholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={moderationHideListings}
                    onChange={(e) => setModerationHideListings(e.target.checked)}
                    className="mt-0.5 accent-teal-700"
                  />
                  <span className="text-slate-700">
                    {t('admModModerateAdsCheckbox')}
                  </span>
                </label>
              </>
            )}

            {moderationError && (
              <p dir="auto" className="text-xs text-red-600 font-medium">
                {moderationError}
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={moderationSaving}
                className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {moderationSaving ? '...' : t('admModApplyBtn')}
              </button>
              <button
                type="button"
                onClick={() => setModerationModalUser(null)}
                className="px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* User Plan, Role & Access Permissions Modal */}
      {accessModalUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setAccessModalUser(null)}
        >
          <form
            onSubmit={(e) => void handleSaveAccessModal(e)}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto min-w-0 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 dir="auto" className="text-base font-bold text-slate-900 truncate">
                  {accessModalUser.full_name}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('admAccessModalTitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccessModalUser(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('subDirRoleLabel')}
                </label>
                <select
                  value={accessRole}
                  disabled={accessModalUser.uid === adminUid}
                  onChange={(e) => setAccessRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium disabled:opacity-60"
                >
                  {(['student', 'parent', 'instructor', 'academy', 'super_admin'] as const).map(
                    (roleOpt) => (
                      <option key={roleOpt} value={roleOpt}>
                        {getLocalizedRoleLabel(roleOpt, lang)}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('verifyUserBtn')}
                </label>
                <button
                  type="button"
                  onClick={() => setAccessVerified((v) => !v)}
                  className={`w-full py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    accessVerified
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {accessVerified
                    ? t('subDirAccountVerifiedBadge')
                    : t('subDirAccountNotVerifiedBadge')}
                </button>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('subDirSubStatusLabel')}
                </label>
                <select
                  value={accessSubStatus}
                  onChange={(e) => setAccessSubStatus(e.target.value as SubscriptionStatus)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  {(['none', 'pending_approval', 'active', 'expired', 'rejected'] as const).map(
                    (subSt) => (
                      <option key={subSt} value={subSt}>
                        {getLocalizedStatusLabel(subSt, lang)}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('subDirSubPlanLabel')}
                </label>
                <select
                  value={accessSubPlan}
                  onChange={(e) => setAccessSubPlan(e.target.value as SubscriptionPlan)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  {(['none', 'per_listing', 'monthly', 'annual'] as const).map((planOpt) => (
                    <option key={planOpt} value={planOpt}>
                      {getLocalizedPlanLabel(planOpt, lang)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('admPaidListingCreditsLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={accessCredits}
                  onChange={(e) => setAccessCredits(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('subDirFreeOverrideLabel')}
                </label>
                <input
                  type="number"
                  min={-1}
                  max={1000}
                  value={accessFreeOverride}
                  onChange={(e) => setAccessFreeOverride(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                />
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-slate-700 block">
                {t('admQuotaAuditReasonLabel')}
              </label>
              <SafeTextarea
                ref={accessReasonRef}
                rows={2}
                required
                value={accessReason}
                onValueChange={setAccessReason}
                placeholder={t('admAccessModalReasonPlaceholder')}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            {accessError && (
              <p dir="auto" className="text-xs text-red-600 font-medium">
                {accessError}
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={accessSaving}
                className="flex-1 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {accessSaving ? '...' : t('saveProfileBtn')}
              </button>
              <button
                type="button"
                onClick={() => setAccessModalUser(null)}
                className="px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Targeted Notifications Composer Modal */}
      {notifyModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setNotifyModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSendTargetedNotification(e)}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto min-w-0 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className="w-5 h-5 text-teal-700 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    {t('admNotifyModalTitle')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {t('admNotifyMatchedCount', { count: matchedNotificationUserIds.length })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNotifyModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('admNotifyAudienceLabel')}
                </label>
                <select
                  value={notifyAudience}
                  onChange={(e) =>
                    setNotifyAudience(
                      e.target.value as
                        | 'single'
                        | 'all'
                        | 'students'
                        | 'parents'
                        | 'instructors'
                        | 'academies'
                        | 'subscribers'
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  <option value="all">{t('admNotifyAudAll')}</option>
                  <option value="single">{t('admNotifyAudSingle')}</option>
                  <option value="students">{t('admNotifyAudStudents')}</option>
                  <option value="parents">{t('admNotifyAudParents')}</option>
                  <option value="instructors">{t('admNotifyAudInstructors')}</option>
                  <option value="academies">{t('admNotifyAudAcademies')}</option>
                  <option value="subscribers">{t('admNotifyAudActiveSubs')}</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {t('admNotifyTargetTabLabel')}
                </label>
                <select
                  value={notifySection}
                  onChange={(e) =>
                    setNotifySection(e.target.value as AppNotification['target_section'])
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  <option value="marketplace">{t('admNotifyTabMarket')}</option>
                  <option value="workspace">{t('admNotifyTabWorkspace')}</option>
                  <option value="mypage">{t('admNotifyTabMyPage')}</option>
                  <option value="classroom">{t('admNotifyTabClassroom')}</option>
                </select>
              </div>
            </div>

            {notifyAudience === 'single' && (
              <div className="space-y-1 text-xs">
                <label className="font-semibold text-slate-700 block">
                  {t('admNotifyRecipientLabel')}
                </label>
                <select
                  value={notifyTargetUid}
                  onChange={(e) => setNotifyTargetUid(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.full_name} {u.username ? `(@${u.username})` : ''} —{' '}
                      {getLocalizedRoleLabel(u.role, lang)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1 text-xs">
              <label className="font-semibold text-slate-700 block">
                {t('admNotifyTitleLabel')}
              </label>
              <SafeInput
                ref={notifyTitleRef}
                type="text"
                required
                value={notifyTitle}
                onValueChange={setNotifyTitle}
                placeholder={t('admNotifyTitlePlaceholder')}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-semibold text-slate-700 block">
                {t('admNotifyBodyLabel')}
              </label>
              <SafeTextarea
                ref={notifyBodyRef}
                rows={4}
                required
                value={notifyBody}
                onValueChange={setNotifyBody}
                placeholder={t('admNotifyBodyPlaceholder')}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            {notifyFeedback && (
              <p
                dir="auto"
                className={`text-xs font-semibold ${
                  notifyFeedback.kind === 'ok' ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {notifyFeedback.msg}
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={notifySaving || matchedNotificationUserIds.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {notifySaving
                    ? t('admSendingShort')
                    : t('admSendCountBtn', { count: matchedNotificationUserIds.length })}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setNotifyModalOpen(false)}
                className="px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Phase 3 Audited Soft-Delete / Recovery / Single-Party Visibility Modal */}
      {auditModalTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setAuditModalTarget(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitAuditModal(e)}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto min-w-0 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {auditModalTarget.kind === 'user_archive'
                    ? t('admAuditTitleUserArchive')
                    : auditModalTarget.kind === 'user_recover'
                    ? t('admAuditTitleUserRecover')
                    : auditModalTarget.kind === 'user_role'
                    ? t('admAuditTitleUserRole')
                    : auditModalTarget.kind === 'user_verify'
                    ? t('admAuditTitleUserVerify')
                    : auditModalTarget.kind === 'user_quota_reset'
                    ? t('admAuditTitleQuotaReset')
                    : auditModalTarget.kind === 'sub_approve'
                    ? t('admAuditTitleSubApprove')
                    : auditModalTarget.kind === 'sub_reject'
                    ? t('admAuditTitleSubReject')
                    : auditModalTarget.kind === 'sub_expire'
                    ? t('admAuditTitleSubExpire')
                    : auditModalTarget.kind === 'sub_soft_delete'
                    ? t('admAuditTitleSubSoftDel')
                    : auditModalTarget.kind === 'sub_recover'
                    ? t('admAuditTitleSubRecover')
                    : auditModalTarget.kind === 'listing_soft_delete'
                    ? t('admAuditTitleLstSoftDel')
                    : auditModalTarget.kind === 'listing_recover'
                    ? t('admAuditTitleLstRecover')
                    : auditModalTarget.kind === 'listing_duration'
                    ? t('admAuditTitleLstDuration')
                    : auditModalTarget.kind === 'listing_status'
                    ? t('admAuditTitleLstStatus')
                    : auditModalTarget.kind === 'chat_party'
                    ? t('admAuditTitleChatParty')
                    : t('admAuditTitleEnrollParty')}
                </h3>
                <p dir="auto" className="text-xs text-slate-500 truncate">
                  {auditModalTarget.kind === 'user_archive' ||
                  auditModalTarget.kind === 'user_recover' ||
                  auditModalTarget.kind === 'user_role' ||
                  auditModalTarget.kind === 'user_verify' ||
                  auditModalTarget.kind === 'user_quota_reset'
                    ? auditModalTarget.user.full_name
                    : auditModalTarget.kind === 'sub_approve' ||
                      auditModalTarget.kind === 'sub_reject' ||
                      auditModalTarget.kind === 'sub_expire' ||
                      auditModalTarget.kind === 'sub_soft_delete' ||
                      auditModalTarget.kind === 'sub_recover'
                    ? `${auditModalTarget.subscription.user_name} (${getLocalizedPlanLabel(auditModalTarget.subscription.plan_type, lang)})`
                    : auditModalTarget.kind === 'listing_soft_delete' ||
                      auditModalTarget.kind === 'listing_recover' ||
                      auditModalTarget.kind === 'listing_duration' ||
                      auditModalTarget.kind === 'listing_status'
                    ? auditModalTarget.listing.title
                    : auditModalTarget.kind === 'chat_party'
                    ? auditModalTarget.chat.listing_title
                    : auditModalTarget.enrollment.listing_title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditModalTarget(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {auditPreviewMeta && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <p className="font-semibold text-slate-700">
                  {t('admAuditModalHeader')}
                </p>
                <p dir="auto" className="text-slate-800">{auditPreviewMeta.summary}</p>
                <p className="font-mono-tabular text-[10px] text-slate-500 break-all">
                  userId: {auditPreviewMeta.targetUid} · docId: {auditPreviewMeta.docId}
                </p>
                {auditPreviewMeta.blockedMsg && (
                  <p dir="auto" className="text-red-700 font-semibold pt-1">
                    {auditPreviewMeta.blockedMsg}
                  </p>
                )}
              </div>
            )}

            {auditModalTarget.kind === 'user_archive' && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                <p className="font-semibold">
                  {t('admAuditSoftDeleteOnlyBanner')}
                </p>
                <p>
                  {t('admAuditSoftDeleteOnlyDesc')}
                </p>
              </div>
            )}

            {(auditModalTarget.kind === 'chat_party' ||
              auditModalTarget.kind === 'enrollment_party') && (
              <div className="space-y-3 text-xs">
                <div className="p-2.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900">
                  {t('admAuditPartySafeBanner')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAuditModalPartyRole('student')}
                    className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                      auditModalPartyRole === 'student'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {t('admAuditStudentPartyOpt')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditModalPartyRole('provider')}
                    className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                      auditModalPartyRole === 'provider'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {t('admAuditProviderPartyOpt')}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAuditModalPartyAction('hide')}
                    className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                      auditModalPartyAction === 'hide'
                        ? 'bg-amber-700 text-white border-amber-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {t('admAuditSoftHidePartyBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditModalPartyAction('recover')}
                    className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                      auditModalPartyAction === 'recover'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {t('admAuditRecoverPartyBtn')}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-slate-700 block">
                {t('admAuditReasonLabel')}
              </label>
              <SafeTextarea
                ref={auditModalReasonRef}
                rows={3}
                required
                value={auditModalReason}
                onValueChange={setAuditModalReason}
                placeholder={t('admAuditReasonPlaceholder')}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            {auditModalError && (
              <p dir="auto" className="text-xs text-red-600 font-medium">
                {auditModalError}
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={auditModalSaving || Boolean(auditPreviewMeta?.blockedMsg)}
                className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {auditModalSaving ? '...' : t('admAuditConfirmBtn')}
              </button>
              <button
                type="button"
                onClick={() => setAuditModalTarget(null)}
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
