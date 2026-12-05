import type { UserRole } from '../types/sila';

export type AppScreenSection =
  | 'marketplace'
  | 'mypage'
  | 'workspace'
  | 'classroom'
  | 'settings'
  | 'admin';

export interface ListenerGatingInput {
  isAuthenticatedAndVerified: boolean;
  role: UserRole | null | undefined;
  isSuperAdmin: boolean;
  activeSection: AppScreenSection;
  hasProfileModalTarget?: boolean;
  hasPendingInviteCode?: boolean;
  isBackgrounded?: boolean;
}

export interface AppRealtimeListenerPlan {
  // AuthContext persistent listeners
  authUserProfile: boolean;

  // Platform settings persistent listeners (non-admins use one-time getDoc)
  platformSettingsLive: boolean;

  // Marketplace public listeners
  marketplaceListings: boolean;
  marketplaceReviews: boolean;
  marketplaceRatings: boolean;

  // Personal listings listener
  myOwnListings: boolean;

  // Chats
  chatsAsStudent: boolean;
  chatsAsProvider: boolean;
  allChatsAdmin: boolean;

  // Enrollments
  enrollmentsAsStudent: boolean;
  enrollmentsAsProvider: boolean;
  enrollmentsAsAssignedTeacher: boolean;
  enrollmentsAsSubstituteTeacher: boolean;
  enrollmentsAsLinkedParent: boolean;
  allEnrollmentsAdmin: boolean;

  // Parent-student links
  parentLinkedStudents: boolean;
  studentLinkedParents: boolean;

  // Classroom cohorts & rooms
  courseGroupsAsProvider: boolean;
  courseGroupsAsAssignedTeacher: boolean;
  courseGroupsAsSubstituteTeacher: boolean;
  courseGroupsAsMember: boolean;
  meetingRoomsSent: boolean;
  meetingRoomsReceived: boolean;

  // Classroom role-specific feedback & support
  studentQualityFeedback: boolean;
  academyQualityFeedback: boolean;
  studentSupportTickets: boolean;
  academySupportTickets: boolean;
  academyTeachersAdminPanel: boolean;

  // Unread notifications
  unreadNotifications: boolean;

  // Super Admin global listeners
  adminGlobalCollections: boolean;
}

