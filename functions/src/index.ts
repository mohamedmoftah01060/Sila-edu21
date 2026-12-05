import crypto from 'node:crypto';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { onDocumentCreated, onDocumentUpdated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  DEFAULT_FIRESTORE_DATABASE_ID,
  collectAffectedTargetsFromMarketplaceRating,
  collectAffectedTargetsFromReview,
  recomputeListingAggregateTransactional,
  recomputeProviderAggregateTransactional,
  type AdminFirestoreLike,
  type MarketplaceRatingDocLike,
  type ReviewDocLike,
} from './ratingAggregates.js';
import {
  FunctionValidationError,
  applySubscriptionApprovalTransactional,
  publishOrRenewOfferTransactional,
  type PublishOrRenewOfferInput,
  type SubscriptionAdminFirestoreLike,
  type SubscriptionDocLike,
} from './subscriptions.js';
import {
  UsernameLookupError,
  checkUsernameAvailabilityCore,
  createFirestoreRateLimitStore,
  createFirestoreUsernameDataSource,
  extractClientIpHash,
  resolveUsernameToEmailCore,
} from './usernameLookup.js';
import {
  NotificationFunctionError,
  emitTriggeredNotificationIfQuotaAllows,
  sendAdminTargetedNotificationsCore,
  sendBulkRelationshipNotificationsCore,
  type BulkNotificationRequestInput,
  type CallerAuthContext,
  type NotificationAdminFirestoreLike,
  type NotificationDocRefLike,
} from './notifications.js';

const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID;

function getRawAdminFirestore() {
  const app = getApps().length > 0 ? getApps()[0] : initializeApp();
  return DATABASE_ID && DATABASE_ID !== '(default)'
    ? getFirestore(app, DATABASE_ID)
    : getFirestore(app);
}

function getAdminDb(): AdminFirestoreLike {
  return getRawAdminFirestore() as unknown as AdminFirestoreLike;
}

function getNotifAdminDb(): {
  db: NotificationAdminFirestoreLike;
  readDoc: (ref: NotificationDocRefLike) => Promise<{ id?: string; exists: boolean; data: () => Record<string, unknown> | undefined }>;
} {
  const raw = getRawAdminFirestore();
  return {
    db: raw as unknown as NotificationAdminFirestoreLike,
    readDoc: async (ref) => {
      const snap = await (ref as unknown as FirebaseFirestore.DocumentReference).get();
      return {
        id: snap.id,
        exists: snap.exists,
        data: () => snap.data() as Record<string, unknown> | undefined,
      };
    },
  };
}

function extractCallerAuth(auth: { uid?: string; token?: Record<string, unknown> } | undefined): CallerAuthContext | null {
  if (!auth?.uid) return null;
  const token = auth.token || {};
  return {
    uid: auth.uid,
    emailVerified: Boolean(token.email_verified),
    email: typeof token.email === 'string' ? token.email : undefined,
    adminClaim: token.admin === true,
    roleClaim: typeof token.role === 'string' ? token.role : undefined,
  };
}

export const syncRatingAggregatesOnMarketplaceRating = onDocumentWritten(
  {
    document: 'marketplace_ratings/{ratingId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const before = event.data?.before.data() as MarketplaceRatingDocLike | undefined;
    const after = event.data?.after.data() as MarketplaceRatingDocLike | undefined;
    const targets = collectAffectedTargetsFromMarketplaceRating(before, after);
    if (targets.listingIds.length === 0 && targets.providerIds.length === 0) return;

    const db = getAdminDb();
    const now = FieldValue.serverTimestamp();
    await Promise.all([
      ...targets.listingIds.map((id) => recomputeListingAggregateTransactional(db, id, now)),
      ...targets.providerIds.map((id) => recomputeProviderAggregateTransactional(db, id, now)),
    ]);
  }
);

export const syncRatingAggregatesOnReview = onDocumentWritten(
  {
    document: 'reviews/{reviewId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const before = event.data?.before.data() as ReviewDocLike | undefined;
    const after = event.data?.after.data() as ReviewDocLike | undefined;
    const targets = collectAffectedTargetsFromReview(before, after);
    if (targets.listingIds.length === 0 && targets.providerIds.length === 0) return;

    const db = getAdminDb();
    const now = FieldValue.serverTimestamp();
    await Promise.all([
      ...targets.listingIds.map((id) => recomputeListingAggregateTransactional(db, id, now)),
      ...targets.providerIds.map((id) => recomputeProviderAggregateTransactional(db, id, now)),
    ]);
  }
);

