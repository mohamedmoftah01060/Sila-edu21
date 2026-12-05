export type UserRole = 'super_admin' | 'student' | 'parent' | 'instructor' | 'academy';
export type AccountStatus = 'active' | 'suspended' | 'banned';
export type UserGender = 'male' | 'female' | 'prefer_not_to_say';
export type ProfileSetupStatus = 'pending' | 'skipped' | 'completed';
export type SubscriptionStatus = 'none' | 'pending_approval' | 'active' | 'expired' | 'rejected';
export type SubscriptionPlan = 'none' | 'per_listing' | 'monthly' | 'annual';
export type PaymentMethod = 'vodafone_cash' | 'instapay' | 'bank_transfer';
export type ListingType = 'offer' | 'request';
export type ListingSector = 'academic' | 'vocational' | 'soft_skills';
export type ListingTier = 'free' | 'monthly' | 'annual';
export type PaidListingDurationUnit = 'monthly' | 'annual' | 'both';
export type SessionFormat = '1_on_1' | 'group';
export type PricingModel = 'per_session' | 'monthly' | 'full_course' | 'negotiable';
export type ListingStatus = 'active' | 'paused' | 'closed' | 'moderated';
export type AgreementStatus = 'negotiating' | 'agreed' | 'enrolled';
export type MessageType = 'text' | 'receipt' | 'proposal';
export type PaymentApprovalStatus = 'pending_approval' | 'approved';
export type AttendanceStatus = 'scheduled' | 'attended' | 'completed' | 'missed';
export type NotificationType =
  | 'new_chat'
  | 'new_message'
  | 'new_enrollment'
  | 'new_comment'
  | 'payment_approved'
  | 'group_added'
  | 'class_reminder'
  | 'subscription_update'
  | 'admin_notice'
  | 'general';

export interface ProfileAttachment {
  url: string;
  name: string;
  content_type: string;
}

export interface UserProfile {
  uid: string;
  role: UserRole;
  full_name: string;
  displayName?: string;
  username?: string;
  usernameNormalized?: string;
  avatar_url?: string;
  country: string;
  city: string;
  timezone: string;
  bio?: string;
  gender?: UserGender;
  experiences?: string;
  certificates?: string;
  certificates_attachments?: ProfileAttachment[];
  academy_licenses?: string;
  academy_licenses_attachments?: ProfileAttachment[];
  intro_video?: ProfileAttachment;
  payment_info?: string;
  working_days?: string[];
  working_hours?: string;
  is_verified: boolean;
  email_verified?: boolean;
  rating_avg?: number;
  rating_count?: number;
  disclaimer_accepted: boolean;
  terms_accepted?: boolean;
  privacy_accepted?: boolean;
  profile_setup_status?: ProfileSetupStatus;
  subscription_status: SubscriptionStatus;
  subscription_plan: SubscriptionPlan;
  listing_credits?: number;
  free_listings_used?: number;
  free_listings_override?: number;
  active_subscription_id?: string;
  academy_branches?: string[];
  academy_staff?: string[];
  account_status?: AccountStatus;
  suspended_until?: Date;
  moderation_reason?: string;
  moderated_at?: Date;
  moderated_by?: string;
  is_deleted?: boolean;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  pre_delete_account_status?: AccountStatus;
  last_login_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone: string;
  username?: string;
  recovery_code?: string;
  last_login_at?: Date;
  notifications_last_checked_at?: Date;
  updated_at: Date;
}

export interface ChildProfile {
  id: string;
  parent_id: string;
  full_name: string;
  age: number;
  grade_level: string;
  learning_goals?: string;
  created_at: Date;
}

export interface ActivityLog {
  id: string;
  user_id: string;
  action_type: string;
  summary: string;
  metadata: Record<string, string | number | boolean>;
  created_at: Date;
}

export type SubscriptionVerificationMode = 'smart_auto' | 'manual_admin';
export type CollectionMode = 'link' | 'account';

