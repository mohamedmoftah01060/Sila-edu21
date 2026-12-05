import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  collection,
  doc,
  type DocumentData,
  limit,
  orderBy,
  query,
  type QueryDocumentSnapshot,
  where,
} from 'firebase/firestore';
import {
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  setReadAuditScreen,
} from './lib/firestoreReadAudit';
import { registerListener } from './lib/listenerRegistry';
import { useAppLifecycleState } from './lib/appLifecycle';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { AccountStatusGate } from './components/AccountStatusGate';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';
import { AutoBackupCoordinator } from './components/AutoBackupCoordinator';
import { ContactUsModal, SocialIconsBar } from './components/ContactUsModal';
import { DownloadStatusBanner } from './components/DownloadStatusBanner';
import { EmailVerificationGate } from './components/EmailVerificationGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LanguageSelectorModal } from './components/LanguageSelectorModal';
import type { LegalDocTab } from './components/LegalPoliciesModal';
import { MarketplaceView } from './components/MarketplaceView';
import { AppSection, Navbar } from './components/Navbar';
import { NotificationPermissionBanner } from './components/NotificationPermissionBanner';
import { SilaLogo } from './components/SilaLogo';
import { StartupSplashScreen } from './components/StartupSplashScreen';
import type { WorkspaceTab } from './components/WorkspaceView';

const InitialPermissionsModal = lazy(() =>
  import('./components/InitialPermissionsModal').then((m) => ({
    default: m.InitialPermissionsModal,
  }))
);

