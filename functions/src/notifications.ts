export type NotificationTypeServer =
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

export type NotificationTargetSectionServer = 'marketplace' | 'mypage' | 'workspace' | 'classroom';

export type BulkNotificationSourceType =
  | 'course_group'
  | 'meeting_room'
  | 'listing_expiry'
  | 'group_invite_teacher';

export interface NotificationDocSnapLike {
  id?: string;
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
}

export interface NotificationDocRefLike {
  path?: string;
  id?: string;
}

export interface NotificationCollectionLike {
  doc(id: string): NotificationDocRefLike;
  where?(field: string, op: string, value: unknown): NotificationQueryLike;
}

export interface NotificationQueryLike {
  where(field: string, op: string, value: unknown): NotificationQueryLike;
  limit(n: number): NotificationQueryLike;
  get(): Promise<{ docs: Array<{ id: string; data: () => Record<string, unknown> }> }>;
}

export interface NotificationAdminTxLike {
  get(ref: NotificationDocRefLike): Promise<NotificationDocSnapLike>;
  set(ref: NotificationDocRefLike, data: Record<string, unknown>, options?: { merge?: boolean }): unknown;
}

export interface NotificationAdminBatchLike {
  set(ref: NotificationDocRefLike, data: Record<string, unknown>, options?: { merge?: boolean }): unknown;
  commit(): Promise<unknown>;
}

export interface NotificationAdminFirestoreLike {
  collection(name: string): NotificationCollectionLike;
  getDoc?(ref: NotificationDocRefLike): Promise<NotificationDocSnapLike>;
  runTransaction<T>(fn: (tx: NotificationAdminTxLike) => Promise<T>): Promise<T>;
  batch(): NotificationAdminBatchLike;
}

export class NotificationFunctionError extends Error {
  readonly code:
    | 'unauthenticated'
    | 'permission-denied'
    | 'invalid-argument'
    | 'failed-precondition'
    | 'not-found'
    | 'resource-exhausted';