export interface SubscriptionSettings {
  subscriptions_enabled: boolean;
  auto_unlock_enabled: boolean;
  free_listings_enabled?: boolean;
  free_listings_limit?: number;
  paid_listing_duration_unit?: PaidListingDurationUnit;
  currency: string;
  monthly_price: number;
  monthly_duration_days: number;
  annual_price: number;
  annual_duration_days: number;
  allowed_payment_methods: PaymentMethod[];
  collection_mode?: CollectionMode;
  collection_payment_url?: string;
  collection_account: string;
  collection_recipient: string;
  collection_instructions: string;
  updated_by?: string;
  updated_at?: Date;
}

export interface AppReleaseConfig {
  latest_version: string;
  min_supported_version: string;
  force_update: boolean;
  release_notes_ar: string;
  release_notes_en: string;
  critical_reason_ar?: string;
  critical_reason_en?: string;
  android_update_url: string;
  web_reload_recommended: boolean;
  updated_by?: string;
  updated_at?: Date;
}

export interface ContactLinksConfig {
  facebook_url: string;
  instagram_url: string;
  x_url: string;
  youtube_url: string;
  tiktok_url: string;
  linkedin_url: string;
  telegram_url: string;
  whatsapp_url: string;
  support_email: string;
  updated_by?: string;
  updated_at?: Date;
}

export interface VerifiedPaymentClaim {
  id: string;
  tx_key: string;
  user_id: string;
  user_name: string;
  payer_identifier: string;
  transaction_reference: string;
  smart_payment_code: string;
  payment_method: PaymentMethod;
  amount: number;
  currency: string;
  plan_type: 'per_listing' | 'monthly' | 'annual';
  duration_days: number;
  created_at: Date;
}

export interface SubscriptionRecord {
  id: string;
  user_id: string;
  user_name: string;
  user_role: 'instructor' | 'academy';
  plan_type: 'per_listing' | 'monthly' | 'annual';
  status: 'pending_approval' | 'active' | 'expired' | 'rejected';
  price_amount: number;
  currency?: string;
  duration_days?: number;
  payment_method: PaymentMethod;
  payer_identifier?: string;
  transaction_reference?: string;
  smart_payment_code?: string;
  claim_id?: string;
  verification_mode?: SubscriptionVerificationMode;
  payment_receipt_url?: string;
  start_date?: Date;
  end_date?: Date;
  is_deleted?: boolean;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  pre_delete_status?: SubscriptionStatus;
  created_at: Date;
  updated_at: Date;
}

export interface PaymentReceivingGroup {
  country: string;
  methods: string[];
}

export interface Listing {
  id: string;
  creator_id: string;
  creator_name: string;
  creator_role: UserRole;
  creator_verified: boolean;
  creator_avatar_url?: string;
  creator_bio?: string;
  creator_experiences?: string;
  creator_certificates?: string;
  creator_licenses?: string;
  creator_gender?: UserGender;
  payment_info?: string;
  payment_receiving_groups?: PaymentReceivingGroup[];
  listing_type: ListingType;
  sector: ListingSector;
  title: string;
  description: string;
  session_format: SessionFormat;
  pricing_model: PricingModel;
  price: number;
  currency: string;
  current_participants: number;
  max_capacity: number;
  schedule_days: string[];
  total_duration: string;
  teaching_languages?: string[];
  contact_info?: string;
  listing_tier?: ListingTier;
  duration_days?: number;
  expires_at?: Date;
  status: ListingStatus;
  is_deleted?: boolean;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  pre_delete_status?: ListingStatus;
  rating_avg?: number;
  rating_count?: number;
  created_at: Date;
  updated_at: Date;
}

export interface ListingComment {
  id: string;
  listing_id: string;
  listing_creator_id: string;
  author_id: string;
  author_name: string;
  author_username?: string;
  content: string;
  created_at: Date;
  updated_at?: Date;
}

export interface ChatThread {
  id: string;
  listing_id: string;
  listing_title: string;
  student_id: string;
  student_name: string;
  provider_id: string;
  provider_name: string;
  agreement_status: AgreementStatus;
  agreed_price: number;
  agreed_currency?: string;
  agreed_sessions_count: number;
  last_message: string;
  last_message_sender_id?: string;
  last_message_at?: Date;
  student_last_read_at?: Date;
  provider_last_read_at?: Date;
  student_hidden?: boolean;
  provider_hidden?: boolean;
  student_cleared_at?: Date;
  provider_cleared_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  attachment_url?: string;
  attachment_name?: string;
  attachment_type?: string;
  message_type: MessageType;
  offer_price?: number;
  offer_currency?: string;
  offer_sessions_count?: number;
  is_read?: boolean;
  read_at?: Date;
  created_at: Date;
  updated_at?: Date;
}