const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const ClassroomView = lazy(() =>
  import('./components/ClassroomView').then((m) => ({ default: m.ClassroomView }))
);
const GroupInvitePreviewModal = lazy(() =>
  import('./components/GroupInvitePreviewModal').then((m) => ({
    default: m.GroupInvitePreviewModal,
  }))
);
const LegalPoliciesModal = lazy(() =>
  import('./components/LegalPoliciesModal').then((m) => ({ default: m.LegalPoliciesModal }))
);
const MyPageView = lazy(() =>
  import('./components/MyPageView').then((m) => ({ default: m.MyPageView }))
);
const NotificationsPanel = lazy(() =>
  import('./components/NotificationsPanel').then((m) => ({ default: m.NotificationsPanel }))
);
const ProviderProfileModal = lazy(() =>
  import('./components/ProviderProfileModal').then((m) => ({ default: m.ProviderProfileModal }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const WorkspaceView = lazy(() =>
  import('./components/WorkspaceView').then((m) => ({ default: m.WorkspaceView }))
);
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { evaluateAccountRestriction } from './lib/accountStatus';
import { APP_VERSION } from './lib/appVersion';
import { formatAuthError } from './lib/authErrors';
import { getOrCreateDeviceInstallId, markDeltaBootHealthy } from './lib/deltaUpdater';
import { db } from './lib/firebase';
import { formatFirestoreUiError } from './lib/firestoreErrors';
import { extractInviteCodeFromSearch } from './lib/groupInvites';
import { getAppRealtimeListenerPlan } from './lib/listenerGating';
import { MARKETPLACE_PAGE_SIZE } from './lib/ratings';
import {
  PLATFORM_SETTINGS_REFRESH_INTERVAL_MS,
  PLATFORM_SETTINGS_TTL_MS,
  createPlatformSettingsRefreshController,
  type PlatformSettingDocKey,
} from './lib/platformSettingsRefresh';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getSafeRemoteHttpUrl,
  normalizeFeatureFlagsConfig,
  normalizeRemoteVariablesConfig,
} from './lib/remoteConfig';
import { stripScheduleMetaFromNotes } from './lib/scheduleMeta';
import { sortUsersForAdmin } from './lib/userBootstrap';
import {
  AllPermissionsStatus,
  clearBackgroundAuthSession,
  dispatchSystemNotification,
  getAllPermissionsStatus,
  getListingAlertPreferences,
  getNotificationSystemStatus,
  getPhoneNotifiedState,
  markInitialInstallPermissionsHandled,
  markNotificationsSeenInBackground,
  markPhoneNotifiedIds,
  NOTIF_STATUS_EVENT,
  NotificationSystemStatus,
  registerServiceWorkerAndSync,
  requestAllInitialPermissions,
  setListingAlertPreferences,
  shouldDispatchPhoneAlertForType,
  subscribeToFcmTokenRefresh,
  subscribeToNotificationTaps,
  syncBackgroundAuthSession,
  syncCurrentDeviceStatusToCloud,
} from './lib/notificationsBridge';
import {
  formatRemainingDaysLabel,
  getListingRemainingDays,
  getNextListingExpiryDelayMs,
  isListingExpired,
  isListingExpiringSoon,
  isPaidListing,
} from './lib/listingQuotas';
import { normalizePaymentReceivingGroups } from './lib/paymentMethodsByCountry';
import {
  AcknowledgedChatActivityMap,
  countUnreadChatsForUser,
  getChatActivityTimestampMs,
  isChatUnreadForUser,
} from './lib/chatReadState';
import {
  filterRecentAccountNotifications,
  findStalePreCutoffNotificationIds,
  resolveNotificationCutoffMs,
} from './lib/recentNotifications';
import {
  filterActiveCourseGroups,
  filterActiveMeetingRooms,
  filterActiveNonDeletedListings,
  filterVisibleEnrollmentsForUser,
} from './lib/userRecovery';
import {
  formatDateOnly,
  formatDateTimeWithTimeZone,
  isValidDate,
  parseUtcDate,
  toDate,
} from './lib/utils';
import {
  DEFAULT_MARKETPLACE_FILTERS,
  type ListingQueryPhase,
  type MarketplaceFilterState,
  mergeListingPagesDeduplicated,
} from './lib/marketplaceQuery';
import {
  archivePreCutoffNotifications,
  buildFirestoreListingsQuery,
  createNotification,
  DEFAULT_APP_RELEASE_CONFIG,
  DEFAULT_CONTACT_LINKS_CONFIG,
  DEFAULT_SUBSCRIPTION_SETTINGS,
  dismissNotification,
  dispatchListingExpiryNotification,
  ensureDefaultAppReleaseConfig,
  ensureDefaultFeatureFlagsConfig,
  ensureDefaultRemoteVariablesConfig,
  ensureDefaultSubscriptionSettings,
  fetchAcademyStudentEvaluations,
  fetchFilteredListingsPage,
  fetchListingsPage,
  fetchMarketplaceRatingsPage,
  fetchReviewsPage,
  fetchStudentEvaluations,
  fetchTeacherStudentEvaluations,
  mapFirestoreUserDoc,
  markAllNotificationsRead,
  markChatAsRead,
  markNotificationRead,
  parseListingDocData,
  parseMarketplaceRatingDocData,
  parseReviewDocData,
  parseScheduledSessions,
  parseWeeklySchedule,
  startOrOpenChat,
  subscribeAcademySessionQualityFeedback,
  subscribeAcademySupportTickets,
  subscribeParentLinkedStudents,
  subscribeStudentLinkedParents,
  subscribeStudentSessionQualityFeedback,
  subscribeStudentSupportTickets,
  syncStudentLinkedParentsOnEnrollments,
  updateListingStatus,
} from './services/silaData';
import {
  ActivityLog,
  AdminAuditLog,
  AppNotification,
  AppReleaseConfig,
  ChatThread,
  ClassEnrollment,
  ContactLinksConfig,
  CourseGroup,
  Listing,
  ListingTier,
  MarketplaceRating,
  MeetingRoom,
  MeetingRoomDraftPrefill,
  NotificationType,
  PaidListingDurationUnit,
  ParentStudentLink,
  PaymentMethod,
  PlatformFeatureFlagsConfig,
  RemoteVariablesConfig,
  ReviewRecord,
  SessionLinkStatus,
  SessionQualityFeedback,
  StudentEvaluationRecord,
  SubscriptionRecord,
  SubscriptionSettings,
  SupportTicket,
  TrialFollowupStatus,
  UserGender,
  UserProfile,
} from './types/sila';

function SilaShell() {
  const { lang, dir, hasConfirmedInitialLanguage, t } = useLanguage();
  const {
    firebaseUser,
    authVerificationChecked,
    isEmailVerified,
    needsEmailVerification,
    needsOnboarding,
    profile,
    privateInfo,
    privateInfoLoaded,
    isSuperAdmin,
    pendingPasswordResetCode,
    inAppVerificationNotice,
    clearInAppVerificationNotice,
    signOut,
  } = useAuth();

  const isAuthenticatedAndVerified = Boolean(
    firebaseUser && authVerificationChecked && isEmailVerified
  );
  const isPendingEmailVerification = Boolean(
    firebaseUser && (!authVerificationChecked || needsEmailVerification)
  );
  const isAuthenticatedAndVerifiedRef = useRef(isAuthenticatedAndVerified);
  isAuthenticatedAndVerifiedRef.current = isAuthenticatedAndVerified;

  const [activeSection, setActiveSection] = useState<AppSection>('marketplace');
  useEffect(() => {
    setReadAuditScreen(activeSection);
  }, [activeSection]);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('chats');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const valid = extractInviteCodeFromSearch(window.location.search);
    if (valid) return valid;
    try {
      const raw = new URLSearchParams(window.location.search).get('invite')?.trim();
      return raw ? raw : null;
    } catch {
      return null;
    }
  });
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [liveToastNotification, setLiveToastNotification] = useState<AppNotification | null>(null);
  const [profileModalTarget, setProfileModalTarget] = useState<{
    id: string;
    fallbackListing?: Listing;
  } | null>(null);

  const [marketplaceFilters, setMarketplaceFilters] = useState<MarketplaceFilterState>(
    DEFAULT_MARKETPLACE_FILTERS
  );
  const [latestListings, setLatestListings] = useState<Listing[]>([]);
  const [fallbackNewestListings, setFallbackNewestListings] = useState<Listing[]>([]);
  const [olderListings, setOlderListings] = useState<Listing[]>([]);
  const [hasMoreListings, setHasMoreListings] = useState(false);
  const [loadingMoreListings, setLoadingMoreListings] = useState(false);
  const listingsLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listingsFallbackLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listingsQueryPhaseRef = useRef<ListingQueryPhase>('rated');
  const fallbackRequestSeqRef = useRef(0);
  const hasLoadedExtraListingsRef = useRef(false);

  const [myOwnListings, setMyOwnListings] = useState<Listing[]>([]);
  const [loadingListings, setLoadingListings] = useState(true);
  const [listingsError, setListingsError] = useState('');
  const [myListingsError, setMyListingsError] = useState('');

  const [latestReviews, setLatestReviews] = useState<ReviewRecord[]>([]);
  const [olderReviews, setOlderReviews] = useState<ReviewRecord[]>([]);
  const [hasMoreReviews, setHasMoreReviews] = useState(false);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);
  const reviewsLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasLoadedExtraReviewsRef = useRef(false);

  const [latestMarketplaceRatings, setLatestMarketplaceRatings] = useState<MarketplaceRating[]>([]);
  const [olderMarketplaceRatings, setOlderMarketplaceRatings] = useState<MarketplaceRating[]>([]);
  const [hasMoreMarketplaceRatings, setHasMoreMarketplaceRatings] = useState(false);
  const [loadingMoreMarketplaceRatings, setLoadingMoreMarketplaceRatings] = useState(false);
  const ratingsLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasLoadedExtraRatingsRef = useRef(false);

  const listings = useMemo(() => {
    return mergeListingPagesDeduplicated(
      mergeListingPagesDeduplicated(latestListings, fallbackNewestListings),
      olderListings
    );
  }, [latestListings, fallbackNewestListings, olderListings]);

  const reviews = useMemo(() => {
    if (olderReviews.length === 0) return latestReviews;
    const seen = new Set(latestReviews.map((item) => item.id));
    return [...latestReviews, ...olderReviews.filter((item) => !seen.has(item.id))];
  }, [latestReviews, olderReviews]);

  const marketplaceRatings = useMemo(() => {
    if (olderMarketplaceRatings.length === 0) return latestMarketplaceRatings;
    const seen = new Set(latestMarketplaceRatings.map((item) => item.id));
    return [
      ...latestMarketplaceRatings,
      ...olderMarketplaceRatings.filter((item) => !seen.has(item.id)),
    ];
  }, [latestMarketplaceRatings, olderMarketplaceRatings]);
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [chatsError, setChatsError] = useState('');
  const [acknowledgedChatActivityMs, setAcknowledgedChatActivityMs] =
    useState<AcknowledgedChatActivityMap>({});
  const [enrollments, setEnrollments] = useState<ClassEnrollment[]>([]);
  const [parentLinkedStudents, setParentLinkedStudents] = useState<ParentStudentLink[]>([]);
  const [studentLinkedParents, setStudentLinkedParents] = useState<ParentStudentLink[]>([]);
  const [studentLinkedParentsLoaded, setStudentLinkedParentsLoaded] = useState(false);
  const [linkedStudentEnrollments, setLinkedStudentEnrollments] = useState<ClassEnrollment[]>([]);
  const [courseGroups, setCourseGroups] = useState<CourseGroup[]>([]);
  const [studentEvaluations, setStudentEvaluations] = useState<StudentEvaluationRecord[]>([]);
  const [studentQualityFeedback, setStudentQualityFeedback] = useState<SessionQualityFeedback[]>([]);
  const [academyQualityFeedback, setAcademyQualityFeedback] = useState<SessionQualityFeedback[]>([]);
  const [studentSupportTickets, setStudentSupportTickets] = useState<SupportTicket[]>([]);
  const [academySupportTickets, setAcademySupportTickets] = useState<SupportTicket[]>([]);
  const langRef = useRef(lang);
  langRef.current = lang;
  const [meetingRooms, setMeetingRooms] = useState<MeetingRoom[]>([]);
  const [meetingDraftPrefill, setMeetingDraftPrefill] =
    useState<MeetingRoomDraftPrefill | null>(null);
  const [rawUnreadNotifications, setRawUnreadNotifications] = useState<AppNotification[]>([]);
  const [rawNotificationsLoaded, setRawNotificationsLoaded] = useState(false);
  const [optimisticallyHandledNotifIds, setOptimisticallyHandledNotifIds] = useState<Set<string>>(
    () => new Set()
  );
  const sessionStartedAtRef = useRef<number>(Date.now());
  const archivedStaleNotifIdsRef = useRef<Set<string>>(new Set());
  const persistedChatReadActivityRef = useRef<Record<string, number>>({});
  const [subscriptionSettings, setSubscriptionSettings] = useState<SubscriptionSettings>(
    DEFAULT_SUBSCRIPTION_SETTINGS
  );
  const [appReleaseConfig, setAppReleaseConfig] = useState<AppReleaseConfig>(
    DEFAULT_APP_RELEASE_CONFIG
  );
  const [contactLinksConfig, setContactLinksConfig] = useState<ContactLinksConfig>(
    DEFAULT_CONTACT_LINKS_CONFIG
  );
  const [featureFlagsConfig, setFeatureFlagsConfig] = useState<PlatformFeatureFlagsConfig>(
    DEFAULT_FEATURE_FLAGS_CONFIG
  );
  const [remoteVariablesConfig, setRemoteVariablesConfig] = useState<RemoteVariablesConfig>(
    DEFAULT_REMOTE_VARIABLES_CONFIG
  );
  const [dismissedAnnouncementKey, setDismissedAnnouncementKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('sila_dismissed_announcement') || '';
    } catch {
      return '';
    }
  });
  const [deviceInstallId] = useState<string>(() => getOrCreateDeviceInstallId());
  const [manualUpdateTrigger, setManualUpdateTrigger] = useState(0);
  const [installedAppVersion, setInstalledAppVersion] = useState(APP_VERSION);
  const [manualCheckFeedback, setManualCheckFeedback] = useState('');
  const [notifSystemStatus, setNotifSystemStatus] = useState<NotificationSystemStatus | null>(null);
  const [showStartupSplash, setShowStartupSplash] = useState(true);
  const [initialPermsModalOpen, setInitialPermsModalOpen] = useState(false);
  const [allPermissionsStatus, setAllPermissionsStatus] = useState<AllPermissionsStatus | null>(null);
  const [focusedListingId, setFocusedListingId] = useState<string | null>(null);

  // Super Admin collections
  const [adminSubscriptions, setAdminSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminUsersError, setAdminUsersError] = useState<string | null>(null);
  const [adminLogs, setAdminLogs] = useState<ActivityLog[]>([]);
  const [adminAuditLogs, setAdminAuditLogs] = useState<AdminAuditLog[]>([]);
  const didAutoOpenAdminRef = useRef(false);
  const didAutoOpenProfileOnboardingUidRef = useRef<string | null>(null);
  const didRunPostInstallPermissionsRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const dispatchedExpiryNotifsRef = useRef<Set<string>>(new Set());
  const autoSuspendedExpiryRef = useRef<Set<string>>(new Set());
  const dispatchedClassRemindersRef = useRef<Set<string>>(new Set());
  const pendingTapNavRef = useRef<{
    section: AppSection;
    relatedId?: string;
    type?: NotificationType;
  } | null>(null);

  const prevAuthUidRef = useRef<string | null>(firebaseUser?.uid ?? null);

  useEffect(() => {
    const nextUid = firebaseUser?.uid ?? null;
    if (prevAuthUidRef.current === nextUid) return;
    prevAuthUidRef.current = nextUid;
    sessionStartedAtRef.current = Date.now();
    setSelectedChatId(null);
    setFocusedListingId(null);
    setProfileModalTarget(null);
    setMeetingDraftPrefill(null);
    setLiveToastNotification(null);
    setNotificationsOpen(false);
    setAcknowledgedChatActivityMs({});
    setOptimisticallyHandledNotifIds(new Set());
    setRawUnreadNotifications([]);
    setRawNotificationsLoaded(false);
    setParentLinkedStudents([]);
    setStudentLinkedParents([]);
    setLinkedStudentEnrollments([]);
    persistedChatReadActivityRef.current = {};
    archivedStaleNotifIdsRef.current.clear();
    seenNotifIdsRef.current = null;
    dispatchedExpiryNotifsRef.current.clear();
    dispatchedClassRemindersRef.current.clear();
    autoSuspendedExpiryRef.current.clear();
    if (!nextUid) {
      setActiveSection((prev) => (prev === 'admin' ? 'marketplace' : prev));
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (!firebaseUser || !authVerificationChecked || !needsEmailVerification) return;
    setNotificationsOpen(false);
    setProfileModalTarget(null);
    setLiveToastNotification(null);
    setInitialPermsModalOpen(false);
    setActiveSection('marketplace');
  }, [firebaseUser, authVerificationChecked, needsEmailVerification]);

  const notifCutoffMs = useMemo(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser || !privateInfoLoaded) return 0;
    return resolveNotificationCutoffMs({
      notificationsLastCheckedAt: privateInfo?.notifications_last_checked_at,
      lastLoginAt: privateInfo?.last_login_at,
      sessionStartedAtMs: sessionStartedAtRef.current,
    });
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    privateInfoLoaded,
    privateInfo?.notifications_last_checked_at,
    privateInfo?.last_login_at,
  ]);

  const notificationsLoaded = Boolean(
    isAuthenticatedAndVerified && firebaseUser && rawNotificationsLoaded && privateInfoLoaded
  );

  const notifications = useMemo(() => {
    if (!notificationsLoaded || !firebaseUser) return [];
    return filterRecentAccountNotifications(rawUnreadNotifications, {
      currentUserUid: firebaseUser.uid,
      cutoffMs: notifCutoffMs,
      optimisticallyHandledIds: optimisticallyHandledNotifIds,
    });
  }, [
    notificationsLoaded,
    firebaseUser,
    rawUnreadNotifications,
    notifCutoffMs,
    optimisticallyHandledNotifIds,
  ]);

  const handleSplashComplete = useCallback(() => {
    setShowStartupSplash(false);
  }, []);

  const handleAllPermissionsStatusUpdated = useCallback((next: AllPermissionsStatus) => {
    setAllPermissionsStatus(next);
    void getNotificationSystemStatus().then(setNotifSystemStatus);
  }, []);

  useEffect(() => {
    markDeltaBootHealthy();
  }, []);

  // Immediately after startup logo & initial language selection finish on fresh install, request all required permissions
  // (Defer while initial profile onboarding is active so first-login profile setup appears unobstructed)
  useEffect(() => {
    if (
      showStartupSplash ||
      !hasConfirmedInitialLanguage ||
      pendingInviteCode ||
      authModalOpen ||
      isPendingEmailVerification ||
      needsOnboarding ||
      didRunPostInstallPermissionsRef.current
    ) {
      return;
    }
    didRunPostInstallPermissionsRef.current = true;

    let active = true;
    const runInitialPermissions = async () => {
      const current = await getAllPermissionsStatus();
      if (!active) return;

      if (current.initialPromptCompleted) {
        setAllPermissionsStatus(current);
        return;
      }

      if (current.isNative) {
        const updated = await requestAllInitialPermissions(firebaseUser, lang, {
          requestMedia: true,
        });
        if (!active) return;
        setAllPermissionsStatus(updated);
        const refreshedNotif = await getNotificationSystemStatus();
        if (active) setNotifSystemStatus(refreshedNotif);

        if (!updated.allCoreGranted) {
          setInitialPermsModalOpen(true);
        }
        return;
      }

      if (!current.allCoreGranted) {
        setAllPermissionsStatus(current);
        setInitialPermsModalOpen(true);
      } else {
        await markInitialInstallPermissionsHandled();
      }
    };

    void runInitialPermissions();
    return () => {
      active = false;
    };
  }, [
    showStartupSplash,
    hasConfirmedInitialLanguage,
    pendingInviteCode,
    authModalOpen,
    isPendingEmailVerification,
    needsOnboarding,
    firebaseUser,
    lang,
  ]);

  // Immediately open Admin Control Panel when verified Super Admin signs in
  useEffect(() => {
    if (isSuperAdmin && isAuthenticatedAndVerified && firebaseUser && !didAutoOpenAdminRef.current) {
      didAutoOpenAdminRef.current = true;
      setActiveSection('admin');
      setAuthModalOpen(false);
      void ensureDefaultSubscriptionSettings(firebaseUser.uid);
      void ensureDefaultAppReleaseConfig(firebaseUser.uid);
      void ensureDefaultFeatureFlagsConfig(firebaseUser.uid);
      void ensureDefaultRemoteVariablesConfig(firebaseUser.uid);
    } else if (!firebaseUser || !isAuthenticatedAndVerified) {
      didAutoOpenAdminRef.current = false;
      setActiveSection((prev) => (prev === 'admin' ? 'marketplace' : prev));
    }
  }, [isSuperAdmin, isAuthenticatedAndVerified, firebaseUser]);

  // Automatically open My Profile screen on first login when initial profile setup is pending
  useEffect(() => {
    if (!firebaseUser || !isAuthenticatedAndVerified) {
      didAutoOpenProfileOnboardingUidRef.current = null;
      return;
    }
    if (
      showStartupSplash ||
      !hasConfirmedInitialLanguage ||
      authModalOpen ||
      isPendingEmailVerification ||
      isSuperAdmin ||
      pendingInviteCode ||
      !needsOnboarding
    ) {
      return;
    }
    if (didAutoOpenProfileOnboardingUidRef.current === firebaseUser.uid) {
      return;
    }
    didAutoOpenProfileOnboardingUidRef.current = firebaseUser.uid;
    setInitialPermsModalOpen(false);
    setWorkspaceTab('profile');
    setActiveSection('workspace');
  }, [
    firebaseUser,
    isAuthenticatedAndVerified,
    showStartupSplash,
    hasConfirmedInitialLanguage,
    authModalOpen,
    isPendingEmailVerification,
    isSuperAdmin,
    pendingInviteCode,
    needsOnboarding,
  ]);

  // Open AuthModal automatically in-app whenever a resetPassword action code arrives
  useEffect(() => {
    if (pendingPasswordResetCode) {
      setAuthModalOpen(true);
    }
  }, [pendingPasswordResetCode]);

  // Register Service Worker, refresh notification permission status, and subscribe to OS notification taps
  useEffect(() => {
    let active = true;
    const refreshStatus = async () => {
      await registerServiceWorkerAndSync();
      const status = await getNotificationSystemStatus();
      if (active) {
        setNotifSystemStatus(status);
      }
    };
    void refreshStatus();

    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void refreshStatus();
      }
    };
    const onStatusEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<NotificationSystemStatus>).detail;
      if (detail && active) {
        setNotifSystemStatus(detail);
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener(NOTIF_STATUS_EVENT, onStatusEvent);

    const unsubTap = subscribeToNotificationTaps((tap) => {
      const targetSection: AppSection = tap.section;
      pendingTapNavRef.current = {
        section: targetSection,
        relatedId: tap.relatedId,
        type: tap.type,
      };
      if (!isAuthenticatedAndVerifiedRef.current) {
        return;
      }
      if (targetSection === 'workspace' && tap.relatedId && (tap.type === 'new_chat' || tap.type === 'new_message')) {
        setSelectedChatId(tap.relatedId);
        setWorkspaceTab('chats');
      } else if (targetSection === 'mypage' && tap.relatedId) {
        setFocusedListingId(tap.relatedId);
      }
      setActiveSection(
        (targetSection as string) === 'admin' && !isSuperAdmin ? 'workspace' : targetSection
      );
    });

    return () => {
      active = false;
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener(NOTIF_STATUS_EVENT, onStatusEvent);
      unsubTap();
    };
  }, [isSuperAdmin]);

  // Sync verified Firebase session into Service Worker & Android FCM/WorkManager background sync
  useEffect(() => {
    if (isAuthenticatedAndVerified && firebaseUser) {
      setListingAlertPreferences(getListingAlertPreferences());
      void syncBackgroundAuthSession(firebaseUser, lang).then(() =>
        syncCurrentDeviceStatusToCloud(firebaseUser)
      );
      const unsubToken = subscribeToFcmTokenRefresh(() => {
        void syncCurrentDeviceStatusToCloud(firebaseUser);
      });
      if (pendingTapNavRef.current) {
        const pending = pendingTapNavRef.current;
        pendingTapNavRef.current = null;
        if (
          pending.section === 'workspace' &&
          pending.relatedId &&
          (pending.type === 'new_chat' || pending.type === 'new_message')
        ) {
          setSelectedChatId(pending.relatedId);
          setWorkspaceTab('chats');
        } else if (pending.section === 'mypage' && pending.relatedId) {
          setFocusedListingId(pending.relatedId);
        }
        setActiveSection(pending.section === 'admin' && !isSuperAdmin ? 'workspace' : pending.section);
      }
      return () => {
        unsubToken();
      };
    } else {
      void clearBackgroundAuthSession();
    }
  }, [isAuthenticatedAndVerified, firebaseUser, lang, isSuperAdmin]);

  const { isBackgrounded, resumeCount } = useAppLifecycleState();
  const isBackgroundedRef = useRef(isBackgrounded);
  isBackgroundedRef.current = isBackgrounded;
  const listingsResumeCountRef = useRef(0);
  const reviewsResumeCountRef = useRef(0);
  const ownListingsResumeCountRef = useRef(0);
  const notifResumeCountRef = useRef(0);
  const adminResumeCountRef = useRef(0);
  const platformSettingsControllerRef = useRef<ReturnType<
    typeof createPlatformSettingsRefreshController<{
      subscriptions: SubscriptionSettings;
      app_release: AppReleaseConfig;
      contact_links: ContactLinksConfig;
      feature_flags: PlatformFeatureFlagsConfig;
      remote_variables: RemoteVariablesConfig;
    }>
  > | null>(null);

  const listenerPlan = useMemo(
    () =>
      getAppRealtimeListenerPlan({
        isAuthenticatedAndVerified,
        role: profile?.role ?? null,
        isSuperAdmin,
        activeSection,
        hasProfileModalTarget: Boolean(profileModalTarget),
        hasPendingInviteCode: Boolean(pendingInviteCode),
        isBackgrounded,
      }),
    [
      isAuthenticatedAndVerified,
      profile?.role,
      isSuperAdmin,
      activeSection,
      profileModalTarget,
      pendingInviteCode,
      isBackgrounded,
    ]
  );

  // Platform Settings & Configs: real-time for Super Admin, bounded TTL-cached refresh (5m + resume) for non-admins/guests
  useEffect(() => {
    type DocSnapLike = { exists: () => boolean; data: () => Record<string, unknown> };
    type ParsedPlatformSettingsMap = {
      subscriptions: SubscriptionSettings;
      app_release: AppReleaseConfig;
      contact_links: ContactLinksConfig;
      feature_flags: PlatformFeatureFlagsConfig;
      remote_variables: RemoteVariablesConfig;
    };

    const parseSubSnap = (snap: DocSnapLike): SubscriptionSettings => {
      if (!snap.exists()) return DEFAULT_SUBSCRIPTION_SETTINGS;
      const d = snap.data();
      const methods = Array.isArray(d.allowed_payment_methods)
        ? (d.allowed_payment_methods.filter((m): m is PaymentMethod =>
            ['vodafone_cash', 'instapay', 'bank_transfer'].includes(String(m))
          ) as PaymentMethod[])
        : DEFAULT_SUBSCRIPTION_SETTINGS.allowed_payment_methods;
      const resolvedDurationUnit: PaidListingDurationUnit =
        d.paid_listing_duration_unit === 'monthly' || d.paid_listing_duration_unit === 'annual'
          ? d.paid_listing_duration_unit
          : 'both';
      return {
        subscriptions_enabled: Boolean(d.subscriptions_enabled),
        auto_unlock_enabled: false,
        free_listings_enabled:
          d.free_listings_enabled !== undefined ? Boolean(d.free_listings_enabled) : false,
        free_listings_limit:
          d.free_listings_limit !== undefined ? Number(d.free_listings_limit) : 1,
        paid_listing_duration_unit: resolvedDurationUnit,
        currency: String(d.currency || 'EGP'),
        monthly_price: Number(d.monthly_price ?? 250),
        monthly_duration_days: Number(d.monthly_duration_days ?? 30),
        annual_price: Number(d.annual_price ?? 2400),
        annual_duration_days: Number(d.annual_duration_days ?? 365),
        allowed_payment_methods:
          methods.length > 0 ? methods : DEFAULT_SUBSCRIPTION_SETTINGS.allowed_payment_methods,
        collection_mode: d.collection_mode === 'link' ? 'link' : 'account',
        collection_payment_url: d.collection_payment_url
          ? String(d.collection_payment_url)
          : '',
        collection_account: String(
          d.collection_account || DEFAULT_SUBSCRIPTION_SETTINGS.collection_account
        ),
        collection_recipient: String(
          d.collection_recipient || DEFAULT_SUBSCRIPTION_SETTINGS.collection_recipient
        ),
        collection_instructions: String(
          d.collection_instructions ?? DEFAULT_SUBSCRIPTION_SETTINGS.collection_instructions
        ),
        updated_by: d.updated_by ? String(d.updated_by) : undefined,
        updated_at: d.updated_at ? toDate(d.updated_at) : undefined,
      };
    };

    const parseReleaseSnap = (snap: DocSnapLike): AppReleaseConfig => {
      if (!snap.exists()) return DEFAULT_APP_RELEASE_CONFIG;
      const d = snap.data();
      return {
        latest_version: String(d.latest_version || DEFAULT_APP_RELEASE_CONFIG.latest_version),
        min_supported_version: String(
          d.min_supported_version || DEFAULT_APP_RELEASE_CONFIG.min_supported_version
        ),
        force_update: Boolean(d.force_update),
        release_notes_ar: String(
          d.release_notes_ar ?? DEFAULT_APP_RELEASE_CONFIG.release_notes_ar
        ),
        release_notes_en: String(
          d.release_notes_en ?? DEFAULT_APP_RELEASE_CONFIG.release_notes_en
        ),
        critical_reason_ar: d.critical_reason_ar ? String(d.critical_reason_ar) : '',
        critical_reason_en: d.critical_reason_en ? String(d.critical_reason_en) : '',
        android_update_url: d.android_update_url ? String(d.android_update_url) : '',
        web_reload_recommended:
          d.web_reload_recommended !== undefined ? Boolean(d.web_reload_recommended) : true,
        updated_by: d.updated_by ? String(d.updated_by) : undefined,
        updated_at: d.updated_at ? toDate(d.updated_at) : undefined,
      };
    };

    const parseContactSnap = (snap: DocSnapLike): ContactLinksConfig => {
      if (!snap.exists()) return DEFAULT_CONTACT_LINKS_CONFIG;
      const d = snap.data();
      return {
        facebook_url: String(d.facebook_url || ''),
        instagram_url: String(d.instagram_url || ''),
        x_url: String(d.x_url || ''),
        youtube_url: String(d.youtube_url || ''),
        tiktok_url: String(d.tiktok_url || ''),
        linkedin_url: String(d.linkedin_url || ''),
        telegram_url: String(d.telegram_url || ''),
        whatsapp_url: String(d.whatsapp_url || ''),
        support_email: String(d.support_email || ''),
        updated_by: d.updated_by ? String(d.updated_by) : undefined,
        updated_at: d.updated_at ? toDate(d.updated_at) : undefined,
      };
    };

    const parseFlagsSnap = (snap: DocSnapLike): PlatformFeatureFlagsConfig => {
      if (!snap.exists()) return DEFAULT_FEATURE_FLAGS_CONFIG;
      const raw = snap.data();
      const normalized = normalizeFeatureFlagsConfig(raw);
      return {
        ...normalized,
        updated_at: raw.updated_at ? toDate(raw.updated_at) : undefined,
      };
    };

    const parseVarsSnap = (snap: DocSnapLike): RemoteVariablesConfig => {
      if (!snap.exists()) return DEFAULT_REMOTE_VARIABLES_CONFIG;
      const raw = snap.data();
      const normalized = normalizeRemoteVariablesConfig(raw);
      return {
        ...normalized,
        updated_at: raw.updated_at ? toDate(raw.updated_at) : undefined,
      };
    };

    const applySettingValue = <K extends PlatformSettingDocKey>(
      key: K,
      value: ParsedPlatformSettingsMap[K]
    ) => {
      if (key === 'subscriptions') {
        setSubscriptionSettings(value as SubscriptionSettings);
      } else if (key === 'app_release') {
        setAppReleaseConfig(value as AppReleaseConfig);
      } else if (key === 'contact_links') {
        setContactLinksConfig(value as ContactLinksConfig);
      } else if (key === 'feature_flags') {
        setFeatureFlagsConfig(value as PlatformFeatureFlagsConfig);
      } else if (key === 'remote_variables') {
        setRemoteVariablesConfig(value as RemoteVariablesConfig);
      }
    };

    const subRef = doc(db, 'platform_settings', 'subscriptions');
    const relRef = doc(db, 'platform_settings', 'app_release');
    const contactRef = doc(db, 'platform_settings', 'contact_links');
    const flagsRef = doc(db, 'platform_settings', 'feature_flags');
    const varsRef = doc(db, 'platform_settings', 'remote_variables');

    if (listenerPlan.platformSettingsLive) {
      const unsubSub = registerListener(
        { key: 'admin:platform_settings:subscriptions', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            subRef,
            (s) => setSubscriptionSettings(parseSubSnap(s as never)),
            (err) => {
              console.warn('Subscriptions settings listener fallback:', err);
            }
          )
      );
      const unsubRel = registerListener(
        { key: 'admin:platform_settings:app_release', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            relRef,
            (s) => setAppReleaseConfig(parseReleaseSnap(s as never)),
            (err) => {
              console.warn('App release listener fallback:', err);
            }
          )
      );
      const unsubContact = registerListener(
        { key: 'admin:platform_settings:contact_links', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            contactRef,
            (s) => setContactLinksConfig(parseContactSnap(s as never)),
            (err) => {
              console.warn('Contact links listener fallback:', err);
            }
          )
      );
      const unsubFlags = registerListener(
        { key: 'admin:platform_settings:feature_flags', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            flagsRef,
            (s) => setFeatureFlagsConfig(parseFlagsSnap(s as never)),
            (err) => {
              console.warn('Feature flags listener fallback:', err);
            }
          )
      );
      const unsubVars = registerListener(
        { key: 'admin:platform_settings:remote_variables', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            varsRef,
            (s) => setRemoteVariablesConfig(parseVarsSnap(s as never)),
            (err) => {
              console.warn('Remote variables listener fallback:', err);
            }
          )
      );
      return () => {
        unsubSub();
        unsubRel();
        unsubContact();
        unsubFlags();
        unsubVars();
      };
    }

    if (isBackgrounded) {
      return;
    }

    const keys: PlatformSettingDocKey[] = [
      'subscriptions',
      'app_release',
      'contact_links',
      'feature_flags',
      'remote_variables',
    ];
    const readSettingDocCacheFirst = async <T,>(
      ref: ReturnType<typeof doc>,
      parser: (snap: DocSnapLike) => T
    ): Promise<T> => {
      if (resumeCount > 0) {
        try {
          const cached = await getDocFromCache(ref);
          if (cached.exists()) {
            return parser(cached as never);
          }
        } catch {
          // Cache miss or unavailable; fall back to server/default getDoc
        }
      }
      return parser((await getDoc(ref)) as never);
    };

    const controller =
      platformSettingsControllerRef.current ??
      createPlatformSettingsRefreshController<ParsedPlatformSettingsMap>({
        keys,
        ttlMs: PLATFORM_SETTINGS_TTL_MS,
        fetchDoc: async <K extends PlatformSettingDocKey>(
          key: K
        ): Promise<ParsedPlatformSettingsMap[K]> => {
          if (key === 'subscriptions') {
            return readSettingDocCacheFirst(
              subRef,
              parseSubSnap
            ) as Promise<ParsedPlatformSettingsMap[K]>;
          }
          if (key === 'app_release') {
            return readSettingDocCacheFirst(
              relRef,
              parseReleaseSnap
            ) as Promise<ParsedPlatformSettingsMap[K]>;
          }
          if (key === 'contact_links') {
            return readSettingDocCacheFirst(
              contactRef,
              parseContactSnap
            ) as Promise<ParsedPlatformSettingsMap[K]>;
          }
          if (key === 'feature_flags') {
            return readSettingDocCacheFirst(
              flagsRef,
              parseFlagsSnap
            ) as Promise<ParsedPlatformSettingsMap[K]>;
          }
          return readSettingDocCacheFirst(
            varsRef,
            parseVarsSnap
          ) as Promise<ParsedPlatformSettingsMap[K]>;
        },
        onValue: (key, value) => {
          applySettingValue(key, value);
        },
      });
    platformSettingsControllerRef.current = controller;

    return controller.startAutoRefresh({
      intervalMs: PLATFORM_SETTINGS_REFRESH_INTERVAL_MS,
      docTarget: typeof document !== 'undefined' ? document : undefined,
      winTarget: typeof window !== 'undefined' ? window : undefined,
      subscribeNativeResume: (onResume) => {
        if (!Capacitor.isNativePlatform()) return () => {};
        const handlePromise = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) onResume();
        });
        return () => {
          void handlePromise.then((h) => h.remove()).catch(() => {});
        };
      },
    });
  }, [listenerPlan.platformSettingsLive, isBackgrounded, resumeCount]);

  // Android hardware Back button / browser history integration
  const navigateToSection = (next: AppSection) => {
    if (isPendingEmailVerification) {
      setActiveSection('marketplace');
      return;
    }
    const safeNext: AppSection = next === 'admin' && !isSuperAdmin ? 'marketplace' : next;
    setActiveSection((prev) => {
      if (prev !== safeNext) {
        try {
          window.history.pushState({ section: safeNext }, '');
        } catch {
          // Ignore restricted history API environments
        }
      }
      return safeNext;
    });
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      if (profileModalTarget) {
        setProfileModalTarget(null);
        return;
      }
      if (notificationsOpen) {
        setNotificationsOpen(false);
        return;
      }
      if (legalModalTab) {
        setLegalModalTab(null);
        return;
      }
      if (contactModalOpen) {
        setContactModalOpen(false);
        return;
      }
      if (initialPermsModalOpen) {
        setInitialPermsModalOpen(false);
        void markInitialInstallPermissionsHandled();
        return;
      }
      if (authModalOpen) {
        setAuthModalOpen(false);
        return;
      }
      if (pendingInviteCode) {
        setPendingInviteCode(null);
        return;
      }
      const target = (event.state as { section?: AppSection } | null)?.section;
      if (target) {
        if (target === 'admin' && !isSuperAdmin) {
          setActiveSection('marketplace');
        } else {
          setActiveSection(target);
        }
      } else {
        setActiveSection('marketplace');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [
    legalModalTab,
    contactModalOpen,
    initialPermsModalOpen,
    authModalOpen,
    pendingInviteCode,
    notificationsOpen,
    profileModalTarget,
    isSuperAdmin,
  ]);

  const parseListingDoc = (d: { id: string; data: () => Record<string, unknown> }): Listing =>
    parseListingDocData(d.id, d.data());

  const isAdminListingsMode = isSuperAdmin && activeSection === 'admin';

  // Public Marketplace Listings Listener (server-side filtered/sorted, bounded to limit(20))
  useEffect(() => {
    if (!listenerPlan.marketplaceListings) {
      setLoadingListings(false);
      return;
    }

    const isForegroundResume =
      resumeCount > 0 && resumeCount !== listingsResumeCountRef.current;
    listingsResumeCountRef.current = resumeCount;

    if (!isForegroundResume) {
      hasLoadedExtraListingsRef.current = false;
      listingsLastDocRef.current = null;
      listingsFallbackLastDocRef.current = null;
      setOlderListings([]);
      setFallbackNewestListings([]);
      setLoadingListings(true);
    }
    const requestSeq = ++fallbackRequestSeqRef.current;

    const isRatedMode = !isAdminListingsMode && marketplaceFilters.sortBy !== 'newest';
    if (!isForegroundResume) {
      listingsQueryPhaseRef.current = isRatedMode ? 'rated' : 'newest';
    }

    const qListings = isAdminListingsMode
      ? query(collection(db, 'listings'), orderBy('created_at', 'desc'), limit(MARKETPLACE_PAGE_SIZE))
      : buildFirestoreListingsQuery({
          filters: marketplaceFilters,
          isAdminView: false,
          phase: isRatedMode ? 'rated' : 'newest',
          pageSize: MARKETPLACE_PAGE_SIZE,
        }).queryRef;

    let cancelled = false;
    if (isForegroundResume) {
      void getDocsFromCache(qListings)
        .then((cacheSnap) => {
          if (cancelled || cacheSnap.empty) return;
          setLatestListings(cacheSnap.docs.map(parseListingDoc));
          setListingsError('');
          setLoadingListings(false);
        })
        .catch(() => {});
    }

    const unsubListings = registerListener(
      { key: 'marketplace:listings', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          qListings,
          (snap) => {
        const items = snap.docs.map(parseListingDoc);
        setLatestListings(items);
        setListingsError('');
        setLoadingListings(false);

        if (!hasLoadedExtraListingsRef.current) {
          if (isRatedMode && snap.docs.length < MARKETPLACE_PAGE_SIZE) {
            listingsLastDocRef.current = null;
            const fbSeq = ++fallbackRequestSeqRef.current;
            void fetchFilteredListingsPage({
              filters: marketplaceFilters,
              isAdminView: false,
              phase: 'newest',
              pageSize: MARKETPLACE_PAGE_SIZE,
            })
              .then((fbPage) => {
                if (fbSeq !== fallbackRequestSeqRef.current) return;
                const seenIds = new Set(items.map((x) => x.id));
                const unseen = fbPage.items.filter((x) => !seenIds.has(x.id));
                setFallbackNewestListings(unseen);
                listingsQueryPhaseRef.current = 'newest';
                listingsFallbackLastDocRef.current = fbPage.lastDoc;
                setHasMoreListings(
                  (items.length === 0 || unseen.length > 0) && fbPage.hasMore
                );
              })
              .catch(() => {
                if (fbSeq === fallbackRequestSeqRef.current) {
                  setHasMoreListings(false);
                }
              });
          } else {
            setFallbackNewestListings([]);
            listingsQueryPhaseRef.current = isRatedMode ? 'rated' : 'newest';
            listingsLastDocRef.current =
              snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
            listingsFallbackLastDocRef.current = null;
            setHasMoreListings(snap.docs.length >= MARKETPLACE_PAGE_SIZE);
          }
        }
      },
      (err) => {
        console.error('Listings listener error:', err);
        setLoadingListings(false);
          setListingsError(formatFirestoreUiError(err, langRef.current));
        }
      )
    );

    return () => {
      cancelled = true;
      if (fallbackRequestSeqRef.current === requestSeq) {
        fallbackRequestSeqRef.current += 1;
      }
      unsubListings();
    };
  }, [isAdminListingsMode, listenerPlan.marketplaceListings, marketplaceFilters, resumeCount]);

  // Public Marketplace Reviews & Ratings Listeners (Active ONLY on Marketplace, ProfileModal, or Super Admin, bounded to newest 20)
  useEffect(() => {
    if (!listenerPlan.marketplaceListings) {
      return;
    }

    const isForegroundResume =
      resumeCount > 0 && resumeCount !== reviewsResumeCountRef.current;
    reviewsResumeCountRef.current = resumeCount;

    if (!isForegroundResume) {
      hasLoadedExtraReviewsRef.current = false;
      hasLoadedExtraRatingsRef.current = false;
      reviewsLastDocRef.current = null;
      ratingsLastDocRef.current = null;
      setOlderReviews([]);
      setOlderMarketplaceRatings([]);
    }

    const qReviews = isSuperAdmin
      ? query(collection(db, 'reviews'), orderBy('created_at', 'desc'), limit(MARKETPLACE_PAGE_SIZE))
      : query(
          collection(db, 'reviews'),
          where('rating_teaching', 'in', [1, 2, 3, 4, 5]),
          orderBy('created_at', 'desc'),
          limit(MARKETPLACE_PAGE_SIZE)
        );
    let cancelled = false;
    if (isForegroundResume) {
      void getDocsFromCache(qReviews)
        .then((cacheSnap) => {
          if (cancelled || cacheSnap.empty) return;
          const items = cacheSnap.docs.map((d) =>
            parseReviewDocData(d.id, d.data() as Record<string, unknown>)
          );
          items.sort(
            (a, b) =>
              b.rating_teaching - a.rating_teaching ||
              b.created_at.getTime() - a.created_at.getTime()
          );
          setLatestReviews(items);
        })
        .catch(() => {});
    }

    const unsubReviews = registerListener(
      { key: 'marketplace:reviews', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          qReviews,
          (snap) => {
        const items = snap.docs.map((d) =>
          parseReviewDocData(d.id, d.data() as Record<string, unknown>)
        );
        items.sort(
          (a, b) =>
            b.rating_teaching - a.rating_teaching ||
            b.created_at.getTime() - a.created_at.getTime()
        );
        setLatestReviews(items);
        if (!hasLoadedExtraReviewsRef.current) {
          reviewsLastDocRef.current =
            snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
          setHasMoreReviews(snap.docs.length >= MARKETPLACE_PAGE_SIZE);
        }
      },
      (err) => {
        console.warn('Reviews listener warning:', err);
      }
    )
    );

    const qMarketplaceRatings = isSuperAdmin
      ? query(
          collection(db, 'marketplace_ratings'),
          orderBy('created_at', 'desc'),
          limit(MARKETPLACE_PAGE_SIZE)
        )
      : query(
          collection(db, 'marketplace_ratings'),
          where('target_type', 'in', ['provider', 'listing']),
          orderBy('created_at', 'desc'),
          limit(MARKETPLACE_PAGE_SIZE)
        );
    if (isForegroundResume) {
      void getDocsFromCache(qMarketplaceRatings)
        .then((cacheSnap) => {
          if (cancelled || cacheSnap.empty) return;
          const items = cacheSnap.docs.map((d) =>
            parseMarketplaceRatingDocData(d.id, d.data() as Record<string, unknown>)
          );
          items.sort(
            (a, b) =>
              b.stars - a.stars || b.updated_at.getTime() - a.updated_at.getTime()
          );
          setLatestMarketplaceRatings(items);
        })
        .catch(() => {});
    }

    const unsubMarketplaceRatings = registerListener(
      { key: 'marketplace:ratings', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          qMarketplaceRatings,
          (snap) => {
        const items = snap.docs.map((d) =>
          parseMarketplaceRatingDocData(d.id, d.data() as Record<string, unknown>)
        );
        items.sort(
          (a, b) =>
            b.stars - a.stars || b.updated_at.getTime() - a.updated_at.getTime()
        );
        setLatestMarketplaceRatings(items);
        if (!hasLoadedExtraRatingsRef.current) {
          ratingsLastDocRef.current =
            snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
          setHasMoreMarketplaceRatings(snap.docs.length >= MARKETPLACE_PAGE_SIZE);
        }
      },
      (err) => {
        console.warn('Marketplace ratings listener warning:', err);
      }
    )
    );

    return () => {
      cancelled = true;
      unsubReviews();
      unsubMarketplaceRatings();
    };
  }, [isSuperAdmin, listenerPlan.marketplaceListings, resumeCount]);

  const loadMoreListings = useCallback(async () => {
    if (loadingMoreListings || !hasMoreListings) return;
    setLoadingMoreListings(true);
    try {
      if (isAdminListingsMode) {
        if (!listingsLastDocRef.current) {
          setHasMoreListings(false);
          return;
        }
        const page = await fetchListingsPage({
          isAdmin: true,
          cursor: listingsLastDocRef.current,
          pageSize: MARKETPLACE_PAGE_SIZE,
        });
        hasLoadedExtraListingsRef.current = true;
        if (page.lastDoc) {
          listingsLastDocRef.current = page.lastDoc;
        }
        setHasMoreListings(page.hasMore);
        if (page.items.length > 0) {
          setOlderListings((prev) => mergeListingPagesDeduplicated(prev, page.items));
        }
        return;
      }

      if (listingsQueryPhaseRef.current === 'rated' && listingsLastDocRef.current) {
        const page = await fetchFilteredListingsPage({
          filters: marketplaceFilters,
          isAdminView: false,
          phase: 'rated',
          cursor: listingsLastDocRef.current,
          pageSize: MARKETPLACE_PAGE_SIZE,
        });
        hasLoadedExtraListingsRef.current = true;
        if (page.items.length > 0) {
          setOlderListings((prev) => mergeListingPagesDeduplicated(prev, page.items));
        }
        if (page.hasMore && page.lastDoc) {
          listingsLastDocRef.current = page.lastDoc;
          setHasMoreListings(true);
        } else {
          listingsLastDocRef.current = null;
          const fbPage = await fetchFilteredListingsPage({
            filters: marketplaceFilters,
            isAdminView: false,
            phase: 'newest',
            pageSize: MARKETPLACE_PAGE_SIZE,
          });
          listingsQueryPhaseRef.current = 'newest';
          listingsFallbackLastDocRef.current = fbPage.lastDoc;
          const alreadyLoadedIds = new Set(
            [...latestListings, ...fallbackNewestListings, ...olderListings, ...page.items].map(
              (item) => item.id
            )
          );
          const unseen = fbPage.items.filter((item) => !alreadyLoadedIds.has(item.id));
          if (unseen.length > 0) {
            setOlderListings((prev) => mergeListingPagesDeduplicated(prev, unseen));
          }
          setHasMoreListings(unseen.length > 0 && fbPage.hasMore);
        }
        return;
      }

      const newestCursor = listingsFallbackLastDocRef.current ?? listingsLastDocRef.current;
      if (!newestCursor) {
        setHasMoreListings(false);
        return;
      }
      const page = await fetchFilteredListingsPage({
        filters: marketplaceFilters,
        isAdminView: false,
        phase: 'newest',
        cursor: newestCursor,
        pageSize: MARKETPLACE_PAGE_SIZE,
      });
      hasLoadedExtraListingsRef.current = true;
      if (listingsFallbackLastDocRef.current) {
        listingsFallbackLastDocRef.current = page.lastDoc;
      } else {
        listingsLastDocRef.current = page.lastDoc;
      }
      setHasMoreListings(page.hasMore);
      if (page.items.length > 0) {
        setOlderListings((prev) => mergeListingPagesDeduplicated(prev, page.items));
      }
    } catch (err) {
      console.warn('Load more listings warning:', err);
    } finally {
      setLoadingMoreListings(false);
    }
  }, [
    loadingMoreListings,
    hasMoreListings,
    isAdminListingsMode,
    marketplaceFilters,
    latestListings,
    fallbackNewestListings,
    olderListings,
  ]);

  const loadMoreReviews = useCallback(async () => {
    if (loadingMoreReviews || !hasMoreReviews || !reviewsLastDocRef.current) return;
    setLoadingMoreReviews(true);
    try {
      const page = await fetchReviewsPage({
        isAdmin: isSuperAdmin,
        cursor: reviewsLastDocRef.current,
        pageSize: MARKETPLACE_PAGE_SIZE,
      });
      hasLoadedExtraReviewsRef.current = true;
      if (page.lastDoc) {
        reviewsLastDocRef.current = page.lastDoc;
      }
      setHasMoreReviews(page.hasMore);
      if (page.items.length > 0) {
        setOlderReviews((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...page.items.filter((item) => !seen.has(item.id))];
        });
      }
    } catch (err) {
      console.warn('Load more reviews warning:', err);
    } finally {
      setLoadingMoreReviews(false);
    }
  }, [loadingMoreReviews, hasMoreReviews, isSuperAdmin]);

  const loadMoreMarketplaceRatings = useCallback(async () => {
    if (
      loadingMoreMarketplaceRatings ||
      !hasMoreMarketplaceRatings ||
      !ratingsLastDocRef.current
    ) {
      return;
    }
    setLoadingMoreMarketplaceRatings(true);
    try {
      const page = await fetchMarketplaceRatingsPage({
        isAdmin: isSuperAdmin,
        cursor: ratingsLastDocRef.current,
        pageSize: MARKETPLACE_PAGE_SIZE,
      });
      hasLoadedExtraRatingsRef.current = true;
      if (page.lastDoc) {
        ratingsLastDocRef.current = page.lastDoc;
      }
      setHasMoreMarketplaceRatings(page.hasMore);
      if (page.items.length > 0) {
        setOlderMarketplaceRatings((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...page.items.filter((item) => !seen.has(item.id))];
        });
      }
    } catch (err) {
      console.warn('Load more marketplace ratings warning:', err);
    } finally {
      setLoadingMoreMarketplaceRatings(false);
    }
  }, [loadingMoreMarketplaceRatings, hasMoreMarketplaceRatings, isSuperAdmin]);

  const refreshReviewsOnce = useCallback(async () => {
    const qReviews = query(
      collection(db, 'reviews'),
      where('rating_teaching', 'in', [1, 2, 3, 4, 5]),
      orderBy('created_at', 'desc'),
      limit(MARKETPLACE_PAGE_SIZE)
    );
    const snap = await getDocs(qReviews);
    const items = snap.docs.map((d) =>
      parseReviewDocData(d.id, d.data() as Record<string, unknown>)
    );
    items.sort(
      (a, b) =>
        b.rating_teaching - a.rating_teaching ||
        b.created_at.getTime() - a.created_at.getTime()
    );
    setLatestReviews(items);
  }, []);

  // One-time fallback fetch for Classroom verified reviews when navigated directly to Classroom
  useEffect(() => {
    if (
      isBackgrounded ||
      activeSection !== 'classroom' ||
      listenerPlan.marketplaceReviews ||
      reviews.length > 0
    ) {
      return;
    }
    let cancelled = false;
    void refreshReviewsOnce().catch((err) => {
      if (!cancelled) {
        console.warn('Classroom reviews fallback fetch warning:', err);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isBackgrounded, activeSection, listenerPlan.marketplaceReviews, reviews.length, refreshReviewsOnce]);

  // Personal Listings Listener (gated to provider/admin on Marketplace or MyPage; Classroom uses one-time fallback if needed)
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser) {
      setMyOwnListings([]);
      setMyListingsError('');
      return;
    }
    const qMine = query(
      collection(db, 'listings'),
      where('creator_id', '==', firebaseUser.uid)
    );
    if (!listenerPlan.myOwnListings) {
      if (
        !isBackgrounded &&
        activeSection === 'classroom' &&
        (profile?.role === 'instructor' || profile?.role === 'academy') &&
        myOwnListings.length === 0
      ) {
        let cancelled = false;
        void getDocs(qMine)
          .then((snap) => {
            if (cancelled) return;
            const items = snap.docs.map(parseListingDoc);
            items.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
            setMyOwnListings(items);
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      }
      return;
    }
    const isForegroundResume =
      resumeCount > 0 && resumeCount !== ownListingsResumeCountRef.current;
    ownListingsResumeCountRef.current = resumeCount;
    let cancelled = false;
    if (isForegroundResume) {
      void getDocsFromCache(qMine)
        .then((cacheSnap) => {
          if (cancelled || cacheSnap.empty) return;
          const items = cacheSnap.docs.map(parseListingDoc);
          items.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
          setMyOwnListings(items);
        })
        .catch(() => {});
    }
    setMyListingsError('');
    const unsubMine = registerListener(
      { key: 'listings:own', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          qMine,
          (snap) => {
            const items = snap.docs.map(parseListingDoc);
            items.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
            setMyOwnListings(items);
            setMyListingsError('');
          },
          (err) => {
            console.error('Personal listings listener error:', err);
            setMyListingsError(formatFirestoreUiError(err, langRef.current));
          }
        )
    );
    return () => {
      cancelled = true;
      unsubMine();
    };
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    listenerPlan.myOwnListings,
    isBackgrounded,
    resumeCount,
    activeSection,
    profile?.role,
    myOwnListings.length,
  ]);

  // Authenticated User / Super Admin Listeners: Chats & Enrollments
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser) {
      setChats([]);
      setChatsError('');
      setEnrollments([]);
      return;
    }

    setChatsError('');
    const uid = firebaseUser.uid;
    const studentChatMap = new Map<string, ChatThread>();
    const providerChatMap = new Map<string, ChatThread>();
    const syncChats = () => {
      const mergedMap = new Map<string, ChatThread>();
      studentChatMap.forEach((v, k) => mergedMap.set(k, v));
      providerChatMap.forEach((v, k) => mergedMap.set(k, v));
      const merged = Array.from(mergedMap.values())
        .filter((c) => {
          if (isSuperAdmin) return true;
          if (c.student_id === uid && c.student_hidden) return false;
          if (c.provider_id === uid && c.provider_hidden) return false;
          return true;
        })
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());
      setChats(merged);
    };

    const parseChat = (d: { id: string; data: () => Record<string, unknown> }): ChatThread => {
      const data = d.data();
      return {
        id: d.id,
        listing_id: String(data.listing_id),
        listing_title: String(data.listing_title),
        student_id: String(data.student_id),
        student_name: String(data.student_name),
        provider_id: String(data.provider_id),
        provider_name: String(data.provider_name),
        agreement_status: data.agreement_status as ChatThread['agreement_status'],
        agreed_price: Number(data.agreed_price),
        agreed_currency: data.agreed_currency ? String(data.agreed_currency) : undefined,
        agreed_sessions_count: Number(data.agreed_sessions_count),
        last_message: String(data.last_message),
        last_message_sender_id: data.last_message_sender_id
          ? String(data.last_message_sender_id)
          : undefined,
        last_message_at: data.last_message_at ? toDate(data.last_message_at) : undefined,
        student_last_read_at: data.student_last_read_at
          ? toDate(data.student_last_read_at)
          : undefined,
        provider_last_read_at: data.provider_last_read_at
          ? toDate(data.provider_last_read_at)
          : undefined,
        student_hidden: Boolean(data.student_hidden),
        provider_hidden: Boolean(data.provider_hidden),
        student_cleared_at: data.student_cleared_at ? toDate(data.student_cleared_at) : undefined,
        provider_cleared_at: data.provider_cleared_at ? toDate(data.provider_cleared_at) : undefined,
        created_at: toDate(data.created_at),
        updated_at: toDate(data.updated_at),
      };
    };

    const studentEnrMap = new Map<string, ClassEnrollment>();
    const providerEnrMap = new Map<string, ClassEnrollment>();
    const assignedEnrMap = new Map<string, ClassEnrollment>();
    const substituteEnrMap = new Map<string, ClassEnrollment>();
    const syncEnr = () => {
      const mergedMap = new Map<string, ClassEnrollment>();
      studentEnrMap.forEach((v, k) => mergedMap.set(k, v));
      providerEnrMap.forEach((v, k) => mergedMap.set(k, v));
      assignedEnrMap.forEach((v, k) => mergedMap.set(k, v));
      substituteEnrMap.forEach((v, k) => mergedMap.set(k, v));
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => a.scheduled_time.getTime() - b.scheduled_time.getTime()
      );
      setEnrollments(merged);
    };

    const parseEnr = (d: { id: string; data: () => Record<string, unknown> }): ClassEnrollment => {
      const data = d.data();
      return {
        id: d.id,
        listing_id: String(data.listing_id),
        listing_title: String(data.listing_title),
        student_id: String(data.student_id),
        student_name: String(data.student_name),
        provider_id: String(data.provider_id),
        provider_name: String(data.provider_name),
        assigned_teacher_id: data.assigned_teacher_id ? String(data.assigned_teacher_id) : undefined,
        assigned_teacher_uid: data.assigned_teacher_uid ? String(data.assigned_teacher_uid) : undefined,
        assigned_teacher_name: data.assigned_teacher_name ? String(data.assigned_teacher_name) : undefined,
        substitute_teacher_id: data.substitute_teacher_id
          ? String(data.substitute_teacher_id)
          : undefined,
        substitute_teacher_uid: data.substitute_teacher_uid
          ? String(data.substitute_teacher_uid)
          : undefined,
        substitute_teacher_name: data.substitute_teacher_name
          ? String(data.substitute_teacher_name)
          : undefined,
        substitute_session_id: data.substitute_session_id
          ? String(data.substitute_session_id)
          : undefined,
        substitute_session_date: data.substitute_session_date
          ? String(data.substitute_session_date)
          : undefined,
        linked_parent_ids: Array.isArray(data.linked_parent_ids)
          ? data.linked_parent_ids.map(String)
          : undefined,
        enrollment_type:
          data.enrollment_type === 'trial'
            ? 'trial'
            : data.enrollment_type === 'package'
            ? 'package'
            : undefined,
        trial_status:
          data.trial_status === 'scheduled' ||
          data.trial_status === 'completed' ||
          data.trial_status === 'converted' ||
          data.trial_status === 'dropped' ||
          data.trial_status === 'none'
            ? data.trial_status
            : undefined,
        trial_recommended_level: data.trial_recommended_level
          ? String(data.trial_recommended_level)
          : undefined,
        trial_suggested_package: data.trial_suggested_package
          ? String(data.trial_suggested_package)
          : undefined,
        trial_followup_status:
          data.trial_followup_status === 'converted_to_enrolled' ||
          data.trial_followup_status === 'pending_followup'
            ? (data.trial_followup_status as TrialFollowupStatus)
            : undefined,
        trial_assessment_notes: data.trial_assessment_notes
          ? String(data.trial_assessment_notes)
          : undefined,
        trial_assessed_at: data.trial_assessed_at ? toDate(data.trial_assessed_at) : undefined,
        trial_assessed_by_uid: data.trial_assessed_by_uid
          ? String(data.trial_assessed_by_uid)
          : undefined,
        trial_converted_at: data.trial_converted_at ? toDate(data.trial_converted_at) : undefined,
        scheduled_time: toDate(data.scheduled_time),
        duration_minutes: Number(data.duration_minutes),
        payment_status: data.payment_status as ClassEnrollment['payment_status'],
        attendance_status: data.attendance_status as ClassEnrollment['attendance_status'],
        payment_receipt_url: data.payment_receipt_url ? String(data.payment_receipt_url) : undefined,
        has_meeting_link: Boolean(data.has_meeting_link),
        link_status:
          data.link_status === 'link_uploaded' || data.link_status === 'pending_link'
            ? (data.link_status as SessionLinkStatus)
            : Boolean(data.has_meeting_link)
            ? 'link_uploaded'
            : 'pending_link',
        link_uploaded_at: data.link_uploaded_at ? toDate(data.link_uploaded_at) : undefined,
        link_uploaded_by_uid: data.link_uploaded_by_uid
          ? String(data.link_uploaded_by_uid)
          : undefined,
        package_total_sessions:
          data.package_total_sessions !== undefined ? Number(data.package_total_sessions) : undefined,
        sessions_consumed:
          data.sessions_consumed !== undefined ? Number(data.sessions_consumed) : undefined,
        last_attended_at: data.last_attended_at ? toDate(data.last_attended_at) : undefined,
        weekly_schedule: parseWeeklySchedule(data.weekly_schedule),
        scheduled_sessions: parseScheduledSessions(data.scheduled_sessions),
        renewal_requested_at: data.renewal_requested_at ? toDate(data.renewal_requested_at) : undefined,
        renewal_requested_by_uid: data.renewal_requested_by_uid
          ? String(data.renewal_requested_by_uid)
          : undefined,
        renewal_requested_by_name: data.renewal_requested_by_name
          ? String(data.renewal_requested_by_name)
          : undefined,
        renewal_request_note: data.renewal_request_note
          ? String(data.renewal_request_note)
          : undefined,
        renewal_request_status:
          data.renewal_request_status === 'pending' ||
          data.renewal_request_status === 'acknowledged' ||
          data.renewal_request_status === 'renewed'
            ? data.renewal_request_status
            : undefined,
        alerts_enabled: data.alerts_enabled !== undefined ? Boolean(data.alerts_enabled) : true,
        reminder_minutes_before:
          data.reminder_minutes_before !== undefined ? Number(data.reminder_minutes_before) : 30,
        student_hidden: data.student_hidden !== undefined ? Boolean(data.student_hidden) : undefined,
        provider_hidden: data.provider_hidden !== undefined ? Boolean(data.provider_hidden) : undefined,
        is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
        deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
        deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
        delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
        created_at: toDate(data.created_at),
        updated_at: toDate(data.updated_at),
      };
    };

    if (listenerPlan.allChatsAdmin || listenerPlan.allEnrollmentsAdmin) {
      const unsubAllChats = registerListener(
        { key: 'admin:chats:all', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            collection(db, 'chats'),
            (snap) => {
              setChatsError('');
              studentChatMap.clear();
              providerChatMap.clear();
              snap.docs.forEach((d) => studentChatMap.set(d.id, parseChat(d)));
              syncChats();
            },
            (err) => {
              console.error('Admin chats listener error:', err);
              setChatsError(formatFirestoreUiError(err, langRef.current));
            }
          )
      );
      const unsubAllEnr = registerListener(
        { key: 'admin:enrollments:all', screen: activeSection, essential: false },
        () =>
          onSnapshot(
            collection(db, 'classes_enrollments'),
            (snap) => {
              studentEnrMap.clear();
              providerEnrMap.clear();
              assignedEnrMap.clear();
              snap.docs.forEach((d) => studentEnrMap.set(d.id, parseEnr(d)));
              syncEnr();
            },
            (err) => {
              console.warn('Admin enrollments listener warning:', err);
            }
          )
      );
      return () => {
        unsubAllChats();
        unsubAllEnr();
      };
    }

    if (!profile?.role) {
      setChats([]);
      setEnrollments([]);
      setParentLinkedStudents([]);
      setStudentLinkedParents([]);
      setStudentLinkedParentsLoaded(false);
      setLinkedStudentEnrollments([]);
      return;
    }

    const unsubs: Array<() => void> = [];

    if (listenerPlan.chatsAsStudent) {
      unsubs.push(
        registerListener({ key: 'chats:student', screen: activeSection, essential: false }, () =>
          onSnapshot(
            query(collection(db, 'chats'), where('student_id', '==', uid)),
            (snap) => {
              setChatsError('');
              studentChatMap.clear();
              snap.docs.forEach((d) => studentChatMap.set(d.id, parseChat(d)));
              syncChats();
            },
            (err) => {
              console.error('Student chats listener error:', err);
              setChatsError(formatFirestoreUiError(err, langRef.current));
            }
          )
        )
      );
    }

    if (listenerPlan.chatsAsProvider) {
      unsubs.push(
        registerListener({ key: 'chats:provider', screen: activeSection, essential: false }, () =>
          onSnapshot(
            query(collection(db, 'chats'), where('provider_id', '==', uid)),
            (snap) => {
              setChatsError('');
              providerChatMap.clear();
              snap.docs.forEach((d) => providerChatMap.set(d.id, parseChat(d)));
              syncChats();
            },
            (err) => {
              console.error('Provider chats listener error:', err);
              setChatsError(formatFirestoreUiError(err, langRef.current));
            }
          )
        )
      );
    }

    if (listenerPlan.enrollmentsAsStudent) {
      unsubs.push(
        registerListener({ key: 'enrollments:student', screen: activeSection, essential: false }, () =>
          onSnapshot(
            query(collection(db, 'classes_enrollments'), where('student_id', '==', uid)),
            (snap) => {
              studentEnrMap.clear();
              snap.docs.forEach((d) => studentEnrMap.set(d.id, parseEnr(d)));
              syncEnr();
            },
            (err) => {
              console.warn('Student enrollments listener warning:', err);
            }
          )
        )
      );
    }

    if (listenerPlan.enrollmentsAsProvider) {
      unsubs.push(
        registerListener({ key: 'enrollments:provider', screen: activeSection, essential: false }, () =>
          onSnapshot(
            query(collection(db, 'classes_enrollments'), where('provider_id', '==', uid)),
            (snap) => {
              providerEnrMap.clear();
              snap.docs.forEach((d) => providerEnrMap.set(d.id, parseEnr(d)));
              syncEnr();
            },
            (err) => {
              console.warn('Provider enrollments listener warning:', err);
            }
          )
        )
      );
    }

    if (listenerPlan.enrollmentsAsAssignedTeacher) {
      unsubs.push(
        registerListener(
          { key: 'enrollments:assigned_teacher', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'classes_enrollments'), where('assigned_teacher_uid', '==', uid)),
              (snap) => {
                assignedEnrMap.clear();
                snap.docs.forEach((d) => assignedEnrMap.set(d.id, parseEnr(d)));
                syncEnr();
              },
              (err) => {
                console.warn('Assigned teacher enrollments listener warning:', err);
              }
            )
        )
      );
    }

    if (listenerPlan.enrollmentsAsSubstituteTeacher) {
      unsubs.push(
        registerListener(
          { key: 'enrollments:substitute_teacher', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(
                collection(db, 'classes_enrollments'),
                where('substitute_teacher_uid', '==', uid)
              ),
              (snap) => {
                substituteEnrMap.clear();
                snap.docs.forEach((d) => substituteEnrMap.set(d.id, parseEnr(d)));
                syncEnr();
              },
              (err) => {
                console.warn('Substitute teacher enrollments listener warning:', err);
              }
            )
        )
      );
    }

    if (listenerPlan.parentLinkedStudents) {
      unsubs.push(
        registerListener(
          { key: 'parent_links:linked_students', screen: activeSection, essential: false },
          () => subscribeParentLinkedStudents(uid, setParentLinkedStudents)
        )
      );
    } else if (!isBackgrounded) {
      setParentLinkedStudents([]);
    }

    if (listenerPlan.studentLinkedParents) {
      if (!isBackgrounded) {
        setStudentLinkedParentsLoaded(false);
      }
      unsubs.push(
        registerListener(
          { key: 'parent_links:linked_parents', screen: activeSection, essential: false },
          () =>
            subscribeStudentLinkedParents(uid, (links) => {
              setStudentLinkedParents(links);
              setStudentLinkedParentsLoaded(true);
            })
        )
      );
    } else if (!isBackgrounded) {
      setStudentLinkedParents([]);
      setStudentLinkedParentsLoaded(false);
    }

    if (listenerPlan.enrollmentsAsLinkedParent) {
      unsubs.push(
        registerListener(
          { key: 'enrollments:linked_parent', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(
                collection(db, 'classes_enrollments'),
                where('linked_parent_ids', 'array-contains', uid)
              ),
              (snap) => {
                const items = snap.docs
                  .map((d) => parseEnr(d))
                  .filter((e) => !e.is_deleted)
                  .sort((a, b) => a.scheduled_time.getTime() - b.scheduled_time.getTime());
                setLinkedStudentEnrollments(items);
              },
              (err) => {
                console.warn('Linked student enrollments listener warning:', err);
              }
            )
        )
      );
    } else if (!isBackgrounded) {
      setLinkedStudentEnrollments([]);
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    isSuperAdmin,
    profile?.role,
    isBackgrounded,
    listenerPlan.allChatsAdmin,
    listenerPlan.allEnrollmentsAdmin,
    listenerPlan.chatsAsStudent,
    listenerPlan.chatsAsProvider,
    listenerPlan.enrollmentsAsStudent,
    listenerPlan.enrollmentsAsProvider,
    listenerPlan.enrollmentsAsAssignedTeacher,
    listenerPlan.enrollmentsAsSubstituteTeacher,
    listenerPlan.parentLinkedStudents,
    listenerPlan.studentLinkedParents,
    listenerPlan.enrollmentsAsLinkedParent,
  ]);

  // Keep student's linked_parent_ids synchronized across active enrollments
  useEffect(() => {
    if (
      !isAuthenticatedAndVerified ||
      !firebaseUser ||
      !profile?.uid ||
      profile.role !== 'student' ||
      !studentLinkedParentsLoaded ||
      isSuperAdmin
    ) {
      return;
    }
    const ownEnrollments = enrollments.filter(
      (e) => e.student_id === profile.uid && !e.is_deleted
    );
    if (ownEnrollments.length === 0) return;
    const activeParentIds = studentLinkedParents.map((l) => l.parent_uid);
    const desiredSorted = Array.from(new Set(activeParentIds)).sort().join(',');
    const needsSync = ownEnrollments.some((e) => {
      const curr = Array.from(new Set((e.linked_parent_ids || []).filter(Boolean)))
        .sort()
        .join(',');
      return curr !== desiredSorted;
    });
    if (!needsSync) return;
    void syncStudentLinkedParentsOnEnrollments({
      studentUid: profile.uid,
      activeParentIds,
      enrollments: ownEnrollments,
    });
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    profile?.uid,
    profile?.role,
    studentLinkedParentsLoaded,
    isSuperAdmin,
    enrollments,
    studentLinkedParents,
  ]);

  // Real-time Course Groups Listener (Provider-owned, Assigned Teacher, & Member cohorts)
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser) {
      setCourseGroups([]);
      return;
    }

    const uid = firebaseUser.uid;
    const providerMap = new Map<string, CourseGroup>();
    const assignedMap = new Map<string, CourseGroup>();
    const substituteMap = new Map<string, CourseGroup>();
    const memberMap = new Map<string, CourseGroup>();
    const syncGroups = () => {
      const merged = new Map<string, CourseGroup>();
      providerMap.forEach((v, k) => merged.set(k, v));
      assignedMap.forEach((v, k) => merged.set(k, v));
      substituteMap.forEach((v, k) => merged.set(k, v));
      memberMap.forEach((v, k) => merged.set(k, v));
      const list = Array.from(merged.values()).sort(
        (a, b) => b.updated_at.getTime() - a.updated_at.getTime()
      );
      setCourseGroups(list);
    };

    const parseGroup = (d: { id: string; data: () => Record<string, unknown> }): CourseGroup => {
      const data = d.data();
      const { cleanNotes, meta } = stripScheduleMetaFromNotes(data.notes);
      const hasLink = Boolean(data.has_meeting_link);
      return {
        id: d.id,
        provider_id: String(data.provider_id || ''),
        provider_name: String(data.provider_name || ''),
        assigned_teacher_id: data.assigned_teacher_id
          ? String(data.assigned_teacher_id)
          : undefined,
        assigned_teacher_uid: data.assigned_teacher_uid
          ? String(data.assigned_teacher_uid)
          : undefined,
        assigned_teacher_name: data.assigned_teacher_name
          ? String(data.assigned_teacher_name)
          : undefined,
        substitute_teacher_id: data.substitute_teacher_id
          ? String(data.substitute_teacher_id)
          : undefined,
        substitute_teacher_uid: data.substitute_teacher_uid
          ? String(data.substitute_teacher_uid)
          : undefined,
        substitute_teacher_name: data.substitute_teacher_name
          ? String(data.substitute_teacher_name)
          : undefined,
        substitute_session_date: data.substitute_session_date
          ? String(data.substitute_session_date)
          : undefined,
        listing_id: data.listing_id ? String(data.listing_id) : undefined,
        listing_title: data.listing_title ? String(data.listing_title) : undefined,
        title: String(data.title || ''),
        member_ids: Array.isArray(data.member_ids) ? data.member_ids.map(String) : [],
        member_names: Array.isArray(data.member_names) ? data.member_names.map(String) : [],
        working_days: Array.isArray(data.working_days) ? data.working_days.map(String) : [],
        working_hours: String(data.working_hours || ''),
        next_session_at: data.next_session_at
          ? toDate(data.next_session_at)
          : data.next_session_utc_iso
          ? parseUtcDate(data.next_session_utc_iso)
          : meta?.s
          ? new Date(meta.s)
          : undefined,
        next_session_utc_iso: data.next_session_utc_iso
          ? String(data.next_session_utc_iso)
          : undefined,
        duration_minutes:
          data.duration_minutes !== undefined ? Number(data.duration_minutes) : undefined,
        has_meeting_link: hasLink,
        link_status:
          data.link_status === 'link_uploaded' || data.link_status === 'pending_link'
            ? (data.link_status as SessionLinkStatus)
            : hasLink
            ? 'link_uploaded'
            : 'pending_link',
        link_uploaded_at: data.link_uploaded_at ? toDate(data.link_uploaded_at) : undefined,
        link_uploaded_by_uid: data.link_uploaded_by_uid
          ? String(data.link_uploaded_by_uid)
          : undefined,
        alerts_enabled:
          data.alerts_enabled !== undefined
            ? Boolean(data.alerts_enabled)
            : meta?.a !== undefined
            ? meta.a
            : true,
        reminder_minutes_before:
          data.reminder_minutes_before !== undefined
            ? Number(data.reminder_minutes_before)
            : meta?.r !== undefined
            ? meta.r
            : 30,
        notes: cleanNotes || undefined,
        isChatMuted: data.isChatMuted !== undefined ? Boolean(data.isChatMuted) : false,
        showLeaderboard:
          data.showLeaderboard !== undefined ? Boolean(data.showLeaderboard) : true,
        inviteCode: data.inviteCode ? String(data.inviteCode) : undefined,
        isInviteActive:
          data.isInviteActive !== undefined ? Boolean(data.isInviteActive) : undefined,
        inviteUsesCount:
          data.inviteUsesCount !== undefined
            ? Math.max(0, Number(data.inviteUsesCount) || 0)
            : undefined,
        is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
        deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
        deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
        delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
        created_at: toDate(data.created_at),
        updated_at: toDate(data.updated_at),
      };
    };

    if (
      !listenerPlan.courseGroupsAsProvider &&
      !listenerPlan.courseGroupsAsAssignedTeacher &&
      !listenerPlan.courseGroupsAsSubstituteTeacher &&
      !listenerPlan.courseGroupsAsMember
    ) {
      if (!isBackgrounded) {
        setCourseGroups([]);
      }
      return;
    }

    const unsubs: Array<() => void> = [];

    if (listenerPlan.courseGroupsAsProvider) {
      unsubs.push(
        registerListener(
          { key: 'course_groups:provider', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'course_groups'), where('provider_id', '==', uid)),
              (snap) => {
                providerMap.clear();
                snap.docs.forEach((d) => providerMap.set(d.id, parseGroup(d)));
                syncGroups();
              },
              (err) => {
                console.warn('Course groups provider listener skipped:', err);
              }
            )
        )
      );
    }

    if (listenerPlan.courseGroupsAsAssignedTeacher) {
      unsubs.push(
        registerListener(
          { key: 'course_groups:assigned_teacher', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'course_groups'), where('assigned_teacher_uid', '==', uid)),
              (snap) => {
                assignedMap.clear();
                snap.docs.forEach((d) => assignedMap.set(d.id, parseGroup(d)));
                syncGroups();
              },
              (err) => {
                console.warn('Course groups assigned-teacher listener skipped:', err);
              }
            )
        )
      );
    }

    if (listenerPlan.courseGroupsAsSubstituteTeacher) {
      unsubs.push(
        registerListener(
          { key: 'course_groups:substitute_teacher', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'course_groups'), where('substitute_teacher_uid', '==', uid)),
              (snap) => {
                substituteMap.clear();
                snap.docs.forEach((d) => substituteMap.set(d.id, parseGroup(d)));
                syncGroups();
              },
              (err) => {
                console.warn('Course groups substitute-teacher listener skipped:', err);
              }
            )
        )
      );
    }

    if (listenerPlan.courseGroupsAsMember) {
      unsubs.push(
        registerListener(
          { key: 'course_groups:member', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'course_groups'), where('member_ids', 'array-contains', uid)),
              (snap) => {
                memberMap.clear();
                snap.docs.forEach((d) => memberMap.set(d.id, parseGroup(d)));
                syncGroups();
              },
              (err) => {
                console.warn('Course groups member listener skipped:', err);
              }
            )
        )
      );
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    isBackgrounded,
    listenerPlan.courseGroupsAsProvider,
    listenerPlan.courseGroupsAsAssignedTeacher,
    listenerPlan.courseGroupsAsSubstituteTeacher,
    listenerPlan.courseGroupsAsMember,
  ]);

  const refreshClassroomEvaluations = useCallback(async () => {
    if (!isAuthenticatedAndVerified || !firebaseUser || !profile?.role) {
      setStudentEvaluations([]);
      return;
    }
    const uid = firebaseUser.uid;
    try {
      if (profile.role === 'instructor' || isSuperAdmin) {
        const list = await fetchTeacherStudentEvaluations(uid);
        setStudentEvaluations(list);
      } else if (profile.role === 'academy') {
        const list = await fetchAcademyStudentEvaluations(uid);
        setStudentEvaluations(list);
      } else if (profile.role === 'student') {
        const list = await fetchStudentEvaluations(uid);
        setStudentEvaluations(list);
      } else {
        setStudentEvaluations([]);
      }
    } catch (err) {
      console.warn('Student evaluations fetch skipped:', err);
    }
  }, [isAuthenticatedAndVerified, firebaseUser, profile?.role, isSuperAdmin]);

  // Classroom-only Student Evaluations Loader (one-time getDocs by role when Classroom is open)
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser || activeSection !== 'classroom') {
      if (!isBackgrounded) {
        setStudentEvaluations([]);
      }
      return;
    }
    if (isBackgrounded) return;
    void refreshClassroomEvaluations();
  }, [isAuthenticatedAndVerified, firebaseUser, activeSection, isBackgrounded, refreshClassroomEvaluations]);

  // Student-side Silent Post-Session Feedback Listener (Classroom + Student only)
  useEffect(() => {
    if (!listenerPlan.studentQualityFeedback || !firebaseUser) {
      if (!isBackgrounded) {
        setStudentQualityFeedback([]);
      }
      return;
    }
    return registerListener(
      { key: 'classroom:student_quality_feedback', screen: 'classroom', essential: false },
      () => subscribeStudentSessionQualityFeedback(firebaseUser.uid, setStudentQualityFeedback)
    );
  }, [listenerPlan.studentQualityFeedback, firebaseUser, isBackgrounded]);

  // Academy-Only Quality Feedback Listener (Classroom + Academy only)
  useEffect(() => {
    if (!listenerPlan.academyQualityFeedback || !firebaseUser) {
      if (!isBackgrounded) {
        setAcademyQualityFeedback([]);
      }
      return;
    }
    return registerListener(
      { key: 'classroom:academy_quality_feedback', screen: 'classroom', essential: false },
      () => subscribeAcademySessionQualityFeedback(firebaseUser.uid, setAcademyQualityFeedback)
    );
  }, [listenerPlan.academyQualityFeedback, firebaseUser, isBackgrounded]);

  // Student Support Tickets Listener (Classroom + Student only)
  useEffect(() => {
    if (!listenerPlan.studentSupportTickets || !firebaseUser) {
      if (!isBackgrounded) {
        setStudentSupportTickets([]);
      }
      return;
    }
    return registerListener(
      { key: 'classroom:student_support_tickets', screen: 'classroom', essential: false },
      () => subscribeStudentSupportTickets(firebaseUser.uid, setStudentSupportTickets)
    );
  }, [listenerPlan.studentSupportTickets, firebaseUser, isBackgrounded]);

  // Academy Admin Support Inquiries Listener (Classroom + Academy only)
  useEffect(() => {
    if (!listenerPlan.academySupportTickets || !firebaseUser) {
      if (!isBackgrounded) {
        setAcademySupportTickets([]);
      }
      return;
    }
    return registerListener(
      { key: 'classroom:academy_support_tickets', screen: 'classroom', essential: false },
      () => subscribeAcademySupportTickets(firebaseUser.uid, setAcademySupportTickets)
    );
  }, [listenerPlan.academySupportTickets, firebaseUser, isBackgrounded]);

  // Real-time User-Created Protected Meeting Rooms Listener (Classroom / Admin only)
  useEffect(() => {
    if (
      !isAuthenticatedAndVerified ||
      !firebaseUser ||
      (!listenerPlan.meetingRoomsSent && !listenerPlan.meetingRoomsReceived)
    ) {
      if (!isBackgrounded) {
        setMeetingRooms([]);
      }
      return;
    }

    const uid = firebaseUser.uid;
    const sentMap = new Map<string, MeetingRoom>();
    const receivedMap = new Map<string, MeetingRoom>();
    const syncRooms = () => {
      const merged = new Map<string, MeetingRoom>();
      sentMap.forEach((v, k) => merged.set(k, v));
      receivedMap.forEach((v, k) => merged.set(k, v));
      const list = Array.from(merged.values()).sort(
        (a, b) => b.updated_at.getTime() - a.updated_at.getTime()
      );
      setMeetingRooms(list);
    };

    const parseRoom = (d: { id: string; data: () => Record<string, unknown> }): MeetingRoom => {
      const data = d.data();
      const { cleanNotes, meta } = stripScheduleMetaFromNotes(data.notes);
      return {
        id: d.id,
        title: String(data.title || ''),
        sender_id: String(data.sender_id || ''),
        sender_name: String(data.sender_name || ''),
        target_type: (data.target_type === 'group' ? 'group' : 'individual') as MeetingRoom['target_type'],
        recipient_ids: Array.isArray(data.recipient_ids) ? data.recipient_ids.map(String) : [],
        recipient_names: Array.isArray(data.recipient_names) ? data.recipient_names.map(String) : [],
        group_id: data.group_id ? String(data.group_id) : undefined,
        group_title: data.group_title ? String(data.group_title) : undefined,
        scheduled_at: data.scheduled_at
          ? toDate(data.scheduled_at)
          : meta?.s
          ? new Date(meta.s)
          : undefined,
        duration_minutes:
          data.duration_minutes !== undefined
            ? Number(data.duration_minutes)
            : meta?.d,
        alerts_enabled:
          data.alerts_enabled !== undefined
            ? Boolean(data.alerts_enabled)
            : meta?.a !== undefined
            ? meta.a
            : true,
        reminder_minutes_before:
          data.reminder_minutes_before !== undefined
            ? Number(data.reminder_minutes_before)
            : meta?.r !== undefined
            ? meta.r
            : 30,
        notes: cleanNotes || undefined,
        has_link: Boolean(data.has_link),
        is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
        deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
        deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
        delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
        created_at: toDate(data.created_at),
        updated_at: toDate(data.updated_at),
      };
    };

    const unsubs: Array<() => void> = [];
    if (listenerPlan.meetingRoomsSent) {
      unsubs.push(
        registerListener(
          { key: 'meeting_rooms:sent', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'meeting_rooms'), where('sender_id', '==', uid)),
              (snap) => {
                sentMap.clear();
                snap.docs.forEach((d) => sentMap.set(d.id, parseRoom(d)));
                syncRooms();
              },
              (err) => {
                console.warn('Meeting rooms sent listener skipped:', err);
              }
            )
        )
      );
    }

    if (listenerPlan.meetingRoomsReceived) {
      unsubs.push(
        registerListener(
          { key: 'meeting_rooms:received', screen: activeSection, essential: false },
          () =>
            onSnapshot(
              query(collection(db, 'meeting_rooms'), where('recipient_ids', 'array-contains', uid)),
              (snap) => {
                receivedMap.clear();
                snap.docs.forEach((d) => receivedMap.set(d.id, parseRoom(d)));
                syncRooms();
              },
              (err) => {
                console.warn('Meeting rooms received listener skipped:', err);
              }
            )
        )
      );
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    listenerPlan.meetingRoomsSent,
    listenerPlan.meetingRoomsReceived,
  ]);

  // Real-time Unread Notifications Listener (server-filtered to is_read == false, paused on background while FCM handles push)
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser) {
      setRawUnreadNotifications([]);
      setRawNotificationsLoaded(false);
      setLiveToastNotification(null);
      seenNotifIdsRef.current = null;
      dispatchedExpiryNotifsRef.current.clear();
      dispatchedClassRemindersRef.current.clear();
      return;
    }

    if (!listenerPlan.unreadNotifications) {
      return;
    }

    const isForegroundResume =
      resumeCount > 0 && resumeCount !== notifResumeCountRef.current;
    notifResumeCountRef.current = resumeCount;

    if (!isForegroundResume) {
      seenNotifIdsRef.current = null;
      dispatchedExpiryNotifsRef.current.clear();
      dispatchedClassRemindersRef.current.clear();
      setRawNotificationsLoaded(false);
    }

    const q = query(
      collection(db, 'notifications'),
      where('recipient_id', '==', firebaseUser.uid),
      where('is_read', '==', false)
    );

    const parseNotifItems = (docs: Array<{ id: string; data: () => Record<string, unknown> }>) =>
      docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            recipient_id: String(data.recipient_id || ''),
            sender_id: String(data.sender_id || ''),
            sender_name: String(data.sender_name || ''),
            type: (data.type || 'general') as NotificationType,
            title: String(data.title || ''),
            body: String(data.body || ''),
            related_id: data.related_id ? String(data.related_id) : undefined,
            target_section: (data.target_section || 'workspace') as AppNotification['target_section'],
            is_read: Boolean(data.is_read),
            is_dismissed:
              data.is_dismissed !== undefined ? Boolean(data.is_dismissed) : undefined,
            read_at: data.read_at ? toDate(data.read_at) : undefined,
            dismissed_at: data.dismissed_at ? toDate(data.dismissed_at) : undefined,
            created_at: toDate(data.created_at),
          };
        })
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

    let cancelled = false;
    if (isForegroundResume) {
      void getDocsFromCache(q)
        .then((cacheSnap) => {
          if (cancelled || cacheSnap.empty) return;
          setRawUnreadNotifications(parseNotifItems(cacheSnap.docs));
          setRawNotificationsLoaded(true);
        })
        .catch(() => {});
    }

    const unsub = registerListener(
      { key: 'notifications:unread', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          q,
          (snap) => {
            setRawUnreadNotifications(parseNotifItems(snap.docs));
            setRawNotificationsLoaded(true);
          },
          (err) => {
            setRawNotificationsLoaded(true);
            console.warn('Notifications listener skipped:', err);
          }
        )
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [isAuthenticatedAndVerified, firebaseUser, listenerPlan.unreadNotifications, resumeCount]);

  // Process only recent unread account notifications (toast, system tray, and archive stale pre-cutoff docs)
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser || !notificationsLoaded) return;

    const uid = firebaseUser.uid;
    const hasPersistedCutoff = Boolean(
      privateInfo?.notifications_last_checked_at || privateInfo?.last_login_at
    );
    if (hasPersistedCutoff && notifCutoffMs > 0) {
      const staleIds = findStalePreCutoffNotificationIds(rawUnreadNotifications, {
        currentUserUid: uid,
        cutoffMs: notifCutoffMs,
      }).filter((id) => !archivedStaleNotifIdsRef.current.has(id));

      if (staleIds.length > 0) {
        staleIds.forEach((id) => archivedStaleNotifIdsRef.current.add(id));
        void archivePreCutoffNotifications(staleIds);
      }
    }

    const recentIds = notifications.map((i) => i.id);
    if (recentIds.length > 0) {
      void markNotificationsSeenInBackground(recentIds);
    }

    const phoneState = getPhoneNotifiedState(uid);
    if (seenNotifIdsRef.current === null) {
      seenNotifIdsRef.current = new Set(recentIds);
      const missedRecent = notifications.filter(
        (i) => !phoneState.ids.has(i.id) && shouldDispatchPhoneAlertForType(i.type)
      );
      if (missedRecent.length > 0) {
        setLiveToastNotification(missedRecent[0]);
        for (const notif of missedRecent.slice(0, 5).reverse()) {
          void dispatchSystemNotification({
            id: notif.id,
            title: notif.title,
            body: notif.body,
            section: notif.target_section,
            relatedId: notif.related_id,
            type: notif.type,
          });
        }
      }
      if (recentIds.length > 0) {
        markPhoneNotifiedIds(uid, recentIds);
      }
      return;
    }

    const newlyArrived = notifications.filter((i) => !seenNotifIdsRef.current!.has(i.id));
    recentIds.forEach((id) => seenNotifIdsRef.current!.add(id));
    if (newlyArrived.length > 0) {
      setLiveToastNotification(newlyArrived[0]);
      const phoneAllowed = newlyArrived.filter((i) => shouldDispatchPhoneAlertForType(i.type));
      for (const notif of phoneAllowed.slice(0, 5).reverse()) {
        void dispatchSystemNotification({
          id: notif.id,
          title: notif.title,
          body: notif.body,
          section: notif.target_section,
          relatedId: notif.related_id,
          type: notif.type,
        });
      }
      markPhoneNotifiedIds(
        uid,
        newlyArrived.map((i) => i.id)
      );
    }
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    notificationsLoaded,
    notifications,
    rawUnreadNotifications,
    notifCutoffMs,
    privateInfo?.notifications_last_checked_at,
    privateInfo?.last_login_at,
  ]);

  // Owner-only Paid Listing Expiration & Renewal Alert Dispatcher + Auto-Suspend on Expiry
  const [expiryTickMs, setExpiryTickMs] = useState(() => Date.now());

  useEffect(() => {
    const delay = getNextListingExpiryDelayMs(myOwnListings, expiryTickMs);
    if (delay === null) return;
    const timer = window.setTimeout(() => setExpiryTickMs(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [myOwnListings, expiryTickMs]);

  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser || !profile || !notificationsLoaded) {
      return;
    }

    const existingIds = new Set(notifications.map((n) => n.id));
    const nowMs = Date.now();

    for (const listing of myOwnListings) {
      if (!listing.expires_at || !isValidDate(listing.expires_at)) continue;
      if (listing.status === 'moderated' || listing.status === 'closed') continue;

      const expired = isListingExpired(listing, nowMs);

      // Dispatch expiry / expiring-soon owner notifications for paid listings
      if (
        subscriptionSettings.subscriptions_enabled &&
        isPaidListing(listing) &&
        (listing.status === 'active' || expired)
      ) {
        const remainingDays = getListingRemainingDays(listing, nowMs);
        const expiringSoon =
          listing.status === 'active' && isListingExpiringSoon(listing, nowMs);

        if (remainingDays !== null && (expired || expiringSoon)) {
          const milestone = expired
            ? 'expired'
            : remainingDays <= 1
            ? '1d'
            : remainingDays <= 3
            ? '3d'
            : remainingDays <= 7
            ? '7d'
            : '14d';

          const expiresDayStamp = listing.expires_at
            .toISOString()
            .slice(0, 10)
            .replace(/-/g, '');
          const notifId = `exp_${listing.id}_${expiresDayStamp}_${milestone}`
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 128);

          let alreadyDispatched =
            existingIds.has(notifId) || dispatchedExpiryNotifsRef.current.has(notifId);
          const storageKey = `sila_exp_ntf_${notifId}`;
          if (!alreadyDispatched) {
            try {
              if (window.localStorage.getItem(storageKey)) {
                dispatchedExpiryNotifsRef.current.add(notifId);
                alreadyDispatched = true;
              } else {
                window.localStorage.setItem(storageKey, '1');
              }
            } catch {
              // Ignore storage restrictions
            }
          }

          if (!alreadyDispatched) {
            dispatchedExpiryNotifsRef.current.add(notifId);
            const firstLine = listing.title.split('\n')[0].trim();
            const shortTitle =
              Array.from(firstLine || listing.title.trim())
                .slice(0, 60)
                .join('') || 'Course';
            const dateStr = formatDateOnly(listing.expires_at, lang);
            const remLabel = formatRemainingDaysLabel(remainingDays, lang);

            const title = expired
              ? t('listingExpiredNotifTitle')
              : t('listingExpiringNotifTitle', { remaining: remLabel });

            const body = expired
              ? t('listingExpiredNotifBody', { title: shortTitle, date: dateStr })
              : t('listingExpiringNotifBody', {
                  title: shortTitle,
                  date: dateStr,
                  remaining: remLabel,
                });

            void dispatchListingExpiryNotification({
              recipientId: profile.uid,
              senderName: t('silaPlatformSender'),
              listingId: listing.id,
              title,
              body,
              customId: notifId,
            });
          }
        }
      }

      // Automatically suspend expired active listings in Firestore so they remain suspended until renewed or deleted
      if (expired && listing.status === 'active') {
        const suspendKey = `${listing.id}_${listing.expires_at.getTime()}`;
        if (!autoSuspendedExpiryRef.current.has(suspendKey)) {
          autoSuspendedExpiryRef.current.add(suspendKey);
          void updateListingStatus(listing.id, 'paused').catch(() => {
            autoSuspendedExpiryRef.current.delete(suspendKey);
          });
        }
      }
    }
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    profile,
    myOwnListings,
    notifications,
    notificationsLoaded,
    subscriptionSettings.subscriptions_enabled,
    lang,
    expiryTickMs,
  ]);

  // Scheduled Class, Course Group & Meeting Room Reminder Dispatcher
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser || !profile || !notificationsLoaded || isBackgrounded) {
      return;
    }

    const checkUpcomingReminders = () => {
      const nowMs = Date.now();
      const existingIds = new Set(notifications.map((n) => n.id));
      const phoneAllowed = shouldDispatchPhoneAlertForType('class_reminder');

      interface ScheduledReminderItem {
        prefix: string;
        id: string;
        title: string;
        scheduledAt: Date;
        alertsEnabled: boolean;
        leadMinutes: number;
      }

      const candidates: ScheduledReminderItem[] = [];

      courseGroups.forEach((grp) => {
        if (grp.next_session_at) {
          candidates.push({
            prefix: 'grp',
            id: grp.id,
            title: grp.title,
            scheduledAt: grp.next_session_at,
            alertsEnabled: grp.alerts_enabled !== false,
            leadMinutes: grp.reminder_minutes_before ?? 30,
          });
        }
      });

      meetingRooms.forEach((room) => {
        if (room.scheduled_at) {
          candidates.push({
            prefix: 'mtg',
            id: room.id,
            title: room.title,
            scheduledAt: room.scheduled_at,
            alertsEnabled: room.alerts_enabled !== false,
            leadMinutes: room.reminder_minutes_before ?? 30,
          });
        }
      });

      enrollments.forEach((enr) => {
        if (
          enr.payment_status === 'approved' &&
          enr.attendance_status !== 'completed' &&
          enr.attendance_status !== 'missed'
        ) {
          candidates.push({
            prefix: 'enr',
            id: enr.id,
            title: enr.listing_title,
            scheduledAt: enr.scheduled_time,
            alertsEnabled: enr.alerts_enabled !== false,
            leadMinutes: enr.reminder_minutes_before ?? 30,
          });
        }
      });

      for (const item of candidates) {
        if (!item.alertsEnabled) continue;
        const sessionMs = item.scheduledAt.getTime();
        if (Number.isNaN(sessionMs)) continue;
        const leadMs = Math.max(0, item.leadMinutes) * 60_000;
        if (nowMs < sessionMs - leadMs || nowMs > sessionMs + 10 * 60_000) {
          continue;
        }

        const epochMinute = Math.floor(sessionMs / 60_000);
        const notifId = `rem_${item.prefix}_${item.id}_${epochMinute}`
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 128);

        if (existingIds.has(notifId) || dispatchedClassRemindersRef.current.has(notifId)) {
          continue;
        }

        const storageKey = `sila_cls_rem_${notifId}`;
        try {
          if (window.localStorage.getItem(storageKey)) {
            dispatchedClassRemindersRef.current.add(notifId);
            continue;
          }
          window.localStorage.setItem(storageKey, '1');
        } catch {
          // Ignore storage restrictions
        }

        dispatchedClassRemindersRef.current.add(notifId);
        const whenStr = formatDateTimeWithTimeZone(item.scheduledAt, lang);
        const title = t('classReminderTitle', { title: item.title });
        const body = t('classReminderBody', { title: item.title, when: whenStr });

        void createNotification({
          recipient_id: profile.uid,
          sender_id: profile.uid,
          sender_name: t('scheduleReminderSender'),
          type: 'class_reminder',
          title,
          body,
          target_section: 'classroom',
          related_id: item.id,
          allowSelf: true,
          customId: notifId,
        }).then((created) => {
          if (created && phoneAllowed) {
            setLiveToastNotification({
              id: notifId,
              recipient_id: profile.uid,
              sender_id: profile.uid,
              sender_name: t('scheduleReminderSender'),
              type: 'class_reminder',
              title,
              body,
              target_section: 'classroom',
              related_id: item.id,
              is_read: false,
              created_at: new Date(),
            });
            void dispatchSystemNotification({
              id: notifId,
              title,
              body,
              section: 'classroom',
              relatedId: item.id,
              type: 'class_reminder',
            });
          }
        });
      }
    };

    checkUpcomingReminders();
    const timer = window.setInterval(checkUpcomingReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [
    isAuthenticatedAndVerified,
    firebaseUser,
    profile,
    isBackgrounded,
    courseGroups,
    meetingRooms,
    enrollments,
    notifications,
    notificationsLoaded,
    lang,
  ]);

  // Auto-dismiss floating live notification toast after 6 seconds
  useEffect(() => {
    if (!liveToastNotification) return;
    const timer = window.setTimeout(() => setLiveToastNotification(null), 6000);
    return () => window.clearTimeout(timer);
  }, [liveToastNotification]);

  // Super Admin Global Listeners
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !firebaseUser || !isSuperAdmin) {
      setAdminSubscriptions([]);
      setAdminUsers([]);
      setAdminUsersError(null);
      setAdminLogs([]);
      setAdminAuditLogs([]);
      return;
    }
    if (!listenerPlan.adminGlobalCollections) {
      return;
    }
    const isForegroundResume =
      resumeCount > 0 && resumeCount !== adminResumeCountRef.current;
    adminResumeCountRef.current = resumeCount;
    if (isForegroundResume) {
      void Promise.all([
        getDocsFromCache(query(collection(db, 'subscriptions'), orderBy('created_at', 'desc'))).catch(() => null),
        getDocsFromCache(collection(db, 'users')).catch(() => null),
      ]);
    }

    const unsubSubs = registerListener(
      { key: 'admin:subscriptions', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          query(collection(db, 'subscriptions'), orderBy('created_at', 'desc')),
          (snap) => {
            setAdminSubscriptions(
              snap.docs.map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  user_id: String(data.user_id),
                  user_name: String(data.user_name),
                  user_role: data.user_role,
                  plan_type: data.plan_type,
                  status: data.status,
                  price_amount: Number(data.price_amount),
                  currency: data.currency ? String(data.currency) : undefined,
                  duration_days: data.duration_days !== undefined ? Number(data.duration_days) : undefined,
                  payment_method: data.payment_method,
                  payer_identifier: data.payer_identifier ? String(data.payer_identifier) : undefined,
                  transaction_reference: data.transaction_reference
                    ? String(data.transaction_reference)
                    : undefined,
                  smart_payment_code: data.smart_payment_code
                    ? String(data.smart_payment_code)
                    : undefined,
                  claim_id: data.claim_id ? String(data.claim_id) : undefined,
                  verification_mode: data.verification_mode || undefined,
                  payment_receipt_url: data.payment_receipt_url
                    ? String(data.payment_receipt_url)
                    : undefined,
                  start_date: data.start_date ? toDate(data.start_date) : undefined,
                  end_date: data.end_date ? toDate(data.end_date) : undefined,
                  is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
                  deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
                  deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
                  delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
                  pre_delete_status: data.pre_delete_status || undefined,
                  created_at: toDate(data.created_at),
                  updated_at: toDate(data.updated_at),
                };
              })
            );
          },
          (err) => {
            console.warn('Admin subscriptions listener warning:', err);
          }
        )
    );

    const unsubUsers = registerListener(
      { key: 'admin:users', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          collection(db, 'users'),
          (snap) => {
            setAdminUsersError(null);
            const mappedUsers: UserProfile[] = snap.docs.map((d) =>
              mapFirestoreUserDoc(d.id, d.data() as Record<string, unknown>)
            );
            setAdminUsers(sortUsersForAdmin(mappedUsers));
          },
          (err) => {
            console.warn('Admin users listener warning:', err);
            setAdminUsersError(formatFirestoreUiError(err, lang));
          }
        )
    );

    const unsubLogs = registerListener(
      { key: 'admin:user_activity_logs', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          query(collection(db, 'user_activity_logs'), orderBy('created_at', 'desc'), limit(250)),
          (snap) => {
            setAdminLogs(
              snap.docs.map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  user_id: String(data.user_id),
                  action_type: String(data.action_type),
                  summary: String(data.summary),
                  metadata: (data.metadata ?? {}) as Record<string, string | number | boolean>,
                  created_at: toDate(data.created_at),
                };
              })
            );
          },
          (err) => {
            console.warn('Admin activity logs listener warning:', err);
          }
        )
    );

    const unsubAuditLogs = registerListener(
      { key: 'admin:audit_logs', screen: activeSection, essential: false },
      () =>
        onSnapshot(
          query(collection(db, 'admin_audit_logs'), orderBy('created_at', 'desc'), limit(150)),
          (snap) => {
            setAdminAuditLogs(
              snap.docs.map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  actor_uid: String(data.actor_uid || ''),
                  actor_email: data.actor_email ? String(data.actor_email) : undefined,
                  action_type: String(data.action_type || ''),
                  target_user_id: String(data.target_user_id || ''),
                  target_collection: String(data.target_collection || ''),
                  target_doc_id: String(data.target_doc_id || ''),
                  reason: String(data.reason || ''),
                  summary: String(data.summary || ''),
                  shared_party_preserved: Boolean(data.shared_party_preserved),
                  before_snapshot:
                    data.before_snapshot && typeof data.before_snapshot === 'object'
                      ? (data.before_snapshot as Record<string, string | number | boolean>)
                      : undefined,
                  after_snapshot:
                    data.after_snapshot && typeof data.after_snapshot === 'object'
                      ? (data.after_snapshot as Record<string, string | number | boolean>)
                      : undefined,
                  created_at: toDate(data.created_at),
                };
              })
            );
          },
          (err) => {
            console.warn('Admin audit logs listener warning:', err);
          }
        )
    );

    return () => {
      unsubSubs();
      unsubUsers();
      unsubLogs();
      unsubAuditLogs();
    };
  }, [isAuthenticatedAndVerified, firebaseUser, isSuperAdmin, listenerPlan.adminGlobalCollections, resumeCount]);

  const unreadNotificationsCount = notifications.length;

  const markChatReadOptimisticallyAndPersist = useCallback(
    (chat: ChatThread, unreadMessageIds: string[] = []) => {
      if (!isAuthenticatedAndVerified) return;
      const uid = firebaseUser?.uid;
      if (!uid) return;
      const isStudent = chat.student_id === uid;
      const isProvider = chat.provider_id === uid;
      if (!isStudent && !isProvider) return;

      const activityMs = getChatActivityTimestampMs(chat);
      if (activityMs > 0) {
        setAcknowledgedChatActivityMs((prev) => {
          if ((prev[chat.id] ?? 0) >= activityMs) return prev;
          return { ...prev, [chat.id]: activityMs };
        });
      }

      const persistedReadMs =
        chat[isStudent ? 'student_last_read_at' : 'provider_last_read_at']?.getTime?.() ?? 0;
      const alreadyPersistedForActivity =
        persistedReadMs >= activityMs ||
        (persistedChatReadActivityRef.current[chat.id] ?? 0) >= activityMs;
      const needsChatTimestampWrite =
        activityMs > 0 && !alreadyPersistedForActivity && isChatUnreadForUser(chat, uid);

      if (needsChatTimestampWrite || unreadMessageIds.length > 0) {
        if (activityMs > 0) {
          persistedChatReadActivityRef.current[chat.id] = Math.max(
            persistedChatReadActivityRef.current[chat.id] ?? 0,
            activityMs
          );
        }
        void markChatAsRead({
          chatId: chat.id,
          isStudent,
          readerUid: uid,
          unreadMessageIds,
        });
      }
    },
    [isAuthenticatedAndVerified, firebaseUser?.uid]
  );

  const openChatById = useCallback(
    (chatId: string) => {
      if (isPendingEmailVerification) return;
      if (!isAuthenticatedAndVerified) {
        setAuthModalOpen(true);
        return;
      }
      const target = chats.find((c) => c.id === chatId);
      if (target) {
        markChatReadOptimisticallyAndPersist(target);
      }
      setSelectedChatId(chatId);
      setWorkspaceTab('chats');
      navigateToSection('workspace');
    },
    [isPendingEmailVerification, isAuthenticatedAndVerified, chats, markChatReadOptimisticallyAndPersist]
  );

  const handleMarkSingleNotificationRead = useCallback((notificationId: string) => {
    if (!notificationId || !isAuthenticatedAndVerified) return;
    setOptimisticallyHandledNotifIds((prev) => {
      if (prev.has(notificationId)) return prev;
      const next = new Set(prev);
      next.add(notificationId);
      return next;
    });
    setLiveToastNotification((prev) => (prev?.id === notificationId ? null : prev));
    void markNotificationRead(notificationId);
  }, [isAuthenticatedAndVerified]);

  const handleDismissSingleNotification = useCallback((notificationId: string) => {
    if (!notificationId || !isAuthenticatedAndVerified) return;
    setOptimisticallyHandledNotifIds((prev) => {
      if (prev.has(notificationId)) return prev;
      const next = new Set(prev);
      next.add(notificationId);
      return next;
    });
    setLiveToastNotification((prev) => (prev?.id === notificationId ? null : prev));
    void dismissNotification(notificationId);
  }, [isAuthenticatedAndVerified]);

  const handleMarkAllRecentNotificationsRead = useCallback(
    (items: AppNotification[]) => {
      if (!isAuthenticatedAndVerified) return;
      const uid = firebaseUser?.uid;
      setOptimisticallyHandledNotifIds((prev) => {
        const next = new Set(prev);
        items.forEach((n) => next.add(n.id));
        return next;
      });
      setLiveToastNotification(null);
      void markAllNotificationsRead(items, uid);
    },
    [isAuthenticatedAndVerified, firebaseUser?.uid]
  );

  const handleNotificationNavigate = (
    section: AppSection,
    relatedId?: string,
    type?: AppNotification['type']
  ) => {
    if (isPendingEmailVerification || !isAuthenticatedAndVerified) return;
    if (section === 'workspace' && (type === 'new_chat' || type === 'new_message') && relatedId) {
      openChatById(relatedId);
      return;
    } else if (section === 'mypage' && relatedId) {
      setFocusedListingId(relatedId);
    }
    const targetSection: AppSection =
      type === 'class_reminder' || type === 'group_added' ? 'classroom' : section;
    navigateToSection(targetSection);
  };

  const handleStartChatFromProfileModal = async (listing: Listing) => {
    if (isPendingEmailVerification) {
      setProfileModalTarget(null);
      return;
    }
    if (!firebaseUser) {
      setProfileModalTarget(null);
      setAuthModalOpen(true);
      return;
    }
    if (!isAuthenticatedAndVerified) {
      throw new Error(formatAuthError({ code: 'auth/email-not-verified' }, lang));
    }
    if (!profile) {
      throw new Error(t('profileSyncingWaitMsg'));
    }
    const chatId = await startOrOpenChat({ listing, currentUser: profile });
    openChatById(chatId);
  };

  const autoBackupSignature = [
    profile?.uid || '',
    profile?.updated_at?.getTime?.() || 0,
    myOwnListings.length,
    myOwnListings.map((l) => `${l.id}:${l.updated_at.getTime()}:${l.status}`).join(','),
    chats.length,
    chats.map((c) => `${c.id}:${c.updated_at.getTime()}`).join(','),
    enrollments.length,
    courseGroups.length,
    meetingRooms.length,
    notifications.length,
    isSuperAdmin ? `adm:${adminUsers.length}:${adminSubscriptions.length}:${listings.length}` : '',
    featureFlagsConfig.updated_at?.getTime?.() || 0,
    remoteVariablesConfig.updated_at?.getTime?.() || 0,
  ].join('|');

  const rolloutContext = {
    uid: isAuthenticatedAndVerified ? firebaseUser?.uid ?? null : null,
    deviceId: deviceInstallId,
  };

  const activeAnnouncementText =
    lang === 'ar'
      ? remoteVariablesConfig.announcement_text_ar || remoteVariablesConfig.announcement_text_en
      : remoteVariablesConfig.announcement_text_en || remoteVariablesConfig.announcement_text_ar;
  const activeAnnouncementKey = `${remoteVariablesConfig.announcement_tone}:${activeAnnouncementText}:${remoteVariablesConfig.announcement_link_url}`;
  const showAnnouncementBanner =
    remoteVariablesConfig.announcement_enabled &&
    Boolean(activeAnnouncementText.trim()) &&
    dismissedAnnouncementKey !== activeAnnouncementKey;
  const activeAnnouncementLink = getSafeRemoteHttpUrl(remoteVariablesConfig.announcement_link_url);
  const activeAnnouncementLinkLabel =
    lang === 'ar'
      ? remoteVariablesConfig.announcement_link_label_ar ||
        remoteVariablesConfig.announcement_link_label_en ||
        t('learnMoreDefault')
      : remoteVariablesConfig.announcement_link_label_en ||
        remoteVariablesConfig.announcement_link_label_ar ||
        t('learnMoreDefault');

  const restrictedCreatorIds = useMemo(() => {
    const set = new Set<string>();
    adminUsers.forEach((u) => {
      if (evaluateAccountRestriction(u).restricted) {
        set.add(u.uid);
      }
    });
    return set;
  }, [adminUsers]);

  const visibleMarketplaceListings = useMemo(
    () => filterActiveNonDeletedListings(listings, restrictedCreatorIds),
    [listings, restrictedCreatorIds]
  );
  const visibleMyOwnListings = useMemo(
    () => (isAuthenticatedAndVerified ? filterActiveNonDeletedListings(myOwnListings) : []),
    [isAuthenticatedAndVerified, myOwnListings]
  );
  const activeOwnListingsCount = useMemo(
    () =>
      visibleMyOwnListings.filter((l) => l.status === 'active' && !isListingExpired(l)).length,
    [visibleMyOwnListings]
  );
  const visibleUserChats = useMemo(() => {
    const uid = isAuthenticatedAndVerified ? firebaseUser?.uid : undefined;
    if (!uid) return [];
    return chats.filter((c) => {
      if (c.student_id === uid && c.student_hidden) return false;
      if (c.provider_id === uid && c.provider_hidden) return false;
      return true;
    });
  }, [isAuthenticatedAndVerified, chats, firebaseUser?.uid]);
  const visibleUserEnrollments = useMemo(
    () =>
      isAuthenticatedAndVerified
        ? filterVisibleEnrollmentsForUser(enrollments, firebaseUser?.uid)
        : [],
    [isAuthenticatedAndVerified, enrollments, firebaseUser?.uid]
  );
  const visibleCourseGroups = useMemo(
    () => (isAuthenticatedAndVerified ? filterActiveCourseGroups(courseGroups) : []),
    [isAuthenticatedAndVerified, courseGroups]
  );
  const visibleMeetingRooms = useMemo(
    () => (isAuthenticatedAndVerified ? filterActiveMeetingRooms(meetingRooms) : []),
    [isAuthenticatedAndVerified, meetingRooms]
  );

  const unreadChatsCount = useMemo(
    () =>
      countUnreadChatsForUser(
        visibleUserChats,
        isAuthenticatedAndVerified ? firebaseUser?.uid : undefined,
        acknowledgedChatActivityMs
      ),
    [visibleUserChats, isAuthenticatedAndVerified, firebaseUser?.uid, acknowledgedChatActivityMs]
  );

  const accountRestriction = useMemo(() => evaluateAccountRestriction(profile), [profile]);
  const isAccountBlocked = Boolean(
    isAuthenticatedAndVerified && profile && !isSuperAdmin && accountRestriction.restricted
  );

  return (
    <div dir={dir} data-lang={lang} className="min-h-screen min-h-[100dvh] w-full max-w-full overflow-x-clip flex flex-col bg-slate-50 text-slate-900">
      {showStartupSplash && <StartupSplashScreen onComplete={handleSplashComplete} />}
      {isSuperAdmin && (
        <AutoBackupCoordinator
          dataSignature={autoBackupSignature}
          isSuperAdmin={isSuperAdmin}
          platformData={{
            subscriptionSettings,
            appReleaseConfig,
            contactLinksConfig,
            featureFlagsConfig,
            remoteVariablesConfig,
            users: adminUsers,
            subscriptions: adminSubscriptions,
            listings,
            enrollments,
            reviews,
            marketplaceRatings,
            chats,
            activityLogs: adminLogs,
          }}
        />
      )}
      <Navbar
        activeSection={activeSection}
        activeWorkspaceTab={workspaceTab}
        unreadNotificationsCount={unreadNotificationsCount}
        chatsCount={unreadChatsCount}
        isVerificationLocked={isPendingEmailVerification}
        onNavigate={navigateToSection}
        onOpenChats={() => {
          if (isPendingEmailVerification) return;
          setSelectedChatId(null);
          setWorkspaceTab('chats');
          navigateToSection('workspace');
        }}
        onOpenMyProfile={() => {
          if (isPendingEmailVerification) return;
          setWorkspaceTab('profile');
          navigateToSection('workspace');
        }}
        onOpenProfileSettings={() => {
          if (isPendingEmailVerification) return;
          if (!firebaseUser) {
            setAuthModalOpen(true);
            return;
          }
          setWorkspaceTab('profile');
          navigateToSection('workspace');
        }}
        onOpenNotifications={() => {
          if (isPendingEmailVerification) return;
          if (!firebaseUser) {
            setAuthModalOpen(true);
            return;
          }
          setNotificationsOpen(true);
        }}
        onOpenContact={() => setContactModalOpen(true)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenLanguageSettings={() => setLanguageModalOpen(true)}
      />

      {!showStartupSplash &&
        hasConfirmedInitialLanguage &&
        !initialPermsModalOpen &&
        !isPendingEmailVerification && (
          <NotificationPermissionBanner
            firebaseUser={isAuthenticatedAndVerified ? firebaseUser : null}
            status={notifSystemStatus}
            onStatusUpdated={setNotifSystemStatus}
          />
        )}

      {inAppVerificationNotice === 'verified' && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 sm:px-6 py-2.5 w-full">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs text-emerald-900">
            <span className="font-semibold">
              {t('emailVerifiedInAppNotice')}
            </span>
            <button
              type="button"
              onClick={clearInAppVerificationNotice}
              className="text-emerald-800 hover:underline font-semibold cursor-pointer shrink-0"
            >
              {t('closeBtn')}
            </button>
          </div>
        </div>
      )}

      {showAnnouncementBanner && (
        <div
          role="region"
          aria-label={t('platformNoticeAria')}
          className={`border-b px-4 sm:px-6 py-2.5 w-full ${
            remoteVariablesConfig.announcement_tone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : remoteVariablesConfig.announcement_tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-sky-50 border-sky-200 text-sky-950'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              {remoteVariablesConfig.announcement_tone === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
              ) : remoteVariablesConfig.announcement_tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <p dir="auto" className="font-semibold leading-relaxed">
                {activeAnnouncementText}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              {activeAnnouncementLink && (
                <a
                  href={activeAnnouncementLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/90 border border-current/20 font-bold hover:underline"
                >
                  <span>{activeAnnouncementLinkLabel}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              )}
              <button
                type="button"
                aria-label={t('closeBtn')}
                onClick={() => {
                  setDismissedAnnouncementKey(activeAnnouncementKey);
                  try {
                    window.sessionStorage.setItem(
                      'sila_dismissed_announcement',
                      activeAnnouncementKey
                    );
                  } catch {
                    // Ignore storage restriction
                  }
                }}
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Incoming Notification Toast */}
      {liveToastNotification && !isPendingEmailVerification && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] end-4 z-50 max-w-sm w-[calc(100vw-2rem)] bg-slate-900 text-white border border-slate-700 rounded-xl p-3.5 shadow-xl flex items-start gap-3">
          <BellRing className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
          <button
            type="button"
            onClick={() => {
              handleMarkSingleNotificationRead(liveToastNotification.id);
              handleNotificationNavigate(
                liveToastNotification.target_section,
                liveToastNotification.related_id,
                liveToastNotification.type
              );
              setLiveToastNotification(null);
            }}
            className="flex-1 text-start min-w-0 cursor-pointer"
          >
            <p dir="auto" className="text-xs font-bold text-white truncate">{liveToastNotification.title}</p>
            <p dir="auto" className="text-[11px] text-slate-300 line-clamp-2 mt-0.5">
              {liveToastNotification.body}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setLiveToastNotification(null)}
            aria-label={t('closeBtn')}
            className="p-1 text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isPendingEmailVerification ? (
        <EmailVerificationGate />
      ) : isAccountBlocked && profile ? (
        <AccountStatusGate
          profile={profile}
          restriction={accountRestriction}
          onOpenContact={() => setContactModalOpen(true)}
          onSignOut={() => void signOut()}
        />
      ) : (
      <main className="flex-1 w-full max-w-full min-w-0 overflow-x-hidden ps-[env(safe-area-inset-left,0px)] pe-[env(safe-area-inset-right,0px)] pb-[env(safe-area-inset-bottom,0px)]">
        {activeSection === 'marketplace' && listingsError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-medium break-words">{listingsError}</span>
              </div>
              <button
                type="button"
                onClick={() => setListingsError('')}
                aria-label={t('closeBtn')}
                className="p-1 text-amber-700 hover:text-amber-900 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {activeSection === 'mypage' && myListingsError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-medium break-words">{myListingsError}</span>
              </div>
              <button
                type="button"
                onClick={() => setMyListingsError('')}
                aria-label={t('closeBtn')}
                className="p-1 text-amber-700 hover:text-amber-900 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {activeSection === 'marketplace' && (
          <ErrorBoundary
            variant="section"
            resetKey={activeSection}
            lang={lang}
          >
            <MarketplaceView
              listings={visibleMarketplaceListings}
              reviews={reviews}
              marketplaceRatings={marketplaceRatings}
              enrollments={visibleUserEnrollments}
              loadingListings={loadingListings}
              hasMoreListings={hasMoreListings}
              loadingMoreListings={loadingMoreListings}
              onLoadMoreListings={loadMoreListings}
              filters={marketplaceFilters}
              onFiltersChange={setMarketplaceFilters}
              activeOwnListingsCountOverride={activeOwnListingsCount}
              subscriptionSettings={subscriptionSettings}
              featureFlags={featureFlagsConfig}
              remoteVariables={remoteVariablesConfig}
              rolloutContext={rolloutContext}
              onOpenAuth={() => setAuthModalOpen(true)}
              onOpenChat={openChatById}
              onOpenProviderProfile={(providerId, fallbackListing) =>
                setProfileModalTarget({ id: providerId, fallbackListing })
              }
              onGoToSubscription={() => {
                setWorkspaceTab('subscription');
                navigateToSection('workspace');
              }}
              onGoToClassroom={() => navigateToSection('classroom')}
            />
          </ErrorBoundary>
        )}

        {activeSection !== 'marketplace' && (
          <ErrorBoundary
            variant="section"
            resetKey={activeSection}
            lang={lang}
            onGoHome={() => navigateToSection('marketplace')}
          >
            <Suspense
              fallback={
                <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 flex items-center justify-center">
                  <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
                </div>
              }
            >
              {activeSection === 'mypage' && (
                <MyPageView
                  myListings={visibleMyOwnListings}
                  chats={visibleUserChats}
                  acknowledgedChatActivityMs={acknowledgedChatActivityMs}
                  enrollments={visibleUserEnrollments}
                  courseGroups={visibleCourseGroups}
                  subscriptionSettings={subscriptionSettings}
                  featureFlags={featureFlagsConfig}
                  remoteVariables={remoteVariablesConfig}
                  rolloutContext={rolloutContext}
                  focusedListingId={focusedListingId}
                  onClearFocusedListing={() => setFocusedListingId(null)}
                  notifStatus={notifSystemStatus}
                  onNotifStatusUpdated={setNotifSystemStatus}
                  onOpenChat={openChatById}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onGoToProfile={() => {
                    setWorkspaceTab('profile');
                    navigateToSection('workspace');
                  }}
                  onGoToSubscription={() => {
                    setWorkspaceTab('subscription');
                    navigateToSection('workspace');
                  }}
                  onGoToMarketplace={() => navigateToSection('marketplace')}
                  onOpenProviderProfile={(providerId) => setProfileModalTarget({ id: providerId })}
                  onSendMeetingLink={(draft) => {
                    setMeetingDraftPrefill(draft);
                    navigateToSection('classroom');
                  }}
                />
              )}

              {activeSection === 'workspace' && (
                <WorkspaceView
                  chats={visibleUserChats}
                  chatsError={chatsError}
                  selectedChatId={selectedChatId}
                  acknowledgedChatActivityMs={acknowledgedChatActivityMs}
                  onMarkChatRead={markChatReadOptimisticallyAndPersist}
                  onSelectChat={setSelectedChatId}
                  activeTab={workspaceTab}
                  onTabChange={setWorkspaceTab}
                  studentEnrollments={visibleUserEnrollments.filter(
                    (e) => e.student_id === profile?.uid
                  )}
                  studentLinkedParents={studentLinkedParents}
                  parentLinkedStudents={parentLinkedStudents}
                  linkedStudentEnrollments={linkedStudentEnrollments}
                  subscriptionSettings={subscriptionSettings}
                  featureFlags={featureFlagsConfig}
                  remoteVariables={remoteVariablesConfig}
                  rolloutContext={rolloutContext}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onGoToClassroom={() => navigateToSection('classroom')}
                  onGoToMarketplace={() => navigateToSection('marketplace')}
                  onOpenProviderProfile={(providerId) => setProfileModalTarget({ id: providerId })}
                  onSendMeetingLink={(draft) => {
                    setMeetingDraftPrefill(draft);
                    navigateToSection('classroom');
                  }}
                  onOpenSettings={() => navigateToSection('settings')}
                />
              )}

              {activeSection === 'classroom' && (
                <ClassroomView
                  enrollments={visibleUserEnrollments}
                  reviews={reviews}
                  courseGroups={visibleCourseGroups}
                  studentEvaluations={studentEvaluations}
                  studentQualityFeedback={studentQualityFeedback}
                  academyQualityFeedback={
                    profile?.role === 'academy' ? academyQualityFeedback : []
                  }
                  studentSupportTickets={
                    profile?.role === 'student' ? studentSupportTickets : []
                  }
                  academySupportTickets={
                    profile?.role === 'academy' ? academySupportTickets : []
                  }
                  meetingRooms={visibleMeetingRooms}
                  chats={visibleUserChats}
                  myListings={visibleMyOwnListings}
                  studentLinkedParents={studentLinkedParents}
                  parentLinkedStudents={parentLinkedStudents}
                  linkedStudentEnrollments={linkedStudentEnrollments}
                  featureFlags={featureFlagsConfig}
                  remoteVariables={remoteVariablesConfig}
                  rolloutContext={rolloutContext}
                  prefillMeetingDraft={meetingDraftPrefill}
                  onClearPrefillDraft={() => setMeetingDraftPrefill(null)}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onOpenChat={openChatById}
                  onPreviewInvite={(codeOrUrl) => setPendingInviteCode(codeOrUrl)}
                  onRefreshEvaluations={refreshClassroomEvaluations}
                  onRefreshReviews={refreshReviewsOnce}
                />
              )}

              {activeSection === 'settings' && (
                <SettingsView
                  installedAppVersion={installedAppVersion}
                  manualCheckFeedback={manualCheckFeedback}
                  notifStatus={notifSystemStatus}
                  onNotifStatusUpdated={setNotifSystemStatus}
                  onOpenLanguageSettings={() => setLanguageModalOpen(true)}
                  onOpenProfileSettings={() => {
                    if (isPendingEmailVerification) return;
                    if (!firebaseUser) {
                      setAuthModalOpen(true);
                      return;
                    }
                    setWorkspaceTab('profile');
                    navigateToSection('workspace');
                  }}
                  onOpenSubscription={() => {
                    if (isPendingEmailVerification) return;
                    if (!firebaseUser) {
                      setAuthModalOpen(true);
                      return;
                    }
                    setWorkspaceTab('subscription');
                    navigateToSection('workspace');
                  }}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onOpenContact={() => setContactModalOpen(true)}
                  onOpenLegal={(tab) => setLegalModalTab(tab)}
                  onCheckForUpdates={() => {
                    setManualCheckFeedback('');
                    setManualUpdateTrigger((c) => c + 1);
                  }}
                />
              )}

              {activeSection === 'admin' && (
                <AdminDashboardView
                  subscriptions={adminSubscriptions}
                  subscriptionSettings={subscriptionSettings}
                  appReleaseConfig={appReleaseConfig}
                  contactLinksConfig={contactLinksConfig}
                  featureFlagsConfig={featureFlagsConfig}
                  remoteVariablesConfig={remoteVariablesConfig}
                  users={adminUsers}
                  usersFetchError={adminUsersError}
                  onUsersSynced={(fresh) => {
                    setAdminUsersError(null);
                    setAdminUsers(sortUsersForAdmin(fresh));
                  }}
                  listings={listings}
                  enrollments={enrollments}
                  reviews={reviews}
                  marketplaceRatings={marketplaceRatings}
                  hasMoreListings={hasMoreListings}
                  loadingMoreListings={loadingMoreListings}
                  onLoadMoreListings={loadMoreListings}
                  hasMoreReviews={hasMoreReviews}
                  loadingMoreReviews={loadingMoreReviews}
                  onLoadMoreReviews={loadMoreReviews}
                  hasMoreMarketplaceRatings={hasMoreMarketplaceRatings}
                  loadingMoreMarketplaceRatings={loadingMoreMarketplaceRatings}
                  onLoadMoreMarketplaceRatings={loadMoreMarketplaceRatings}
                  chats={chats}
                  activityLogs={adminLogs}
                  auditLogs={adminAuditLogs}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        )}
      </main>
      )}

      <footer className="border-t border-slate-200 bg-white pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] px-4 sm:px-6 ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))] sm:ps-[max(1.5rem,env(safe-area-inset-left,0px))] sm:pe-[max(1.5rem,env(safe-area-inset-right,0px))] w-full overflow-x-hidden">
        <div className="max-w-7xl mx-auto flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 text-center sm:text-start">
            <span className="inline-flex items-center justify-center gap-2 flex-wrap">
              <SilaLogo size={22} />
              <span>{t('footerTagline')}</span>
            </span>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <button
                type="button"
                onClick={() => setContactModalOpen(true)}
                className="inline-flex items-center gap-1.5 text-teal-800 hover:text-teal-900 hover:underline font-semibold cursor-pointer"
              >
                <span>{t('contactUsBtn')}</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  setManualCheckFeedback('');
                  setManualUpdateTrigger((c) => c + 1);
                }}
                className="inline-flex items-center gap-1.5 text-teal-700 hover:text-teal-800 hover:underline font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('footerCheckUpdates', { version: installedAppVersion })}
                </span>
              </button>
              {manualCheckFeedback && (
                <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{manualCheckFeedback}</span>
                </span>
              )}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('privacy')}
                className="hover:text-teal-700 hover:underline cursor-pointer"
              >
                {t('privacyPolicyTitle')}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('terms')}
                className="hover:text-teal-700 hover:underline cursor-pointer"
              >
                {t('termsOfServiceTitle')}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('disclaimer')}
                className="hover:text-teal-700 hover:underline cursor-pointer"
              >
                {t('legalDisclaimerTitle')}
              </button>
              <span aria-hidden="true">·</span>
              <span>© {new Date().getFullYear()} Sila edu</span>
            </div>
          </div>

          <SocialIconsBar config={contactLinksConfig} size="sm" />
        </div>
      </footer>

      <Suspense fallback={null}>
        {notificationsOpen && !isPendingEmailVerification && (
          <NotificationsPanel
            open={notificationsOpen}
            firebaseUser={isAuthenticatedAndVerified ? firebaseUser : null}
            notifications={notifications}
            onClose={() => setNotificationsOpen(false)}
            onNavigate={handleNotificationNavigate}
            onOpenSettings={() => navigateToSection('settings')}
            onMarkRead={handleMarkSingleNotificationRead}
            onDismiss={handleDismissSingleNotification}
            onMarkAllRead={() => handleMarkAllRecentNotificationsRead(notifications)}
          />
        )}

        {profileModalTarget && !isPendingEmailVerification && (
          <ErrorBoundary
            variant="section"
            resetKey={profileModalTarget.id}
            lang={lang}
            onGoHome={() => setProfileModalTarget(null)}
          >
            <ProviderProfileModal
              providerId={profileModalTarget?.id ?? null}
              fallbackListing={profileModalTarget?.fallbackListing ?? null}
              allListings={visibleMarketplaceListings}
              reviews={reviews}
              marketplaceRatings={marketplaceRatings}
              enrollments={visibleUserEnrollments}
              hasMoreReviews={hasMoreReviews}
              loadingMoreReviews={loadingMoreReviews}
              onLoadMoreReviews={loadMoreReviews}
              hasMoreMarketplaceRatings={hasMoreMarketplaceRatings}
              loadingMoreMarketplaceRatings={loadingMoreMarketplaceRatings}
              onLoadMoreMarketplaceRatings={loadMoreMarketplaceRatings}
              featureFlags={featureFlagsConfig}
              rolloutContext={rolloutContext}
              onOpenAuth={() => setAuthModalOpen(true)}
              onClose={() => setProfileModalTarget(null)}
              onStartChat={(listing) => handleStartChatFromProfileModal(listing)}
            />
          </ErrorBoundary>
        )}

        {pendingInviteCode && !isPendingEmailVerification && (
          <GroupInvitePreviewModal
            open={Boolean(pendingInviteCode)}
            inviteCodeOrInput={pendingInviteCode}
            currentUser={isAuthenticatedAndVerified ? profile : null}
            isAuthenticated={isAuthenticatedAndVerified}
            existingCourseGroups={courseGroups}
            onClose={() => {
              setPendingInviteCode(null);
              try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('invite')) {
                  url.searchParams.delete('invite');
                  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
                }
              } catch {
                // Ignore history errors
              }
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenChat={(chatId) => {
              setPendingInviteCode(null);
              try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('invite')) {
                  url.searchParams.delete('invite');
                  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
                }
              } catch {
                // Ignore history errors
              }
              openChatById(chatId);
            }}
            onGoToClassroom={() => {
              setPendingInviteCode(null);
              try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('invite')) {
                  url.searchParams.delete('invite');
                  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
                }
              } catch {
                // Ignore history errors
              }
              navigateToSection('classroom');
            }}
          />
        )}
        {authModalOpen && (
          <AuthModal
            open={authModalOpen}
            onClose={() => setAuthModalOpen(false)}
            onOpenLegal={(tab) => setLegalModalTab(tab)}
          />
        )}
        {initialPermsModalOpen && !isPendingEmailVerification && (
          <InitialPermissionsModal
            open={initialPermsModalOpen}
            firebaseUser={isAuthenticatedAndVerified ? firebaseUser : null}
            status={allPermissionsStatus}
            onStatusUpdated={handleAllPermissionsStatusUpdated}
            onClose={() => {
              setInitialPermsModalOpen(false);
              void markInitialInstallPermissionsHandled();
              void getNotificationSystemStatus().then(setNotifSystemStatus);
            }}
          />
        )}
        {legalModalTab && (
          <LegalPoliciesModal
            activeTab={legalModalTab}
            onSelectTab={(tab) => setLegalModalTab(tab)}
            onClose={() => setLegalModalTab(null)}
          />
        )}
      </Suspense>
      {contactModalOpen && (
        <ContactUsModal
          open={contactModalOpen}
          config={contactLinksConfig}
          onClose={() => setContactModalOpen(false)}
        />
      )}
      <LanguageSelectorModal
        open={!showStartupSplash && !hasConfirmedInitialLanguage}
        mode="first-launch"
      />
      <LanguageSelectorModal
        open={languageModalOpen}
        mode="settings"
        onClose={() => setLanguageModalOpen(false)}
      />
      <AppUpdatePrompt
        releaseConfig={appReleaseConfig}
        manualTriggerCount={manualUpdateTrigger}
        canBypassAdminLockout={isSuperAdmin}
        onVersionDetected={setInstalledAppVersion}
        onManualCheckResult={(res) => {
          if (res.status === 'up_to_date') {
            setManualCheckFeedback(
              t('footerUpToDate', { version: res.version })
            );
            window.setTimeout(() => setManualCheckFeedback(''), 4000);
          } else {
            setManualCheckFeedback('');
          }
        }}
      />
      <DownloadStatusBanner />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <SilaShell />
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