export const initializeListingRatingDefaults = onDocumentCreated(
  {
    document: 'listings/{listingId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    if (typeof data.rating_avg === 'number' && typeof data.rating_count === 'number') {
      return;
    }
    await snap.ref.set(
      {
        rating_avg: typeof data.rating_avg === 'number' ? data.rating_avg : 0,
        rating_count: typeof data.rating_count === 'number' ? data.rating_count : 0,
      },
      { merge: true }
    );
  }
);

export const onSubscriptionStatusApproved = onDocumentUpdated(
  {
    document: 'subscriptions/{subscriptionId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const subscriptionId = String(event.params?.subscriptionId || '');
    const before = event.data?.before.data() as SubscriptionDocLike | undefined;
    const after = event.data?.after.data() as SubscriptionDocLike | undefined;
    const db = getRawAdminFirestore() as unknown as SubscriptionAdminFirestoreLike;
    const res = await applySubscriptionApprovalTransactional({
      db,
      subscriptionId,
      before,
      after,
      nowValue: FieldValue.serverTimestamp(),
    });

    const targetUid = String(after?.user_id || '').trim();
    const prevStatus = String(before?.status || '');
    const nextStatus = String(after?.status || '');
    if (
      targetUid &&
      prevStatus !== nextStatus &&
      ((nextStatus === 'active' && res.applied) || nextStatus === 'rejected')
    ) {
      const notifDb = getNotifAdminDb().db;
      const planLabel = String(after?.plan_type || 'monthly');
      await emitTriggeredNotificationIfQuotaAllows({
        db: notifDb,
        recipientId: targetUid,
        senderId: 'system_subscriptions',
        senderName: 'Sila edu',
        type: 'subscription_update',
        title:
          nextStatus === 'active'
            ? 'تم تفعيل اشتراكك بنجاح'
            : 'تحديث بخصوص طلب الاشتراك',
        body:
          nextStatus === 'active'
            ? `تم اعتماد خطة الاشتراك (${planLabel}) وتفعيل رصيد النشر الخاص بك.`
            : 'تعذر اعتماد طلب الاشتراك الحالي. يرجى مراجعة التفاصيل في صفحتك.',
        targetSection: 'mypage',
        relatedId: subscriptionId,
        notificationId: `sub_${subscriptionId}_${nextStatus}`.slice(0, 128),
        nowMs: Date.now(),
        nowValue: FieldValue.serverTimestamp(),
        skipQuota: true,
      });
    }
  }
);

export const publishOrRenewOfferWithCredit = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const db = getRawAdminFirestore() as unknown as SubscriptionAdminFirestoreLike;
  try {
    return await publishOrRenewOfferTransactional({
      db,
      callerUid: request.auth.uid,
      emailVerified: Boolean(request.auth.token?.email_verified),
      input: (request.data ?? {}) as PublishOrRenewOfferInput,
      nowMs: Date.now(),
      nowValue: FieldValue.serverTimestamp(),
      toTimestamp: (date) => Timestamp.fromDate(date),
      generateListingId: () => `lst_${crypto.randomBytes(8).toString('hex')}`,
    });
  } catch (err) {
    if (err instanceof FunctionValidationError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }
});