export type BillingLedgerStatus = 'paid' | 'partial' | 'unpaid';
export type LessonAttendanceValue = 'present' | 'absent' | 'excused';
export type LessonLogSource = 'auto_join' | 'manual_teacher';
export type EnrollmentType = 'package' | 'trial';
export type TrialStatus = 'none' | 'scheduled' | 'completed' | 'converted' | 'dropped';
export type AcademyTeacherStatus = 'active' | 'inactive';
export type AcademyTeacherInviteStatus = 'unlinked' | 'invited' | 'linked';
export type ScheduledSessionStatus = 'scheduled' | 'postponed' | 'completed' | 'cancelled';
export type RenewalRequestStatus = 'pending' | 'acknowledged' | 'renewed';
export type HomeworkGradeStatus = 'pending' | 'graded' | 'needs_revision';
export type SessionLinkStatus = 'pending_link' | 'link_uploaded';
export type EvaluationAttendanceStatus = 'present' | 'absent' | 'late';
export type EvaluationPerformanceRating = 'excellent' | 'good' | 'needs_followup';
export type TrialFollowupStatus = 'pending_followup' | 'converted_to_enrolled';
export type SessionQualityFeedbackSourceType = 'enrollment' | 'course_group';

export interface WeeklyScheduleConfig {
  enabled: boolean;
  weekdays: number[];
  time: string;
  duration_minutes: number;
  start_date: string;
}

export interface ScheduledSessionItem {
  id: string;
  session_number: number;
  scheduled_at: Date;
  duration_minutes: number;
  status: ScheduledSessionStatus;
  original_at?: Date;
  note?: string;
  link_status?: SessionLinkStatus;
  link_uploaded_at?: Date;
  link_uploaded_by_uid?: string;
}

export interface AcademyTeacher {
  id: string;
  academy_id: string;
  academy_name: string;
  teacher_name: string;
  specialty: string;
  branch_name?: string;
  teacher_uid?: string;
  teacher_username?: string;
  join_code?: string;
  invite_status?: AcademyTeacherInviteStatus;
  invited_uid?: string;
  invited_email_hash?: string;
  joined_at?: Date;
  status: AcademyTeacherStatus;
  private_notes?: string;
  created_at: Date;
  updated_at: Date;
}

export interface ClassEnrollment {
  id: string;
  listing_id: string;
  listing_title: string;
  student_id: string;
  student_name: string;
  provider_id: string;
  provider_name: string;
  assigned_teacher_id?: string;
  assigned_teacher_uid?: string;
  assigned_teacher_name?: string;
  substitute_teacher_id?: string;
  substitute_teacher_uid?: string;
  substitute_teacher_name?: string;
  substitute_session_id?: string;
  substitute_session_date?: string;
  enrollment_type?: EnrollmentType;
  trial_status?: TrialStatus;
  trial_recommended_level?: string;
  trial_suggested_package?: string;
  trial_followup_status?: TrialFollowupStatus;
  trial_assessment_notes?: string;
  trial_assessed_at?: Date;
  trial_assessed_by_uid?: string;
  trial_converted_at?: Date;
  scheduled_time: Date;
  duration_minutes: number;
  payment_status: PaymentApprovalStatus;
  attendance_status: AttendanceStatus;
  payment_receipt_url?: string;
  has_meeting_link: boolean;
  link_status?: SessionLinkStatus;
  link_uploaded_at?: Date;
  link_uploaded_by_uid?: string;
  package_total_sessions?: number;
  sessions_consumed?: number;
  last_attended_at?: Date;
  weekly_schedule?: WeeklyScheduleConfig;
  scheduled_sessions?: ScheduledSessionItem[];
  renewal_requested_at?: Date;
  renewal_requested_by_uid?: string;
  renewal_requested_by_name?: string;
  renewal_request_note?: string;
  renewal_request_status?: RenewalRequestStatus;
  alerts_enabled?: boolean;
  reminder_minutes_before?: number;
  student_hidden?: boolean;
  provider_hidden?: boolean;
  is_deleted?: boolean;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  linked_parent_ids?: string[];
  created_at: Date;
  updated_at: Date;
}

