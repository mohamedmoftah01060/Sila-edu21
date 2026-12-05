import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BellOff,
  BellRing,
  BookOpen,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileBadge2,
  Loader2,
  LogIn,
  Languages,
  MessageSquare,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  formatRemainingDaysLabel,
  getListingRemainingDays,
  getNextListingExpiryDelayMs,
  isListingExpired,
  isListingExpiringSoon,
  isPaidListing,
} from '../lib/listingQuotas';
import { formatPriceWithCurrency, getPricingModelDisplayLabel } from '../lib/pricing';
import { formatTeachingLanguageLabel } from '../lib/teachingLanguages';
import { EmailVerificationGate } from './EmailVerificationGate';
import { PaymentReceivingGroupsDisplay } from './PaymentReceivingGroupsDisplay';
import { ResolvedAttachmentVideo } from './ResolvedAttachmentVideo';
import {
  getNotificationSystemStatus,
  NotificationSystemStatus,
  openDeviceNotificationSettings,
  requestFullNotificationAccess,
} from '../lib/notificationsBridge';
import {
  formatDateOnly,
  formatDateTime,
  formatDateTimeWithTimeZone,
  formatLocalizedList,
  formatRelativeTimeAgo,
  formatReminderLeadTime,
} from '../lib/utils';
import { formatScheduleDays } from '../lib/weekdays';
import {
  deleteCourseGroup,
  fetchDirectoryProvidersPage,
  removeListing,
  renewPaidListing,
  sendCourseGroupAlertNow,
  updateListingStatus,
} from '../services/silaData';
import { AcknowledgedChatActivityMap, isChatUnreadForUser } from '../lib/chatReadState';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getFeatureDisabledMessage,
  getSafeRemoteNumber,
  isFeatureEnabled,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import {
  ChatThread,
  ClassEnrollment,
  CourseGroup,
  Listing,
  MeetingRoomDraftPrefill,
  PlatformFeatureFlagsConfig,
  RemoteVariablesConfig,
  SubscriptionSettings,
} from '../types/sila';
import { CourseGroupFormModal } from './CourseGroupFormModal';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';
import { GroupInviteManagementBox } from './GroupInviteManagementBox';
import { ListingCommentsPanel } from './ListingCommentsPanel';
import { ListingFormModal } from './ListingFormModal';
import { ProfileAttachmentsGallery } from './ProfileAttachmentsGallery';

interface MyPageViewProps {
  myListings: Listing[];
  chats: ChatThread[];
  acknowledgedChatActivityMs?: AcknowledgedChatActivityMap;
  enrollments: ClassEnrollment[];
  courseGroups: CourseGroup[];
  subscriptionSettings: SubscriptionSettings;
  featureFlags?: PlatformFeatureFlagsConfig;
  remoteVariables?: RemoteVariablesConfig;
  rolloutContext?: {
    uid?: string | null;
    deviceId?: string | null;
  };
  focusedListingId?: string | null;
  onClearFocusedListing?: () => void;
  notifStatus?: NotificationSystemStatus | null;
  onNotifStatusUpdated?: (next: NotificationSystemStatus) => void;
  onOpenChat: (chatId: string) => void;
  onOpenAuth: () => void;
  onGoToProfile: () => void;
  onGoToSubscription?: () => void;
  onGoToMarketplace: () => void;
  onOpenProviderProfile: (providerId: string) => void;
  onSendMeetingLink?: (draft: MeetingRoomDraftPrefill) => void;
}

