import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BellRing,
  BookOpen,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  FileText,
  GraduationCap,
  LifeBuoy,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Paperclip,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  AcademyDashboardFilter,
  computeAcademyDashboardMetrics,
  computeTeacherDeliveryStats,
  doesEnrollmentBelongToTeacher,
  filterAcademyEnrollments,
  isTrialEnrollment,
} from '../lib/academyManagement';
import {
  computePackageStats,
  computePaymentBalance,
  getEnrollmentContinuityAlert,
  hasLessonFollowUpContent,
  POST_LESSON_QUICK_PRESETS,
} from '../lib/classroomManagement';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  buildDailySessionMonitorItems,
  DailySessionMonitorItem,
  formatLocalDateKey,
  resolveSessionLinkStatus,
} from '../lib/sessionMonitoring';
import { downloadAttachment, uploadAttachmentToStorage } from '../lib/storageUpload';
import { countOpenSupportTickets, filterSupportTicketsByStatus } from '../lib/supportTickets';
import {
  combineDateAndTime,
  dateToDateInputValue,
  dateToTimeInputValue,
  formatDateTimeWithTimeZone,
  formatReminderLeadTime,
} from '../lib/utils';
import { computeAcademyQualitySummary } from '../lib/studentProgress';
import { formatScheduleDays } from '../lib/weekdays';
import {
  detectScheduleConflicts,
  generateWeeklySessionOccurrences,
} from '../lib/weeklySchedule';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import {
  approveEnrollmentPayment,
  assignSubstituteToCourseGroup,
  assignSubstituteToEnrollment,
  assignTeacherToEnrollment,
  convertTrialEnrollmentToPackage,
  createAcademyTeacher,
  createDirectAcademyEnrollment,
  deleteAcademyTeacher,
  fetchTeacherAcademicNote,
  lookupUserByUsername,
  markEnrollmentCompleted,
  recordManualSessionAttendance,
  replySupportTicket,
  saveCourseGroupEncryptedMeetingLink,
  saveEncryptedMeetingLink,
  saveEnrollmentTrialAssessment,
  saveLessonFollowUp,
  saveTeacherStudentDossier,
  sendEnrollmentAlertNow,
  startOrOpenAcademyTeacherChat,
  subscribeAcademyTeachers,
  subscribeEnrollmentLessonLogs,
  subscribeTeacherStudentDossier,
  syncLinkedTeacherToCourseGroups,
  syncLinkedTeacherToEnrollments,
  updateAcademyTeacher,
  updateClassEnrollmentSchedule,
  updateEnrollmentPackageTotal,
  updateEnrollmentTrialStatus,
  updateLessonLogAttendance,
  updateSupportTicketStatus,
} from '../services/silaData';
import type {
  AcademyTeacher,
  AcademyTeacherStatus,
  BillingLedgerStatus,
  ChatThread,
  ClassEnrollment,
  CourseGroup,
  EnrollmentType,
  LessonAttendanceLog,
  LessonAttendanceValue,
  Listing,
  ScheduledSessionItem,
  SessionQualityFeedback,
  StudentEvaluationRecord,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketStatus,
  TeacherAcademicNote,
  TeacherStudentDossier,
  TrialFollowupStatus,
  TrialStatus,
  UserProfile,
  WeeklyScheduleConfig,
} from '../types/sila';
import { AcademyMonitoringModule } from './AcademyMonitoringModule';
import { CourseGroupChatDrawer } from './CourseGroupChatDrawer';
import { GroupInviteManagementBox } from './GroupInviteManagementBox';
import { GroupLeaderboardWidget } from './GroupLeaderboardWidget';
import { HomeworkGradingBox } from './HomeworkGradingBox';
import { ParentLinkCodeGeneratorCard } from './ParentLinkCodeGeneratorCard';
import { SafeInput, SafeTextarea } from './SafeTextField';
import { StudentEvaluationModal } from './StudentEvaluationModal';
import { StudentProgressCardModal } from './StudentProgressCardModal';
import { WeeklySchedulePlannerCard } from './WeeklySchedulePlannerCard';

interface AcademyClassroomDashboardProps {
  profile: UserProfile;
  enrollments: ClassEnrollment[];
  courseGroups?: CourseGroup[];
  studentEvaluations?: StudentEvaluationRecord[];
  academyQualityFeedback?: SessionQualityFeedback[];
  academySupportTickets?: SupportTicket[];
  chats: ChatThread[];
  myListings?: Listing[];
  teachers?: AcademyTeacher[];
  joiningId: string | null;
  onJoinEnrollment: (enr: ClassEnrollment) => Promise<void>;
  onJoinGroupSession?: (group: CourseGroup) => Promise<void> | void;
  onOpenCreateGroup?: () => void;
  onOpenEditGroup?: (group: CourseGroup) => void;
  onPreviewReceipt?: (url: string, title: string) => void;
  onOpenChat?: (chatId: string) => void;
}

type AcademyMainTab = 'students' | 'monitoring' | 'groups' | 'teachers' | 'inquiries' | 'summary';
type StudentDetailTab = 'attendance' | 'followup' | 'dossier';

