import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  FileText,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { collection, doc, orderBy, query, where } from 'firebase/firestore';
import { onSnapshot } from '../lib/firestoreReadAudit';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { auth, db } from '../lib/firebase';
import {
  formatFirestoreUiError,
  handleFirestoreError,
  OperationType,
} from '../lib/firestoreErrors';
import { getUserFreeListingQuota } from '../lib/listingQuotas';
import { isAcademyTeacherChatThread } from '../lib/academyManagement';
import {
  AcknowledgedChatActivityMap,
  countUnreadChatsForUser,
  getUnreadIncomingMessageIds,
  isChatUnreadForUser,
} from '../lib/chatReadState';
import {
  filterActiveSubscriptions,
  isSubscriptionExpiredAt,
} from '../lib/userRecovery';
import {
  downloadAttachment,
  isImageAttachment,
  isImageFile,
  uploadAttachmentToStorage,
  uploadImageToStorage,
  uploadIntroVideoToStorage,
  uploadProfileAttachmentToStorage,
} from '../lib/storageUpload';
import { ActivityLogsPanel } from './ActivityLogsPanel';
import { EmailVerificationGate } from './EmailVerificationGate';
import { ResolvedAttachmentImage } from './ResolvedAttachmentImage';
import { ResolvedAttachmentVideo } from './ResolvedAttachmentVideo';
import { formatDateOnly, formatDateTime, toDate } from '../lib/utils';
import {
  formatCustomOfferError,
  formatPriceWithCurrency,
  isPresetCurrency,
  MAX_LISTING_PRICE_SANITY,
  normalizeCurrencyCode,
  PROVIDER_CURRENCY_OPTIONS,
  validateCustomPriceOffer,
} from '../lib/pricing';
import {
  CANONICAL_WEEKDAYS,
  formatScheduleDayLabel,
  normalizeScheduleDays,
} from '../lib/weekdays';
import {
  canUserSwitchStandardRole,
  getAvailableRoleChoices,
  parseTrustedCheckoutPostMessage,
  sanitizeStandardRoleSelection,
} from '../lib/securityValidation';
import {
  acceptChatOffer,
  addChildProfile,
  createEnrollmentFromBooking,
  deleteChatForParticipant,
  deleteChatMessage,
  deleteChatPermanently,
  deleteChildProfile,
  editChatMessage,
  fetchProviderPaymentInfo,
  fetchUserActivityLogs,
  fetchUserChildren,
  getSmartPaymentCode,
  lockChatAgreement,
  sendChatMessage,
  sendCustomPriceOffer,
  updateChildProfile,
  updateUserProfileFields,
  verifyAndActivateSmartSubscription,
} from '../services/silaData';
import {
  ActivityLog,
  ChatMessage,
  ChatThread,
  ChildProfile,
  ClassEnrollment,
  MeetingRoomDraftPrefill,
  ParentStudentLink,
  PaymentMethod,
  ProfileAttachment,
  SubscriptionRecord,
  SubscriptionSettings,
  UserGender,
  UserProfile,
  PlatformFeatureFlagsConfig,
  RemoteVariablesConfig,
  UserRole,
} from '../types/sila';
import {
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getFeatureDisabledMessage,
  getSafeRemoteNumber,
  isFeatureEnabled,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';
import { ParentLinkCodeGeneratorCard } from './ParentLinkCodeGeneratorCard';
import { ParentStudentMonitorPanel } from './ParentStudentMonitorPanel';
import { ProfileAttachmentsGallery } from './ProfileAttachmentsGallery';
import { flushFieldValue, SafeInput, SafeTextarea } from './SafeTextField';

export type WorkspaceTab = 'chats' | 'subscription' | 'profile';

interface WorkspaceViewProps {
  chats: ChatThread[];
  chatsError?: string;
  selectedChatId: string | null;
  acknowledgedChatActivityMs?: AcknowledgedChatActivityMap;
  onMarkChatRead?: (chat: ChatThread, unreadMessageIds?: string[]) => void;
  onSelectChat: (chatId: string | null) => void;
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  studentEnrollments?: ClassEnrollment[];
  studentLinkedParents?: ParentStudentLink[];
  parentLinkedStudents?: ParentStudentLink[];
  linkedStudentEnrollments?: ClassEnrollment[];
  subscriptionSettings: SubscriptionSettings;
  featureFlags?: PlatformFeatureFlagsConfig;
  remoteVariables?: RemoteVariablesConfig;
  rolloutContext?: {
    uid?: string | null;
    deviceId?: string | null;
  };
  onOpenAuth: () => void;
  onGoToClassroom: () => void;
  onGoToMarketplace?: () => void;
  onOpenProviderProfile: (providerId: string) => void;
  onSendMeetingLink?: (draft: MeetingRoomDraftPrefill) => void;
  onOpenSettings?: () => void;
}

export function WorkspaceView({
  chats,
  chatsError = '',
  selectedChatId,
  acknowledgedChatActivityMs,
  onMarkChatRead,
  onSelectChat,
  activeTab,
  onTabChange,
  studentEnrollments = [],
  studentLinkedParents = [],
  parentLinkedStudents = [],
  linkedStudentEnrollments = [],
  subscriptionSettings,
  featureFlags,
  remoteVariables,
  rolloutContext,
  onOpenAuth,
  onGoToClassroom,
  onGoToMarketplace,
  onOpenProviderProfile,
  onSendMeetingLink,
  onOpenSettings,
}: WorkspaceViewProps) {
  const { lang, dir, t } = useLanguage();
  const {
    firebaseUser,
    profile,
    privateInfo,
    profileSyncError,
    authReady,
    authVerificationChecked,
    isEmailVerified,
    retryProfileSync,
    effectiveRole,
    setPerspectiveRole,
    commitAccountRole,
    profileSetupStatus,
    skipProfileOnboarding,
    isSuperAdmin,
    signOut,
  } = useAuth();

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const chatPanelRef = useRef<HTMLElement>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [fetchedChat, setFetchedChat] = useState<ChatThread | null>(null);
  const [activeProviderPaymentInfo, setActiveProviderPaymentInfo] = useState<string>('');
  const [msgText, setMsgText] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [agreedPrice, setAgreedPrice] = useState('');
  const [agreedCurrency, setAgreedCurrency] = useState('EGP');
  const [useCustomOfferCurrency, setUseCustomOfferCurrency] = useState(false);
  const [agreedSessions, setAgreedSessions] = useState('4');
  const [offerNote, setOfferNote] = useState('');
  const [customOfferOpen, setCustomOfferOpen] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatUploadProgress, setChatUploadProgress] = useState<number | null>(null);
  const [chatError, setChatError] = useState('');
  const [downloadingMsgId, setDownloadingMsgId] = useState<string | null>(null);
  const [downloadingIntroVideo, setDownloadingIntroVideo] = useState(false);
  const [downloadingPreview, setDownloadingPreview] = useState(false);
  const [previewDownloadError, setPreviewDownloadError] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);
  const [confirmDeleteChatId, setConfirmDeleteChatId] = useState<string | null>(null);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);

  // Smart Receipt-Free Subscription & In-App Checkout state
  const [planType, setPlanType] = useState<'per_listing' | 'annual'>('per_listing');
  const [checkoutStep, setCheckoutStep] = useState<'plans' | 'checkout'>('plans');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    subscriptionSettings.allowed_payment_methods[0] || 'vodafone_cash'
  );
  const [payerIdentifier, setPayerIdentifier] = useState('');
  const [txReference, setTxReference] = useState('');
  const [paidAmount, setPaidAmount] = useState(String(subscriptionSettings.monthly_price));
  const [subSubmitting, setSubSubmitting] = useState(false);
  const [subMsg, setSubMsg] = useState('');
  const [subErr, setSubErr] = useState('');
  const [mySubscriptions, setMySubscriptions] = useState<SubscriptionRecord[]>([]);

  // Profile, Children, Academy & Logs state
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url || '');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarUploadProgress, setAvatarUploadProgress] = useState<number | null>(null);
  const [avatarError, setAvatarError] = useState('');
  const [gender, setGender] = useState<UserGender>(profile?.gender || 'prefer_not_to_say');
  const [country, setCountry] = useState(profile?.country || '');
  const [city, setCity] = useState(profile?.city || '');
  const [timezone, setTimezone] = useState(profile?.timezone || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [experiences, setExperiences] = useState(profile?.experiences || '');
  const [certificates, setCertificates] = useState(profile?.certificates || '');
  const [certificatesAttachments, setCertificatesAttachments] = useState<ProfileAttachment[]>(
    profile?.certificates_attachments || []
  );
  const [certUploading, setCertUploading] = useState(false);
  const [certUploadProgress, setCertUploadProgress] = useState<number | null>(null);
  const [certError, setCertError] = useState('');
  const [academyLicenses, setAcademyLicenses] = useState(profile?.academy_licenses || '');
  const [academyLicensesAttachments, setAcademyLicensesAttachments] = useState<ProfileAttachment[]>(
    profile?.academy_licenses_attachments || []
  );
  const [licenseUploading, setLicenseUploading] = useState(false);
  const [licenseUploadProgress, setLicenseUploadProgress] = useState<number | null>(null);
  const [licenseError, setLicenseError] = useState('');
  const [introVideo, setIntroVideo] = useState<ProfileAttachment | null>(
    profile?.intro_video || null
  );
  const [introVideoUploading, setIntroVideoUploading] = useState(false);
  const [introVideoProgress, setIntroVideoProgress] = useState<number | null>(null);
  const [introVideoError, setIntroVideoError] = useState('');
  const [workingDays, setWorkingDays] = useState<string[]>(() =>
    normalizeScheduleDays(profile?.working_days)
  );
  const [workingHours, setWorkingHours] = useState(profile?.working_hours || '');
  const [academyBranches, setAcademyBranches] = useState<string[]>(profile?.academy_branches || []);
  const [academyStaff, setAcademyStaff] = useState<string[]>(profile?.academy_staff || []);
  const [newBranch, setNewBranch] = useState('');
  const [newStaff, setNewStaff] = useState('');
  const [childrenList, setChildrenList] = useState<ChildProfile[]>([]);
  const [childName, setChildName] = useState('');
  const [childAge, setChildAge] = useState('10');
  const [childGrade, setChildGrade] = useState('');
  const [childGoals, setChildGoals] = useState('');
  const [childAdding, setChildAdding] = useState(false);
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [editChildName, setEditChildName] = useState('');
  const [editChildAge, setEditChildAge] = useState('10');
  const [editChildGrade, setEditChildGrade] = useState('');
  const [childUpdating, setChildUpdating] = useState(false);
  const [branchAdding, setBranchAdding] = useState(false);
  const [editingBranchIdx, setEditingBranchIdx] = useState<number | null>(null);
  const [editBranchText, setEditBranchText] = useState('');
  const [branchBusy, setBranchBusy] = useState(false);
  const [staffAdding, setStaffAdding] = useState(false);
  const [editingStaffIdx, setEditingStaffIdx] = useState<number | null>(null);
  const [editStaffText, setEditStaffText] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [activityLogsLoading, setActivityLogsLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [skippingProfile, setSkippingProfile] = useState(false);
  const [selectedProfileRole, setSelectedProfileRole] = useState<UserRole>(
    profile?.role || 'student'
  );
  const [roleSwitchBusy, setRoleSwitchBusy] = useState(false);
  const [roleSwitchError, setRoleSwitchError] = useState('');
  const [profileNotice, setProfileNotice] = useState('');
  const [profileError, setProfileError] = useState('');
  const [childError, setChildError] = useState('');
  const [branchStaffError, setBranchStaffError] = useState('');
  const [showExtraProviderFields, setShowExtraProviderFields] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Input refs for SafeInput/SafeTextarea IME-safe flushing
  const msgTextRef = useRef<HTMLInputElement>(null);
  const agreedPriceRef = useRef<HTMLInputElement>(null);
  const agreedCurrencyRef = useRef<HTMLInputElement>(null);
  const agreedSessionsRef = useRef<HTMLInputElement>(null);
  const offerNoteRef = useRef<HTMLInputElement>(null);
  const payerIdentifierRef = useRef<HTMLInputElement>(null);
  const txReferenceRef = useRef<HTMLInputElement>(null);
  const paidAmountRef = useRef<HTMLInputElement>(null);
  const avatarUrlRef = useRef<HTMLInputElement>(null);
  const fullNameRef = useRef<HTMLInputElement>(null);
  const countryRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const timezoneRef = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);
  const experiencesRef = useRef<HTMLTextAreaElement>(null);
  const certificatesRef = useRef<HTMLTextAreaElement>(null);
  const academyLicensesRef = useRef<HTMLTextAreaElement>(null);
  const workingHoursRef = useRef<HTMLInputElement>(null);
  const childNameRef = useRef<HTMLInputElement>(null);
  const childAgeRef = useRef<HTMLInputElement>(null);
  const childGradeRef = useRef<HTMLInputElement>(null);
  const newBranchRef = useRef<HTMLInputElement>(null);
  const newStaffRef = useRef<HTMLInputElement>(null);
  const editingMsgRef = useRef<HTMLTextAreaElement>(null);
  const editChildNameRef = useRef<HTMLInputElement>(null);
  const editChildAgeRef = useRef<HTMLInputElement>(null);
  const editChildGradeRef = useRef<HTMLInputElement>(null);
  const editBranchRef = useRef<HTMLInputElement>(null);
  const editStaffRef = useRef<HTMLInputElement>(null);

  const prevProfileRef = useRef<UserProfile | null>(null);
  useEffect(() => {
    const prev = prevProfileRef.current;
    if (profile) {
      const uidChanged = !prev || prev.uid !== profile.uid;
      if (uidChanged || (prev.full_name !== profile.full_name && document.activeElement !== fullNameRef.current)) {
        setFullName(profile.full_name);
      }
      if (uidChanged || ((prev.avatar_url || '') !== (profile.avatar_url || '') && document.activeElement !== avatarUrlRef.current)) {
        setAvatarUrl(profile.avatar_url || '');
      }
      if (uidChanged || (prev.gender || 'prefer_not_to_say') !== (profile.gender || 'prefer_not_to_say')) {
        setGender(profile.gender || 'prefer_not_to_say');
      }
      if (uidChanged || (prev.country !== profile.country && document.activeElement !== countryRef.current)) {
        setCountry(profile.country);
      }
      if (uidChanged || (prev.city !== profile.city && document.activeElement !== cityRef.current)) {
        setCity(profile.city);
      }
      if (uidChanged || (prev.timezone !== profile.timezone && document.activeElement !== timezoneRef.current)) {
        setTimezone(profile.timezone);
      }
      if (uidChanged || ((prev.bio || '') !== (profile.bio || '') && document.activeElement !== bioRef.current)) {
        setBio(profile.bio || '');
      }
      if (uidChanged || ((prev.experiences || '') !== (profile.experiences || '') && document.activeElement !== experiencesRef.current)) {
        setExperiences(profile.experiences || '');
      }
      if (uidChanged || ((prev.certificates || '') !== (profile.certificates || '') && document.activeElement !== certificatesRef.current)) {
        setCertificates(profile.certificates || '');
      }
      if (
        uidChanged ||
        JSON.stringify(prev.certificates_attachments || []) !==
          JSON.stringify(profile.certificates_attachments || [])
      ) {
        setCertificatesAttachments(profile.certificates_attachments || []);
      }
      if (uidChanged || ((prev.academy_licenses || '') !== (profile.academy_licenses || '') && document.activeElement !== academyLicensesRef.current)) {
        setAcademyLicenses(profile.academy_licenses || '');
      }
      if (
        uidChanged ||
        JSON.stringify(prev.academy_licenses_attachments || []) !==
          JSON.stringify(profile.academy_licenses_attachments || [])
      ) {
        setAcademyLicensesAttachments(profile.academy_licenses_attachments || []);
      }
      if (
        uidChanged ||
        JSON.stringify(prev.intro_video || null) !== JSON.stringify(profile.intro_video || null)
      ) {
        setIntroVideo(profile.intro_video || null);
      }
      if (uidChanged || JSON.stringify(prev.working_days || []) !== JSON.stringify(profile.working_days || [])) {
        setWorkingDays(normalizeScheduleDays(profile.working_days));
      }
      if (uidChanged || ((prev.working_hours || '') !== (profile.working_hours || '') && document.activeElement !== workingHoursRef.current)) {
        setWorkingHours(profile.working_hours || '');
      }
      if (
        uidChanged ||
        JSON.stringify(prev.academy_branches || []) !== JSON.stringify(profile.academy_branches || [])
      ) {
        setAcademyBranches(profile.academy_branches || []);
      }
      if (
        uidChanged ||
        JSON.stringify(prev.academy_staff || []) !== JSON.stringify(profile.academy_staff || [])
      ) {
        setAcademyStaff(profile.academy_staff || []);
      }
    }
    prevProfileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    setSelectedProfileRole(profile?.role || 'student');
  }, [profile?.role]);

  const prevAuthUidRef = useRef<string | null>(firebaseUser?.uid ?? null);
  useEffect(() => {
    const nextUid = firebaseUser?.uid ?? null;
    if (prevAuthUidRef.current === nextUid) return;
    prevAuthUidRef.current = nextUid;
    setMessages([]);
    setFetchedChat(null);
    setActiveProviderPaymentInfo('');
    setMsgText('');
    setReceiptFile(null);
    setFilePreviewUrl(null);
    setChatError('');
    setPayerIdentifier('');
    setTxReference('');
    setSubMsg('');
    setSubErr('');
    setChildrenList([]);
    setActivityLogs([]);
    setProfileNotice('');
    setProfileError('');
    setRoleSwitchError('');
    setChildError('');
    setBranchStaffError('');
    setAcademyBranches([]);
    setAcademyStaff([]);
  }, [firebaseUser?.uid]);

  // Direct doc listener for selectedChatId so newly started chats appear immediately
  useEffect(() => {
    if (!firebaseUser || !isEmailVerified || !selectedChatId) {
      setFetchedChat(null);
      return;
    }
    if (chats.some((c) => c.id === selectedChatId)) {
      setFetchedChat(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'chats', selectedChatId),
      (snap) => {
        if (!snap.exists()) {
          setFetchedChat(null);
          return;
        }
        const data = snap.data();
        const studentHidden = Boolean(data.student_hidden);
        const providerHidden = Boolean(data.provider_hidden);
        if (
          !isSuperAdmin &&
          ((String(data.student_id || '') === firebaseUser.uid && studentHidden) ||
            (String(data.provider_id || '') === firebaseUser.uid && providerHidden))
        ) {
          setFetchedChat(null);
          return;
        }
        setFetchedChat({
          id: snap.id,
          listing_id: String(data.listing_id || ''),
          listing_title: String(data.listing_title || ''),
          student_id: String(data.student_id || ''),
          student_name: String(data.student_name || ''),
          provider_id: String(data.provider_id || ''),
          provider_name: String(data.provider_name || ''),
          agreement_status: (data.agreement_status || 'negotiating') as ChatThread['agreement_status'],
          agreed_price: Number(data.agreed_price ?? 0),
          agreed_currency: data.agreed_currency ? String(data.agreed_currency) : 'EGP',
          agreed_sessions_count: Number(data.agreed_sessions_count ?? 1),
          last_message: String(data.last_message || ''),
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
          student_hidden: studentHidden,
          provider_hidden: providerHidden,
          student_cleared_at: data.student_cleared_at ? toDate(data.student_cleared_at) : undefined,
          provider_cleared_at: data.provider_cleared_at ? toDate(data.provider_cleared_at) : undefined,
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        });
      },
      (err) => {
        console.warn('Direct chat lookup skipped:', err);
      }
    );
    return () => unsub();
  }, [firebaseUser, isEmailVerified, selectedChatId, chats, isSuperAdmin]);

  const activeChat = selectedChatId
    ? chats.find((c) => c.id === selectedChatId) ||
      (fetchedChat?.id === selectedChatId ? fetchedChat : null)
    : null;
  const activeChatId = activeChat?.id ?? null;

  const prevChatSnapshotRef = useRef<{
    id: string;
    price: number;
    currency: string;
    sessions: number;
  } | null>(null);
  useEffect(() => {
    if (!activeChat) {
      prevChatSnapshotRef.current = null;
      return;
    }
    const prev = prevChatSnapshotRef.current;
    const chatChanged = !prev || prev.id !== activeChat.id;
    const incomingCurrency = normalizeCurrencyCode(activeChat.agreed_currency) || 'EGP';
    if (chatChanged) {
      setOfferNote('');
      setCustomOfferOpen(false);
    }
    if (chatChanged || (prev.price !== activeChat.agreed_price && document.activeElement !== agreedPriceRef.current)) {
      setAgreedPrice(String(activeChat.agreed_price));
    }
    if (
      chatChanged ||
      (prev.currency !== incomingCurrency && document.activeElement !== agreedCurrencyRef.current)
    ) {
      setAgreedCurrency(incomingCurrency);
      setUseCustomOfferCurrency(!isPresetCurrency(incomingCurrency));
    }
    if (
      chatChanged ||
      (prev.sessions !== activeChat.agreed_sessions_count && document.activeElement !== agreedSessionsRef.current)
    ) {
      setAgreedSessions(String(activeChat.agreed_sessions_count));
    }
    prevChatSnapshotRef.current = {
      id: activeChat.id,
      price: activeChat.agreed_price,
      currency: incomingCurrency,
      sessions: activeChat.agreed_sessions_count,
    };
  }, [activeChat]);

  // Load provider payment info for the active chat
  useEffect(() => {
    if (!activeChat?.provider_id) {
      setActiveProviderPaymentInfo('');
      return;
    }
    let cancelled = false;
    void fetchProviderPaymentInfo(activeChat.provider_id).then((val) => {
      if (!cancelled) setActiveProviderPaymentInfo(val);
    });
    return () => {
      cancelled = true;
    };
  }, [activeChat?.provider_id]);

  // Listen to messages in active chat
  useEffect(() => {
    if (!firebaseUser || !isEmailVerified || !activeChatId) {
      setMessages([]);
      return;
    }
    const q = query(collection(db, 'chats', activeChatId, 'messages'), orderBy('created_at', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(
          snap.docs.map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              sender_id: String(data.sender_id),
              sender_name: String(data.sender_name),
              content: String(data.content),
              attachment_url: data.attachment_url ? String(data.attachment_url) : undefined,
              attachment_name: data.attachment_name ? String(data.attachment_name) : undefined,
              attachment_type: data.attachment_type ? String(data.attachment_type) : undefined,
              message_type: data.message_type,
              offer_price:
                data.offer_price !== undefined && data.offer_price !== null
                  ? Number(data.offer_price)
                  : undefined,
              offer_currency: data.offer_currency ? String(data.offer_currency) : undefined,
              offer_sessions_count:
                data.offer_sessions_count !== undefined && data.offer_sessions_count !== null
                  ? Number(data.offer_sessions_count)
                  : undefined,
              is_read: data.is_read !== undefined ? Boolean(data.is_read) : undefined,
              read_at: data.read_at ? toDate(data.read_at) : undefined,
              created_at: toDate(data.created_at),
              updated_at: data.updated_at ? toDate(data.updated_at) : undefined,
            };
          })
        );
      },
      (err) => {
        console.error('Messages listener error:', err);
        setChatError(formatFirestoreUiError(err, lang));
      }
    );
    return () => unsub();
  }, [firebaseUser?.uid, isEmailVerified, activeChatId, lang]);

  // Reset transient message/chat edit & delete confirmations and errors when switching chats
  useEffect(() => {
    setChatError('');
    setEditingMsgId(null);
    setEditingMsgText('');
    setConfirmDeleteMsgId(null);
    setConfirmDeleteChatId(null);
  }, [activeChatId]);

  // Auto-scroll messages container only when switching chats or receiving new messages
  const prevMsgScrollRef = useRef<{ chatId: string | null; count: number }>({
    chatId: null,
    count: 0,
  });
  useEffect(() => {
    const el = messagesContainerRef.current;
    const chatId = activeChat?.id ?? null;
    const prev = prevMsgScrollRef.current;
    const chatChanged = prev.chatId !== chatId;
    const countIncreased = messages.length > prev.count;
    prevMsgScrollRef.current = { chatId, count: messages.length };
    if (!el || (!chatChanged && !countIncreased)) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, activeChat?.id]);

  // On mobile, bring selected conversation panel into view when navigating from Marketplace/Notifications
  useEffect(() => {
    if (
      activeTab === 'chats' &&
      selectedChatId &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1024
    ) {
      chatPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [selectedChatId, activeTab]);

  const durationPolicy = subscriptionSettings.paid_listing_duration_unit || 'both';

  useEffect(() => {
    if (durationPolicy === 'monthly' && planType !== 'per_listing') {
      setPlanType('per_listing');
    } else if (durationPolicy === 'annual' && planType !== 'annual') {
      setPlanType('annual');
    }
  }, [durationPolicy, planType]);

  useEffect(() => {
    const nextPrice =
      planType === 'annual'
        ? subscriptionSettings.annual_price
        : subscriptionSettings.monthly_price;
    setPaidAmount(String(nextPrice));
  }, [planType, subscriptionSettings.monthly_price, subscriptionSettings.annual_price]);

  useEffect(() => {
    if (!subscriptionSettings.allowed_payment_methods.includes(paymentMethod)) {
      setPaymentMethod(subscriptionSettings.allowed_payment_methods[0] || 'vodafone_cash');
    }
  }, [subscriptionSettings.allowed_payment_methods, paymentMethod]);

  useEffect(() => {
    if (!payerIdentifier && (privateInfo?.phone || profile?.username)) {
      setPayerIdentifier(privateInfo?.phone || (profile?.username ? `@${profile.username}` : ''));
    }
  }, [privateInfo?.phone, profile?.username, payerIdentifier]);

  // Listen to current user's subscription history (only when Subscription tab is active)
  useEffect(() => {
    if (!firebaseUser || !isEmailVerified || activeTab !== 'subscription') {
      setMySubscriptions([]);
      return;
    }
    const q = query(collection(db, 'subscriptions'), where('user_id', '==', firebaseUser.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => {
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
            verification_mode: data.verification_mode || undefined,
            start_date: data.start_date ? toDate(data.start_date) : undefined,
            end_date: data.end_date ? toDate(data.end_date) : undefined,
            is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
            deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
            deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
            delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
            pre_delete_status: data.pre_delete_status || undefined,
            created_at: toDate(data.created_at),
            updated_at: toDate(data.updated_at),
          } as SubscriptionRecord;
        });
        items.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
        setMySubscriptions(filterActiveSubscriptions(items));
        setSubErr('');
      },
      (err) => {
        console.error('Subscriptions listener error:', err);
        setSubErr(formatFirestoreUiError(err, lang));
      }
    );
    return () => unsub();
  }, [firebaseUser, isEmailVerified, lang]);

  const refreshActivityLogs = () => {
    if (!profile) return;
    setActivityLogsLoading(true);
    void fetchUserActivityLogs(profile.uid, 200)
      .then((items) => setActivityLogs(items))
      .catch(console.error)
      .finally(() => setActivityLogsLoading(false));
  };

  // Fetch children & activity logs when viewing profile tab
  useEffect(() => {
    if (!firebaseUser || !isEmailVerified || !profile || activeTab !== 'profile') return;
    setActivityLogsLoading(true);
    void fetchUserActivityLogs(profile.uid, 200)
      .then((items) => setActivityLogs(items))
      .catch(console.error)
      .finally(() => setActivityLogsLoading(false));
    if (effectiveRole === 'parent') {
      void fetchUserChildren(profile.uid).then(setChildrenList).catch(console.error);
    }
  }, [firebaseUser, isEmailVerified, profile, activeTab, effectiveRole]);

  useEffect(() => {
    if (!receiptFile || !isImageFile(receiptFile)) {
      setFilePreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(receiptFile);
    setFilePreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [receiptFile]);

  useEffect(() => {
    if (
      !firebaseUser ||
      !profile ||
      checkoutStep !== 'checkout' ||
      subscriptionSettings.collection_mode !== 'link'
    ) {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      const parsed = parseTrustedCheckoutPostMessage({
        data: event.data,
        eventOrigin: event.origin,
        configuredCheckoutUrl: subscriptionSettings.collection_payment_url,
      });
      if (!parsed.trustedOrigin) return;
      if (parsed.reference) {
        setTxReference(parsed.reference);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    firebaseUser,
    profile,
    checkoutStep,
    subscriptionSettings.collection_mode,
    subscriptionSettings.collection_payment_url,
  ]);

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          {activeTab === 'profile' ? (
            <User className="w-8 h-8 text-teal-700 mx-auto" />
          ) : (
            <Lock className="w-8 h-8 text-teal-700 mx-auto" />
          )}
          <h2 className="text-xl font-bold text-slate-900">
            {activeTab === 'profile' ? t('bottomTabProfile') : t('navWorkspace')}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">{t('authTitle')}</p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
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
              <h2 className="text-xl font-bold text-slate-900">
                {activeTab === 'profile' ? t('bottomTabProfile') : t('navWorkspace')}
              </h2>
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
              <h2 className="text-lg font-bold text-slate-900">
                {activeTab === 'profile' ? t('bottomTabProfile') : t('navWorkspace')}
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                {t('preparingProfileLabel')}
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const safeFlags = featureFlags ?? DEFAULT_FEATURE_FLAGS_CONFIG;
  const safeVars = remoteVariables ?? DEFAULT_REMOTE_VARIABLES_CONFIG;
  const effectiveRolloutCtx = rolloutContext ?? { uid: firebaseUser.uid };
  const chatsEnabled = isFeatureEnabled(safeFlags, 'workspace_chats', effectiveRolloutCtx);
  const meetingRoomsEnabled = isFeatureEnabled(
    safeFlags,
    'classroom_meeting_rooms',
    effectiveRolloutCtx
  );
  const chatsDisabledMsg = getFeatureDisabledMessage(safeFlags, 'workspace_chats', lang);
  const meetingRoomsDisabledMsg = getFeatureDisabledMessage(
    safeFlags,
    'classroom_meeting_rooms',
    lang
  );
  const safeMaxAttachmentMb = getSafeRemoteNumber(
    safeVars.max_attachment_mb,
    REMOTE_LIMIT_BOUNDS.max_attachment_mb.fallback,
    REMOTE_LIMIT_BOUNDS.max_attachment_mb.min,
    REMOTE_LIMIT_BOUNDS.max_attachment_mb.max
  );

  const handleSendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (chatBusy || !activeChat) return;
    if (!chatsEnabled) {
      setChatError(chatsDisabledMsg);
      return;
    }
    if (receiptFile && receiptFile.size > safeMaxAttachmentMb * 1024 * 1024) {
      setChatError(t('fileExceedsMaxMb', { maxMb: safeMaxAttachmentMb }));
      return;
    }
    const committedMsg = flushFieldValue(msgTextRef, msgText).trim();
    if (!committedMsg && !receiptFile) return;
    setChatError('');
    setChatBusy(true);
    setChatUploadProgress(receiptFile ? 0 : null);
    try {
      const recipientId =
        activeChat.student_id === profile.uid ? activeChat.provider_id : activeChat.student_id;
      let attachmentUrl: string | undefined;
      let attachmentName: string | undefined;
      let attachmentType: string | undefined;
      if (receiptFile) {
        const uploaded = await uploadAttachmentToStorage('chat_files', profile.uid, receiptFile, {
          allowedUserId: recipientId,
          onProgress: (pct) => setChatUploadProgress(pct),
        });
        attachmentUrl = uploaded.url;
        attachmentName = uploaded.name;
        attachmentType = uploaded.contentType;
      }
      await sendChatMessage({
        chatId: activeChat.id,
        sender: profile,
        content: committedMsg,
        message_type: attachmentUrl ? 'receipt' : 'text',
        attachment_url: attachmentUrl,
        attachment_name: attachmentName,
        attachment_type: attachmentType,
        recipientId,
        listingTitle: activeChat.listing_title,
        senderRoleInChat:
          activeChat.student_id === profile.uid
            ? 'student'
            : activeChat.provider_id === profile.uid
            ? 'provider'
            : undefined,
      });
      setMsgText('');
      setReceiptFile(null);
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setChatBusy(false);
      setChatUploadProgress(null);
    }
  };

  const myClearedAt = activeChat
    ? activeChat.student_id === profile.uid
      ? activeChat.student_cleared_at
      : activeChat.provider_id === profile.uid
      ? activeChat.provider_cleared_at
      : undefined
    : undefined;

  const visibleMessages = myClearedAt
    ? messages.filter((m) => m.created_at.getTime() > myClearedAt.getTime())
    : messages;

  // Immediately mark an opened conversation & any incoming unread messages read while visible
  useEffect(() => {
    if (!activeChat || activeTab !== 'chats' || !onMarkChatRead) return;
    const isParticipant =
      activeChat.student_id === profile.uid || activeChat.provider_id === profile.uid;
    if (!isParticipant) return;

    const markVisibleChatRead = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const unreadMsgIds = getUnreadIncomingMessageIds(messages, profile.uid, myClearedAt);
      if (
        isChatUnreadForUser(activeChat, profile.uid, acknowledgedChatActivityMs) ||
        unreadMsgIds.length > 0
      ) {
        onMarkChatRead(activeChat, unreadMsgIds);
      }
    };

    markVisibleChatRead();
    document.addEventListener('visibilitychange', markVisibleChatRead);
    return () => document.removeEventListener('visibilitychange', markVisibleChatRead);
  }, [
    activeChat,
    activeTab,
    messages,
    myClearedAt,
    profile.uid,
    acknowledgedChatActivityMs,
    onMarkChatRead,
  ]);

  const handleSaveMsgEdit = async (m: ChatMessage, idx: number) => {
    if (!activeChat || savingMsgId) return;
    const committed = flushFieldValue(editingMsgRef, editingMsgText).trim();
    if (!committed && !m.attachment_url) return;
    setChatError('');
    setSavingMsgId(m.id);
    try {
      await editChatMessage({
        chatId: activeChat.id,
        messageId: m.id,
        content: committed,
        hasAttachment: Boolean(m.attachment_url),
        isLatestMessage: idx === visibleMessages.length - 1,
      });
      setEditingMsgId(null);
      setEditingMsgText('');
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setSavingMsgId(null);
    }
  };

  const handleDeleteMsg = async (messageId: string) => {
    if (!activeChat || deletingMsgId) return;
    setChatError('');
    setDeletingMsgId(messageId);
    try {
      await deleteChatMessage({ chatId: activeChat.id, messageId });
      setConfirmDeleteMsgId(null);
      if (editingMsgId === messageId) {
        setEditingMsgId(null);
        setEditingMsgText('');
      }
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setDeletingMsgId(null);
    }
  };

  const handleDeleteActiveChat = async (chatId: string) => {
    if (deletingChatId || !activeChat) return;
    setChatError('');
    setDeletingChatId(chatId);
    try {
      const isParticipant =
        activeChat.student_id === profile.uid || activeChat.provider_id === profile.uid;
      if (isParticipant) {
        await deleteChatForParticipant(chatId, profile.uid);
      } else if (isSuperAdmin) {
        await deleteChatPermanently(chatId);
      }
      setConfirmDeleteChatId(null);
      setFetchedChat(null);
      onSelectChat(null);
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setDeletingChatId(null);
    }
  };

  const handleLockTerms = async () => {
    if (chatBusy || !activeChat) return;
    if (!chatsEnabled) {
      setChatError(chatsDisabledMsg);
      return;
    }
    if (activeChat.provider_id !== profile.uid) {
      setChatError(t('onlyProviderCanOfferHint'));
      return;
    }
    const rawPrice = flushFieldValue(agreedPriceRef, agreedPrice).trim();
    const rawCurrency = useCustomOfferCurrency
      ? flushFieldValue(agreedCurrencyRef, agreedCurrency).trim().toUpperCase()
      : normalizeCurrencyCode(agreedCurrency);
    const rawSessions = flushFieldValue(agreedSessionsRef, agreedSessions).trim();
    const check = validateCustomPriceOffer({
      actorUid: profile.uid,
      providerId: activeChat.provider_id,
      rawPrice,
      rawCurrency,
      rawSessionsCount: rawSessions,
    });
    if (!check.valid) {
      setChatError(formatCustomOfferError(check, lang));
      return;
    }
    setChatError('');
    setChatBusy(true);
    try {
      await lockChatAgreement({
        chatId: activeChat.id,
        agreed_price: check.price,
        agreed_currency: check.currency,
        agreed_sessions_count: check.sessionsCount,
        sender: profile,
        senderRoleInChat: 'provider',
        recipientId: activeChat.student_id,
        listingTitle: activeChat.listing_title,
      });
      setCustomOfferOpen(false);
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setChatBusy(false);
    }
  };

  const handleSendCustomOffer = async () => {
    if (chatBusy || !activeChat) return;
    if (!chatsEnabled) {
      setChatError(chatsDisabledMsg);
      return;
    }
    const rawPrice = flushFieldValue(agreedPriceRef, agreedPrice).trim();
    const rawCurrency = useCustomOfferCurrency
      ? flushFieldValue(agreedCurrencyRef, agreedCurrency).trim().toUpperCase()
      : normalizeCurrencyCode(agreedCurrency);
    const rawSessions = flushFieldValue(agreedSessionsRef, agreedSessions).trim();
    const rawNote = flushFieldValue(offerNoteRef, offerNote).trim();
    const check = validateCustomPriceOffer({
      actorUid: profile.uid,
      providerId: activeChat.provider_id,
      rawPrice,
      rawCurrency,
      rawSessionsCount: rawSessions,
    });
    if (!check.valid) {
      setChatError(formatCustomOfferError(check, lang));
      return;
    }
    setChatError('');
    setChatBusy(true);
    try {
      await sendCustomPriceOffer({
        chat: activeChat,
        provider: profile,
        agreed_price: check.price,
        agreed_currency: check.currency,
        agreed_sessions_count: check.sessionsCount,
        note: rawNote,
      });
      setOfferNote('');
      setCustomOfferOpen(false);
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setChatBusy(false);
    }
  };

  const handleAcceptOffer = async () => {
    if (chatBusy || !activeChat) return;
    if (!chatsEnabled) {
      setChatError(chatsDisabledMsg);
      return;
    }
    setChatError('');
    setChatBusy(true);
    try {
      await acceptChatOffer({ chat: activeChat, student: profile });
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setChatBusy(false);
    }
  };

  const handleEnrollFromChat = async () => {
    if (chatBusy || !activeChat) return;
    const receiptMsg = [...visibleMessages].reverse().find((m) => m.attachment_url);
    if (!receiptMsg?.attachment_url) {
      setChatError(t('attachReceiptFirstErr'));
      return;
    }
    setChatError('');
    setChatBusy(true);
    try {
      await createEnrollmentFromBooking({
        listing_id: activeChat.listing_id,
        listing_title: activeChat.listing_title,
        student: profile,
        provider_id: activeChat.provider_id,
        provider_name: activeChat.provider_name,
        scheduled_time: new Date(Date.now() + 8 * 60 * 1000),
        duration_minutes: 60,
        payment_receipt_url: receiptMsg.attachment_url,
        package_total_sessions: activeChat.agreed_sessions_count || 1,
        chatId: activeChat.id,
      });
      onGoToClassroom();
    } catch (err) {
      setChatError(formatFirestoreUiError(err, lang));
    } finally {
      setChatBusy(false);
    }
  };

  const handleSubscriptionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subSubmitting) return;
    const committedPayer = flushFieldValue(payerIdentifierRef, payerIdentifier).trim();
    const committedTxRef = flushFieldValue(txReferenceRef, txReference).trim();
    const committedPaidAmount = flushFieldValue(paidAmountRef, paidAmount).trim();
    setPayerIdentifier(committedPayer);
    setTxReference(committedTxRef);
    setPaidAmount(committedPaidAmount);
    setSubMsg('');
    setSubErr('');
    setSubSubmitting(true);
    try {
      const resolvedChannel =
        subscriptionSettings.allowed_payment_methods[0] || paymentMethod || 'vodafone_cash';
      const result = await verifyAndActivateSmartSubscription({
        user: profile,
        plan_type: planType,
        payment_method: resolvedChannel,
        payer_identifier: committedPayer,
        transaction_reference: committedTxRef,
        paid_amount: Number(committedPaidAmount),
        settings: subscriptionSettings,
      });
      setTxReference('');
      setSubMsg(result.autoActivated ? t('subInstantSuccess') : t('subPendingReviewSuccess'));
      if (result.autoActivated) {
        setCheckoutStep('plans');
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const isTechnical =
        !rawMsg ||
        rawMsg.trim().startsWith('{') ||
        /firestore|firebase|permission|users\//i.test(rawMsg);
      setSubErr(
        isTechnical ? formatFirestoreUiError(err, lang) || t('subVerificationFailedErr') : rawMsg
      );
    } finally {
      setSubSubmitting(false);
    }
  };

  const ensureAuthenticatedProfileOwner = (): boolean => {
    const currentUid = auth.currentUser?.uid;
    return Boolean(
      authReady &&
        authVerificationChecked &&
        currentUid &&
        profile?.uid &&
        currentUid === profile.uid
    );
  };

  const handleAvatarUpload = async (file: File | null) => {
    if (!file || avatarUploading) return;
    setAvatarError('');
    if (!ensureAuthenticatedProfileOwner()) {
      setAvatarError(t('fsErrSignInRequired'));
      return;
    }
    setAvatarUploading(true);
    setAvatarUploadProgress(0);
    try {
      const url = await uploadImageToStorage('avatars', profile.uid, file, (pct) =>
        setAvatarUploadProgress(pct)
      );
      setAvatarUrl(url);
    } catch (err) {
      setAvatarError(formatFirestoreUiError(err, lang) || t('avatarUploadFailedErr'));
    } finally {
      setAvatarUploading(false);
      setAvatarUploadProgress(null);
    }
  };

  const handleProfileDocsUpload = async (
    kind: 'certificates' | 'licenses',
    files: FileList | null
  ) => {
    if (!files || files.length === 0) return;
    const isCert = kind === 'certificates';
    const current = isCert ? certificatesAttachments : academyLicensesAttachments;
    const setBusy = isCert ? setCertUploading : setLicenseUploading;
    const setProgress = isCert ? setCertUploadProgress : setLicenseUploadProgress;
    const setErr = isCert ? setCertError : setLicenseError;
    const setList = isCert ? setCertificatesAttachments : setAcademyLicensesAttachments;

    setErr('');
    if (!ensureAuthenticatedProfileOwner()) {
      setErr(t('fsErrSignInRequired'));
      return;
    }
    if (current.length >= 10) {
      setErr(t('maxAttachmentsReached'));
      return;
    }

    const availableSlots = 10 - current.length;
    const selectedFiles = Array.from(files).slice(0, availableSlots);
    const hadOverflow = files.length > availableSlots;

    setBusy(true);
    setProgress(0);
    try {
      const usedChars = current.reduce(
        (acc, item) => acc + item.url.length + item.name.length + item.content_type.length,
        0
      );
      let remainingChars = Math.max(0, 610000 - usedChars);
      const uploadedItems: ProfileAttachment[] = [];
      for (let idx = 0; idx < selectedFiles.length; idx += 1) {
        const file = selectedFiles[idx];
        const remainingItemsCount = Math.max(1, selectedFiles.length - idx);
        const perImageBudget = Math.max(
          42000,
          Math.min(110000, Math.floor(remainingChars / remainingItemsCount))
        );
        const uploaded = await uploadProfileAttachmentToStorage(profile.uid, file, {
          maxFallbackDataUrlChars: perImageBudget,
          onProgress: (pct) => {
            const overall = Math.round(((idx + pct / 100) / selectedFiles.length) * 100);
            setProgress(overall);
          },
        });
        if (uploaded.url.startsWith('data:')) {
          remainingChars = Math.max(0, remainingChars - uploaded.url.length - uploaded.name.length - 40);
        }
        uploadedItems.push({
          url: uploaded.url,
          name: uploaded.name,
          content_type: uploaded.contentType,
        });
      }
      const nextList = [...current, ...uploadedItems].slice(0, 10);
      setList(nextList);
      if (hadOverflow) {
        setErr(t('maxAttachmentsReached'));
      }
    } catch (err) {
      setErr(formatFirestoreUiError(err, lang));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleRemoveProfileDoc = (
    kind: 'certificates' | 'licenses',
    index: number
  ) => {
    const isCert = kind === 'certificates';
    const current = isCert ? certificatesAttachments : academyLicensesAttachments;
    const setErr = isCert ? setCertError : setLicenseError;
    const setList = isCert ? setCertificatesAttachments : setAcademyLicensesAttachments;

    setErr('');
    setList(current.filter((_, idx) => idx !== index));
  };

  const handleIntroVideoUpload = async (file: File | null) => {
    if (!file || introVideoUploading) return;
    setIntroVideoError('');
    if (!ensureAuthenticatedProfileOwner()) {
      setIntroVideoError(t('fsErrSignInRequired'));
      return;
    }
    setIntroVideoUploading(true);
    setIntroVideoProgress(0);
    try {
      const uploaded = await uploadIntroVideoToStorage(profile.uid, file, (pct) =>
        setIntroVideoProgress(pct)
      );
      const nextVideo: ProfileAttachment = {
        url: uploaded.url,
        name: uploaded.name,
        content_type: uploaded.contentType,
      };
      setIntroVideo(nextVideo);
    } catch (err) {
      setIntroVideoError(formatFirestoreUiError(err, lang));
    } finally {
      setIntroVideoUploading(false);
      setIntroVideoProgress(null);
    }
  };

  const handleRemoveIntroVideo = () => {
    if (introVideoUploading) return;
    setIntroVideoError('');
    setIntroVideo(null);
  };

  const toggleWorkingDay = (dayKey: string) => {
    setWorkingDays((prev) => {
      const normalized = normalizeScheduleDays(prev);
      return normalized.includes(dayKey)
        ? normalized.filter((d) => d !== dayKey)
        : [...normalized, dayKey];
    });
  };

  const canAccessSuperAdminPreview = Boolean(
    isSuperAdmin && isEmailVerified && profile.role === 'super_admin'
  );

  const actualSavedRole: UserRole = canAccessSuperAdminPreview
    ? 'super_admin'
    : sanitizeStandardRoleSelection(profile.role, 'student');
  const isPreviewingRole = effectiveRole !== actualSavedRole;

  // Role Preview strictly mutates local UI state and never sends writes to Firestore.
  const handlePreviewRoleSwitch = (nextRole: UserRole) => {
    if (nextRole === 'super_admin' && !canAccessSuperAdminPreview) return;
    setRoleSwitchError('');
    void setPerspectiveRole(nextRole);
  };

  // Explicit Account Role switcher persists role changes to Firestore after verifying auth ownership.
  const handleAccountRoleChange = async (nextRole: UserRole) => {
    if (roleSwitchBusy) return;
    if (canAccessSuperAdminPreview) {
      handlePreviewRoleSwitch(nextRole);
      return;
    }
    if (nextRole === 'super_admin') return;
    if (!ensureAuthenticatedProfileOwner()) {
      setRoleSwitchError(t('fsErrSignInRequired'));
      return;
    }
    if (!isEmailVerified) {
      setRoleSwitchError(t('fsErrEmailVerifyRequired'));
      return;
    }
    const prevRole = selectedProfileRole;
    setSelectedProfileRole(nextRole);
    setRoleSwitchError('');
    setRoleSwitchBusy(true);
    try {
      await commitAccountRole(nextRole);
    } catch (err) {
      setSelectedProfileRole(prevRole);
      setRoleSwitchError(formatFirestoreUiError(err, lang));
    } finally {
      setRoleSwitchBusy(false);
    }
  };

  const handleSkipOnboarding = async () => {
    if (skippingProfile || profileSaving) return;
    setProfileError('');
    setProfileNotice('');
    if (!ensureAuthenticatedProfileOwner()) {
      setProfileError(t('fsErrSignInRequired'));
      return;
    }
    setSkippingProfile(true);
    try {
      await skipProfileOnboarding();
      onGoToMarketplace?.();
    } catch (err) {
      setProfileError(formatFirestoreUiError(err, lang));
    } finally {
      setSkippingProfile(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaving) return;
    setProfileNotice('');
    setProfileError('');
    if (!ensureAuthenticatedProfileOwner()) {
      setProfileError(t('fsErrSignInRequired'));
      return;
    }
    const committedFullName = flushFieldValue(fullNameRef, fullName).trim();
    const committedAvatarUrl = flushFieldValue(avatarUrlRef, avatarUrl).trim();
    const committedCountry = flushFieldValue(countryRef, country).trim();
    const committedCity = flushFieldValue(cityRef, city).trim();
    const committedTimezone = flushFieldValue(timezoneRef, timezone).trim();
    const committedBio = flushFieldValue(bioRef, bio).trim();
    const committedExperiences = flushFieldValue(experiencesRef, experiences).trim();
    const committedCertificates = flushFieldValue(certificatesRef, certificates).trim();
    const committedLicenses = flushFieldValue(academyLicensesRef, academyLicenses).trim();
    const committedWorkingHours = flushFieldValue(workingHoursRef, workingHours).trim();

    if (committedFullName.length > 0 && Array.from(committedFullName).length < 2) {
      setProfileNotice('');
      setProfileError(t('fullNameMinLengthErr'));
      return;
    }

    const safeFullName =
      committedFullName.length >= 2
        ? committedFullName
        : profile.full_name && Array.from(profile.full_name.trim()).length >= 2
        ? profile.full_name.trim()
        : t('defaultDisplayUserName');

    const safeActualRole = sanitizeStandardRoleSelection(profile.role, 'student');
    const safeStandardRole = sanitizeStandardRoleSelection(
      selectedProfileRole,
      safeActualRole
    );

    setProfileSaving(true);
    try {
      await updateUserProfileFields(profile.uid, {
        ...(!canAccessSuperAdminPreview && safeStandardRole !== safeActualRole
          ? { role: safeStandardRole }
          : {}),
        full_name: safeFullName,
        avatar_url: committedAvatarUrl,
        gender,
        country: committedCountry,
        city: committedCity,
        timezone: committedTimezone,
        bio: committedBio,
        experiences: committedExperiences,
        certificates: committedCertificates,
        certificates_attachments: certificatesAttachments,
        academy_licenses: committedLicenses,
        academy_licenses_attachments: academyLicensesAttachments,
        intro_video: introVideo,
        working_days: normalizeScheduleDays(workingDays),
        working_hours: committedWorkingHours,
        academy_branches: academyBranches,
        academy_staff: academyStaff,
        profile_setup_status: 'completed',
        ...(profile.disclaimer_accepted
          ? {}
          : { disclaimer_accepted: true, terms_accepted: true, privacy_accepted: true }),
      });
      setFullName(safeFullName);
      setProfileNotice(t('profileSavedMsg'));
    } catch (err) {
      setProfileError(formatFirestoreUiError(err, lang));
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleAddChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (childAdding) return;
    setChildError('');
    if (!ensureAuthenticatedProfileOwner()) {
      setChildError(t('fsErrSignInRequired'));
      return;
    }
    const committedName = flushFieldValue(childNameRef, childName).trim();
    const committedAge = flushFieldValue(childAgeRef, childAge).trim();
    const committedGrade = flushFieldValue(childGradeRef, childGrade).trim();
    if (!committedName) return;
    setChildAdding(true);
    try {
      await addChildProfile({
        parentId: profile.uid,
        full_name: committedName,
        age: Number(committedAge) || 10,
        grade_level: committedGrade || t('defaultChildGrade'),
        learning_goals: childGoals,
      });
      setChildName('');
      setChildGrade('');
      setChildGoals('');
      setChildrenList(await fetchUserChildren(profile.uid));
    } catch (err) {
      setChildError(formatFirestoreUiError(err, lang));
    } finally {
      setChildAdding(false);
    }
  };

  const handleSaveChildEdit = async (ch: ChildProfile) => {
    if (childUpdating) return;
    setChildError('');
    if (!ensureAuthenticatedProfileOwner()) {
      setChildError(t('fsErrSignInRequired'));
      return;
    }
    const committedName = flushFieldValue(editChildNameRef, editChildName).trim();
    const committedAge = flushFieldValue(editChildAgeRef, editChildAge).trim();
    const committedGrade = flushFieldValue(editChildGradeRef, editChildGrade).trim();
    if (committedName.length < 2) return;
    setChildUpdating(true);
    try {
      await updateChildProfile({
        parentId: profile.uid,
        childId: ch.id,
        full_name: committedName,
        age: Number(committedAge) || ch.age || 10,
        grade_level: committedGrade || ch.grade_level,
        learning_goals: ch.learning_goals,
      });
      setEditingChildId(null);
      setChildrenList(await fetchUserChildren(profile.uid));
    } catch (err) {
      setChildError(formatFirestoreUiError(err, lang));
    } finally {
      setChildUpdating(false);
    }
  };

  const handleDeleteChild = async (childId: string) => {
    setChildError('');
    if (!ensureAuthenticatedProfileOwner()) {
      setChildError(t('fsErrSignInRequired'));
      return;
    }
    try {
      await deleteChildProfile(profile.uid, childId);
      setChildrenList(await fetchUserChildren(profile.uid));
    } catch (err) {
      setChildError(formatFirestoreUiError(err, lang));
    }
  };

  // Academy branches & staff edits stay in local state until explicit Save Profile submit.
  const handleAddBranch = () => {
    if (branchAdding) return;
    setBranchStaffError('');
    const committedBranch = flushFieldValue(newBranchRef, newBranch).trim();
    if (!committedBranch) return;
    setAcademyBranches((prev) => [...prev, committedBranch].slice(0, 10));
    setNewBranch('');
  };

  const handleSaveBranchEdit = (idx: number) => {
    if (branchBusy) return;
    setBranchStaffError('');
    const committed = flushFieldValue(editBranchRef, editBranchText).trim();
    if (!committed) return;
    setAcademyBranches((prev) => prev.map((item, i) => (i === idx ? committed : item)));
    setEditingBranchIdx(null);
    setEditBranchText('');
  };

  const handleDeleteBranch = (idx: number) => {
    if (branchBusy) return;
    setBranchStaffError('');
    setAcademyBranches((prev) => prev.filter((_, i) => i !== idx));
    if (editingBranchIdx === idx) {
      setEditingBranchIdx(null);
    }
  };

  const handleAddStaff = () => {
    if (staffAdding) return;
    setBranchStaffError('');
    const committedStaff = flushFieldValue(newStaffRef, newStaff).trim();
    if (!committedStaff) return;
    setAcademyStaff((prev) => [...prev, committedStaff].slice(0, 20));
    setNewStaff('');
  };

  const handleSaveStaffEdit = (idx: number) => {
    if (staffBusy) return;
    setBranchStaffError('');
    const committed = flushFieldValue(editStaffRef, editStaffText).trim();
    if (!committed) return;
    setAcademyStaff((prev) => prev.map((item, i) => (i === idx ? committed : item)));
    setEditingStaffIdx(null);
    setEditStaffText('');
  };

  const handleDeleteStaff = (idx: number) => {
    if (staffBusy) return;
    setBranchStaffError('');
    setAcademyStaff((prev) => prev.filter((_, i) => i !== idx));
    if (editingStaffIdx === idx) {
      setEditingStaffIdx(null);
    }
  };

  const roleChoices = getAvailableRoleChoices({
    isSuperAdmin: canAccessSuperAdminPreview,
    profileRole: profile.role,
    isEmailVerified,
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 w-full min-w-0">
      {/* Workspace Toolbar: Tabs + Instant Role Perspective Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
        <div className="flex flex-wrap lg:inline-flex w-full lg:w-fit p-1 bg-slate-100 rounded-lg text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => onTabChange('chats')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md cursor-pointer transition-colors ${
              activeTab === 'chats' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('chatsTitle')}</span>
          </button>
          {(effectiveRole === 'instructor' ||
            effectiveRole === 'academy' ||
            isSuperAdmin ||
            activeTab === 'subscription' ||
            profile.subscription_status !== 'none' ||
            (profile.listing_credits ?? 0) > 0) && (
            <button
              type="button"
              onClick={() => onTabChange('subscription')}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md cursor-pointer transition-colors ${
                activeTab === 'subscription' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('subTitle')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onTabChange('profile')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md cursor-pointer transition-colors ${
              activeTab === 'profile' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('profileTitle')}</span>
          </button>
          {onOpenSettings && (
            <button
              type="button"
              data-testid="workspace-settings-tab-btn"
              onClick={onOpenSettings}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md cursor-pointer transition-colors text-slate-600 hover:text-slate-900"
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('bottomTabSettings')}</span>
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 min-w-0">
          <span className="text-xs font-medium text-slate-500 shrink-0">
            {t('roleSwitcherLabel')}:
          </span>
          <div className="flex flex-wrap w-full sm:w-fit p-1 bg-slate-100 rounded-lg text-xs font-medium gap-1">
            {roleChoices.map((r) => {
              const isCurrent = effectiveRole === r;
              return (
                <button
                  key={r}
                  type="button"
                  data-testid={`role-preview-btn-${r}`}
                  onClick={() => handlePreviewRoleSwitch(r)}
                  className={`flex-1 sm:flex-initial px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap text-center cursor-pointer ${
                    isCurrent
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t(`role_${r}`)}
                </button>
              );
            })}
          </div>
          {isPreviewingRole && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              <span>{t('rolePreviewOnlyHint')}</span>
              <button
                type="button"
                onClick={() => handlePreviewRoleSwitch(actualSavedRole)}
                className="font-bold text-teal-800 hover:underline cursor-pointer"
              >
                {t('exitRolePreviewBtn')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: Contextual Negotiation Chat & Receipt Upload */}
      {activeTab === 'chats' && (
        <div className="space-y-4 min-w-0">
          {!chatsEnabled && (
            <FeatureDisabledNotice compact message={chatsDisabledMsg} />
          )}
          {chatsError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span className="break-words">{chatsError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-w-0">
            <aside className="lg:col-span-4 min-w-0 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden max-h-[560px] overflow-y-auto">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2 sticky top-0 bg-white z-10">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm font-bold text-slate-900">{t('chatsTitle')}</h2>
                  {(() => {
                    const sidebarUnread = countUnreadChatsForUser(
                      chats,
                      profile.uid,
                      acknowledgedChatActivityMs
                    );
                    if (sidebarUnread <= 0) return null;
                    return (
                      <span className="px-1.5 py-0.5 rounded bg-teal-700 text-white text-[10px] font-bold tabular-nums">
                        {sidebarUnread}
                      </span>
                    );
                  })()}
                </div>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  {chats.length}
                </span>
              </div>
              {chats.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 leading-relaxed">{t('noChats')}</p>
              ) : (
                chats.map((c) => {
                  const isSelected = activeChat?.id === c.id;
                  const isParticipantInThread =
                    c.student_id === profile.uid || c.provider_id === profile.uid;
                  const isUnread =
                    !isSelected &&
                    isChatUnreadForUser(c, profile.uid, acknowledgedChatActivityMs);
                  const otherName =
                    c.student_id === profile.uid
                      ? c.provider_name
                      : c.provider_id === profile.uid
                      ? c.student_name
                      : `${c.student_name} ↔ ${c.provider_name}`;
                  const cClearedAt =
                    c.student_id === profile.uid
                      ? c.student_cleared_at
                      : c.provider_id === profile.uid
                      ? c.provider_cleared_at
                      : undefined;
                  const showSnippet =
                    !cClearedAt || c.updated_at.getTime() > cClearedAt.getTime();
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        if (isParticipantInThread && onMarkChatRead) {
                          onMarkChatRead(c);
                        }
                        onSelectChat(c.id);
                      }}
                      className={`w-full text-start p-4 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-teal-50/70 border-s-2 border-teal-700'
                          : isUnread
                          ? 'bg-teal-50/35 hover:bg-teal-50/60'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {isUnread && (
                            <span
                              aria-label={t('unreadChatAria')}
                              className="w-2 h-2 rounded-full bg-teal-600 shrink-0"
                            />
                          )}
                          <p dir="auto" className="text-sm font-bold text-slate-900 truncate">{otherName}</p>
                          {isUnread && (
                            <span className="px-1.5 py-0.5 rounded bg-teal-700 text-white text-[10px] font-bold shrink-0">
                              {t('newBadgeLabel')}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                          {formatDateTime(c.updated_at, lang)}
                        </span>
                      </div>
                      <p dir="auto" className="text-xs font-medium text-teal-800 mt-0.5 truncate">
                        {c.listing_title}
                      </p>
                      {showSnippet && (
                        <p
                          dir="auto"
                          className={`text-xs mt-1 truncate ${
                            isUnread ? 'font-semibold text-slate-900' : 'text-slate-600'
                          }`}
                        >
                          {c.last_message}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </aside>

            <section
              ref={chatPanelRef}
              className="lg:col-span-8 min-w-0 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[460px] sm:min-h-[520px]"
            >
              {!activeChat ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5">
                  <MessageSquare className="w-8 h-8 text-teal-700/70" />
                  <p className="text-sm font-medium text-slate-600 max-w-sm leading-relaxed">
                    {chats.length > 0 ? t('selectConversationPrompt') : t('noChats')}
                  </p>
                </div>
              ) : (() => {
                const isParticipant =
                  activeChat.student_id === profile.uid || activeChat.provider_id === profile.uid;
                const otherPartyId =
                  activeChat.student_id === profile.uid
                    ? activeChat.provider_id
                    : activeChat.student_id;
                const otherPartyName =
                  activeChat.student_id === profile.uid
                    ? activeChat.provider_name
                    : activeChat.student_name;
                const isAcademyTeacherChat = isAcademyTeacherChatThread(
                  activeChat.listing_id
                );

                return (
                  <>
                    <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 dir="auto" className="text-base font-bold text-slate-900 break-words">
                              {activeChat.listing_title}
                            </h3>
                            {isAcademyTeacherChat && (
                              <span className="px-2 py-0.5 rounded-md bg-teal-100 text-teal-900 text-[11px] font-bold">
                                {t('academyTeacherChatBadge')}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                            {isParticipant ? (
                              <>
                                <span>{t('privateChatWithLabel')}</span>
                                <button
                                  type="button"
                                  dir="auto"
                                  onClick={() => onOpenProviderProfile(otherPartyId)}
                                  className="font-semibold text-teal-800 hover:underline cursor-pointer"
                                >
                                  {otherPartyName}
                                </button>
                              </>
                            ) : (
                              <span dir="auto">
                                {activeChat.student_name} ↔ {activeChat.provider_name}
                              </span>
                            )}
                            {!isAcademyTeacherChat && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-teal-800">
                                  {activeChat.agreement_status === 'negotiating'
                                    ? t('statusNegotiating')
                                    : activeChat.agreement_status === 'agreed'
                                    ? t('statusAgreed')
                                    : t('statusEnrolled')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {isParticipant && onSendMeetingLink && (
                            <button
                              type="button"
                              disabled={!meetingRoomsEnabled}
                              title={!meetingRoomsEnabled ? meetingRoomsDisabledMsg : undefined}
                              onClick={() => {
                                if (!meetingRoomsEnabled) {
                                  setChatError(meetingRoomsDisabledMsg);
                                  return;
                                }
                                onSendMeetingLink({
                                  targetType: 'individual',
                                  recipientIds: [otherPartyId],
                                  recipientNames: [otherPartyName],
                                  title: activeChat.listing_title,
                                });
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Video className="w-3.5 h-3.5" />
                              <span>{t('sendMeetingShortcutBtn')}</span>
                            </button>
                          )}

                          {isParticipant &&
                            !isAcademyTeacherChat &&
                            activeChat.agreement_status !== 'enrolled' && (
                            <>
                              {activeChat.provider_id === profile.uid && (
                                <button
                                  type="button"
                                  disabled={chatBusy || !chatsEnabled}
                                  title={!chatsEnabled ? chatsDisabledMsg : undefined}
                                  onClick={() => setCustomOfferOpen((prev) => !prev)}
                                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                                    customOfferOpen
                                      ? 'bg-teal-700 text-white border-teal-700'
                                      : 'border-teal-700 text-teal-800 hover:bg-teal-50'
                                  }`}
                                >
                                  {t('sendCustomOfferBtn')}
                                </button>
                              )}
                              {activeChat.student_id === profile.uid &&
                                activeChat.agreement_status === 'negotiating' && (
                                  <button
                                    type="button"
                                    disabled={chatBusy || !chatsEnabled}
                                    onClick={() => void handleAcceptOffer()}
                                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-700 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 cursor-pointer whitespace-nowrap disabled:opacity-50"
                                  >
                                    {t('acceptOfferBtn')}
                                  </button>
                                )}
                              {activeChat.student_id === profile.uid && (
                                <button
                                  type="button"
                                  disabled={chatBusy}
                                  onClick={() => void handleEnrollFromChat()}
                                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  {t('enrollFromChatBtn')}
                                </button>
                              )}
                            </>
                          )}

                          {(isParticipant || isSuperAdmin) && (
                            <button
                              type="button"
                              disabled={deletingChatId === activeChat.id}
                              onClick={() =>
                                setConfirmDeleteChatId((prev) =>
                                  prev === activeChat.id ? null : activeChat.id
                                )
                              }
                              title={t('deleteChatBtn')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer whitespace-nowrap disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t('deleteChatBtn')}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setFetchedChat(null);
                              onSelectChat(null);
                            }}
                            title={t('closeBtn')}
                            aria-label={t('closeBtn')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>{t('closeBtn')}</span>
                          </button>
                        </div>
                      </div>

                      {!isAcademyTeacherChat && (
                        <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200/80 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-teal-950 font-mono-tabular">
                                {formatPriceWithCurrency(
                                  activeChat.agreed_price,
                                  activeChat.agreed_currency || 'EGP'
                                )}
                              </span>
                              <span aria-hidden="true" className="text-teal-700">·</span>
                              <span className="font-semibold text-teal-900 tabular-nums">
                                {activeChat.agreed_sessions_count} {t('agreedSessionsLabel')}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-white border border-teal-200 text-[11px] font-bold text-teal-900">
                                {activeChat.agreement_status === 'negotiating'
                                  ? t('negotiatingBadge')
                                  : activeChat.agreement_status === 'agreed'
                                  ? t('offerAcceptedBadge')
                                  : t('enrolledBadge')}
                              </span>
                            </div>
                            <span className="text-[11px] text-teal-900 font-medium">
                              {activeChat.student_id === profile.uid
                                ? `${t('onlyProviderCanOfferHint')} · ${t('directPaymentBadge')}`
                                : t('directPaymentBadge')}
                            </span>
                          </div>

                          {customOfferOpen &&
                            activeChat.provider_id === profile.uid &&
                            activeChat.agreement_status !== 'enrolled' && (
                              <div className="pt-2.5 border-t border-teal-200/80 space-y-2.5">
                                <p className="text-xs font-bold text-teal-950">
                                  {t('customOfferTitle')}
                                </p>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                      {t('agreedPriceLabel')}
                                    </label>
                                    <SafeInput
                                      ref={agreedPriceRef}
                                      type="number"
                                      step="any"
                                      min={0}
                                      max={MAX_LISTING_PRICE_SANITY}
                                      value={agreedPrice}
                                      onValueChange={setAgreedPrice}
                                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg font-mono-tabular"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                      {t('currencyLabel')}
                                    </label>
                                    <select
                                      aria-label={t('currencyLabel')}
                                      value={
                                        useCustomOfferCurrency
                                          ? 'CUSTOM'
                                          : normalizeCurrencyCode(agreedCurrency) || 'EGP'
                                      }
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (val === 'CUSTOM') {
                                          setUseCustomOfferCurrency(true);
                                          if (isPresetCurrency(agreedCurrency)) setAgreedCurrency('');
                                        } else {
                                          setUseCustomOfferCurrency(false);
                                          setAgreedCurrency(val);
                                        }
                                      }}
                                      className="w-full px-2 py-1.5 text-xs border border-slate-200 bg-white rounded-lg font-medium"
                                    >
                                      {PROVIDER_CURRENCY_OPTIONS.map((opt) => (
                                        <option key={opt.code} value={opt.code}>
                                          {opt.code}
                                        </option>
                                      ))}
                                      <option value="CUSTOM">{t('customCurrencyOption')}</option>
                                    </select>
                                    {useCustomOfferCurrency && (
                                      <SafeInput
                                        ref={agreedCurrencyRef}
                                        type="text"
                                        maxLength={12}
                                        value={agreedCurrency}
                                        onValueChange={(v) => setAgreedCurrency(v.toUpperCase())}
                                        placeholder={t('customCurrencyCodePlaceholder')}
                                        className="w-full mt-1 px-2 py-1 text-[11px] border border-slate-200 bg-white rounded-lg uppercase font-mono-tabular"
                                      />
                                    )}
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                      {t('agreedSessionsLabel')}
                                    </label>
                                    <SafeInput
                                      ref={agreedSessionsRef}
                                      type="number"
                                      min={1}
                                      max={200}
                                      value={agreedSessions}
                                      onValueChange={setAgreedSessions}
                                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg font-mono-tabular"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                      {t('offerNoteLabel')}
                                    </label>
                                    <SafeInput
                                      ref={offerNoteRef}
                                      type="text"
                                      value={offerNote}
                                      onValueChange={setOfferNote}
                                      placeholder={t('customOfferNotePlaceholder')}
                                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg"
                                    />
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={chatBusy}
                                    onClick={() => void handleSendCustomOffer()}
                                    className="px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {t('sendCustomOfferBtn')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={chatBusy}
                                    onClick={() => void handleLockTerms()}
                                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {t('proposeTermsBtn')}
                                  </button>
                                </div>
                              </div>
                            )}
                        </div>
                      )}

                      {confirmDeleteChatId === activeChat.id && (
                        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-bold text-red-900">{t('deleteChatConfirmTitle')}</p>
                            <p className="text-red-700">{t('deleteChatConfirmDesc')}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={deletingChatId === activeChat.id}
                              onClick={() => void handleDeleteActiveChat(activeChat.id)}
                              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {deletingChatId === activeChat.id ? '...' : t('deleteChatConfirmBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteChatId(null)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                            >
                              {t('cancelBtn')}
                            </button>
                          </div>
                        </div>
                      )}

                      {!isParticipant && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          {t('adminChatReadOnlyNotice')}
                        </div>
                      )}

                      {isAcademyTeacherChat && (
                        <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-200 text-xs text-teal-950 flex items-start gap-2">
                          <Building2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                          <span>{t('academyTeacherChatHint')}</span>
                        </div>
                      )}

                      {!isAcademyTeacherChat && activeProviderPaymentInfo && (
                        <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-200 text-xs text-teal-950 flex items-start gap-2">
                          <CreditCard className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="font-bold">{t('paymentMethodsHeading')}: </span>
                            <span dir="auto" className="break-words">{activeProviderPaymentInfo}</span>
                          </div>
                        </div>
                      )}

                      {chatError && (
                        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span dir="auto" className="break-words">{chatError}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setChatError('')}
                            aria-label={t('closeBtn')}
                            className="p-0.5 text-red-500 hover:text-red-800 cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div
                      ref={messagesContainerRef}
                      className="flex-1 p-5 space-y-3 overflow-y-auto max-h-96 bg-slate-50/50"
                    >
                      {visibleMessages.length === 0 ? (
                        <div className="h-full min-h-[160px] flex items-center justify-center text-xs text-slate-500 text-center">
                          {t('privateChatOpenedNotice')}
                        </div>
                      ) : (
                        visibleMessages.map((m, idx) => {
                          const isMine = m.sender_id === profile.uid;
                          const canEditMsg = isMine;
                          const canDeleteMsg = isMine || (!isParticipant && isSuperAdmin);
                          const isEditingThis = editingMsgId === m.id;
                          const isConfirmingDeleteThis = confirmDeleteMsgId === m.id;
                          return (
                            <div
                              key={m.id}
                              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[88%] sm:max-w-md rounded-xl px-4 py-2.5 text-sm border break-words ${
                                  isMine
                                    ? 'bg-teal-700 text-white border-teal-700'
                                    : 'bg-white text-slate-800 border-slate-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-3 mb-1">
                                  <p dir="auto" className="text-[11px] opacity-80 font-medium">
                                    {m.sender_name} · {formatDateTime(m.created_at, lang)}
                                    {m.updated_at ? ` · (${t('editedLabel')})` : ''}
                                  </p>
                                  {(canEditMsg || canDeleteMsg) && !isEditingThis && !isConfirmingDeleteThis && (
                                    <div className="inline-flex items-center gap-1 shrink-0">
                                      {canEditMsg && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConfirmDeleteMsgId(null);
                                            setEditingMsgId(m.id);
                                            setEditingMsgText(m.content);
                                          }}
                                          title={t('editBtn')}
                                          aria-label={t('editBtn')}
                                          className={`p-1 rounded transition-colors cursor-pointer ${
                                            isMine
                                              ? 'text-white/80 hover:text-white hover:bg-white/15'
                                              : 'text-slate-400 hover:text-teal-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                      )}
                                      {canDeleteMsg && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingMsgId(null);
                                            setConfirmDeleteMsgId(m.id);
                                          }}
                                          title={t('deleteBtn')}
                                          aria-label={t('deleteBtn')}
                                          className={`p-1 rounded transition-colors cursor-pointer ${
                                            isMine
                                              ? 'text-white/80 hover:text-red-100 hover:bg-red-500/30'
                                              : 'text-slate-400 hover:text-red-600 hover:bg-red-50'
                                          }`}
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {isEditingThis ? (
                                  <div className="space-y-2 mt-1">
                                    <SafeTextarea
                                      ref={editingMsgRef}
                                      rows={2}
                                      value={editingMsgText}
                                      onValueChange={setEditingMsgText}
                                      className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-teal-700"
                                    />
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingMsgId(null);
                                          setEditingMsgText('');
                                        }}
                                        className="px-2.5 py-1 rounded-md text-xs font-semibold bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                                      >
                                        {t('cancelBtn')}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={savingMsgId === m.id}
                                        onClick={() => void handleSaveMsgEdit(m, idx)}
                                        className="px-2.5 py-1 rounded-md text-xs font-semibold bg-white text-teal-900 hover:bg-teal-50 cursor-pointer disabled:opacity-50"
                                      >
                                        {savingMsgId === m.id ? '...' : t('saveEditBtn')}
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="space-y-1.5">
                                    {m.message_type === 'proposal' && m.offer_price !== undefined && (
                                      <div
                                        className={`p-2.5 rounded-lg border text-xs space-y-0.5 ${
                                          isMine
                                            ? 'bg-teal-800/70 border-white/25 text-white'
                                            : 'bg-teal-50 border-teal-200 text-teal-950'
                                        }`}
                                      >
                                        <p className="font-bold text-[11px] uppercase tracking-wide opacity-90">
                                          {t('providerCustomOfferBadge')}
                                        </p>
                                        <p className="text-sm font-extrabold font-mono-tabular">
                                          {formatPriceWithCurrency(
                                            m.offer_price,
                                            m.offer_currency || 'EGP'
                                          )}
                                          {m.offer_sessions_count
                                            ? ` · ${m.offer_sessions_count} ${t('agreedSessionsLabel')}`
                                            : ''}
                                        </p>
                                        <p className="text-[11px] opacity-85">
                                          {t('directPaymentBadge')}
                                        </p>
                                      </div>
                                    )}
                                    {m.content && (
                                      <p dir="auto" className="leading-relaxed break-words whitespace-pre-wrap">
                                        {m.content}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {isConfirmingDeleteThis && (
                                  <div
                                    className={`mt-2 p-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs ${
                                      isMine
                                        ? 'bg-teal-900/60 border-white/25 text-white'
                                        : 'bg-red-50 border-red-200 text-red-900'
                                    }`}
                                  >
                                    <span className="font-semibold">{t('deleteMessageConfirm')}</span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={deletingMsgId === m.id}
                                        onClick={() => void handleDeleteMsg(m.id)}
                                        className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                                      >
                                        {deletingMsgId === m.id ? '...' : t('deleteBtn')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteMsgId(null)}
                                        className="px-2 py-0.5 rounded bg-white text-slate-800 hover:bg-slate-100 font-semibold cursor-pointer"
                                      >
                                        {t('cancelBtn')}
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {m.attachment_url &&
                                  (isImageAttachment(
                                    m.attachment_url,
                                    m.attachment_type,
                                    m.attachment_name
                                  ) ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPreviewAttachment({
                                          url: m.attachment_url!,
                                          name: m.attachment_name || 'attachment.jpg',
                                        })
                                      }
                                      className="block mt-2 text-start cursor-pointer group"
                                    >
                                      <ResolvedAttachmentImage
                                        src={m.attachment_url}
                                        alt={m.attachment_name || t('attachmentAlt')}
                                        referrerPolicy="no-referrer"
                                        className="max-h-52 rounded-lg border border-white/25 object-cover group-hover:opacity-90 transition-opacity"
                                      />
                                    </button>
                                  ) : (
                                    <div
                                      className={`mt-2 p-2.5 rounded-lg border flex items-center justify-between gap-2.5 ${
                                        isMine
                                          ? 'bg-teal-800/70 border-teal-500/50 text-white'
                                          : 'bg-slate-50 border-slate-200 text-slate-800'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <FileText className="w-4 h-4 shrink-0" />
                                        <span dir="auto" className="text-xs font-medium truncate">
                                          {m.attachment_name || t('viewImageBtn')}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        disabled={downloadingMsgId === m.id}
                                        onClick={async () => {
                                          setChatError('');
                                          setDownloadingMsgId(m.id);
                                          try {
                                            await downloadAttachment(
                                              m.attachment_url!,
                                              m.attachment_name || 'attachment'
                                            );
                                          } catch (err) {
                                            setChatError(
                                              err instanceof Error && err.message
                                                ? err.message
                                                : t('fileDownloadFailedErr')
                                            );
                                          } finally {
                                            setDownloadingMsgId((prev) => (prev === m.id ? null : prev));
                                          }
                                        }}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer shrink-0 disabled:opacity-60 ${
                                          isMine
                                            ? 'bg-white text-teal-900 hover:bg-teal-50'
                                            : 'bg-teal-700 text-white hover:bg-teal-800'
                                        }`}
                                      >
                                        {downloadingMsgId === m.id ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Download className="w-3 h-3" />
                                        )}
                                        <span>
                                          {downloadingMsgId === m.id
                                            ? t('downloadingLabel')
                                            : t('downloadFileBtn')}
                                        </span>
                                      </button>
                                    </div>
                                  ))}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {isParticipant && (
                      !chatsEnabled ? (
                        <div className="p-4 border-t border-slate-200">
                          <FeatureDisabledNotice compact message={chatsDisabledMsg} />
                        </div>
                      ) : (
                      <form
                        onSubmit={(e) => void handleSendMsg(e)}
                        className="p-4 border-t border-slate-200 space-y-2.5"
                      >
                        {chatError && (
                          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span dir="auto" className="break-words">{chatError}</span>
                          </div>
                        )}

                        {receiptFile && (
                          <div className="flex items-center justify-between gap-2.5 p-2 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-950">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {filePreviewUrl ? (
                                <img
                                  src={filePreviewUrl}
                                  alt={receiptFile.name}
                                  className="w-10 h-10 rounded-md object-cover border border-teal-200 shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-md bg-white border border-teal-200 flex items-center justify-center shrink-0">
                                  <FileText className="w-4 h-4 text-teal-700" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p dir="auto" className="font-semibold truncate">{receiptFile.name}</p>
                                <p className="text-[11px] text-teal-700 font-mono-tabular">
                                  {receiptFile.size < 1024 * 1024
                                    ? `${Math.max(1, Math.round(receiptFile.size / 1024))} KB`
                                    : `${(receiptFile.size / (1024 * 1024)).toFixed(1)} MB`}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setReceiptFile(null)}
                              aria-label={t('removeAttachmentAria')}
                              className="p-1.5 rounded-md hover:bg-teal-100 text-teal-800 cursor-pointer shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-2 min-w-0">
                          <label
                            title={`${t('attachFileTooltip')} (≤ ${safeMaxAttachmentMb} MB)`}
                            className="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer shrink-0"
                          >
                            <Paperclip className="w-4 h-4 text-slate-600" />
                            <input
                              type="file"
                              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf,.zip,.rar,.7z,.odt,.ods,.odp,audio/*,video/*"
                              className="hidden"
                              disabled={chatBusy}
                              onChange={(e) => {
                                const picked = e.target.files?.[0] ?? null;
                                e.target.value = '';
                                if (picked) {
                                  if (picked.size > safeMaxAttachmentMb * 1024 * 1024) {
                                    setChatError(
                                      t('fileExceedsMaxMb', { maxMb: safeMaxAttachmentMb })
                                    );
                                    return;
                                  }
                                  setChatError('');
                                  setReceiptFile(picked);
                                }
                              }}
                            />
                          </label>
                          <SafeInput
                            ref={msgTextRef}
                            type="text"
                            value={msgText}
                            onValueChange={setMsgText}
                            placeholder={
                              receiptFile ? receiptFile.name : t('sendMsgPlaceholder')
                            }
                            className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                          />
                          <button
                            type="submit"
                            disabled={chatBusy || (!msgText.trim() && !receiptFile)}
                            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {chatBusy
                                ? chatUploadProgress !== null
                                  ? `${chatUploadProgress}%`
                                  : '...'
                                : t('sendBtn')}
                            </span>
                          </button>
                        </div>
                      </form>
                      )
                    )}
                  </>
                );
              })()}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: Provider SaaS Subscription (Receipt-Free Smart Recognition & Instant Unlock) */}
      {activeTab === 'subscription' && (() => {
        const smartCode = getSmartPaymentCode(profile.uid);
        const latestSub = mySubscriptions[0];
        const activeAnnualExpired =
          profile.subscription_status === 'active' &&
          profile.subscription_plan === 'annual' &&
          latestSub &&
          isSubscriptionExpiredAt(latestSub);
        const effectiveSubStatus = activeAnnualExpired ? 'expired' : profile.subscription_status;
        const freeQuota = getUserFreeListingQuota(profile, subscriptionSettings);
        const allowMonthlyPlan = durationPolicy !== 'annual';
        const allowAnnualPlan = durationPolicy !== 'monthly';
        const selectedPrice =
          planType === 'annual'
            ? subscriptionSettings.annual_price
            : subscriptionSettings.monthly_price;
        const selectedDays =
          planType === 'annual'
            ? subscriptionSettings.annual_duration_days
            : subscriptionSettings.monthly_duration_days;
        const hasCheckoutLink =
          subscriptionSettings.collection_mode === 'link' &&
          /^https?:\/\/.+/i.test(subscriptionSettings.collection_payment_url || '');

        return (
          <div className="space-y-6">
            {!subscriptionSettings.subscriptions_enabled ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 sm:p-8 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold text-emerald-950">
                      {t('subDisabledBannerTitle')}
                    </h2>
                    <p className="text-sm text-emerald-900 leading-relaxed max-w-3xl">
                      {t('subDisabledBannerDesc')}
                    </p>
                  </div>
                </div>
                {onGoToMarketplace && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={onGoToMarketplace}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4 shrink-0" />
                      <span>{t('publishFreeNowBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : checkoutStep === 'plans' ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-6 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5 min-w-0">
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold text-slate-900">{t('subTitle')}</h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      {t('subCheckoutSubtitle')}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-3 shrink-0 min-w-0">
                    {effectiveSubStatus === 'active' ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                    ) : (
                      <Clock className="w-5 h-5 text-amber-700 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">
                        {effectiveSubStatus === 'active'
                          ? t('subStatusActive')
                          : effectiveSubStatus === 'pending_approval'
                          ? t('subStatusPending')
                          : effectiveSubStatus === 'expired'
                          ? t('subStatusExpired')
                          : effectiveSubStatus === 'rejected'
                          ? t('subStatusRejected')
                          : t('subStatusNone')}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5 break-words">
                        {profile.subscription_plan !== 'none'
                          ? `${profile.subscription_plan === 'annual' ? t('planAnnual') : t('planMonthly')}`
                          : t(`role_${effectiveRole}`)}
                        {profile.subscription_plan !== 'annual' &&
                        profile.listing_credits !== undefined &&
                        profile.listing_credits > 0
                          ? ` · ${t('listingCreditsLabel', { count: profile.listing_credits })}`
                          : ''}
                        {latestSub?.end_date && effectiveSubStatus === 'active'
                          ? ` · ${t('validUntilLabel')} ${formatDateOnly(latestSub.end_date, lang)}`
                          : ''}
                      </p>
                      {freeQuota.enabledForUser && (
                        <p className="text-[11px] font-semibold text-emerald-700 font-mono-tabular mt-0.5">
                          {t('userFreeQuotaLabel')}: {freeQuota.remaining} / {freeQuota.effectiveLimit}{' '}
                          ({t('freeListingsRemainingLabel')})
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {subMsg && (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 font-semibold flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                    <span>{subMsg}</span>
                  </div>
                )}

                <div
                  className={`grid grid-cols-1 ${
                    allowMonthlyPlan && allowAnnualPlan ? 'md:grid-cols-2' : ''
                  } gap-4 min-w-0`}
                >
                  {allowMonthlyPlan && (
                    <button
                      type="button"
                      onClick={() => setPlanType('per_listing')}
                      className={`text-start p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                        planType === 'per_listing'
                          ? 'border-teal-700 bg-teal-50/40 shadow-xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-base font-bold text-slate-900">{t('planMonthly')}</span>
                          <span className="text-base font-bold font-mono-tabular text-teal-800">
                            {subscriptionSettings.monthly_price} {subscriptionSettings.currency}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-teal-700 font-mono-tabular">
                          {t('monthlyOfferSummary', {
                            days: subscriptionSettings.monthly_duration_days,
                            unit: t('durationDaysUnit'),
                          })}
                        </p>
                        <p className="text-xs text-slate-600 leading-relaxed">{t('planMonthlyDesc')}</p>
                      </div>
                      <div className="text-xs font-semibold text-teal-800 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {planType === 'per_listing'
                            ? t('selectedPlanBadge')
                            : t('selectSingleListingBtn')}
                        </span>
                      </div>
                    </button>
                  )}

                  {allowAnnualPlan && (
                    <button
                      type="button"
                      onClick={() => setPlanType('annual')}
                      className={`text-start p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                        planType === 'annual'
                          ? 'border-teal-700 bg-teal-50/40 shadow-xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-base font-bold text-slate-900">{t('planAnnual')}</span>
                          <span className="text-base font-bold font-mono-tabular text-teal-800">
                            {subscriptionSettings.annual_price} {subscriptionSettings.currency}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-teal-700 font-mono-tabular">
                          {subscriptionSettings.annual_duration_days} {t('durationDaysUnit')}
                        </p>
                        <p className="text-xs text-slate-600 leading-relaxed">{t('planAnnualDesc')}</p>
                      </div>
                      <div className="text-xs font-semibold text-teal-800 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {planType === 'annual'
                            ? t('selectedPlanBadge')
                            : t('selectAnnualPlanBtn')}
                        </span>
                      </div>
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-600 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>{t('secureInAppCheckoutNote')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSubMsg('');
                      setSubErr('');
                      setCheckoutStep('checkout');
                    }}
                    className="min-h-[46px] px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-2 shrink-0"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>
                      {t('continueToCheckoutBtn', {
                        price: selectedPrice,
                        currency: subscriptionSettings.currency,
                      })}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              /* Dedicated Global-Style In-App Checkout Page (Admin account details & channel type remain completely hidden) */
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs min-w-0">
                <div className="px-5 sm:px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSubErr('');
                      setCheckoutStep('plans');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className={`w-4 h-4 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
                    <span>{t('backToPlansBtn')}</span>
                  </button>
                  <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold">
                    <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{t('silaSecureCheckoutTitle')}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 min-w-0">
                  {/* Order Summary */}
                  <div className="lg:col-span-5 bg-slate-50 border-b lg:border-b-0 lg:border-e border-slate-200 p-5 sm:p-6 space-y-5 min-w-0">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-500">
                        {t('orderSummaryHeading')}
                      </p>
                      <h3 className="text-lg font-bold text-slate-900">
                        {planType === 'annual' ? t('planAnnual') : t('planMonthly')}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {planType === 'annual'
                          ? `${selectedDays} ${t('durationDaysUnit')} · ${t('unlimitedOffersSummary')}`
                          : t('monthlyOfferSummary', {
                              days: selectedDays,
                              unit: t('durationDaysUnit'),
                            })}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>{t('subscriptionFeeLabel')}</span>
                        <span className="font-mono-tabular font-semibold text-slate-900">
                          {selectedPrice} {subscriptionSettings.currency}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>{t('platformFeeLabel')}</span>
                        <span className="font-mono-tabular font-semibold text-emerald-700">0</span>
                      </div>
                      <div className="border-t border-slate-100 pt-3 flex items-center justify-between">
                        <span className="text-sm font-bold text-slate-900">
                          {t('totalDueLabel')}
                        </span>
                        <span className="text-xl font-bold font-mono-tabular text-teal-800">
                          {selectedPrice} {subscriptionSettings.currency}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-500">{t('smartPayCodeLabel')}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyText('smart_code', smartCode)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedKey === 'smart_code' ? t('copiedMsg') : t('copyBtn')}</span>
                        </button>
                      </div>
                      <p className="font-bold font-mono-tabular text-sm text-teal-800" dir="ltr">
                        {smartCode}
                      </p>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        {t('smartCodeLinksAccountHint')}
                      </p>
                    </div>
                  </div>

                  {/* In-App Checkout Execution */}
                  <div className="lg:col-span-7 p-5 sm:p-6 space-y-5 min-w-0">
                    {hasCheckoutLink && (
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-sm font-bold text-slate-900">
                            {t('directGatewayTitle')}
                          </h4>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{t('encryptedConnectionBadge')}</span>
                          </span>
                        </div>
                        <div className="w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                          <iframe
                            src={subscriptionSettings.collection_payment_url}
                            title={t('checkoutIframeTitle')}
                            className="w-full h-[360px] sm:h-[420px] border-0 bg-white"
                            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      </div>
                    )}

                    <form
                      onSubmit={(e) => void handleSubscriptionSubmit(e)}
                      className="space-y-4 min-w-0"
                    >
                      <div className="space-y-1">
                        <h4 className="text-sm font-bold text-slate-900">
                          {t('submitTransferHeading')}
                        </h4>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {t('submitTransferDesc')}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-700">
                            {t('yourPayingAccountLabel')}
                          </label>
                          <SafeInput
                            ref={payerIdentifierRef}
                            type="text"
                            required
                            minLength={3}
                            value={payerIdentifier}
                            onValueChange={setPayerIdentifier}
                            placeholder={t('payerIdentifierPlaceholder')}
                            className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg font-mono-tabular"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-700">
                            {t('txReferenceLabel')}
                          </label>
                          <SafeInput
                            ref={txReferenceRef}
                            type="text"
                            required
                            minLength={6}
                            value={txReference}
                            onValueChange={setTxReference}
                            placeholder={t('txReferencePlaceholder')}
                            className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg font-mono-tabular"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-700">
                          {t('paidAmountLabel')} ({subscriptionSettings.currency})
                        </label>
                        <SafeInput
                          ref={paidAmountRef}
                          type="text"
                          inputMode="decimal"
                          required
                          value={paidAmount}
                          onValueChange={setPaidAmount}
                          className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-lg font-mono-tabular"
                        />
                      </div>

                      {subErr && <p dir="auto" className="text-xs text-red-600 font-medium">{subErr}</p>}
                      {subMsg && (
                        <div dir="auto" className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold">
                          {subMsg}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={subSubmitting}
                        className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                      >
                        {subSubmitting ? '...' : t('submitSubscriptionBtn')}
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* TAB 3: Profile, Credentials Security, Parent Children, Academy Branches/Staff & Activity Analytics */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-w-0">
          {!isSuperAdmin && profileSetupStatus === 'pending' && (
            <section
              data-testid="profile-onboarding-banner"
              className="lg:col-span-12 min-w-0 bg-teal-50/80 border border-teal-200 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  {t('profileOnboardingTitle')}
                </h2>
                <p className="text-xs text-slate-700 leading-relaxed max-w-3xl">
                  {t('profileOnboardingDesc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  data-testid="profile-skip-for-now-btn"
                  disabled={skippingProfile || profileSaving}
                  onClick={() => void handleSkipOnboarding()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {skippingProfile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : null}
                  <span>{t('skipForNowBtn')}</span>
                </button>
              </div>
            </section>
          )}

          {!isSuperAdmin && profileSetupStatus === 'skipped' && (
            <section
              data-testid="profile-skipped-status-banner"
              className="lg:col-span-12 min-w-0 bg-amber-50/80 border border-amber-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-amber-950">
                    {t('profileSkippedBannerTitle')}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-900">
                    {t('skippedIncompleteBadge')}
                  </span>
                </div>
                <p className="text-xs text-amber-900/90 leading-relaxed">
                  {t('profileSkippedBannerDesc')}
                </p>
              </div>
              {onGoToMarketplace && (
                <button
                  type="button"
                  onClick={onGoToMarketplace}
                  className="inline-flex items-center justify-center px-3.5 py-2 rounded-lg bg-white border border-amber-300 hover:bg-amber-100/60 text-amber-950 text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
                >
                  {t('enterMarketplaceBtn')}
                </button>
              )}
            </section>
          )}

          {effectiveRole === 'parent' && (
            <div className="lg:col-span-12 min-w-0">
              <ParentStudentMonitorPanel
                linkedStudents={parentLinkedStudents}
                linkedEnrollments={linkedStudentEnrollments}
              />
            </div>
          )}

          {effectiveRole === 'student' && (
            <div className="lg:col-span-12 min-w-0">
              <ParentLinkCodeGeneratorCard
                studentUid={profile.uid}
                studentName={profile.full_name}
                enrollmentIds={studentEnrollments
                  .filter((e) => !e.is_deleted)
                  .map((e) => e.id)}
                showLinkedParents
                linkedParents={studentLinkedParents}
                enrollmentsForUnlink={studentEnrollments}
              />
            </div>
          )}

          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="lg:col-span-6 min-w-0 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">{t('profileTitle')}</h2>
                {!isSuperAdmin && profileSetupStatus === 'skipped' && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-200 text-[11px] font-semibold text-amber-900">
                    {t('skippedIncompleteBadge')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {profile.is_verified && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800">
                    <UserCheck className="w-3.5 h-3.5" />
                    {t('verifiedProvider')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onOpenProviderProfile(profile.uid)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-teal-700 text-[11px] font-semibold text-teal-800 cursor-pointer"
                >
                  {t('viewProviderProfile')}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  {t('accountRoleFieldLabel')}
                </label>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800">
                  {roleSwitchBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>{t(`role_${selectedProfileRole}`)}</span>
                </span>
              </div>
              <div
                className={`grid grid-cols-2 ${
                  roleChoices.length > 4 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
                } gap-2`}
              >
                {roleChoices.map((r) => {
                  const isCurrent = selectedProfileRole === r;
                  const isDisabled =
                    roleSwitchBusy ||
                    (!canAccessSuperAdminPreview && !canUserSwitchStandardRole(profile).allowed);
                  return (
                    <button
                      key={r}
                      type="button"
                      data-testid={`profile-role-btn-${r}`}
                      disabled={isDisabled}
                      onClick={() => void handleAccountRoleChange(r)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                        isCurrent
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-600'
                      }`}
                    >
                      {t(`role_${r}`)}
                    </button>
                  );
                })}
              </div>
              {roleSwitchError && (
                <p dir="auto" className="text-xs text-red-600 font-medium">
                  {roleSwitchError}
                </p>
              )}
            </div>

            <div className="text-xs text-slate-500">
              {privateInfo?.email} · {privateInfo?.phone}
              {profile.username ? ` · @${profile.username}` : ''}
            </div>

            {/* Avatar Photo Upload & Preview */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="w-16 h-16 rounded-full border border-slate-200 bg-teal-50 text-teal-800 flex items-center justify-center overflow-hidden shrink-0">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={fullName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-7 h-7" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer">
                    <Camera className="w-3.5 h-3.5 text-teal-700" />
                    <span>
                      {avatarUploading
                        ? avatarUploadProgress !== null
                          ? `${avatarUploadProgress}%`
                          : '...'
                        : t('uploadAvatarBtn')}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={avatarUploading}
                      onChange={(e) => {
                        const picked = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        void handleAvatarUpload(picked);
                      }}
                    />
                  </label>
                  <span className="text-[11px] text-slate-500">{t('avatarLabel')}</span>
                </div>
                {avatarUrl.startsWith('data:') ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
                    <span className="text-teal-800 font-medium">{t('attachedPhotoLabel')}</span>
                    <button
                      type="button"
                      onClick={() => setAvatarUrl('')}
                      className="text-red-600 font-semibold hover:underline cursor-pointer"
                    >
                      {t('removePhotoBtn')}
                    </button>
                  </div>
                ) : (
                  <SafeInput
                    ref={avatarUrlRef}
                    type="text"
                    value={avatarUrl}
                    onValueChange={setAvatarUrl}
                    placeholder={t('avatarUrlPlaceholder')}
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                )}
                {avatarError && <p dir="auto" className="text-xs text-red-600">{avatarError}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  {t('authFullNameLabel')}
                </label>
                <SafeInput
                  ref={fullNameRef}
                  type="text"
                  value={fullName}
                  onValueChange={setFullName}
                  placeholder={t('authFullNameLabel')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  {t('genderLabel')}
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as UserGender)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="male">{t('genderMale')}</option>
                  <option value="female">{t('genderFemale')}</option>
                  <option value="prefer_not_to_say">{t('genderPreferNot')}</option>
                </select>
              </div>

              <SafeInput
                ref={countryRef}
                type="text"
                value={country}
                onValueChange={setCountry}
                placeholder={t('authCountryLabel')}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <SafeInput
                ref={cityRef}
                type="text"
                value={city}
                onValueChange={setCity}
                placeholder={t('authCityLabel')}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <SafeInput
                ref={timezoneRef}
                type="text"
                value={timezone}
                onValueChange={setTimezone}
                placeholder={t('authTimezoneLabel')}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg sm:col-span-2"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">{t('bioLabel')}</label>
              <SafeTextarea
                ref={bioRef}
                rows={3}
                value={bio}
                onValueChange={setBio}
                placeholder={t('bioPlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            {/* Teacher / Trainer & Academy Optional Details */}
            {(() => {
              const isProviderOrAcademyRole =
                effectiveRole === 'instructor' || effectiveRole === 'academy';
              const showProviderBlock = isProviderOrAcademyRole || showExtraProviderFields;
              return (
                <div className="space-y-3 pt-1">
                  {isProviderOrAcademyRole ? (
                    <div className="space-y-0.5 border-t border-slate-200 pt-3">
                      <h3 className="text-xs font-bold text-slate-800">
                        {t('providerDetailsSectionTitle')}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {t('providerDetailsSectionHint')}
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="toggle-optional-provider-fields"
                      onClick={() => setShowExtraProviderFields((prev) => !prev)}
                      className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/70 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                    >
                      <span className="text-start">{t('studentParentOptionalProviderToggle')}</span>
                      {showExtraProviderFields ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>
                  )}

                  {showProviderBlock && (
                    <div className="space-y-4">
                      {/* Activity Intro Video Upload & Preview */}
                      <div className="space-y-2.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                              <Video className="w-3.5 h-3.5 text-teal-700" />
                              <span>{t('introVideoLabel')}</span>
                            </label>
                            <p className="text-[11px] text-slate-500">{t('introVideoHint')}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 hover:border-teal-600 text-xs font-semibold text-slate-700 cursor-pointer">
                              <Video className="w-3.5 h-3.5 text-teal-700" />
                              <span>
                                {introVideoUploading
                                  ? introVideoProgress !== null
                                    ? `${t('uploadingVideoLabel')} (${introVideoProgress}%)`
                                    : t('uploadingVideoLabel')
                                  : introVideo
                                  ? t('replaceIntroVideoBtn')
                                  : t('uploadIntroVideoBtn')}
                              </span>
                              <input
                                type="file"
                                accept="video/*,.mp4,.webm,.mov,.m4v,.ogv,.mkv,.3gp"
                                className="hidden"
                                disabled={introVideoUploading}
                                onChange={(e) => {
                                  const picked = e.target.files?.[0] ?? null;
                                  e.target.value = '';
                                  void handleIntroVideoUpload(picked);
                                }}
                              />
                            </label>
                            {introVideo && (
                              <button
                                type="button"
                                disabled={introVideoUploading}
                                onClick={() => void handleRemoveIntroVideo()}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-600 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{t('removeIntroVideoBtn')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {introVideoError && (
                          <p dir="auto" className="text-xs text-red-600 font-medium break-words">
                            {introVideoError}
                          </p>
                        )}
                        {introVideo && (
                          <div className="space-y-1.5 pt-1">
                            <ResolvedAttachmentVideo url={introVideo.url} name={introVideo.name} />
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 px-1">
                              <span dir="auto" className="truncate font-medium">
                                {introVideo.name}
                              </span>
                              <button
                                type="button"
                                disabled={downloadingIntroVideo}
                                onClick={async () => {
                                  setIntroVideoError('');
                                  setDownloadingIntroVideo(true);
                                  try {
                                    await downloadAttachment(introVideo.url, introVideo.name);
                                  } catch (err) {
                                    setIntroVideoError(
                                      err instanceof Error && err.message
                                        ? err.message
                                        : t('videoDownloadFailedErr')
                                    );
                                  } finally {
                                    setDownloadingIntroVideo(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-teal-700 font-semibold hover:underline cursor-pointer shrink-0 disabled:opacity-60"
                              >
                                {downloadingIntroVideo ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3" />
                                )}
                                <span>
                                  {downloadingIntroVideo
                                    ? t('downloadingLabel')
                                    : t('downloadFileBtn')}
                                </span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-700">
                          {t('experiencesLabel')}
                        </label>
                        <SafeTextarea
                          ref={experiencesRef}
                          rows={2}
                          value={experiences}
                          onValueChange={setExperiences}
                          placeholder={t('experiencesPlaceholder')}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="space-y-2 p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                        <label className="block text-xs font-semibold text-slate-800">
                          {t('certificatesLabel')}
                        </label>
                        <SafeTextarea
                          ref={certificatesRef}
                          rows={2}
                          value={certificates}
                          onValueChange={setCertificates}
                          placeholder={t('certificatesPlaceholder')}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                        />
                        <ProfileAttachmentsGallery
                          editable
                          attachments={certificatesAttachments}
                          uploading={certUploading}
                          uploadProgress={certUploadProgress}
                          error={certError}
                          onAddFiles={(files) => void handleProfileDocsUpload('certificates', files)}
                          onRemove={(idx) => void handleRemoveProfileDoc('certificates', idx)}
                          onPreviewImage={setPreviewAttachment}
                        />
                      </div>

                      <div className="space-y-2 p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                        <label className="block text-xs font-semibold text-slate-800">
                          {t('academyLicensesLabel')}
                        </label>
                        <SafeTextarea
                          ref={academyLicensesRef}
                          rows={2}
                          value={academyLicenses}
                          onValueChange={setAcademyLicenses}
                          placeholder={t('academyLicensesPlaceholder')}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                        />
                        <ProfileAttachmentsGallery
                          editable
                          attachments={academyLicensesAttachments}
                          uploading={licenseUploading}
                          uploadProgress={licenseUploadProgress}
                          error={licenseError}
                          onAddFiles={(files) => void handleProfileDocsUpload('licenses', files)}
                          onRemove={(idx) => void handleRemoveProfileDoc('licenses', idx)}
                          onPreviewImage={setPreviewAttachment}
                        />
                      </div>

                      {/* Working Days & Hours */}
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                          <Calendar className="w-4 h-4 text-teal-700" />
                          <span>{t('workingScheduleTitle')}</span>
                        </div>
                        <div className="space-y-1.5">
                          <span className="block text-xs text-slate-600">{t('workingDaysLabel')}</span>
                          <div className="flex flex-wrap gap-1.5">
                            {CANONICAL_WEEKDAYS.map((dayKey) => {
                              const label = formatScheduleDayLabel(dayKey, lang);
                              const active = normalizeScheduleDays(workingDays).includes(dayKey);
                              return (
                                <button
                                  key={dayKey}
                                  type="button"
                                  onClick={() => toggleWorkingDay(dayKey)}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-teal-700 text-white border-teal-700'
                                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="block text-xs text-slate-600">{t('workingHoursLabel')}</label>
                          <SafeInput
                            ref={workingHoursRef}
                            type="text"
                            value={workingHours}
                            onValueChange={setWorkingHours}
                            placeholder={t('workingHoursPlaceholder')}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Academy Branch & Staff Management */}
            {effectiveRole === 'academy' && (
              <div className="pt-5 border-t border-slate-200 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-teal-700" />
                  {t('academyTitle')}
                </h3>
                {branchStaffError && (
                  <p dir="auto" className="text-xs text-red-600 font-medium">
                    {branchStaffError}
                  </p>
                )}
                <div className="flex gap-2 min-w-0">
                  <SafeInput
                    ref={newBranchRef}
                    type="text"
                    value={newBranch}
                    onValueChange={setNewBranch}
                    placeholder={t('academyBranchPlaceholder')}
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={branchAdding}
                    onClick={() => handleAddBranch()}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {branchAdding ? '...' : t('addBranchBtn')}
                  </button>
                </div>
                {academyBranches.length === 0 ? (
                  <p className="text-xs text-slate-500">{t('noBranchesAddedMsg')}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {academyBranches.map((branch, idx) => (
                      <div key={`${branch}-${idx}`} className="py-1.5 text-xs">
                        {editingBranchIdx === idx ? (
                          <div className="flex items-center gap-2">
                            <SafeInput
                              ref={editBranchRef}
                              type="text"
                              value={editBranchText}
                              onValueChange={setEditBranchText}
                              className="flex-1 min-w-0 px-2.5 py-1 text-xs border border-slate-200 rounded-lg"
                            />
                            <button
                              type="button"
                              disabled={branchBusy}
                              onClick={() => handleSaveBranchEdit(idx)}
                              className="px-2.5 py-1 rounded bg-teal-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {t('saveEditBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBranchIdx(null)}
                              className="px-2 py-1 rounded border border-slate-200 text-slate-600 cursor-pointer"
                            >
                              {t('cancelBtn')}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <span dir="auto" className="text-slate-700 break-words">{branch}</span>
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBranchIdx(idx);
                                  setEditBranchText(branch);
                                }}
                                title={t('editBtn')}
                                className="p-1 text-slate-400 hover:text-teal-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={branchBusy}
                                onClick={() => handleDeleteBranch(idx)}
                                title={t('deleteBtn')}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2 min-w-0">
                  <SafeInput
                    ref={newStaffRef}
                    type="text"
                    value={newStaff}
                    onValueChange={setNewStaff}
                    placeholder={t('academyStaffPlaceholder')}
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={staffAdding}
                    onClick={() => handleAddStaff()}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {staffAdding ? '...' : t('addStaffBtn')}
                  </button>
                </div>
                {academyStaff.length === 0 ? (
                  <p className="text-xs text-slate-500">{t('noStaffAssignedMsg')}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {academyStaff.map((staff, idx) => (
                      <div key={`${staff}-${idx}`} className="py-1.5 text-xs">
                        {editingStaffIdx === idx ? (
                          <div className="flex items-center gap-2">
                            <SafeInput
                              ref={editStaffRef}
                              type="text"
                              value={editStaffText}
                              onValueChange={setEditStaffText}
                              className="flex-1 min-w-0 px-2.5 py-1 text-xs border border-slate-200 rounded-lg"
                            />
                            <button
                              type="button"
                              disabled={staffBusy}
                              onClick={() => handleSaveStaffEdit(idx)}
                              className="px-2.5 py-1 rounded bg-teal-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {t('saveEditBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStaffIdx(null)}
                              className="px-2 py-1 rounded border border-slate-200 text-slate-600 cursor-pointer"
                            >
                              {t('cancelBtn')}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <span dir="auto" className="text-slate-700 break-words">{staff}</span>
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStaffIdx(idx);
                                  setEditStaffText(staff);
                                }}
                                title={t('editBtn')}
                                className="p-1 text-slate-400 hover:text-teal-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={staffBusy}
                                onClick={() => handleDeleteStaff(idx)}
                                title={t('deleteBtn')}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={profileSaving || skippingProfile}
                className="px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-50"
              >
                {profileSaving ? '...' : t('saveProfileBtn')}
              </button>
              {!isSuperAdmin && profileSetupStatus === 'pending' && (
                <button
                  type="button"
                  disabled={skippingProfile || profileSaving}
                  onClick={() => void handleSkipOnboarding()}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {skippingProfile ? '...' : t('skipForNowBtn')}
                </button>
              )}
              {profileError && (
                <span dir="auto" className="text-xs text-red-600 font-semibold">{profileError}</span>
              )}
              {profileNotice && (
                <span dir="auto" className="text-xs text-teal-700 font-semibold inline-flex items-center gap-2 flex-wrap">
                  <span>{profileNotice}</span>
                  {onGoToMarketplace && (
                    <button
                      type="button"
                      onClick={onGoToMarketplace}
                      className="underline text-teal-800 hover:text-teal-950 font-bold cursor-pointer"
                    >
                      {t('enterMarketplaceBtn')}
                    </button>
                  )}
                </span>
              )}
            </div>

            {/* Parent Children Management */}
            {effectiveRole === 'parent' && (
              <div className="pt-5 border-t border-slate-200 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-700" />
                  {t('childrenTitle')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <SafeInput
                    ref={childNameRef}
                    type="text"
                    value={childName}
                    onValueChange={setChildName}
                    placeholder={t('childNamePlaceholder')}
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <SafeInput
                    ref={childAgeRef}
                    type="text"
                    inputMode="numeric"
                    value={childAge}
                    onValueChange={setChildAge}
                    placeholder={t('childAgePlaceholder')}
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
                  />
                  <SafeInput
                    ref={childGradeRef}
                    type="text"
                    value={childGrade}
                    onValueChange={setChildGrade}
                    placeholder={t('childGradePlaceholder')}
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  disabled={childAdding}
                  onClick={(e) => void handleAddChild(e)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{childAdding ? '...' : t('addChildBtn')}</span>
                </button>
                {childError && (
                  <p dir="auto" className="text-xs text-red-600 font-medium">
                    {childError}
                  </p>
                )}
                <div className="divide-y divide-slate-100">
                  {childrenList.map((ch) => (
                    <div key={ch.id} className="py-2 text-xs space-y-2">
                      {editingChildId === ch.id ? (
                        <div className="space-y-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <SafeInput
                              ref={editChildNameRef}
                              type="text"
                              value={editChildName}
                              onValueChange={setEditChildName}
                              placeholder={t('childNamePlaceholder')}
                              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                            />
                            <SafeInput
                              ref={editChildAgeRef}
                              type="text"
                              inputMode="numeric"
                              value={editChildAge}
                              onValueChange={setEditChildAge}
                              placeholder={t('childAgePlaceholder')}
                              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white tabular-nums"
                            />
                            <SafeInput
                              ref={editChildGradeRef}
                              type="text"
                              value={editChildGrade}
                              onValueChange={setEditChildGrade}
                              placeholder={t('childGradePlaceholder')}
                              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                            />
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingChildId(null)}
                              className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 font-semibold cursor-pointer"
                            >
                              {t('cancelBtn')}
                            </button>
                            <button
                              type="button"
                              disabled={childUpdating}
                              onClick={() => void handleSaveChildEdit(ch)}
                              className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {childUpdating ? '...' : t('saveEditBtn')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span dir="auto">
                            <strong>{ch.full_name}</strong> · {t('childAgeInline', { age: ch.age })} · {ch.grade_level}
                          </span>
                          <div className="inline-flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChildId(ch.id);
                                setEditChildName(ch.full_name);
                                setEditChildAge(String(ch.age));
                                setEditChildGrade(ch.grade_level);
                              }}
                              title={t('editBtn')}
                              className="text-slate-400 hover:text-teal-700 cursor-pointer p-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteChild(ch.id)}
                              title={t('deleteBtn')}
                              className="text-slate-400 hover:text-red-600 cursor-pointer p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>

          {/* Activity Logs Analytics */}
          <div className="lg:col-span-6 min-w-0">
            <ActivityLogsPanel
              mode="user"
              lang={lang}
              title={t('activityLogsTitle')}
              logs={activityLogs}
              loading={activityLogsLoading}
              onRefresh={refreshActivityLogs}
            />
          </div>
        </div>
      )}

      {/* In-App Image Attachment Lightbox Modal */}
      {previewAttachment && (
        <div
          onClick={() => {
            setPreviewAttachment(null);
            setPreviewDownloadError('');
          }}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-4 space-y-3 max-h-[92dvh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2">
              <span dir="auto" className="text-xs font-bold text-slate-800 truncate">
                {previewAttachment.name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={downloadingPreview}
                  onClick={async () => {
                    setPreviewDownloadError('');
                    setDownloadingPreview(true);
                    try {
                      await downloadAttachment(previewAttachment.url, previewAttachment.name);
                    } catch (err) {
                      setPreviewDownloadError(
                        err instanceof Error && err.message
                          ? err.message
                          : t('attachmentDownloadFailedErr')
                      );
                    } finally {
                      setDownloadingPreview(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-60"
                >
                  {downloadingPreview ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {downloadingPreview ? t('downloadingLabel') : t('downloadFileBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewAttachment(null);
                    setPreviewDownloadError('');
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {previewDownloadError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span dir="auto" className="break-words">{previewDownloadError}</span>
              </div>
            )}
            <div className="overflow-auto flex items-center justify-center bg-slate-100 rounded-xl p-2">
              <ResolvedAttachmentImage
                src={previewAttachment.url}
                alt={previewAttachment.name}
                referrerPolicy="no-referrer"
                className="max-h-[75dvh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