export function MyPageView({
  myListings,
  chats,
  acknowledgedChatActivityMs,
  enrollments,
  courseGroups,
  subscriptionSettings,
  featureFlags,
  remoteVariables,
  rolloutContext,
  focusedListingId = null,
  onClearFocusedListing,
  notifStatus = null,
  onNotifStatusUpdated,
  onOpenChat,
  onOpenAuth,
  onGoToProfile,
  onGoToSubscription,
  onGoToMarketplace,
  onOpenProviderProfile,
  onSendMeetingLink,
}: MyPageViewProps) {
  const { lang, t } = useLanguage();
  const {
    firebaseUser,
    authVerificationChecked,
    isEmailVerified,
    profile,
    profileSyncError,
    retryProfileSync,
    signOut,
  } = useAuth();
  const safeFlags = featureFlags ?? DEFAULT_FEATURE_FLAGS_CONFIG;
  const safeVars = remoteVariables ?? DEFAULT_REMOTE_VARIABLES_CONFIG;
  const effectiveRolloutCtx = rolloutContext ?? {
    uid: firebaseUser && isEmailVerified ? firebaseUser.uid : null,
  };
  const courseGroupsEnabled = isFeatureEnabled(
    safeFlags,
    'classroom_course_groups',
    effectiveRolloutCtx
  );
  const meetingRoomsEnabled = isFeatureEnabled(
    safeFlags,
    'classroom_meeting_rooms',
    effectiveRolloutCtx
  );
  const chatsEnabled = isFeatureEnabled(safeFlags, 'workspace_chats', effectiveRolloutCtx);
  const commentsEnabled = isFeatureEnabled(safeFlags, 'marketplace_comments', effectiveRolloutCtx);
  const courseGroupsDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'classroom_course_groups',
    lang
  );
  const meetingRoomsDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'classroom_meeting_rooms',
    lang
  );
  const chatsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'workspace_chats', lang);
  const commentsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'marketplace_comments', lang);
  const safeMaxCommentsPerListing = getSafeRemoteNumber(
    safeVars.max_comments_per_listing,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.min,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.max
  );
  const safeMaxGroupMembers = getSafeRemoteNumber(
    safeVars.max_group_members,
    REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
    REMOTE_LIMIT_BOUNDS.max_group_members.min,
    REMOTE_LIMIT_BOUNDS.max_group_members.max
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notifPermBusy, setNotifPermBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [renewNotice, setRenewNotice] = useState('');
  const [editingListing, setEditingListing] = useState<Listing | null>(null);
  const [expandedDescriptions, setExpandedDescriptions] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [directoryContacts, setDirectoryContacts] = useState<
    Array<{ student_id: string; student_name: string; subtitle: string }>
  >([]);
  const [hasMoreDirectoryContacts, setHasMoreDirectoryContacts] = useState(false);
  const [loadingMoreDirectoryContacts, setLoadingMoreDirectoryContacts] = useState(false);
  const directoryCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const activeOwnListingsCount = useMemo(
    () => myListings.filter((l) => l.status === 'active' && !isListingExpired(l, nowMs)).length,
    [myListings, nowMs]
  );

  // Unified Course Group Modal state
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<CourseGroup | null>(null);
  const [groupAlertNotice, setGroupAlertNotice] = useState('');

  useEffect(() => {
    if (!firebaseUser || !isEmailVerified) {
      setDirectoryContacts([]);
      setHasMoreDirectoryContacts(false);
      directoryCursorRef.current = null;
      return;
    }
    if (!groupModalOpen) return;
    let cancelled = false;
    void fetchDirectoryProvidersPage().then((page) => {
      if (cancelled) return;
      directoryCursorRef.current = page.lastDoc;
      setHasMoreDirectoryContacts(page.hasMore);
      setDirectoryContacts(
        page.items
          .filter((p) => p.uid !== firebaseUser.uid)
          .map((p) => ({
            student_id: p.uid,
            student_name: p.full_name,
            subtitle: p.username ? `@${p.username}` : t(`role_${p.role}`),
          }))
      );
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, isEmailVerified, groupModalOpen, t]);

  const handleLoadMoreDirectoryContacts = useCallback(async () => {
    if (
      !firebaseUser ||
      loadingMoreDirectoryContacts ||
      !hasMoreDirectoryContacts ||
      !directoryCursorRef.current
    ) {
      return;
    }
    setLoadingMoreDirectoryContacts(true);
    try {
      const page = await fetchDirectoryProvidersPage({
        cursor: directoryCursorRef.current,
      });
      if (page.lastDoc) {
        directoryCursorRef.current = page.lastDoc;
      }
      setHasMoreDirectoryContacts(page.hasMore);
      if (page.items.length > 0) {
        setDirectoryContacts((prev) => {
          const seen = new Set(prev.map((c) => c.student_id));
          const added = page.items
            .filter((p) => p.uid !== firebaseUser.uid && !seen.has(p.uid))
            .map((p) => ({
              student_id: p.uid,
              student_name: p.full_name,
              subtitle: p.username ? `@${p.username}` : t(`role_${p.role}`),
            }));
          return [...prev, ...added];
        });
      }
    } finally {
      setLoadingMoreDirectoryContacts(false);
    }
  }, [firebaseUser, loadingMoreDirectoryContacts, hasMoreDirectoryContacts, t]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const delay = getNextListingExpiryDelayMs(myListings, nowMs);
    if (delay === null) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [myListings, nowMs]);

  useEffect(() => {
    if (!focusedListingId) return;
    const el = document.getElementById(`my-listing-${focusedListingId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => {
      onClearFocusedListing?.();
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [focusedListingId, myListings.length, onClearFocusedListing]);

  const myListingIds = useMemo(() => new Set(myListings.map((l) => l.id)), [myListings]);

  const inquiriesOnMyListings = useMemo(() => {
    if (!profile) return [];
    return chats.filter((chat) => myListingIds.has(chat.listing_id) || chat.provider_id === profile.uid);
  }, [chats, myListingIds, profile]);

  const chatsByListing = useMemo(() => {
    const map = new Map<string, ChatThread[]>();
    for (const chat of inquiriesOnMyListings) {
      const arr = map.get(chat.listing_id) ?? [];
      arr.push(chat);
      map.set(chat.listing_id, arr);
    }
    return map;
  }, [inquiriesOnMyListings]);

  const myEnrollmentsCount = useMemo(() => {
    if (!profile) return 0;
    return enrollments.filter(
      (e) => e.provider_id === profile.uid || e.student_id === profile.uid
    ).length;
  }, [enrollments, profile]);

  // Subscribers who selected/enrolled or agreed with this provider
  const providerSubscribers = useMemo(() => {
    if (!profile) return [];
    const map = new Map<
      string,
      {
        student_id: string;
        student_name: string;
        listing_title: string;
        statusLabel: string;
        chatId?: string;
        source: 'enrollment' | 'chat';
      }
    >();

    for (const enr of enrollments) {
      if (enr.provider_id !== profile.uid) continue;
      const matchingChat = chats.find(
        (c) => c.listing_id === enr.listing_id && c.student_id === enr.student_id
      );
      map.set(enr.student_id, {
        student_id: enr.student_id,
        student_name: enr.student_name,
        listing_title: enr.listing_title,
        statusLabel:
          enr.payment_status === 'approved' ? t('paymentStatusApproved') : t('paymentStatusPending'),
        chatId: matchingChat?.id,
        source: 'enrollment',
      });
    }

    for (const chat of chats) {
      if (chat.provider_id !== profile.uid) continue;
      if (chat.agreement_status === 'negotiating') continue;
      if (!map.has(chat.student_id)) {
        map.set(chat.student_id, {
          student_id: chat.student_id,
          student_name: chat.student_name,
          listing_title: chat.listing_title,
          statusLabel:
            chat.agreement_status === 'enrolled' ? t('statusEnrolled') : t('statusAgreed'),
          chatId: chat.id,
          source: 'chat',
        });
      }
    }

    return Array.from(map.values());
  }, [enrollments, chats, profile, t]);

  // Candidate participants for creating a unified course group (subscribers, chats, enrollments, existing groups, directory)
  const groupCandidateStudents = useMemo(() => {
    if (!profile) return [];
    const map = new Map<string, { student_id: string; student_name: string; subtitle: string }>();
    const addCandidate = (uid: string, name: string, subtitle: string) => {
      if (!uid || uid === profile.uid) return;
      if (!map.has(uid)) {
        map.set(uid, { student_id: uid, student_name: name || 'User', subtitle });
      }
    };

    for (const sub of providerSubscribers) {
      addCandidate(sub.student_id, sub.student_name, `${sub.listing_title} · ${sub.statusLabel}`);
    }
    for (const chat of chats) {
      if (chat.provider_id === profile.uid) {
        addCandidate(chat.student_id, chat.student_name, `${chat.listing_title} · ${t('statusNegotiating')}`);
      } else if (chat.student_id === profile.uid) {
        addCandidate(chat.provider_id, chat.provider_name, chat.listing_title);
      }
    }
    for (const enr of enrollments) {
      if (enr.provider_id === profile.uid) {
        addCandidate(enr.student_id, enr.student_name, enr.listing_title);
      } else if (enr.student_id === profile.uid) {
        addCandidate(enr.provider_id, enr.provider_name, enr.listing_title);
      }
    }
    for (const grp of courseGroups) {
      addCandidate(grp.provider_id, grp.provider_name, grp.title);
      grp.member_ids.forEach((mId, idx) => {
        addCandidate(mId, grp.member_names[idx] || 'Student', grp.title);
      });
    }
    for (const dir of directoryContacts) {
      addCandidate(dir.student_id, dir.student_name, dir.subtitle);
    }
    return Array.from(map.values());
  }, [providerSubscribers, chats, enrollments, courseGroups, directoryContacts, profile, t]);

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-4">
          <UserCheck className="w-10 h-10 text-teal-700 mx-auto" />
          <h1 className="text-2xl font-bold text-slate-900">{t('myPageTitle')}</h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            {t('signInMyPagePrompt')}
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>{t('signIn')}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!authVerificationChecked || !isEmailVerified) {
    return <EmailVerificationGate />;
  }

  if (!profile) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-4">
          {profileSyncError ? (
            <>
              <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
              <h1 className="text-xl font-bold text-slate-900">{t('myPageTitle')}</h1>
              <p dir="auto" className="text-sm text-red-700 max-w-md mx-auto leading-relaxed">
                {formatFirestoreUiError(profileSyncError, lang)}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void retryProfileSync().catch(() => {})}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t('retryAccountSyncBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <span>{t('signOutSwitchBtn')}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <Loader2 className="w-8 h-8 animate-spin text-teal-700 mx-auto" />
              <h1 className="text-lg font-bold text-slate-900">{t('myPageTitle')}</h1>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                {t('preparingAccountMsg')}
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const getOtherPartyName = (chat: ChatThread) =>
    chat.provider_id === profile.uid ? chat.student_name : chat.provider_name;

  const getStatusLabel = (status: Listing['status']) => {
    if (status === 'active') return t('listingActiveLabel');
    if (status === 'paused') return t('listingPausedLabel');
    if (status === 'moderated') return t('listingModeratedLabel');
    return t('listingClosedLabel');
  };

  const getAgreementLabel = (status: ChatThread['agreement_status']) => {
    if (status === 'agreed') return t('statusAgreed');
    if (status === 'enrolled') return t('statusEnrolled');
    return t('statusNegotiating');
  };

  const handleToggleListingStatus = async (listing: Listing) => {
    if (listing.status === 'moderated' || isListingExpired(listing, nowMs)) return;
    setActionError('');
    setBusyId(listing.id);
    try {
      const nextStatus = listing.status === 'active' ? 'paused' : 'active';
      await updateListingStatus(listing.id, nextStatus);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteListing = async (listingId: string) => {
    setActionError('');
    setBusyId(listingId);
    try {
      await removeListing(listingId);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleRenewListing = async (listing: Listing) => {
    setActionError('');
    setRenewNotice('');
    setBusyId(listing.id);
    try {
      const res = await renewPaidListing({
        listing,
        owner: profile,
        settings: subscriptionSettings,
      });
      const firstLine = listing.title.split('\n')[0].trim();
      const shortTitle =
        Array.from(firstLine || listing.title).slice(0, 60).join('');
      setRenewNotice(
        `${t('listingRenewedSuccess')} (${shortTitle} · ${formatDateOnly(res.expiresAt, lang)})`
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_RENEWAL_CREDIT') {
        if (onGoToSubscription) {
          onGoToSubscription();
        } else {
          setActionError(t('subscriptionRequiredWarn'));
        }
      } else {
        setActionError(formatFirestoreUiError(err, lang));
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSendGroupAlert = async (grp: CourseGroup) => {
    if (busyId === grp.id) return;
    setActionError('');
    setGroupAlertNotice('');
    setBusyId(grp.id);
    try {
      await sendCourseGroupAlertNow({ group: grp, sender: profile, lang });
      setGroupAlertNotice(`${t('alertSentSuccessMsg')} (${grp.title})`);
      window.setTimeout(() => setGroupAlertNotice(''), 4000);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (busyId === groupId) return;
    setActionError('');
    setBusyId(groupId);
    try {
      await deleteCourseGroup(groupId);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const genderLabel =
    profile.gender === 'male'
      ? t('genderMale')
      : profile.gender === 'female'
      ? t('genderFemale')
      : profile.gender === 'prefer_not_to_say'
      ? t('genderPreferNot')
      : '';

  const initials = profile.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8 w-full min-w-0">
      {/* Personal Header Summary */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 space-y-6 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border border-slate-200 bg-teal-50 text-teal-800 flex items-center justify-center overflow-hidden shrink-0">
              {profile.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={profile.full_name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-lg font-bold">{initials || <User className="w-7 h-7" />}</span>
              )}
            </div>

            <div className="space-y-2 min-w-0">
              <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                <span className="font-semibold text-teal-800">{t(`role_${profile.role}`)}</span>
                {genderLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{genderLabel}</span>
                  </>
                )}
                {profile.username && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-700">@{profile.username}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>
                  {profile.city}, {profile.country}
                </span>
                {profile.is_verified && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {t('verifiedProvider')}
                    </span>
                  </>
                )}
              </div>

              <h1 dir="auto" className="text-2xl sm:text-3xl font-bold text-slate-900 break-words">
                {profile.full_name}
              </h1>
              <p dir="auto" className="text-sm text-slate-600 max-w-2xl break-words">
                {profile.bio || t('myPageSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenProviderProfile(profile.uid)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-teal-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              <span>{t('viewProviderProfile')}</span>
            </button>
            <button
              type="button"
              onClick={onGoToProfile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>{t('editAccountSecurityBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onGoToMarketplace}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('createListingBtn')}</span>
            </button>
          </div>
        </div>

        {/* Provider Credentials & Payment Quick Summary */}
        {(profile.intro_video ||
          profile.experiences ||
          profile.certificates ||
          (profile.certificates_attachments?.length ?? 0) > 0 ||
          profile.academy_licenses ||
          (profile.academy_licenses_attachments?.length ?? 0) > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
            {profile.intro_video && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 sm:col-span-2 lg:col-span-4">
                <p className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('introVideoLabel')}</span>
                </p>
                <ResolvedAttachmentVideo
                  url={profile.intro_video.url}
                  name={profile.intro_video.name}
                  className="w-full max-h-72 rounded-xl bg-slate-950 object-contain"
                />
              </div>
            )}
            {profile.experiences && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                  <Briefcase className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('experiencesLabel')}</span>
                </p>
                <p dir="auto" className="text-xs text-slate-600 line-clamp-2 break-words">{profile.experiences}</p>
              </div>
            )}
            {(profile.certificates || (profile.certificates_attachments?.length ?? 0) > 0) && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                  <Award className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('certificatesLabel')}</span>
                </p>
                {profile.certificates && (
                  <p dir="auto" className="text-xs text-slate-600 line-clamp-2 break-words">{profile.certificates}</p>
                )}
                {(profile.certificates_attachments?.length ?? 0) > 0 && (
                  <ProfileAttachmentsGallery
                    compact
                    attachments={profile.certificates_attachments || []}
                  />
                )}
              </div>
            )}
            {(profile.academy_licenses || (profile.academy_licenses_attachments?.length ?? 0) > 0) && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                  <FileBadge2 className="w-3.5 h-3.5 text-teal-700" />
                  <span>{t('academyLicensesLabel')}</span>
                </p>
                {profile.academy_licenses && (
                  <p dir="auto" className="text-xs text-slate-600 line-clamp-2 break-words">
                    {profile.academy_licenses}
                  </p>
                )}
                {(profile.academy_licenses_attachments?.length ?? 0) > 0 && (
                  <ProfileAttachmentsGallery
                    compact
                    attachments={profile.academy_licenses_attachments || []}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* Metrics Strip */}
        <div className="grid grid-cols-3 gap-2 sm:gap-4 pt-5 border-t border-slate-100 text-center sm:text-start">
          <div>
            <p className="text-xs text-slate-500">{t('totalPostsLabel')}</p>
            <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {myListings.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t('totalInquiriesLabel')}</p>
            <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {inquiriesOnMyListings.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t('totalEnrollmentsLabel')}</p>
            <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {myEnrollmentsCount}
            </p>
          </div>
        </div>
      </section>

      {actionError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {actionError}
        </div>
      )}

      {/* Subscribers, Unified Multi-Student Course Groups & Working Days/Hours */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-lg font-bold text-slate-900">{t('subscribersGroupsTitle')}</h2>
          </div>

          <button
            type="button"
            disabled={!courseGroupsEnabled}
            title={!courseGroupsEnabled ? courseGroupsDisabledMsg : undefined}
            onClick={() => {
              if (!courseGroupsEnabled) {
                setActionError(courseGroupsDisabledMsg);
                return;
              }
              setEditingGroup(null);
              setGroupModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer self-start sm:self-auto disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>{t('createGroupBtn')}</span>
          </button>
        </div>

        {!courseGroupsEnabled && (
          <FeatureDisabledNotice compact message={courseGroupsDisabledMsg} />
        )}

        {/* Working Days & Hours Banner */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-teal-700" />
              <span>{t('workingScheduleTitle')}</span>
            </p>
            {profile.working_days && profile.working_days.length > 0 || profile.working_hours ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                {profile.working_days && profile.working_days.length > 0 && (
                  <span dir="auto" className="font-semibold text-teal-900">
                    {formatScheduleDays(profile.working_days, lang)}
                  </span>
                )}
                {profile.working_hours && (
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span dir="auto">{profile.working_hours}</span>
                  </span>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">{t('noDataListed')}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onGoToProfile}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            {t('editAccountSecurityBtn')}
          </button>
        </div>

        {groupAlertNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{groupAlertNotice}</span>
          </div>
        )}

        {/* Two Columns: Subscribers List & Unified Course Groups List */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Subscribers List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{t('subscribersListTitle')}</h3>
              <span className="text-xs text-slate-500 tabular-nums">
                {providerSubscribers.length}
              </span>
            </div>

            {providerSubscribers.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">{t('noSubscribersYet')}</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-4">
                {providerSubscribers.map((sub) => (
                  <div
                    key={sub.student_id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p dir="auto" className="text-sm font-bold text-slate-900 truncate">{sub.student_name}</p>
                      <p dir="auto" className="text-xs text-slate-500 truncate">
                        {sub.listing_title} ·{' '}
                        <span className="text-teal-800 font-semibold">{sub.statusLabel}</span>
                      </p>
                    </div>
                    {sub.chatId && (
                      <button
                        type="button"
                        disabled={!chatsEnabled}
                        title={!chatsEnabled ? chatsDisabledMsg : undefined}
                        onClick={() => onOpenChat(sub.chatId!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-teal-700 text-xs font-semibold text-teal-800 shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{t('openConversationBtn')}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Course Groups List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{t('courseGroupsTitle')}</h3>
              <span className="text-xs text-slate-500 tabular-nums">{courseGroups.length}</span>
            </div>

            {courseGroups.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">{t('noGroupsYet')}</p>
            ) : (
              <div className="space-y-3">
                {courseGroups.map((grp) => {
                  const isOwner = grp.provider_id === profile.uid;
                  return (
                    <div
                      key={grp.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 min-w-0">
                        <div className="w-full sm:flex-1 min-w-0 space-y-0.5">
                          <h4 dir="auto" className="text-sm font-bold text-slate-900 break-words leading-snug">
                            {grp.title}
                          </h4>
                          {grp.listing_title && (
                            <p dir="auto" className="text-xs text-teal-800 font-medium break-words">
                              {grp.listing_title}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroup(grp);
                                setGroupModalOpen(true);
                              }}
                              aria-label={t('editGroupBtn')}
                              title={t('editGroupBtn')}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-teal-600 text-slate-700 hover:text-teal-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('editGroupBtn')}</span>
                            </button>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              disabled={busyId === grp.id}
                              onClick={() => void handleSendGroupAlert(grp)}
                              aria-label={t('sendAlertNowBtn')}
                              title={t('sendAlertNowBtn')}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              <BellRing className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('sendAlertNowBtn')}</span>
                            </button>
                          )}
                          {isOwner && onSendMeetingLink && (
                            <button
                              type="button"
                              disabled={!meetingRoomsEnabled}
                              title={!meetingRoomsEnabled ? meetingRoomsDisabledMsg : undefined}
                              onClick={() => {
                                if (!meetingRoomsEnabled) {
                                  setActionError(meetingRoomsDisabledMsg);
                                  return;
                                }
                                onSendMeetingLink({
                                  targetType: 'group',
                                  recipientIds: grp.member_ids,
                                  recipientNames: grp.member_names,
                                  groupId: grp.id,
                                  groupTitle: grp.title,
                                  title: grp.title,
                                });
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Video className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('sendMeetingShortcutBtn')}</span>
                            </button>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              disabled={busyId === grp.id}
                              onClick={() => void handleDeleteGroup(grp.id)}
                              aria-label={t('deleteGroupBtn')}
                              title={t('deleteGroupBtn')}
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                        <span dir="auto" className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <Calendar className="w-3.5 h-3.5 text-teal-700" />
                          {formatScheduleDays(grp.working_days, lang)}
                        </span>
                        <span dir="auto" className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {grp.working_hours}
                        </span>
                        {grp.next_session_at && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 font-semibold">
                            <Calendar className="w-3 h-3 text-teal-700" />
                            <span>{formatDateTimeWithTimeZone(grp.next_session_at, lang)}</span>
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            grp.alerts_enabled !== false
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          {grp.alerts_enabled !== false ? (
                            <>
                              <BellRing className="w-3 h-3 text-amber-600" />
                              <span>
                                {t('alertsActiveBadge')} ·{' '}
                                {formatReminderLeadTime(grp.reminder_minutes_before, lang)}
                              </span>
                            </>
                          ) : (
                            <>
                              <BellOff className="w-3 h-3" />
                              <span>{t('alertsPausedBadge')}</span>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700">
                        <span className="font-semibold">
                          {grp.member_names.length} {t('membersCountLabel')}:{' '}
                        </span>
                        <span dir="auto" className="break-words">{formatLocalizedList(grp.member_names, lang)}</span>
                      </div>

                      {isOwner && (
                        <GroupInviteManagementBox
                          compact
                          group={grp}
                          currentUser={profile}
                          listings={myListings}
                          onStatusMessage={setRenewNotice}
                        />
                      )}

                      {grp.notes && (
                        <p dir="auto" className="text-xs text-slate-500 bg-white rounded-lg p-2 border border-slate-200 break-words">
                          {grp.notes}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Unified Inbox of Everyone Who Messaged About Any of the User's Listings */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-lg font-bold text-slate-900">{t('allInquiriesTitle')}</h2>
          <span className="text-xs text-slate-500 tabular-nums">{inquiriesOnMyListings.length}</span>
        </div>

        {inquiriesOnMyListings.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">{t('noInquiriesYet')}</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {inquiriesOnMyListings.map((chat) => {
              const isUnread = isChatUnreadForUser(
                chat,
                profile.uid,
                acknowledgedChatActivityMs
              );
              return (
                <div
                  key={chat.id}
                  className={`py-3.5 px-2 -mx-2 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isUnread ? 'bg-teal-50/45' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                      {isUnread && (
                        <span
                          aria-label={t('unreadMessageAria')}
                          className="w-2 h-2 rounded-full bg-teal-600 shrink-0"
                        />
                      )}
                      <span dir="auto" className="text-sm font-bold text-slate-900">
                        {getOtherPartyName(chat)}
                      </span>
                      {isUnread && (
                        <span className="px-1.5 py-0.5 rounded bg-teal-700 text-white text-[10px] font-bold">
                          {t('newBadgeLabel')}
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span dir="auto" className="font-medium text-teal-800 truncate">{chat.listing_title}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getAgreementLabel(chat.agreement_status)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums text-slate-400">
                        {formatDateTime(chat.updated_at, lang)}
                      </span>
                    </div>
                    <p
                      dir="auto"
                      className={`text-xs truncate ${
                        isUnread ? 'font-semibold text-slate-900' : 'text-slate-600'
                      }`}
                    >
                      {t('sentMessageLabel')}: {chat.last_message}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!chatsEnabled}
                    title={!chatsEnabled ? chatsDisabledMsg : undefined}
                    onClick={() => onOpenChat(chat.id)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{t('openConversationBtn')}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* My Published Posts with Per-Listing Senders + Live Comment Threads */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900">{t('myPostsSectionTitle')}</h2>
            {!subscriptionSettings.subscriptions_enabled &&
              (profile.role === 'instructor' ||
                profile.role === 'academy' ||
                myListings.length > 0) && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('freeUnrestrictedBannerTitle')}</span>
                </span>
              )}
          </div>
          <span className="text-xs text-slate-500 tabular-nums">{myListings.length}</span>
        </div>

        {notifStatus?.supported && notifStatus.permission !== 'granted' && (
            <div
              className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                notifStatus.permission === 'denied'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-teal-50/90 border-teal-200 text-teal-950'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <BellRing className="w-5 h-5 text-teal-800 shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold">
                    {t('listingNotifPermsTitle')}
                  </h3>
                  <p className="text-xs leading-relaxed opacity-90">
                    {notifStatus.permission === 'default'
                      ? t('listingNotifPermsPrompt')
                      : notifStatus.isNative
                      ? t('listingNotifPermsBlockedNative')
                      : t('listingNotifPermsBlockedWeb')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {notifStatus.permission === 'default' && (
                  <button
                    type="button"
                    disabled={notifPermBusy}
                    onClick={() => {
                      setNotifPermBusy(true);
                      void requestFullNotificationAccess(firebaseUser, lang)
                        .then((next) => onNotifStatusUpdated?.(next))
                        .finally(() => setNotifPermBusy(false));
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>
                      {notifPermBusy
                        ? t('enablingBusyBtn')
                        : t('notifEnablePhoneBtn')}
                    </span>
                  </button>
                )}

                {notifStatus.permission === 'denied' && notifStatus.isNative && (
                  <button
                    type="button"
                    onClick={() => void openDeviceNotificationSettings()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>{t('deviceSettingsBtn')}</span>
                  </button>
                )}

                {notifStatus.permission === 'denied' && !notifStatus.isNative && (
                  <button
                    type="button"
                    disabled={notifPermBusy}
                    onClick={() => {
                      setNotifPermBusy(true);
                      void getNotificationSystemStatus()
                        .then((st) =>
                          st.permission === 'granted'
                            ? requestFullNotificationAccess(firebaseUser, lang)
                            : st
                        )
                        .then((next) => onNotifStatusUpdated?.(next))
                        .finally(() => setNotifPermBusy(false));
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${notifPermBusy ? 'animate-spin' : ''}`} />
                    <span>{t('notifRecheckPermBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

        {renewNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{renewNotice}</span>
          </div>
        )}

        {(() => {
          const alertingListings = myListings.filter(
            (l) =>
              l.status !== 'moderated' &&
              l.status !== 'closed' &&
              Boolean(l.expires_at) &&
              (isListingExpired(l, nowMs) ||
                (subscriptionSettings.subscriptions_enabled &&
                  isPaidListing(l) &&
                  isListingExpiringSoon(l, nowMs)))
          );
          if (alertingListings.length === 0) return null;
          const hasExpired = alertingListings.some((l) => isListingExpired(l, nowMs));
          return (
            <div
              className={`p-4 rounded-2xl border space-y-3 ${
                hasExpired ? 'bg-red-50/70 border-red-200' : 'bg-amber-50 border-amber-200'
              }`}
            >
              <div
                className={`flex items-start gap-2.5 ${
                  hasExpired ? 'text-red-950' : 'text-amber-950'
                }`}
              >
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    hasExpired ? 'text-red-700' : 'text-amber-700'
                  }`}
                />
                <div className="space-y-0.5">
                  <h3 className="text-sm font-bold">
                    {hasExpired ? t('expiredListingBannerTitle') : t('expiringSoonBannerTitle')}
                  </h3>
                  <p className={`text-xs ${hasExpired ? 'text-red-900' : 'text-amber-900'}`}>
                    {hasExpired
                      ? t('expiredSuspendedBannerDesc')
                      : t('ownerExpiringListingDesc')}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {alertingListings.map((l) => {
                  const remDays = getListingRemainingDays(l, nowMs) ?? 0;
                  const expired = isListingExpired(l, nowMs);
                  const shortTitle = Array.from(l.title.split('\n')[0].trim() || l.title)
                    .slice(0, 70)
                    .join('');
                  return (
                    <div
                      key={`exp_banner_${l.id}`}
                      className={`p-3 rounded-xl border bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                        expired ? 'border-red-200' : 'border-amber-200'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p dir="auto" className="text-xs font-bold text-slate-900 truncate">
                          {shortTitle}
                        </p>
                        <p
                          className={`text-[11px] font-semibold ${
                            expired ? 'text-red-700' : 'text-amber-800'
                          }`}
                        >
                          {expired
                            ? `${t('listingExpiredSuspendedLabel')} (${formatDateOnly(l.expires_at!, lang)})`
                            : `${formatRemainingDaysLabel(remDays, lang)} ${t('daysLeftToRenewLabel')} · ${t('expiresAtLabel')}: ${formatDateOnly(
                                l.expires_at!,
                                lang
                              )}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {l.listing_type === 'offer' && (
                          <button
                            type="button"
                            disabled={busyId === l.id}
                            onClick={() => void handleRenewListing(l)}
                            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              expired
                                ? 'bg-red-700 hover:bg-red-800'
                                : 'bg-amber-700 hover:bg-amber-800'
                            }`}
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${busyId === l.id ? 'animate-spin' : ''}`}
                            />
                            <span>{t('renewListingBtn')}</span>
                          </button>
                        )}
                        {expired && (
                          <button
                            type="button"
                            disabled={busyId === l.id}
                            onClick={() => void handleDeleteListing(l.id)}
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t('deleteListingBtn')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {myListings.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-600 max-w-md mx-auto">{t('noMyPostsYet')}</p>
            <button
              type="button"
              onClick={onGoToMarketplace}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('createListingBtn')}</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {myListings.map((listing) => {
              const listingChats = chatsByListing.get(listing.id) ?? [];
              const isBusy = busyId === listing.id;
              const expired = isListingExpired(listing, nowMs);
              const isSuspendedByExpiry =
                expired && listing.status !== 'moderated' && listing.status !== 'closed';
              const expiringSoon =
                !expired &&
                subscriptionSettings.subscriptions_enabled &&
                isPaidListing(listing) &&
                isListingExpiringSoon(listing, nowMs);
              const remDays = getListingRemainingDays(listing, nowMs);
              const sectorLabel =
                listing.sector === 'academic'
                  ? t('sectorAcademic')
                  : listing.sector === 'vocational'
                  ? t('sectorVocational')
                  : t('sectorSoftSkills');

              return (
                <article
                  key={listing.id}
                  id={`my-listing-${listing.id}`}
                  className={`bg-white border rounded-2xl p-5 sm:p-6 space-y-5 min-w-0 transition-shadow ${
                    focusedListingId === listing.id
                      ? 'border-teal-600 ring-2 ring-teal-500/30 shadow-md'
                      : isSuspendedByExpiry
                      ? 'border-red-200 bg-red-50/15'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Post Header & Controls */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 min-w-0">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center flex-wrap gap-1.5 text-xs text-slate-500">
                        <span
                          className="inline-flex items-center gap-1 font-medium text-slate-600"
                          title={formatDateTime(listing.created_at, lang)}
                        >
                          <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>
                            {t('postedLabel')} {formatRelativeTimeAgo(listing.created_at, lang, nowMs)}
                          </span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-teal-800">
                          {t(`role_${listing.creator_role}`)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{sectorLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-bold text-teal-900">
                          {formatPriceWithCurrency(listing.price, listing.currency)} ·{' '}
                          {getPricingModelDisplayLabel(listing.pricing_model, lang)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            isSuspendedByExpiry || listing.status === 'moderated'
                              ? 'text-red-700 font-semibold'
                              : listing.status === 'active'
                              ? 'text-teal-700 font-semibold'
                              : 'text-amber-700 font-semibold'
                          }
                        >
                          {isSuspendedByExpiry
                            ? t('listingExpiredSuspendedLabel')
                            : getStatusLabel(listing.status)}
                        </span>
                        {(listing.listing_tier === 'annual' || listing.listing_tier === 'monthly') && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-slate-600">
                              {listing.listing_tier === 'annual'
                                ? t('listingTierAnnual')
                                : t('listingTierMonthly')}
                            </span>
                          </>
                        )}
                        {listing.expires_at && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                expired
                                  ? 'text-red-700 font-bold'
                                  : expiringSoon
                                  ? 'text-amber-700 font-bold'
                                  : 'text-slate-500 font-mono-tabular'
                              }
                            >
                              {expired
                                ? `${t('expiredBadge')} (${formatDateOnly(listing.expires_at, lang)})`
                                : `${t('expiresAtLabel')}: ${formatDateOnly(listing.expires_at, lang)}${
                                    remDays !== null
                                      ? ` (${formatRemainingDaysLabel(remDays, lang)})`
                                      : ''
                                  }`}
                            </span>
                          </>
                        )}
                      </div>

                      {(isSuspendedByExpiry || (expiringSoon && Boolean(listing.expires_at))) && (
                        <div
                          className={`p-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                            expired
                              ? 'bg-red-50 border-red-200 text-red-900'
                              : 'bg-amber-50 border-amber-200 text-amber-950'
                          }`}
                        >
                          <div className="flex items-start gap-1.5 font-semibold min-w-0 flex-1">
                            <Clock
                              className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                expired ? 'text-red-700' : 'text-amber-700'
                              }`}
                            />
                            <span className="leading-relaxed">
                              {expired
                                ? t('expiredListingHiddenNotice')
                                : `${formatRemainingDaysLabel(remDays ?? 0, lang)} ${t(
                                    'daysLeftToRenewLabel'
                                  )}`}
                            </span>
                          </div>
                          {listing.listing_type === 'offer' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRenewListing(listing)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-white text-[11px] font-semibold cursor-pointer shrink-0 disabled:opacity-50 ${
                                expired
                                  ? 'bg-red-700 hover:bg-red-800'
                                  : 'bg-amber-700 hover:bg-amber-800'
                              }`}
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`}
                              />
                              <span>{t('renewListingBtn')}</span>
                            </button>
                          )}
                        </div>
                      )}

                      <h3
                        dir="auto"
                        className={`text-lg font-bold text-slate-900 leading-snug break-words whitespace-pre-line ${
                          !expandedDescriptions[listing.id] &&
                          (listing.title.length > 180 || listing.title.includes('\n'))
                            ? 'line-clamp-3'
                            : ''
                        }`}
                      >
                        {listing.title}
                      </h3>
                      <div>
                        <p
                          dir="auto"
                          className={`text-xs text-slate-600 leading-relaxed whitespace-pre-line break-words ${
                            expandedDescriptions[listing.id] ? '' : 'line-clamp-3'
                          }`}
                        >
                          {listing.description}
                        </p>
                        {(listing.title.length > 180 ||
                          listing.title.includes('\n') ||
                          listing.description.length > 140 ||
                          listing.description.includes('\n')) && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDescriptions((prev) => ({
                                ...prev,
                                [listing.id]: !prev[listing.id],
                              }))
                            }
                            className="mt-1 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            {expandedDescriptions[listing.id] ? t('showLessBtn') : t('showMoreBtn')}
                          </button>
                        )}
                      </div>

                      {listing.teaching_languages && listing.teaching_languages.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                            <Languages className="w-3.5 h-3.5 text-teal-700" />
                            <span>{t('taughtInLabel')}:</span>
                          </span>
                          {listing.teaching_languages.map((code) => (
                            <span
                              key={code}
                              className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium"
                            >
                              {formatTeachingLanguageLabel(code, lang)}
                            </span>
                          ))}
                        </div>
                      )}

                      {listing.contact_info && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50/70 border border-teal-200 text-xs text-teal-900 mt-1">
                          <Phone className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                          <span className="font-semibold">{t('contactInfoTitle')}:</span>
                          <span dir="ltr" className="break-all">
                            {listing.contact_info}
                          </span>
                        </div>
                      )}

                      <PaymentReceivingGroupsDisplay
                        groups={listing.payment_receiving_groups}
                        compact
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setEditingListing(listing)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50/60 hover:bg-teal-100/70 text-xs font-semibold text-teal-900 cursor-pointer disabled:opacity-50"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{t('editListingBtn')}</span>
                      </button>
                      {isSuspendedByExpiry && listing.listing_type === 'offer' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRenewListing(listing)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          <span>{t('renewListingBtn')}</span>
                        </button>
                      )}
                      {listing.status !== 'moderated' && !isSuspendedByExpiry && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleListingStatus(listing)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                        >
                          {listing.status === 'active' ? (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              <span>{t('pauseListingBtn')}</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              <span>{t('activateListingBtn')}</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteListing(listing.id)}
                        aria-label={t('deleteListingBtn')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('deleteListingBtn')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Direct Inquiries on This Specific Listing */}
                  <div className="pt-4 border-t border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        {t('incomingInquiriesTitle')}
                      </span>
                      <span className="tabular-nums text-slate-500">{listingChats.length}</span>
                    </div>

                    {listingChats.length === 0 ? (
                      <p className="text-xs text-slate-500">{t('noInquiriesYet')}</p>
                    ) : (
                      <div className="space-y-2">
                        {listingChats.map((chat) => (
                          <div
                            key={chat.id}
                            className="bg-slate-50 rounded-lg px-3 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p dir="auto" className="text-xs font-semibold text-slate-900 truncate">
                                {getOtherPartyName(chat)}
                              </p>
                              <p dir="auto" className="text-[11px] text-slate-500 truncate">
                                {chat.last_message} · {formatDateTime(chat.updated_at, lang)}
                              </p>
                            </div>
                    <button
                      type="button"
                      disabled={!chatsEnabled}
                      title={!chatsEnabled ? chatsDisabledMsg : undefined}
                      onClick={() => onOpenChat(chat.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-teal-700 text-xs font-semibold text-teal-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{t('openConversationBtn')}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Real-time Comments & Replies on This Post */}
          <ListingCommentsPanel
            listing={listing}
            onOpenAuth={onOpenAuth}
            defaultExpanded
            commentsEnabled={commentsEnabled}
            disabledMessage={commentsDisabledMsg}
            maxCommentsPerListing={safeMaxCommentsPerListing}
          />
        </article>
      );
    })}
  </div>
)}
</section>

      <ListingFormModal
        open={Boolean(editingListing)}
        editingListing={editingListing}
        subscriptionSettings={subscriptionSettings}
        featureFlags={safeFlags}
        remoteVariables={safeVars}
        rolloutContext={effectiveRolloutCtx}
        activeOwnListingsCount={activeOwnListingsCount}
        onClose={() => setEditingListing(null)}
        onGoToSubscription={onGoToSubscription}
      />

      <CourseGroupFormModal
        open={groupModalOpen}
        provider={profile}
        editingGroup={editingGroup}
        myListings={myListings}
        courseGroups={courseGroups}
        maxGroupMembers={safeMaxGroupMembers}
        hasMoreDirectoryContacts={hasMoreDirectoryContacts}
        loadingMoreDirectoryContacts={loadingMoreDirectoryContacts}
        onLoadMoreDirectoryContacts={handleLoadMoreDirectoryContacts}
        candidates={groupCandidateStudents.map((s) => ({
          uid: s.student_id,
          name: s.student_name,
          subtitle: s.subtitle,
        }))}
        onClose={() => {
          setGroupModalOpen(false);
          setEditingGroup(null);
        }}
      />
    </div>
  );
}