export const resolveUsernameToEmail = onCall(async (request) => {
  const db = getRawAdminFirestore();
  const app = getApps().length > 0 ? getApps()[0] : initializeApp();
  const adminAuth = getAuth(app);
  const ipHash = extractClientIpHash({
    forwardedFor: request.rawRequest?.headers?.['x-forwarded-for'],
    remoteAddress: request.rawRequest?.ip || request.rawRequest?.socket?.remoteAddress,
  });

  const rateLimiter = createFirestoreRateLimitStore(db);
  const dataSource = createFirestoreUsernameDataSource(db, async (uid) => {
    try {
      const userRecord = await adminAuth.getUser(uid);
      const email = String(userRecord.email || '').trim().toLowerCase();
      return email && email.includes('@') ? email : null;
    } catch {
      return null;
    }
  });

  try {
    return await resolveUsernameToEmailCore({
      rawUsername: (request.data as { username?: unknown } | undefined)?.username,
      ipHash,
      rateLimiter,
      dataSource,
    });
  } catch (err) {
    if (err instanceof UsernameLookupError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }
});

export const checkUsernameAvailability = onCall(async (request) => {
  const db = getRawAdminFirestore();
  const ipHash = extractClientIpHash({
    forwardedFor: request.rawRequest?.headers?.['x-forwarded-for'],
    remoteAddress: request.rawRequest?.ip || request.rawRequest?.socket?.remoteAddress,
  });

  const rateLimiter = createFirestoreRateLimitStore(db);
  const dataSource = createFirestoreUsernameDataSource(db);

  try {
    return await checkUsernameAvailabilityCore({
      rawUsername: (request.data as { username?: unknown } | undefined)?.username,
      ipHash,
      rateLimiter,
      dataSource,
    });
  } catch (err) {
    if (err instanceof UsernameLookupError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }
});

export const sendAdminTargetedNotifications = onCall(async (request) => {
  const { db, readDoc } = getNotifAdminDb();
  const payload = (request.data ?? {}) as {
    recipientIds?: unknown;
    senderName?: unknown;
    title?: unknown;
    body?: unknown;
    targetSection?: unknown;
  };
  try {
    return await sendAdminTargetedNotificationsCore({
      db,
      readDoc,
      auth: extractCallerAuth(request.auth),
      recipientIds: payload.recipientIds,
      senderName: payload.senderName,
      title: payload.title,
      body: payload.body,
      targetSection: payload.targetSection,
      nowMs: Date.now(),
      nowValue: FieldValue.serverTimestamp(),
      generateId: () => `adm_ntf_${crypto.randomBytes(8).toString('hex')}`,
    });
  } catch (err) {
    if (err instanceof NotificationFunctionError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }
});

export const sendBulkRelationshipNotifications = onCall(async (request) => {
  const { db, readDoc } = getNotifAdminDb();
  try {
    return await sendBulkRelationshipNotificationsCore({
      db,
      readDoc,
      auth: extractCallerAuth(request.auth),
      input: (request.data ?? {}) as BulkNotificationRequestInput,
      nowMs: Date.now(),
      nowValue: FieldValue.serverTimestamp(),
      generateId: () => `ntf_${crypto.randomBytes(8).toString('hex')}`,
    });
  } catch (err) {
    if (err instanceof NotificationFunctionError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }
});

export const onListingCommentCreated = onDocumentCreated(
  {
    document: 'listings/{listingId}/comments/{commentId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    const listingId = String(event.params?.listingId || '');
    const commentId = String(event.params?.commentId || snap.id || '');
    const recipientId = String(data.listing_creator_id || '').trim();
    const senderId = String(data.author_id || '').trim();
    if (!recipientId || !senderId || recipientId === senderId) return;

    const rawDb = getRawAdminFirestore();
    const listingSnap = await rawDb.collection('listings').doc(listingId).get();
    const listingTitle = String(listingSnap.data()?.title || 'Listing').slice(0, 60);
    const senderName = String(data.author_name || 'Sila edu User');
    const contentSnippet = String(data.content || '').slice(0, 480);

    await emitTriggeredNotificationIfQuotaAllows({
      db: getNotifAdminDb().db,
      recipientId,
      senderId,
      senderName,
      type: 'new_comment',
      title: `تعليق جديد على: ${listingTitle}`,
      body: contentSnippet || 'أضاف مستخدم تعليقاً جديداً على إعلانك.',
      targetSection: 'mypage',
      relatedId: listingId,
      notificationId: `cmt_ntf_${commentId}`.slice(0, 128),
      nowMs: Date.now(),
      nowValue: FieldValue.serverTimestamp(),
    });
  }
);

export const onReviewCreated = onDocumentCreated(
  {
    document: 'reviews/{reviewId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    const reviewId = String(event.params?.reviewId || snap.id || '');
    const providerId = String(data.provider_id || '').trim();
    const studentId = String(data.student_id || '').trim();
    const listingId = String(data.listing_id || '').trim();
    if (!providerId || !studentId || providerId === studentId) return;

    const avg = (
      (Number(data.rating_teaching || 5) +
        Number(data.rating_punctuality || 5) +
        Number(data.rating_material || 5)) /
      3
    ).toFixed(1);

    await emitTriggeredNotificationIfQuotaAllows({
      db: getNotifAdminDb().db,
      recipientId: providerId,
      senderId: studentId,
      senderName: String(data.student_name || 'Student'),
      type: 'general',
      title: `تقييم موثق جديد (${avg}★)`,
      body: String(data.comment || 'تمت إضافة تقييم موثق لحصتك.').slice(0, 480),
      targetSection: 'marketplace',
      relatedId: listingId || reviewId,
      notificationId: `rev_ntf_${reviewId}`.slice(0, 128),
      nowMs: Date.now(),
      nowValue: FieldValue.serverTimestamp(),
    });
  }
);

export const onMarketplaceRatingWritten = onDocumentWritten(
  {
    document: 'marketplace_ratings/{ratingId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const afterSnap = event.data?.after;
    if (!afterSnap || !afterSnap.exists) return;
    const data = afterSnap.data() as Record<string, unknown>;
    const ratingId = String(event.params?.ratingId || afterSnap.id || '');
    const providerId = String(data.provider_id || '').trim();
    const raterId = String(data.rater_id || '').trim();
    const raterName = String(data.rater_name || 'Student');
    const stars = Math.max(1, Math.min(5, Math.round(Number(data.stars || 5))));
    const targetType = data.target_type === 'listing' ? 'listing' : 'provider';
    const listingId = String(data.listing_id || '').trim();
    const isUpdate = Boolean(event.data?.before?.exists);
    if (!providerId || !raterId || providerId === raterId) return;

    await emitTriggeredNotificationIfQuotaAllows({
      db: getNotifAdminDb().db,
      recipientId: providerId,
      senderId: raterId,
      senderName: raterName,
      type: 'general',
      title:
        targetType === 'listing'
          ? `${isUpdate ? 'تحديث تقييم' : 'تقييم جديد'} (${stars}★) لإعلانك`
          : `${isUpdate ? 'تحديث تقييم' : 'تقييم جديد'} (${stars}★) لحسابك`,
      body:
        targetType === 'listing'
          ? `قيّم ${raterName} إعلانك بـ ${stars} نجوم.`
          : `قيّم ${raterName} ملفك الشخصي كمقدم خدمة بـ ${stars} نجوم.`,
      targetSection: 'marketplace',
      relatedId: targetType === 'listing' && listingId ? listingId : providerId,
      notificationId: `rt_ntf_${ratingId}_${Date.now()}`.slice(0, 128),
      nowMs: Date.now(),
      nowValue: FieldValue.serverTimestamp(),
    });
  }
);

async function grantPaymentAccessRecord(params: {
  providerId: string;
  studentId: string;
  sourceType: 'chat' | 'enrollment';
  sourceId: string;
}) {
  const providerId = params.providerId.trim();
  const studentId = params.studentId.trim();
  const sourceId = params.sourceId.trim();
  if (!providerId || !studentId || !sourceId || providerId === studentId) return;
  const rawDb = getRawAdminFirestore();
  await rawDb
    .collection('users')
    .doc(providerId)
    .collection('payment_access')
    .doc(studentId)
    .set(
      {
        provider_id: providerId,
        student_id: studentId,
        source_type: params.sourceType,
        source_id: sourceId,
        created_at: FieldValue.serverTimestamp(),
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

export const syncPaymentAccessOnChatCreated = onDocumentCreated(
  {
    document: 'chats/{chatId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    await grantPaymentAccessRecord({
      providerId: String(data.provider_id || ''),
      studentId: String(data.student_id || ''),
      sourceType: 'chat',
      sourceId: String(event.params?.chatId || snap.id || ''),
    });
  }
);

export const syncPaymentAccessOnEnrollmentCreated = onDocumentCreated(
  {
    document: 'classes_enrollments/{enrollmentId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    await grantPaymentAccessRecord({
      providerId: String(data.provider_id || ''),
      studentId: String(data.student_id || ''),
      sourceType: 'enrollment',
      sourceId: String(event.params?.enrollmentId || snap.id || ''),
    });
  }
);

