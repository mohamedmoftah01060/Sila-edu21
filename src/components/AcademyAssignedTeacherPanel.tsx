import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Search,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  isAcademyTeacherMembershipActive,
  isTrialEnrollment,
} from '../lib/academyManagement';
import {
  computePackageStats,
  getEnrollmentContinuityAlert,
  hasLessonFollowUpContent,
  POST_LESSON_QUICK_PRESETS,
} from '../lib/classroomManagement';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import {
  filterIsolatedEnrollmentsForTeacher,
  filterIsolatedGroupsForTeacher,
  isSubstituteTeacherAssignment,
  resolveSessionLinkStatus,
} from '../lib/sessionMonitoring';
import { downloadAttachment, uploadAttachmentToStorage } from '../lib/storageUpload';
import { dateToDateInputValue, formatDateTimeWithTimeZone } from '../lib/utils';
import { formatScheduleDays } from '../lib/weekdays';
import {
  acceptAcademyTeacherInvite,
  fetchEnrollmentLessonLogs,
  fetchTeacherAcademicNote,
  fetchTeacherAcademyMemberships,
  recordManualSessionAttendance,
  redeemAcademyJoinCode,
  saveCourseGroupEncryptedMeetingLink,
  saveEncryptedMeetingLink,
  saveEnrollmentTrialAssessment,
  saveLessonFollowUp,
  saveTeacherAcademicNote,
  startOrOpenAcademyTeacherChat,
  updateEnrollmentTrialStatus,
  updateLessonLogAttendance,
} from '../services/silaData';
import type {
  AcademyTeacher,
  ClassEnrollment,
  CourseGroup,
  LessonAttendanceLog,
  LessonAttendanceValue,
  StudentEvaluationRecord,
  TeacherAcademicNote,
  TrialFollowupStatus,
  UserProfile,
} from '../types/sila';
import { CourseGroupChatDrawer } from './CourseGroupChatDrawer';
import { GroupInviteManagementBox } from './GroupInviteManagementBox';
import { GroupLeaderboardWidget } from './GroupLeaderboardWidget';
import { HomeworkGradingBox } from './HomeworkGradingBox';
import { ParentLinkCodeGeneratorCard } from './ParentLinkCodeGeneratorCard';
import { SafeInput, SafeTextarea } from './SafeTextField';
import { StudentEvaluationModal } from './StudentEvaluationModal';
import { StudentProgressCardModal } from './StudentProgressCardModal';
import { WeeklySchedulePlannerCard } from './WeeklySchedulePlannerCard';

interface AcademyAssignedTeacherPanelProps {
  profile: UserProfile;
  enrollments: ClassEnrollment[];
  courseGroups?: CourseGroup[];
  studentEvaluations?: StudentEvaluationRecord[];
  joiningId: string | null;
  onJoinEnrollment: (enr: ClassEnrollment) => Promise<void>;
  onJoinGroupSession?: (group: CourseGroup) => Promise<void> | void;
  onOpenChat?: (chatId: string) => void;
}

type TeacherPanelTab = 'attendance' | 'followup' | 'notes';