  constructor(
    code:
      | 'unauthenticated'
      | 'permission-denied'
      | 'invalid-argument'
      | 'failed-precondition'
      | 'not-found'
      | 'resource-exhausted',
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

export const NON_ADMIN_NOTIF_WINDOW_MS = 10 * 60 * 1000;
export const NON_ADMIN_NOTIF_MAX_PER_WINDOW = 40;
export const ADMIN_NOTIF_MAX_PER_WINDOW = 1000;
export const MAX_BULK_RECIPIENTS_PER_CALL = 250;

const VALID_SECTIONS = new Set<NotificationTargetSectionServer>([
  'marketplace',
  'mypage',
  'workspace',
  'classroom',
]);

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function clampStr(raw: unknown, maxLen: number): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && VALID_ID_RE.test(id);
}

function ensureMinSenderName(raw: unknown, fallback = 'Sila edu User'): string {
  const s = clampStr(raw, 480);
  if (s.length >= 2) return s;
  return fallback;
}

export interface CallerAuthContext {
  uid: string;
  emailVerified: boolean;
  email?: string;
  adminClaim?: boolean;
  roleClaim?: string;
}

export function hasAdminTokenClaim(auth: CallerAuthContext): boolean {
  if (auth.adminClaim === true || auth.roleClaim === 'super_admin') return true;
  const email = (auth.email || '').trim().toLowerCase();
  return email === 'moftahm7174@gmail.com';
}

export async function isCallerAdminOrOwner(
  db: NotificationAdminFirestoreLike,
  readDoc: (ref: NotificationDocRefLike) => Promise<NotificationDocSnapLike>,
  auth: CallerAuthContext
): Promise<boolean> {
  if (!auth.emailVerified || !isValidId(auth.uid)) return false;
  if (hasAdminTokenClaim(auth)) return true;
  const adminSnap = await readDoc(db.collection('admins').doc(auth.uid));
  return adminSnap.exists;
}

export async function consumeSenderNotificationQuotaTransactional(params: {
  db: NotificationAdminFirestoreLike;
  senderUid: string;
  units: number;
  nowMs: number;
  maxPerWindow?: number;
  windowMs?: number;
}): Promise<{ allowed: boolean; count: number; limit: number }> {
  const units = Math.max(1, Math.round(params.units));
  const limit = params.maxPerWindow ?? NON_ADMIN_NOTIF_MAX_PER_WINDOW;
  const windowMs = params.windowMs ?? NON_ADMIN_NOTIF_WINDOW_MS;

  if (units > limit) {
    return { allowed: false, count: units, limit };
  }

  const bucketRef = params.db.collection('_rate_limits').doc(`notif_sender_${params.senderUid}`);
  return params.db.runTransaction(async (tx) => {
    const snap = await tx.get(bucketRef);
    const data = (snap.exists ? snap.data() : undefined) as
      | { count?: unknown; window_start_ms?: unknown }
      | undefined;

    const existingStart = Number(data?.window_start_ms ?? 0);
    const sameWindow =
      Number.isFinite(existingStart) &&
      existingStart > 0 &&
      params.nowMs - existingStart < windowMs;

    const prevCount = sameWindow ? Math.max(0, Math.round(Number(data?.count ?? 0) || 0)) : 0;
    const nextCount = prevCount + units;
    if (nextCount > limit) {
      return { allowed: false, count: prevCount, limit };
    }

    tx.set(bucketRef, {
      count: nextCount,
      window_start_ms: sameWindow ? existingStart : params.nowMs,
      updated_at_ms: params.nowMs,
    });
    return { allowed: true, count: nextCount, limit };
  });
}

async function writeNotificationDocsInBatches(params: {
  db: NotificationAdminFirestoreLike;
  items: Array<{ id: string; payload: Record<string, unknown> }>;
}): Promise<void> {
  for (let i = 0; i < params.items.length; i += 400) {
    const slice = params.items.slice(i, i + 400);
    const batch = params.db.batch();
    for (const item of slice) {
      batch.set(params.db.collection('notifications').doc(item.id), item.payload);
    }
    await batch.commit();
  }
}

export async function sendAdminTargetedNotificationsCore(params: {
  db: NotificationAdminFirestoreLike;
  readDoc: (ref: NotificationDocRefLike) => Promise<NotificationDocSnapLike>;
  auth: CallerAuthContext | null;
  recipientIds: unknown;
  senderName: unknown;
  title: unknown;
  body: unknown;
  targetSection?: unknown;
  nowMs: number;
  nowValue: unknown;
  generateId: () => string;
}): Promise<{ sentCount: number }> {
  const { db, readDoc, auth, nowMs, nowValue, generateId } = params;
  if (!auth?.uid || !isValidId(auth.uid)) {
    throw new NotificationFunctionError('unauthenticated', 'Authentication required.');
  }
  const isAdmin = await isCallerAdminOrOwner(db, readDoc, auth);
  if (!isAdmin) {
    throw new NotificationFunctionError('permission-denied', 'Admin privileges required.');
  }

  const cleanTitle = clampStr(params.title, 640);
  const cleanBody = clampStr(params.body, 2000);
  const cleanSender = ensureMinSenderName(params.senderName, 'Sila edu Admin');
  const section: NotificationTargetSectionServer = VALID_SECTIONS.has(
    params.targetSection as NotificationTargetSectionServer
  )
    ? (params.targetSection as NotificationTargetSectionServer)
    : 'marketplace';

  if (cleanTitle.length < 2 || cleanBody.length < 2) {
    throw new NotificationFunctionError(
      'invalid-argument',
      'Notification title and body are required.'
    );
  }

  const rawList = Array.isArray(params.recipientIds) ? params.recipientIds : [];
  const uniqueIds = Array.from(
    new Set(rawList.map((v) => clampStr(v, 128)).filter((id) => isValidId(id)))
  );
  if (uniqueIds.length === 0) {
    throw new NotificationFunctionError('invalid-argument', 'At least one recipient is required.');
  }
  if (uniqueIds.length > ADMIN_NOTIF_MAX_PER_WINDOW) {
    throw new NotificationFunctionError(
      'invalid-argument',
      `Too many recipients in a single call (max ${ADMIN_NOTIF_MAX_PER_WINDOW}).`
    );
  }

  const quota = await consumeSenderNotificationQuotaTransactional({
    db,
    senderUid: auth.uid,
    units: uniqueIds.length,
    nowMs,
    maxPerWindow: ADMIN_NOTIF_MAX_PER_WINDOW,
  });
  if (!quota.allowed) {
    throw new NotificationFunctionError(
      'resource-exhausted',
      'Notification rate limit exceeded. Please try again later.'
    );
  }

  const items = uniqueIds.map((recipientId) => ({
    id: generateId(),
    payload: {
      recipient_id: recipientId,
      sender_id: auth.uid,
      sender_name: cleanSender,
      type: 'admin_notice',
      title: cleanTitle,
      body: cleanBody,
      target_section: section,
      is_read: false,
      created_at: nowValue,
    },
  }));

  await writeNotificationDocsInBatches({ db, items });
  return { sentCount: items.length };
}

export interface BulkNotificationRecipientInput {
  recipientId: unknown;
  type: unknown;
  title: unknown;
  body: unknown;
  targetSection?: unknown;
  relatedId?: unknown;
  customId?: unknown;
}

export interface BulkNotificationRequestInput {
  sourceType: unknown;
  sourceId: unknown;
  previousRoomId?: unknown;
  senderName?: unknown;
  recipients: unknown;
}

async function hasExistingRelationshipByDocOrHistory(params: {
  db: NotificationAdminFirestoreLike;
  readDoc: (ref: NotificationDocRefLike) => Promise<NotificationDocSnapLike>;
  relatedId: string;
  providerId: string;
  recipientId: string;
  secondaryRelatedId?: string;
}): Promise<boolean> {
  const { db, relatedId, providerId, recipientId, secondaryRelatedId } = params;
  const notifCol = db.collection('notifications');
  if (typeof notifCol.where === 'function') {
    const priorSnap = await notifCol
      .where('related_id', '==', relatedId)
      .where('recipient_id', '==', recipientId)
      .limit(1)
      .get();
    if (priorSnap.docs.length > 0) return true;

    if (secondaryRelatedId && isValidId(secondaryRelatedId)) {
      const priorSec = await notifCol
        .where('related_id', '==', secondaryRelatedId)
        .where('recipient_id', '==', recipientId)
        .limit(1)
        .get();
      if (priorSec.docs.length > 0) return true;
    }
  }

  const enrCol = db.collection('classes_enrollments');
  if (typeof enrCol.where === 'function' && isValidId(providerId)) {
    const enrSnap = await enrCol
      .where('provider_id', '==', providerId)
      .where('student_id', '==', recipientId)
      .limit(1)
      .get();
    if (enrSnap.docs.length > 0) return true;
  }

  const chatCol = db.collection('chats');
  if (typeof chatCol.where === 'function' && isValidId(providerId)) {
    const chatSnap = await chatCol
      .where('provider_id', '==', providerId)
      .where('student_id', '==', recipientId)
      .limit(1)
      .get();
    if (chatSnap.docs.length > 0) return true;
  }

  return false;
}

export async function sendBulkRelationshipNotificationsCore(params: {
  db: NotificationAdminFirestoreLike;
  readDoc: (ref: NotificationDocRefLike) => Promise<NotificationDocSnapLike>;
  auth: CallerAuthContext | null;
  input: BulkNotificationRequestInput;
  nowMs: number;
  nowValue: unknown;
  generateId: () => string;
}): Promise<{ sentCount: number; skippedDuplicates?: number }> {
  const { db, readDoc, auth, input, nowMs, nowValue, generateId } = params;
  if (!auth?.uid || !isValidId(auth.uid)) {
    throw new NotificationFunctionError('unauthenticated', 'Authentication required.');
  }
  if (!auth.emailVerified) {
    throw new NotificationFunctionError('permission-denied', 'Verified email is required.');
  }

  const sourceType = clampStr(input?.sourceType, 40) as BulkNotificationSourceType;
  const sourceId = clampStr(input?.sourceId, 128);
  const previousRoomId = isValidId(input?.previousRoomId) ? String(input.previousRoomId) : '';

  if (
    sourceType !== 'course_group' &&
    sourceType !== 'meeting_room' &&
    sourceType !== 'listing_expiry' &&
    sourceType !== 'group_invite_teacher'
  ) {
    throw new NotificationFunctionError('invalid-argument', 'Unsupported notification sourceType.');
  }
  if (!isValidId(sourceId)) {
    throw new NotificationFunctionError('invalid-argument', 'Invalid sourceId.');
  }

  const rawRecipients = Array.isArray(input?.recipients) ? input.recipients : [];
  if (rawRecipients.length === 0) {
    return { sentCount: 0 };
  }
  if (rawRecipients.length > MAX_BULK_RECIPIENTS_PER_CALL) {
    throw new NotificationFunctionError(
      'invalid-argument',
      `Too many recipients in one call (max ${MAX_BULK_RECIPIENTS_PER_CALL}).`
    );
  }

  const callerSnap = await readDoc(db.collection('users').doc(auth.uid));
  const callerData = callerSnap.exists ? callerSnap.data() : undefined;
  if (
    callerData &&
    (callerData.is_deleted === true || callerData.account_status === 'banned')
  ) {
    throw new NotificationFunctionError('permission-denied', 'Account is restricted.');
  }
  const callerName = ensureMinSenderName(
    input?.senderName ?? callerData?.full_name,
    'Sila edu User'
  );
  const isAdmin = await isCallerAdminOrOwner(db, readDoc, auth);

  // Verify source document & authorization
  let allowedRecipientsSet: Set<string> | null = null;
  let groupProviderId = '';

  if (sourceType === 'course_group') {
    const grpSnap = await readDoc(db.collection('course_groups').doc(sourceId));
    if (!grpSnap.exists) {
      throw new NotificationFunctionError('not-found', 'Course group not found.');
    }
    const grp = grpSnap.data() ?? {};
    const providerId = clampStr(grp.provider_id, 128);
    const assignedTeacherUid = clampStr(grp.assigned_teacher_uid, 128);
    const substituteTeacherUid = clampStr(grp.substitute_teacher_uid, 128);
    const callerAuthorized =
      isAdmin ||
      auth.uid === providerId ||
      (Boolean(assignedTeacherUid) && auth.uid === assignedTeacherUid) ||
      (Boolean(substituteTeacherUid) && auth.uid === substituteTeacherUid);
    if (!callerAuthorized) {
      throw new NotificationFunctionError(
        'permission-denied',
        'Only course group staff may send group notifications.'
      );
    }
    groupProviderId = providerId;
    allowedRecipientsSet = new Set<string>(
      (Array.isArray(grp.member_ids) ? grp.member_ids : [])
        .map((x) => clampStr(x, 128))
        .filter((id) => isValidId(id))
    );
    if (isValidId(assignedTeacherUid)) allowedRecipientsSet.add(assignedTeacherUid);
    if (isValidId(substituteTeacherUid)) allowedRecipientsSet.add(substituteTeacherUid);
  } else if (sourceType === 'meeting_room') {
    const roomSnap = await readDoc(db.collection('meeting_rooms').doc(sourceId));
    if (!roomSnap.exists) {
      throw new NotificationFunctionError('not-found', 'Meeting room not found.');
    }
    const rm = roomSnap.data() ?? {};
    const senderId = clampStr(rm.sender_id, 128);
    if (!isAdmin && senderId !== auth.uid) {
      throw new NotificationFunctionError(
        'permission-denied',
        'Only meeting room creator may notify participants.'
      );
    }
    groupProviderId = senderId;
    allowedRecipientsSet = new Set<string>(
      (Array.isArray(rm.recipient_ids) ? rm.recipient_ids : [])
        .map((x) => clampStr(x, 128))
        .filter((id) => isValidId(id))
    );
    const linkedGroupId = clampStr(rm.group_id, 128);
    if (isValidId(linkedGroupId)) {
      const grpSnap = await readDoc(db.collection('course_groups').doc(linkedGroupId));
      if (grpSnap.exists) {
        const grp = grpSnap.data() ?? {};
        (Array.isArray(grp.member_ids) ? grp.member_ids : []).forEach((m) => {
          const mid = clampStr(m, 128);
          if (isValidId(mid)) allowedRecipientsSet?.add(mid);
        });
      }
    }
  } else if (sourceType === 'listing_expiry') {
    const listingSnap = await readDoc(db.collection('listings').doc(sourceId));
    if (!listingSnap.exists) {
      throw new NotificationFunctionError('not-found', 'Listing not found.');
    }
    const lst = listingSnap.data() ?? {};
    if (!isAdmin && lst.creator_id !== auth.uid) {
      throw new NotificationFunctionError(
        'permission-denied',
        'Only the listing owner can record listing expiry reminders.'
      );
    }
    allowedRecipientsSet = new Set<string>([auth.uid]);
  } else if (sourceType === 'group_invite_teacher') {
    const grpSnap = await readDoc(db.collection('course_groups').doc(sourceId));
    if (!grpSnap.exists) {
      throw new NotificationFunctionError('not-found', 'Course group not found.');
    }
    const grp = grpSnap.data() ?? {};
    const assignedTeacherUid = clampStr(grp.assigned_teacher_uid, 128);
    groupProviderId = clampStr(grp.provider_id, 128);
    allowedRecipientsSet = new Set<string>(
      isValidId(assignedTeacherUid) ? [assignedTeacherUid] : []
    );
  }

  const parsedItems: Array<{ id: string; payload: Record<string, unknown> }> = [];
  let skippedDuplicates = 0;

  for (const rawItem of rawRecipients as BulkNotificationRecipientInput[]) {
    const recipientId = clampStr(rawItem?.recipientId, 128);
    const notifType = clampStr(rawItem?.type, 40) as NotificationTypeServer;
    const title = clampStr(rawItem?.title, 640);
    const body = clampStr(rawItem?.body, 2000);
    const section: NotificationTargetSectionServer = VALID_SECTIONS.has(
      rawItem?.targetSection as NotificationTargetSectionServer
    )
      ? (rawItem.targetSection as NotificationTargetSectionServer)
      : sourceType === 'listing_expiry'
      ? 'mypage'
      : 'classroom';
    const relatedId = isValidId(rawItem?.relatedId) ? String(rawItem.relatedId) : sourceId;
    const customId = isValidId(rawItem?.customId) ? String(rawItem.customId) : '';

    if (!isValidId(recipientId) || title.length < 1 || body.length < 1) {
      throw new NotificationFunctionError('invalid-argument', 'Invalid notification recipient or text.');
    }

    if (sourceType === 'listing_expiry') {
      if (recipientId !== auth.uid || notifType !== 'subscription_update') {
        throw new NotificationFunctionError(
          'permission-denied',
          'Listing expiry reminders may only target the listing owner.'
        );
      }
      const docId = customId || generateId();
      const existingSnap = await readDoc(db.collection('notifications').doc(docId));
      if (existingSnap.exists) {
        skippedDuplicates += 1;
        continue;
      }
      parsedItems.push({
        id: docId,
        payload: {
          recipient_id: recipientId,
          sender_id: auth.uid,
          sender_name: callerName,
          type: 'subscription_update',
          title,
          body,
          related_id: sourceId,
          target_section: section,
          is_read: false,
          created_at: nowValue,
        },
      });
      continue;
    }

    if (recipientId === auth.uid) {
      continue;
    }

    if (sourceType === 'course_group') {
      if (notifType !== 'group_added' && notifType !== 'class_reminder' && notifType !== 'general') {
        throw new NotificationFunctionError('permission-denied', 'Invalid notification type for course group.');
      }
      const isDirectMember = allowedRecipientsSet?.has(recipientId) ?? false;
      if (!isDirectMember && !isAdmin) {
        const hadRelation = await hasExistingRelationshipByDocOrHistory({
          db,
          readDoc,
          relatedId: sourceId,
          providerId: groupProviderId,
          recipientId,
        });
        if (!hadRelation) {
          throw new NotificationFunctionError(
            'permission-denied',
            `Recipient ${recipientId} does not belong to course group ${sourceId}.`
          );
        }
      }
    } else if (sourceType === 'meeting_room') {
      if (notifType !== 'class_reminder' && notifType !== 'general') {
        throw new NotificationFunctionError('permission-denied', 'Invalid notification type for meeting room.');
      }
      const isDirectRecipient = allowedRecipientsSet?.has(recipientId) ?? false;
      if (!isDirectRecipient && !isAdmin) {
        const hadRelation = await hasExistingRelationshipByDocOrHistory({
          db,
          readDoc,
          relatedId: sourceId,
          providerId: groupProviderId,
          recipientId,
          secondaryRelatedId: previousRoomId || undefined,
        });
        if (!hadRelation) {
          throw new NotificationFunctionError(
            'permission-denied',
            `Recipient ${recipientId} is not a participant of meeting room ${sourceId}.`
          );
        }
      }
    } else if (sourceType === 'group_invite_teacher') {
      if (notifType !== 'new_chat' && notifType !== 'new_enrollment') {
        throw new NotificationFunctionError(
          'permission-denied',
          'Invalid notification type for invite teacher notice.'
        );
      }
      if (!allowedRecipientsSet?.has(recipientId)) {
        throw new NotificationFunctionError(
          'permission-denied',
          'Recipient is not the assigned teacher for this group.'
        );
      }
      const relCollection = notifType === 'new_chat' ? 'chats' : 'classes_enrollments';
      const relSnap = await readDoc(db.collection(relCollection).doc(relatedId));
      const relData = relSnap.exists ? relSnap.data() : undefined;
      if (
        !relData ||
        relData.student_id !== auth.uid ||
        relData.provider_id !== groupProviderId
      ) {
        throw new NotificationFunctionError(
          'permission-denied',
          'Caller does not own an active invite interaction for this group.'
        );
      }
    }

    parsedItems.push({
      id: generateId(),
      payload: {
        recipient_id: recipientId,
        sender_id: auth.uid,
        sender_name: callerName,
        type: notifType,
        title,
        body,
        related_id: relatedId,
        target_section: section,
        is_read: false,
        created_at: nowValue,
      },
    });
  }

  if (parsedItems.length === 0) {
    return { sentCount: 0, skippedDuplicates };
  }

  const quota = await consumeSenderNotificationQuotaTransactional({
    db,
    senderUid: auth.uid,
    units: parsedItems.length,
    nowMs,
    maxPerWindow: isAdmin ? ADMIN_NOTIF_MAX_PER_WINDOW : NON_ADMIN_NOTIF_MAX_PER_WINDOW,
  });
  if (!quota.allowed) {
    throw new NotificationFunctionError(
      'resource-exhausted',
      'Notification rate limit exceeded. Please wait before sending more alerts.'
    );
  }

  await writeNotificationDocsInBatches({ db, items: parsedItems });
  return { sentCount: parsedItems.length, skippedDuplicates };
}

export async function emitTriggeredNotificationIfQuotaAllows(params: {
  db: NotificationAdminFirestoreLike;
  recipientId: string;
  senderId: string;
  senderName: string;
  type: NotificationTypeServer;
  title: string;
  body: string;
  targetSection: NotificationTargetSectionServer;
  relatedId?: string;
  notificationId: string;
  nowMs: number;
  nowValue: unknown;
  skipQuota?: boolean;
}): Promise<{ emitted: boolean; reason?: string }> {
  if (!isValidId(params.recipientId) || !isValidId(params.senderId)) {
    return { emitted: false, reason: 'invalid_ids' };
  }
  if (params.recipientId === params.senderId && params.type !== 'subscription_update') {
    return { emitted: false, reason: 'self_skipped' };
  }
  if (!params.skipQuota) {
    const quota = await consumeSenderNotificationQuotaTransactional({
      db: params.db,
      senderUid: params.senderId,
      units: 1,
      nowMs: params.nowMs,
      maxPerWindow: NON_ADMIN_NOTIF_MAX_PER_WINDOW,
    });
    if (!quota.allowed) {
      return { emitted: false, reason: 'rate_limited' };
    }
  }

  const batch = params.db.batch();
  const payload: Record<string, unknown> = {
    recipient_id: params.recipientId,
    sender_id: params.senderId,
    sender_name: ensureMinSenderName(params.senderName, 'Sila edu'),
    type: params.type,
    title: clampStr(params.title, 640),
    body: clampStr(params.body, 2000),
    target_section: params.targetSection,
    is_read: false,
    created_at: params.nowValue,
  };
  if (isValidId(params.relatedId)) {
    payload.related_id = params.relatedId;
  }
  batch.set(params.db.collection('notifications').doc(params.notificationId), payload);
  await batch.commit();
  return { emitted: true };
}