export interface LessonAttendanceLog {
  id: string;
  enrollment_id: string;
  listing_id: string;
  provider_id: string;
  student_id: string;
  assigned_teacher_uid?: string;
  teacher_id?: string;
  teacher_name?: string;
  recorded_by_uid?: string;
  recorded_by_name?: string;
  is_trial_session?: boolean;
  is_substitute?: boolean;
  original_teacher_uid?: string;
  session_number: number;
  source: LessonLogSource;
  attendance: LessonAttendanceValue;
  joined_at: Date;
  lesson_summary?: string;
  student_rating?: number;
  teacher_feedback?: string;
  homework_title?: string;
  homework_instructions?: string;
  homework_due_at?: Date;
  homework_attachment_url?: string;
  homework_attachment_name?: string;
  homework_attachment_type?: string;
  homework_submission_notes?: string;
  homework_submission_url?: string;
  homework_submission_name?: string;
  homework_submission_type?: string;
  homework_submitted_at?: Date;
  homework_submitted_by_uid?: string;
  homework_grade_status?: HomeworkGradeStatus;
  homework_score?: number;
  homework_max_score?: number;
  homework_grade_feedback?: string;
  homework_graded_at?: Date;
  homework_graded_by_uid?: string;
  homework_graded_by_name?: string;
  follow_up_updated_at?: Date;
  linked_parent_ids?: string[];
  created_at: Date;
  updated_at: Date;
}

export interface TeacherStudentDossier {
  enrollment_id: string;
  provider_id: string;
  student_id: string;
  payment_ledger_status: BillingLedgerStatus;
  agreed_fee: number;
  paid_amount: number;
  currency: string;
  payment_notes?: string;
  private_academic_notes?: string;
  academy_admin_notes?: string;
  next_focus_topic?: string;
  updated_at: Date;
}

export interface TeacherAcademicNote {
  enrollment_id: string;
  provider_id: string;
  student_id: string;
  assigned_teacher_uid?: string;
  author_uid: string;
  author_name: string;
  private_academic_notes?: string;
  next_focus_topic?: string;
  updated_at: Date;
}

export interface EncryptedMeetingVault {
  encrypted_meeting_url: string;
  iv: string;
  provider_id: string;
  updated_at: Date;
}

export interface ReviewRecord {
  id: string;
  provider_id: string;
  student_id: string;
  student_name: string;
  enrollment_id: string;
  listing_id: string;
  rating_teaching: number;
  rating_punctuality: number;
  rating_material: number;
  comment: string;
  created_at: Date;
  updated_at?: Date;
}

export interface CourseGroup {
  id: string;
  provider_id: string;
  provider_name: string;
  assigned_teacher_id?: string;
  assigned_teacher_uid?: string;
  assigned_teacher_name?: string;
  substitute_teacher_id?: string;
  substitute_teacher_uid?: string;
  substitute_teacher_name?: string;
  substitute_session_date?: string;
  listing_id?: string;
  listing_title?: string;
  title: string;
  member_ids: string[];
  member_names: string[];
  working_days: string[];
  working_hours: string;
  next_session_at?: Date;
  duration_minutes?: number;
  has_meeting_link?: boolean;
  link_status?: SessionLinkStatus;
  link_uploaded_at?: Date;
  link_uploaded_by_uid?: string;
  alerts_enabled?: boolean;
  reminder_minutes_before?: number;
  notes?: string;
  isChatMuted?: boolean;
  showLeaderboard?: boolean;
  next_session_utc_iso?: string;
  inviteCode?: string;
  isInviteActive?: boolean;
  inviteUsesCount?: number;
  is_deleted?: boolean;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  created_at: Date;
  updated_at: Date;
}