export function AcademyAssignedTeacherPanel({
  profile,
  enrollments,
  courseGroups = [],
  studentEvaluations = [],
  joiningId,
  onJoinEnrollment,
  onJoinGroupSession,
  onOpenChat,
}: AcademyAssignedTeacherPanelProps) {
  const { lang, t } = useLanguage();

  const assignedEnrollments = useMemo(
    () =>
      filterIsolatedEnrollmentsForTeacher({
        enrollments,
        teacherUid: profile.uid,
        excludeSelfOwned: true,
      }).sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime()),
    [enrollments, profile.uid]
  );

  const assignedGroups = useMemo(
    () =>
      filterIsolatedGroupsForTeacher({
        groups: courseGroups,
        teacherUid: profile.uid,
        excludeSelfOwned: true,
      }).sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime()),
    [courseGroups, profile.uid]
  );

  const [groupLinkDrafts, setGroupLinkDrafts] = useState<Record<string, string>>({});
  const [savingGroupLinkId, setSavingGroupLinkId] = useState<string | null>(null);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);
  const [groupActionError, setGroupActionError] = useState('');
  const [groupActionSuccess, setGroupActionSuccess] = useState('');
  const [evalModalTarget, setEvalModalTarget] = useState<{
    group: CourseGroup;
    studentId: string;
    studentName: string;
  } | null>(null);
  const [progressCardTarget, setProgressCardTarget] = useState<{
    studentId: string;
    studentName: string;
    courseTitle: string;
    academyName?: string;
    enrollment?: ClassEnrollment | null;
    lessonLogs?: LessonAttendanceLog[];
    groupEvaluations?: StudentEvaluationRecord[];
  } | null>(null);
  const [chatGroupId, setChatGroupId] = useState<string | null>(null);
  const activeChatGroup = useMemo(
    () => (chatGroupId ? assignedGroups.find((g) => g.id === chatGroupId) || null : null),
    [chatGroupId, assignedGroups]
  );

  const [memberships, setMemberships] = useState<AcademyTeacher[]>([]);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const [openingChatAcademyId, setOpeningChatAcademyId] = useState<string | null>(null);
  const [membershipError, setMembershipError] = useState('');
  const [membershipSuccess, setMembershipSuccess] = useState('');
  const [showJoinSection, setShowJoinSection] = useState(false);

  const [logsByEnrollment, setLogsByEnrollment] = useState<
    Record<string, LessonAttendanceLog[]>
  >({});
  const [notesByEnrollment, setNotesByEnrollment] = useState<
    Record<string, TeacherAcademicNote | undefined>
  >({});

  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');
  const [activeTab, setActiveTab] = useState<TeacherPanelTab>('attendance');
  const [searchQuery, setSearchQuery] = useState('');

  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [meetingLinkDraft, setMeetingLinkDraft] = useState('');

  // Trial assessment drafts
  const [trialRecLevelDraft, setTrialRecLevelDraft] = useState('');
  const [trialSugPkgDraft, setTrialSugPkgDraft] = useState('');
  const [trialFollowupDraft, setTrialFollowupDraft] = useState<TrialFollowupStatus>('pending_followup');
  const [trialNotesDraft, setTrialNotesDraft] = useState('');

  // Follow-up & homework drafts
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

  // Teacher private academic notes drafts (isolated from academy_admin_notes & financial ledger)
  const [privateNotesDraft, setPrivateNotesDraft] = useState('');
  const [nextFocusDraft, setNextFocusDraft] = useState('');

  useEffect(() => {
    if (profile.role !== 'instructor' && profile.role !== 'super_admin') {
      setMemberships([]);
      return;
    }
    let cancelled = false;
    void fetchTeacherAcademyMemberships(profile.uid)
      .then((rows) => {
        if (!cancelled) setMemberships(rows);
      })
      .catch((err) => {
        console.warn('Teacher academy memberships fetch warning:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [profile.uid, profile.role]);

  const linkedMemberships = useMemo(
    () => memberships.filter((m) => m.teacher_uid === profile.uid),
    [memberships, profile.uid]
  );

  const pendingInvites = useMemo(
    () =>
      memberships.filter(
        (m) =>
          m.invite_status === 'invited' &&
          m.teacher_uid !== profile.uid &&
          m.status === 'active'
      ),
    [memberships, profile.uid]
  );

  const filteredEnrollments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return assignedEnrollments;
    return assignedEnrollments.filter((enr) => {
      const hay = `${enr.student_name} ${enr.listing_title} ${enr.provider_name}`.toLowerCase();
      return hay.includes(q);
    });
  }, [assignedEnrollments, searchQuery]);

  useEffect(() => {
    if (assignedEnrollments.length === 0) {
      setSelectedEnrollmentId('');
      return;
    }
    const stillVisible = filteredEnrollments.some((e) => e.id === selectedEnrollmentId);
    if (!stillVisible) {
      const next = filteredEnrollments[0] || assignedEnrollments[0];
      if (next && next.id !== selectedEnrollmentId) {
        setSelectedEnrollmentId(next.id);
      }
    }
  }, [filteredEnrollments, assignedEnrollments, selectedEnrollmentId]);

  const selectedEnrollment = useMemo(
    () =>
      filteredEnrollments.find((e) => e.id === selectedEnrollmentId) ||
      filteredEnrollments[0] ||
      null,
    [filteredEnrollments, selectedEnrollmentId]
  );

  const activeSelectedEnrollmentId = selectedEnrollment?.id || '';

  const refreshSelectedLogs = useCallback(
    async (enrollmentId: string) => {
      if (!enrollmentId) return;
      try {
        const logs = await fetchEnrollmentLessonLogs(enrollmentId, {
          assignedTeacherUid: profile.uid,
        });
        setLogsByEnrollment((prev) => ({ ...prev, [enrollmentId]: logs }));
      } catch (err) {
        console.warn('Assigned teacher logs fetch warning:', enrollmentId, err);
      }
    },
    [profile.uid]
  );

  const refreshSelectedNote = useCallback(async (enrollmentId: string) => {
    if (!enrollmentId) return;
    try {
      const note = await fetchTeacherAcademicNote(enrollmentId);
      setNotesByEnrollment((prev) => ({ ...prev, [enrollmentId]: note ?? undefined }));
    } catch (err) {
      console.warn('Assigned teacher notes fetch warning:', enrollmentId, err);
    }
  }, []);

  // Bounded Step D: on-demand fetch only for the single selected enrollment (0 persistent listeners)
  useEffect(() => {
    if (!activeSelectedEnrollmentId) return;
    void refreshSelectedLogs(activeSelectedEnrollmentId);
    void refreshSelectedNote(activeSelectedEnrollmentId);
  }, [activeSelectedEnrollmentId, refreshSelectedLogs, refreshSelectedNote]);

  const selectedLogs = useMemo(
    () => (selectedEnrollment ? logsByEnrollment[selectedEnrollment.id] || [] : []),
    [selectedEnrollment, logsByEnrollment]
  );

  const selectedNote = selectedEnrollment
    ? notesByEnrollment[selectedEnrollment.id]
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
    setMeetingLinkDraft('');
    setActionError('');
    setActionSuccess('');
    setTrialRecLevelDraft(selectedEnrollment.trial_recommended_level || '');
    setTrialSugPkgDraft(selectedEnrollment.trial_suggested_package || '');
    setTrialFollowupDraft(selectedEnrollment.trial_followup_status || 'pending_followup');
    setTrialNotesDraft(selectedEnrollment.trial_assessment_notes || '');
    if (isSubstituteTeacherAssignment(selectedEnrollment, profile.uid) && activeTab === 'notes') {
      setActiveTab('attendance');
    }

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
    setPrivateNotesDraft(selectedNote?.private_academic_notes || '');
    setNextFocusDraft(selectedNote?.next_focus_topic || '');
  }, [selectedEnrollment?.id, selectedNote]);

  const selectedMembership = useMemo(() => {
    if (!selectedEnrollment) return null;
    return (
      memberships.find(
        (m) =>
          selectedEnrollment.assigned_teacher_id &&
          m.id === selectedEnrollment.assigned_teacher_id
      ) ||
      memberships.find(
        (m) =>
          m.academy_id === selectedEnrollment.provider_id &&
          m.teacher_uid === profile.uid
      ) ||
      null
    );
  }, [memberships, selectedEnrollment, profile.uid]);

  const isSelectedMembershipPaused = Boolean(
    selectedMembership && !isAcademyTeacherMembershipActive(selectedMembership)
  );

  if (profile.role === 'academy') {
    return null;
  }

  const showMembershipSuccess = (msg: string) => {
    setMembershipSuccess(msg);
    window.setTimeout(() => {
      setMembershipSuccess((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const handleRedeemJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim() || joiningByCode) return;
    setMembershipError('');
    setMembershipSuccess('');
    setJoiningByCode(true);
    try {
      await redeemAcademyJoinCode({
        code: joinCodeInput,
        teacherProfile: profile,
      });
      const updatedMemberships = await fetchTeacherAcademyMemberships(profile.uid);
      setMemberships(updatedMemberships);
      setJoinCodeInput('');
      showMembershipSuccess(t('joinByCodeSuccessMsg'));
    } catch (err) {
      setMembershipError(formatFirestoreUiError(err, lang));
    } finally {
      setJoiningByCode(false);
    }
  };

  const handleAcceptInvite = async (invite: AcademyTeacher) => {
    if (acceptingInviteId) return;
    setMembershipError('');
    setMembershipSuccess('');
    setAcceptingInviteId(invite.id);
    try {
      await acceptAcademyTeacherInvite({
        teacherDoc: invite,
        teacherProfile: profile,
      });
      const updatedMemberships = await fetchTeacherAcademyMemberships(profile.uid);
      setMemberships(updatedMemberships);
      showMembershipSuccess(t('joinByCodeSuccessMsg'));
    } catch (err) {
      setMembershipError(formatFirestoreUiError(err, lang));
    } finally {
      setAcceptingInviteId(null);
    }
  };

  const handleOpenAcademyChat = async (academyUid: string, academyName: string) => {
    if (!onOpenChat || openingChatAcademyId) return;
    setMembershipError('');
    setOpeningChatAcademyId(academyUid);
    try {
      const chatId = await startOrOpenAcademyTeacherChat({
        academyUid,
        academyName,
        teacherUid: profile.uid,
        teacherName: profile.full_name,
        currentUser: profile,
      });
      onOpenChat(chatId);
    } catch (err) {
      setMembershipError(formatFirestoreUiError(err, lang));
    } finally {
      setOpeningChatAcademyId(null);
    }
  };

  const showSuccess = (msg: string) => {
    setActionSuccess(msg);
    window.setTimeout(() => {
      setActionSuccess((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const handleRecordManualAttendance = async (attendance: LessonAttendanceValue) => {
    if (!selectedEnrollment || busyAction || isSelectedMembershipPaused) return;
    setActionError('');
    setBusyAction(`manual_${attendance}`);
    try {
      await recordManualSessionAttendance({
        enrollment: selectedEnrollment,
        provider: profile,
        attendance,
        currentLogs: selectedLogs,
      });
      await refreshSelectedLogs(selectedEnrollment.id);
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
    if (!selectedEnrollment || busyAction || isSelectedMembershipPaused) return;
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
      await refreshSelectedLogs(selectedEnrollment.id);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveLink = async () => {
    if (
      !selectedEnrollment ||
      !meetingLinkDraft.trim() ||
      busyAction ||
      isSelectedMembershipPaused
    ) {
      return;
    }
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

  const handleSaveGroupLink = async (group: CourseGroup) => {
    const draft = (groupLinkDrafts[group.id] || '').trim();
    if (!draft || savingGroupLinkId) return;
    setGroupActionError('');
    setGroupActionSuccess('');
    setSavingGroupLinkId(group.id);
    try {
      await saveCourseGroupEncryptedMeetingLink({
        group,
        sender: profile,
        rawUrl: draft,
        lang,
      });
      setGroupLinkDrafts((prev) => ({ ...prev, [group.id]: '' }));
      setGroupActionSuccess(t('linkUploadedSentMsg'));
    } catch (err) {
      setGroupActionError(formatFirestoreUiError(err, lang));
    } finally {
      setSavingGroupLinkId(null);
    }
  };

  const handleMarkTrialCompleted = async () => {
    if (!selectedEnrollment || busyAction || isSelectedMembershipPaused) return;
    setActionError('');
    setBusyAction('trial_done');
    try {
      await updateEnrollmentTrialStatus({
        enrollment: selectedEnrollment,
        actorUid: profile.uid,
        trialStatus: 'completed',
      });
      showSuccess(t('trialMarkedCompletedSuccess'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveTrialAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction || isSelectedMembershipPaused) return;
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
        secondaryAllowedUserId: selectedEnrollment.provider_id,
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
    if (
      !selectedEnrollment ||
      busyAction ||
      uploadingHwFile ||
      isSelectedMembershipPaused
    ) {
      return;
    }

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
      await refreshSelectedLogs(selectedEnrollment.id);
      showSuccess(t('followupSavedMsg'));
    } catch (err) {
      setActionError(formatFirestoreUiError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveTeacherNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrollment || busyAction || isSelectedMembershipPaused) return;
    setActionError('');
    setBusyAction('notes');
    try {
      await saveTeacherAcademicNote({
        enrollment: selectedEnrollment,
        author: profile,
        privateAcademicNotes: privateNotesDraft,
        nextFocusTopic: nextFocusDraft,
      });
      await refreshSelectedNote(selectedEnrollment.id);
      showSuccess(t('teacherNotesSavedSecureSuccess'));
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

  const selectedStats = selectedEnrollment
    ? computePackageStats(selectedEnrollment, selectedLogs)
    : null;

  const hasTeacherContext =
    profile.role === 'instructor' ||
    linkedMemberships.length > 0 ||
    pendingInvites.length > 0 ||
    assignedEnrollments.length > 0 ||
    assignedGroups.length > 0;

  if (!hasTeacherContext && !showJoinSection) {
    return (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowJoinSection(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5 text-teal-700" />
          <span>{t('openAcademyJoinSectionBtn')}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* Academy Memberships, Pending Invitations & Join by Invite Code */}
      <section
        aria-label={t('academyMembershipsTitle')}
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 min-w-0"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {t('academyMembershipsTitle')}
              </h2>
            </div>
            <p className="text-xs text-slate-600">{t('academyMembershipsSubtitle')}</p>
          </div>

          <form
            onSubmit={(e) => void handleRedeemJoinCode(e)}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto"
          >
            <div className="relative flex-1 md:w-56">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                dir="ltr"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value)}
                placeholder={t('joinByCodePlaceholder')}
                aria-label={t('joinByCodeLabel')}
                className="w-full ps-8 pe-3 py-2 text-xs font-mono-tabular uppercase border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={joiningByCode || !joinCodeInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {joiningByCode ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>{t('joinByCodeBtn')}</span>
            </button>
          </form>
        </div>

        {membershipError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="break-words">{membershipError}</span>
          </div>
        )}
        {membershipSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{membershipSuccess}</span>
          </div>
        )}

        {pendingInvites.length > 0 && (
          <div className="space-y-2 pt-1 border-t border-slate-100">
            <h3 className="text-xs font-bold text-amber-900">
              {t('pendingAcademyInvitesTitle')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {pendingInvites.map((invite) => (
                <div
                  key={invite.id}
                  className="p-3 rounded-xl border border-amber-200 bg-amber-50/60 flex items-center justify-between gap-2 min-w-0"
                >
                  <div className="min-w-0">
                    <p dir="auto" className="text-xs font-bold text-slate-900 truncate">
                      {invite.academy_name}
                    </p>
                    <p dir="auto" className="text-[11px] text-slate-600 truncate">
                      {invite.specialty}
                      {invite.branch_name ? ` · ${invite.branch_name}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={acceptingInviteId !== null}
                    onClick={() => void handleAcceptInvite(invite)}
                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {acceptingInviteId === invite.id ? '...' : t('acceptInviteBtn')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {linkedMemberships.length > 0 && (
          <div className="space-y-2 pt-1 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-700">
              {t('connectedAcademiesTitle')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {linkedMemberships.map((mem) => {
                const isActive = isAcademyTeacherMembershipActive(mem);
                return (
                  <div
                    key={mem.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 min-w-0"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p dir="auto" className="text-xs font-bold text-slate-900 truncate">
                          {mem.academy_name}
                        </p>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {isActive ? t('teacherStatusActive') : t('teacherStatusInactive')}
                        </span>
                      </div>
                      <p dir="auto" className="text-[11px] text-slate-600 truncate">
                        {mem.specialty}
                        {mem.branch_name ? ` · ${mem.branch_name}` : ''}
                      </p>
                    </div>
                    {onOpenChat && (
                      <button
                        type="button"
                        disabled={openingChatAcademyId !== null}
                        onClick={() =>
                          void handleOpenAcademyChat(mem.academy_id, mem.academy_name)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-white hover:bg-teal-50 text-teal-800 text-[11px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>
                          {openingChatAcademyId === mem.academy_id
                            ? '...'
                            : t('openAcademyChatBtn')}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Strictly Isolated Academy Assigned Groups & Per-Student Evaluation */}
      {(assignedGroups.length > 0 || linkedMemberships.length > 0) && (
        <section
          aria-label={t('assignedGroupsSectionTitle')}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-teal-700 shrink-0" />
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {t('assignedGroupsSectionTitle')}
                </h2>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  ({assignedGroups.length})
                </span>
              </div>
              <p className="text-xs text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>{t('isolatedTeacherGroupsNotice')}</span>
              </p>
            </div>
            <p className="text-[11px] text-slate-500">{t('clickStudentToEvaluateHint')}</p>
          </div>

          {groupActionError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <span>{groupActionError}</span>
            </div>
          )}
          {groupActionSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{groupActionSuccess}</span>
            </div>
          )}

          {assignedGroups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5 text-center text-xs text-slate-500">
              {t('noAssignedGroupsYet')}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {assignedGroups.map((grp) => {
                const linkStatus = resolveSessionLinkStatus(grp);
                const isSubOnly = isSubstituteTeacherAssignment(grp, profile.uid);
                const groupMembership = linkedMemberships.find(
                  (m) => m.academy_id === grp.provider_id
                );
                const isGroupPaused = groupMembership
                  ? !isAcademyTeacherMembershipActive(groupMembership)
                  : false;
                const draftVal = groupLinkDrafts[grp.id] || '';
                return (
                  <article
                    key={grp.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 dir="auto" className="text-sm font-bold text-slate-900 truncate">
                            {grp.title}
                          </h3>
                          {isSubOnly && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-bold tabular-nums shrink-0">
                              {t('substituteSingleSessionBadge')}
                              {grp.substitute_session_date ? ` · ${grp.substitute_session_date}` : ''}
                            </span>
                          )}
                        </div>
                        <p dir="auto" className="text-[11px] text-slate-600 truncate">
                          {grp.provider_name}
                          {grp.listing_title ? ` · ${grp.listing_title}` : ''}
                        </p>
                        {isSubOnly && (
                          <p className="text-[10px] text-indigo-800 font-medium">
                            {t('substituteDateLockedNote')}
                          </p>
                        )}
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
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums shrink-0">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>
                              {t('linkUploadedBadge')}
                              {grp.link_uploaded_at
                                ? ` · ${formatDateTimeWithTimeZone(grp.link_uploaded_at, lang)}`
                                : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold shrink-0">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{t('pendingLinkBadge')}</span>
                          </span>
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

                    {/* Group Meeting Link Upload */}
                    {!isGroupPaused && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="url"
                          value={draftVal}
                          onChange={(e) =>
                            setGroupLinkDrafts((prev) => ({ ...prev, [grp.id]: e.target.value }))
                          }
                          placeholder={t('sessionLinkInputPlaceholder')}
                          className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={savingGroupLinkId === grp.id || !draftVal.trim()}
                            onClick={() => void handleSaveGroupLink(grp)}
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {savingGroupLinkId === grp.id ? '...' : t('saveAndSendLinkBtn')}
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
                    )}

                    <GroupInviteManagementBox
                      compact
                      group={grp}
                      currentUser={profile}
                    />

                    {/* Enrolled Students List (Click to open individual evaluation modal) */}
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
                                    academyName: grp.provider_name,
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
        </section>
      )}

      {assignedEnrollments.length > 0 && (
        <section
          aria-label={t('assignedClassesTitle')}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 min-w-0"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-teal-700 shrink-0" />
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  {t('assignedClassesTitle')}
                </h2>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t('assignedClassesSubtitle')}
              </p>
            </div>

            <div className="relative w-full md:w-72 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchStudentsPlaceholder')}
                className="w-full ps-9 pe-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
              />
            </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Roster: Assigned Students */}
        <div className="lg:col-span-5 border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden bg-white">
          {filteredEnrollments.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {t('noFilterMatchesMsg')}
            </div>
          ) : (
            filteredEnrollments.map((enr) => {
              const isSelected = selectedEnrollment?.id === enr.id;
              const logs = logsByEnrollment[enr.id];
              const stats = computePackageStats(enr, logs);
              const isTrial = isTrialEnrollment(enr);
              const isSubOnly = isSubstituteTeacherAssignment(enr, profile.uid);
              const alertInfo = getEnrollmentContinuityAlert(enr, logs);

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
                        {isSubOnly && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-bold shrink-0">
                            {t('substituteSingleSessionBadge')}
                          </span>
                        )}
                      </div>
                      <p dir="auto" className="text-xs text-slate-500 truncate">
                        {enr.listing_title}
                      </p>
                      <p dir="auto" className="inline-flex items-center gap-1 text-[11px] text-teal-800 font-medium">
                        <Building2 className="w-3 h-3 shrink-0" />
                        <span className="truncate">{enr.provider_name}</span>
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

                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      {t('consumedLabel')}:{' '}
                      <strong className="text-slate-900 tabular-nums">
                        {stats.consumedSessions}/{stats.totalSessions}
                      </strong>
                    </span>
                    <span className="tabular-nums">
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
          {selectedEnrollment && selectedStats ? (() => {
            const isSelectedSubOnly = isSubstituteTeacherAssignment(selectedEnrollment, profile.uid);
            return (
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
                      {isTrialEnrollment(selectedEnrollment) && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold shrink-0">
                          {selectedEnrollment.trial_status === 'converted'
                            ? t('trialStatusConverted')
                            : selectedEnrollment.trial_status === 'completed'
                            ? t('trialStatusCompleted')
                            : selectedEnrollment.trial_status === 'dropped'
                            ? t('trialStatusDropped')
                            : t('trialStatusScheduled')}
                        </span>
                      )}
                      {isSelectedSubOnly && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-900 text-[10px] font-bold tabular-nums shrink-0">
                          {t('substituteSingleSessionBadge')}
                          {selectedEnrollment.substitute_session_date
                            ? ` · ${selectedEnrollment.substitute_session_date}`
                            : ''}
                        </span>
                      )}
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
                      {selectedEnrollment.provider_name} · {selectedEnrollment.listing_title} ·{' '}
                      <span className="tabular-nums">
                        {formatDateTimeWithTimeZone(selectedEnrollment.scheduled_time, lang)}
                      </span>
                    </p>
                    {isSelectedSubOnly && (
                      <p className="text-[11px] text-indigo-800 font-medium">
                        {t('substituteDateLockedNote')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setProgressCardTarget({
                          studentId: selectedEnrollment.student_id,
                          studentName: selectedEnrollment.student_name,
                          courseTitle: selectedEnrollment.listing_title,
                          academyName: selectedEnrollment.provider_name,
                          enrollment: selectedEnrollment,
                          lessonLogs: selectedLogs,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t('openProgressCardBtn')}</span>
                    </button>

                    {onOpenChat && (
                      <button
                        type="button"
                        disabled={openingChatAcademyId !== null}
                        onClick={() =>
                          void handleOpenAcademyChat(
                            selectedEnrollment.provider_id,
                            selectedEnrollment.provider_name
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-white hover:bg-teal-50 text-teal-800 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{t('openAcademyChatBtn')}</span>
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
                        <span>{t('joinSessionBtn')}</span>
                      </button>
                    )}

                    {!isSelectedSubOnly &&
                      isTrialEnrollment(selectedEnrollment) &&
                      selectedEnrollment.trial_status === 'scheduled' && (
                        <button
                          type="button"
                          disabled={busyAction !== null || isSelectedMembershipPaused}
                          onClick={() => void handleMarkTrialCompleted()}
                          className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {t('markTrialCompletedBtn')}
                        </button>
                      )}
                  </div>
                </div>

                {isSelectedMembershipPaused && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{t('pausedTeacherBanner')}</span>
                  </div>
                )}

                {/* Parent Link Code Generator for Assigned Student */}
                <ParentLinkCodeGeneratorCard
                  studentUid={selectedEnrollment.student_id}
                  studentName={selectedEnrollment.student_name}
                  enrollment={selectedEnrollment}
                  compact
                  disabled={isSelectedMembershipPaused || isSelectedSubOnly}
                />

                {/* Sub-tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('attendance')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      activeTab === 'attendance'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{t('tabAttendancePackage')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('followup')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      activeTab === 'followup'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{t('tabLessonFollowup')}</span>
                  </button>
                  {!isSelectedSubOnly && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('notes')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        activeTab === 'notes'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>{t('assignedTeacherNotesLabel')}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* TAB 1: Attendance, Package Read-only Counter & Encrypted Video Link */}
              {activeTab === 'attendance' && (
                <div className="p-4 sm:p-5 space-y-5">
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
                      <span className="text-lg font-bold text-teal-700 tabular-nums">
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

                  {selectedEnrollment.attendance_status !== 'completed' && !isSelectedMembershipPaused && (
                    <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-slate-100">
                      <button
                        type="button"
                        disabled={
                          busyAction !== null ||
                          isSelectedMembershipPaused ||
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
                          isSelectedMembershipPaused ||
                          selectedEnrollment.payment_status !== 'approved'
                        }
                        onClick={() => void handleRecordManualAttendance('absent')}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {t('recordManualAbsentBtn')}
                      </button>
                    </div>
                  )}

                  {/* Recurring Weekly Schedule View & Single-Session Postpone */}
                  <WeeklySchedulePlannerCard
                    enrollment={selectedEnrollment}
                    allEnrollments={assignedEnrollments}
                    actorProfile={profile}
                    canEditWeeklyConfig={false}
                    canPostponeSession={
                      selectedEnrollment.attendance_status !== 'completed' &&
                      !isSelectedMembershipPaused &&
                      !isSelectedSubOnly
                    }
                    canUploadLink={
                      selectedEnrollment.attendance_status !== 'completed' &&
                      !isSelectedMembershipPaused
                    }
                    canMarkCompleted={
                      selectedEnrollment.attendance_status !== 'completed' &&
                      !isSelectedMembershipPaused
                    }
                    substituteSessionDate={
                      isSelectedSubOnly ? selectedEnrollment.substitute_session_date : undefined
                    }
                    onJoinEnrollment={() => void onJoinEnrollment(selectedEnrollment)}
                    joining={joiningId === selectedEnrollment.id}
                    onUpdated={showSuccess}
                    onError={setActionError}
                  />

                  {/* Post-Trial Assessment Form */}
                  {isTrialEnrollment(selectedEnrollment) && !isSelectedSubOnly && (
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
                            <option value="pending_followup">{t('trialFollowupPending')}</option>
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
                          disabled={busyAction !== null || isSelectedMembershipPaused}
                          className="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === 'trial_assess' ? '...' : t('saveTrialAssessmentBtn')}
                        </button>
                      </div>
                    </form>
                  )}

                  {selectedEnrollment.attendance_status !== 'completed' && !isSelectedMembershipPaused && (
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
                          disabled={
                            busyAction !== null ||
                            isSelectedMembershipPaused ||
                            !meetingLinkDraft.trim()
                          }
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
                              <div className="flex items-center gap-2 font-semibold text-slate-900">
                                <span className="tabular-nums">
                                  {t('sessionNumberPrefix')}
                                  {log.session_number}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="text-slate-600 font-normal">
                                  {formatDateTimeWithTimeZone(log.joined_at, lang)}
                                </span>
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
                                {log.teacher_name ? ` · ${log.teacher_name}` : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <select
                                value={log.attendance}
                                disabled={busyAction !== null || isSelectedMembershipPaused}
                                onChange={(e) =>
                                  void handleToggleLogAttendance(
                                    log,
                                    e.target.value as LessonAttendanceValue
                                  )
                                }
                                className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 font-semibold text-slate-800 disabled:opacity-60"
                              >
                                <option value="present">{t('statusPresent')}</option>
                                <option value="absent">{t('statusAbsent')}</option>
                                <option value="excused">{t('statusExcused')}</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => {
                                  loadFollowUpLogIntoDraft(log);
                                  setActiveTab('followup');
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

              {/* TAB 2: Post-Lesson Follow-up & Homework */}
              {activeTab === 'followup' && (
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
                            isSelectedMembershipPaused ||
                            selectedEnrollment.payment_status !== 'approved'
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <span>
                            {busyAction === 'followup' ? '...' : t('saveAndShareFollowupBtn')}
                          </span>
                        </button>
                      </div>
                    </div>
                  </form>

                  {(selectedLogs.some(
                    (l) =>
                      hasLessonFollowUpContent(l) ||
                      Boolean(l.homework_submitted_at || l.homework_graded_at)
                  )) && (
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
                              canGrade={!isSelectedMembershipPaused}
                              onGraded={(msg) => {
                                showSuccess(msg);
                                void refreshSelectedLogs(selectedEnrollment.id);
                              }}
                              onError={setActionError}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Isolated Assigned Teacher Academic Notes */}
              {activeTab === 'notes' && !isSelectedSubOnly && (
                <form
                  onSubmit={(e) => void handleSaveTeacherNotes(e)}
                  className="p-4 sm:p-5 space-y-4"
                >
                  <div className="p-3 rounded-xl bg-slate-900 text-slate-100 text-xs flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t('assignedTeacherDossierBanner')}</span>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-800">
                      {t('assignedTeacherNotesLabel')}
                    </label>
                    <SafeTextarea
                      rows={4}
                      value={privateNotesDraft}
                      onValueChange={setPrivateNotesDraft}
                      placeholder={t('assignedTeacherNotesPlaceholder')}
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
                      disabled={busyAction !== null || isSelectedMembershipPaused}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'notes' ? '...' : t('saveTeacherNotesBtn')}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </>
            );
          })() : (
            <div className="p-10 text-center text-xs text-slate-500">
              {t('noFilterMatchesMsg')}
            </div>
          )}
        </div>
      </div>
        </section>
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
        academyOrTeacherName={progressCardTarget?.academyName || profile.full_name}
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
    </div>
  );
}