export function getAppRealtimeListenerPlan(
  input: ListenerGatingInput
): AppRealtimeListenerPlan {
  const {
    isAuthenticatedAndVerified,
    role,
    isSuperAdmin,
    activeSection,
    hasProfileModalTarget = false,
    hasPendingInviteCode = false,
    isBackgrounded = false,
  } = input;

  const hasRealRole = Boolean(isAuthenticatedAndVerified && role);
  const resolvedRole = hasRealRole ? role : null;
  const authUserProfile = Boolean(isAuthenticatedAndVerified || resolvedRole !== null);

  if (isBackgrounded) {
    return {
      authUserProfile,
      platformSettingsLive: false,
      marketplaceListings: false,
      marketplaceReviews: false,
      marketplaceRatings: false,
      myOwnListings: false,
      chatsAsStudent: false,
      chatsAsProvider: false,
      allChatsAdmin: false,
      enrollmentsAsStudent: false,
      enrollmentsAsProvider: false,
      enrollmentsAsAssignedTeacher: false,
      enrollmentsAsSubstituteTeacher: false,
      enrollmentsAsLinkedParent: false,
      allEnrollmentsAdmin: false,
      parentLinkedStudents: false,
      studentLinkedParents: false,
      courseGroupsAsProvider: false,
      courseGroupsAsAssignedTeacher: false,
      courseGroupsAsSubstituteTeacher: false,
      courseGroupsAsMember: false,
      meetingRoomsSent: false,
      meetingRoomsReceived: false,
      studentQualityFeedback: false,
      academyQualityFeedback: false,
      studentSupportTickets: false,
      academySupportTickets: false,
      academyTeachersAdminPanel: false,
      unreadNotifications: false,
      adminGlobalCollections: false,
    };
  }

  const isMarketplaceVisible =
    activeSection === 'marketplace' || isSuperAdmin || hasProfileModalTarget;
  const isClassroom = activeSection === 'classroom';
  const isMyPage = activeSection === 'mypage';
  const isWorkspace = activeSection === 'workspace';

  const isProviderRole =
    resolvedRole === 'instructor' || resolvedRole === 'academy';
  const isInstructor = resolvedRole === 'instructor';
  const isAcademy = resolvedRole === 'academy';
  const isStudent = resolvedRole === 'student';
  const isParent = resolvedRole === 'parent';

  const needsGroupsScreen =
    isClassroom || isMyPage || hasPendingInviteCode || isSuperAdmin;

  return {
    authUserProfile,

    platformSettingsLive: Boolean(isAuthenticatedAndVerified && isSuperAdmin),

    marketplaceListings: isMarketplaceVisible,
    marketplaceReviews: isMarketplaceVisible,
    marketplaceRatings: isMarketplaceVisible,

    myOwnListings:
      hasRealRole &&
      (isSuperAdmin || (isProviderRole && (activeSection === 'marketplace' || isMyPage))),

    allChatsAdmin: Boolean(hasRealRole && isSuperAdmin),
    chatsAsStudent:
      Boolean(hasRealRole && !isSuperAdmin && (isStudent || isParent || isProviderRole)),
    chatsAsProvider:
      Boolean(hasRealRole && !isSuperAdmin && isProviderRole),

    allEnrollmentsAdmin: Boolean(hasRealRole && isSuperAdmin),
    enrollmentsAsStudent:
      Boolean(hasRealRole && !isSuperAdmin && (isStudent || isParent)),
    enrollmentsAsProvider:
      Boolean(hasRealRole && !isSuperAdmin && isProviderRole && (isClassroom || isMyPage)),
    enrollmentsAsAssignedTeacher:
      Boolean(hasRealRole && !isSuperAdmin && isInstructor && isClassroom),
    enrollmentsAsSubstituteTeacher:
      Boolean(hasRealRole && !isSuperAdmin && isInstructor && isClassroom),
    enrollmentsAsLinkedParent:
      Boolean(hasRealRole && !isSuperAdmin && isParent && (isClassroom || isWorkspace)),

    parentLinkedStudents:
      Boolean(hasRealRole && !isSuperAdmin && isParent && (isClassroom || isWorkspace)),
    studentLinkedParents:
      Boolean(hasRealRole && !isSuperAdmin && isStudent && (isClassroom || isWorkspace)),

    courseGroupsAsProvider:
      Boolean(hasRealRole && needsGroupsScreen && (isProviderRole || isSuperAdmin)),
    courseGroupsAsAssignedTeacher:
      Boolean(hasRealRole && needsGroupsScreen && (isInstructor || isSuperAdmin)),
    courseGroupsAsSubstituteTeacher:
      Boolean(hasRealRole && needsGroupsScreen && (isInstructor || isSuperAdmin)),
    courseGroupsAsMember:
      Boolean(hasRealRole && needsGroupsScreen && (isStudent || isSuperAdmin)),

    meetingRoomsSent: Boolean(hasRealRole && (isClassroom || isSuperAdmin)),
    meetingRoomsReceived: Boolean(hasRealRole && (isClassroom || isSuperAdmin)),

    studentQualityFeedback: Boolean(hasRealRole && isClassroom && isStudent),
    academyQualityFeedback: Boolean(hasRealRole && isClassroom && isAcademy),
    studentSupportTickets: Boolean(hasRealRole && isClassroom && isStudent),
    academySupportTickets: Boolean(hasRealRole && isClassroom && isAcademy),
    academyTeachersAdminPanel: Boolean(hasRealRole && isClassroom && isAcademy),

    unreadNotifications: Boolean(isAuthenticatedAndVerified),

    adminGlobalCollections: Boolean(hasRealRole && isSuperAdmin),
  };
}

export function countPersistentListeners(plan: AppRealtimeListenerPlan): number {
  let count = 0;
  if (plan.authUserProfile) count += 1;
  if (plan.platformSettingsLive) count += 5;
  if (plan.marketplaceListings) count += 1;
  if (plan.marketplaceReviews) count += 1;
  if (plan.marketplaceRatings) count += 1;
  if (plan.myOwnListings) count += 1;
  if (plan.allChatsAdmin) count += 1;
  if (plan.chatsAsStudent) count += 1;
  if (plan.chatsAsProvider) count += 1;
  if (plan.allEnrollmentsAdmin) count += 1;
  if (plan.enrollmentsAsStudent) count += 1;
  if (plan.enrollmentsAsProvider) count += 1;
  if (plan.enrollmentsAsAssignedTeacher) count += 1;
  if (plan.enrollmentsAsSubstituteTeacher) count += 1;
  if (plan.enrollmentsAsLinkedParent) count += 1;
  if (plan.parentLinkedStudents) count += 1;
  if (plan.studentLinkedParents) count += 1;
  if (plan.courseGroupsAsProvider) count += 1;
  if (plan.courseGroupsAsAssignedTeacher) count += 1;
  if (plan.courseGroupsAsSubstituteTeacher) count += 1;
  if (plan.courseGroupsAsMember) count += 1;
  if (plan.meetingRoomsSent) count += 1;
  if (plan.meetingRoomsReceived) count += 1;
  if (plan.studentQualityFeedback) count += 1;
  if (plan.academyQualityFeedback) count += 1;
  if (plan.studentSupportTickets) count += 1;
  if (plan.academySupportTickets) count += 1;
  if (plan.academyTeachersAdminPanel) count += 1;
  if (plan.unreadNotifications) count += 1;
  if (plan.adminGlobalCollections) count += 4;
  return count;
}