export function AcademyClassroomDashboard({
  profile,
  enrollments,
  courseGroups = [],
  studentEvaluations = [],
  academyQualityFeedback = [],
  academySupportTickets = [],
  chats,
  myListings = [],
  teachers: teachersProp,
  joiningId,
  onJoinEnrollment,
  onJoinGroupSession,
  onOpenCreateGroup,
  onOpenEditGroup,
  onPreviewReceipt,
  onOpenChat,
}: AcademyClassroomDashboardProps) {
  const { lang, t } = useLanguage();

  const providerEnrollments = useMemo(
    () =>
      enrollments
        .filter((e) => e.provider_id === profile.uid && !e.is_deleted && !e.provider_hidden)
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime()),
    [enrollments, profile.uid]
  );

  const academyGroups = useMemo(
    () =>
      courseGroups
        .filter((g) => g.provider_id === profile.uid && !g.is_deleted)
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime()),
    [courseGroups, profile.uid]
  );

  const [fallbackTeachers, setFallbackTeachers] = useState<AcademyTeacher[]>([]);
  const teachers = teachersProp ?? fallbackTeachers;
  const [logsByEnrollment, setLogsByEnrollment] = useState<
    Record<string, LessonAttendanceLog[]>
  >({});
  const [dossiersByEnrollment, setDossiersByEnrollment] = useState<
    Record<string, TeacherStudentDossier | undefined>
  >({});
  const [teacherNotesByEnrollment, setTeacherNotesByEnrollment] = useState<
    Record<string, TeacherAcademicNote | undefined>
  >({});

  const dailyMonitorResult = useMemo(
    () =>
      buildDailySessionMonitorItems({
        enrollments: providerEnrollments,
        courseGroups: academyGroups,
        studentEvaluations,
        logsByEnrollment,
        teachers,
        academyUid: profile.uid,
        approachingWindowMinutes: 30,
      }),
    [providerEnrollments, academyGroups, studentEvaluations, logsByEnrollment, teachers, profile.uid]
  );

  const monitorSummary = useMemo(
    () => ({
      total: dailyMonitorResult.totalCount,
      approachingCount: dailyMonitorResult.approachingMissingCount,
      pendingCount: dailyMonitorResult.pendingCount,
      uploadedCount: dailyMonitorResult.uploadedCount,
      pastMissingEvalCount: dailyMonitorResult.pastMissingEvalCount,
    }),
    [dailyMonitorResult]
  );

  const [mainTab, setMainTab] = useState<AcademyMainTab>('students');
  const [monitorFilter, setMonitorFilter] = useState<
    'all' | 'approaching' | 'pending_link' | 'link_uploaded' | 'missing_eval' | 'eval_completed'
  >('all');
  const [monitorLinkDrafts, setMonitorLinkDrafts] = useState<Record<string, string>>({});
  const [savingMonitorKey, setSavingMonitorKey] = useState<string | null>(null);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);
  const [evalModalTarget, setEvalModalTarget] = useState<{
    group: CourseGroup;
    studentId: string;
    studentName: string;
  } | null>(null);
  const [progressCardTarget, setProgressCardTarget] = useState<{
    studentId: string;
    studentName: string;
    courseTitle: string;
    enrollment?: ClassEnrollment | null;
    lessonLogs?: LessonAttendanceLog[];
    groupEvaluations?: StudentEvaluationRecord[];
  } | null>(null);
  const [chatGroupId, setChatGroupId] = useState<string | null>(null);
  const activeChatGroup = useMemo(
    () => (chatGroupId ? academyGroups.find((g) => g.id === chatGroupId) || null : null),
    [chatGroupId, academyGroups]
  );

  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');
  const [detailTab, setDetailTab] = useState<StudentDetailTab>('attendance');
  const [filterKey, setFilterKey] = useState<AcademyDashboardFilter>('all');
  const [teacherFilterId, setTeacherFilterId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inquiriesFilter, setInquiriesFilter] = useState<'all' | SupportTicketStatus>('all');
  const [inquiryReplyDrafts, setInquiryReplyDrafts] = useState<Record<string, string>>({});

  const openInquiriesCount = useMemo(
    () => countOpenSupportTickets(academySupportTickets),
    [academySupportTickets]
  );

  const filteredInquiries = useMemo(
    () => filterSupportTicketsByStatus(academySupportTickets, inquiriesFilter),
    [academySupportTickets, inquiriesFilter]
  );

  // Student Detail Drafts
  const [packageTotalDraft, setPackageTotalDraft] = useState<number>(1);
  const [meetingLinkDraft, setMeetingLinkDraft] = useState('');
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false);
  const [scheduleDateDraft, setScheduleDateDraft] = useState('');
  const [scheduleTimeDraft, setScheduleTimeDraft] = useState('18:00');
  const [scheduleDurationDraft, setScheduleDurationDraft] = useState(60);
  const [scheduleAlertsDraft, setScheduleAlertsDraft] = useState(true);
  const [scheduleLeadDraft, setScheduleLeadDraft] = useState(30);

  // Post-trial assessment & substitute assignment drafts
  const [trialRecLevelDraft, setTrialRecLevelDraft] = useState('');
  const [trialSugPkgDraft, setTrialSugPkgDraft] = useState('');
  const [trialFollowupDraft, setTrialFollowupDraft] = useState<TrialFollowupStatus>('pending_followup');
  const [trialNotesDraft, setTrialNotesDraft] = useState('');
  const [subTeacherIdDraft, setSubTeacherIdDraft] = useState('');
  const [subDateDraft, setSubDateDraft] = useState('');
  const [groupSubTeacherDrafts, setGroupSubTeacherDrafts] = useState<Record<string, string>>({});
  const [groupSubDateDrafts, setGroupSubDateDrafts] = useState<Record<string, string>>({});

  // Follow-up & Homework Drafts
  const [targetLogId, setTargetLogId] = useState<string>('__new__');
  const [lessonSummaryDraft, setLessonSummaryDraft] = useState('');
  const [studentRatingDraft, setStudentRatingDraft] = useState<number>(5);
  const [teacherFeedbackDraft, setTeacherFeedbackDraft] = useState('');
  const [homeworkTitleDraft, setHomeworkTitleDraft] = useState('');
  const [homeworkInstructionsDraft, setHomeworkInstructionsDraft] = useState('');
  const [homeworkDueDateDraft, setHomeworkDueDateDraft] = useState('');
  const [homeworkAttachmentDraft, setHomeworkAttachmentDraft] = useState<{
    url: string;
    name: string;
    contentType: string;
  } | null>(null);
  const [clearHomeworkAttachment, setClearHomeworkAttachment] = useState(false);
  const [uploadingHwFile, setUploadingHwFile] = useState(false);
  const [hwUploadProgress, setHwUploadProgress] = useState<number | null>(null);
  const [downloadingHwId, setDownloadingHwId] = useState<string | null>(null);
  const hwFileInputRef = useRef<HTMLInputElement>(null);

  // Private Academy Dossier Drafts
  const [ledgerStatusDraft, setLedgerStatusDraft] = useState<BillingLedgerStatus>('unpaid');
  const [agreedFeeDraft, setAgreedFeeDraft] = useState<string>('0');
  const [paidAmountDraft, setPaidAmountDraft] = useState<string>('0');
  const [currencyDraft, setCurrencyDraft] = useState<string>('EGP');
  const [paymentNotesDraft, setPaymentNotesDraft] = useState('');
  const [academyAdminNotesDraft, setAcademyAdminNotesDraft] = useState('');
  const [privateAcademicNotesDraft, setPrivateAcademicNotesDraft] = useState('');
  const [nextFocusDraft, setNextFocusDraft] = useState('');

  // Teacher Modal & Bulk Assignment State
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<AcademyTeacher | null>(null);
  const [teacherNameInput, setTeacherNameInput] = useState('');
  const [teacherSpecialtyInput, setTeacherSpecialtyInput] = useState('');
  const [teacherBranchInput, setTeacherBranchInput] = useState('');
  const [teacherIdentifierInput, setTeacherIdentifierInput] = useState('');
  const [teacherLinkModeInput, setTeacherLinkModeInput] = useState<'direct' | 'invite'>('invite');
  const [teacherStatusInput, setTeacherStatusInput] = useState<AcademyTeacherStatus>('active');
  const [teacherNotesInput, setTeacherNotesInput] = useState('');
  const [teacherFormError, setTeacherFormError] = useState('');
  const [confirmDeleteTeacherId, setConfirmDeleteTeacherId] = useState<string | null>(null);
  const [copiedJoinCodeId, setCopiedJoinCodeId] = useState<string | null>(null);

  // Bulk Student/Class Assignment Modal
  const [bulkAssignTeacher, setBulkAssignTeacher] = useState<AcademyTeacher | null>(null);
  const [bulkAssignSelectedIds, setBulkAssignSelectedIds] = useState<string[]>([]);
  const [bulkAssignError, setBulkAssignError] = useState('');

  // Direct Student / Trial Modal State
  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [directType, setDirectType] = useState<EnrollmentType>('trial');
  const [directUsernameInput, setDirectUsernameInput] = useState('');
  const [directStudentUid, setDirectStudentUid] = useState('');
  const [directStudentName, setDirectStudentName] = useState('');
  const [directLookupBusy, setDirectLookupBusy] = useState(false);
  const [directListingId, setDirectListingId] = useState('');
  const [directCourseTitle, setDirectCourseTitle] = useState('');
  const [directTeacherId, setDirectTeacherId] = useState('');
  const [directDate, setDirectDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return dateToDateInputValue(d);
  });
  const [directTime, setDirectTime] = useState('18:00');
  const [directDuration, setDirectDuration] = useState(60);
  const [directPackageTotal, setDirectPackageTotal] = useState(8);
  const [directFee, setDirectFee] = useState('');
  const [directCurrency, setDirectCurrency] = useState('EGP');
  const [directMeetingUrl, setDirectMeetingUrl] = useState('');
  const [directWeeklyEnabled, setDirectWeeklyEnabled] = useState(false);
  const [directWeeklyDays, setDirectWeeklyDays] = useState<number[]>([]);
  const [directFormError, setDirectFormError] = useState('');

  // Convert Trial to Package Modal State
  const [convertTarget, setConvertTarget] = useState<ClassEnrollment | null>(null);
  const [convertSessions, setConvertSessions] = useState(8);
  const [convertAgreedFee, setConvertAgreedFee] = useState('');
  const [convertPaidAmount, setConvertPaidAmount] = useState('');
  const [convertCurrency, setConvertCurrency] = useState('EGP');
  const [convertTeacherId, setConvertTeacherId] = useState('');

  const { isBackgrounded } = useAppLifecycleState();

  // Subscribe to academy teachers roster only if not passed down from ClassroomView
  useEffect(() => {
    if (teachersProp !== undefined) {
      setFallbackTeachers([]);
      return;
    }
    if (isBackgrounded) return;
    return registerListener(
      { key: 'classroom:academy:teachers_roster', screen: 'classroom', essential: false },
      () =>
        subscribeAcademyTeachers(
          profile.uid,
          (list) => setFallbackTeachers(list),
          (err) => console.warn('Academy teachers subscription warning:', err)
        )
    );
  }, [profile.uid, teachersProp, isBackgrounded]);

  // Backfill assigned_teacher_uid onto pre-assigned enrollments and groups as soon as a teacher accepts an invite / redeems join code
  const syncedPairsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (teachers.length === 0 || (providerEnrollments.length === 0 && academyGroups.length === 0)) {
      return;
    }
    teachers.forEach((teacher) => {
      if (!teacher.teacher_uid) return;
      const needsEnrollmentSync = providerEnrollments.some(
        (enr) =>
          enr.assigned_teacher_id === teacher.id &&
          enr.assigned_teacher_uid !== teacher.teacher_uid
      );
      const needsGroupSync = academyGroups.some(
        (grp) =>
          grp.assigned_teacher_id === teacher.id &&
          grp.assigned_teacher_uid !== teacher.teacher_uid
      );
      if (!needsEnrollmentSync && !needsGroupSync) return;
      const key = `${teacher.id}:${teacher.teacher_uid}:${needsEnrollmentSync ? 'e' : ''}${needsGroupSync ? 'g' : ''}`;
      if (syncedPairsRef.current.has(key)) return;
      syncedPairsRef.current.add(key);
      void Promise.all([
        needsEnrollmentSync
          ? syncLinkedTeacherToEnrollments(profile.uid, teacher, providerEnrollments)
          : Promise.resolve(0),
        needsGroupSync
          ? syncLinkedTeacherToCourseGroups(profile.uid, teacher, academyGroups)
          : Promise.resolve(0),
      ]).catch(() => {
        syncedPairsRef.current.delete(key);
      });
    });
  }, [teachers, providerEnrollments, academyGroups, profile.uid]);

  const metrics = useMemo(
    () =>
      computeAcademyDashboardMetrics(
        teachers,
        providerEnrollments,
        logsByEnrollment,
        dossiersByEnrollment
      ),
    [teachers, providerEnrollments, logsByEnrollment, dossiersByEnrollment]
  );

  const teacherDeliveryStats = useMemo(
    () => computeTeacherDeliveryStats(teachers, providerEnrollments, logsByEnrollment),
    [teachers, providerEnrollments, logsByEnrollment]
  );

  const filteredEnrollments = useMemo(
    () =>
      filterAcademyEnrollments(
        providerEnrollments,
        {
          filter: filterKey,
          teacherFilterId,
          teachers,
          searchQuery,
        },
        logsByEnrollment,
        dossiersByEnrollment
      ),
    [providerEnrollments, filterKey, teacherFilterId, teachers, searchQuery, logsByEnrollment, dossiersByEnrollment]
  );

  const knownStudentContacts = useMemo(() => {
    const map = new Map<string, { uid: string; name: string; subtitle?: string }>();
    for (const chat of chats) {
      if (chat.provider_id === profile.uid && chat.student_id !== profile.uid) {
        map.set(chat.student_id, {
          uid: chat.student_id,
          name: chat.student_name,
          subtitle: chat.listing_title,
        });
      }
    }
    for (const enr of providerEnrollments) {
      if (enr.student_id !== profile.uid && !map.has(enr.student_id)) {
        map.set(enr.student_id, {
          uid: enr.student_id,
          name: enr.student_name,
          subtitle: enr.listing_title,
        });
      }
    }
    return Array.from(map.values());
  }, [chats, providerEnrollments, profile.uid]);

  useEffect(() => {
    if (providerEnrollments.length === 0) {
      setSelectedEnrollmentId('');
      return;
    }
    const stillVisible = filteredEnrollments.some((e) => e.id === selectedEnrollmentId);
    if (!stillVisible) {
      const next = filteredEnrollments[0] || providerEnrollments[0];
      if (next && next.id !== selectedEnrollmentId) {
        setSelectedEnrollmentId(next.id);
      }
    }
  }, [filteredEnrollments, providerEnrollments, selectedEnrollmentId]);

  const selectedEnrollment = useMemo(
    () =>
      filteredEnrollments.find((e) => e.id === selectedEnrollmentId) ||
      filteredEnrollments[0] ||
      null,
    [filteredEnrollments, selectedEnrollmentId]
  );

  const activeSelectedEnrollmentId = selectedEnrollment?.id || '';

  // Bounded Step D: subscribe only for the single selected enrollment (logs + dossier) and fetch teacher note on demand
  useEffect(() => {
    if (!activeSelectedEnrollmentId || isBackgrounded) return;
    let cancelled = false;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      registerListener(
        {
          key: 'classroom:academy:selected_lesson_logs',
          screen: 'classroom',
          essential: false,
        },
        () =>
          subscribeEnrollmentLessonLogs(
            activeSelectedEnrollmentId,
            (logs) =>
              setLogsByEnrollment((prev) => ({ ...prev, [activeSelectedEnrollmentId]: logs })),
            (err) =>
              console.warn(
                'Academy selected lesson logs listener warning:',
                activeSelectedEnrollmentId,
                err
              )
          )
      )
    );
    unsubs.push(
      registerListener(
        {
          key: 'classroom:academy:selected_dossier',
          screen: 'classroom',
          essential: false,
        },
        () =>
          subscribeTeacherStudentDossier(
            activeSelectedEnrollmentId,
            (dossier) =>
              setDossiersByEnrollment((prev) => ({
                ...prev,
                [activeSelectedEnrollmentId]: dossier ?? undefined,
              })),
            (err) =>
              console.warn(
                'Academy selected dossier listener warning:',
                activeSelectedEnrollmentId,
                err
              )
          )
      )
    );

    void fetchTeacherAcademicNote(activeSelectedEnrollmentId)
      .then((note) => {
        if (!cancelled) {
          setTeacherNotesByEnrollment((prev) => ({
            ...prev,
            [activeSelectedEnrollmentId]: note ?? undefined,
          }));
        }
      })
      .catch((err) => {
        console.warn('Academy selected teacher note fetch warning:', activeSelectedEnrollmentId, err);
      });

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeSelectedEnrollmentId, isBackgrounded]);

  const selectedLogs = useMemo(
    () => (selectedEnrollment ? logsByEnrollment[selectedEnrollment.id] || [] : []),
    [selectedEnrollment, logsByEnrollment]
  );

  const selectedDossier = selectedEnrollment
    ? dossiersByEnrollment[selectedEnrollment.id]
    : undefined;

  const selectedTeacherNote = selectedEnrollment
    ? teacherNotesByEnrollment[selectedEnrollment.id]
    : undefined;

  const resetFollowUpDrafts = (nextId: string) => {
    setTargetLogId(nextId);
    setLessonSummaryDraft('');
    setStudentRatingDraft(5);
    setTeacherFeedbackDraft('');
    setHomeworkTitleDraft('');
    setHomeworkInstructionsDraft('');
    setHomeworkDueDateDraft('');
    setHomeworkAttachmentDraft(null);
    setClearHomeworkAttachment(false);
  };

  const loadFollowUpLogIntoDraft = (log: LessonAttendanceLog) => {
    setTargetLogId(log.id);
    setLessonSummaryDraft(log.lesson_summary || '');
    setStudentRatingDraft(log.student_rating || 5);
    setTeacherFeedbackDraft(log.teacher_feedback || '');
    setHomeworkTitleDraft(log.homework_title || '');
    setHomeworkInstructionsDraft(log.homework_instructions || '');
    setHomeworkDueDateDraft(
      log.homework_due_at ? dateToDateInputValue(log.homework_due_at) : ''
    );
    setHomeworkAttachmentDraft(
      log.homework_attachment_url
        ? {
            url: log.homework_attachment_url,
            name: log.homework_attachment_name || 'homework',
            contentType: log.homework_attachment_type || 'application/octet-stream',
          }
        : null
    );
    setClearHomeworkAttachment(false);
  };

  const initializedFollowUpLogRef = useRef<string>('');

  useEffect(() => {
    if (!selectedEnrollment) return;
    setPackageTotalDraft(Math.max(1, selectedEnrollment.package_total_sessions || 1));
    setMeetingLinkDraft('');
    setScheduleEditorOpen(false);
    setScheduleDateDraft(dateToDateInputValue(selectedEnrollment.scheduled_time));
    setScheduleTimeDraft(dateToTimeInputValue(selectedEnrollment.scheduled_time) || '18:00');
    setScheduleDurationDraft(selectedEnrollment.duration_minutes || 60);
    setScheduleAlertsDraft(selectedEnrollment.alerts_enabled !== false);
    setScheduleLeadDraft(selectedEnrollment.reminder_minutes_before ?? 30);
    setTrialRecLevelDraft(selectedEnrollment.trial_recommended_level || '');
    setTrialSugPkgDraft(selectedEnrollment.trial_suggested_package || '');
    setTrialFollowupDraft(selectedEnrollment.trial_followup_status || 'pending_followup');
    setTrialNotesDraft(selectedEnrollment.trial_assessment_notes || '');
    setSubTeacherIdDraft(selectedEnrollment.substitute_teacher_id || '');
    setSubDateDraft(
      selectedEnrollment.substitute_session_date ||
        formatLocalDateKey(selectedEnrollment.scheduled_time)
    );
    setActionError('');
    setActionSuccess('');

    initializedFollowUpLogRef.current = '';
    const logs = logsByEnrollment[selectedEnrollment.id];
    if (Array.isArray(logs)) {
      initializedFollowUpLogRef.current = selectedEnrollment.id;
      const needsFollowUp = logs.find(
        (l) => l.attendance === 'present' && !hasLessonFollowUpContent(l)
      );
      const defaultLog = needsFollowUp || logs[0] || null;
      if (defaultLog) {
        loadFollowUpLogIntoDraft(defaultLog);
      } else {
        resetFollowUpDrafts('__new__');
      }
    } else {
      resetFollowUpDrafts('__new__');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEnrollment?.id]);

  useEffect(() => {
    if (!selectedEnrollment) return;
    if (initializedFollowUpLogRef.current === selectedEnrollment.id) return;
    const logs = logsByEnrollment[selectedEnrollment.id];
    if (!Array.isArray(logs)) return;
    initializedFollowUpLogRef.current = selectedEnrollment.id;
    const needsFollowUp = logs.find(
      (l) => l.attendance === 'present' && !hasLessonFollowUpContent(l)
    );
    const defaultLog = needsFollowUp || logs[0] || null;
    if (defaultLog) {
      loadFollowUpLogIntoDraft(defaultLog);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEnrollment?.id, selectedLogs]);

  useEffect(() => {
    if (!selectedEnrollment) return;
    if (selectedDossier) {
      setLedgerStatusDraft(selectedDossier.payment_ledger_status);
      setAgreedFeeDraft(String(selectedDossier.agreed_fee ?? 0));
      setPaidAmountDraft(String(selectedDossier.paid_amount ?? 0));
      setCurrencyDraft(selectedDossier.currency || 'EGP');
      setPaymentNotesDraft(selectedDossier.payment_notes || '');
      setAcademyAdminNotesDraft(selectedDossier.academy_admin_notes || '');
      setPrivateAcademicNotesDraft(selectedDossier.private_academic_notes || '');
      setNextFocusDraft(selectedDossier.next_focus_topic || '');
    } else {
      setLedgerStatusDraft(
        selectedEnrollment.payment_status === 'approved' ? 'paid' : 'unpaid'
      );
      setAgreedFeeDraft('0');
      setPaidAmountDraft('0');
      setCurrencyDraft('EGP');
      setPaymentNotesDraft('');
      setAcademyAdminNotesDraft('');
      setPrivateAcademicNotesDraft('');
      setNextFocusDraft('');
    }
  }, [selectedEnrollment?.id, selectedDossier]);

  const showSuccess = (msg: string) => {
    setActionSuccess(msg);
    window.setTimeout(() => {
      setActionSuccess((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const openAddTeacherModal = () => {
    setEditingTeacher(null);
    setTeacherNameInput('');
    setTeacherSpecialtyInput('');
    setTeacherBranchInput('');
    setTeacherIdentifierInput('');
    setTeacherLinkModeInput('invite');
    setTeacherStatusInput('active');
    setTeacherNotesInput('');
    setTeacherFormError('');
    setTeacherModalOpen(true);
  };

  const openEditTeacherModal = (teacher: AcademyTeacher) => {
    setEditingTeacher(teacher);
    setTeacherNameInput(teacher.teacher_name);
    setTeacherSpecialtyInput(teacher.specialty);
    setTeacherBranchInput(teacher.branch_name || '');
    setTeacherIdentifierInput(
      teacher.teacher_username
        ? `@${teacher.teacher_username}`
        : teacher.teacher_uid || teacher.invited_uid || ''
    );
    setTeacherLinkModeInput(teacher.invite_status === 'invited' && !teacher.teacher_uid ? 'invite' : 'direct');
    setTeacherStatusInput(teacher.status);
    setTeacherNotesInput(teacher.private_notes || '');
    setTeacherFormError('');
    setTeacherModalOpen(true);
  };

  const handleCopyJoinCode = async (teacherId: string, code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      }
      setCopiedJoinCodeId(teacherId);
      window.setTimeout(() => {
        setCopiedJoinCodeId((prev) => (prev === teacherId ? null : prev));
      }, 2500);
      showSuccess(t('joinCodeCopiedMsg'));
    } catch {
      showSuccess(code);
    }
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setTeacherFormError('');
    setBusyAction('save_teacher');
    try {
      if (editingTeacher) {
        await updateAcademyTeacher({
          existingTeacher: editingTeacher,
          academy: profile,
          teacherName: teacherNameInput,
          specialty: teacherSpecialtyInput,
          branchName: teacherBranchInput,
          teacherIdentifier: teacherIdentifierInput,
          linkMode: teacherLinkModeInput,
          status: teacherStatusInput,
          privateNotes: teacherNotesInput,
        });
      } else {
        await createAcademyTeacher({
          academy: profile,
          teacherName: teacherNameInput,
          specialty: teacherSpecialtyInput,
          branchName: teacherBranchInput,
          teacherIdentifier: teacherIdentifierInput,
          linkMode: teacherLinkModeInput,
          status: teacherStatusInput,
          privateNotes: teacherNotesInput,
        });
      }
      setTeacherModalOpen(false);
      showSuccess(t('teacherProfileSavedSuccess'));
    } catch (err) {
      setTeacherFormError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleTeacherStatus = async (teacher: AcademyTeacher) => {
    if (busyAction) return;
    const nextStatus: AcademyTeacherStatus = teacher.status === 'active' ? 'inactive' : 'active';
    setActionError('');
    setBusyAction(`toggle_tch_${teacher.id}`);
    try {
      await updateAcademyTeacher({
        existingTeacher: teacher,
        academy: profile,
        teacherName: teacher.teacher_name,
        specialty: teacher.specialty,
        branchName: teacher.branch_name || '',
        teacherIdentifier: teacher.teacher_username
          ? `@${teacher.teacher_username}`
          : teacher.teacher_uid || teacher.invited_uid || '',
        linkMode: teacher.invite_status === 'invited' && !teacher.teacher_uid ? 'invite' : 'direct',
        status: nextStatus,
        privateNotes: teacher.private_notes || '',
      });
      showSuccess(
        nextStatus === 'active'
          ? t('teacherActivatedNotice', { name: teacher.teacher_name })
          : t('teacherPausedNotice', { name: teacher.teacher_name })
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenBulkAssignModal = (teacher: AcademyTeacher) => {
    const currentlyAssigned = providerEnrollments
      .filter((enr) => doesEnrollmentBelongToTeacher(enr, teacher))
      .map((enr) => enr.id);
    setBulkAssignTeacher(teacher);
    setBulkAssignSelectedIds(currentlyAssigned);
    setBulkAssignError('');
  };

  const handleSaveBulkAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkAssignTeacher || busyAction) return;
    setBulkAssignError('');
    setBusyAction('bulk_assign');
    try {
      const selectedSet = new Set(bulkAssignSelectedIds);
      for (const enr of providerEnrollments) {
        const wasAssigned = doesEnrollmentBelongToTeacher(enr, bulkAssignTeacher);
        const isNowSelected = selectedSet.has(enr.id);
        if (isNowSelected && !wasAssigned) {
          await assignTeacherToEnrollment({
            enrollment: enr,
            academy: profile,
            teacher: bulkAssignTeacher,
          });
        } else if (!isNowSelected && wasAssigned) {
          await assignTeacherToEnrollment({
            enrollment: enr,
            academy: profile,
            teacher: null,
          });
        }
      }
      setBulkAssignTeacher(null);
      showSuccess(t('bulkAssignmentsSavedMsg'));
    } catch (err) {
      setBulkAssignError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenTeacherChat = async (teacher: AcademyTeacher) => {
    if (!teacher.teacher_uid || !onOpenChat || busyAction) return;
    setActionError('');
    setBusyAction(`chat_tch_${teacher.id}`);
    try {
      const chatId = await startOrOpenAcademyTeacherChat({
        academyUid: profile.uid,
        academyName: profile.full_name,
        teacherUid: teacher.teacher_uid,
        teacherName: teacher.teacher_name,
        currentUser: profile,
      });
      onOpenChat(chatId);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteTeacher = async (teacher: AcademyTeacher) => {
    if (busyAction) return;
    setActionError('');
    setBusyAction(`del_tch_${teacher.id}`);
    try {
      await deleteAcademyTeacher(teacher);
      setConfirmDeleteTeacherId(null);
      if (teacherFilterId === teacher.id) setTeacherFilterId('all');
      showSuccess(t('teacherRemovedNotice'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignTeacher = async (teacherId: string) => {
    if (!selectedEnrollment || busyAction) return;
    const teacherObj = teacherId ? teachers.find((tItem) => tItem.id === teacherId) ?? null : null;
    setActionError('');
    setBusyAction('assign_teacher');
    try {
      await assignTeacherToEnrollment({
        enrollment: selectedEnrollment,
        academy: profile,
        teacher: teacherObj,
      });
      showSuccess(t('assignSuccessMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignEnrollmentSubstitute = async (clear = false) => {
    if (!selectedEnrollment || busyAction) return;
    const subTeacher = clear
      ? null
      : teachers.find((tItem) => tItem.id === subTeacherIdDraft) ?? null;
    if (!clear && !subTeacher) return;
    setActionError('');
    setBusyAction('assign_sub');
    try {
      await assignSubstituteToEnrollment({
        enrollment: selectedEnrollment,
        academy: profile,
        substituteTeacher: subTeacher,
        sessionDate: subDateDraft || formatLocalDateKey(selectedEnrollment.scheduled_time),
      });
      if (clear) setSubTeacherIdDraft('');
      showSuccess(clear ? t('substituteClearedMsg') : t('substituteAssignedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignGroupSubstitute = async (group: CourseGroup, clear = false) => {
    if (busyAction) return;
    const selectedTeacherId = groupSubTeacherDrafts[group.id] ?? group.substitute_teacher_id ?? '';
    const subTeacher = clear
      ? null
      : teachers.find((tItem) => tItem.id === selectedTeacherId) ?? null;
    if (!clear && !subTeacher) return;
    const sessionDate =
      groupSubDateDrafts[group.id] ??
      group.substitute_session_date ??
      (group.next_session_at
        ? formatLocalDateKey(group.next_session_at)
        : formatLocalDateKey(new Date()));
    setActionError('');
    setBusyAction(`assign_grp_sub_${group.id}`);
    try {
      await assignSubstituteToCourseGroup({
        group,
        academy: profile,
        substituteTeacher: subTeacher,
        sessionDate,
      });
      if (clear) {
        setGroupSubTeacherDrafts((prev) => ({ ...prev, [group.id]: '' }));
      }
      showSuccess(clear ? t('substituteClearedMsg') : t('substituteAssignedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveTrialAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction('trial_assess');
    try {
      await saveEnrollmentTrialAssessment({
        enrollment: selectedEnrollment,
        actor: profile,
        recommendedLevel: trialRecLevelDraft,
        suggestedPackage: trialSugPkgDraft,
        followupStatus: trialFollowupDraft,
        notes: trialNotesDraft,
      });
      showSuccess(t('trialAssessmentSavedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleLookupDirectStudent = async () => {
    if (!directUsernameInput.trim() || directLookupBusy) return;
    setDirectFormError('');
    setDirectLookupBusy(true);
    try {
      const res = await lookupUserByUsername(directUsernameInput.trim());
      if (!res) {
        setDirectFormError(t('studentUsernameNotFoundError'));
        return;
      }
      if (res.uid === profile.uid) {
        setDirectFormError(t('cannotEnrollSelfAcademyError'));
        return;
      }
      setDirectStudentUid(res.uid);
      setDirectStudentName(res.full_name);
    } catch (err) {
      setDirectFormError(formatFirestoreUiError(err, lang));
    } finally {
      setDirectLookupBusy(false);
    }
  };

  const directCandidateSchedule = useMemo(() => {
    const teacherObj = directTeacherId
      ? teachers.find((tItem) => tItem.id === directTeacherId) ?? null
      : null;
    const baseScheduled = combineDateAndTime(directDate, directTime);
    if (!baseScheduled) {
      return { sessions: [] as ScheduledSessionItem[], conflicts: [] as ReturnType<typeof detectScheduleConflicts> };
    }
    const useRecurring =
      directType === 'package' && directWeeklyEnabled && directWeeklyDays.length > 0;
    const sessions: ScheduledSessionItem[] = useRecurring
      ? generateWeeklySessionOccurrences({
          weekdays: directWeeklyDays,
          time: directTime,
          durationMinutes: directDuration,
          totalSessions: directPackageTotal,
          startDate: directDate,
        })
      : [
          {
            id: 'ses_1',
            session_number: 1,
            scheduled_at: baseScheduled,
            duration_minutes: Math.max(15, Number(directDuration) || 60),
            status: 'scheduled',
          },
        ];

    const conflicts = detectScheduleConflicts({
      candidateSessions: sessions,
      providerId: profile.uid,
      studentId: directStudentUid || undefined,
      assignedTeacherUid: teacherObj?.teacher_uid,
      assignedTeacherId: teacherObj?.id,
      allEnrollments: providerEnrollments,
    });

    return { sessions, conflicts };
  }, [
    directType,
    directWeeklyEnabled,
    directWeeklyDays,
    directDate,
    directTime,
    directDuration,
    directPackageTotal,
    directTeacherId,
    directStudentUid,
    teachers,
    profile.uid,
    providerEnrollments,
  ]);

  const handleCreateDirectEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    if (!directStudentUid || !directStudentName) {
      setDirectFormError(t('studentRequiredErr'));
      return;
    }
    const scheduled = combineDateAndTime(directDate, directTime);
    if (!scheduled) {
      setDirectFormError(t('invalidScheduleStartOrTimeError'));
      return;
    }
    if (directType === 'package' && directWeeklyEnabled && directWeeklyDays.length === 0) {
      setDirectFormError(t('selectAtLeastOneDayErr'));
      return;
    }
    const teacherObj = directTeacherId
      ? teachers.find((tItem) => tItem.id === directTeacherId) ?? null
      : null;

    const useRecurring =
      directType === 'package' && directWeeklyEnabled && directWeeklyDays.length > 0;
    const weeklyConfig: WeeklyScheduleConfig | undefined = useRecurring
      ? {
          enabled: true,
          weekdays: directWeeklyDays,
          time: directTime,
          duration_minutes: Math.max(15, Math.min(480, Math.round(Number(directDuration) || 60))),
          start_date: directDate,
        }
      : undefined;
    const generatedSessions = useRecurring ? directCandidateSchedule.sessions : undefined;
    const firstScheduled =
      generatedSessions && generatedSessions.length > 0
        ? generatedSessions[0].scheduled_at
        : scheduled;

    setDirectFormError('');
    setBusyAction('create_direct');
    try {
      const newId = await createDirectAcademyEnrollment({
        academy: profile,
        studentUid: directStudentUid,
        studentName: directStudentName,
        listingId: directListingId || undefined,
        listingTitle: directCourseTitle.trim() || (directType === 'trial' ? t('enrollmentTypeTrial') : t('enrollmentTypePackage')),
        enrollmentType: directType,
        packageTotalSessions: directType === 'trial' ? 1 : directPackageTotal,
        scheduledTime: firstScheduled,
        durationMinutes: directDuration,
        assignedTeacher: teacherObj,
        agreedFee: directFee.trim() ? Number(directFee) || 0 : undefined,
        currency: directCurrency || 'EGP',
        initialMeetingUrl: directMeetingUrl.trim() || undefined,
        weeklySchedule: weeklyConfig,
        scheduledSessions: generatedSessions,
      });
      setDirectModalOpen(false);
      setMainTab('students');
      setSelectedEnrollmentId(newId);
      setDirectUsernameInput('');
      setDirectStudentUid('');
      setDirectStudentName('');
      setDirectCourseTitle('');
      setDirectMeetingUrl('');
      setDirectFee('');
      setDirectWeeklyEnabled(false);
      setDirectWeeklyDays([]);
      showSuccess(t('directEnrollmentCreatedSuccess'));
    } catch (err) {
      setDirectFormError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleTrialStatusChange = async (enr: ClassEnrollment, status: TrialStatus) => {
    if (busyAction) return;
    setActionError('');
    setBusyAction(`trial_${status}`);
    try {
      await updateEnrollmentTrialStatus({
        enrollment: enr,
        actorUid: profile.uid,
        trialStatus: status,
      });
      showSuccess(t('trialStatusUpdatedSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const openConvertModal = (enr: ClassEnrollment) => {
    setConvertTarget(enr);
    setConvertSessions(Math.max(4, enr.package_total_sessions && enr.package_total_sessions > 1 ? enr.package_total_sessions : 8));
    setConvertAgreedFee('');
    setConvertPaidAmount('');
    setConvertCurrency('EGP');
    setConvertTeacherId(enr.assigned_teacher_id || '');
  };

  const handleConfirmConvertTrial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget || busyAction) return;
    const teacherObj = convertTeacherId
      ? teachers.find((tItem) => tItem.id === convertTeacherId) ?? null
      : null;

    setActionError('');
    setBusyAction('convert_trial');
    try {
      await convertTrialEnrollmentToPackage({
        enrollment: convertTarget,
        academy: profile,
        packageTotalSessions: convertSessions,
        agreedFee: convertAgreedFee.trim() ? Number(convertAgreedFee) || 0 : undefined,
        paidAmount: convertPaidAmount.trim() ? Number(convertPaidAmount) || 0 : 0,
        currency: convertCurrency || 'EGP',
        assignedTeacher: teacherObj,
      });
      setConvertTarget(null);
      showSuccess(t('trialConvertedToPackageSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePackage = async () => {
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction('package');
    try {
      await updateEnrollmentPackageTotal({
        enrollment: selectedEnrollment,
        providerUid: profile.uid,
        packageTotalSessions: packageTotalDraft,
      });
      showSuccess(t('packageTotalUpdatedSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordManualAttendance = async (attendance: LessonAttendanceValue) => {
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction(`manual_${attendance}`);
    try {
      await recordManualSessionAttendance({
        enrollment: selectedEnrollment,
        provider: profile,
        attendance,
        currentLogs: selectedLogs,
      });
      showSuccess(t('manualSessionRecordedSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleLogAttendance = async (
    log: LessonAttendanceLog,
    nextStatus: LessonAttendanceValue
  ) => {
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction(`log_${log.id}`);
    try {
      await updateLessonLogAttendance({
        enrollment: selectedEnrollment,
        providerUid: profile.uid,
        log,
        attendance: nextStatus,
        currentLogs: selectedLogs,
      });
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveLink = async () => {
    if (!selectedEnrollment || !meetingLinkDraft.trim() || busyAction) return;
    setActionError('');
    setBusyAction('link');
    try {
      await saveEncryptedMeetingLink(selectedEnrollment, meetingLinkDraft.trim(), {
        sender: profile,
        lang,
      });
      setMeetingLinkDraft('');
      showSuccess(t('linkUploadedSentMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveMonitorOrGroupLink = async (item: DailySessionMonitorItem) => {
    const key = item.key;
    const draft = (monitorLinkDrafts[key] || '').trim();
    if (!draft || savingMonitorKey) return;
    setActionError('');
    setSavingMonitorKey(key);
    try {
      if (item.sourceType === 'course_group') {
        const grp = academyGroups.find((g) => g.id === item.sourceId);
        if (!grp) throw new Error('Group not found.');
        await saveCourseGroupEncryptedMeetingLink({
          group: grp,
          sender: profile,
          rawUrl: draft,
          lang,
        });
      } else {
        const enr = providerEnrollments.find((e) => e.id === item.sourceId);
        if (!enr) throw new Error('Session not found.');
        await saveEncryptedMeetingLink(enr, draft, {
          sender: profile,
          lang,
          sessionId: item.sessionId,
        });
      }
      setMonitorLinkDrafts((prev) => ({ ...prev, [key]: '' }));
      showSuccess(t('linkUploadedSentMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setSavingMonitorKey(null);
    }
  };

  const handleSaveDirectGroupLink = async (grp: CourseGroup) => {
    const key = `group:${grp.id}`;
    const draft = (monitorLinkDrafts[key] || '').trim();
    if (!draft || savingMonitorKey) return;
    setActionError('');
    setSavingMonitorKey(key);
    try {
      await saveCourseGroupEncryptedMeetingLink({
        group: grp,
        sender: profile,
        rawUrl: draft,
        lang,
      });
      setMonitorLinkDrafts((prev) => ({ ...prev, [key]: '' }));
      showSuccess(t('linkUploadedSentMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setSavingMonitorKey(null);
    }
  };

  const getSupportCategoryLabel = (cat: SupportTicketCategory): string => {
    switch (cat) {
      case 'technical_issue':
        return t('supportCategoryTechnical');
      case 'schedule_change':
        return t('supportCategorySchedule');
      case 'package_renewal':
        return t('supportCategoryRenewal');
      default:
        return t('supportCategoryOther');
    }
  };

  const handleReplySupportTicket = async (ticket: SupportTicket) => {
    const draft = (inquiryReplyDrafts[ticket.id] || '').trim();
    if (!draft || busyAction !== null) return;
    setActionError('');
    setBusyAction(`reply_ticket_${ticket.id}`);
    try {
      await replySupportTicket({
        ticket,
        admin: profile,
        replyText: draft,
        resolveNow: false,
        lang,
      });
      setInquiryReplyDrafts((prev) => ({ ...prev, [ticket.id]: '' }));
      showSuccess(t('academyInquiriesRepliedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleSupportTicketStatus = async (ticket: SupportTicket) => {
    if (busyAction !== null) return;
    const nextStatus: SupportTicketStatus = ticket.status === 'open' ? 'resolved' : 'open';
    setActionError('');
    setBusyAction(`status_ticket_${ticket.id}`);
    try {
      await updateSupportTicketStatus({
        ticket,
        admin: profile,
        status: nextStatus,
        lang,
      });
      showSuccess(t('academyInquiriesUpdatedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectHwFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedEnrollment) return;
    setActionError('');
    setUploadingHwFile(true);
    setHwUploadProgress(0);
    try {
      const uploaded = await uploadAttachmentToStorage('homework_files', profile.uid, file, {
        allowedUserId: selectedEnrollment.student_id,
        secondaryAllowedUserId: selectedEnrollment.assigned_teacher_uid,
        onProgress: (pct) => setHwUploadProgress(pct),
      });
      setHomeworkAttachmentDraft({
        url: uploaded.url,
        name: uploaded.name,
        contentType: uploaded.contentType,
      });
      setClearHomeworkAttachment(false);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setUploadingHwFile(false);
      setHwUploadProgress(null);
    }
  };

  const handleSaveFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction || uploadingHwFile) return;

    if (
      !lessonSummaryDraft.trim() &&
      !homeworkTitleDraft.trim() &&
      !teacherFeedbackDraft.trim()
    ) {
      setActionError(t('followupRequiredFieldsError'));
      return;
    }

    setActionError('');
    setBusyAction('followup');
    try {
      const existingTarget =
        targetLogId !== '__new__'
          ? selectedLogs.find((l) => l.id === targetLogId) ?? null
          : null;
      const dueDate = homeworkDueDateDraft
        ? new Date(`${homeworkDueDateDraft}T23:59:00`)
        : null;

      const savedId = await saveLessonFollowUp({
        enrollment: selectedEnrollment,
        provider: profile,
        targetLog: existingTarget,
        currentLogs: selectedLogs,
        lessonSummary: lessonSummaryDraft,
        studentRating: studentRatingDraft,
        teacherFeedback: teacherFeedbackDraft,
        homeworkTitle: homeworkTitleDraft,
        homeworkInstructions: homeworkInstructionsDraft,
        homeworkDueAt: dueDate,
        homeworkAttachment: homeworkAttachmentDraft,
        clearHomeworkAttachment,
        notifyStudent: true,
      });
      setTargetLogId(savedId);
      showSuccess(t('followupSavedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePrivateDossier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction) return;
    setActionError('');
    setBusyAction('dossier');
    try {
      await saveTeacherStudentDossier({
        enrollment: selectedEnrollment,
        providerUid: profile.uid,
        paymentLedgerStatus: ledgerStatusDraft,
        agreedFee: Number(agreedFeeDraft) || 0,
        paidAmount: Number(paidAmountDraft) || 0,
        currency: currencyDraft,
        paymentNotes: paymentNotesDraft,
        academyAdminNotes: academyAdminNotesDraft,
        privateAcademicNotes: privateAcademicNotesDraft,
        nextFocusTopic: nextFocusDraft,
      });
      showSuccess(t('dossierSavedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadAttachment = async (
    logId: string,
    url: string,
    fileName?: string
  ) => {
    setActionError('');
    setDownloadingHwId(logId);
    try {
      await downloadAttachment(url, fileName || 'homework');
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('downloadHomeworkFileError')
      );
    } finally {
      setDownloadingHwId((prev) => (prev === logId ? null : prev));
    }
  };

  const balancePreview = computePaymentBalance(
    Number(agreedFeeDraft) || 0,
    Number(paidAmountDraft) || 0
  );

  const selectedStats = selectedEnrollment
    ? computePackageStats(selectedEnrollment, selectedLogs)
    : null;

  const filterChips: Array<{ key: AcademyDashboardFilter; label: string }> = [
    { key: 'all', label: t('filterAll') },
    { key: 'consecutive_absences', label: t('filterConsecutiveAbsences') },
    { key: 'renewal_alerts', label: t('filterRenewalAlerts') },
    { key: 'trials', label: t('filterTrials') },
    { key: 'unassigned', label: t('filterUnassigned') },
    { key: 'needs_followup', label: t('filterNeedsFollowup') },
    { key: 'low_package', label: t('filterLowPackage') },
    { key: 'payment_due', label: t('filterPaymentDue') },
    { key: 'pending_approval', label: t('filterPendingApproval') },
  ];

  const lowBalanceEnrollments = useMemo(() => {
    return providerEnrollments.filter((enr) => {
      if (enr.attendance_status === 'completed') return false;
      const stats = computePackageStats(enr, logsByEnrollment[enr.id]);
      return stats.isLowBalance;
    });
  }, [providerEnrollments, logsByEnrollment]);

  const maxTeacherDelivered = useMemo(
    () => Math.max(1, ...teacherDeliveryStats.map((s) => s.deliveredSessionsCount)),
    [teacherDeliveryStats]
  );

  const qualitySummary = useMemo(
    () => computeAcademyQualitySummary(academyQualityFeedback),
    [academyQualityFeedback]
  );

  const linkedActiveTeachers = useMemo(
    () => teachers.filter((tItem) => Boolean(tItem.teacher_uid) && tItem.status === 'active'),
    [teachers]
  );

  return (
    <section
      aria-label={t('academyDashTitle')}
      className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 min-w-0"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              {t('academyDashTitle')}
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {t('academyDashSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMainTab('teachers');
              openAddTeacherModal();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4 text-teal-700" />
            <span>{t('addTeacherBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDirectFormError('');
              setDirectModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{t('addTrialOrStudentBtn')}</span>
          </button>
        </div>
      </div>

      {/* 4 Compact KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiActiveTeachers')}</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
            {metrics.activeTeachersCount}
            <span className="text-xs font-normal text-slate-500 ms-1">
              / {metrics.totalTeachersCount}
            </span>
          </p>
        </div>
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiDeliveredSessions')}</p>
          <p className="text-xl font-bold text-teal-700 tabular-nums mt-0.5">
            {metrics.totalDeliveredSessions}
          </p>
        </div>
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiTrialConversion')}</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
            {metrics.trials.conversionRatePercent}%
            <span className="text-xs font-normal text-slate-500 ms-1.5">
              ({metrics.trials.convertedTrials}/{metrics.trials.totalTrials})
            </span>
          </p>
        </div>
        <div className="bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('kpiRemainingSessions')}</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
            {metrics.totalRemainingSessions}
          </p>
        </div>
      </div>

      {/* Continuity, Package Renewal & Missing Session Link / Evaluation Alerts Banner */}
      {(metrics.consecutiveAbsencesCount > 0 ||
        metrics.renewalAlertsCount > 0 ||
        monitorSummary.approachingCount > 0 ||
        monitorSummary.pastMissingEvalCount > 0) && (
        <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{t('continuityAlertsBannerTitle')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {monitorSummary.approachingCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMainTab('monitoring');
                  setMonitorFilter('approaching');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 border border-rose-300 text-rose-900 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>{t('approachingMissingLinkAlert')}</span>
                <span className="tabular-nums">({monitorSummary.approachingCount})</span>
              </button>
            )}
            {monitorSummary.pastMissingEvalCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMainTab('monitoring');
                  setMonitorFilter('missing_eval');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <ClipboardCheck className="w-3 h-3" />
                <span>{t('pastSessionMissingEvalAlert')}</span>
                <span className="tabular-nums">({monitorSummary.pastMissingEvalCount})</span>
              </button>
            )}
            {metrics.consecutiveAbsencesCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMainTab('students');
                  setFilterKey('consecutive_absences');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 border border-rose-200 text-rose-900 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>{t('filterConsecutiveAbsences')}</span>
                <span className="tabular-nums">({metrics.consecutiveAbsencesCount})</span>
              </button>
            )}
            {metrics.renewalAlertsCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMainTab('students');
                  setFilterKey('renewal_alerts');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[11px] font-bold cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t('filterRenewalAlerts')}</span>
                <span className="tabular-nums">({metrics.renewalAlertsCount})</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Console Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-100">
        <button
          type="button"
          onClick={() => setMainTab('students')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            mainTab === 'students'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>
            {t('academyTabStudents')} ({providerEnrollments.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMainTab('monitoring')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            mainTab === 'monitoring'
              ? 'bg-slate-900 text-white'
              : monitorSummary.approachingCount > 0 || monitorSummary.pastMissingEvalCount > 0
              ? 'bg-amber-50 text-amber-950 border border-amber-300 hover:bg-amber-100'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>{t('teacherSessionMonitoringTab')}</span>
          <span className="tabular-nums">({monitorSummary.total})</span>
          {monitorSummary.approachingCount + monitorSummary.pastMissingEvalCount > 0 && (
            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold tabular-nums">
              {monitorSummary.approachingCount + monitorSummary.pastMissingEvalCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMainTab('groups')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            mainTab === 'groups'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>
            {t('academyGroupsTabLabel')} ({academyGroups.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMainTab('teachers')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            mainTab === 'teachers'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>
            {t('academyTabTeachers')} ({teachers.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMainTab('inquiries')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            mainTab === 'inquiries'
              ? 'bg-slate-900 text-white'
              : openInquiriesCount > 0
              ? 'bg-amber-50 text-amber-950 border border-amber-300 hover:bg-amber-100'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <LifeBuoy className="w-3.5 h-3.5" />
          <span>{t('academyInquiriesTab')}</span>
          <span className="tabular-nums">({academySupportTickets.length})</span>
          {openInquiriesCount > 0 && (
            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-amber-700 text-white text-[10px] font-bold tabular-nums">
              {openInquiriesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMainTab('summary')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            mainTab === 'summary'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>{t('academyTabSummary')}</span>
        </button>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span className="break-words">{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: STUDENTS, TRIALS, ASSIGNED TEACHERS & PACKAGES             */}
      {/* ================================================================= */}
      {mainTab === 'students' && (
        <div className="space-y-4">
          {/* Search, Teacher Dropdown & Status Filter Chips */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row gap-2 flex-1 min-w-0">
              <div className="relative flex-1 max-w-sm min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('searchStudentsPlaceholder')}
                  className="w-full ps-9 pe-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
                />
              </div>

              <select
                value={teacherFilterId}
                onChange={(e) => setTeacherFilterId(e.target.value)}
                aria-label={t('assignTeacherLabel')}
                className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 text-slate-800 font-semibold"
              >
                <option value="all">{t('allTeachersFilter')}</option>
                {teachers.map((tItem) => (
                  <option key={tItem.id} value={tItem.id}>
                    {tItem.teacher_name} ({tItem.specialty})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {filterChips.map((chip) => {
                const active = filterKey === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setFilterKey(chip.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {providerEnrollments.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-700">
                {t('noAcademyEnrollmentsYetMsg')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setDirectFormError('');
                  setDirectModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('addTrialOrStudentBtn')}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Roster */}
              <div className="lg:col-span-5 border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden bg-white">
                {filteredEnrollments.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {t('noFilterMatchesMsg')}
                  </div>
                ) : (
                  filteredEnrollments.map((enr) => {
                    const isSelected = selectedEnrollment?.id === enr.id;
                    const logs = logsByEnrollment[enr.id];
                    const dossier = dossiersByEnrollment[enr.id];
                    const stats = computePackageStats(enr, logs);
                    const isTrial = isTrialEnrollment(enr);
                    const alertInfo = getEnrollmentContinuityAlert(enr, logs);

                    const ledgerLabel =
                      enr.payment_status === 'pending_approval'
                        ? t('paymentStatusPending')
                        : dossier?.payment_ledger_status === 'partial'
                        ? t('billingPartial')
                        : dossier?.payment_ledger_status === 'unpaid'
                        ? t('billingUnpaid')
                        : t('billingPaid');

                    return (
                      <div
                        key={enr.id}
                        onClick={() => setSelectedEnrollmentId(enr.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedEnrollmentId(enr.id);
                          }
                        }}
                        className={`p-3.5 transition-colors cursor-pointer space-y-2 ${
                          isSelected ? 'bg-teal-50/70' : 'bg-white hover:bg-slate-50/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p dir="auto" className="text-sm font-bold text-slate-900 truncate">
                                {enr.student_name}
                              </p>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                  isTrial
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-teal-50 border border-teal-200 text-teal-800'
                                }`}
                              >
                                {isTrial ? t('trialSessionTag') : t('enrolledPackageTag')}
                              </span>
                              {isTrial && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    enr.trial_status === 'converted'
                                      ? 'bg-emerald-100 text-emerald-900'
                                      : enr.trial_status === 'dropped'
                                      ? 'bg-slate-100 text-slate-600'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {enr.trial_status === 'converted'
                                    ? t('trialStatusConverted')
                                    : enr.trial_status === 'completed'
                                    ? t('trialStatusCompleted')
                                    : enr.trial_status === 'dropped'
                                    ? t('trialStatusDropped')
                                    : t('trialBadge')}
                                </span>
                              )}
                              {enr.substitute_teacher_name && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-bold shrink-0">
                                  {t('substituteSingleSessionBadge')}
                                </span>
                              )}
                            </div>
                            <p dir="auto" className="text-xs text-slate-500 truncate">
                              {enr.listing_title}
                            </p>
                            <p className="text-[11px] font-medium truncate text-slate-600">
                              {enr.assigned_teacher_name ? (
                                <span dir="auto" className="text-teal-800">
                                  {t('assignTeacherLabel')}: {enr.assigned_teacher_name}
                                </span>
                              ) : (
                                <span className="text-amber-700">{t('unassignedTeacher')}</span>
                              )}
                            </p>
                            {(alertInfo.hasConsecutiveAbsences ||
                              alertInfo.hasPendingRenewalRequest ||
                              alertInfo.isOverdueForRenewal ||
                              (!isTrial &&
                                !stats.isExhausted &&
                                (stats.remainingSessions === 1 || stats.remainingSessions === 2))) && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {!isTrial &&
                                  !stats.isExhausted &&
                                  (stats.remainingSessions === 1 || stats.remainingSessions === 2) && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-bold tabular-nums">
                                      {t('renewalReminderOneTwoBadge')} ({stats.remainingSessions})
                                    </span>
                                  )}
                                {alertInfo.hasConsecutiveAbsences && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 text-[10px] font-bold">
                                    {t('consecutiveAbsencesBadge')}
                                  </span>
                                )}
                                {alertInfo.hasPendingRenewalRequest ? (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 text-[10px] font-bold">
                                    {t('studentRequestedRenewalBadge')}
                                  </span>
                                ) : alertInfo.isOverdueForRenewal ? (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                                    {t('renewalAlertBadge')}
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </div>

                          {resolveSessionLinkStatus(enr) === 'link_uploaded' ? (
                            <button
                              type="button"
                              disabled={joiningId === enr.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onJoinEnrollment(enr);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              <Video className="w-3 h-3" />
                              <span>{t('joinSessionBtn')}</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold whitespace-nowrap shrink-0">
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{t('pendingLinkBadge')}</span>
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-600 font-medium">
                              {t('consumedLabel')}:{' '}
                              <strong className="text-slate-900 tabular-nums">
                                {stats.consumedSessions}/{stats.totalSessions}
                              </strong>
                            </span>
                            <span
                              className={`font-semibold tabular-nums ${
                                stats.isExhausted
                                  ? 'text-rose-700'
                                  : stats.isLowBalance
                                  ? 'text-amber-700'
                                  : 'text-teal-700'
                              }`}
                            >
                              {t('remainingLabel')}: {stats.remainingSessions}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                stats.isExhausted
                                  ? 'bg-rose-500'
                                  : stats.isLowBalance
                                  ? 'bg-amber-500'
                                  : 'bg-teal-600'
                              }`}
                              style={{ width: `${stats.progressPercent}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-500 gap-2">
                          <span className="truncate">{ledgerLabel}</span>
                          <span className="tabular-nums shrink-0">
                            {formatDateTimeWithTimeZone(enr.scheduled_time, lang)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right Detail Workspace */}
              <div className="lg:col-span-7 border border-slate-200 rounded-xl bg-white overflow-hidden min-w-0">
                {selectedEnrollment && selectedStats ? (
                  <>
                    <div className="p-4 sm:p-5 bg-slate-50/60 border-b border-slate-200 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 dir="auto" className="text-base font-bold text-slate-900 truncate">
                              {selectedEnrollment.student_name}
                            </h3>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                isTrialEnrollment(selectedEnrollment)
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-teal-50 border border-teal-200 text-teal-800'
                              }`}
                            >
                              {isTrialEnrollment(selectedEnrollment)
                                ? t('trialSessionTag')
                                : t('enrolledPackageTag')}
                            </span>
                            {!isTrialEnrollment(selectedEnrollment) &&
                              !selectedStats.isExhausted &&
                              (selectedStats.remainingSessions === 1 ||
                                selectedStats.remainingSessions === 2) && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-bold tabular-nums shrink-0">
                                  {t('renewalReminderOneTwoBadge')} ({selectedStats.remainingSessions})
                                </span>
                              )}
                          </div>
                          <p dir="auto" className="text-xs text-slate-600 truncate">
                            {selectedEnrollment.listing_title} ·{' '}
                            <span className="tabular-nums">
                              {formatDateTimeWithTimeZone(selectedEnrollment.scheduled_time, lang)}
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setProgressCardTarget({
                                studentId: selectedEnrollment.student_id,
                                studentName: selectedEnrollment.student_name,
                                courseTitle: selectedEnrollment.listing_title,
                                enrollment: selectedEnrollment,
                                lessonLogs: selectedLogs,
                                groupEvaluations: studentEvaluations.filter(
                                  (ev) => ev.student_id === selectedEnrollment.student_id
                                ),
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{t('openProgressCardBtn')}</span>
                          </button>
                          {selectedEnrollment.payment_status === 'pending_approval' && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={async () => {
                                setActionError('');
                                setBusyAction('approve');
                                try {
                                  await approveEnrollmentPayment(selectedEnrollment);
                                  showSuccess(t('studentReceiptApprovedSuccess'));
                                } catch (err) {
                                  setActionError(formatFirestoreUiError(err, lang));
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {t('approvePaymentBtn')}
                            </button>
                          )}

                          {selectedEnrollment.payment_receipt_url && onPreviewReceipt && (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewReceipt(
                                  selectedEnrollment.payment_receipt_url!,
                                  `${selectedEnrollment.student_name} — ${selectedEnrollment.listing_title}`
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              {t('viewImageBtn')}
                            </button>
                          )}

                          {selectedEnrollment.has_meeting_link && (
                            <button
                              type="button"
                              disabled={joiningId === selectedEnrollment.id}
                              onClick={() => void onJoinEnrollment(selectedEnrollment)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              <Video className="w-3.5 h-3.5" />
                              <span>{t('joinMeetingBlueBtn')}</span>
                            </button>
                          )}

                          {selectedEnrollment.attendance_status !== 'completed' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailTab('attendance');
                                  setScheduleEditorOpen((v) => !v);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-teal-600 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{t('editScheduleBtn')}</span>
                              </button>

                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={async () => {
                                  setActionError('');
                                  setBusyAction('alert');
                                  try {
                                    await sendEnrollmentAlertNow({
                                      enrollment: selectedEnrollment,
                                      sender: profile,
                                      lang,
                                    });
                                    showSuccess(t('alertSentSuccessMsg'));
                                  } catch (err) {
                                    setActionError(formatFirestoreUiError(err, lang));
                                  } finally {
                                    setBusyAction(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                <BellRing className="w-3.5 h-3.5" />
                                <span>{t('sendAlertNowBtn')}</span>
                              </button>

                              {selectedEnrollment.payment_status === 'approved' && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={async () => {
                                    setActionError('');
                                    setBusyAction('complete');
                                    try {
                                      await markEnrollmentCompleted(selectedEnrollment);
                                      showSuccess(t('courseMarkedCompletedSuccess'));
                                    } catch (err) {
                                      setActionError(formatFirestoreUiError(err, lang));
                                    } finally {
                                      setBusyAction(null);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  {t('markCompletedBtn')}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Assigned Teacher Selector + Trial Conversion Strip */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
                          <GraduationCap className="w-4 h-4 text-teal-700 shrink-0" />
                          <select
                            aria-label={t('assignTeacherLabel')}
                            disabled={busyAction !== null}
                            value={selectedEnrollment.assigned_teacher_id || ''}
                            onChange={(e) => void handleAssignTeacher(e.target.value)}
                            className="w-full text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                          >
                            <option value="">{t('unassignedTeacher')}</option>
                            {teachers.map((tItem) => (
                              <option key={tItem.id} value={tItem.id}>
                                {tItem.teacher_name} — {tItem.specialty}
                                {tItem.status === 'inactive' ? ` (${t('teacherStatusInactive')})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        {isTrialEnrollment(selectedEnrollment) && (
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {selectedEnrollment.trial_status !== 'converted' && (
                              <>
                                {selectedEnrollment.trial_status === 'scheduled' && (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() =>
                                      void handleTrialStatusChange(selectedEnrollment, 'completed')
                                    }
                                    className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                                  >
                                    {t('markTrialCompletedBtn')}
                                  </button>
                                )}
                                {selectedEnrollment.trial_status !== 'dropped' && (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() =>
                                      void handleTrialStatusChange(selectedEnrollment, 'dropped')
                                    }
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                                  >
                                    {t('markTrialDroppedBtn')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openConvertModal(selectedEnrollment)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>{t('convertToPackageBtn')}</span>
                                </button>
                              </>
                            )}
                            {selectedEnrollment.trial_status === 'converted' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{t('trialStatusConverted')}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Single-Session Substitute Teacher Bar */}
                      {selectedEnrollment.attendance_status !== 'completed' && (
                        <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-800">
                              {t('assignSubstituteLabel')}
                            </span>
                            {selectedEnrollment.substitute_teacher_name && (
                              <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-bold tabular-nums">
                                {selectedEnrollment.substitute_teacher_name}
                                {selectedEnrollment.substitute_session_date
                                  ? ` · ${selectedEnrollment.substitute_session_date}`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <select
                              aria-label={t('assignSubstituteLabel')}
                              value={subTeacherIdDraft}
                              onChange={(e) => setSubTeacherIdDraft(e.target.value)}
                              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 font-semibold"
                            >
                              <option value="">{t('noSubstituteOption')}</option>
                              {linkedActiveTeachers.map((tItem) => (
                                <option key={tItem.id} value={tItem.id}>
                                  {tItem.teacher_name} — {tItem.specialty}
                                </option>
                              ))}
                            </select>
                            <input
                              type="date"
                              aria-label={t('substituteSessionDateLabel')}
                              value={subDateDraft}
                              onChange={(e) => setSubDateDraft(e.target.value)}
                              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                            />
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busyAction !== null || !subTeacherIdDraft}
                                onClick={() => void handleAssignEnrollmentSubstitute(false)}
                                className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                {busyAction === 'assign_sub' ? '...' : t('assignSubstituteBtn')}
                              </button>
                              {selectedEnrollment.substitute_teacher_uid && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleAssignEnrollmentSubstitute(true)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  {t('clearSubstituteBtn')}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Parent Link Code Generator for this Student */}
                      <ParentLinkCodeGeneratorCard
                        studentUid={selectedEnrollment.student_id}
                        studentName={selectedEnrollment.student_name}
                        enrollment={selectedEnrollment}
                        enrollmentIds={enrollments
                          .filter(
                            (e) =>
                              e.student_id === selectedEnrollment.student_id && !e.is_deleted
                          )
                          .map((e) => e.id)}
                        compact
                      />

                      {/* Student Sub-Tabs */}
                      <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                        <button
                          type="button"
                          onClick={() => setDetailTab('attendance')}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            detailTab === 'attendance'
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>{t('tabAttendancePackage')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailTab('followup')}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            detailTab === 'followup'
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>{t('tabLessonFollowup')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailTab('dossier')}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            detailTab === 'dossier'
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>{t('tabPaymentPrivateNotes')}</span>
                        </button>
                      </div>
                    </div>

                    {/* SUB-TAB 1: Attendance & Package */}
                    {detailTab === 'attendance' && (
                      <div className="p-4 sm:p-5 space-y-5">
                        {scheduleEditorOpen && selectedEnrollment.attendance_status !== 'completed' && (
                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  {t('sessionDateRequiredLabel')}
                                </label>
                                <input
                                  type="date"
                                  value={scheduleDateDraft}
                                  onChange={(e) => setScheduleDateDraft(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  {t('sessionTimeLabel')}
                                </label>
                                <input
                                  type="time"
                                  value={scheduleTimeDraft}
                                  onChange={(e) => setScheduleTimeDraft(e.target.value)}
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
                                  value={scheduleDurationDraft}
                                  onChange={(e) => setScheduleDurationDraft(Number(e.target.value))}
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={scheduleAlertsDraft}
                                  onChange={(e) => setScheduleAlertsDraft(e.target.checked)}
                                  className="accent-teal-700"
                                />
                                <span>{t('alertsEnabledLabel')}</span>
                              </label>
                              {scheduleAlertsDraft && (
                                <select
                                  value={scheduleLeadDraft}
                                  onChange={(e) => setScheduleLeadDraft(Number(e.target.value))}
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
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={async () => {
                                  const nextDate = combineDateAndTime(scheduleDateDraft, scheduleTimeDraft);
                                  if (!nextDate) {
                                    setActionError(t('invalidScheduleStartOrTimeError'));
                                    return;
                                  }
                                  setActionError('');
                                  setBusyAction('schedule');
                                  try {
                                    await updateClassEnrollmentSchedule({
                                      enrollment: selectedEnrollment,
                                      provider: profile,
                                      scheduled_time: nextDate,
                                      duration_minutes: scheduleDurationDraft,
                                      alerts_enabled: scheduleAlertsDraft,
                                      reminder_minutes_before: scheduleLeadDraft,
                                      notifyStudent: true,
                                    });
                                    setScheduleEditorOpen(false);
                                    showSuccess(t('sessionScheduleAlertsUpdatedSuccess'));
                                  } catch (err) {
                                    setActionError(formatFirestoreUiError(err, lang));
                                  } finally {
                                    setBusyAction(null);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {busyAction === 'schedule' ? '...' : t('saveChangesBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setScheduleEditorOpen(false)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                              >
                                {t('closeBtn')}
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-3 text-center border border-slate-200 rounded-xl p-3.5 bg-slate-50/50">
                          <div>
                            <span className="block text-[11px] text-slate-500">
                              {t('consumedLabel')}
                            </span>
                            <span className="text-lg font-bold text-slate-900 tabular-nums">
                              {selectedStats.consumedSessions}
                            </span>
                          </div>
                          <div className="border-x border-slate-200">
                            <span className="block text-[11px] text-slate-500">
                              {t('remainingLabel')}
                            </span>
                            <span
                              className={`text-lg font-bold tabular-nums ${
                                selectedStats.isExhausted
                                  ? 'text-rose-700'
                                  : selectedStats.isLowBalance
                                  ? 'text-amber-700'
                                  : 'text-teal-700'
                              }`}
                            >
                              {selectedStats.remainingSessions}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-500">
                              {t('totalSessionsLabel')}
                            </span>
                            <span className="text-lg font-bold text-slate-900 tabular-nums">
                              {selectedStats.totalSessions}
                            </span>
                          </div>
                        </div>

                        {selectedEnrollment.attendance_status !== 'completed' && (
                          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-slate-100">
                            <div className="flex items-end gap-2">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  {t('totalSessionsLabel')}
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={200}
                                  value={packageTotalDraft}
                                  onChange={(e) => setPackageTotalDraft(Number(e.target.value))}
                                  className="w-24 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white tabular-nums"
                                />
                              </div>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => void handleSavePackage()}
                                className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                {busyAction === 'package' ? '...' : t('updatePackageBtn')}
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={
                                  busyAction !== null ||
                                  selectedEnrollment.payment_status !== 'approved'
                                }
                                onClick={() => void handleRecordManualAttendance('present')}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>{t('recordManualPresentBtn')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={
                                  busyAction !== null ||
                                  selectedEnrollment.payment_status !== 'approved'
                                }
                                onClick={() => void handleRecordManualAttendance('absent')}
                                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                {t('recordManualAbsentBtn')}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Post-Trial Assessment Form */}
                        {isTrialEnrollment(selectedEnrollment) && (
                          <form
                            onSubmit={(e) => void handleSaveTrialAssessment(e)}
                            className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-xs font-bold text-slate-900">
                                {t('trialAssessmentTitle')}
                              </h4>
                              {selectedEnrollment.trial_followup_status && (
                                <span className="px-2 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-bold text-amber-900">
                                  {selectedEnrollment.trial_followup_status === 'converted_to_enrolled'
                                    ? t('trialFollowupConverted')
                                    : t('trialFollowupPending')}
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  {t('trialRecommendedLevelLabel')}
                                </label>
                                <SafeInput
                                  type="text"
                                  value={trialRecLevelDraft}
                                  onValueChange={setTrialRecLevelDraft}
                                  placeholder={t('trialRecommendedLevelPlaceholder')}
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  {t('trialSuggestedPackageLabel')}
                                </label>
                                <SafeInput
                                  type="text"
                                  value={trialSugPkgDraft}
                                  onValueChange={setTrialSugPkgDraft}
                                  placeholder={t('trialSuggestedPackagePlaceholder')}
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  {t('trialFollowupStatusLabel')}
                                </label>
                                <select
                                  value={trialFollowupDraft}
                                  onChange={(e) =>
                                    setTrialFollowupDraft(e.target.value as TrialFollowupStatus)
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-semibold"
                                >
                                  <option value="pending_followup">
                                    {t('trialFollowupPending')}
                                  </option>
                                  <option value="converted_to_enrolled">
                                    {t('trialFollowupConverted')}
                                  </option>
                                </select>
                              </div>
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-slate-700">
                                {t('trialAssessmentNotesLabel')}
                              </label>
                              <SafeInput
                                type="text"
                                value={trialNotesDraft}
                                onValueChange={setTrialNotesDraft}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                              />
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="submit"
                                disabled={busyAction !== null}
                                className="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                {busyAction === 'trial_assess' ? '...' : t('saveTrialAssessmentBtn')}
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Recurring Weekly Schedule, Conflict Detection & Single-Session Postpone */}
                        <WeeklySchedulePlannerCard
                          enrollment={selectedEnrollment}
                          allEnrollments={providerEnrollments}
                          actorProfile={profile}
                          canEditWeeklyConfig={selectedEnrollment.attendance_status !== 'completed'}
                          canPostponeSession={selectedEnrollment.attendance_status !== 'completed'}
                          canUploadLink={selectedEnrollment.attendance_status !== 'completed'}
                          canMarkCompleted={selectedEnrollment.attendance_status !== 'completed'}
                          onJoinEnrollment={() => void onJoinEnrollment(selectedEnrollment)}
                          joining={joiningId === selectedEnrollment.id}
                          onUpdated={showSuccess}
                          onError={setActionError}
                        />

                        {selectedEnrollment.attendance_status !== 'completed' && (
                          <div className="space-y-2 pb-4 border-b border-slate-100">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="block text-xs font-semibold text-slate-800">
                                {t('saveAndSendLinkBtn')}
                              </label>
                              {resolveSessionLinkStatus(selectedEnrollment) === 'link_uploaded' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                  <span>
                                    {t('linkUploadedBadge')}
                                    {selectedEnrollment.link_uploaded_at
                                      ? ` · ${formatDateTimeWithTimeZone(
                                          selectedEnrollment.link_uploaded_at,
                                          lang
                                        )}`
                                      : ''}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>{t('pendingLinkBadge')}</span>
                                </span>
                              )}
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <SafeInput
                                type="url"
                                value={meetingLinkDraft}
                                onValueChange={setMeetingLinkDraft}
                                placeholder={t('sessionLinkInputPlaceholder')}
                                className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                              />
                              <button
                                type="button"
                                disabled={busyAction !== null || !meetingLinkDraft.trim()}
                                onClick={() => void handleSaveLink()}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>{busyAction === 'link' ? '...' : t('saveAndSendLinkBtn')}</span>
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-500">{t('autoAttendanceNote')}</p>
                          </div>
                        )}

                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-bold text-slate-900">
                              {t('attendanceLogTitle')}
                            </h4>
                            <span className="text-xs text-slate-500 tabular-nums">
                              {selectedLogs.length}
                            </span>
                          </div>

                          {selectedLogs.length === 0 ? (
                            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                              {t('noLessonLogsYet')}
                            </p>
                          ) : (
                            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                              {selectedLogs.map((log) => (
                                <div
                                  key={log.id}
                                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white text-xs"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                                      <span className="tabular-nums">
                                        {t('sessionNumberPrefix')}
                                        {log.session_number}
                                      </span>
                                      <span className="text-slate-300">·</span>
                                      <span className="text-slate-600 font-normal">
                                        {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                      </span>
                                      {(log.teacher_name || log.recorded_by_name) && (
                                        <span
                                          dir="auto"
                                          className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold"
                                        >
                                          {log.teacher_name || log.recorded_by_name}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                                      {log.source === 'auto_join' ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold tabular-nums">
                                          {t('joinedAutoBadgePrefix')}{' '}
                                          {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                        </span>
                                      ) : (
                                        <span>{t('sourceManualTeacher')}</span>
                                      )}
                                      {log.is_substitute && (
                                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold">
                                          {t('substituteSavedMark')}
                                        </span>
                                      )}
                                      {hasLessonFollowUpContent(log)
                                        ? ` · ${log.homework_title || log.lesson_summary?.slice(0, 40) || ''}`
                                        : ''}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <select
                                      value={log.attendance}
                                      disabled={busyAction !== null}
                                      onChange={(e) =>
                                        void handleToggleLogAttendance(
                                          log,
                                          e.target.value as LessonAttendanceValue
                                        )
                                      }
                                      className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 font-semibold text-slate-800"
                                    >
                                      <option value="present">{t('statusPresent')}</option>
                                      <option value="absent">{t('statusAbsent')}</option>
                                      <option value="excused">{t('statusExcused')}</option>
                                    </select>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        loadFollowUpLogIntoDraft(log);
                                        setDetailTab('followup');
                                      }}
                                      className="px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                                    >
                                      {t('logFollowupShortcutBtn')}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* SUB-TAB 2: Post-Lesson Follow-up & Homework */}
                    {detailTab === 'followup' && (
                      <div className="p-4 sm:p-5 space-y-5">
                        <form onSubmit={(e) => void handleSaveFollowUp(e)} className="space-y-4">
                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('lessonTargetSelectLabel')}
                            </label>
                            <select
                              value={targetLogId}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__new__') {
                                  resetFollowUpDrafts('__new__');
                                } else {
                                  const found = selectedLogs.find((l) => l.id === val);
                                  if (found) loadFollowUpLogIntoDraft(found);
                                }
                              }}
                              className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-slate-50"
                            >
                              {selectedLogs.map((log) => (
                                <option key={log.id} value={log.id}>
                                  {t('sessionNumberPrefix')}
                                  {log.session_number} — {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                </option>
                              ))}
                              <option value="__new__">{t('newFollowupSessionOption')}</option>
                            </select>
                          </div>

                          {/* One-Click Quick Evaluation Presets */}
                          <div className="space-y-1.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                              <Zap className="w-3.5 h-3.5 text-teal-700" />
                              <span>{t('quickEvaluationPresetsLabel')}</span>
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {POST_LESSON_QUICK_PRESETS.map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => {
                                    setStudentRatingDraft(preset.rating);
                                    setLessonSummaryDraft(t(preset.summaryKey));
                                    setTeacherFeedbackDraft(t(preset.feedbackKey));
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-[11px] font-semibold cursor-pointer transition-colors"
                                >
                                  <Star className="w-3 h-3 text-amber-500" fill="currentColor" />
                                  <span>{t(preset.labelKey)}</span>
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('lessonSummaryLabel')}
                            </label>
                            <SafeTextarea
                              rows={3}
                              value={lessonSummaryDraft}
                              onValueChange={setLessonSummaryDraft}
                              placeholder={t('lessonSummaryPlaceholder')}
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                            <div className="sm:col-span-5 space-y-1.5">
                              <label className="block text-xs font-semibold text-slate-800">
                                {t('studentRatingLabel')}
                              </label>
                              <div className="flex items-center gap-1">
                                {[1, 2, 3, 4, 5].map((starVal) => (
                                  <button
                                    key={starVal}
                                    type="button"
                                    onClick={() => setStudentRatingDraft(starVal)}
                                    aria-label={`${starVal} / 5`}
                                    className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                                      starVal <= studentRatingDraft
                                        ? 'bg-amber-50 border-amber-300 text-amber-500'
                                        : 'bg-white border-slate-200 text-slate-300 hover:text-amber-400'
                                    }`}
                                  >
                                    <Star
                                      className="w-4 h-4"
                                      fill={starVal <= studentRatingDraft ? 'currentColor' : 'none'}
                                    />
                                  </button>
                                ))}
                                <span className="text-xs font-bold text-slate-700 ms-1.5 tabular-nums">
                                  {studentRatingDraft}/5
                                </span>
                              </div>
                            </div>

                            <div className="sm:col-span-7 space-y-1">
                              <label className="block text-xs font-semibold text-slate-800">
                                {t('teacherFeedbackLabel')}
                              </label>
                              <SafeInput
                                type="text"
                                value={teacherFeedbackDraft}
                                onValueChange={setTeacherFeedbackDraft}
                                placeholder={t('teacherFeedbackPlaceholder')}
                                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                              />
                            </div>
                          </div>

                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="sm:col-span-2 space-y-1">
                                <label className="block text-xs font-semibold text-slate-800">
                                  {t('homeworkTitleLabel')}
                                </label>
                                <SafeInput
                                  type="text"
                                  value={homeworkTitleDraft}
                                  onValueChange={setHomeworkTitleDraft}
                                  placeholder={t('homeworkTitlePlaceholder')}
                                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-xs font-semibold text-slate-800">
                                  {t('homeworkDueDateLabel')}
                                </label>
                                <input
                                  type="date"
                                  value={homeworkDueDateDraft}
                                  onChange={(e) => setHomeworkDueDateDraft(e.target.value)}
                                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="block text-xs font-semibold text-slate-800">
                                {t('homeworkInstructionsLabel')}
                              </label>
                              <SafeTextarea
                                rows={2}
                                value={homeworkInstructionsDraft}
                                onValueChange={setHomeworkInstructionsDraft}
                                placeholder={t('homeworkInstructionsPlaceholder')}
                                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  ref={hwFileInputRef}
                                  type="file"
                                  className="hidden"
                                  onChange={(e) => void handleSelectHwFile(e)}
                                />
                                <button
                                  type="button"
                                  disabled={uploadingHwFile}
                                  onClick={() => hwFileInputRef.current?.click()}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                                >
                                  {uploadingHwFile ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Paperclip className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {uploadingHwFile && hwUploadProgress !== null
                                      ? `${hwUploadProgress}%`
                                      : t('attachHomeworkBtn')}
                                  </span>
                                </button>

                                {homeworkAttachmentDraft && (
                                  <div className="inline-flex items-center gap-1.5 text-xs text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-lg max-w-[220px]">
                                    <FileText className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">{homeworkAttachmentDraft.name}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setHomeworkAttachmentDraft(null);
                                        setClearHomeworkAttachment(true);
                                      }}
                                      aria-label={t('removeAttachmentBtn')}
                                      className="text-slate-500 hover:text-red-600 cursor-pointer shrink-0"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              <button
                                type="submit"
                                disabled={
                                  busyAction !== null ||
                                  uploadingHwFile ||
                                  selectedEnrollment.payment_status !== 'approved'
                                }
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>
                                  {busyAction === 'followup' ? '...' : t('saveAndShareFollowupBtn')}
                                </span>
                              </button>
                            </div>
                          </div>
                        </form>

                        {selectedLogs.some(
                          (l) =>
                            hasLessonFollowUpContent(l) ||
                            Boolean(l.homework_submitted_at || l.homework_graded_at)
                        ) && (
                          <div className="space-y-2.5 pt-2 border-t border-slate-100">
                            <h4 className="text-xs font-bold text-slate-900">
                              {t('studentFollowupHeading')}
                            </h4>
                            <div className="space-y-2">
                              {selectedLogs
                                .filter(
                                  (l) =>
                                    hasLessonFollowUpContent(l) ||
                                    Boolean(l.homework_submitted_at || l.homework_graded_at)
                                )
                                .map((log) => (
                                <div
                                  key={log.id}
                                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900 tabular-nums">
                                      {t('sessionNumberPrefix')}
                                      {log.session_number} · {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => loadFollowUpLogIntoDraft(log)}
                                      className="text-teal-700 font-semibold hover:underline cursor-pointer"
                                    >
                                      {t('editBtn')}
                                    </button>
                                  </div>
                                  {log.lesson_summary && (
                                    <p dir="auto" className="text-slate-700 break-words">
                                      {log.lesson_summary}
                                    </p>
                                  )}
                                  {log.homework_attachment_url && (
                                    <button
                                      type="button"
                                      disabled={downloadingHwId === log.id}
                                      onClick={() =>
                                        void handleDownloadAttachment(
                                          log.id,
                                          log.homework_attachment_url!,
                                          log.homework_attachment_name
                                        )
                                      }
                                      className="inline-flex items-center gap-1 text-teal-700 font-semibold hover:underline cursor-pointer"
                                    >
                                      {downloadingHwId === log.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Download className="w-3 h-3" />
                                      )}
                                      <span>
                                        {log.homework_attachment_name || t('downloadHomeworkBtn')}
                                      </span>
                                    </button>
                                  )}

                                  <HomeworkGradingBox
                                    enrollment={selectedEnrollment}
                                    log={log}
                                    grader={profile}
                                    canGrade={true}
                                    onGraded={showSuccess}
                                    onError={setActionError}
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* SUB-TAB 3: Payments & Isolated Academy Admin Notes + Teacher Notes Oversight */}
                    {detailTab === 'dossier' && (
                      <div className="p-4 sm:p-5 space-y-5">
                        <form
                          onSubmit={(e) => void handleSavePrivateDossier(e)}
                          className="space-y-4"
                        >
                          <div className="p-3 rounded-xl bg-slate-900 text-slate-100 text-xs flex items-center gap-2">
                            <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span>{t('academyAdminNotesLabel')}</span>
                          </div>

                          <div className="space-y-3">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('billingStatusLabel')}
                            </label>
                            <div className="grid grid-cols-3 gap-2">
                              {(
                                [
                                  { value: 'paid', label: t('billingPaid') },
                                  { value: 'partial', label: t('billingPartial') },
                                  { value: 'unpaid', label: t('billingUnpaid') },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => setLedgerStatusDraft(opt.value)}
                                  className={`py-2 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                                    ledgerStatusDraft === opt.value
                                      ? 'bg-teal-700 text-white border-teal-700'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <label className="block text-xs font-semibold text-slate-700">
                                  {t('agreedFeeLabel')}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={agreedFeeDraft}
                                  onChange={(e) => setAgreedFeeDraft(e.target.value)}
                                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white tabular-nums"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-xs font-semibold text-slate-700">
                                  {t('paidAmountLedgerLabel')}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={paidAmountDraft}
                                  onChange={(e) => setPaidAmountDraft(e.target.value)}
                                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white tabular-nums"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-xs font-semibold text-slate-700">
                                  {t('currencyLabel')}
                                </label>
                                <input
                                  type="text"
                                  maxLength={16}
                                  value={currencyDraft}
                                  onChange={(e) => setCurrencyDraft(e.target.value)}
                                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                                />
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                              <span className="font-semibold text-slate-700">
                                {t('balanceDueLabel')}
                              </span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {balancePreview.balanceDue} {currencyDraft || 'EGP'}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('paymentNotesLabel')}
                            </label>
                            <SafeTextarea
                              rows={2}
                              value={paymentNotesDraft}
                              onValueChange={setPaymentNotesDraft}
                              placeholder={t('paymentNotesPlaceholder')}
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('academyAdminNotesLabel')}
                            </label>
                            <SafeTextarea
                              rows={3}
                              value={academyAdminNotesDraft}
                              onValueChange={setAcademyAdminNotesDraft}
                              placeholder={t('academyAdminNotesPlaceholder')}
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('privateAcademicNotesLabel')}
                            </label>
                            <SafeTextarea
                              rows={2}
                              value={privateAcademicNotesDraft}
                              onValueChange={setPrivateAcademicNotesDraft}
                              placeholder={t('privateAcademicNotesPlaceholder')}
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-800">
                              {t('nextFocusTopicLabel')}
                            </label>
                            <SafeInput
                              type="text"
                              value={nextFocusDraft}
                              onValueChange={setNextFocusDraft}
                              placeholder={t('nextFocusTopicPlaceholder')}
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                            />
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={busyAction !== null}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>
                                {busyAction === 'dossier' ? '...' : t('savePrivateDossierBtn')}
                              </span>
                            </button>
                          </div>
                        </form>

                        {/* Read-only Oversight of Assigned Teacher Notes */}
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                              <GraduationCap className="w-4 h-4 text-teal-700" />
                              <span>{t('assignedTeacherNotesLabel')}</span>
                            </span>
                            {selectedTeacherNote?.author_name && (
                              <span dir="auto" className="text-[11px] text-slate-500">
                                {selectedTeacherNote.author_name}
                              </span>
                            )}
                          </div>
                          {selectedTeacherNote?.private_academic_notes ||
                          selectedTeacherNote?.next_focus_topic ? (
                            <div className="space-y-1.5 text-xs text-slate-700">
                              {selectedTeacherNote.private_academic_notes && (
                                <p dir="auto" className="whitespace-pre-wrap break-words">
                                  {selectedTeacherNote.private_academic_notes}
                                </p>
                              )}
                              {selectedTeacherNote.next_focus_topic && (
                                <p dir="auto" className="text-[11px] font-semibold text-teal-800">
                                  {t('nextFocusTopicLabel')}: {selectedTeacherNote.next_focus_topic}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500">
                              {t('noAssignedTeacherNotesYetMsg')}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="p-10 text-center text-xs text-slate-500">
                    {t('noFilterMatchesMsg')}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: TEACHERS ROSTER & DELIVERED SESSIONS TRACKER               */}
      {/* ================================================================= */}
      {mainTab === 'teachers' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">
              {t('academyTabTeachers')} ({teachers.length})
            </h3>
            <button
              type="button"
              onClick={openAddTeacherModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{t('addTeacherBtn')}</span>
            </button>
          </div>

          {teachers.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-3">
              <GraduationCap className="w-8 h-8 text-teal-700 mx-auto" />
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                {t('noTeachersYet')}
              </p>
              <button
                type="button"
                onClick={openAddTeacherModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('addTeacherBtn')}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {teacherDeliveryStats.map((item) => {
                const { teacher } = item;
                const isConfirmingDel = confirmDeleteTeacherId === teacher.id;
                const inviteStatus = teacher.invite_status || (teacher.teacher_uid ? 'linked' : 'unlinked');
                return (
                  <article
                    key={teacher.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 dir="auto" className="text-sm font-bold text-slate-900 truncate">
                            {teacher.teacher_name}
                          </h4>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              teacher.status === 'active'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            {teacher.status === 'active'
                              ? t('teacherStatusActive')
                              : t('teacherStatusInactive')}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              inviteStatus === 'linked'
                                ? 'bg-teal-50 border-teal-200 text-teal-800'
                                : inviteStatus === 'invited'
                                  ? 'bg-sky-50 border-sky-200 text-sky-800'
                                  : 'bg-slate-100 border-slate-200 text-slate-600'
                            }`}
                          >
                            {inviteStatus === 'linked'
                              ? t('inviteStatusLinked')
                              : inviteStatus === 'invited'
                                ? t('inviteStatusInvited')
                                : t('inviteStatusUnlinked')}
                          </span>
                        </div>
                        <p dir="auto" className="text-xs text-teal-800 font-semibold">
                          {teacher.specialty}
                          {teacher.branch_name ? ` · ${teacher.branch_name}` : ''}
                        </p>
                        {teacher.teacher_username && (
                          <p dir="ltr" className="text-[11px] font-mono text-slate-500">
                            @{teacher.teacher_username}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleToggleTeacherStatus(teacher)}
                          aria-label={
                            teacher.status === 'active'
                              ? t('teacherStatusInactive')
                              : t('teacherStatusActive')
                          }
                          title={
                            teacher.status === 'active'
                              ? t('teacherStatusInactive')
                              : t('teacherStatusActive')
                          }
                          className={`p-1.5 rounded-lg border bg-white cursor-pointer disabled:opacity-50 ${
                            teacher.status === 'active'
                              ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {teacher.status === 'active' ? (
                            <PauseCircle className="w-3.5 h-3.5" />
                          ) : (
                            <PlayCircle className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditTeacherModal(teacher)}
                          aria-label={t('editTeacherBtn')}
                          title={t('editTeacherBtn')}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:border-teal-600 text-slate-700 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTeacherId(teacher.id)}
                          aria-label={t('deleteBtn')}
                          title={t('deleteBtn')}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:border-red-300 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {teacher.join_code && (
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px]">
                        <span className="text-slate-600 font-semibold">
                          {t('teacherJoinCodeLabel')}:{' '}
                          <code dir="ltr" className="font-mono font-bold text-slate-900 select-all">
                            {teacher.join_code}
                          </code>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyJoinCode(teacher.id, teacher.join_code!)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                        >
                          {copiedJoinCodeId === teacher.id ? (
                            <Check className="w-3 h-3 text-emerald-700" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{t('copyJoinCodeBtn')}</span>
                        </button>
                      </div>
                    )}

                    {/* Teacher Delivery Counters */}
                    <div className="grid grid-cols-3 gap-2 text-center bg-white border border-slate-200 rounded-lg p-2.5">
                      <div>
                        <span className="block text-[10px] text-slate-500">
                          {t('sessionsDeliveredLabel')}
                        </span>
                        <span className="text-base font-bold text-teal-700 tabular-nums">
                          {item.deliveredSessionsCount}
                        </span>
                      </div>
                      <div className="border-x border-slate-100">
                        <span className="block text-[10px] text-slate-500">
                          {t('assignedStudentsCountLabel')}
                        </span>
                        <span className="text-base font-bold text-slate-900 tabular-nums">
                          {item.activeStudentsCount}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500">
                          {t('filterTrials')}
                        </span>
                        <span className="text-base font-bold text-slate-900 tabular-nums">
                          {item.convertedTrialsCount}/{item.trialsCount}
                        </span>
                      </div>
                    </div>

                    {teacher.private_notes && (
                      <p dir="auto" className="text-[11px] text-slate-600 bg-white rounded-lg p-2 border border-slate-200 break-words">
                        {teacher.private_notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenBulkAssignModal(teacher)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>{t('assignStudentsBulkBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTeacherFilterId(teacher.id);
                            setFilterKey('all');
                            setMainTab('students');
                          }}
                          className="text-xs font-bold text-teal-700 hover:underline cursor-pointer"
                        >
                          {t('viewTeacherStudentsBtn')} ({item.assignedEnrollmentsCount})
                        </button>
                      </div>

                      {teacher.teacher_uid && onOpenChat && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleOpenTeacherChat(teacher)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{t('openAcademyChatBtn')}</span>
                        </button>
                      )}
                    </div>

                    {isConfirmingDel && (
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs">
                        <span className="text-red-800 font-semibold">
                          {t('confirmRemoveTeacherPrompt')}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleDeleteTeacher(teacher)}
                            className="px-2.5 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer"
                          >
                            {t('deleteBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTeacherId(null)}
                            className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 font-semibold cursor-pointer"
                          >
                            {t('cancelBtn')}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: SUMMARY — TRIAL CONVERSION, TEACHER DELIVERY & RENEWALS    */}
      {/* ================================================================= */}
      {mainTab === 'summary' && (
        <div className="space-y-6">
          {/* Trial Conversion Funnel */}
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">{t('trialsFunnelTitle')}</h3>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold tabular-nums">
                {t('conversionRateLabel')}: {metrics.trials.conversionRatePercent}%
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="block text-[11px] text-slate-500">{t('trialStatusScheduled')}</span>
                <span className="text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.trials.scheduledTrials}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="block text-[11px] text-slate-500">{t('trialStatusCompleted')}</span>
                <span className="text-lg font-bold text-amber-700 tabular-nums">
                  {metrics.trials.completedTrials}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="block text-[11px] text-slate-500">{t('trialStatusConverted')}</span>
                <span className="text-lg font-bold text-emerald-700 tabular-nums">
                  {metrics.trials.convertedTrials}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="block text-[11px] text-slate-500">{t('trialStatusDropped')}</span>
                <span className="text-lg font-bold text-slate-500 tabular-nums">
                  {metrics.trials.droppedTrials}
                </span>
              </div>
            </div>
          </div>

          {/* Per-Teacher Delivered Sessions Breakdown */}
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white space-y-3">
            <h3 className="text-sm font-bold text-slate-900">{t('sessionsDeliveredLabel')}</h3>
            {teacherDeliveryStats.length === 0 ? (
              <p className="text-xs text-slate-500">{t('noTeachersYet')}</p>
            ) : (
              <div className="space-y-3">
                {teacherDeliveryStats.map((item) => {
                  const pct = Math.round((item.deliveredSessionsCount / maxTeacherDelivered) * 100);
                  return (
                    <div key={item.teacher.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span dir="auto" className="font-bold text-slate-800">
                          {item.teacher.teacher_name}{' '}
                          <span className="font-normal text-slate-500">
                            ({item.teacher.specialty})
                          </span>
                        </span>
                        <span className="font-bold text-teal-700 tabular-nums">
                          {item.deliveredSessionsCount} {t('sessionsDeliveredLabel')}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-teal-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Low / Exhausted Packages Renewal Alerts */}
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              {t('filterLowPackage')} ({lowBalanceEnrollments.length})
            </h3>
            {lowBalanceEnrollments.length === 0 ? (
              <p className="text-xs text-slate-500">
                {t('allPackagesHealthyBalanceMsg')}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {lowBalanceEnrollments.map((enr) => {
                  const stats = computePackageStats(enr, logsByEnrollment[enr.id]);
                  return (
                    <div
                      key={enr.id}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                    >
                      <div className="min-w-0">
                        <p dir="auto" className="font-bold text-slate-900 truncate">
                          {enr.student_name} — {enr.listing_title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {enr.assigned_teacher_name || t('unassignedTeacher')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isTrialEnrollment(enr) &&
                          !stats.isExhausted &&
                          (stats.remainingSessions === 1 || stats.remainingSessions === 2) && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-bold tabular-nums">
                              {t('renewalReminderOneTwoBadge')}
                            </span>
                          )}
                        <span
                          className={`font-bold tabular-nums ${
                            stats.isExhausted ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        >
                          {stats.consumedSessions}/{stats.totalSessions} ({t('remainingLabel')}:{' '}
                          {stats.remainingSessions})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEnrollmentId(enr.id);
                            setMainTab('students');
                            setDetailTab('attendance');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          {t('editBtn')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Academy-Only Silent Teaching Quality Indicator */}
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-slate-700 shrink-0" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {t('academyQualitySectionTitle')}
                  </h3>
                </div>
                <p className="text-xs text-slate-600">{t('academyQualitySectionSubtitle')}</p>
              </div>
              {qualitySummary.totalCount > 0 && (
                <div className="flex items-center gap-3 shrink-0">
                  <div className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
                    <span className="text-slate-500">{t('academyQualityAvgLabel')}: </span>
                    <strong className="text-amber-700 tabular-nums">
                      {qualitySummary.averageRating} / 5
                    </strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
                    <span className="text-slate-500">{t('academyQualityResponsesLabel')}: </span>
                    <strong className="text-slate-900 tabular-nums">
                      {qualitySummary.totalCount}
                    </strong>
                  </div>
                </div>
              )}
            </div>

            {qualitySummary.totalCount === 0 ? (
              <p className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl p-4">
                {t('noQualityFeedbackYet')}
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-700">
                    <span>{t('academyQualityTeacherCol')}</span>
                    <span>{t('academyQualityRatingCol')}</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {qualitySummary.byTeacher.map((row) => (
                      <div
                        key={row.teacherKey}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span dir="auto" className="font-semibold text-slate-900 truncate">
                          {row.teacherName}
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0 tabular-nums font-bold text-amber-700">
                          <Star className="w-3.5 h-3.5 text-amber-500" fill="currentColor" />
                          <span>{row.averageRating}</span>
                          <span className="text-slate-400 font-normal">({row.feedbackCount})</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <h4 className="text-xs font-bold text-slate-900">
                    {t('academyQualityRecentNotesLabel')}
                  </h4>
                  {qualitySummary.recentComments.length === 0 ? (
                    <p className="text-xs text-slate-500">{t('noQualityFeedbackYet')}</p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {qualitySummary.recentComments.map((item) => (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span dir="auto" className="font-bold text-slate-800 truncate">
                              {item.teacher_name || item.source_title}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold tabular-nums shrink-0">
                              <Star className="w-3 h-3" fill="currentColor" />
                              {item.rating}/5
                            </span>
                          </div>
                          {item.comment && (
                            <p dir="auto" className="text-slate-700 break-words">
                              {item.comment}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: TEACHER & SESSION MONITORING MODULE                        */}
      {/* ================================================================= */}
      {mainTab === 'monitoring' && (
        <AcademyMonitoringModule
          monitorSummary={dailyMonitorResult}
          teachers={teachers}
          courseGroups={academyGroups}
          monitorFilter={monitorFilter}
          onChangeMonitorFilter={setMonitorFilter}
          linkDrafts={monitorLinkDrafts}
          onChangeLinkDraft={(key, value) =>
            setMonitorLinkDrafts((prev) => ({ ...prev, [key]: value }))
          }
          savingMonitorKey={savingMonitorKey}
          onSaveLink={handleSaveMonitorOrGroupLink}
          onReviewGroupEvaluation={(grp) => {
            if (grp.member_ids.length > 0) {
              const todayKey = formatLocalDateKey(new Date());
              const evaluatedToday = new Set(
                studentEvaluations
                  .filter((ev) => ev.group_id === grp.id && ev.session_date === todayKey)
                  .map((ev) => ev.student_id)
              );
              const targetIdx = grp.member_ids.findIndex((sid) => !evaluatedToday.has(sid));
              const idx = targetIdx >= 0 ? targetIdx : 0;
              setEvalModalTarget({
                group: grp,
                studentId: grp.member_ids[idx],
                studentName: grp.member_names[idx] || grp.member_ids[idx],
              });
            } else {
              setMainTab('groups');
            }
          }}
          onReviewEnrollmentFollowUp={(enrollmentId) => {
            setSelectedEnrollmentId(enrollmentId);
            setMainTab('students');
            setDetailTab('followup');
          }}
        />
      )}

      {/* ================================================================= */}
      {/* TAB 5: ACADEMY GROUPS & STUDENT LONGITUDINAL EVALUATIONS          */}
      {/* ================================================================= */}
      {mainTab === 'groups' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                {t('academyGroupsTabLabel')}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">{t('clickStudentToEvaluateHint')}</p>
            </div>
            {onOpenCreateGroup && (
              <button
                type="button"
                onClick={onOpenCreateGroup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
              >
                <Plus className="w-4 h-4" />
                <span>{t('createCourseGroupBtn')}</span>
              </button>
            )}
          </div>

          {academyGroups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center text-xs text-slate-500">
              {t('noGroupsYet')}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {academyGroups.map((grp) => {
                const linkStatus = resolveSessionLinkStatus(grp);
                const key = `group:${grp.id}`;
                const draftVal = monitorLinkDrafts[key] || '';
                return (
                  <article
                    key={grp.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 dir="auto" className="text-sm font-bold text-slate-900 truncate">
                            {grp.title}
                          </h4>
                          {grp.substitute_teacher_name && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-bold tabular-nums shrink-0">
                              {t('substituteSingleSessionBadge')}: {grp.substitute_teacher_name}
                              {grp.substitute_session_date
                                ? ` · ${grp.substitute_session_date}`
                                : ''}
                            </span>
                          )}
                        </div>
                        <p dir="auto" className="text-[11px] text-slate-600 truncate">
                          {grp.assigned_teacher_name
                            ? `${t('assignedTeacherGroupLabel')}: ${grp.assigned_teacher_name}`
                            : t('noTeacherAssignedLabel')}
                          {grp.listing_title ? ` · ${grp.listing_title}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setChatGroupId(grp.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50/80 hover:bg-teal-100 text-teal-900 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('groupChatBtn')}</span>
                          {grp.isChatMuted && <Lock className="w-3 h-3 text-amber-700 shrink-0" />}
                        </button>
                        {linkStatus === 'link_uploaded' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>
                              {t('linkUploadedBadge')}
                              {grp.link_uploaded_at
                                ? ` · ${formatDateTimeWithTimeZone(grp.link_uploaded_at, lang)}`
                                : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{t('pendingLinkBadge')}</span>
                          </span>
                        )}
                        {onOpenEditGroup && (
                          <button
                            type="button"
                            onClick={() => onOpenEditGroup(grp)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-teal-700 cursor-pointer"
                            aria-label={t('editBtn')}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-700 space-y-1">
                      <p className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span>
                          {formatScheduleDays(grp.working_days, lang)} — {grp.working_hours}
                        </span>
                      </p>
                      {grp.next_session_at && (
                        <p className="flex items-center gap-1.5 text-[11px] text-slate-600 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{formatDateTimeWithTimeZone(grp.next_session_at, lang)}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="url"
                        value={draftVal}
                        onChange={(e) =>
                          setMonitorLinkDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder={t('sessionLinkInputPlaceholder')}
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={savingMonitorKey === key || !draftVal.trim()}
                          onClick={() => void handleSaveDirectGroupLink(grp)}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {savingMonitorKey === key ? '...' : t('saveAndSendLinkBtn')}
                          </span>
                        </button>
                        {linkStatus === 'link_uploaded' && onJoinGroupSession && (
                          <button
                            type="button"
                            disabled={joiningGroupId === grp.id}
                            onClick={async () => {
                              setJoiningGroupId(grp.id);
                              try {
                                await onJoinGroupSession(grp);
                              } finally {
                                setJoiningGroupId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Video className="w-3 h-3" />
                            <span>{t('joinSessionBtn')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Single-Session Substitute Teacher Assignment for Group */}
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1.5">
                      <span className="block text-[11px] font-bold text-slate-700">
                        {t('assignSubstituteLabel')}
                      </span>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                        <select
                          aria-label={t('assignSubstituteLabel')}
                          value={groupSubTeacherDrafts[grp.id] ?? grp.substitute_teacher_id ?? ''}
                          onChange={(e) =>
                            setGroupSubTeacherDrafts((prev) => ({
                              ...prev,
                              [grp.id]: e.target.value,
                            }))
                          }
                          className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-200 rounded bg-slate-50 font-semibold"
                        >
                          <option value="">{t('noSubstituteOption')}</option>
                          {linkedActiveTeachers.map((tItem) => (
                            <option key={tItem.id} value={tItem.id}>
                              {tItem.teacher_name} — {tItem.specialty}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          aria-label={t('substituteSessionDateLabel')}
                          value={
                            groupSubDateDrafts[grp.id] ??
                            grp.substitute_session_date ??
                            (grp.next_session_at
                              ? formatLocalDateKey(grp.next_session_at)
                              : formatLocalDateKey(new Date()))
                          }
                          onChange={(e) =>
                            setGroupSubDateDrafts((prev) => ({
                              ...prev,
                              [grp.id]: e.target.value,
                            }))
                          }
                          className="px-2 py-1 text-xs border border-slate-200 rounded bg-slate-50 tabular-nums"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={
                              busyAction !== null ||
                              !(groupSubTeacherDrafts[grp.id] ?? grp.substitute_teacher_id)
                            }
                            onClick={() => void handleAssignGroupSubstitute(grp, false)}
                            className="px-2.5 py-1 rounded bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {busyAction === `assign_grp_sub_${grp.id}`
                              ? '...'
                              : t('assignSubstituteBtn')}
                          </button>
                          {grp.substitute_teacher_uid && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleAssignGroupSubstitute(grp, true)}
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {t('clearSubstituteBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <GroupInviteManagementBox
                      compact
                      group={grp}
                      currentUser={profile}
                      listings={myListings}
                    />

                    {/* Enrolled Students — Clickable to open longitudinal progress & evaluation */}
                    <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                      <p className="text-[11px] font-bold text-slate-600">
                        {t('enrolledStudentsHeading')} ({grp.member_ids.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {grp.member_ids.map((sid, idx) => {
                          const sName = grp.member_names[idx] || 'Student';
                          const stuEvals = studentEvaluations.filter(
                            (ev) => ev.group_id === grp.id && ev.student_id === sid
                          );
                          const evalCount = stuEvals.length;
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
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-teal-50/60 text-xs font-semibold text-slate-800 cursor-pointer transition"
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
                                aria-label={`${t('openProgressCardBtn')}: ${sName}`}
                                title={t('openProgressCardBtn')}
                                onClick={() =>
                                  setProgressCardTarget({
                                    studentId: sid,
                                    studentName: sName,
                                    courseTitle: grp.title,
                                    groupEvaluations: stuEvals,
                                  })
                                }
                                className="px-2 py-1.5 border-s border-slate-200 text-slate-500 hover:text-teal-800 hover:bg-teal-50/60 cursor-pointer transition"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <GroupLeaderboardWidget group={grp} currentUser={profile} />
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: STUDENT ADMINISTRATIVE INQUIRIES (SUPPORT TICKETS)         */}
      {/* ================================================================= */}
      {mainTab === 'inquiries' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                {t('academyInquiriesTitle')}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">{t('academyInquiriesSubtitle')}</p>
            </div>

            <div className="inline-flex items-center p-1 rounded-xl border border-slate-200 bg-slate-50 self-start sm:self-auto">
              {(
                [
                  {
                    key: 'all' as const,
                    label: t('academyInquiriesFilterAll'),
                    count: academySupportTickets.length,
                  },
                  {
                    key: 'open' as const,
                    label: t('academyInquiriesFilterOpen'),
                    count: openInquiriesCount,
                  },
                  {
                    key: 'resolved' as const,
                    label: t('academyInquiriesFilterResolved'),
                    count: academySupportTickets.length - openInquiriesCount,
                  },
                ]
              ).map((tabOpt) => (
                <button
                  key={tabOpt.key}
                  type="button"
                  onClick={() => setInquiriesFilter(tabOpt.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap tabular-nums ${
                    inquiriesFilter === tabOpt.key
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {tabOpt.label} ({tabOpt.count})
                </button>
              ))}
            </div>
          </div>

          {filteredInquiries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center text-xs text-slate-500">
              {t('academyInquiriesEmpty')}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredInquiries.map((ticket) => {
                const isOpen = ticket.status === 'open';
                const draftReply = inquiryReplyDrafts[ticket.id] || '';
                const isReplying = busyAction === `reply_ticket_${ticket.id}`;
                const isToggling = busyAction === `status_ticket_${ticket.id}`;
                return (
                  <article
                    key={ticket.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 dir="auto" className="text-sm font-bold text-slate-900">
                            {ticket.subject}
                          </h4>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                              isOpen
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            }`}
                          >
                            {isOpen ? (
                              <Clock className="w-3 h-3 shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                            )}
                            <span>{isOpen ? t('supportStatusOpen') : t('supportStatusResolved')}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold">
                            {getSupportCategoryLabel(ticket.category)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                          <span dir="auto" className="font-semibold text-slate-800">
                            {ticket.studentName}
                          </span>
                          {ticket.groupTitle && (
                            <>
                              <span>·</span>
                              <span dir="auto">{ticket.groupTitle}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="tabular-nums">
                            {formatDateTimeWithTimeZone(ticket.createdAt, lang)}
                          </span>
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleToggleSupportTicketStatus(ticket)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                          isOpen
                            ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                            : 'border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isToggling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isOpen ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isOpen
                            ? t('academyInquiriesMarkResolvedBtn')
                            : t('academyInquiriesReopenBtn')}
                        </span>
                      </button>
                    </div>

                    <p
                      dir="auto"
                      className="text-xs text-slate-800 bg-slate-50 border border-slate-100 rounded-lg p-3 whitespace-pre-wrap break-words leading-relaxed"
                    >
                      {ticket.message}
                    </p>

                    {ticket.adminReply && (
                      <div className="p-3 rounded-lg bg-teal-50/70 border border-teal-100 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-teal-900">
                          <span>{t('supportAdminReplyLabel')}</span>
                          {ticket.repliedAt && (
                            <span className="font-normal text-teal-800 tabular-nums">
                              {formatDateTimeWithTimeZone(ticket.repliedAt, lang)}
                            </span>
                          )}
                        </div>
                        <p dir="auto" className="text-xs text-slate-800 whitespace-pre-wrap break-words">
                          {ticket.adminReply}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <SafeInput
                        type="text"
                        value={draftReply}
                        onValueChange={(val) =>
                          setInquiryReplyDrafts((prev) => ({ ...prev, [ticket.id]: val }))
                        }
                        placeholder={t('academyInquiriesReplyPlaceholder')}
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:border-teal-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busyAction !== null || !draftReply.trim()}
                        onClick={() => void handleReplySupportTicket(ticket)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {isReplying ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{t('academyInquiriesSendReplyBtn')}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 1: ADD / EDIT ACADEMY TEACHER                               */}
      {/* ================================================================= */}
      {teacherModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingTeacher ? t('editTeacherBtn') : t('addTeacherBtn')}
              </h3>
              <button
                type="button"
                onClick={() => setTeacherModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveTeacher(e)} className="space-y-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('teacherNameLabel')}
                </label>
                <SafeInput
                  type="text"
                  required
                  value={teacherNameInput}
                  onValueChange={setTeacherNameInput}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('teacherSpecialtyLabel')}
                  </label>
                  <SafeInput
                    type="text"
                    required
                    value={teacherSpecialtyInput}
                    onValueChange={setTeacherSpecialtyInput}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('teacherBranchLabel')}
                  </label>
                  <SafeInput
                    type="text"
                    value={teacherBranchInput}
                    onValueChange={setTeacherBranchInput}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('teacherLinkModeLabel')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTeacherLinkModeInput('invite')}
                    className={`py-2 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                      teacherLinkModeInput === 'invite'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {t('teacherLinkModeInvite')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherLinkModeInput('direct')}
                    className={`py-2 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                      teacherLinkModeInput === 'direct'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {t('teacherLinkModeDirect')}
                  </button>
                </div>

                <div className="space-y-1 pt-1">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('teacherUsernameLabel')}
                  </label>
                  <SafeInput
                    type="text"
                    dir="ltr"
                    placeholder={t('teacherIdentifierPlaceholder')}
                    value={teacherIdentifierInput}
                    onValueChange={setTeacherIdentifierInput}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono"
                  />
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {t('teacherUsernameHint')}
                  </p>
                </div>

                {editingTeacher?.join_code && (
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <span className="font-semibold text-slate-700">
                      {t('teacherJoinCodeLabel')}:{' '}
                      <code dir="ltr" className="font-mono font-bold text-slate-900">
                        {editingTeacher.join_code}
                      </code>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyJoinCode(editingTeacher.id, editingTeacher.join_code!)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-teal-600 text-slate-700 font-semibold cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{t('copyJoinCodeBtn')}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('teacherStatusLabel')}
                </label>
                <select
                  value={teacherStatusInput}
                  onChange={(e) =>
                    setTeacherStatusInput(e.target.value as AcademyTeacherStatus)
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="active">{t('teacherStatusActive')}</option>
                  <option value="inactive">{t('teacherStatusInactive')}</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('teacherPrivateNotesLabel')}
                </label>
                <SafeTextarea
                  rows={2}
                  value={teacherNotesInput}
                  onValueChange={setTeacherNotesInput}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {teacherFormError && (
                <p className="text-xs text-red-600">{teacherFormError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTeacherModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {t('cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'save_teacher' ? '...' : t('saveChangesBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 2: ADD STUDENT OR TRIAL SESSION DIRECTLY                    */}
      {/* ================================================================= */}
      {directModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {t('directEnrollTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setDirectModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateDirectEnrollment(e)} className="space-y-3.5">
              {/* Trial vs Package Toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDirectType('trial')}
                  className={`py-2 px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                    directType === 'trial'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {t('enrollmentTypeTrial')}
                </button>
                <button
                  type="button"
                  onClick={() => setDirectType('package')}
                  className={`py-2 px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                    directType === 'package'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {t('enrollmentTypePackage')}
                </button>
              </div>

              {/* Lookup Student @username or Pick Known Contact */}
              <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('searchByUsernameLabel')}
                </label>
                <div className="flex gap-2">
                  <SafeInput
                    type="text"
                    dir="ltr"
                    placeholder={t('studentUsernamePlaceholder')}
                    value={directUsernameInput}
                    onValueChange={setDirectUsernameInput}
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-mono"
                  />
                  <button
                    type="button"
                    disabled={directLookupBusy}
                    onClick={() => void handleLookupDirectStudent()}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {directLookupBusy ? '...' : t('lookupStudentUsernameBtn')}
                  </button>
                </div>

                {knownStudentContacts.length > 0 && (
                  <div className="space-y-1">
                    <span className="block text-[11px] text-slate-500">
                      {t('pickFromContactsLabel')}
                    </span>
                    <select
                      value={directStudentUid}
                      onChange={(e) => {
                        const chosen = knownStudentContacts.find((c) => c.uid === e.target.value);
                        if (chosen) {
                          setDirectStudentUid(chosen.uid);
                          setDirectStudentName(chosen.name);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">--</option>
                      {knownStudentContacts.map((c) => (
                        <option key={c.uid} value={c.uid}>
                          {c.name} {c.subtitle ? `(${c.subtitle})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {directStudentUid && (
                  <div className="text-xs font-bold text-teal-800 flex items-center gap-1.5 pt-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span dir="auto">{directStudentName}</span>
                  </div>
                )}
              </div>

              {/* Course / Listing Selection */}
              {myListings.length > 0 && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-800">
                    {t('linkedListingLabel')}
                  </label>
                  <select
                    value={directListingId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDirectListingId(val);
                      const found = myListings.find((l) => l.id === val);
                      if (found) setDirectCourseTitle(found.title);
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">--</option>
                    {myListings.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('courseTitleInputLabel')}
                </label>
                <SafeInput
                  type="text"
                  required
                  value={directCourseTitle}
                  onValueChange={setDirectCourseTitle}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {/* Assign Teacher */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('assignTeacherLabel')}
                </label>
                <select
                  value={directTeacherId}
                  onChange={(e) => setDirectTeacherId(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">{t('unassignedTeacher')}</option>
                  {teachers
                    .filter((tItem) => tItem.status === 'active')
                    .map((tItem) => (
                      <option key={tItem.id} value={tItem.id}>
                        {tItem.teacher_name} — {tItem.specialty}
                      </option>
                    ))}
                </select>
              </div>

              {/* Date, Time & Duration */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    {t('sessionDateRequiredLabel')}
                  </label>
                  <input
                    type="date"
                    required
                    value={directDate}
                    onChange={(e) => setDirectDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    {t('sessionTimeLabel')}
                  </label>
                  <input
                    type="time"
                    required
                    value={directTime}
                    onChange={(e) => setDirectTime(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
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
                    value={directDuration}
                    onChange={(e) => setDirectDuration(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {directType === 'package' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {t('totalSessionsLabel')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={directPackageTotal}
                      onChange={(e) => setDirectPackageTotal(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {t('agreedFeeLabel')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={directFee}
                      onChange={(e) => setDirectFee(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {t('currencyLabel')}
                    </label>
                    <input
                      type="text"
                      maxLength={16}
                      value={directCurrency}
                      onChange={(e) => setDirectCurrency(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {directType === 'package' && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={directWeeklyEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setDirectWeeklyEnabled(checked);
                        if (checked && directWeeklyDays.length === 0) {
                          const base = combineDateAndTime(directDate, directTime);
                          if (base) setDirectWeeklyDays([base.getDay()]);
                        }
                      }}
                      className="accent-teal-700"
                    />
                    <CalendarClock className="w-3.5 h-3.5 text-teal-700" />
                    <span>{t('weeklyScheduleTitle')}</span>
                  </label>

                  {directWeeklyEnabled && (
                    <div className="space-y-2">
                      <span className="block text-[11px] font-semibold text-slate-600">
                        {t('weeklyDaysLabel')}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { day: 6, label: t('weekdaySat') },
                          { day: 0, label: t('weekdaySun') },
                          { day: 1, label: t('weekdayMon') },
                          { day: 2, label: t('weekdayTue') },
                          { day: 3, label: t('weekdayWed') },
                          { day: 4, label: t('weekdayThu') },
                          { day: 5, label: t('weekdayFri') },
                        ].map((item) => {
                          const active = directWeeklyDays.includes(item.day);
                          return (
                            <button
                              key={item.day}
                              type="button"
                              onClick={() =>
                                setDirectWeeklyDays((prev) =>
                                  prev.includes(item.day)
                                    ? prev.filter((d) => d !== item.day)
                                    : [...prev, item.day]
                                )
                              }
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-teal-700 text-white border-teal-700'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {directCandidateSchedule.conflicts.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1 text-xs text-rose-900">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                    <span>
                      {t('conflictAlertTitle')} ({directCandidateSchedule.conflicts.length})
                    </span>
                  </div>
                  <div className="space-y-0.5 text-[11px]">
                    {directCandidateSchedule.conflicts.slice(0, 3).map((c, idx) => (
                      <p key={`${c.conflictingEnrollmentId}_${idx}`} dir="auto">
                        •{' '}
                        {c.reasons.includes('teacher')
                          ? t('conflictTeacherReason')
                          : t('conflictStudentReason')}
                        : {c.conflictingStudentName} — {formatDateTimeWithTimeZone(c.conflictingStart, lang)}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('initialMeetingLinkOptional')}
                </label>
                <SafeInput
                  type="url"
                  value={directMeetingUrl}
                  onValueChange={setDirectMeetingUrl}
                  placeholder={t('meetingLinkPlaceholder')}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              {directFormError && (
                <p className="text-xs text-red-600">{directFormError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDirectModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {t('cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'create_direct' ? '...' : t('createDirectEnrollBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 3: CONVERT TRIAL TO PAID PACKAGE                            */}
      {/* ================================================================= */}
      {convertTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {t('convertPackageModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p dir="auto" className="text-xs text-slate-600">
              {convertTarget.student_name} · {convertTarget.listing_title}
            </p>

            <form onSubmit={(e) => void handleConfirmConvertTrial(e)} className="space-y-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('totalSessionsLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  required
                  value={convertSessions}
                  onChange={(e) => setConvertSessions(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800">
                  {t('assignTeacherLabel')}
                </label>
                <select
                  value={convertTeacherId}
                  onChange={(e) => setConvertTeacherId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">{t('unassignedTeacher')}</option>
                  {teachers.map((tItem) => (
                    <option key={tItem.id} value={tItem.id}>
                      {tItem.teacher_name} — {tItem.specialty}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    {t('agreedFeeLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={convertAgreedFee}
                    onChange={(e) => setConvertAgreedFee(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    {t('paidAmountLedgerLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={convertPaidAmount}
                    onChange={(e) => setConvertPaidAmount(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    {t('currencyLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    value={convertCurrency}
                    onChange={(e) => setConvertCurrency(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {t('cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'convert_trial' ? '...' : t('convertToPackageBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ================================================================= */}
      {/* MODAL 4: BULK ASSIGN STUDENTS & CLASSES TO TEACHER                */}
      {/* ================================================================= */}
      {bulkAssignTeacher && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {t('assignStudentsBulkTitle')}
                </h3>
                <p dir="auto" className="text-xs text-teal-800 font-semibold truncate">
                  {bulkAssignTeacher.teacher_name} — {bulkAssignTeacher.specialty}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkAssignTeacher(null)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {t('assignStudentsBulkHint')}
            </p>

            <form onSubmit={(e) => void handleSaveBulkAssignments(e)} className="space-y-3.5">
              {providerEnrollments.length === 0 ? (
                <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                  {t('noFilterMatchesMsg')}
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {providerEnrollments.map((enr) => {
                    const checked = bulkAssignSelectedIds.includes(enr.id);
                    const otherTeacher =
                      enr.assigned_teacher_id &&
                      enr.assigned_teacher_id !== bulkAssignTeacher.id
                        ? enr.assigned_teacher_name
                        : undefined;
                    return (
                      <label
                        key={enr.id}
                        className="flex items-start gap-3 p-3 hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setBulkAssignSelectedIds((prev) =>
                                prev.includes(enr.id) ? prev : [...prev, enr.id]
                              );
                            } else {
                              setBulkAssignSelectedIds((prev) =>
                                prev.filter((id) => id !== enr.id)
                              );
                            }
                          }}
                          className="mt-1 accent-teal-700 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span dir="auto" className="text-xs font-bold text-slate-900 truncate">
                              {enr.student_name}
                            </span>
                            {isTrialEnrollment(enr) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold shrink-0">
                                {t('trialBadge')}
                              </span>
                            )}
                          </div>
                          <p dir="auto" className="text-[11px] text-slate-600 truncate">
                            {enr.listing_title}
                          </p>
                          {otherTeacher && (
                            <p dir="auto" className="text-[10px] text-amber-700 font-semibold">
                              {t('assignTeacherLabel')}: {otherTeacher}
                            </p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {bulkAssignError && (
                <p className="text-xs text-red-600">{bulkAssignError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBulkAssignTeacher(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {t('cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null || providerEnrollments.length === 0}
                  className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'bulk_assign' ? '...' : t('saveBulkAssignmentsBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <StudentEvaluationModal
        open={Boolean(evalModalTarget)}
        onClose={() => setEvalModalTarget(null)}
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
        academyOrTeacherName={profile.full_name}
        courseTitle={progressCardTarget?.courseTitle}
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
    </section>
  );
}