export interface GroupInvitePreview {
  code: string;
  groupId: string;
  providerId: string;
  providerName: string;
  teacherUid?: string;
  teacherName?: string;
  title: string;
  listingId?: string;
  listingTitle?: string;
  workingDays: string[];
  workingHours: string;
  nextSessionUtcIso?: string;
  nextSessionAt?: Date;
  durationMinutes?: number;
  price?: number;
  currency?: string;
  pricingModel?: PricingModel;
  isActive: boolean;
  usesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export type GroupPointActionType = 'attendance' | 'homework' | 'excellent_eval';

export interface GroupPointEvent {
  id: string;
  groupId: string;
  providerId: string;
  studentId: string;
  studentName: string;
  action: GroupPointActionType;
  points: number;
  monthKey: string;
  sessionDate?: string;
  awardedByUid?: string;
  createdAt: Date;
  updatedAt?: Date;
}

export interface GroupLeaderboardEntry {
  studentId: string;
  studentName: string;
  points: number;
  rank: number;
  attendancePoints: number;
  homeworkPoints: number;
  excellentPoints: number;
  eventsCount: number;
}

export type SupportTicketCategory =
  | 'technical_issue'
  | 'schedule_change'
  | 'package_renewal'
  | 'other';

export type SupportTicketStatus = 'open' | 'resolved';

export interface SupportTicket {
  id: string;
  studentId: string;
  studentName: string;
  academyId: string;
  academyName: string;
  groupId?: string;
  groupTitle?: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  adminReply?: string;
  repliedByUid?: string;
  repliedAt?: Date;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type CourseGroupMessageSenderRole = 'academy' | 'teacher' | 'student';

export interface CourseGroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderRole: CourseGroupMessageSenderRole;
  text: string;
  isPinned: boolean;
  isSystemNotice: boolean;
  createdAt: Date;
}

export interface StudentEvaluationRecord {
  id: string;
  academy_id: string;
  provider_id: string;
  group_id: string;
  group_title: string;
  teacher_uid: string;
  teacher_name: string;
  student_id: string;
  student_name: string;
  session_date: string;
  attendance_status: EvaluationAttendanceStatus;
  performance_rating: EvaluationPerformanceRating;
  numeric_score?: number;
  notes?: string;
  homework_completed?: boolean;
  is_substitute?: boolean;
  original_teacher_uid?: string;
  joined_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface CourseGroupAttendanceLog {
  id: string;
  group_id: string;
  provider_id: string;
  student_id: string;
  student_name: string;
  session_date: string;
  source?: 'auto_join';
  joined_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface SessionQualityFeedback {
  id: string;
  academy_id: string;
  provider_id: string;
  source_type: SessionQualityFeedbackSourceType;
  source_id: string;
  source_title: string;
  session_date: string;
  teacher_id?: string;
  teacher_uid?: string;
  teacher_name?: string;
  student_id: string;
  rating: number;
  comment?: string;
  created_at: Date;
  updated_at: Date;
}

export interface AppNotification {
  id: string;
  recipient_id: string;
  sender_id: string;
  sender_name: string;
  type: NotificationType;
  title: string;
  body: string;
  related_id?: string;
  target_section: 'marketplace' | 'mypage' | 'workspace' | 'classroom';
  is_read: boolean;
  is_dismissed?: boolean;
  read_at?: Date;
  dismissed_at?: Date;
  created_at: Date;
}

export type MeetingRoomTargetType = 'individual' | 'group';

export interface MeetingRoom {
  id: string;
  title: string;
  sender_id: string;
  sender_name: string;
  target_type: MeetingRoomTargetType;
  recipient_ids: string[];
  recipient_names: string[];
  group_id?: string;
  group_title?: string;
  scheduled_at?: Date;
  duration_minutes?: number;
  alerts_enabled?: boolean;
  reminder_minutes_before?: number;
  notes?: string;
  has_link: boolean;
  is_deleted?: boolean;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  created_at: Date;
  updated_at: Date;
}

export interface MeetingRoomDraftPrefill {
  targetType: MeetingRoomTargetType;
  recipientIds: string[];
  recipientNames: string[];
  groupId?: string;
  groupTitle?: string;
  title?: string;
}

export type MarketplaceRatingTargetType = 'provider' | 'listing';

export interface MarketplaceRating {
  id: string;
  target_type: MarketplaceRatingTargetType;
  provider_id: string;
  listing_id?: string;
  rater_id: string;
  rater_name: string;
  stars: number;
  comment?: string;
  created_at: Date;
  updated_at: Date;
}

export type FeatureFlagKey =
  | 'marketplace_create_listing'
  | 'marketplace_booking'
  | 'marketplace_comments'
  | 'marketplace_ratings'
  | 'workspace_chats'
  | 'classroom_meeting_rooms'
  | 'classroom_course_groups'
  | 'classroom_verified_reviews';

export interface FeatureFlagRule {
  enabled: boolean;
  rollout_percentage: number;
  disabled_message_ar?: string;
  disabled_message_en?: string;
}

export interface PlatformFeatureFlagsConfig {
  flags: Record<FeatureFlagKey, FeatureFlagRule>;
  updated_by?: string;
  updated_at?: Date;
}

export type RemoteAnnouncementTone = 'info' | 'warning' | 'success';

export interface RemoteVariablesConfig {
  announcement_enabled: boolean;
  announcement_tone: RemoteAnnouncementTone;
  announcement_text_ar: string;
  announcement_text_en: string;
  announcement_link_url: string;
  announcement_link_label_ar: string;
  announcement_link_label_en: string;
  max_active_listings_per_user: number;
  max_listing_price: number;
  max_comments_per_listing: number;
  max_group_members: number;
  max_attachment_mb: number;
  help_center_url: string;
  community_url: string;
  marketplace_notice_ar: string;
  marketplace_notice_en: string;
  updated_by?: string;
  updated_at?: Date;
}

export type AdminAuditActionType =
  | 'user_soft_delete'
  | 'user_restore'
  | 'user_hard_delete'
  | 'user_role_updated'
  | 'user_verification_updated'
  | 'user_quota_updated'
  | 'subscription_soft_delete'
  | 'subscription_restore'
  | 'subscription_approved'
  | 'subscription_rejected'
  | 'subscription_expired'
  | 'listing_soft_delete'
  | 'listing_restore'
  | 'listing_moderated'
  | 'listing_duration_updated'
  | 'chat_party_hide'
  | 'chat_party_restore'
  | 'enrollment_party_hide'
  | 'enrollment_restore'
  | 'group_soft_delete'
  | 'group_restore'
  | 'meeting_room_soft_delete'
  | 'meeting_room_restore'
  | 'user_backup_restore'
  | 'account_moderated'
  | 'user_permissions_updated'
  | 'admin_notice_sent';

export interface AdminAuditLog {
  id: string;
  actor_uid: string;
  actor_email?: string;
  action_type: AdminAuditActionType | string;
  target_user_id: string;
  target_collection: string;
  target_doc_id: string;
  reason: string;
  summary: string;
  shared_party_preserved: boolean;
  before_snapshot?: Record<string, string | number | boolean>;
  after_snapshot?: Record<string, string | number | boolean>;
  created_at: Date;
}

export interface SoftDeleteOptionsConfig {
  softDeleteOwnedSubscriptions: boolean;
  softDeleteOwnedListings: boolean;
  softDeleteOwnedGroups: boolean;
  softDeleteOwnedRooms: boolean;
  hideSharedChatsForUser: boolean;
  hideSharedEnrollmentsForUser: boolean;
  updated_by?: string;
  updated_at?: Date;
}

export type ParentStudentLinkCodeRole = 'student' | 'instructor' | 'academy' | 'assigned_teacher';
export type ParentStudentLinkCodeStatus = 'active' | 'used' | 'revoked';
export type ParentStudentLinkStatus = 'active' | 'revoked';

export interface ParentStudentLinkCode {
  code: string;
  student_uid: string;
  student_name: string;
  created_by_uid: string;
  created_by_role: ParentStudentLinkCodeRole;
  provider_id?: string;
  enrollment_id?: string;
  enrollment_ids?: string[];
  status: ParentStudentLinkCodeStatus;
  used_by_parent_uid?: string;
  used_at?: Date;
  expires_at: Date;
  created_at: Date;
}

export interface ParentStudentLink {
  id: string;
  parent_uid: string;
  parent_name: string;
  student_uid: string;
  student_name: string;
  link_code: string;
  linked_by_uid: string;
  status: ParentStudentLinkStatus;
  created_at: Date;
  updated_at: Date;
}



