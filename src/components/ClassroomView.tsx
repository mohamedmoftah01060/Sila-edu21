import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  BellOff,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';
import { CourseGroupFormModal } from './CourseGroupFormModal';
import { CourseGroupChatDrawer } from './CourseGroupChatDrawer';
import { GroupLeaderboardWidget } from './GroupLeaderboardWidget';
import { MeetingRoomEditModal } from './MeetingRoomEditModal';
import { ParticipantPicker, PickerContact } from './ParticipantPicker';
import { AcademyAssignedTeacherPanel } from './AcademyAssignedTeacherPanel';
import { AcademyClassroomDashboard } from './AcademyClassroomDashboard';
import { ParentLinkCodeGeneratorCard } from './ParentLinkCodeGeneratorCard';
import { ParentStudentMonitorPanel } from './ParentStudentMonitorPanel';
import { SilentSessionFeedbackCard } from './SilentSessionFeedbackCard';
import { StudentEvaluationModal } from './StudentEvaluationModal';
import { StudentLessonFollowupPanel } from './StudentLessonFollowupPanel';
import { StudentProgressCardModal } from './StudentProgressCardModal';
import { StudentSupportModal, SupportAcademyOption } from './StudentSupportModal';
import { TeacherClassroomDashboard } from './TeacherClassroomDashboard';
import { EmailVerificationGate } from './EmailVerificationGate';
import { GroupInviteManagementBox } from './GroupInviteManagementBox';
import { GroupInvitePreviewModal } from './GroupInvitePreviewModal';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { findMatchingApprovedEnrollmentForRoom } from '../lib/classroomManagement';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import { normalizeGroupInviteCode } from '../lib/groupInvites';
import { formatLocalDateKey, resolveSessionLinkStatus } from '../lib/sessionMonitoring';
import { shouldPromptSilentFeedback } from '../lib/studentProgress';
import { countOpenSupportTickets } from '../lib/supportTickets';
import { formatDateTimeWithTimeZone } from '../lib/timezone';
import { downloadAttachment, isImageAttachment } from '../lib/storageUpload';
import { ResolvedAttachmentImage } from './ResolvedAttachmentImage';
import {
  combineDateAndTime,
  dateToDateInputValue,
  dateToTimeInputValue,
  formatDateTime,
  formatLocalizedList,
  formatReminderLeadTime,
} from '../lib/utils';
import { formatScheduleDays } from '../lib/weekdays';
import {
  approveEnrollmentPayment,
  createMeetingRoom,
  deleteCourseGroup,
  deleteMeetingRoom,
  deleteVerifiedReview,
  fetchDirectoryProvidersPage,
  markEnrollmentCompleted,
  recordCourseGroupAutoAttendance,
  recordStudentAutoAttendance,
  saveCourseGroupEncryptedMeetingLink,
  saveEncryptedMeetingLink,
  sendCourseGroupAlertNow,
  sendEnrollmentAlertNow,
  sendMeetingRoomAlertNow,
  submitVerifiedReview,
  subscribeAcademyTeachers,
  unlockAndDecryptCourseGroupLink,
  unlockAndDecryptMeetingLink,
  unlockAndDecryptMeetingRoomLink,
  updateClassEnrollmentSchedule,
  updateMeetingRoomLink,
  updateStudentEnrollmentAlerts,
  updateVerifiedReview,
} from '../services/silaData';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getFeatureDisabledMessage,
  getSafeRemoteNumber,
  isFeatureEnabled,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import {
  AcademyTeacher,
  ChatThread,
  ClassEnrollment,
  CourseGroup,
  LessonAttendanceLog,
  Listing,
  MeetingRoom,
  MeetingRoomDraftPrefill,
  MeetingRoomTargetType,
  ParentStudentLink,
  PlatformFeatureFlagsConfig,
  RemoteVariablesConfig,
  ReviewRecord,
  SessionQualityFeedback,
  StudentEvaluationRecord,
  SupportTicket,
} from '../types/sila';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';

interface CandidateContact {
  uid: string;
  name: string;
  subtitle?: string;
}

interface ClassroomViewProps {
  enrollments: ClassEnrollment[];
  reviews: ReviewRecord[];
  courseGroups: CourseGroup[];
  studentEvaluations?: StudentEvaluationRecord[];
  studentQualityFeedback?: SessionQualityFeedback[];
  academyQualityFeedback?: SessionQualityFeedback[];
  studentSupportTickets?: SupportTicket[];
  academySupportTickets?: SupportTicket[];
  meetingRooms: MeetingRoom[];
  chats: ChatThread[];
  myListings?: Listing[];
  studentLinkedParents?: ParentStudentLink[];
  parentLinkedStudents?: ParentStudentLink[];
  linkedStudentEnrollments?: ClassEnrollment[];
  featureFlags?: PlatformFeatureFlagsConfig;
  remoteVariables?: RemoteVariablesConfig;
  rolloutContext?: {
    uid?: string | null;
    deviceId?: string | null;
  };
  prefillMeetingDraft?: MeetingRoomDraftPrefill | null;
  onClearPrefillDraft?: () => void;
  onOpenAuth: () => void;
  onOpenChat?: (chatId: string) => void;
  onPreviewInvite?: (codeOrUrl: string) => void;
  onRefreshEvaluations?: () => Promise<void> | void;
  onRefreshReviews?: () => Promise<void> | void;
}

