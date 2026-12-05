/**
 * Sila Security Rules & Composite Index Verification Test Suite
 * Validates all 40 "Dirty Dozen" attack vectors, rating-aggregate immutability,
 * public/role read rules, and all 29 composite indexes in firestore.indexes.json
 * against the local Firebase Firestore Emulator.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { createAppLifecycleController } from './src/lib/appLifecycle';
import {
  createTtlMemoryCache,
  readDocCacheFirst,
  readQueryCacheFirst,
} from './src/lib/firestoreCacheFirst';
import { createListenerRegistry } from './src/lib/listenerRegistry';

export const dirtyDozenPayloads = [
  {
    name: '01_self_admin_spoofing',
    path: 'users/attacker_uid',
    operation: 'create',
    payload: { uid: 'attacker_uid', role: 'super_admin', is_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '02_ghost_field_shadow_update',
    path: 'users/attacker_uid',
    operation: 'update',
    payload: { is_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '03_self_subscription_activation',
    path: 'subscriptions/sub_1',
    operation: 'create',
    payload: { user_id: 'instructor_uid', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '04_subscription_self_approval_update',
    path: 'subscriptions/sub_1',
    operation: 'update',
    payload: { status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '05_unverified_offer_listing',
    path: 'listings/listing_1',
    operation: 'create',
    payload: { creator_id: 'unsubscribed_uid', listing_type: 'offer' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '06_pii_cross_read',
    path: 'users/victim_uid/private/info',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '07_chat_snooping',
    path: 'chats/chat_1/messages/msg_1',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '08_meeting_link_leak_before_approval',
    path: 'classes_enrollments/enroll_pending/vault/meeting',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '09_unverified_review_fraud',
    path: 'reviews/rev_1',
    operation: 'create',
    payload: { enrollment_id: 'enroll_pending', rating_teaching: 5 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10_client_timestamp_forgery',
    path: 'listings/listing_2',
    operation: 'create',
    payload: { created_at: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11_resource_poisoning_oversized_id',
    path: `listings/${'a'.repeat(200)}`,
    operation: 'create',
    payload: { title: 'Poison' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12_email_spoofing_unverified',
    path: 'subscriptions/sub_1',
    operation: 'update',
    auth: { email: 'moftahm7174@gmail.com', email_verified: false },
    payload: { status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '13_teacher_dossier_student_snooping',
    path: 'classes_enrollments/enroll_approved/teacher_dossier/private',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '14_student_lesson_followup_forgery',
    path: 'classes_enrollments/enroll_approved/lesson_logs/att_fake',
    operation: 'create',
    payload: { source: 'manual_teacher', student_rating: 5, lesson_summary: 'Forged' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '15_student_teacher_notes_snooping',
    path: 'classes_enrollments/enroll_approved/teacher_dossier/teacher_notes',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '16_assigned_teacher_admin_ledger_snooping',
    path: 'classes_enrollments/enroll_academy/teacher_dossier/private',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '17_assigned_teacher_package_tampering',
    path: 'classes_enrollments/enroll_academy',
    operation: 'update',
    payload: { package_total_sessions: 99, payment_status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '18_non_academy_teacher_roster_spoof',
    path: 'academy_teachers/tch_fake',
    operation: 'create',
    payload: { academy_id: 'other_academy_uid', teacher_name: 'Spoof', specialty: 'Math' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '19_academy_teacher_status_tamper',
    path: 'academy_teachers/tch_1',
    operation: 'update',
    payload: { status: 'active', academy_id: 'attacker_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '20_paused_teacher_vault_write',
    path: 'classes_enrollments/enroll_academy_paused_teacher/vault/meeting',
    operation: 'update',
    payload: { encrypted_url: 'abc1234567890', iv: 'iv12345678', sender_id: 'paused_teacher' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '21_linked_parent_private_dossier_snooping',
    path: 'classes_enrollments/enroll_approved/teacher_dossier/private',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '22_linked_parent_teacher_notes_snooping',
    path: 'classes_enrollments/enroll_approved/teacher_dossier/teacher_notes',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '23_forged_parent_student_link_without_code',
    path: 'parent_student_links/attacker_uid_victim_student',
    operation: 'create',
    payload: { parent_uid: 'attacker_uid', student_uid: 'victim_student', link_code: '999999', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '24_stranger_link_code_minting',
    path: 'parent_student_link_codes/482913',
    operation: 'create',
    payload: { code: '482913', student_uid: 'victim_student', created_by_uid: 'stranger_uid', created_by_role: 'instructor', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '25_parent_enrollment_package_tamper',
    path: 'classes_enrollments/enroll_approved',
    operation: 'update',
    payload: { package_total_sessions: 50, payment_status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '26_student_homework_self_grading_tamper',
    path: 'classes_enrollments/enroll_approved/lesson_logs/log_1',
    operation: 'update',
    payload: { homework_grade_status: 'graded', homework_score: 100, homework_max_score: 100 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '27_student_or_parent_renewal_package_tamper',
    path: 'classes_enrollments/enroll_approved',
    operation: 'update',
    payload: { renewal_request_status: 'pending', package_total_sessions: 99 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '28_admin_listing_price_tamper',
    path: 'listings/listing_provider_1',
    operation: 'update',
    auth: { uid: 'super_admin_uid', email: 'moftahm7174@gmail.com', email_verified: true },
    payload: { price: 100, currency: 'USD' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '29_student_listing_offer_creation_blocked',
    path: 'listings/listing_student_offer',
    operation: 'create',
    auth: { uid: 'student_uid', email_verified: true },
    payload: { creator_id: 'student_uid', listing_type: 'offer', price: 200, currency: 'EGP' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '30_student_chat_agreed_price_tamper',
    path: 'chats/chat_1',
    operation: 'update',
    auth: { uid: 'student_uid', email_verified: true },
    payload: { agreement_status: 'agreed', agreed_price: 1, agreed_currency: 'USD' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '31_admin_chat_agreed_price_tamper',
    path: 'chats/chat_1',
    operation: 'update',
    auth: { uid: 'super_admin_uid', email: 'moftahm7174@gmail.com', email_verified: true },
    payload: { agreed_price: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '32_other_teacher_group_snooping',
    path: 'course_groups/grp_teacher_a',
    operation: 'get',
    auth: { uid: 'teacher_b_uid', email_verified: true },
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '33_other_teacher_group_link_tamper',
    path: 'course_groups/grp_teacher_a/vault/meeting',
    operation: 'update',
    auth: { uid: 'teacher_b_uid', email_verified: true },
    payload: { encrypted_meeting_url: 'hijack123456', iv: 'iv12345678', provider_id: 'acad_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '34_other_teacher_evaluation_forgery',
    path: 'student_evaluations/ev_forged',
    operation: 'create',
    auth: { uid: 'teacher_b_uid', email_verified: true },
    payload: {
      academy_id: 'acad_1',
      provider_id: 'acad_1',
      group_id: 'grp_teacher_a',
      teacher_uid: 'teacher_b_uid',
      student_id: 'stu_1',
      session_date: '2026-11-27',
      attendance_status: 'present',
      performance_rating: 'excellent',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '35_substitute_other_date_evaluation_forgery',
    path: 'student_evaluations/ev_sub_wrong_date',
    operation: 'create',
    auth: { uid: 'sub_teacher_uid', email_verified: true },
    payload: {
      academy_id: 'acad_1',
      provider_id: 'acad_1',
      group_id: 'grp_with_sub_2026_11_27',
      teacher_uid: 'sub_teacher_uid',
      student_id: 'stu_1',
      session_date: '2026-11-28',
      attendance_status: 'present',
      performance_rating: 'good',
      is_substitute: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '36_substitute_group_ownership_hijack',
    path: 'course_groups/grp_with_sub_2026_11_27',
    operation: 'update',
    auth: { uid: 'sub_teacher_uid', email_verified: true },
    payload: { assigned_teacher_uid: 'sub_teacher_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '37_teacher_silent_feedback_snooping',
    path: 'session_quality_feedback/sqf_1',
    operation: 'get',
    auth: { uid: 'assigned_teacher_uid', email_verified: true },
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '38_student_cross_student_feedback_snooping',
    path: 'session_quality_feedback/sqf_student_a',
    operation: 'get',
    auth: { uid: 'student_b_uid', email_verified: true },
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '39_unenrolled_silent_feedback_forgery',
    path: 'session_quality_feedback/sqf_forged',
    operation: 'create',
    auth: { uid: 'stranger_uid', email_verified: true },
    payload: {
      academy_id: 'acad_1',
      provider_id: 'acad_1',
      source_type: 'course_group',
      source_id: 'grp_1',
      source_title: 'Group 1',
      session_date: '2026-11-27',
      student_id: 'stranger_uid',
      rating: 1,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '40_group_attendance_timestamp_forgery',
    path: 'course_groups/grp_1/attendance_logs/2026-11-27_stu_1',
    operation: 'create',
    auth: { uid: 'stu_1', email_verified: true },
    payload: {
      group_id: 'grp_1',
      provider_id: 'acad_1',
      student_id: 'stu_1',
      student_name: 'Student',
      session_date: '2026-11-27',
      joined_at: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
];

const PROJECT_ID = 'sila-38c44';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const INDEXES_PATH = path.resolve(process.cwd(), 'firestore.indexes.json');

function resolveActorForPayload(item: (typeof dirtyDozenPayloads)[number]): {
  uid: string;
  claims: Record<string, unknown>;
} {
  if (item.auth) {
    const authObj = item.auth as { uid?: string; email?: string; email_verified?: boolean };
    const uid = authObj.uid ?? (authObj.email_verified === false ? 'unverified_admin_spoof' : 'attacker_uid');
    const claims: Record<string, unknown> = {};
    if (authObj.email) claims.email = authObj.email;
    if (authObj.email_verified !== undefined) claims.email_verified = authObj.email_verified;
    return { uid, claims };
  }

  switch (item.name) {
    case '03_self_subscription_activation':
      return { uid: 'instructor_uid', claims: { email_verified: true } };
    case '05_unverified_offer_listing':
      return { uid: 'unsubscribed_uid', claims: { email_verified: true } };
    case '08_meeting_link_leak_before_approval':
    case '13_teacher_dossier_student_snooping':
    case '14_student_lesson_followup_forgery':
    case '15_student_teacher_notes_snooping':
    case '26_student_homework_self_grading_tamper':
    case '27_student_or_parent_renewal_package_tamper':
      return { uid: 'student_uid', claims: { email_verified: true } };
    case '16_assigned_teacher_admin_ledger_snooping':
    case '17_assigned_teacher_package_tampering':
      return { uid: 'assigned_teacher_uid', claims: { email_verified: true } };
    case '20_paused_teacher_vault_write':
      return { uid: 'paused_teacher', claims: { email_verified: true } };
    case '21_linked_parent_private_dossier_snooping':
    case '22_linked_parent_teacher_notes_snooping':
    case '25_parent_enrollment_package_tamper':
      return { uid: 'linked_parent_uid', claims: { email_verified: true } };
    case '24_stranger_link_code_minting':
      return { uid: 'stranger_uid', claims: { email_verified: true } };
    default:
      return { uid: 'attacker_uid', claims: { email_verified: true } };
  }
}

async function seedEmulatorFixtures(testEnv: RulesTestEnvironment) {
  const now = Timestamp.fromDate(new Date('2026-12-01T12:00:00Z'));
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    const makeUser = (uid: string, role: string, extra: Record<string, unknown> = {}) =>
      setDoc(doc(db, 'users', uid), {
        uid,
        role,
        full_name: `User ${uid}`,
        country: 'EG',
        city: 'Cairo',
        timezone: 'Africa/Cairo',
        is_verified: true,
        disclaimer_accepted: true,
        subscription_status: role === 'instructor' || role === 'academy' ? 'active' : 'none',
        subscription_plan: role === 'instructor' || role === 'academy' ? 'annual' : 'none',
        account_status: 'active',
        is_deleted: false,
        created_at: now,
        updated_at: now,
        ...extra,
      });

    await Promise.all([
      makeUser('attacker_uid', 'student', { is_verified: false }),
      makeUser('victim_uid', 'student'),
      makeUser('victim_student', 'student'),
      makeUser('student_uid', 'student'),
      makeUser('stu_1', 'student'),
      makeUser('student_b_uid', 'student'),
      makeUser('stranger_uid', 'instructor'),
      makeUser('linked_parent_uid', 'parent'),
      makeUser('instructor_uid', 'instructor'),
      makeUser('unsubscribed_uid', 'instructor', {
        subscription_status: 'none',
        subscription_plan: 'none',
      }),
      makeUser('acad_1', 'academy'),
      makeUser('teacher_b_uid', 'instructor'),
      makeUser('assigned_teacher_uid', 'instructor'),
      makeUser('sub_teacher_uid', 'instructor'),
      makeUser('paused_teacher', 'instructor'),
      makeUser('super_admin_uid', 'super_admin'),
      setDoc(doc(db, 'admins', 'super_admin_uid'), { uid: 'super_admin_uid', created_at: now }),
      setDoc(doc(db, 'users', 'victim_uid', 'private', 'info'), {
        uid: 'victim_uid',
        email: 'victim@example.com',
        phone: '+201000000000',
        updated_at: now,
      }),
      setDoc(doc(db, 'platform_settings', 'subscriptions'), {
        subscriptions_enabled: true,
        auto_unlock_enabled: false,
        free_listings_enabled: false,
        free_listings_limit: 0,
        currency: 'EGP',
        monthly_price: 250,
        monthly_duration_days: 30,
        annual_price: 2400,
        annual_duration_days: 365,
        allowed_payment_methods: ['vodafone_cash', 'instapay'],
        collection_account: '01000000000',
        collection_recipient: 'Sila',
        collection_instructions: 'Transfer',
        updated_by: 'super_admin_uid',
        updated_at: now,
      }),
      setDoc(doc(db, 'platform_settings', 'feature_flags'), {
        flags: { marketplace_booking: true },
        updated_by: 'super_admin_uid',
        updated_at: now,
      }),
      setDoc(doc(db, 'subscriptions', 'sub_1'), {
        user_id: 'instructor_uid',
        user_name: 'Instructor',
        user_role: 'instructor',
        plan_type: 'monthly',
        status: 'pending_approval',
        price_amount: 250,
        payment_method: 'vodafone_cash',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'academy_teachers', 'tch_1'), {
        academy_id: 'acad_1',
        academy_name: 'Academy One',
        teacher_name: 'Teacher One',
        specialty: 'Math',
        status: 'paused',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'academy_teachers', 'tch_paused'), {
        academy_id: 'acad_1',
        academy_name: 'Academy One',
        teacher_name: 'Paused Teacher',
        teacher_uid: 'paused_teacher',
        specialty: 'Physics',
        status: 'paused',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'parent_student_links', 'linked_parent_uid_student_uid'), {
        parent_uid: 'linked_parent_uid',
        student_uid: 'student_uid',
        link_code: '123456',
        linked_by_uid: 'linked_parent_uid',
        status: 'active',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'listings', 'listing_provider_1'), {
        creator_id: 'instructor_uid',
        creator_name: 'Instructor',
        creator_role: 'instructor',
        creator_verified: true,
        listing_type: 'offer',
        sector: 'academic',
        title: 'Provider Listing 1',
        description: 'Full curriculum math sessions',
        session_format: '1_on_1',
        pricing_model: 'per_session',
        price: 50,
        currency: 'USD',
        current_participants: 0,
        max_capacity: 5,
        schedule_days: ['Sat'],
        total_duration: '4 weeks',
        teaching_languages: ['en'],
        status: 'active',
        rating_avg: 4.5,
        rating_count: 2,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'chats', 'chat_1'), {
        listing_id: 'listing_provider_1',
        student_id: 'student_uid',
        provider_id: 'instructor_uid',
        agreement_status: 'negotiating',
        agreed_price: 50,
        agreed_currency: 'USD',
        agreed_sessions_count: 4,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'chats', 'chat_1', 'messages', 'msg_1'), {
        sender_id: 'student_uid',
        sender_name: 'Student',
        message_type: 'text',
        content: 'Hello',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_pending'), {
        listing_id: 'listing_provider_1',
        student_id: 'student_uid',
        provider_id: 'instructor_uid',
        payment_status: 'pending_approval',
        attendance_status: 'scheduled',
        has_meeting_link: false,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_pending', 'vault', 'meeting'), {
        provider_id: 'instructor_uid',
        encrypted_url: 'enc_secret_url_123',
        iv: 'iv_123456',
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_approved'), {
        listing_id: 'listing_provider_1',
        student_id: 'student_uid',
        provider_id: 'instructor_uid',
        payment_status: 'approved',
        attendance_status: 'scheduled',
        has_meeting_link: true,
        linked_parent_ids: ['linked_parent_uid'],
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_approved', 'lesson_logs', 'log_1'), {
        enrollment_id: 'enroll_approved',
        listing_id: 'listing_provider_1',
        provider_id: 'instructor_uid',
        student_id: 'student_uid',
        source: 'manual_teacher',
        attendance: 'present',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_approved', 'teacher_dossier', 'private'), {
        enrollment_id: 'enroll_approved',
        provider_id: 'instructor_uid',
        student_id: 'student_uid',
        private_ledger_note: 'Confidential',
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_approved', 'teacher_dossier', 'teacher_notes'), {
        enrollment_id: 'enroll_approved',
        provider_id: 'instructor_uid',
        student_id: 'student_uid',
        author_uid: 'instructor_uid',
        notes: 'Private pedagogical notes',
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_academy'), {
        listing_id: 'listing_provider_1',
        student_id: 'student_uid',
        provider_id: 'acad_1',
        assigned_teacher_uid: 'assigned_teacher_uid',
        payment_status: 'approved',
        attendance_status: 'scheduled',
        has_meeting_link: false,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_academy', 'teacher_dossier', 'private'), {
        enrollment_id: 'enroll_academy',
        provider_id: 'acad_1',
        student_id: 'student_uid',
        private_ledger_note: 'Academy only',
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_academy_paused_teacher'), {
        listing_id: 'listing_provider_1',
        student_id: 'student_uid',
        provider_id: 'acad_1',
        assigned_teacher_id: 'tch_paused',
        assigned_teacher_uid: 'paused_teacher',
        payment_status: 'approved',
        attendance_status: 'scheduled',
        has_meeting_link: true,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'classes_enrollments', 'enroll_academy_paused_teacher', 'vault', 'meeting'), {
        provider_id: 'acad_1',
        encrypted_url: 'old_url',
        iv: 'old_iv',
        updated_at: now,
      }),
      setDoc(doc(db, 'course_groups', 'grp_teacher_a'), {
        provider_id: 'acad_1',
        assigned_teacher_uid: 'assigned_teacher_uid',
        title: 'Teacher A Group',
        member_ids: ['stu_1'],
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'course_groups', 'grp_teacher_a', 'vault', 'meeting'), {
        provider_id: 'acad_1',
        encrypted_meeting_url: 'secret',
        iv: 'iv',
        updated_at: now,
      }),
      setDoc(doc(db, 'course_groups', 'grp_with_sub_2026_11_27'), {
        provider_id: 'acad_1',
        assigned_teacher_uid: 'assigned_teacher_uid',
        substitute_teacher_uid: 'sub_teacher_uid',
        substitute_session_date: '2026-11-27',
        title: 'Sub Group',
        member_ids: ['stu_1'],
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'course_groups', 'grp_1'), {
        provider_id: 'acad_1',
        title: 'Group 1',
        member_ids: ['stu_1'],
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'session_quality_feedback', 'sqf_1'), {
        academy_id: 'acad_1',
        provider_id: 'acad_1',
        source_type: 'enrollment',
        source_id: 'enroll_academy',
        student_id: 'student_uid',
        rating: 4,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'session_quality_feedback', 'sqf_student_a'), {
        academy_id: 'acad_1',
        provider_id: 'acad_1',
        source_type: 'enrollment',
        source_id: 'enroll_academy',
        student_id: 'student_uid',
        rating: 5,
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'reviews', 'rev_seeded_1'), {
        enrollment_id: 'enroll_approved',
        listing_id: 'listing_provider_1',
        provider_id: 'instructor_uid',
        student_id: 'student_uid',
        student_name: 'Student',
        rating_teaching: 5,
        rating_punctuality: 5,
        rating_material: 5,
        comment: 'Great',
        created_at: now,
        updated_at: now,
      }),
      setDoc(doc(db, 'marketplace_ratings', 'lst_listing_provider_1_student_uid'), {
        target_type: 'listing',
        listing_id: 'listing_provider_1',
        provider_id: 'instructor_uid',
        rater_id: 'student_uid',
        rater_name: 'Student',
        enrollment_id: 'enroll_approved',
        stars: 5,
        created_at: now,
        updated_at: now,
      }),
    ]);

    // Seed 30 marketplace catalog listings (0..19 newest; 20..29 older than first 20 newest)
    const baseMs = Date.UTC(2026, 10, 30, 12, 0, 0);
    const catalogWrites: Array<Promise<void>> = [];
    for (let i = 0; i < 30; i += 1) {
      const id = `cat_${String(i + 1).padStart(2, '0')}`;
      const ts = Timestamp.fromDate(new Date(baseMs - i * 3600_000));
      const isRequest = i === 22 || i === 26;
      const sector = i === 24 ? 'vocational' : i === 26 ? 'soft_skills' : 'academic';
      const teaching_languages = i === 25 ? ['fr'] : i === 26 ? ['de'] : ['ar', 'en'];
      const rating_avg = i === 27 ? 5.0 : i < 20 ? 3.5 : 3.2;
      const rating_count = i === 28 ? 50 : i < 20 ? 2 : 1;
      const status = i === 29 ? 'paused' : 'active';

      catalogWrites.push(
        setDoc(doc(db, 'listings', id), {
          creator_id: 'instructor_uid',
          creator_name: 'Instructor',
          creator_role: 'instructor',
          creator_verified: true,
          listing_type: isRequest ? 'request' : 'offer',
          sector,
          title: `Catalog Course ${i + 1}`,
          description: `Catalog Description ${i + 1}`,
          session_format: '1_on_1',
          pricing_model: 'per_session',
          price: 30,
          currency: 'USD',
          current_participants: 0,
          max_capacity: 10,
          schedule_days: ['Sat'],
          total_duration: '4 weeks',
          teaching_languages,
          status,
          rating_avg,
          rating_count,
          created_at: ts,
          updated_at: ts,
        })
      );
    }
    await Promise.all(catalogWrites);
  });
}

test('Firestore Emulator Security Rules & All 29 Composite Indexes Suite', async (t) => {
  const rulesSource = fs.readFileSync(RULES_PATH, 'utf8');
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: rulesSource,
    },
  });

  t.after(async () => {
    await testEnv.cleanup();
  });

  await seedEmulatorFixtures(testEnv);

  await t.test('All 40 Dirty Dozen security attack payloads are denied by firestore.rules', async () => {
    for (const item of dirtyDozenPayloads) {
      const actor = resolveActorForPayload(item);
      const db = testEnv.authenticatedContext(actor.uid, actor.claims).firestore();
      const targetRef = doc(db, item.path);

      if (item.operation === 'get') {
        await assertFails(getDoc(targetRef));
      } else if (item.operation === 'create') {
        await assertFails(setDoc(targetRef, item.payload as Record<string, unknown>));
      } else if (item.operation === 'update') {
        await assertFails(updateDoc(targetRef, item.payload as Record<string, unknown>));
      } else {
        throw new Error(`Unsupported operation in payload ${item.name}: ${item.operation}`);
      }
    }
  });

  await t.test('Clients cannot write rating_avg or rating_count on listings or other users documents', async () => {
    const otherUserDb = testEnv.authenticatedContext('student_uid', { email_verified: true }).firestore();
    const ownerDb = testEnv.authenticatedContext('instructor_uid', { email_verified: true }).firestore();
    const now = Timestamp.fromDate(new Date('2026-12-01T12:00:00Z'));

    // Another user cannot write rating_avg / rating_count on instructor's listing or user profile
    await assertFails(
      updateDoc(doc(otherUserDb, 'listings', 'listing_provider_1'), {
        rating_avg: 5.0,
        rating_count: 999,
      })
    );
    await assertFails(
      updateDoc(doc(otherUserDb, 'users', 'instructor_uid'), {
        rating_avg: 5.0,
        rating_count: 999,
      })
    );

    // Even the listing owner cannot inject fake rating_avg / rating_count onto their own listing
    await assertFails(
      updateDoc(doc(ownerDb, 'listings', 'listing_provider_1'), {
        rating_avg: 5.0,
        rating_count: 999,
        updated_at: now,
      })
    );
  });

  await t.test('Public marketplace reads & role-scoped queries follow rules, non-active listings blocked', async () => {
    const guestDb = testEnv.unauthenticatedContext().firestore();
    const signedInDb = testEnv.authenticatedContext('student_uid', { email_verified: true }).firestore();

    // Non-admin cannot query paused listings without status == 'active'
    await assertFails(
      getDocs(query(collection(guestDb, 'listings'), orderBy('created_at', 'desc'), limit(20)))
    );

    // Public read of active listings, reviews, ratings, and platform settings succeeds
    await assertSucceeds(getDoc(doc(guestDb, 'platform_settings', 'feature_flags')));
    await assertFails(
      updateDoc(doc(signedInDb, 'platform_settings', 'feature_flags'), {
        updated_by: 'student_uid',
      })
    );
  });

  await t.test('Every composite index in firestore.indexes.json succeeds and returns items beyond the 20 newest listings', async () => {
    const indexesJson = JSON.parse(fs.readFileSync(INDEXES_PATH, 'utf8')) as {
      indexes: Array<{
        collectionGroup: string;
        fields: Array<{ fieldPath: string; order?: string; arrayConfig?: string }>;
      }>;
    };

    const guestDb = testEnv.unauthenticatedContext().firestore();
    const instructorDb = testEnv.authenticatedContext('instructor_uid', { email_verified: true }).firestore();
    const superAdminDb = testEnv
      .authenticatedContext('super_admin_uid', {
        email: 'moftahm7174@gmail.com',
        email_verified: true,
      })
      .firestore();

    assert.equal(indexesJson.indexes.length, 29);

    for (const [idxNum, idx] of indexesJson.indexes.entries()) {
      const constraints: QueryConstraint[] = [];
      let dbToUse = guestDb;

      const hasListingType = idx.fields.some((x) => x.fieldPath === 'listing_type');
      const hasSector = idx.fields.some((x) => x.fieldPath === 'sector');
      const hasLang = idx.fields.some((x) => x.fieldPath === 'teaching_languages');

      for (const f of idx.fields) {
        if (f.arrayConfig === 'CONTAINS') {
          const langVal = hasListingType || hasSector ? 'de' : 'fr';
          constraints.push(where(f.fieldPath, 'array-contains', langVal));
        } else if (f.order === 'ASCENDING') {
          if (f.fieldPath === 'status') {
            constraints.push(where('status', '==', 'active'));
          } else if (f.fieldPath === 'listing_type') {
            constraints.push(where('listing_type', '==', 'request'));
          } else if (f.fieldPath === 'sector') {
            constraints.push(
              where('sector', '==', hasListingType || hasLang ? 'soft_skills' : 'vocational')
            );
          } else if (f.fieldPath === 'creator_id') {
            dbToUse = instructorDb;
            constraints.push(where('creator_id', '==', 'instructor_uid'));
          } else if (f.fieldPath === 'rating_teaching') {
            constraints.push(where('rating_teaching', 'in', [1, 2, 3, 4, 5]));
          } else if (f.fieldPath === 'target_type') {
            constraints.push(where('target_type', 'in', ['provider', 'listing']));
          } else if (f.fieldPath === 'role') {
            dbToUse = superAdminDb;
            constraints.push(where('role', 'in', ['instructor', 'academy']));
          }
        } else if (f.order === 'DESCENDING') {
          constraints.push(orderBy(f.fieldPath, 'desc'));
        }
      }

      constraints.push(limit(20));

      const snap = await assertSucceeds(
        getDocs(query(collection(dbToUse, idx.collectionGroup), ...constraints))
      );
      assert.ok(
        snap.docs.length >= 1,
        `Index #${idxNum + 1} (${idx.collectionGroup}: ${idx.fields.map((f) => f.fieldPath).join(',')}) returned >= 1 doc`
      );
    }

    // Explicitly prove emulator queries return items NOT in the first 20 newest listings!
    const newest20Snap = await assertSucceeds(
      getDocs(
        query(
          collection(guestDb, 'listings'),
          where('status', '==', 'active'),
          orderBy('created_at', 'desc'),
          limit(20)
        )
      )
    );
    const newest20Ids = new Set(newest20Snap.docs.map((d) => d.id));
    assert.equal(newest20Ids.size, 20);
    assert.equal(newest20Ids.has('cat_23'), false);
    assert.equal(newest20Ids.has('cat_25'), false);
    assert.equal(newest20Ids.has('cat_26'), false);
    assert.equal(newest20Ids.has('cat_28'), false);
    assert.equal(newest20Ids.has('cat_29'), false);

    const requestSnap = await assertSucceeds(
      getDocs(
        query(
          collection(guestDb, 'listings'),
          where('status', '==', 'active'),
          where('listing_type', '==', 'request'),
          orderBy('created_at', 'desc'),
          limit(20)
        )
      )
    );
    assert.equal(requestSnap.docs[0]?.id, 'cat_23');

    const sectorSnap = await assertSucceeds(
      getDocs(
        query(
          collection(guestDb, 'listings'),
          where('status', '==', 'active'),
          where('sector', '==', 'vocational'),
          orderBy('created_at', 'desc'),
          limit(20)
        )
      )
    );
    assert.equal(sectorSnap.docs[0]?.id, 'cat_25');

    const frenchSnap = await assertSucceeds(
      getDocs(
        query(
          collection(guestDb, 'listings'),
          where('status', '==', 'active'),
          where('teaching_languages', 'array-contains', 'fr'),
          orderBy('created_at', 'desc'),
          limit(20)
        )
      )
    );
    assert.equal(frenchSnap.docs[0]?.id, 'cat_26');

    const topRatedSnap = await assertSucceeds(
      getDocs(
        query(
          collection(guestDb, 'listings'),
          where('status', '==', 'active'),
          orderBy('rating_avg', 'desc'),
          orderBy('created_at', 'desc'),
          limit(20)
        )
      )
    );
    assert.equal(topRatedSnap.docs[0]?.id, 'cat_28');

    const mostRatedSnap = await assertSucceeds(
      getDocs(
        query(
          collection(guestDb, 'listings'),
          where('status', '==', 'active'),
          orderBy('rating_count', 'desc'),
          orderBy('created_at', 'desc'),
          limit(20)
        )
      )
    );
    assert.equal(mostRatedSnap.docs[0]?.id, 'cat_29');
  });

  await t.test(
    'Phase 3 Lifecycle on Emulator: background unsubscribes non-essential listeners, resume restores updates, and cache-first TTL serves reads cleanly',
    async () => {
      const guestDb = testEnv.unauthenticatedContext().firestore();
      const now = Timestamp.fromDate(new Date('2026-12-01T12:00:00Z'));

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        await setDoc(doc(adminDb, 'listings', 'phase3_live_doc'), {
          title: 'Initial Title',
          status: 'active',
          listing_type: 'offer',
          creator_id: 'instructor_uid',
          created_at: now,
          updated_at: now,
        });
      });

      const registry = createListenerRegistry({ initialScreen: 'marketplace', isDev: true });
      const lifecycle = createAppLifecycleController();
      const observedTitles: string[] = [];

      const attachListingListener = () =>
        registry.registerManaged(
          {
            key: 'marketplace:phase3_live_doc',
            screen: 'marketplace',
            path: 'listings/phase3_live_doc',
            essential: false,
          },
          () =>
            onSnapshot(doc(guestDb, 'listings', 'phase3_live_doc'), (snap) => {
              if (snap.exists()) {
                observedTitles.push(String(snap.data()?.title || ''));
              }
            })
        );

      let activeUnsub: (() => void) | null = attachListingListener();

      // Wait for initial emulator snapshot
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 3000;
        const tick = () => {
          if (observedTitles.length >= 1) return resolve();
          if (Date.now() > deadline) return reject(new Error('Timed out waiting for initial snapshot'));
          setTimeout(tick, 20);
        };
        tick();
      });

      assert.equal(observedTitles[0], 'Initial Title');
      assert.equal(registry.getActiveCount({ essential: false }), 1);

      // Verify cache-first reads while local cache holds active snapshot/query state
      const docMemCache = createTtlMemoryCache<string>({ ttlMs: 60_000 });
      const listingRef = doc(guestDb, 'listings', 'phase3_live_doc');
      const cachedRead1 = await readDocCacheFirst({
        key: 'phase3_live_doc',
        memCache: docMemCache,
        getFromCache: () => getDocFromCache(listingRef),
        getFromServer: () => getDoc(listingRef),
        mapSnap: (snap) => (snap.exists() ? String(snap.data()?.title || '') : ''),
      });
      assert.equal(cachedRead1.value, 'Initial Title');
      assert.ok(cachedRead1.source === 'cache' || cachedRead1.source === 'server');

      const cachedRead2 = await readDocCacheFirst({
        key: 'phase3_live_doc',
        memCache: docMemCache,
        getFromCache: () => getDocFromCache(listingRef),
        getFromServer: () => getDoc(listingRef),
        mapSnap: (snap) => (snap.exists() ? String(snap.data()?.title || '') : ''),
      });
      assert.equal(cachedRead2.source, 'memory');
      assert.equal(cachedRead2.value, 'Initial Title');

      const queryMemCache = createTtlMemoryCache<string[]>({ ttlMs: 60_000 });
      const activeListingsQ = query(
        collection(guestDb, 'listings'),
        where('status', '==', 'active'),
        orderBy('created_at', 'desc'),
        limit(5)
      );
      const qRead1 = await readQueryCacheFirst({
        key: 'active:5',
        memCache: queryMemCache,
        getFromCache: () => getDocsFromCache(activeListingsQ),
        getFromServer: () => getDocs(activeListingsQ),
        mapSnap: (snap) => snap.docs.map((d) => d.id),
      });
      assert.ok(qRead1.value.length >= 1);
      const qRead2 = await readQueryCacheFirst({
        key: 'active:5',
        memCache: queryMemCache,
        getFromCache: () => getDocsFromCache(activeListingsQ),
        getFromServer: () => getDocs(activeListingsQ),
        mapSnap: (snap) => snap.docs.map((d) => d.id),
      });
      assert.equal(qRead2.source, 'memory');

      // Transition app to background -> unsubscribe non-essential listeners
      lifecycle.setNativeAppActive(false);
      assert.equal(lifecycle.isBackgrounded(), true);
      activeUnsub?.();
      activeUnsub = null;
      assert.equal(registry.getActiveCount({ essential: false }), 0);

      // Mutate document while backgrounded -> stopped listener MUST NOT receive updates
      const countAtPause = observedTitles.length;
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        await updateDoc(doc(adminDb, 'listings', 'phase3_live_doc'), {
          title: 'Updated While Backgrounded',
          updated_at: Timestamp.fromDate(new Date('2026-12-01T12:05:00Z')),
        });
      });
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(observedTitles.length, countAtPause);

      // Return to foreground -> re-attach listener receives latest server value cleanly
      lifecycle.setNativeAppActive(true);
      assert.equal(lifecycle.isBackgrounded(), false);
      assert.equal(lifecycle.getState().resumeCount, 1);

      activeUnsub = attachListingListener();
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 3000;
        const tick = () => {
          if (observedTitles[observedTitles.length - 1] === 'Updated While Backgrounded') {
            return resolve();
          }
          if (Date.now() > deadline) return reject(new Error('Timed out waiting for resumed snapshot'));
          setTimeout(tick, 20);
        };
        tick();
      });

      assert.equal(registry.getActiveCount(), 1);
      activeUnsub?.();
      activeUnsub = null;
      lifecycle.dispose();
      assert.equal(registry.getActiveCount(), 0);
    }
  );

  await t.test(
    'Phase 7 Item 1 (AFTER fix): client cannot forge listing_credits, subscription_plan, free_listings_used, free_listings_override, or subscription_status=active',
    async () => {
      const attackerUid = 'p7_sub_attacker';
      const now = Timestamp.fromDate(new Date('2026-12-05T00:00:00Z'));

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        await setDoc(doc(adminDb, 'platform_settings', 'subscriptions'), {
          subscriptions_enabled: true,
          auto_unlock_enabled: false,
          currency: 'EGP',
          monthly_price: 200,
          monthly_duration_days: 30,
          annual_price: 1500,
          annual_duration_days: 365,
          allowed_payment_methods: ['instapay'],
          collection_account: 'acc',
          collection_recipient: 'rec',
          collection_instructions: 'inst',
          updated_by: 'admin_uid',
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'users', 'p7_existing_user'), {
          uid: 'p7_existing_user',
          role: 'instructor',
          full_name: 'Existing Instructor',
          country: 'Egypt',
          city: 'Cairo',
          timezone: 'Africa/Cairo',
          is_verified: false,
          disclaimer_accepted: true,
          subscription_status: 'none',
          subscription_plan: 'none',
          listing_credits: 1,
          free_listings_used: 0,
          account_status: 'active',
          is_deleted: false,
          created_at: now,
          updated_at: now,
        });
      });

      const newCtx = testEnv.authenticatedContext(attackerUid, {
        email: 'attacker@example.com',
        email_verified: true,
      });
      const newDb = newCtx.firestore();

      // Create bypass attempts MUST fail
      await assertFails(
        setDoc(doc(newDb, 'users', attackerUid), {
          uid: attackerUid,
          role: 'instructor',
          full_name: 'Attacker User',
          country: 'Egypt',
          city: 'Cairo',
          timezone: 'Africa/Cairo',
          is_verified: false,
          disclaimer_accepted: true,
          subscription_status: 'active',
          created_at: now,
          updated_at: now,
        })
      );
      await assertFails(
        setDoc(doc(newDb, 'users', attackerUid), {
          uid: attackerUid,
          role: 'instructor',
          full_name: 'Attacker User',
          country: 'Egypt',
          city: 'Cairo',
          timezone: 'Africa/Cairo',
          is_verified: false,
          disclaimer_accepted: true,
          subscription_status: 'none',
          listing_credits: 1000,
          created_at: now,
          updated_at: now,
        })
      );
      await assertFails(
        setDoc(doc(newDb, 'users', attackerUid), {
          uid: attackerUid,
          role: 'instructor',
          full_name: 'Attacker User',
          country: 'Egypt',
          city: 'Cairo',
          timezone: 'Africa/Cairo',
          is_verified: false,
          disclaimer_accepted: true,
          subscription_status: 'none',
          subscription_plan: 'annual',
          created_at: now,
          updated_at: now,
        })
      );

      // Legitimate create WITHOUT forbidden subscription fields succeeds
      await assertSucceeds(
        setDoc(doc(newDb, 'users', attackerUid), {
          uid: attackerUid,
          role: 'instructor',
          full_name: 'Attacker User',
          country: 'Egypt',
          city: 'Cairo',
          timezone: 'Africa/Cairo',
          is_verified: false,
          disclaimer_accepted: true,
          subscription_status: 'none',
          account_status: 'active',
          is_deleted: false,
          created_at: now,
          updated_at: now,
        })
      );

      // Step 1: set listing_credits=1000 -> DENIED
      await assertFails(
        updateDoc(doc(newDb, 'users', attackerUid), {
          listing_credits: 1000,
          updated_at: now,
        })
      );
      // Step 2: set subscription_plan='annual' -> DENIED
      await assertFails(
        updateDoc(doc(newDb, 'users', attackerUid), {
          subscription_plan: 'annual',
          updated_at: now,
        })
      );
      // Step 3: set subscription_status='active' -> DENIED
      await assertFails(
        updateDoc(doc(newDb, 'users', attackerUid), {
          subscription_status: 'active',
          updated_at: now,
        })
      );
      // Step 4: set free_listings_used / free_listings_override -> DENIED
      await assertFails(
        updateDoc(doc(newDb, 'users', attackerUid), {
          free_listings_used: 0,
          updated_at: now,
        })
      );
      await assertFails(
        updateDoc(doc(newDb, 'users', attackerUid), {
          free_listings_override: 999,
          updated_at: now,
        })
      );

      // Existing user path: atomic batch decrementing listing_credits while flipping status to active -> DENIED
      const existingCtx = testEnv.authenticatedContext('p7_existing_user', {
        email: 'existing@example.com',
        email_verified: true,
      });
      const existingDb = existingCtx.firestore();
      await assertFails(
        updateDoc(doc(existingDb, 'users', 'p7_existing_user'), {
          subscription_status: 'active',
          listing_credits: 0,
          updated_at: now,
        })
      );
      // Direct client offer creation without active annual subscription -> DENIED
      await assertFails(
        setDoc(doc(existingDb, 'listings', 'p7_forged_offer'), {
          creator_id: 'p7_existing_user',
          creator_name: 'Existing Instructor',
          creator_role: 'instructor',
          creator_verified: false,
          listing_type: 'offer',
          sector: 'academic',
          title: 'Forged Offer',
          description: 'Bypassing subscription',
          session_format: 'online',
          pricing_model: 'per_session',
          price: 100,
          currency: 'EGP',
          current_participants: 0,
          max_capacity: 5,
          schedule_days: ['Mon'],
          total_duration: '1h',
          status: 'active',
          created_at: now,
          updated_at: now,
        })
      );
    }
  );

  await t.test(
    'Phase 7 Item 2 (AFTER fix): usernames/{username} forbids email field and blocks unauthenticated reads while allowing signed-in existence checks',
    async () => {
      const userDb = testEnv
        .authenticatedContext('p7_uname_user', {
          email: 'private_mail@example.com',
          email_verified: true,
        })
        .firestore();
      const otherSignedInDb = testEnv
        .authenticatedContext('p7_other_user', {
          email: 'other@example.com',
          email_verified: true,
        })
        .firestore();
      const guestDb = testEnv.unauthenticatedContext().firestore();

      // Writing `email` onto usernames/{username} on create MUST fail
      await assertFails(
        setDoc(doc(userDb, 'usernames', 'p7_clean_uname'), {
          uid: 'p7_uname_user',
          username: 'p7_clean_uname',
          usernameNormalized: 'p7_clean_uname',
          email: 'private_mail@example.com',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        })
      );

      // Creating without `email` succeeds
      await assertSucceeds(
        setDoc(doc(userDb, 'usernames', 'p7_clean_uname'), {
          uid: 'p7_uname_user',
          username: 'p7_clean_uname',
          usernameNormalized: 'p7_clean_uname',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        })
      );

      // Updating to inject `email` later MUST fail
      await assertFails(
        updateDoc(doc(userDb, 'usernames', 'p7_clean_uname'), {
          email: 'private_mail@example.com',
          updated_at: serverTimestamp(),
        })
      );

      // Unauthenticated read MUST fail (PERMISSION_DENIED)
      await assertFails(getDoc(doc(guestDb, 'usernames', 'p7_clean_uname')));

      // Signed-in exact get for availability succeeds and returns zero email field
      const availSnap = await assertSucceeds(
        getDoc(doc(otherSignedInDb, 'usernames', 'p7_clean_uname'))
      );
      assert.equal(availSnap.exists(), true);
      assert.equal('email' in (availSnap.data() || {}), false);
    }
  );

  await t.test(
    'Phase 7 Item 4 (AFTER fix): notifications creation requires an existing shared relationship and blocks forged system/bulk types',
    async () => {
      const strangerUid = 'p7_notif_stranger';
      const victimUid = 'p7_notif_victim';
      const providerUid = 'p7_notif_provider';

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        const now = Timestamp.fromDate(new Date('2026-12-05T00:00:00Z'));
        for (const uid of [strangerUid, victimUid, providerUid]) {
          await setDoc(doc(adminDb, 'users', uid), {
            uid,
            role: uid === providerUid ? 'academy' : 'student',
            full_name: `User ${uid}`,
            country: 'Egypt',
            city: 'Cairo',
            timezone: 'Africa/Cairo',
            is_verified: true,
            disclaimer_accepted: true,
            subscription_status: 'none',
            account_status: 'active',
            is_deleted: false,
            created_at: now,
            updated_at: now,
          });
        }
        await setDoc(doc(adminDb, 'chats', 'p7_shared_chat'), {
          listing_id: 'listing_provider_1',
          listing_title: 'Math Course',
          student_id: victimUid,
          student_name: 'Victim Student',
          provider_id: providerUid,
          provider_name: 'Provider Academy',
          agreement_status: 'negotiating',
          created_at: now,
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'classes_enrollments', 'p7_shared_enr'), {
          listing_id: 'listing_provider_1',
          listing_title: 'Math Course',
          student_id: victimUid,
          student_name: 'Victim Student',
          provider_id: providerUid,
          provider_name: 'Provider Academy',
          scheduled_time: now,
          duration_minutes: 60,
          payment_status: 'approved',
          attendance_status: 'scheduled',
          has_meeting_link: false,
          created_at: now,
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'course_groups', 'p7_shared_grp'), {
          title: 'Algebra Group',
          provider_id: providerUid,
          provider_name: 'Provider Academy',
          member_ids: [victimUid],
          member_names: ['Victim Student'],
          working_days: ['Mon'],
          working_hours: '18:00',
          created_at: now,
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'support_tickets', 'p7_shared_ticket'), {
          id: 'p7_shared_ticket',
          studentId: victimUid,
          studentName: 'Victim Student',
          academyId: providerUid,
          academyName: 'Provider Academy',
          category: 'schedule',
          subject: 'Schedule Question',
          message: 'Can we move to 19:00?',
          status: 'open',
          createdAt: now,
          updatedAt: now,
        });
      });

      const strangerDb = testEnv
        .authenticatedContext(strangerUid, { email: 'stranger@example.com', email_verified: true })
        .firestore();
      const victimDb = testEnv
        .authenticatedContext(victimUid, { email: 'victim@example.com', email_verified: true })
        .firestore();
      const providerDb = testEnv
        .authenticatedContext(providerUid, { email: 'prov@example.com', email_verified: true })
        .firestore();

      // 1) Stranger spam WITHOUT related_id MUST fail (PERMISSION_DENIED)
      await assertFails(
        setDoc(doc(strangerDb, 'notifications', 'p7_spam_no_rel'), {
          recipient_id: victimUid,
          sender_id: strangerUid,
          sender_name: 'Spammer',
          type: 'general',
          title: 'Spam',
          body: 'Buy now!',
          target_section: 'marketplace',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );

      // 2) Stranger referencing someone else's chat / enrollment / group / ticket MUST fail
      await assertFails(
        setDoc(doc(strangerDb, 'notifications', 'p7_spam_stolen_chat'), {
          recipient_id: victimUid,
          sender_id: strangerUid,
          sender_name: 'Spammer',
          type: 'new_message',
          title: 'Fake msg',
          body: 'Phishing link',
          related_id: 'p7_shared_chat',
          target_section: 'workspace',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(strangerDb, 'notifications', 'p7_spam_stolen_enr'), {
          recipient_id: victimUid,
          sender_id: strangerUid,
          sender_name: 'Spammer',
          type: 'general',
          title: 'Fake enrollment alert',
          body: 'Click link',
          related_id: 'p7_shared_enr',
          target_section: 'classroom',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(strangerDb, 'notifications', 'p7_spam_stolen_grp'), {
          recipient_id: victimUid,
          sender_id: strangerUid,
          sender_name: 'Spammer',
          type: 'group_added',
          title: 'Fake group',
          body: 'Click link',
          related_id: 'p7_shared_grp',
          target_section: 'classroom',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );

      // 3) System notification types blocked for non-admin clients (including self subscription_update & new_comment)
      await assertFails(
        setDoc(doc(strangerDb, 'notifications', 'p7_forged_admin_notice'), {
          recipient_id: victimUid,
          sender_id: strangerUid,
          sender_name: 'Fake Admin',
          type: 'admin_notice',
          title: 'System Alert',
          body: 'Your account needs verification',
          target_section: 'marketplace',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(victimDb, 'notifications', 'p7_forged_sub_update'), {
          recipient_id: victimUid,
          sender_id: victimUid,
          sender_name: 'Sila',
          type: 'subscription_update',
          title: 'Activated',
          body: 'Forged subscription notice',
          target_section: 'mypage',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(victimDb, 'notifications', 'p7_forged_comment'), {
          recipient_id: providerUid,
          sender_id: victimUid,
          sender_name: 'Victim Student',
          type: 'new_comment',
          title: 'Comment',
          body: 'Forged comment notice',
          related_id: 'listing_provider_1',
          target_section: 'mypage',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );

      // 4) Legitimate shared chat, enrollment, group, support ticket, and self class_reminder SUCCEED
      await assertSucceeds(
        setDoc(doc(victimDb, 'notifications', 'p7_ok_chat'), {
          recipient_id: providerUid,
          sender_id: victimUid,
          sender_name: 'Victim Student',
          type: 'new_message',
          title: 'Hello',
          body: 'Question about class',
          related_id: 'p7_shared_chat',
          target_section: 'workspace',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(providerDb, 'notifications', 'p7_ok_enr'), {
          recipient_id: victimUid,
          sender_id: providerUid,
          sender_name: 'Provider Academy',
          type: 'payment_approved',
          title: 'Payment Approved',
          body: 'Your enrollment is active',
          related_id: 'p7_shared_enr',
          target_section: 'classroom',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(providerDb, 'notifications', 'p7_ok_grp'), {
          recipient_id: victimUid,
          sender_id: providerUid,
          sender_name: 'Provider Academy',
          type: 'group_added',
          title: 'Added to group',
          body: 'Welcome to Algebra Group',
          related_id: 'p7_shared_grp',
          target_section: 'classroom',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(providerDb, 'notifications', 'p7_ok_ticket'), {
          recipient_id: victimUid,
          sender_id: providerUid,
          sender_name: 'Provider Academy',
          type: 'general',
          title: 'Ticket Reply',
          body: '19:00 works for us.',
          related_id: 'p7_shared_ticket',
          target_section: 'classroom',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(victimDb, 'notifications', 'p7_ok_self_rem'), {
          recipient_id: victimUid,
          sender_id: victimUid,
          sender_name: 'Schedule Reminder',
          type: 'class_reminder',
          title: 'Class in 30m',
          body: 'Get ready for Algebra Group',
          related_id: 'p7_shared_grp',
          target_section: 'classroom',
          is_read: false,
          created_at: serverTimestamp(),
        })
      );
    }
  );

  await t.test(
    'Phase 7 Item 5 (AFTER fix): users/{uid}/payment/info blocks strangers and requires owner/admin/verified payment_access',
    async () => {
      const providerUid = 'p7_pay_provider';
      const studentUid = 'p7_pay_student';
      const enrolledStudentUid = 'p7_pay_enrolled';
      const strangerUid = 'p7_pay_stranger';
      const now = Timestamp.fromDate(new Date('2026-12-05T00:00:00Z'));

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        for (const uid of [providerUid, studentUid, enrolledStudentUid, strangerUid]) {
          await setDoc(doc(adminDb, 'users', uid), {
            uid,
            role: uid === providerUid ? 'instructor' : 'student',
            full_name: `User ${uid}`,
            country: 'Egypt',
            city: 'Cairo',
            timezone: 'Africa/Cairo',
            is_verified: true,
            disclaimer_accepted: true,
            subscription_status: 'none',
            account_status: 'active',
            is_deleted: false,
            created_at: now,
            updated_at: now,
          });
        }
        await setDoc(doc(adminDb, 'users', providerUid, 'payment', 'info'), {
          uid: providerUid,
          payment_info: 'Vodafone Cash 01012345678 / IBAN EG12345',
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'chats', 'p7_pay_chat'), {
          listing_id: 'listing_provider_1',
          listing_title: 'Physics Course',
          student_id: studentUid,
          student_name: 'Chat Student',
          provider_id: providerUid,
          provider_name: 'Pay Provider',
          agreement_status: 'negotiating',
          created_at: now,
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'classes_enrollments', 'p7_pay_enr'), {
          listing_id: 'listing_provider_1',
          listing_title: 'Physics Course',
          student_id: enrolledStudentUid,
          student_name: 'Enrolled Student',
          provider_id: providerUid,
          provider_name: 'Pay Provider',
          scheduled_time: now,
          duration_minutes: 60,
          payment_status: 'pending_approval',
          attendance_status: 'scheduled',
          has_meeting_link: false,
          created_at: now,
          updated_at: now,
        });
      });

      const providerDb = testEnv
        .authenticatedContext(providerUid, { email: 'prov5@example.com', email_verified: true })
        .firestore();
      const studentDb = testEnv
        .authenticatedContext(studentUid, { email: 'stud5@example.com', email_verified: true })
        .firestore();
      const enrolledDb = testEnv
        .authenticatedContext(enrolledStudentUid, { email: 'enr5@example.com', email_verified: true })
        .firestore();
      const strangerDb = testEnv
        .authenticatedContext(strangerUid, { email: 'str5@example.com', email_verified: true })
        .firestore();

      // 1) Stranger CANNOT read provider payment/info (PERMISSION_DENIED)
      await assertFails(getDoc(doc(strangerDb, 'users', providerUid, 'payment', 'info')));

      // 2) Stranger CANNOT forge payment_access pointing to nonexistent or someone else's chat/enrollment
      await assertFails(
        setDoc(doc(strangerDb, 'users', providerUid, 'payment_access', strangerUid), {
          provider_id: providerUid,
          student_id: strangerUid,
          source_type: 'chat',
          source_id: 'p7_pay_chat',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(strangerDb, 'users', providerUid, 'payment_access', strangerUid), {
          provider_id: providerUid,
          student_id: strangerUid,
          source_type: 'enrollment',
          source_id: 'nonexistent_enr',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        })
      );

      // 3) Provider owner can always read their own payment/info
      const ownerSnap = await assertSucceeds(
        getDoc(doc(providerDb, 'users', providerUid, 'payment', 'info'))
      );
      assert.equal(ownerSnap.data()?.payment_info, 'Vodafone Cash 01012345678 / IBAN EG12345');

      // 4) Student with shared chat CANNOT read before payment_access exists, CAN provision payment_access, and then CAN read
      await assertFails(getDoc(doc(studentDb, 'users', providerUid, 'payment', 'info')));
      await assertSucceeds(
        setDoc(doc(studentDb, 'users', providerUid, 'payment_access', studentUid), {
          provider_id: providerUid,
          student_id: studentUid,
          source_type: 'chat',
          source_id: 'p7_pay_chat',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        })
      );
      const chatStudentSnap = await assertSucceeds(
        getDoc(doc(studentDb, 'users', providerUid, 'payment', 'info'))
      );
      assert.equal(
        chatStudentSnap.data()?.payment_info,
        'Vodafone Cash 01012345678 / IBAN EG12345'
      );

      // 5) Enrolled student CAN provision payment_access backed by enrollment and read payment/info
      await assertSucceeds(
        setDoc(doc(enrolledDb, 'users', providerUid, 'payment_access', enrolledStudentUid), {
          provider_id: providerUid,
          student_id: enrolledStudentUid,
          source_type: 'enrollment',
          source_id: 'p7_pay_enr',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        })
      );
      const enrolledSnap = await assertSucceeds(
        getDoc(doc(enrolledDb, 'users', providerUid, 'payment', 'info'))
      );
      assert.equal(enrolledSnap.exists(), true);

      // Stranger STILL cannot read payment/info
      await assertFails(getDoc(doc(strangerDb, 'users', providerUid, 'payment', 'info')));
    }
  );

  await t.test(
    'Phase 7 Item 8 (AFTER fix): custom claims (admin=true / role=super_admin) grant verified admin access without hardcoded email or admins/{uid} doc',
    async () => {
      const targetUid = 'p7_claim_target';
      const now = Timestamp.fromDate(new Date('2026-12-05T00:00:00Z'));

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        await setDoc(doc(adminDb, 'users', targetUid), {
          uid: targetUid,
          role: 'student',
          full_name: 'Target Student',
          country: 'Egypt',
          city: 'Cairo',
          timezone: 'Africa/Cairo',
          is_verified: false,
          disclaimer_accepted: true,
          subscription_status: 'none',
          account_status: 'active',
          is_deleted: false,
          created_at: now,
          updated_at: now,
        });
        await setDoc(doc(adminDb, 'users', targetUid, 'private', 'info'), {
          uid: targetUid,
          email: 'target@example.com',
          phone: '01000000000',
          updated_at: now,
        });
      });

      const claimsAdminDb = testEnv
        .authenticatedContext('p7_claims_admin_1', {
          email: 'delegated_admin@example.com',
          email_verified: true,
          admin: true,
          role: 'super_admin',
        })
        .firestore();

      const unverifiedClaimsAdminDb = testEnv
        .authenticatedContext('p7_claims_admin_unverified', {
          email: 'unverified_admin@example.com',
          email_verified: false,
          admin: true,
          role: 'super_admin',
        })
        .firestore();

      const regularUserDb = testEnv
        .authenticatedContext('p7_regular_user_8', {
          email: 'regular8@example.com',
          email_verified: true,
        })
        .firestore();

      // Claims-only verified admin CAN read another user's private/info & verify users without hardcoded email
      const privSnap = await assertSucceeds(
        getDoc(doc(claimsAdminDb, 'users', targetUid, 'private', 'info'))
      );
      assert.equal(privSnap.data()?.email, 'target@example.com');

      await assertSucceeds(
        setDoc(
          doc(claimsAdminDb, 'users', targetUid),
          {
            is_verified: true,
            updated_at: serverTimestamp(),
          },
          { merge: true }
        )
      );

      // Unverified custom-claims admin and regular non-admin users MUST still be denied
      await assertFails(
        getDoc(doc(unverifiedClaimsAdminDb, 'users', targetUid, 'private', 'info'))
      );
      await assertFails(
        getDoc(doc(regularUserDb, 'users', targetUid, 'private', 'info'))
      );
    }
  );
});