export function ClassroomView({
  enrollments,
  reviews,
  courseGroups,
  studentEvaluations = [],
  studentQualityFeedback = [],
  academyQualityFeedback = [],
  studentSupportTickets = [],
  academySupportTickets = [],
  meetingRooms,
  chats,
  myListings = [],
  studentLinkedParents = [],
  parentLinkedStudents = [],
  linkedStudentEnrollments = [],
  featureFlags,
  remoteVariables,
  rolloutContext,
  prefillMeetingDraft = null,
  onClearPrefillDraft,
  onOpenAuth,
  onOpenChat,
  onPreviewInvite,
  onRefreshEvaluations,
  onRefreshReviews,
}: ClassroomViewProps) {
  const { lang, t } = useLanguage();
  const {
    firebaseUser,
    authVerificationChecked,
    isEmailVerified,
    profile,
    profileSyncError,
    retryProfileSync,
    effectiveRole,
    isSuperAdmin,
    signOut,
  } = useAuth();

  const activeRoomPanelRef = useRef<HTMLElement>(null);
  const creatorSectionRef = useRef<HTMLElement>(null);

  const [linkDrafts, setLinkDrafts] = useState<Record<string, string>>({});
  const [activeRoom, setActiveRoom] = useState<{
    title: string;
    decryptedUrl: string;
  } | null>(null);
  const [roomError, setRoomError] = useState('');
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // User-created Meeting Room Composer state
  const [showMeetingForm, setShowMeetingForm] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingTargetType, setMeetingTargetType] = useState<MeetingRoomTargetType>('individual');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>([]);
  const [extraContacts, setExtraContacts] = useState<CandidateContact[]>([]);
  const [directoryContacts, setDirectoryContacts] = useState<CandidateContact[]>([]);
  const [hasMoreDirectoryContacts, setHasMoreDirectoryContacts] = useState(false);
  const [loadingMoreDirectoryContacts, setLoadingMoreDirectoryContacts] = useState(false);
  const directoryCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [meetingUrlInput, setMeetingUrlInput] = useState('');
  const [meetingDate, setMeetingDate] = useState('');
  const [meetingTime, setMeetingTime] = useState('');
  const [meetingDuration, setMeetingDuration] = useState(60);
  const [meetingAlertsEnabled, setMeetingAlertsEnabled] = useState(true);
  const [meetingReminderLead, setMeetingReminderLead] = useState(30);
  const [meetingNotes, setMeetingNotes] = useState('');
  const [creatingMeeting, setCreatingMeeting] = useState(false);
  const [meetingFormError, setMeetingFormError] = useState('');
  const [meetingFormSuccess, setMeetingFormSuccess] = useState('');

  // Sender-only link reveal & edit state
  const [revealedSenderLinks, setRevealedSenderLinks] = useState<Record<string, string>>({});
  const [revealingRoomId, setRevealingRoomId] = useState<string | null>(null);
  const [copiedRoomId, setCopiedRoomId] = useState<string | null>(null);
  const [roomLinkDrafts, setRoomLinkDrafts] = useState<Record<string, string>>({});
  const [busyRoomActionId, setBusyRoomActionId] = useState<string | null>(null);
  const [editingRoom, setEditingRoom] = useState<MeetingRoom | null>(null);

  // Course Groups management state inside Classroom
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<CourseGroup | null>(null);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [groupFeedback, setGroupFeedback] = useState('');
  const [academyTeachers, setAcademyTeachers] = useState<AcademyTeacher[]>([]);
  const [expandedFollowupEnrollmentId, setExpandedFollowupEnrollmentId] = useState<string | null>(
    null
  );
  const [groupLinkDrafts, setGroupLinkDrafts] = useState<Record<string, string>>({});
  const [savingGroupLinkId, setSavingGroupLinkId] = useState<string | null>(null);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);
  const [evalModalTarget, setEvalModalTarget] = useState<{
    group: CourseGroup;
    studentId: string;
    studentName: string;
  } | null>(null);
  const [progressCardTarget, setProgressCardTarget] = useState<{
    studentId: string;
    studentName: string;
    courseTitle?: string;
    academyOrTeacherName?: string;
    enrollment?: ClassEnrollment | null;
    lessonLogs?: LessonAttendanceLog[];
    groupEvaluations?: StudentEvaluationRecord[];
  } | null>(null);
  const [chatGroupId, setChatGroupId] = useState<string | null>(null);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [inviteInputError, setInviteInputError] = useState('');
  const [localPreviewInviteInput, setLocalPreviewInviteInput] = useState<string | null>(null);
  const inviteCodeRef = useRef<HTMLInputElement>(null);
  const [supportModalTarget, setSupportModalTarget] = useState<{
    academyId?: string;
    groupId?: string;
  } | null>(null);
  const activeChatGroup = useMemo(
    () => (chatGroupId ? courseGroups.find((g) => g.id === chatGroupId) || null : null),
    [chatGroupId, courseGroups]
  );

  const studentOwnGroups = useMemo(
    () =>
      profile
        ? courseGroups.filter((g) => g.member_ids.includes(profile.uid) && g.provider_id !== profile.uid)
        : [],
    [courseGroups, profile]
  );

  const studentAcademyOptions = useMemo<SupportAcademyOption[]>(() => {
    if (!profile) return [];
    const map = new Map<string, SupportAcademyOption>();
    studentOwnGroups.forEach((g) => {
      if (g.provider_id && !map.has(g.provider_id)) {
        map.set(g.provider_id, {
          academyId: g.provider_id,
          academyName: g.provider_name || 'Academy',
        });
      }
    });
    enrollments
      .filter((e) => e.student_id === profile.uid && !e.is_deleted)
      .forEach((e) => {
        if (e.provider_id && !map.has(e.provider_id)) {
          map.set(e.provider_id, {
            academyId: e.provider_id,
            academyName: e.provider_name || 'Academy',
          });
        }
      });
    studentSupportTickets.forEach((tkt) => {
      if (tkt.academyId && !map.has(tkt.academyId)) {
        map.set(tkt.academyId, {
          academyId: tkt.academyId,
          academyName: tkt.academyName || 'Academy',
        });
      }
    });
    return Array.from(map.values());
  }, [profile, studentOwnGroups, enrollments, studentSupportTickets]);

  const openSupportTicketsCount = useMemo(
    () => countOpenSupportTickets(studentSupportTickets),
    [studentSupportTickets]
  );

  // Enrollment schedule & alerts state
  const [editingEnrollmentId, setEditingEnrollmentId] = useState<string | null>(null);
  const [enrScheduleDrafts, setEnrScheduleDrafts] = useState<
    Record<
      string,
      {
        date: string;
        time: string;
        duration: number;
        alertsEnabled: boolean;
        reminderLead: number;
        notifyStudent: boolean;
      }
    >
  >({});
  const [busyEnrollmentId, setBusyEnrollmentId] = useState<string | null>(null);
  const [enrollmentFeedback, setEnrollmentFeedback] = useState('');

  // Verified Review Modal state
  const [reviewTarget, setReviewTarget] = useState<ClassEnrollment | null>(null);
  const [editingReview, setEditingReview] = useState<ReviewRecord | null>(null);
  const [ratingTeaching, setRatingTeaching] = useState(5);
  const [ratingPunctuality, setRatingPunctuality] = useState(5);
  const [ratingMaterial, setRatingMaterial] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [confirmDeleteReviewId, setConfirmDeleteReviewId] = useState<string | null>(null);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const [reviewSectionError, setReviewSectionError] = useState('');
  const [savingLinkId, setSavingLinkId] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; title: string } | null>(null);
  const [downloadingReceiptKey, setDownloadingReceiptKey] = useState<string | null>(null);
  const [receiptDownloadError, setReceiptDownloadError] = useState('');

  const meetingTitleRef = useRef<HTMLInputElement>(null);
  const meetingUrlRef = useRef<HTMLInputElement>(null);
  const meetingNotesRef = useRef<HTMLTextAreaElement>(null);
  const reviewCommentRef = useRef<HTMLTextAreaElement>(null);
  const roomLinkInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const enrollmentLinkInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    setActiveRoom(null);
    setRevealedSenderLinks({});
    return () => {
      setActiveRoom(null);
      setRevealedSenderLinks({});
    };
  }, [profile?.uid]);

  const isDirectoryPickerOpen = Boolean(showMeetingForm || groupModalOpen || editingRoom);

  // Load directory providers lazily ONLY when a recipient picker UI opens (paginated + short TTL cache)
  useEffect(() => {
    if (!firebaseUser || !isEmailVerified) {
      setDirectoryContacts([]);
      setHasMoreDirectoryContacts(false);
      directoryCursorRef.current = null;
      return;
    }
    if (!isDirectoryPickerOpen) return;
    let cancelled = false;
    void fetchDirectoryProvidersPage().then((page) => {
      if (cancelled) return;
      directoryCursorRef.current = page.lastDoc;
      setHasMoreDirectoryContacts(page.hasMore);
      setDirectoryContacts(
        page.items
          .filter((p) => p.uid !== firebaseUser.uid)
          .map((p) => ({
            uid: p.uid,
            name: p.full_name,
            subtitle: p.username ? `@${p.username}` : t(`role_${p.role}`),
          }))
      );
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, isEmailVerified, isDirectoryPickerOpen, t]);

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
          const seen = new Set(prev.map((c) => c.uid));
          const added = page.items
            .filter((p) => p.uid !== firebaseUser.uid && !seen.has(p.uid))
            .map((p) => ({
              uid: p.uid,
              name: p.full_name,
              subtitle: p.username ? `@${p.username}` : t(`role_${p.role}`),
            }));
          return [...prev, ...added];
        });
      }
    } finally {
      setLoadingMoreDirectoryContacts(false);
    }
  }, [firebaseUser, loadingMoreDirectoryContacts, hasMoreDirectoryContacts, t]);

  const { isBackgrounded } = useAppLifecycleState();

  // Subscribe academy teachers when viewing as a verified academy so CourseGroupFormModal can assign teachers
  useEffect(() => {
    if (!isEmailVerified || !profile?.uid || profile.role !== 'academy') {
      setAcademyTeachers([]);
      return;
    }
    if (isBackgrounded) return;
    return registerListener(
      { key: 'classroom:academy_teachers', screen: 'classroom', essential: false },
      () =>
        subscribeAcademyTeachers(
          profile.uid,
          (list) => setAcademyTeachers(list),
          (err) => console.warn('Classroom academy teachers subscription warning:', err)
        )
    );
  }, [isEmailVerified, profile?.uid, profile?.role, isBackgrounded]);

  // Apply prefill draft when navigating from a private chat or course group
  useEffect(() => {
    if (!prefillMeetingDraft) return;
    setShowMeetingForm(true);
    setMeetingTargetType(prefillMeetingDraft.targetType);
    setSelectedGroupId(prefillMeetingDraft.groupId || '');
    setSelectedRecipientIds(prefillMeetingDraft.recipientIds);
    if (prefillMeetingDraft.title) {
      setMeetingTitle(prefillMeetingDraft.title);
    }
    setExtraContacts((prev) => {
      const map = new Map(prev.map((c) => [c.uid, c]));
      prefillMeetingDraft.recipientIds.forEach((uid, idx) => {
        if (uid && !map.has(uid)) {
          map.set(uid, {
            uid,
            name: prefillMeetingDraft.recipientNames[idx] || 'User',
          });
        }
      });
      return Array.from(map.values());
    });
    setMeetingFormError('');
    setMeetingFormSuccess('');
    onClearPrefillDraft?.();
    window.setTimeout(() => {
      creatorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, [prefillMeetingDraft, onClearPrefillDraft]);

  // Deduplicated contacts list across chats, enrollments, course groups, directory, and @username lookups
  const candidateContacts = useMemo(() => {
    const map = new Map<string, CandidateContact>();
    const myUid = profile?.uid || firebaseUser?.uid || '';

    const addCandidate = (uid: string, name: string, subtitle?: string) => {
      if (!uid || uid === myUid) return;
      const existing = map.get(uid);
      if (!existing) {
        map.set(uid, { uid, name: name || 'User', subtitle });
      } else if (!existing.subtitle && subtitle) {
        map.set(uid, { ...existing, subtitle });
      }
    };

    for (const chat of chats) {
      if (chat.student_id === myUid) {
        addCandidate(chat.provider_id, chat.provider_name, chat.listing_title);
      } else if (chat.provider_id === myUid) {
        addCandidate(chat.student_id, chat.student_name, chat.listing_title);
      }
    }

    for (const enr of enrollments) {
      if (enr.student_id === myUid) {
        addCandidate(enr.provider_id, enr.provider_name, enr.listing_title);
      } else if (enr.provider_id === myUid) {
        addCandidate(enr.student_id, enr.student_name, enr.listing_title);
      }
    }

    for (const grp of courseGroups) {
      addCandidate(grp.provider_id, grp.provider_name, grp.title);
      grp.member_ids.forEach((mId, idx) => {
        addCandidate(mId, grp.member_names[idx] || 'Student', grp.title);
      });
    }

    for (const room of meetingRooms) {
      addCandidate(room.sender_id, room.sender_name, room.title);
      room.recipient_ids.forEach((rId, idx) => {
        addCandidate(rId, room.recipient_names[idx] || 'User', room.title);
      });
    }

    for (const c of extraContacts) {
      addCandidate(c.uid, c.name, c.subtitle);
    }

    for (const d of directoryContacts) {
      addCandidate(d.uid, d.name, d.subtitle);
    }

    return Array.from(map.values());
  }, [profile?.uid, firebaseUser?.uid, chats, enrollments, courseGroups, meetingRooms, extraContacts, directoryContacts]);

  const { sentRooms, incomingRooms } = useMemo(() => {
    const myUid = profile?.uid || firebaseUser?.uid || '';
    const sent: MeetingRoom[] = [];
    const incoming: MeetingRoom[] = [];
    for (const room of meetingRooms) {
      if (room.sender_id === myUid) {
        sent.push(room);
      } else {
        incoming.push(room);
      }
    }
    return { sentRooms: sent, incomingRooms: incoming };
  }, [meetingRooms, profile?.uid, firebaseUser?.uid]);

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <Lock className="w-8 h-8 text-teal-700 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">{t('classroomTitle')}</h2>
          <p className="text-sm text-slate-600">{t('classroomSubtitle')}</p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-5 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold cursor-pointer"
          >
            {t('signIn')}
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
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          {profileSyncError ? (
            <>
              <AlertCircle className="w-9 h-9 text-red-600 mx-auto" />
              <h2 className="text-xl font-bold text-slate-900">{t('classroomTitle')}</h2>
              <p dir="auto" className="text-sm text-red-700 max-w-md mx-auto">
                {formatFirestoreUiError(profileSyncError, lang)}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void retryProfileSync().catch(() => {})}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t('retryAccountSyncBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  {t('signOutSwitchBtn')}
                </button>
              </div>
            </>
          ) : (
            <>
              <Loader2 className="w-8 h-8 animate-spin text-teal-700 mx-auto" />
              <h2 className="text-lg font-bold text-slate-900">{t('classroomTitle')}</h2>
              <p className="text-sm text-slate-600">
                {t('preparingClassroomMsg')}
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const handleAddPickerContacts = (added: PickerContact[]) => {
    setExtraContacts((prev) => {
      const map = new Map(prev.map((c) => [c.uid, c]));
      added.forEach((c) => {
        if (c.uid && c.uid !== profile.uid) {
          const existing = map.get(c.uid);
          if (!existing) {
            map.set(c.uid, c);
          } else if (!existing.subtitle && c.subtitle) {
            map.set(c.uid, { ...existing, subtitle: c.subtitle });
          }
        }
      });
      return Array.from(map.values());
    });
  };

  const handleImportCourseGroupForRoom = (grp: CourseGroup) => {
    setSelectedGroupId(grp.id);
    setMeetingTargetType('group');
    if (!meetingTitle.trim()) {
      setMeetingTitle(grp.title);
    }
  };

  const safeFlags = featureFlags ?? DEFAULT_FEATURE_FLAGS_CONFIG;
  const safeVars = remoteVariables ?? DEFAULT_REMOTE_VARIABLES_CONFIG;
  const effectiveRolloutCtx = rolloutContext ?? { uid: firebaseUser?.uid ?? null };
  const meetingRoomsEnabled = isFeatureEnabled(
    safeFlags,
    'classroom_meeting_rooms',
    effectiveRolloutCtx
  );
  const courseGroupsEnabled = isFeatureEnabled(
    safeFlags,
    'classroom_course_groups',
    effectiveRolloutCtx
  );
  const verifiedReviewsEnabled = isFeatureEnabled(
    safeFlags,
    'classroom_verified_reviews',
    effectiveRolloutCtx
  );
  const meetingRoomsDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'classroom_meeting_rooms',
    lang
  );
  const courseGroupsDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'classroom_course_groups',
    lang
  );
  const verifiedReviewsDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'classroom_verified_reviews',
    lang
  );
  const safeMaxGroupMembers = getSafeRemoteNumber(
    safeVars.max_group_members,
    REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
    REMOTE_LIMIT_BOUNDS.max_group_members.min,
    REMOTE_LIMIT_BOUNDS.max_group_members.max
  );

  const handleCreateMeetingRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingMeeting) return;
    if (!meetingRoomsEnabled) {
      setMeetingFormError(meetingRoomsDisabledMsg);
      return;
    }
    const finalTitle = flushFieldValue(meetingTitleRef, meetingTitle).trim();
    const finalUrl = flushFieldValue(meetingUrlRef, meetingUrlInput).trim();
    const finalNotes = flushFieldValue(meetingNotesRef, meetingNotes).trim();

    if (Array.from(finalTitle).length < 2) {
      setMeetingFormError(t('meetingTitleMinError'));
      return;
    }

    setMeetingFormError('');
    setMeetingFormSuccess('');
    setCreatingMeeting(true);
    try {
      const chosenIds =
        meetingTargetType === 'individual' ? selectedRecipientIds.slice(0, 1) : selectedRecipientIds;
      const chosenNames = chosenIds.map(
        (uid) => candidateContacts.find((c) => c.uid === uid)?.name || t('fallbackUserLabel')
      );
      const linkedGroup =
        meetingTargetType === 'group' && selectedGroupId
          ? courseGroups.find((g) => g.id === selectedGroupId) ?? null
          : null;

      const scheduledAt = meetingDate
        ? combineDateAndTime(meetingDate, meetingTime) ?? null
        : null;

      await createMeetingRoom({
        sender: profile,
        title: finalTitle,
        target_type: meetingTargetType,
        recipient_ids: chosenIds,
        recipient_names: chosenNames,
        meetingUrl: finalUrl,
        group: linkedGroup,
        scheduled_at: scheduledAt,
        duration_minutes: meetingDuration,
        alerts_enabled: meetingAlertsEnabled,
        reminder_minutes_before: meetingReminderLead,
        notes: finalNotes,
      });

      setMeetingTitle('');
      setMeetingUrlInput('');
      setMeetingDate('');
      setMeetingTime('');
      setMeetingDuration(60);
      setMeetingAlertsEnabled(true);
      setMeetingReminderLead(30);
      setMeetingNotes('');
      setSelectedGroupId('');
      setSelectedRecipientIds([]);
      setShowMeetingForm(false);
      setMeetingFormSuccess(t('meetingCreatedEncryptedSuccess'));
    } catch (err) {
      setMeetingFormError(formatFirestoreUiError(err, lang));
    } finally {
      setCreatingMeeting(false);
    }
  };

  const handleJoinMeetingRoom = async (room: MeetingRoom) => {
    setRoomError('');
    setJoiningId(room.id);
    try {
      const decrypted = await unlockAndDecryptMeetingRoomLink(room);
      if (!decrypted) {
        setRoomError(t('meetingEncryptedLinkUnavailable'));
        return;
      }
      setActiveRoom({ title: room.title, decryptedUrl: decrypted });
      if (room.sender_id !== profile.uid) {
        const matchedEnrollment = findMatchingApprovedEnrollmentForRoom(
          room,
          profile.uid,
          enrollments
        );
        if (matchedEnrollment) {
          void recordStudentAutoAttendance({
            enrollment: matchedEnrollment,
            studentUid: profile.uid,
          }).then((res) => {
            if (res.recorded) {
              setEnrollmentFeedback(
                t('autoAttendanceSessionRecorded', {
                  number: res.sessionNumber,
                  title: matchedEnrollment.listing_title,
                })
              );
              window.setTimeout(() => setEnrollmentFeedback(''), 5000);
            }
          });
        }
      }
      window.setTimeout(() => {
        activeRoomPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setJoiningId(null);
    }
  };

  const handleToggleRevealSenderLink = async (room: MeetingRoom) => {
    if (room.sender_id !== profile.uid) return;
    if (revealedSenderLinks[room.id]) {
      setRevealedSenderLinks((prev) => {
        const next = { ...prev };
        delete next[room.id];
        return next;
      });
      return;
    }
    setRoomError('');
    setRevealingRoomId(room.id);
    try {
      const decrypted = await unlockAndDecryptMeetingRoomLink(room);
      if (decrypted) {
        setRevealedSenderLinks((prev) => ({ ...prev, [room.id]: decrypted }));
      }
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setRevealingRoomId(null);
    }
  };

  const handleCopySenderLink = async (roomId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRoomId(roomId);
      window.setTimeout(() => setCopiedRoomId(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleUpdateSenderRoomLink = async (room: MeetingRoom) => {
    if (busyRoomActionId === room.id) return;
    const raw = (roomLinkInputRefs.current[room.id]?.value ?? roomLinkDrafts[room.id] ?? '').trim();
    if (!raw) return;
    setRoomError('');
    setBusyRoomActionId(room.id);
    try {
      await updateMeetingRoomLink(room, profile.uid, raw);
      setRoomLinkDrafts((prev) => ({ ...prev, [room.id]: '' }));
      setRevealedSenderLinks((prev) => {
        if (!prev[room.id]) return prev;
        const next = { ...prev };
        delete next[room.id];
        return next;
      });
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyRoomActionId(null);
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    if (busyRoomActionId === roomId) return;
    setRoomError('');
    setBusyRoomActionId(roomId);
    try {
      await deleteMeetingRoom(roomId);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyRoomActionId(null);
    }
  };

  const handleSendRoomAlert = async (room: MeetingRoom) => {
    if (busyRoomActionId === room.id) return;
    setRoomError('');
    setMeetingFormSuccess('');
    setBusyRoomActionId(room.id);
    try {
      await sendMeetingRoomAlertNow({ room, sender: profile, lang });
      setMeetingFormSuccess(`${t('alertSentSuccessMsg')} (${room.title})`);
      window.setTimeout(() => setMeetingFormSuccess(''), 4000);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyRoomActionId(null);
    }
  };

  const handleSendGroupAlert = async (grp: CourseGroup) => {
    if (busyGroupId === grp.id) return;
    setRoomError('');
    setGroupFeedback('');
    setBusyGroupId(grp.id);
    try {
      await sendCourseGroupAlertNow({ group: grp, sender: profile, lang });
      setGroupFeedback(`${t('alertSentSuccessMsg')} (${grp.title})`);
      window.setTimeout(() => setGroupFeedback(''), 4000);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (busyGroupId === groupId) return;
    setRoomError('');
    setBusyGroupId(groupId);
    try {
      await deleteCourseGroup(groupId);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleSaveCourseGroupLink = async (grp: CourseGroup) => {
    const raw = (groupLinkDrafts[grp.id] || '').trim();
    if (!raw || savingGroupLinkId) return;
    setRoomError('');
    setGroupFeedback('');
    setSavingGroupLinkId(grp.id);
    try {
      await saveCourseGroupEncryptedMeetingLink({
        group: grp,
        sender: profile,
        rawUrl: raw,
        lang,
      });
      setGroupLinkDrafts((prev) => ({ ...prev, [grp.id]: '' }));
      setGroupFeedback(t('linkUploadedSentMsg'));
      window.setTimeout(() => setGroupFeedback(''), 4000);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setSavingGroupLinkId(null);
    }
  };

  const handleJoinCourseGroup = async (grp: CourseGroup) => {
    setRoomError('');
    setJoiningGroupId(grp.id);
    try {
      const decrypted = await unlockAndDecryptCourseGroupLink(grp);
      if (!decrypted) {
        setRoomError(t('instructorSessionLinkMissingError'));
        return;
      }
      setActiveRoom({ title: grp.title, decryptedUrl: decrypted });
      if (
        profile &&
        grp.member_ids.includes(profile.uid) &&
        grp.provider_id !== profile.uid &&
        grp.assigned_teacher_uid !== profile.uid &&
        grp.substitute_teacher_uid !== profile.uid
      ) {
        void recordCourseGroupAutoAttendance({
          group: grp,
          student: profile,
        }).then((res) => {
          if (res.recorded) {
            setGroupFeedback(
              `${t('joinedAutoBadgePrefix')}: ${formatDateTimeWithTimeZone(new Date(), lang)}`
            );
            window.setTimeout(() => setGroupFeedback(''), 5000);
          }
        });
      }
      window.setTimeout(() => {
        activeRoomPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setJoiningGroupId(null);
    }
  };

  const openEnrollmentScheduleEditor = (enr: ClassEnrollment) => {
    if (editingEnrollmentId === enr.id) {
      setEditingEnrollmentId(null);
      return;
    }
    setEnrScheduleDrafts((prev) => ({
      ...prev,
      [enr.id]: {
        date: dateToDateInputValue(enr.scheduled_time),
        time: dateToTimeInputValue(enr.scheduled_time) || '18:00',
        duration: enr.duration_minutes || 60,
        alertsEnabled: enr.alerts_enabled !== false,
        reminderLead: enr.reminder_minutes_before ?? 30,
        notifyStudent: true,
      },
    }));
    setEditingEnrollmentId(enr.id);
  };

  const handleSaveEnrollmentSchedule = async (enr: ClassEnrollment) => {
    const draft = enrScheduleDrafts[enr.id];
    if (!draft || busyEnrollmentId === enr.id) return;
    const nextDate = combineDateAndTime(draft.date, draft.time);
    if (!nextDate) {
      setRoomError(t('invalidScheduleStartOrTimeError'));
      return;
    }
    setRoomError('');
    setEnrollmentFeedback('');
    setBusyEnrollmentId(enr.id);
    try {
      await updateClassEnrollmentSchedule({
        enrollment: enr,
        provider: profile,
        scheduled_time: nextDate,
        duration_minutes: draft.duration,
        alerts_enabled: draft.alertsEnabled,
        reminder_minutes_before: draft.reminderLead,
        notifyStudent: draft.notifyStudent,
      });
      setEditingEnrollmentId(null);
      setEnrollmentFeedback(
        t('enrollmentScheduleUpdatedSuccess', { title: enr.listing_title })
      );
      window.setTimeout(() => setEnrollmentFeedback(''), 4000);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyEnrollmentId(null);
    }
  };

  const handleToggleStudentEnrollmentAlert = async (
    enr: ClassEnrollment,
    alertsEnabled: boolean,
    reminderLead: number
  ) => {
    if (busyEnrollmentId === enr.id) return;
    setRoomError('');
    setBusyEnrollmentId(enr.id);
    try {
      await updateStudentEnrollmentAlerts({
        enrollment: enr,
        alerts_enabled: alertsEnabled,
        reminder_minutes_before: reminderLead,
      });
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyEnrollmentId(null);
    }
  };

  const handleSendEnrollmentAlert = async (enr: ClassEnrollment) => {
    if (busyEnrollmentId === enr.id) return;
    setRoomError('');
    setEnrollmentFeedback('');
    setBusyEnrollmentId(enr.id);
    try {
      await sendEnrollmentAlertNow({ enrollment: enr, sender: profile, lang });
      setEnrollmentFeedback(`${t('alertSentSuccessMsg')} (${enr.listing_title})`);
      window.setTimeout(() => setEnrollmentFeedback(''), 4000);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyEnrollmentId(null);
    }
  };

  const handleSaveMeetingLink = async (enr: ClassEnrollment) => {
    if (savingLinkId === enr.id) return;
    const raw = (enrollmentLinkInputRefs.current[enr.id]?.value ?? linkDrafts[enr.id] ?? '').trim();
    if (!raw) return;
    setRoomError('');
    setSavingLinkId(enr.id);
    try {
      await saveEncryptedMeetingLink(enr, raw, { sender: profile, lang });
      setLinkDrafts((prev) => ({ ...prev, [enr.id]: '' }));
      setEnrollmentFeedback(t('linkUploadedSentMsg'));
      window.setTimeout(() => setEnrollmentFeedback(''), 4000);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setSavingLinkId(null);
    }
  };

  const handleJoinClassroom = async (enr: ClassEnrollment) => {
    setRoomError('');
    setJoiningId(enr.id);
    try {
      const decrypted = await unlockAndDecryptMeetingLink(enr);
      if (!decrypted) {
        setRoomError(t('instructorEncryptedLinkMissingError'));
        return;
      }
      setActiveRoom({ title: enr.listing_title, decryptedUrl: decrypted });
      if (enr.student_id === profile.uid && enr.payment_status === 'approved') {
        void recordStudentAutoAttendance({
          enrollment: enr,
          studentUid: profile.uid,
        }).then((res) => {
          if (res.recorded) {
            setEnrollmentFeedback(
              t('autoAttendanceSessionRecorded', {
                number: res.sessionNumber,
                title: enr.listing_title,
              })
            );
            window.setTimeout(() => setEnrollmentFeedback(''), 5000);
          }
        });
      }
      window.setTimeout(() => {
        activeRoomPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      setRoomError(formatFirestoreUiError(err, lang));
    } finally {
      setJoiningId(null);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reviewSubmitting) return;
    if (!verifiedReviewsEnabled) {
      setReviewError(verifiedReviewsDisabledMsg);
      return;
    }
    if (!reviewTarget && !editingReview) return;
    const finalComment = flushFieldValue(reviewCommentRef, reviewComment).trim();
    if (Array.from(finalComment).length < 3) {
      setReviewError(t('reviewMinLengthError'));
      return;
    }
    setReviewError('');
    setReviewSubmitting(true);
    try {
      if (editingReview) {
        await updateVerifiedReview({
          reviewId: editingReview.id,
          rating_teaching: ratingTeaching,
          rating_punctuality: ratingPunctuality,
          rating_material: ratingMaterial,
          comment: finalComment,
        });
        setEditingReview(null);
      } else if (reviewTarget && profile) {
        await submitVerifiedReview({
          enrollment: reviewTarget,
          student: profile,
          rating_teaching: ratingTeaching,
          rating_punctuality: ratingPunctuality,
          rating_material: ratingMaterial,
          comment: finalComment,
        });
        setReviewTarget(null);
      }
      setReviewComment('');
      void Promise.resolve(onRefreshReviews?.()).catch(() => {});
    } catch (err) {
      setReviewError(formatFirestoreUiError(err, lang));
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    if (deletingReviewId) return;
    setReviewSectionError('');
    setDeletingReviewId(reviewId);
    try {
      await deleteVerifiedReview(reviewId);
      setConfirmDeleteReviewId(null);
      void Promise.resolve(onRefreshReviews?.()).catch(() => {});
    } catch (err) {
      setReviewSectionError(formatFirestoreUiError(err, lang));
    } finally {
      setDeletingReviewId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8 w-full min-w-0">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('classroomTitle')}</h1>
          <p className="text-sm text-slate-600 mt-1">{t('classroomSubtitle')}</p>
        </div>
        {effectiveRole === 'student' && studentAcademyOptions.length > 0 && (
          <button
            type="button"
            onClick={() => setSupportModalTarget({ academyId: studentAcademyOptions[0]?.academyId })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Headphones className="w-4 h-4 text-teal-700 shrink-0" />
            <span>{t('supportHelpBtn')}</span>
            {openSupportTicketsCount > 0 && (
              <span className="tabular-nums text-[11px] font-bold text-amber-800">
                ({openSupportTicketsCount})
              </span>
            )}
          </button>
        )}
      </div>

      {roomError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span className="break-words">{roomError}</span>
        </div>
      )}

      {/* Embedded Anti-Leak Protected Classroom / Meeting View (Zero URL Exposed) */}
      {activeRoom && (
        <section
          ref={activeRoomPanelRef}
          className="bg-slate-950 text-slate-100 rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-base font-bold">{t('embeddedClassroomTitle')}</h2>
                <p dir="auto" className="text-xs text-slate-400 break-words">
                  {activeRoom.title} · {t('urlProtectedNotice')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoom(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              {t('leaveClassroomBtn')}
            </button>
          </div>

          <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-900 h-[300px] sm:h-[460px]">
            <iframe
              title={t('protectedMeetingRoomTitle')}
              src={activeRoom.decryptedUrl}
              allow="camera; microphone; fullscreen; display-capture"
              referrerPolicy="no-referrer"
              className="w-full h-full border-0"
            />
          </div>
        </section>
      )}

      {/* Academy Management Console OR Individual Teacher Classroom Console */}
      {profile.role === 'academy' ? (
        <AcademyClassroomDashboard
          profile={profile}
          enrollments={enrollments}
          courseGroups={courseGroups}
          studentEvaluations={studentEvaluations}
          academyQualityFeedback={
            profile.role === 'academy' ? academyQualityFeedback : []
          }
          academySupportTickets={
            profile.role === 'academy' ? academySupportTickets : []
          }
          chats={chats}
          myListings={myListings}
          teachers={academyTeachers}
          joiningId={joiningId}
          onJoinEnrollment={handleJoinClassroom}
          onJoinGroupSession={handleJoinCourseGroup}
          onOpenCreateGroup={() => {
            if (!courseGroupsEnabled) {
              setRoomError(courseGroupsDisabledMsg);
              return;
            }
            setEditingGroup(null);
            setGroupModalOpen(true);
          }}
          onOpenEditGroup={(grp) => {
            setEditingGroup(grp);
            setGroupModalOpen(true);
          }}
          onPreviewReceipt={(url, title) => setReceiptPreview({ url, title })}
          onOpenChat={onOpenChat}
        />
      ) : (profile.role === 'instructor' ||
          isSuperAdmin ||
          enrollments.some((e) => e.provider_id === profile.uid)) ? (
        <TeacherClassroomDashboard
          profile={profile}
          enrollments={enrollments}
          joiningId={joiningId}
          onJoinEnrollment={handleJoinClassroom}
          onPreviewReceipt={(url, title) => setReceiptPreview({ url, title })}
        />
      ) : null}

      {/* Parent–Student Account Linking & Child Monitoring */}
      {(effectiveRole === 'parent' || parentLinkedStudents.length > 0) && (
        <ParentStudentMonitorPanel
          linkedStudents={parentLinkedStudents}
          linkedEnrollments={linkedStudentEnrollments}
        />
      )}

      {/* Student's Smart Join with Invite Code / Deep Link */}
      {effectiveRole === 'student' && (
        <section className="bg-white border border-teal-200 rounded-2xl p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <Link2 className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {t('joinWithInviteTitle')}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                {t('joinWithInviteSubtitle')}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const rawVal = flushFieldValue(inviteCodeRef, inviteCodeInput).trim();
              const normalized = normalizeGroupInviteCode(rawVal);
              if (!normalized) {
                setInviteInputError(t('inviteInvalidFormatError'));
                return;
              }
              setInviteInputError('');
              if (onPreviewInvite) {
                onPreviewInvite(normalized);
              } else {
                setLocalPreviewInviteInput(normalized);
              }
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <SafeInput
              ref={inviteCodeRef}
              type="text"
              dir="ltr"
              value={inviteCodeInput}
              onValueChange={(nextVal) => {
                setInviteCodeInput(nextVal);
                if (inviteInputError) setInviteInputError('');
              }}
              placeholder={t('joinWithInvitePlaceholder')}
              aria-label={t('joinWithInviteTitle')}
              className="flex-1 min-w-0 px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:border-teal-600"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t('previewInviteBtn')}</span>
            </button>
          </form>

          {inviteInputError && (
            <p className="text-xs font-semibold text-red-600 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{inviteInputError}</span>
            </p>
          )}
        </section>
      )}

      {/* Student's 6-Digit Parent Link Code Generator & Linked Parents */}
      {effectiveRole === 'student' && (
        <ParentLinkCodeGeneratorCard
          studentUid={profile.uid}
          studentName={profile.full_name}
          enrollmentIds={enrollments
            .filter((e) => e.student_id === profile.uid && !e.is_deleted)
            .map((e) => e.id)}
          showLinkedParents
          linkedParents={studentLinkedParents}
          enrollmentsForUnlink={enrollments.filter((e) => e.student_id === profile.uid)}
        />
      )}

      {/* Academy Assigned Teacher Classes Panel (Instructor / Assigned Teacher Only) */}
      {(profile.role === 'instructor' ||
        isSuperAdmin ||
        enrollments.some(
          (e) =>
            e.assigned_teacher_uid === profile.uid ||
            e.substitute_teacher_uid === profile.uid
        )) && (
        <AcademyAssignedTeacherPanel
          profile={profile}
          enrollments={enrollments}
          courseGroups={courseGroups}
          studentEvaluations={studentEvaluations}
          joiningId={joiningId}
          onJoinEnrollment={handleJoinClassroom}
          onJoinGroupSession={handleJoinCourseGroup}
          onOpenChat={onOpenChat}
        />
      )}

      {/* User-Created Protected Meeting Rooms (Available to Every Verified User) */}
      <section
        ref={creatorSectionRef}
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 min-w-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Video className="w-5 h-5 text-blue-600 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">{t('meetingRoomsTitle')}</h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{t('meetingRoomsSubtitle')}</p>
          </div>

          <button
            type="button"
            disabled={!meetingRoomsEnabled}
            title={!meetingRoomsEnabled ? meetingRoomsDisabledMsg : undefined}
            onClick={() => {
              if (!meetingRoomsEnabled) {
                setRoomError(meetingRoomsDisabledMsg);
                return;
              }
              setMeetingFormError('');
              setMeetingFormSuccess('');
              setShowMeetingForm((v) => !v);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer shrink-0 self-start sm:self-auto shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>{t('createMeetingRoomBtn')}</span>
          </button>
        </div>

        {!meetingRoomsEnabled && (
          <FeatureDisabledNotice compact message={meetingRoomsDisabledMsg} />
        )}

        {meetingFormSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{meetingFormSuccess}</span>
          </div>
        )}

        {/* Create Meeting Room Form */}
        {showMeetingForm && meetingRoomsEnabled && (
          <form
            onSubmit={(e) => void handleCreateMeetingRoom(e)}
            className="p-4 sm:p-5 rounded-xl border-2 border-blue-200 bg-blue-50/30 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">{t('createMeetingRoomBtn')}</h3>
              <button
                type="button"
                onClick={() => setShowMeetingForm(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('meetingRoomTitleLabel')}
                </label>
                <SafeInput
                  ref={meetingTitleRef}
                  type="text"
                  required
                  value={meetingTitle}
                  onValueChange={setMeetingTitle}
                  placeholder={t('meetingRoomTitlePlaceholder')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                />
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-800">
                  {t('meetingTargetLabel')}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMeetingTargetType('individual');
                      setSelectedGroupId('');
                      setSelectedRecipientIds((prev) => prev.slice(0, 1));
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      meetingTargetType === 'individual'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>{t('meetingTargetIndividual')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMeetingTargetType('group')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      meetingTargetType === 'group'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{t('meetingTargetGroup')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Recipient Selection (Individual or Group — Unlimited) */}
            <ParticipantPicker
              ownerUid={profile.uid}
              candidates={candidateContacts}
              selectedIds={selectedRecipientIds}
              onChangeSelectedIds={(nextIds) => {
                setSelectedRecipientIds(nextIds);
                if (nextIds.length > 1 && meetingTargetType === 'individual') {
                  setMeetingTargetType('group');
                }
                if (nextIds.length === 0) {
                  setSelectedGroupId('');
                }
              }}
              onAddContacts={handleAddPickerContacts}
              courseGroups={courseGroups}
              onImportGroup={handleImportCourseGroupForRoom}
              multiple={meetingTargetType === 'group'}
              onAutoSwitchMultiple={() => setMeetingTargetType('group')}
              accent="blue"
              hasMoreDirectoryContacts={hasMoreDirectoryContacts}
              loadingMoreDirectoryContacts={loadingMoreDirectoryContacts}
              onLoadMoreDirectoryContacts={handleLoadMoreDirectoryContacts}
              headerLabel={
                meetingTargetType === 'individual'
                  ? t('selectIndividualLabel')
                  : t('selectedMembersLabel')
              }
            />

            {/* Session Date, Time, Duration & Alerts */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-white border border-slate-200">
              <div className="space-y-1">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-blue-600" />
                    <span>{t('nextSessionDateLabel')}</span>
                  </span>
                  {meetingDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setMeetingDate('');
                        setMeetingTime('');
                      }}
                      className="text-[11px] text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      {t('clearDateBtn')}
                    </button>
                  )}
                </label>
                <input
                  type="date"
                  value={meetingDate}
                  onChange={(e) => {
                    setMeetingDate(e.target.value);
                    if (e.target.value && !meetingTime) setMeetingTime('18:00');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  <span>{t('sessionTimeLabel')}</span>
                </label>
                <input
                  type="time"
                  value={meetingTime}
                  disabled={!meetingDate}
                  onChange={(e) => setMeetingTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('durationMinutesLabel')}
                </label>
                <input
                  type="number"
                  min={15}
                  max={480}
                  value={meetingDuration}
                  onChange={(e) => setMeetingDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={meetingAlertsEnabled}
                  onChange={(e) => setMeetingAlertsEnabled(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
                <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{t('alertsEnabledLabel')}</span>
              </label>

              {meetingAlertsEnabled && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-600 whitespace-nowrap">
                    {t('reminderLeadTimeLabel')}:
                  </span>
                  <select
                    value={meetingReminderLead}
                    onChange={(e) => setMeetingReminderLead(Number(e.target.value))}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {[0, 15, 30, 60, 1440].map((mins) => (
                      <option key={mins} value={mins}>
                        {formatReminderLeadTime(mins, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800">
                {t('meetingLinkInputLabel')}
              </label>
              <SafeInput
                ref={meetingUrlRef}
                type="text"
                required
                value={meetingUrlInput}
                onValueChange={setMeetingUrlInput}
                placeholder={t('meetingLinkInputPlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800">
                {t('meetingNotesLabel')}
              </label>
              <SafeTextarea
                ref={meetingNotesRef}
                rows={2}
                value={meetingNotes}
                onValueChange={setMeetingNotes}
                placeholder={t('meetingNotesPlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              />
            </div>

            {meetingFormError && (
              <p className="text-xs text-red-600 font-semibold">{meetingFormError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={creatingMeeting}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t('sendMeetingRoomBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowMeetingForm(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {t('closeBtn')}
              </button>
            </div>
          </form>
        )}

        {/* Two Columns: Incoming Meetings (Blue Join Button, Zero Link Details) & Sent Meetings (Sender Sees Link Details) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Incoming Meetings */}
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{t('incomingMeetingsTitle')}</h3>
              <span className="text-xs text-slate-500 tabular-nums">{incomingRooms.length}</span>
            </div>

            {incomingRooms.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                {t('noIncomingMeetings')}
              </p>
            ) : (
              <div className="space-y-3">
                {incomingRooms.map((room) => (
                  <article
                    key={room.id}
                    className="p-4 rounded-xl border border-blue-100 bg-blue-50/30 space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="flex-1 min-w-[200px] space-y-1">
                        <h4 dir="auto" className="text-sm font-bold text-slate-900 break-words leading-snug">
                          {room.title}
                        </h4>
                        <p className="text-xs text-slate-600 break-words leading-relaxed">
                          {t('sentByLabel')}:{' '}
                          <span dir="auto" className="font-semibold text-slate-900">
                            {room.sender_name}
                          </span>
                          {room.group_title ? <span dir="auto"> · {room.group_title}</span> : null}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 shrink-0">
                        {room.target_type === 'group'
                          ? t('meetingTargetGroup')
                          : t('meetingTargetIndividual')}
                      </span>
                    </div>

                    {(room.scheduled_at || room.alerts_enabled !== undefined) && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {room.scheduled_at && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-blue-200 text-blue-900 font-semibold">
                            <Calendar className="w-3 h-3 text-blue-600" />
                            <span>
                              {formatDateTimeWithTimeZone(room.scheduled_at, lang)}
                              {room.duration_minutes ? ` · ${room.duration_minutes}m` : ''}
                            </span>
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${
                            room.alerts_enabled !== false
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          {room.alerts_enabled !== false ? (
                            <>
                              <BellRing className="w-3 h-3 text-amber-600" />
                              <span>
                                {t('alertsActiveBadge')} ·{' '}
                                {formatReminderLeadTime(room.reminder_minutes_before, lang)}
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
                    )}

                    {room.notes && (
                      <p dir="auto" className="text-xs text-slate-700 bg-white rounded-lg p-2.5 border border-slate-200 break-words">
                        {room.notes}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{t('hiddenLinkNotice')}</span>
                      </span>

                      <button
                        type="button"
                        disabled={!room.has_link || joiningId === room.id}
                        onClick={() => void handleJoinMeetingRoom(room)}
                        className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-sm font-bold shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Video className="w-4 h-4" />
                        <span>{t('joinMeetingBlueBtn')}</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Sent Meetings (Sender Sees Link Details + Edit & Alert Controls) */}
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{t('sentMeetingsTitle')}</h3>
              <span className="text-xs text-slate-500 tabular-nums">{sentRooms.length}</span>
            </div>

            {sentRooms.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                {t('noSentMeetings')}
              </p>
            ) : (
              <div className="space-y-3">
                {sentRooms.map((room) => {
                  const revealedUrl = revealedSenderLinks[room.id];
                  const isBusy = busyRoomActionId === room.id;
                  return (
                    <article
                      key={room.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3 min-w-0"
                    >
                      <div className="space-y-2.5 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 min-w-0">
                          <div className="w-full sm:flex-1 min-w-0">
                            <h4
                              dir="auto"
                              className="text-sm sm:text-base font-bold text-slate-900 break-words leading-snug"
                            >
                              {room.title}
                            </h4>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setEditingRoom(room)}
                              aria-label={t('editMeetingRoomBtn')}
                              title={t('editMeetingRoomBtn')}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-blue-600 text-slate-700 hover:text-blue-700 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('editMeetingRoomBtn')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSendRoomAlert(room)}
                              aria-label={t('sendAlertNowBtn')}
                              title={t('sendAlertNowBtn')}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              <BellRing className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('sendAlertNowBtn')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteRoom(room.id)}
                              aria-label={t('deleteRoomBtn')}
                              title={t('deleteRoomBtn')}
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <p className="w-full text-xs text-slate-600 break-words leading-relaxed">
                          <span className="font-medium text-slate-500">{t('sentToLabel')}: </span>
                          <span dir="auto" className="font-semibold text-slate-900">
                            {formatLocalizedList(room.recipient_names, lang)}
                          </span>
                          {room.group_title ? (
                            <span dir="auto" className="text-slate-600">
                              {' '}
                              ({room.group_title})
                            </span>
                          ) : null}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] pt-0.5">
                          {room.scheduled_at && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-900 font-semibold">
                              <Calendar className="w-3 h-3 text-blue-600 shrink-0" />
                              <span>
                                {formatDateTimeWithTimeZone(room.scheduled_at, lang)}
                                {room.duration_minutes ? ` · ${room.duration_minutes}m` : ''}
                              </span>
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-semibold ${
                              room.alerts_enabled !== false
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-slate-100 border-slate-200 text-slate-500'
                            }`}
                          >
                            {room.alerts_enabled !== false ? (
                              <>
                                <BellRing className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>
                                  {t('alertsActiveBadge')} ·{' '}
                                  {formatReminderLeadTime(room.reminder_minutes_before, lang)}
                                </span>
                              </>
                            ) : (
                              <>
                                <BellOff className="w-3 h-3 shrink-0" />
                                <span>{t('alertsPausedBadge')}</span>
                              </>
                            )}
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {formatDateTime(room.updated_at, lang)}
                          </span>
                        </div>
                      </div>

                      {room.notes && (
                        <p dir="auto" className="text-xs text-slate-600 bg-white rounded-lg p-2 border border-slate-200 break-words">
                          {room.notes}
                        </p>
                      )}

                      {/* Sender-Only Link Details Box */}
                      <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-800">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{t('senderOnlyLinkBadge')}</span>
                          </span>
                          <button
                            type="button"
                            disabled={revealingRoomId === room.id}
                            onClick={() => void handleToggleRevealSenderLink(room)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            {revealedUrl ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>{t('hideCodeBtn')}</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>{t('showCodeBtn')}</span>
                              </>
                            )}
                          </button>
                        </div>

                        {revealedUrl && (
                          <div className="flex items-center justify-between gap-2 p-2 rounded-md bg-slate-50 border border-slate-200">
                            <span
                              dir="ltr"
                              className="text-xs font-mono text-slate-800 break-all select-all"
                            >
                              {revealedUrl}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopySenderLink(room.id, revealedUrl)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                            >
                              {copiedRoomId === room.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-700" />
                                  <span>{t('copiedMsg')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>{t('copyBtn')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <SafeInput
                            ref={(el) => {
                              roomLinkInputRefs.current[room.id] = el;
                            }}
                            type="text"
                            value={roomLinkDrafts[room.id] || ''}
                            onValueChange={(nextVal) =>
                              setRoomLinkDrafts((prev) => ({
                                ...prev,
                                [room.id]: nextVal,
                              }))
                            }
                            placeholder={t('meetingLinkInputPlaceholder')}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                          />
                          <button
                            type="button"
                            disabled={isBusy || !(roomLinkDrafts[room.id] || '').trim()}
                            onClick={() => void handleUpdateSenderRoomLink(room)}
                            className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {t('updateLinkBtn')}
                          </button>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={joiningId === room.id}
                          onClick={() => void handleJoinMeetingRoom(room)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>{t('joinMeetingBlueBtn')}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Unified Course Groups & Schedules */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {t('myCourseGroupsTitle')}
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">({courseGroups.length})</span>
          </div>

          <button
            type="button"
            disabled={!courseGroupsEnabled}
            title={!courseGroupsEnabled ? courseGroupsDisabledMsg : undefined}
            onClick={() => {
              if (!courseGroupsEnabled) {
                setRoomError(courseGroupsDisabledMsg);
                return;
              }
              setEditingGroup(null);
              setGroupModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>{t('createGroupBtn')}</span>
          </button>
        </div>

        {!courseGroupsEnabled && (
          <FeatureDisabledNotice compact message={courseGroupsDisabledMsg} />
        )}

        {groupFeedback && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{groupFeedback}</span>
          </div>
        )}

        {courseGroups.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">{t('noGroupsYet')}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courseGroups.map((grp) => {
              const isOwner = grp.provider_id === profile.uid;
              const isAssignedTeacher = Boolean(
                grp.assigned_teacher_uid && grp.assigned_teacher_uid === profile.uid
              );
              const isSubstituteTeacher = Boolean(
                grp.substitute_teacher_uid && grp.substitute_teacher_uid === profile.uid
              );
              const isSubOnly = isSubstituteTeacher && !isOwner && !isAssignedTeacher;
              const canManageGroupLink = isOwner || isAssignedTeacher || isSubstituteTeacher;
              const isMemberOrStaff =
                canManageGroupLink || grp.member_ids.includes(profile.uid);
              const isStudentMember =
                !canManageGroupLink &&
                grp.member_ids.includes(profile.uid) &&
                profile.role === 'student';
              const groupSessionEndMs = grp.next_session_at
                ? grp.next_session_at.getTime() + (grp.duration_minutes || 60) * 60_000
                : null;
              const groupSessionDateKey = grp.next_session_at
                ? formatLocalDateKey(grp.next_session_at)
                : '';
              const showGroupSilentFeedback = Boolean(
                isStudentMember &&
                  groupSessionEndMs !== null &&
                  groupSessionDateKey &&
                  shouldPromptSilentFeedback({
                    sourceType: 'course_group',
                    sourceId: grp.id,
                    studentId: profile.uid,
                    sessionDateKey: groupSessionDateKey,
                    sessionEndMs: groupSessionEndMs,
                    nowMs: Date.now(),
                    existingFeedbacks: studentQualityFeedback,
                  })
              );
              const groupLinkStatus = resolveSessionLinkStatus(grp);
              const isBusy = busyGroupId === grp.id;
              const draftGroupUrl = groupLinkDrafts[grp.id] || '';
              return (
                <div
                  key={grp.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 min-w-0">
                    <div className="w-full sm:flex-1 min-w-0 space-y-0.5">
                      <h3 dir="auto" className="text-sm font-bold text-slate-900 break-words leading-snug">
                        {grp.title}
                      </h3>
                      <p dir="auto" className="text-xs text-teal-800 font-medium break-words">
                        {grp.provider_name}
                        {grp.assigned_teacher_name ? ` · ${grp.assigned_teacher_name}` : ''}
                        {grp.listing_title ? ` · ${grp.listing_title}` : ''}
                      </p>
                      {grp.substitute_teacher_uid && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] font-bold">
                            {t('substituteSingleSessionBadge')}
                            {grp.substitute_teacher_name ? ` · ${grp.substitute_teacher_name}` : ''}
                            {grp.substitute_session_date ? ` · ${grp.substitute_session_date}` : ''}
                          </span>
                          {isSubOnly && (
                            <span className="text-[10px] text-indigo-800 font-medium">
                              {t('substituteDateLockedNote')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {groupLinkStatus === 'link_uploaded' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>
                            {t('linkUploadedBadge')}
                            {grp.link_uploaded_at
                              ? ` · ${formatDateTime(grp.link_uploaded_at, lang)}`
                              : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{t('pendingLinkBadge')}</span>
                        </span>
                      )}
                      {isMemberOrStaff && (
                        <button
                          type="button"
                          onClick={() => setChatGroupId(grp.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50/80 hover:bg-teal-100 text-teal-900 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('groupChatBtn')}</span>
                          {grp.isChatMuted && <Lock className="w-3 h-3 text-amber-700 shrink-0" />}
                        </button>
                      )}
                      {isOwner && (
                        <>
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
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSendGroupAlert(grp)}
                            aria-label={t('sendAlertNowBtn')}
                            title={t('sendAlertNowBtn')}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <BellRing className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('sendAlertNowBtn')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteGroup(grp.id)}
                            aria-label={t('deleteGroupBtn')}
                            title={t('deleteGroupBtn')}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      {!isOwner && (
                        <span className="text-[11px] font-semibold text-slate-600 tabular-nums shrink-0">
                          {grp.member_names.length} {t('membersCountLabel')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-700">
                    <span dir="auto" className="inline-flex items-center gap-1 font-semibold">
                      <Calendar className="w-3.5 h-3.5 text-teal-700" />
                      {formatScheduleDays(grp.working_days, lang)}
                    </span>
                    <span dir="auto" className="inline-flex items-center gap-1 text-slate-600">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {grp.working_hours}
                    </span>
                    {grp.next_session_at && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 font-semibold tabular-nums">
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

                  {canManageGroupLink ? (
                    <div className="pt-1 space-y-2">
                      <p className="text-[11px] font-bold text-slate-600">
                        {t('enrolledStudentsHeading')} ({grp.member_names.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {grp.member_ids.map((sid, idx) => {
                          const sName = grp.member_names[idx] || 'Student';
                          const evalsForStudent = studentEvaluations.filter(
                            (ev) => ev.group_id === grp.id && ev.student_id === sid
                          );
                          const evalCount = evalsForStudent.length;
                          return (
                            <div
                              key={sid}
                              className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setEvalModalTarget({
                                    group: grp,
                                    studentId: sid,
                                    studentName: sName,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 hover:bg-teal-50/60 text-xs font-semibold text-slate-800 cursor-pointer transition"
                              >
                                <ClipboardCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                <span dir="auto">{sName}</span>
                                {evalCount > 0 && (
                                  <span className="text-[10px] font-mono font-bold tabular-nums text-teal-700">
                                    ({evalCount})
                                  </span>
                                )}
                              </button>
                              <button
                                type="button"
                                title={t('openProgressCardBtn')}
                                aria-label={`${t('openProgressCardBtn')} - ${sName}`}
                                onClick={() =>
                                  setProgressCardTarget({
                                    studentId: sid,
                                    studentName: sName,
                                    courseTitle: grp.title,
                                    academyOrTeacherName:
                                      grp.assigned_teacher_name || grp.provider_name,
                                    groupEvaluations: evalsForStudent,
                                  })
                                }
                                className="px-2 py-1 border-s border-slate-200 text-slate-500 hover:text-teal-800 hover:bg-slate-50 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="url"
                          value={draftGroupUrl}
                          onChange={(e) =>
                            setGroupLinkDrafts((prev) => ({
                              ...prev,
                              [grp.id]: e.target.value,
                            }))
                          }
                          placeholder={t('sessionLinkInputPlaceholder')}
                          aria-label={`${t('sessionLinkFieldLabel')} - ${grp.title}`}
                          className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={savingGroupLinkId === grp.id || !draftGroupUrl.trim()}
                            onClick={() => void handleSaveCourseGroupLink(grp)}
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {savingGroupLinkId === grp.id ? '...' : t('saveAndSendLinkBtn')}
                            </span>
                          </button>
                          {groupLinkStatus === 'link_uploaded' && (
                            <button
                              type="button"
                              disabled={joiningGroupId === grp.id}
                              onClick={() => void handleJoinCourseGroup(grp)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Video className="w-3 h-3" />
                              <span>{t('joinSessionBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p dir="auto" className="text-xs text-slate-600 break-words">
                        <span className="font-semibold text-slate-800">
                          {grp.member_names.length} {t('membersCountLabel')}:{' '}
                        </span>
                        {formatLocalizedList(grp.member_names, lang)}
                      </p>
                      <div className="pt-1 flex flex-wrap items-center justify-end gap-2">
                        {isStudentMember && (
                          <button
                            type="button"
                            onClick={() =>
                              setSupportModalTarget({
                                academyId: grp.provider_id,
                                groupId: grp.id,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-teal-50/80 hover:bg-teal-100 text-teal-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <Headphones className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            <span>{t('supportHelpBtn')}</span>
                          </button>
                        )}
                        {isMemberOrStaff && grp.member_ids.includes(profile.uid) && (
                          <button
                            type="button"
                            onClick={() =>
                              setProgressCardTarget({
                                studentId: profile.uid,
                                studentName: profile.full_name,
                                courseTitle: grp.title,
                                academyOrTeacherName:
                                  grp.assigned_teacher_name || grp.provider_name,
                                groupEvaluations: studentEvaluations.filter(
                                  (ev) => ev.group_id === grp.id && ev.student_id === profile.uid
                                ),
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:border-teal-600 text-slate-700 hover:text-teal-800 text-xs font-bold cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            <span>{t('openProgressCardBtn')}</span>
                          </button>
                        )}
                        {isMemberOrStaff && groupLinkStatus === 'link_uploaded' && (
                          <button
                            type="button"
                            disabled={joiningGroupId === grp.id}
                            onClick={() => void handleJoinCourseGroup(grp)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>{t('joinSessionBtn')}</span>
                          </button>
                        )}
                      </div>
                      {showGroupSilentFeedback && groupSessionDateKey && (
                        <SilentSessionFeedbackCard
                          academyId={grp.provider_id}
                          sourceType="course_group"
                          sourceId={grp.id}
                          sourceTitle={grp.title}
                          sessionDate={groupSessionDateKey}
                          studentId={profile.uid}
                          teacherId={grp.assigned_teacher_id}
                          teacherUid={grp.assigned_teacher_uid}
                          teacherName={grp.assigned_teacher_name || grp.provider_name}
                        />
                      )}
                    </>
                  )}

                  {canManageGroupLink && (
                    <GroupInviteManagementBox
                      compact
                      group={grp}
                      currentUser={profile}
                      listings={myListings}
                      onStatusMessage={setGroupFeedback}
                    />
                  )}

                  {isMemberOrStaff && (
                    <GroupLeaderboardWidget
                      group={grp}
                      currentUser={profile}
                      onStatusMessage={setGroupFeedback}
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
      </section>

      {enrollmentFeedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{enrollmentFeedback}</span>
        </div>
      )}

      {receiptDownloadError && !receiptPreview && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span dir="auto" className="break-words">{receiptDownloadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setReceiptDownloadError('')}
            className="p-1 rounded-md text-red-500 hover:bg-red-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Enrollments List (Student Enrollments & Legacy View) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(() => {
          const hasConsoleView =
            profile.role === 'academy' ||
            enrollments.some(
              (e) =>
                (e.provider_id === profile.uid ||
                  e.assigned_teacher_uid === profile.uid ||
                  e.substitute_teacher_uid === profile.uid) &&
                !e.is_deleted &&
                !e.provider_hidden
            );
          const displayEnrollments = hasConsoleView
            ? enrollments.filter((e) => e.student_id === profile.uid)
            : enrollments;

          if (displayEnrollments.length === 0) {
            if (hasConsoleView) return null;
            return (
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                No scheduled enrollments yet. Book a listing or approve an incoming student receipt.
              </div>
            );
          }

          return displayEnrollments.map((enr) => {
            const isProvider = enr.provider_id === profile.uid;
            const isStudent = enr.student_id === profile.uid;
            const canJoin = enr.payment_status === 'approved' && enr.has_meeting_link;
            const scheduleDraft = enrScheduleDrafts[enr.id];
            const isEditingEnr = editingEnrollmentId === enr.id;
            const isEnrBusy = busyEnrollmentId === enr.id;

            const alreadyReviewed = reviews.some((r) => r.enrollment_id === enr.id);
            const canReview =
              isStudent &&
              enr.payment_status === 'approved' &&
              enr.attendance_status === 'completed' &&
              !alreadyReviewed;

            return (
              <article
                key={enr.id}
                className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 min-w-0"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4 min-w-0">
                  <div className="min-w-0">
                    <h3 dir="auto" className="text-base font-bold text-slate-900 break-words">
                      {enr.listing_title}
                    </h3>
                    <p dir="auto" className="text-xs text-slate-500 mt-0.5 truncate">
                      {enr.student_name} ↔ {enr.provider_name}
                    </p>
                  </div>
                  <div className="flex flex-col sm:items-end gap-1 shrink-0">
                    <span className="text-xs font-mono-tabular text-slate-700 whitespace-nowrap">
                      {formatDateTimeWithTimeZone(enr.scheduled_time, lang)} · {enr.duration_minutes}m
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                        enr.alerts_enabled !== false
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-100 border-slate-200 text-slate-500'
                      }`}
                    >
                      {enr.alerts_enabled !== false ? (
                        <>
                          <BellRing className="w-3 h-3 text-amber-600" />
                          <span>
                            {t('alertsActiveBadge')} ·{' '}
                            {formatReminderLeadTime(enr.reminder_minutes_before, lang)}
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
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      enr.payment_status === 'approved' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {enr.payment_status === 'approved' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    {enr.payment_status === 'approved'
                      ? t('paymentStatusApproved')
                      : t('paymentStatusPending')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600">
                    {enr.attendance_status === 'completed'
                      ? t('attendanceCompleted')
                      : enr.attendance_status === 'attended'
                      ? t('attendanceAttended')
                      : t('attendanceScheduled')}
                  </span>
                  {enr.payment_receipt_url && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        disabled={downloadingReceiptKey === enr.id}
                        onClick={async () => {
                          setReceiptDownloadError('');
                          if (isImageAttachment(enr.payment_receipt_url)) {
                            setReceiptPreview({
                              url: enr.payment_receipt_url!,
                              title: enr.listing_title,
                            });
                            return;
                          }
                          setDownloadingReceiptKey(enr.id);
                          try {
                            await downloadAttachment(
                              enr.payment_receipt_url!,
                              `receipt_${enr.id}`
                            );
                          } catch (err) {
                            setReceiptDownloadError(
                              err instanceof Error && err.message
                                ? err.message
                                : t('downloadReceiptRetryError')
                            );
                          } finally {
                            setDownloadingReceiptKey((prev) => (prev === enr.id ? null : prev));
                          }
                        }}
                        className="inline-flex items-center gap-1 text-teal-700 font-semibold hover:underline cursor-pointer disabled:opacity-60"
                      >
                        {downloadingReceiptKey === enr.id && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        <span>
                          {downloadingReceiptKey === enr.id
                            ? t('downloadingBusyLabel')
                            : t('viewImageBtn')}
                        </span>
                      </button>
                    </>
                  )}
                </div>

                {/* Provider Controls */}
                {isProvider && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {enr.payment_status === 'pending_approval' && (
                        <button
                          type="button"
                          onClick={() => void approveEnrollmentPayment(enr)}
                          className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          {t('approvePaymentBtn')}
                        </button>
                      )}
                      {enr.payment_status === 'approved' &&
                        enr.attendance_status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => void markEnrollmentCompleted(enr)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            {t('markCompletedBtn')}
                          </button>
                        )}
                      {enr.attendance_status !== 'completed' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEnrollmentScheduleEditor(enr)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-teal-600 text-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{t('editScheduleBtn')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isEnrBusy}
                            onClick={() => void handleSendEnrollmentAlert(enr)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <BellRing className="w-3.5 h-3.5" />
                            <span>{t('sendAlertNowBtn')}</span>
                          </button>
                        </>
                      )}
                    </div>

                    {isEditingEnr && scheduleDraft && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-700">
                              {t('sessionDateRequiredLabel')}
                            </label>
                            <input
                              type="date"
                              value={scheduleDraft.date}
                              onChange={(e) =>
                                setEnrScheduleDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: { ...prev[enr.id], date: e.target.value },
                                }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-700">
                              {t('sessionTimeLabel')}
                            </label>
                            <input
                              type="time"
                              value={scheduleDraft.time}
                              onChange={(e) =>
                                setEnrScheduleDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: { ...prev[enr.id], time: e.target.value },
                                }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-700">
                              {t('durationMinutesLabel')}
                            </label>
                            <input
                              type="number"
                              min={15}
                              max={480}
                              value={scheduleDraft.duration}
                              onChange={(e) =>
                                setEnrScheduleDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: {
                                    ...prev[enr.id],
                                    duration: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={scheduleDraft.alertsEnabled}
                              onChange={(e) =>
                                setEnrScheduleDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: {
                                    ...prev[enr.id],
                                    alertsEnabled: e.target.checked,
                                  },
                                }))
                              }
                              className="accent-teal-700"
                            />
                            <span>{t('alertsEnabledLabel')}</span>
                          </label>

                          {scheduleDraft.alertsEnabled && (
                            <select
                              value={scheduleDraft.reminderLead}
                              onChange={(e) =>
                                setEnrScheduleDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: {
                                    ...prev[enr.id],
                                    reminderLead: Number(e.target.value),
                                  },
                                }))
                              }
                              className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                            >
                              {[0, 15, 30, 60, 1440].map((mins) => (
                                <option key={mins} value={mins}>
                                  {formatReminderLeadTime(mins, lang)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        {scheduleDraft.alertsEnabled && (
                          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={scheduleDraft.notifyStudent}
                              onChange={(e) =>
                                setEnrScheduleDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: {
                                    ...prev[enr.id],
                                    notifyStudent: e.target.checked,
                                  },
                                }))
                              }
                              className="accent-teal-700"
                            />
                            <span>{t('notifyMembersOnSaveLabel')}</span>
                          </label>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isEnrBusy}
                            onClick={() => void handleSaveEnrollmentSchedule(enr)}
                            className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {isEnrBusy ? '...' : t('saveChangesBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingEnrollmentId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            {t('closeBtn')}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                      <SafeInput
                        ref={(el) => {
                          enrollmentLinkInputRefs.current[enr.id] = el;
                        }}
                        type="url"
                        value={linkDrafts[enr.id] || ''}
                        onValueChange={(nextVal) =>
                          setLinkDrafts((prev) => ({ ...prev, [enr.id]: nextVal }))
                        }
                        placeholder={t('sessionLinkInputPlaceholder')}
                        className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={savingLinkId === enr.id}
                        onClick={() => void handleSaveMeetingLink(enr)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{savingLinkId === enr.id ? '...' : t('saveAndSendLinkBtn')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Student Alert Controls */}
                {isStudent && !isProvider && enr.attendance_status !== 'completed' && (
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      disabled={isEnrBusy}
                      onClick={() =>
                        void handleToggleStudentEnrollmentAlert(
                          enr,
                          !(enr.alerts_enabled !== false),
                          enr.reminder_minutes_before ?? 30
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold cursor-pointer disabled:opacity-50 ${
                        enr.alerts_enabled !== false
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {enr.alerts_enabled !== false ? (
                        <BellRing className="w-3.5 h-3.5 text-amber-600" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {enr.alerts_enabled !== false
                          ? t('alertsActiveBadge')
                          : t('alertsPausedBadge')}
                      </span>
                    </button>

                    {enr.alerts_enabled !== false && (
                      <select
                        disabled={isEnrBusy}
                        value={enr.reminder_minutes_before ?? 30}
                        onChange={(e) =>
                          void handleToggleStudentEnrollmentAlert(
                            enr,
                            true,
                            Number(e.target.value)
                          )
                        }
                        className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        {[0, 15, 30, 60, 1440].map((mins) => (
                          <option key={mins} value={mins}>
                            {formatReminderLeadTime(mins, lang)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {/* Student Package Progress, Lesson Summaries & Homework */}
                {isStudent && !isProvider && (
                  <StudentLessonFollowupPanel
                    enrollment={enr}
                    studentQualityFeedback={studentQualityFeedback}
                    isExpanded={expandedFollowupEnrollmentId === enr.id}
                    onToggleExpand={() =>
                      setExpandedFollowupEnrollmentId((prev) =>
                        prev === enr.id ? null : enr.id
                      )
                    }
                    onJoinEnrollment={() => void handleJoinClassroom(enr)}
                    onOpenProgressCard={(targetEnr, logs) =>
                      setProgressCardTarget({
                        studentId: targetEnr.student_id,
                        studentName: targetEnr.student_name,
                        courseTitle: targetEnr.listing_title,
                        academyOrTeacherName:
                          targetEnr.assigned_teacher_name || targetEnr.provider_name,
                        enrollment: targetEnr,
                        lessonLogs: logs,
                      })
                    }
                    joining={joiningId === enr.id}
                    onContactAcademyAdmin={(academyId) =>
                      setSupportModalTarget({ academyId })
                    }
                  />
                )}

                {/* Student / Join Classroom & Verified Review */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {resolveSessionLinkStatus(enr) === 'link_uploaded' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>
                          {t('linkUploadedBadge')}
                          {enr.link_uploaded_at
                            ? ` · ${formatDateTime(enr.link_uploaded_at, lang)}`
                            : ''}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>{t('pendingLinkBadge')}</span>
                      </span>
                    )}

                    {canJoin && (
                      <button
                        type="button"
                        disabled={joiningId === enr.id}
                        onClick={() => void handleJoinClassroom(enr)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{t('joinSessionBtn')}</span>
                      </button>
                    )}
                  </div>

                  {canReview && verifiedReviewsEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingReview(null);
                        setRatingTeaching(5);
                        setRatingPunctuality(5);
                        setRatingMaterial(5);
                        setReviewComment('');
                        setReviewError('');
                        setReviewTarget(enr);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>{t('submitReviewTitle')}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          });
        })()}
      </div>

      {/* Verified Multi-Metric Reviews */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">{t('reviewsTitle')}</h2>
          <span className="text-xs text-slate-500">{t('reviewEligibilityNotice')}</span>
        </div>

        {!verifiedReviewsEnabled && (
          <FeatureDisabledNotice compact message={verifiedReviewsDisabledMsg} />
        )}

        {reviewSectionError && (
          <p className="text-xs text-red-600">{reviewSectionError}</p>
        )}

        {reviews.length === 0 ? (
          <p className="text-xs text-slate-500">{t('noVerifiedReviewsYetMsg')}</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {reviews.map((rev) => {
              const isOwnReview = Boolean(profile?.uid) && rev.student_id === profile?.uid;
              const canDeleteReview = isOwnReview || isSuperAdmin;
              const isConfirmingDelete = confirmDeleteReviewId === rev.id;
              return (
                <div key={rev.id} className="py-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span dir="auto" className="font-bold text-slate-900">{rev.student_name}</span>
                      {rev.updated_at && (
                        <span className="text-[11px] text-slate-400">({t('editedLabel')})</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-slate-600">
                      <span>
                        {t('teachingQuality')}: {rev.rating_teaching}/5
                      </span>
                      <span>
                        {t('punctuality')}: {rev.rating_punctuality}/5
                      </span>
                      <span>
                        {t('materialQuality')}: {rev.rating_material}/5
                      </span>
                      {(isOwnReview || canDeleteReview) && !isConfirmingDelete && (
                        <div className="inline-flex items-center gap-1 ms-1">
                          {isOwnReview && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(null);
                                setEditingReview(rev);
                                setRatingTeaching(rev.rating_teaching);
                                setRatingPunctuality(rev.rating_punctuality);
                                setRatingMaterial(rev.rating_material);
                                setReviewComment(rev.comment);
                                setReviewError('');
                              }}
                              title={t('editBtn')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-teal-700 hover:border-teal-300 text-[11px] font-sans font-semibold cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>{t('editBtn')}</span>
                            </button>
                          )}
                          {canDeleteReview && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteReviewId(rev.id)}
                              title={t('deleteReviewBtn')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-red-600 hover:border-red-300 text-[11px] font-sans font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{t('deleteBtn')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <p dir="auto" className="text-sm text-slate-700 break-words whitespace-pre-wrap">
                    {rev.comment}
                  </p>
                  {isConfirmingDelete && (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs">
                      <span className="text-red-800 font-semibold">{t('deleteReviewConfirm')}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deletingReviewId === rev.id}
                          onClick={() => void handleDeleteReview(rev.id)}
                          className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {deletingReviewId === rev.id ? '...' : t('deleteBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteReviewId(null)}
                          className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                        >
                          {t('cancelBtn')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Review Modal (Create or Edit) */}
      {(reviewTarget || editingReview) && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingReview ? t('editReviewTitle') : t('submitReviewTitle')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setReviewTarget(null);
                  setEditingReview(null);
                  setReviewError('');
                }}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitReview(e)} className="space-y-4">
              {(
                [
                  [t('teachingQuality'), ratingTeaching, setRatingTeaching],
                  [t('punctuality'), ratingPunctuality, setRatingPunctuality],
                  [t('materialQuality'), ratingMaterial, setRatingMaterial],
                ] as const
              ).map(([label, val, setter]) => (
                <div key={label} className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">{label}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setter(n)}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            n <= val ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <SafeTextarea
                ref={reviewCommentRef}
                required
                rows={3}
                value={reviewComment}
                onValueChange={setReviewComment}
                placeholder={t('reviewCommentPlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />

              {reviewError && <p className="text-xs text-red-600">{reviewError}</p>}

              <button
                type="submit"
                disabled={reviewSubmitting}
                className="w-full py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {reviewSubmitting
                  ? '...'
                  : editingReview
                  ? t('saveChangesBtn')
                  : t('submitReviewBtn')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Lightbox Modal */}
      {receiptPreview && (
        <div
          onClick={() => {
            setReceiptPreview(null);
            setReceiptDownloadError('');
          }}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-4 space-y-3 max-h-[92dvh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2">
              <span dir="auto" className="text-xs font-bold text-slate-800 truncate">
                {receiptPreview.title}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={downloadingReceiptKey === 'modal'}
                  onClick={async () => {
                    setReceiptDownloadError('');
                    setDownloadingReceiptKey('modal');
                    try {
                      await downloadAttachment(
                        receiptPreview.url,
                        `receipt_${receiptPreview.title}.jpg`
                      );
                    } catch (err) {
                      setReceiptDownloadError(
                        err instanceof Error && err.message
                          ? err.message
                          : t('downloadReceiptRetryError')
                      );
                    } finally {
                      setDownloadingReceiptKey((prev) => (prev === 'modal' ? null : prev));
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-60"
                >
                  {downloadingReceiptKey === 'modal' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {downloadingReceiptKey === 'modal'
                      ? t('downloadingBusyLabel')
                      : t('downloadFileBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReceiptPreview(null);
                    setReceiptDownloadError('');
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {receiptDownloadError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span dir="auto" className="break-words">{receiptDownloadError}</span>
              </div>
            )}
            <div className="overflow-auto flex items-center justify-center bg-slate-100 rounded-xl p-2">
              <ResolvedAttachmentImage
                src={receiptPreview.url}
                alt={receiptPreview.title}
                referrerPolicy="no-referrer"
                className="max-h-[75dvh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
      <CourseGroupFormModal
        open={groupModalOpen}
        provider={profile}
        editingGroup={editingGroup}
        myListings={myListings}
        courseGroups={courseGroups}
        academyTeachers={academyTeachers}
        maxGroupMembers={safeMaxGroupMembers}
        hasMoreDirectoryContacts={hasMoreDirectoryContacts}
        loadingMoreDirectoryContacts={loadingMoreDirectoryContacts}
        onLoadMoreDirectoryContacts={handleLoadMoreDirectoryContacts}
        candidates={candidateContacts}
        onClose={() => {
          setGroupModalOpen(false);
          setEditingGroup(null);
        }}
      />

      <MeetingRoomEditModal
        room={editingRoom}
        sender={profile}
        courseGroups={courseGroups}
        candidates={candidateContacts}
        hasMoreDirectoryContacts={hasMoreDirectoryContacts}
        loadingMoreDirectoryContacts={loadingMoreDirectoryContacts}
        onLoadMoreDirectoryContacts={handleLoadMoreDirectoryContacts}
        onClose={() => setEditingRoom(null)}
      />

      <StudentEvaluationModal
        open={Boolean(evalModalTarget)}
        onClose={() => {
          setEvalModalTarget(null);
          void onRefreshEvaluations?.();
        }}
        group={evalModalTarget?.group ?? null}
        studentId={evalModalTarget?.studentId ?? ''}
        studentName={evalModalTarget?.studentName ?? ''}
        viewerProfile={profile}
        evaluations={studentEvaluations}
      />

      <StudentProgressCardModal
        open={Boolean(progressCardTarget)}
        onClose={() => setProgressCardTarget(null)}
        studentId={progressCardTarget?.studentId || ''}
        studentName={progressCardTarget?.studentName || ''}
        courseTitle={progressCardTarget?.courseTitle}
        academyOrTeacherName={progressCardTarget?.academyOrTeacherName}
        enrollment={progressCardTarget?.enrollment ?? null}
        lessonLogs={progressCardTarget?.lessonLogs ?? []}
        groupEvaluations={progressCardTarget?.groupEvaluations ?? []}
      />

      <CourseGroupChatDrawer
        open={Boolean(activeChatGroup)}
        group={activeChatGroup}
        viewerProfile={profile}
        onClose={() => setChatGroupId(null)}
      />

      <StudentSupportModal
        open={Boolean(supportModalTarget)}
        onClose={() => setSupportModalTarget(null)}
        student={profile}
        academies={studentAcademyOptions}
        studentGroups={studentOwnGroups}
        tickets={studentSupportTickets}
        initialAcademyId={supportModalTarget?.academyId}
        initialGroupId={supportModalTarget?.groupId}
      />

      {!onPreviewInvite && (
        <GroupInvitePreviewModal
          open={Boolean(localPreviewInviteInput)}
          inviteCodeOrInput={localPreviewInviteInput}
          currentUser={profile}
          isAuthenticated={Boolean(firebaseUser)}
          existingCourseGroups={courseGroups}
          onClose={() => setLocalPreviewInviteInput(null)}
          onOpenAuth={onOpenAuth}
          onOpenChat={(chatId) => {
            setLocalPreviewInviteInput(null);
            onOpenChat?.(chatId);
          }}
          onGoToClassroom={() => setLocalPreviewInviteInput(null)}
        />
      )}
    </div>
  );
}
