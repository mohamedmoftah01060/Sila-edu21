import {
  collection,
  doc,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDoc, getDocs } from '../lib/firestoreReadAudit';
import { APP_VERSION } from '../lib/appVersion';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { evaluateAccountRestriction } from '../lib/accountStatus';
import { getUserFreeListingQuota, resolvePaidListingDuration } from '../lib/listingQuotas';
import { normalizePaymentReceivingGroups } from '../lib/paymentMethodsByCountry';
import {
  extractSingleUserBackupPreview,
  getBackupRecordSelectionKey,
  resolveSafeListingRecovery,
  SingleUserBackupPreview,
  validateAdminActionReason,
} from '../lib/userRecovery';
import {
  buildDatedBackupFilename,
  downloadTextFile,
  type DownloadResult,
} from '../lib/fileDownloader';
import { generateDocId } from '../lib/utils';
import {
  ActivityLog,
  AppReleaseConfig,
  ChatThread,
  ChildProfile,
  ClassEnrollment,
  ContactLinksConfig,
  Listing,
  ListingSector,
  ListingStatus,
  ListingType,
  MarketplaceRating,
  PlatformFeatureFlagsConfig,
  PricingModel,
  ProfileAttachment,
  RemoteVariablesConfig,
  ReviewRecord,
  SessionFormat,
  SubscriptionRecord,
  SubscriptionSettings,
  UserGender,
  UserProfile,
} from '../types/sila';
import {
  addChildProfile,
  createCourseGroup,
  createListing,
  DEFAULT_SUBSCRIPTION_SETTINGS,
  fetchPublicUserProfile,
  fetchUserChildren,
  logUserActivity,
  saveAllFeatureFlags,
  saveAppReleaseConfig,
  saveContactLinksPatch,
  saveRemoteVariablesPatch,
  saveSubscriptionSettings,
  saveUserPaymentInfo,
  updateListingStatus,
  updateUserProfileFields,
  writeAdminAuditLog,
} from './silaData';

export type SilaBackupScope = 'user' | 'platform';

export interface DriveBackupFileInfo {
  id: string;
  name: string;
  size: number;
  createdTime?: string;
  modifiedTime?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export interface BackupSummaryCounts {
  profile: number;
  children: number;
  listings: number;
  subscriptions: number;
  verified_payments: number;
  enrollments: number;
  chats: number;
  messages: number;
  course_groups: number;
  meeting_rooms: number;
  reviews: number;
  marketplace_ratings: number;
  notifications: number;
  activity_logs: number;
  users?: number;
}

export interface SilaUserBackupData {
  account_profile: Record<string, unknown> | null;
  private_info: Record<string, unknown> | null;
  children_profiles: Record<string, unknown>[];
  subscriptions: Record<string, unknown>[];
  verified_payments: Record<string, unknown>[];
  listings: Record<string, unknown>[];
  enrollments: Record<string, unknown>[];
  chats: Array<{
    chat: Record<string, unknown>;
    messages: Record<string, unknown>[];
  }>;
  course_groups: Record<string, unknown>[];
  meeting_rooms: Record<string, unknown>[];
  reviews: Record<string, unknown>[];
  marketplace_ratings: Record<string, unknown>[];
  notifications: Record<string, unknown>[];
  activity_logs: Record<string, unknown>[];
}

export interface SilaPlatformBackupData {
  subscription_settings: SubscriptionSettings;
  app_release_config: AppReleaseConfig;
  contact_links_config: ContactLinksConfig;
  feature_flags_config?: PlatformFeatureFlagsConfig;
  remote_variables_config?: RemoteVariablesConfig;
  users: unknown[];
  user_private_info?: Record<string, unknown>[];
  children_profiles?: Record<string, unknown>[];
  subscriptions: unknown[];
  verified_payments: Record<string, unknown>[];
  listings: unknown[];
  listing_comments?: Record<string, unknown>[];
  enrollments: unknown[];
  reviews: unknown[];
  marketplace_ratings: unknown[];
  chats: unknown[];
  chat_messages?: Array<{
    chat_id: string;
    messages: Record<string, unknown>[];
  }>;
  course_groups: Record<string, unknown>[];
  meeting_rooms: Record<string, unknown>[];
  notifications?: Record<string, unknown>[];
  activity_logs: unknown[];
}

export interface SilaBackupEnvelope {
  schema_version: '1.0';
  app_name: 'Sila';
  app_version: string;
  backup_scope: SilaBackupScope;
  exported_at: string;
  owner_uid: string;
  owner_email: string;
  summary: BackupSummaryCounts;
  integrity: {
    algorithm: 'SHA-256';
    sha256: string;
  };
  data: SilaUserBackupData | SilaPlatformBackupData;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please reconnect your Google Drive account.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

const SILA_BACKUP_FOLDER_NAME = 'Sila Backups';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export function sanitizeDriveWebUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('https://drive.google.com/') ||
    trimmed.startsWith('https://docs.google.com/')
  ) {
    return trimmed;
  }
  return undefined;
}

function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return val.toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return String(val);
    }
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeValue(item));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializeValue(v);
      }
    }
    return out;
  }
  return val;
}

function serializeDoc(id: string, raw: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    ...(serializeValue(raw) as Record<string, unknown>),
  };
}

function parseOptionalBackupDate(raw: unknown): Date | undefined {
  if (!raw) return undefined;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  if (typeof raw === 'string' || typeof raw === 'number') {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }
  if (
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      const parsed = (raw as { toDate: () => Date }).toDate();
      return Number.isNaN(parsed.getTime()) ? undefined : parsed;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function normalizeBackupListingStatus(raw: unknown): ListingStatus {
  if (
    raw === 'active' ||
    raw === 'paused' ||
    raw === 'closed' ||
    raw === 'moderated'
  ) {
    return raw;
  }
  return 'active';
}

export async function computeSha256Hex(text: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return 'unavailable';
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyBackupIntegrity(envelope: SilaBackupEnvelope): Promise<{
  valid: boolean;
  expectedHash?: string;
  actualHash?: string;
}> {
  const expectedHash = envelope?.integrity?.sha256;
  if (!expectedHash || expectedHash === 'unavailable') {
    return { valid: true, expectedHash, actualHash: expectedHash };
  }
  const actualHash = await computeSha256Hex(JSON.stringify(envelope.data));
  if (actualHash === 'unavailable') {
    return { valid: true, expectedHash, actualHash };
  }
  return {
    valid: actualHash === expectedHash,
    expectedHash,
    actualHash,
  };
}

async function queryDocsSafe(
  path: string,
  q: ReturnType<typeof query>
): Promise<Record<string, unknown>[]> {
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => serializeDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function mergeById(
  ...lists: Record<string, unknown>[][]
): Record<string, unknown>[] {
  const map = new Map<string, Record<string, unknown>>();
  for (const list of lists) {
    for (const item of list) {
      const id = String(item.id || '');
      if (id) map.set(id, item);
    }
  }
  return Array.from(map.values());
}

export async function buildUserBackupSnapshot(params: {
  uid: string;
  email: string;
}): Promise<SilaBackupEnvelope> {
  const { uid, email } = params;

  let accountProfile: Record<string, unknown> | null = null;
  const userPath = `users/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      accountProfile = serializeDoc(userSnap.id, userSnap.data() as Record<string, unknown>);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let privateInfo: Record<string, unknown> | null = null;
  const privatePath = `users/${uid}/private/info`;
  try {
    const privateSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (privateSnap.exists()) {
      privateInfo = serializeDoc(privateSnap.id, privateSnap.data() as Record<string, unknown>);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  const [
    childrenProfiles,
    subscriptions,
    verifiedPayments,
    listings,
    chatsStudent,
    chatsProvider,
    enrollmentsStudent,
    enrollmentsProvider,
    groupsProvider,
    groupsMember,
    roomsSender,
    roomsRecipient,
    reviewsStudent,
    reviewsProvider,
    ratingsRater,
    ratingsProvider,
    notifications,
    activityLogs,
  ] = await Promise.all([
    queryDocsSafe(
      `users/${uid}/children`,
      query(collection(db, 'users', uid, 'children'), where('parent_id', '==', uid))
    ),
    queryDocsSafe(
      'subscriptions',
      query(collection(db, 'subscriptions'), where('user_id', '==', uid))
    ),
    queryDocsSafe(
      'verified_payments',
      query(collection(db, 'verified_payments'), where('user_id', '==', uid))
    ),
    queryDocsSafe(
      'listings',
      query(collection(db, 'listings'), where('creator_id', '==', uid))
    ),
    queryDocsSafe('chats', query(collection(db, 'chats'), where('student_id', '==', uid))),
    queryDocsSafe('chats', query(collection(db, 'chats'), where('provider_id', '==', uid))),
    queryDocsSafe(
      'classes_enrollments',
      query(collection(db, 'classes_enrollments'), where('student_id', '==', uid))
    ),
    queryDocsSafe(
      'classes_enrollments',
      query(collection(db, 'classes_enrollments'), where('provider_id', '==', uid))
    ),
    queryDocsSafe(
      'course_groups',
      query(collection(db, 'course_groups'), where('provider_id', '==', uid))
    ),
    queryDocsSafe(
      'course_groups',
      query(collection(db, 'course_groups'), where('member_ids', 'array-contains', uid))
    ),
    queryDocsSafe(
      'meeting_rooms',
      query(collection(db, 'meeting_rooms'), where('sender_id', '==', uid))
    ),
    queryDocsSafe(
      'meeting_rooms',
      query(collection(db, 'meeting_rooms'), where('recipient_ids', 'array-contains', uid))
    ),
    queryDocsSafe('reviews', query(collection(db, 'reviews'), where('student_id', '==', uid))),
    queryDocsSafe('reviews', query(collection(db, 'reviews'), where('provider_id', '==', uid))),
    queryDocsSafe(
      'marketplace_ratings',
      query(collection(db, 'marketplace_ratings'), where('rater_id', '==', uid))
    ),
    queryDocsSafe(
      'marketplace_ratings',
      query(collection(db, 'marketplace_ratings'), where('provider_id', '==', uid))
    ),
    queryDocsSafe(
      'notifications',
      query(collection(db, 'notifications'), where('recipient_id', '==', uid), limit(200))
    ),
    queryDocsSafe(
      'user_activity_logs',
      query(collection(db, 'user_activity_logs'), where('user_id', '==', uid), limit(200))
    ),
  ]);

  const chatsMerged = mergeById(chatsStudent, chatsProvider);
  let totalMessages = 0;
  const chatsWithMessages = await Promise.all(
    chatsMerged.map(async (chatDoc) => {
      const chatId = String(chatDoc.id || '');
      const msgPath = `chats/${chatId}/messages`;
      const messages = await queryDocsSafe(
        msgPath,
        query(collection(db, 'chats', chatId, 'messages'), orderBy('created_at', 'asc'), limit(500))
      );
      totalMessages += messages.length;
      return {
        chat: chatDoc,
        messages,
      };
    })
  );

  const enrollments = mergeById(enrollmentsStudent, enrollmentsProvider);
  const courseGroups = mergeById(groupsProvider, groupsMember);
  const meetingRooms = mergeById(roomsSender, roomsRecipient);
  const reviews = mergeById(reviewsStudent, reviewsProvider);
  const marketplaceRatings = mergeById(ratingsRater, ratingsProvider);

  const data: SilaUserBackupData = {
    account_profile: accountProfile,
    private_info: privateInfo,
    children_profiles: childrenProfiles,
    subscriptions,
    verified_payments: verifiedPayments,
    listings,
    enrollments,
    chats: chatsWithMessages,
    course_groups: courseGroups,
    meeting_rooms: meetingRooms,
    reviews,
    marketplace_ratings: marketplaceRatings,
    notifications,
    activity_logs: activityLogs,
  };

  const sha256 = await computeSha256Hex(JSON.stringify(data));

  return {
    schema_version: '1.0',
    app_name: 'Sila',
    app_version: APP_VERSION,
    backup_scope: 'user',
    exported_at: new Date().toISOString(),
    owner_uid: uid,
    owner_email: email,
    summary: {
      profile: accountProfile ? 1 : 0,
      children: childrenProfiles.length,
      listings: listings.length,
      subscriptions: subscriptions.length,
      verified_payments: verifiedPayments.length,
      enrollments: enrollments.length,
      chats: chatsWithMessages.length,
      messages: totalMessages,
      course_groups: courseGroups.length,
      meeting_rooms: meetingRooms.length,
      reviews: reviews.length,
      marketplace_ratings: marketplaceRatings.length,
      notifications: notifications.length,
      activity_logs: activityLogs.length,
    },
    integrity: {
      algorithm: 'SHA-256',
      sha256,
    },
    data,
  };
}

async function mapInChunks<T, R>(
  items: T[],
  chunkSize: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const slice = items.slice(i, i + chunkSize);
    const chunkResults = await Promise.all(slice.map(worker));
    results.push(...chunkResults);
  }
  return results;
}

export async function buildPlatformBackupSnapshot(params: {
  uid: string;
  email: string;
  subscriptionSettings: SubscriptionSettings;
  appReleaseConfig: AppReleaseConfig;
  contactLinksConfig: ContactLinksConfig;
  featureFlagsConfig?: PlatformFeatureFlagsConfig;
  remoteVariablesConfig?: RemoteVariablesConfig;
  users: UserProfile[];
  subscriptions: SubscriptionRecord[];
  listings: Listing[];
  enrollments: ClassEnrollment[];
  reviews: ReviewRecord[];
  marketplaceRatings: MarketplaceRating[];
  chats: ChatThread[];
  activityLogs: ActivityLog[];
}): Promise<SilaBackupEnvelope> {
  const [
    verifiedPayments,
    courseGroups,
    meetingRooms,
    notifications,
    fullActivityLogs,
  ] = await Promise.all([
    queryDocsSafe('verified_payments', query(collection(db, 'verified_payments'), limit(2000))),
    queryDocsSafe('course_groups', query(collection(db, 'course_groups'), limit(1000))),
    queryDocsSafe('meeting_rooms', query(collection(db, 'meeting_rooms'), limit(1000))),
    queryDocsSafe('notifications', query(collection(db, 'notifications'), limit(2000))),
    queryDocsSafe(
      'user_activity_logs',
      query(collection(db, 'user_activity_logs'), orderBy('created_at', 'desc'), limit(2000))
    ),
  ]);

  const userUids = params.users.map((u) => u.uid).filter(Boolean);

  const perUserExtra = await mapInChunks(userUids, 15, async (userUid) => {
    let privateInfoDoc: Record<string, unknown> | null = null;
    let userChildren: Record<string, unknown>[] = [];
    try {
      const privSnap = await getDoc(doc(db, 'users', userUid, 'private', 'info'));
      if (privSnap.exists()) {
        privateInfoDoc = serializeDoc(privSnap.id, privSnap.data() as Record<string, unknown>);
      }
    } catch {
      // Skip inaccessible private doc
    }
    try {
      const childSnap = await getDocs(
        query(collection(db, 'users', userUid, 'children'), where('parent_id', '==', userUid))
      );
      userChildren = childSnap.docs.map((d) =>
        serializeDoc(d.id, d.data() as Record<string, unknown>)
      );
    } catch {
      // Skip inaccessible children subcollection
    }
    return { privateInfoDoc, userChildren };
  });

  const userPrivateInfo = perUserExtra
    .map((entry) => entry.privateInfoDoc)
    .filter((item): item is Record<string, unknown> => item !== null);
  const childrenProfiles = perUserExtra.flatMap((entry) => entry.userChildren);

  const listingIds = params.listings.map((l) => l.id).filter(Boolean);
  const listingCommentsNested = await mapInChunks(listingIds, 15, async (listingId) => {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'listings', listingId, 'comments'),
          where('listing_id', '==', listingId),
          limit(200)
        )
      );
      return snap.docs.map((d) => serializeDoc(d.id, d.data() as Record<string, unknown>));
    } catch {
      return [];
    }
  });
  const listingComments = listingCommentsNested.flat();

  const chatIds = params.chats.map((c) => c.id).filter(Boolean);
  const chatMessages = await mapInChunks(chatIds, 15, async (chatId) => {
    try {
      const snap = await getDocs(
        query(collection(db, 'chats', chatId, 'messages'), orderBy('created_at', 'asc'), limit(500))
      );
      return {
        chat_id: chatId,
        messages: snap.docs.map((d) => serializeDoc(d.id, d.data() as Record<string, unknown>)),
      };
    } catch {
      return { chat_id: chatId, messages: [] };
    }
  });
  const totalMessagesCount = chatMessages.reduce((sum, entry) => sum + entry.messages.length, 0);

  const resolvedActivityLogs =
    fullActivityLogs.length > 0
      ? fullActivityLogs
      : (serializeValue(params.activityLogs) as unknown[]);

  const data: SilaPlatformBackupData = {
    subscription_settings: serializeValue(params.subscriptionSettings) as SubscriptionSettings,
    app_release_config: serializeValue(params.appReleaseConfig) as AppReleaseConfig,
    contact_links_config: serializeValue(params.contactLinksConfig) as ContactLinksConfig,
    ...(params.featureFlagsConfig
      ? {
          feature_flags_config: serializeValue(
            params.featureFlagsConfig
          ) as PlatformFeatureFlagsConfig,
        }
      : {}),
    ...(params.remoteVariablesConfig
      ? {
          remote_variables_config: serializeValue(
            params.remoteVariablesConfig
          ) as RemoteVariablesConfig,
        }
      : {}),
    users: serializeValue(params.users) as unknown[],
    user_private_info: userPrivateInfo,
    children_profiles: childrenProfiles,
    subscriptions: serializeValue(params.subscriptions) as unknown[],
    verified_payments: verifiedPayments,
    listings: serializeValue(params.listings) as unknown[],
    listing_comments: listingComments,
    enrollments: serializeValue(params.enrollments) as unknown[],
    reviews: serializeValue(params.reviews) as unknown[],
    marketplace_ratings: serializeValue(params.marketplaceRatings) as unknown[],
    chats: serializeValue(params.chats) as unknown[],
    chat_messages: chatMessages,
    course_groups: courseGroups,
    meeting_rooms: meetingRooms,
    notifications,
    activity_logs: resolvedActivityLogs,
  };

  const sha256 = await computeSha256Hex(JSON.stringify(data));

  return {
    schema_version: '1.0',
    app_name: 'Sila',
    app_version: APP_VERSION,
    backup_scope: 'platform',
    exported_at: new Date().toISOString(),
    owner_uid: params.uid,
    owner_email: params.email,
    summary: {
      profile: 1,
      users: params.users.length,
      children: childrenProfiles.length,
      listings: params.listings.length,
      subscriptions: params.subscriptions.length,
      verified_payments: verifiedPayments.length,
      enrollments: params.enrollments.length,
      chats: params.chats.length,
      messages: totalMessagesCount,
      course_groups: courseGroups.length,
      meeting_rooms: meetingRooms.length,
      reviews: params.reviews.length,
      marketplace_ratings: params.marketplaceRatings.length,
      notifications: notifications.length,
      activity_logs: resolvedActivityLogs.length,
    },
    integrity: {
      algorithm: 'SHA-256',
      sha256,
    },
    data,
  };
}

async function driveFetch(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }

  if (!res.ok) {
    let errDetail = `Google Drive HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) {
        errDetail = body.error.message;
      }
    } catch {
      // Ignore parse failure
    }
    throw new Error(errDetail);
  }

  return res;
}

export async function ensureSilaBackupFolder(
  accessToken: string
): Promise<{ id: string; name: string }> {
  const q = `name = '${SILA_BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&spaces=drive&fields=${encodeURIComponent(
    'files(id,name)'
  )}&pageSize=1`;
  const searchRes = await driveFetch(searchUrl, accessToken);
  const searchJson = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };

  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0];
  }

  const createRes = await driveFetch(`${DRIVE_FILES_API}?fields=id,name`, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: SILA_BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      description: 'Sila (صلة) protected backups for user rights and platform records.',
    }),
  });

  return (await createRes.json()) as { id: string; name: string };
}

export async function listDriveBackupFiles(
  accessToken: string
): Promise<DriveBackupFileInfo[]> {
  const folder = await ensureSilaBackupFolder(accessToken);
  const q = `'${folder.id}' in parents and trashed = false and mimeType = 'application/json'`;
  const listUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(
    q
  )}&orderBy=modifiedTime desc&pageSize=30&fields=${encodeURIComponent(
    'files(id,name,size,createdTime,modifiedTime,webViewLink,appProperties)'
  )}`;

  const res = await driveFetch(listUrl, accessToken);
  const json = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      size?: string | number;
      createdTime?: string;
      modifiedTime?: string;
      webViewLink?: string;
      appProperties?: Record<string, string>;
    }>;
  };

  return (json.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    size: Number(f.size || 0),
    createdTime: f.createdTime,
    modifiedTime: f.modifiedTime,
    webViewLink: sanitizeDriveWebUrl(f.webViewLink),
    appProperties: f.appProperties,
  }));
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  contentJson: string,
  boundary: string
): string {
  const delimiter = `--${boundary}`;
  const closeDelimiter = `--${boundary}--`;
  return [
    delimiter,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    delimiter,
    'Content-Type: application/json; charset=UTF-8',
    '',
    contentJson,
    closeDelimiter,
  ].join('\r\n');
}

export function buildDefaultBackupFilename(
  scope: SilaBackupScope,
  exportedAt?: string | Date
): string {
  return buildDatedBackupFilename(scope, exportedAt, 'json');
}

export async function uploadNewDriveBackup(
  accessToken: string,
  envelope: SilaBackupEnvelope,
  customFileName?: string
): Promise<DriveBackupFileInfo> {
  const folder = await ensureSilaBackupFolder(accessToken);
  const fileName = customFileName?.trim() || buildDefaultBackupFilename(envelope.backup_scope);
  const jsonContent = JSON.stringify(envelope, null, 2);
  const boundary = `sila_drive_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folder.id],
    description: `Sila (${envelope.backup_scope}) backup exported at ${envelope.exported_at}`,
    appProperties: {
      silaScope: envelope.backup_scope,
      silaUid: envelope.owner_uid.slice(0, 64),
      silaVersion: envelope.app_version.slice(0, 24),
      silaChecksum: envelope.integrity.sha256.slice(0, 64),
    },
  };

  const body = buildMultipartBody(metadata, jsonContent, boundary);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=${encodeURIComponent(
      'id,name,size,createdTime,modifiedTime,webViewLink,appProperties'
    )}`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary="${boundary}"`,
      },
      body,
    }
  );

  const file = (await res.json()) as {
    id: string;
    name: string;
    size?: string | number;
    createdTime?: string;
    modifiedTime?: string;
    webViewLink?: string;
    appProperties?: Record<string, string>;
  };

  await logUserActivity(
    envelope.owner_uid,
    'google_drive_backup',
    `Saved ${envelope.backup_scope} backup to Google Drive (${file.name})`,
    { scope: envelope.backup_scope, file_id: file.id }
  ).catch(() => {
    // Non-blocking audit log
  });

  return {
    id: file.id,
    name: file.name,
    size: Number(file.size || jsonContent.length),
    createdTime: file.createdTime,
    modifiedTime: file.modifiedTime,
    webViewLink: sanitizeDriveWebUrl(file.webViewLink),
    appProperties: file.appProperties,
  };
}

export async function overwriteDriveBackup(
  accessToken: string,
  fileId: string,
  envelope: SilaBackupEnvelope,
  fileName?: string
): Promise<DriveBackupFileInfo> {
  const jsonContent = JSON.stringify(envelope, null, 2);
  const boundary = `sila_drive_patch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const metadata: Record<string, unknown> = {
    mimeType: 'application/json',
    description: `Sila (${envelope.backup_scope}) backup updated at ${envelope.exported_at}`,
    appProperties: {
      silaScope: envelope.backup_scope,
      silaUid: envelope.owner_uid.slice(0, 64),
      silaVersion: envelope.app_version.slice(0, 24),
      silaChecksum: envelope.integrity.sha256.slice(0, 64),
    },
  };
  if (fileName?.trim()) {
    metadata.name = fileName.trim();
  }

  const body = buildMultipartBody(metadata, jsonContent, boundary);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=${encodeURIComponent(
      'id,name,size,createdTime,modifiedTime,webViewLink,appProperties'
    )}`,
    accessToken,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': `multipart/related; boundary="${boundary}"`,
      },
      body,
    }
  );

  const file = (await res.json()) as {
    id: string;
    name: string;
    size?: string | number;
    createdTime?: string;
    modifiedTime?: string;
    webViewLink?: string;
    appProperties?: Record<string, string>;
  };

  await logUserActivity(
    envelope.owner_uid,
    'google_drive_backup_updated',
    `Updated Google Drive backup file (${file.name})`,
    { scope: envelope.backup_scope, file_id: file.id }
  ).catch(() => {
    // Non-blocking audit log
  });

  return {
    id: file.id,
    name: file.name,
    size: Number(file.size || jsonContent.length),
    createdTime: file.createdTime,
    modifiedTime: file.modifiedTime,
    webViewLink: sanitizeDriveWebUrl(file.webViewLink),
    appProperties: file.appProperties,
  };
}

export async function downloadDriveBackupContent(
  accessToken: string,
  fileId: string
): Promise<SilaBackupEnvelope> {
  const res = await driveFetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  const parsed = (await res.json()) as Partial<SilaBackupEnvelope>;
  if (
    !parsed ||
    parsed.app_name !== 'Sila' ||
    !parsed.data ||
    !parsed.backup_scope ||
    !parsed.integrity
  ) {
    throw new Error('Invalid Sila backup file format.');
  }
  return parsed as SilaBackupEnvelope;
}

export async function deleteDriveBackupFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  await driveFetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}

export async function triggerLocalBackupDownload(
  envelope: SilaBackupEnvelope,
  customFileName?: string
): Promise<DownloadResult> {
  const json = JSON.stringify(envelope, null, 2);
  const fileName =
    customFileName?.trim() ||
    buildDefaultBackupFilename(envelope.backup_scope, envelope.exported_at);
  return downloadTextFile({
    content: json,
    fileName,
    mimeType: 'application/json;charset=utf-8',
  });
}

function sanitizeAttachmentsArray(raw: unknown): ProfileAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: ProfileAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const contentType = typeof obj.content_type === 'string' ? obj.content_type.trim() : '';
    if (url && name && contentType) {
      cleaned.push({ url, name, content_type: contentType });
    }
    if (cleaned.length >= 10) break;
  }
  return cleaned;
}

export function parseBackupEnvelopeFromJson(jsonText: string): SilaBackupEnvelope {
  let parsed: Partial<SilaBackupEnvelope>;
  try {
    parsed = JSON.parse(jsonText) as Partial<SilaBackupEnvelope>;
  } catch {
    throw new Error('Invalid JSON file. Please select a valid Sila (.json) backup file.');
  }
  if (
    !parsed ||
    parsed.app_name !== 'Sila' ||
    !parsed.data ||
    (parsed.backup_scope !== 'user' && parsed.backup_scope !== 'platform') ||
    !parsed.integrity
  ) {
    throw new Error('Invalid Sila backup file format.');
  }
  return parsed as SilaBackupEnvelope;
}

export interface RestoreBackupOptions {
  restoreProfile?: boolean;
  restoreChildren?: boolean;
  restoreListings?: boolean;
  restoreCourseGroups?: boolean;
  restorePlatformSettings?: boolean;
  allowEmailMatchMigration?: boolean;
}

export interface RestoreBackupResult {
  restoredProfile: boolean;
  restoredChildrenCount: number;
  restoredListingsCount: number;
  skippedExistingListingsCount: number;
  blockedByQuotaListingsCount: number;
  restoredCourseGroupsCount: number;
  restoredPlatformSettingsCount: number;
}

function normalizeListingSector(raw: unknown): ListingSector {
  return raw === 'vocational' || raw === 'soft_skills' ? raw : 'academic';
}

function normalizeListingType(raw: unknown): ListingType {
  return raw === 'request' ? 'request' : 'offer';
}

function normalizeSessionFormat(raw: unknown): SessionFormat {
  return raw === 'group' ? 'group' : '1_on_1';
}

function normalizePricingModel(raw: unknown): PricingModel {
  if (raw === 'monthly' || raw === 'full_course' || raw === 'negotiable') {
    return raw;
  }
  return 'per_session';
}

async function restoreOwnedListings(params: {
  uid: string;
  currentProfile: UserProfile;
  isSuperAdmin: boolean;
  subscriptionSettings: SubscriptionSettings;
  rawListings: Record<string, unknown>[];
}): Promise<{
  restoredCount: number;
  skippedExistingCount: number;
  blockedByQuotaCount: number;
}> {
  const { uid, currentProfile, isSuperAdmin, subscriptionSettings, rawListings } = params;
  if (!Array.isArray(rawListings) || rawListings.length === 0) {
    return { restoredCount: 0, skippedExistingCount: 0, blockedByQuotaCount: 0 };
  }

  // Fetch authoritative user profile for accurate quota/credit tracking
  const freshProfile = (await fetchPublicUserProfile(uid)) || currentProfile;
  let workingProfile: UserProfile = {
    ...freshProfile,
    full_name: freshProfile.full_name || currentProfile.full_name || 'Sila edu User',
  };

  // Query current listings owned by uid to prevent duplicates
  const existingSnap = await getDocs(
    query(collection(db, 'listings'), where('creator_id', '==', uid))
  );
  const existingFingerprints = new Set<string>();
  for (const docSnap of existingSnap.docs) {
    const d = docSnap.data();
    const fp = `${String(d.listing_type || 'offer')}__${String(d.sector || 'academic')}__${String(d.title || '').trim().toLowerCase()}`;
    existingFingerprints.add(fp);
  }

  let restoredCount = 0;
  let skippedExistingCount = 0;
  let blockedByQuotaCount = 0;

  for (const raw of rawListings) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.is_deleted === true || raw.status === 'moderated') {
      continue;
    }
    const backedUpExpiresAt = parseOptionalBackupDate(raw.expires_at);
    if (backedUpExpiresAt && backedUpExpiresAt.getTime() <= Date.now()) {
      continue;
    }
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const description = typeof raw.description === 'string' ? raw.description.trim() : '';
    if (Array.from(title).length < 2 || Array.from(description).length < 5) {
      continue;
    }

    const listingType = normalizeListingType(raw.listing_type);
    const sector = normalizeListingSector(raw.sector);
    const fp = `${listingType}__${sector}__${title.toLowerCase()}`;

    if (existingFingerprints.has(fp)) {
      skippedExistingCount += 1;
      continue;
    }

    const hasActiveCredit =
      (workingProfile.subscription_status === 'active' &&
        (workingProfile.subscription_plan === 'annual' ||
          workingProfile.listing_credits === undefined ||
          workingProfile.listing_credits >= 1)) ||
      (workingProfile.listing_credits !== undefined && workingProfile.listing_credits >= 1);

    const freeQuota = getUserFreeListingQuota(workingProfile, subscriptionSettings);
    const paidDuration = resolvePaidListingDuration(
      subscriptionSettings,
      workingProfile.subscription_plan
    );

    const isUnlimitedOrFree =
      listingType === 'request' ||
      isSuperAdmin ||
      !subscriptionSettings.subscriptions_enabled;

    let consumeCredit = false;
    let consumeFree = false;
    let listingTier: 'free' | 'monthly' | 'annual' | undefined;
    let durationDays: number | undefined;

    if (listingType === 'offer') {
      if (isUnlimitedOrFree) {
        listingTier = 'free';
      } else if (hasActiveCredit) {
        if (workingProfile.subscription_plan !== 'annual' && workingProfile.listing_credits !== undefined) {
          consumeCredit = true;
        }
        listingTier = paidDuration.tier;
        durationDays = paidDuration.durationDays;
      } else if (freeQuota.canUseFree) {
        consumeFree = true;
        listingTier = 'free';
      } else {
        blockedByQuotaCount += 1;
        continue;
      }
    }

    const scheduleDays = Array.isArray(raw.schedule_days)
      ? raw.schedule_days.map((d) => String(d).trim()).filter(Boolean).slice(0, 7)
      : [];
    const teachingLanguages = Array.isArray(raw.teaching_languages)
      ? raw.teaching_languages.map((l) => String(l).trim()).filter(Boolean).slice(0, 10)
      : [];

    const newListingId = await createListing({
      creator: workingProfile,
      listing_type: listingType,
      sector,
      title,
      description,
      session_format: normalizeSessionFormat(raw.session_format),
      pricing_model: normalizePricingModel(raw.pricing_model),
      price: Math.max(0, Math.min(1000000, Number(raw.price) || 0)),
      currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim() : 'EGP',
      max_capacity: Math.max(1, Math.min(500, Math.round(Number(raw.max_capacity) || 1))),
      schedule_days: scheduleDays.length > 0 ? scheduleDays : ['Flexible'],
      total_duration:
        typeof raw.total_duration === 'string' && raw.total_duration.trim()
          ? raw.total_duration.trim()
          : '8 Weeks',
      teaching_languages: teachingLanguages,
      payment_receiving_groups: normalizePaymentReceivingGroups(raw.payment_receiving_groups),
      consumeListingCredit: consumeCredit,
      consumeFreeListing: consumeFree,
      listing_tier: listingTier,
      duration_days: durationDays,
    });

    const ownerRestricted = evaluateAccountRestriction(workingProfile).restricted;
    // Preserve paused/closed status if backed up in that state or owner is restricted (creation rule requires active)
    if (ownerRestricted) {
      await updateListingStatus(newListingId, 'paused').catch(() => undefined);
    } else if (raw.status === 'paused' || raw.status === 'closed') {
      await updateListingStatus(newListingId, raw.status).catch(() => undefined);
    }

    existingFingerprints.add(fp);
    restoredCount += 1;

    // Keep in-memory quota synchronized for subsequent items in the same restore batch
    if (consumeCredit && workingProfile.listing_credits !== undefined) {
      const nextCredits = Math.max(0, workingProfile.listing_credits - 1);
      workingProfile = {
        ...workingProfile,
        listing_credits: nextCredits,
        subscription_status: nextCredits > 0 ? 'active' : 'none',
      };
    } else if (consumeFree) {
      workingProfile = {
        ...workingProfile,
        free_listings_used: (workingProfile.free_listings_used ?? 0) + 1,
      };
    }
  }

  return { restoredCount, skippedExistingCount, blockedByQuotaCount };
}

async function restoreOwnedCourseGroups(params: {
  uid: string;
  currentProfile: UserProfile;
  rawGroups: Record<string, unknown>[];
}): Promise<number> {
  const { uid, currentProfile, rawGroups } = params;
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) return 0;

  const existingSnap = await getDocs(
    query(collection(db, 'course_groups'), where('provider_id', '==', uid))
  );
  const existingTitles = new Set(
    existingSnap.docs.map((d) => String(d.data().title || '').trim().toLowerCase())
  );

  let restoredCount = 0;
  for (const raw of rawGroups) {
    if (!raw || typeof raw !== 'object') continue;
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (title.length < 2 || existingTitles.has(title.toLowerCase())) continue;

    const memberIds = Array.isArray(raw.member_ids)
      ? raw.member_ids.map(String).filter((id) => Boolean(id) && id !== uid)
      : [];
    const memberNames = Array.isArray(raw.member_names)
      ? raw.member_names.map(String)
      : [];
    const workingDays = Array.isArray(raw.working_days)
      ? raw.working_days.map(String).filter(Boolean).slice(0, 7)
      : [];
    const workingHours =
      typeof raw.working_hours === 'string' ? raw.working_hours.trim() : '';

    if (memberIds.length < 1 || workingDays.length < 1 || !workingHours) {
      continue;
    }

    const parsedNextSession =
      typeof raw.next_session_at === 'string' && raw.next_session_at
        ? new Date(raw.next_session_at)
        : null;

    await createCourseGroup({
      provider: currentProfile,
      title,
      member_ids: memberIds,
      member_names: memberNames,
      working_days: workingDays,
      working_hours: workingHours,
      next_session_at:
        parsedNextSession && !Number.isNaN(parsedNextSession.getTime())
          ? parsedNextSession
          : null,
      alerts_enabled: raw.alerts_enabled !== false,
      reminder_minutes_before: Number(raw.reminder_minutes_before ?? 30) || 30,
      notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    }).catch(() => undefined);

    existingTitles.add(title.toLowerCase());
    restoredCount += 1;
  }

  return restoredCount;
}

export async function restoreUserAccountFromBackup(params: {
  uid: string;
  currentEmail?: string;
  currentProfile?: UserProfile | null;
  isSuperAdmin?: boolean;
  subscriptionSettings?: SubscriptionSettings;
  envelope: SilaBackupEnvelope;
  options?: RestoreBackupOptions;
}): Promise<RestoreBackupResult> {
  const {
    uid,
    currentEmail = '',
    currentProfile = null,
    isSuperAdmin = false,
    subscriptionSettings = DEFAULT_SUBSCRIPTION_SETTINGS,
    envelope,
    options = {},
  } = params;

  const {
    restoreProfile = true,
    restoreChildren = true,
    restoreListings = true,
    restoreCourseGroups = true,
    allowEmailMatchMigration = true,
  } = options;

  if (envelope.backup_scope !== 'user') {
    throw new Error('Only user-scope backups can be restored with user account restore.');
  }

  const emailMatches =
    allowEmailMatchMigration &&
    Boolean(currentEmail.trim()) &&
    Boolean(envelope.owner_email?.trim()) &&
    envelope.owner_email.trim().toLowerCase() === currentEmail.trim().toLowerCase();

  if (envelope.owner_uid !== uid && !emailMatches) {
    throw new Error('This backup belongs to a different user account and cannot be restored here.');
  }

  const verification = await verifyBackupIntegrity(envelope);
  if (!verification.valid) {
    throw new Error('Backup integrity verification (SHA-256) failed. Restore aborted.');
  }

  const userData = envelope.data as SilaUserBackupData;
  let restoredProfile = false;

  if (restoreProfile && userData.account_profile && typeof userData.account_profile === 'object') {
    const p = userData.account_profile;
    const updates: Parameters<typeof updateUserProfileFields>[1] = {};

    if (typeof p.full_name === 'string' && p.full_name.trim().length >= 2) {
      updates.full_name = p.full_name.trim();
    }
    if (typeof p.avatar_url === 'string') {
      updates.avatar_url = p.avatar_url.trim();
    }
    if (typeof p.country === 'string' && p.country.trim().length >= 2) {
      updates.country = p.country.trim();
    }
    if (typeof p.city === 'string' && p.city.trim().length >= 2) {
      updates.city = p.city.trim();
    }
    if (typeof p.timezone === 'string' && p.timezone.trim().length >= 2) {
      updates.timezone = p.timezone.trim();
    }
    if (typeof p.bio === 'string') {
      updates.bio = p.bio;
    }
    if (p.gender === 'male' || p.gender === 'female' || p.gender === 'prefer_not_to_say') {
      updates.gender = p.gender as UserGender;
    }
    if (typeof p.experiences === 'string') {
      updates.experiences = p.experiences;
    }
    if (typeof p.certificates === 'string') {
      updates.certificates = p.certificates;
    }
    const certAtt = sanitizeAttachmentsArray(p.certificates_attachments);
    if (certAtt) {
      updates.certificates_attachments = certAtt;
    }
    if (typeof p.academy_licenses === 'string') {
      updates.academy_licenses = p.academy_licenses;
    }
    const licAtt = sanitizeAttachmentsArray(p.academy_licenses_attachments);
    if (licAtt) {
      updates.academy_licenses_attachments = licAtt;
    }
    const introVid = sanitizeAttachmentsArray(p.intro_video ? [p.intro_video] : undefined);
    if (introVid && introVid[0]) {
      updates.intro_video = introVid[0];
    }
    let restoredPaymentInfo: string | undefined;
    if (typeof p.payment_info === 'string') {
      restoredPaymentInfo = p.payment_info;
    }
    if (Array.isArray(p.working_days)) {
      updates.working_days = p.working_days.map(String).slice(0, 7);
    }
    if (typeof p.working_hours === 'string') {
      updates.working_hours = p.working_hours;
    }
    if (Array.isArray(p.academy_branches)) {
      updates.academy_branches = p.academy_branches.map(String).slice(0, 10);
    }
    if (Array.isArray(p.academy_staff)) {
      updates.academy_staff = p.academy_staff.map(String).slice(0, 20);
    }

    if (Object.keys(updates).length > 0) {
      await updateUserProfileFields(uid, updates);
      restoredProfile = true;
    }
    if (restoredPaymentInfo !== undefined) {
      await saveUserPaymentInfo(uid, restoredPaymentInfo);
      restoredProfile = true;
    }
  }

  let restoredChildrenCount = 0;
  if (
    restoreChildren &&
    Array.isArray(userData.children_profiles) &&
    userData.children_profiles.length > 0
  ) {
    const existingChildren: ChildProfile[] = await fetchUserChildren(uid);
    const existingKeys = new Set(
      existingChildren.map(
        (c) => `${c.full_name.trim().toLowerCase()}__${c.grade_level.trim().toLowerCase()}`
      )
    );

    for (const rawChild of userData.children_profiles) {
      const fullName = typeof rawChild.full_name === 'string' ? rawChild.full_name.trim() : '';
      const gradeLevel =
        typeof rawChild.grade_level === 'string' ? rawChild.grade_level.trim() : 'Grade 6';
      const age = Number(rawChild.age) || 10;
      const learningGoals =
        typeof rawChild.learning_goals === 'string' ? rawChild.learning_goals : '';
      if (fullName.length < 2) continue;
      const key = `${fullName.toLowerCase()}__${gradeLevel.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        await addChildProfile({
          parentId: uid,
          full_name: fullName,
          age,
          grade_level: gradeLevel || 'Grade 6',
          learning_goals: learningGoals,
        });
        existingKeys.add(key);
        restoredChildrenCount += 1;
      }
    }
  }

  const activeProfile = currentProfile || (await fetchPublicUserProfile(uid));
  let restoredListingsCount = 0;
  let skippedExistingListingsCount = 0;
  let blockedByQuotaListingsCount = 0;

  if (
    restoreListings &&
    activeProfile &&
    Array.isArray(userData.listings) &&
    userData.listings.length > 0
  ) {
    const res = await restoreOwnedListings({
      uid,
      currentProfile: activeProfile,
      isSuperAdmin,
      subscriptionSettings,
      rawListings: userData.listings,
    });
    restoredListingsCount = res.restoredCount;
    skippedExistingListingsCount = res.skippedExistingCount;
    blockedByQuotaListingsCount = res.blockedByQuotaCount;
  }

  let restoredCourseGroupsCount = 0;
  if (
    restoreCourseGroups &&
    activeProfile &&
    Array.isArray(userData.course_groups) &&
    userData.course_groups.length > 0
  ) {
    const ownedGroups = userData.course_groups.filter(
      (g) =>
        g &&
        typeof g === 'object' &&
        (g.provider_id === uid || g.provider_id === envelope.owner_uid)
    );
    restoredCourseGroupsCount = await restoreOwnedCourseGroups({
      uid,
      currentProfile: activeProfile,
      rawGroups: ownedGroups,
    });
  }

  await logUserActivity(
    uid,
    'google_drive_restore',
    `Restored profile (${restoredProfile}), ${restoredChildrenCount} children, ${restoredListingsCount} listings, ${restoredCourseGroupsCount} groups`,
    {
      restored_profile: restoredProfile,
      restored_children: restoredChildrenCount,
      restored_listings: restoredListingsCount,
      restored_groups: restoredCourseGroupsCount,
    }
  ).catch(() => {
    // Non-blocking audit log
  });

  return {
    restoredProfile,
    restoredChildrenCount,
    restoredListingsCount,
    skippedExistingListingsCount,
    blockedByQuotaListingsCount,
    restoredCourseGroupsCount,
    restoredPlatformSettingsCount: 0,
  };
}

export async function restorePlatformFromBackup(params: {
  adminUid: string;
  isSuperAdmin: boolean;
  currentProfile: UserProfile | null;
  subscriptionSettings: SubscriptionSettings;
  contactLinksConfig?: ContactLinksConfig;
  envelope: SilaBackupEnvelope;
  options?: RestoreBackupOptions;
}): Promise<RestoreBackupResult> {
  const {
    adminUid,
    isSuperAdmin,
    currentProfile,
    subscriptionSettings,
    contactLinksConfig,
    envelope,
    options = {},
  } = params;

  if (!isSuperAdmin) {
    throw new Error('Only Super Admin can restore platform-scope backups.');
  }
  if (envelope.backup_scope !== 'platform') {
    throw new Error('Selected backup is not a platform-scope backup.');
  }

  const verification = await verifyBackupIntegrity(envelope);
  if (!verification.valid) {
    throw new Error('Backup integrity verification (SHA-256) failed. Restore aborted.');
  }

  const platformData = envelope.data as SilaPlatformBackupData;
  let restoredPlatformSettingsCount = 0;

  if (options.restorePlatformSettings !== false) {
    if (platformData.subscription_settings) {
      await saveSubscriptionSettings(adminUid, platformData.subscription_settings);
      restoredPlatformSettingsCount += 1;
    }
    if (platformData.app_release_config) {
      await saveAppReleaseConfig(adminUid, platformData.app_release_config);
      restoredPlatformSettingsCount += 1;
    }
    if (platformData.contact_links_config && contactLinksConfig) {
      const c = platformData.contact_links_config;
      await saveContactLinksPatch(adminUid, contactLinksConfig, {
        facebook_url: c.facebook_url,
        instagram_url: c.instagram_url,
        x_url: c.x_url,
        youtube_url: c.youtube_url,
        tiktok_url: c.tiktok_url,
        linkedin_url: c.linkedin_url,
        telegram_url: c.telegram_url,
        whatsapp_url: c.whatsapp_url,
        support_email: c.support_email,
      });
      restoredPlatformSettingsCount += 1;
    }
    if (platformData.feature_flags_config) {
      await saveAllFeatureFlags(adminUid, platformData.feature_flags_config);
      restoredPlatformSettingsCount += 1;
    }
    if (platformData.remote_variables_config) {
      await saveRemoteVariablesPatch(
        adminUid,
        platformData.remote_variables_config,
        platformData.remote_variables_config
      );
      restoredPlatformSettingsCount += 1;
    }
  }

  const activeProfile = currentProfile || (await fetchPublicUserProfile(adminUid));
  let restoredListingsCount = 0;
  let skippedExistingListingsCount = 0;
  let blockedByQuotaListingsCount = 0;

  if (
    options.restoreListings !== false &&
    activeProfile &&
    Array.isArray(platformData.listings)
  ) {
    const ownedListings = (platformData.listings as Record<string, unknown>[]).filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        (item.creator_id === adminUid || item.creator_id === envelope.owner_uid)
    );
    const res = await restoreOwnedListings({
      uid: adminUid,
      currentProfile: activeProfile,
      isSuperAdmin: true,
      subscriptionSettings,
      rawListings: ownedListings,
    });
    restoredListingsCount = res.restoredCount;
    skippedExistingListingsCount = res.skippedExistingCount;
    blockedByQuotaListingsCount = res.blockedByQuotaCount;
  }

  await logUserActivity(
    adminUid,
    'platform_backup_restore',
    `Restored ${restoredPlatformSettingsCount} platform config doc(s) and ${restoredListingsCount} admin listing(s)`,
    {
      settings_count: restoredPlatformSettingsCount,
      listings_count: restoredListingsCount,
    }
  ).catch(() => undefined);

  return {
    restoredProfile: false,
    restoredChildrenCount: 0,
    restoredListingsCount,
    skippedExistingListingsCount,
    blockedByQuotaListingsCount,
    restoredCourseGroupsCount: 0,
    restoredPlatformSettingsCount,
  };
}

export interface AdminUserBackupReplayResult {
  preview: SingleUserBackupPreview;
  restoredProfile: boolean;
  restoredChildrenCount: number;
  restoredListingsCount: number;
  skippedExistingListingsCount: number;
  restoredCourseGroupsCount: number;
  skippedSharedRecordsCount: number;
  excludedForeignRecordsCount: number;
}

export async function adminReplayUserBackup(params: {
  adminUid: string;
  targetUid: string;
  envelope: SilaBackupEnvelope;
  reason: string;
  options?: {
    restoreProfile?: boolean;
    restoreChildren?: boolean;
    restoreListings?: boolean;
    restoreCourseGroups?: boolean;
    selectedChildKeys?: string[];
    selectedListingKeys?: string[];
    selectedGroupKeys?: string[];
  };
}): Promise<AdminUserBackupReplayResult> {
  const { adminUid, targetUid, envelope, reason, options = {} } = params;
  const reasonCheck = validateAdminActionReason(reason);
  if (!reasonCheck.valid) {
    throw new Error(reasonCheck.errorEn || 'Valid action reason is required.');
  }

  const verification = await verifyBackupIntegrity(envelope);
  if (!verification.valid) {
    throw new Error('فشل التحقق من سلامة النسخة الاحتياطية (SHA-256). / Backup SHA-256 integrity check failed.');
  }

  const preview = extractSingleUserBackupPreview(envelope, targetUid);
  if (!preview.valid) {
    throw new Error(preview.error || 'Invalid backup preview.');
  }

  const cleanUid = targetUid.trim();
  const restoreProfile = options.restoreProfile !== false;
  const restoreChildren = options.restoreChildren !== false;
  const restoreListings = options.restoreListings !== false;
  const restoreCourseGroups = options.restoreCourseGroups !== false;
  const selectedChildSet = options.selectedChildKeys ? new Set(options.selectedChildKeys) : null;
  const selectedListingSet = options.selectedListingKeys ? new Set(options.selectedListingKeys) : null;
  const selectedGroupSet = options.selectedGroupKeys ? new Set(options.selectedGroupKeys) : null;

  const existingProfile = await fetchPublicUserProfile(cleanUid);
  let restoredProfile = false;
  let resolvedName = existingProfile?.full_name || preview.profileName || 'Sila edu User';
  let resolvedRole = existingProfile?.role || 'instructor';
  let resolvedVerified = Boolean(existingProfile?.is_verified);

  // Extract raw profile object belonging strictly to cleanUid
  const rawData = (envelope.data || {}) as unknown as Record<string, unknown>;
  let rawProfileObj: Record<string, unknown> | null = null;
  if (preview.backupScope === 'user') {
    const p = rawData.account_profile as Record<string, unknown> | undefined;
    const pUid = p && typeof p.uid === 'string' ? p.uid.trim() : preview.envelopeOwnerUid;
    if (p && pUid === cleanUid) {
      rawProfileObj = p;
    }
  } else if (Array.isArray(rawData.users)) {
    const found = (rawData.users as Record<string, unknown>[]).find(
      (u) => u && typeof u === 'object' && String(u.uid || '').trim() === cleanUid
    );
    if (found) rawProfileObj = found;
  }

  if (restoreProfile && rawProfileObj && existingProfile) {
    const profilePatch: Record<string, unknown> = {
      updated_at: serverTimestamp(),
    };
    if (typeof rawProfileObj.full_name === 'string' && rawProfileObj.full_name.trim().length >= 2) {
      profilePatch.full_name = rawProfileObj.full_name.trim().slice(0, 480);
      resolvedName = String(profilePatch.full_name);
    }
    if (typeof rawProfileObj.avatar_url === 'string' && rawProfileObj.avatar_url.trim()) {
      profilePatch.avatar_url = rawProfileObj.avatar_url.trim().slice(0, 250000);
    }
    if (typeof rawProfileObj.country === 'string' && rawProfileObj.country.trim().length >= 2) {
      profilePatch.country = rawProfileObj.country.trim().slice(0, 320);
    }
    if (typeof rawProfileObj.city === 'string' && rawProfileObj.city.trim().length >= 2) {
      profilePatch.city = rawProfileObj.city.trim().slice(0, 320);
    }
    if (typeof rawProfileObj.timezone === 'string' && rawProfileObj.timezone.trim().length >= 2) {
      profilePatch.timezone = rawProfileObj.timezone.trim().slice(0, 320);
    }
    if (typeof rawProfileObj.bio === 'string') {
      profilePatch.bio = rawProfileObj.bio.slice(0, 12000);
    }
    if (
      rawProfileObj.gender === 'male' ||
      rawProfileObj.gender === 'female' ||
      rawProfileObj.gender === 'prefer_not_to_say'
    ) {
      profilePatch.gender = rawProfileObj.gender;
    }
    if (typeof rawProfileObj.experiences === 'string') {
      profilePatch.experiences = rawProfileObj.experiences.slice(0, 8000);
    }
    if (typeof rawProfileObj.certificates === 'string') {
      profilePatch.certificates = rawProfileObj.certificates.slice(0, 8000);
    }
    if (typeof rawProfileObj.academy_licenses === 'string') {
      profilePatch.academy_licenses = rawProfileObj.academy_licenses.slice(0, 8000);
    }
    let restoredAdminPaymentInfo: string | null = null;
    if (typeof rawProfileObj.payment_info === 'string') {
      restoredAdminPaymentInfo = rawProfileObj.payment_info.trim().slice(0, 6000);
    }
    if (Array.isArray(rawProfileObj.working_days)) {
      profilePatch.working_days = rawProfileObj.working_days.map(String).slice(0, 7);
    }
    if (typeof rawProfileObj.working_hours === 'string') {
      profilePatch.working_hours = rawProfileObj.working_hours.slice(0, 640);
    }
    if (Array.isArray(rawProfileObj.academy_branches)) {
      profilePatch.academy_branches = rawProfileObj.academy_branches.map(String).slice(0, 10);
    }
    if (Array.isArray(rawProfileObj.academy_staff)) {
      profilePatch.academy_staff = rawProfileObj.academy_staff.map(String).slice(0, 20);
    }
    const certAtt = sanitizeAttachmentsArray(rawProfileObj.certificates_attachments);
    if (certAtt) profilePatch.certificates_attachments = certAtt;
    const licAtt = sanitizeAttachmentsArray(rawProfileObj.academy_licenses_attachments);
    if (licAtt) profilePatch.academy_licenses_attachments = licAtt;

    if (Object.keys(profilePatch).length > 1) {
      await updateDoc(doc(db, 'users', cleanUid), profilePatch);
      restoredProfile = true;
    }
    if (restoredAdminPaymentInfo !== null) {
      await setDoc(doc(db, 'users', cleanUid, 'payment', 'info'), {
        uid: cleanUid,
        payment_info: restoredAdminPaymentInfo,
        updated_at: serverTimestamp(),
      });
      restoredProfile = true;
    }
  }

  let restoredChildrenCount = 0;
  if (restoreChildren && preview.childrenProfiles.length > 0) {
    const existingChildren = await fetchUserChildren(cleanUid).catch(() => [] as ChildProfile[]);
    const existingKeys = new Set(
      existingChildren.map(
        (c) => `${c.full_name.trim().toLowerCase()}__${c.grade_level.trim().toLowerCase()}`
      )
    );
    for (let idx = 0; idx < preview.childrenProfiles.length; idx += 1) {
      const rawChild = preview.childrenProfiles[idx];
      if (
        selectedChildSet &&
        !selectedChildSet.has(getBackupRecordSelectionKey('child', rawChild, idx))
      ) {
        continue;
      }
      const fullName = typeof rawChild.full_name === 'string' ? rawChild.full_name.trim() : '';
      const gradeLevel =
        typeof rawChild.grade_level === 'string' && rawChild.grade_level.trim()
          ? rawChild.grade_level.trim()
          : 'Grade 6';
      const age = Math.max(3, Math.min(25, Number(rawChild.age) || 10));
      const learningGoals =
        typeof rawChild.learning_goals === 'string' ? rawChild.learning_goals.trim().slice(0, 2000) : '';
      if (fullName.length < 2) continue;
      const key = `${fullName.toLowerCase()}__${gradeLevel.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        const childId = generateDocId('chd');
        await setDoc(doc(db, 'users', cleanUid, 'children', childId), {
          parent_id: cleanUid,
          full_name: fullName.slice(0, 400),
          age,
          grade_level: gradeLevel.slice(0, 320),
          learning_goals: learningGoals,
          created_at: serverTimestamp(),
        });
        existingKeys.add(key);
        restoredChildrenCount += 1;
      }
    }
  }

  let restoredListingsCount = 0;
  let skippedExistingListingsCount = 0;
  if (restoreListings && preview.ownedListings.length > 0) {
    const existingSnap = await getDocs(
      query(collection(db, 'listings'), where('creator_id', '==', cleanUid))
    );
    const existingFingerprints = new Set(
      existingSnap.docs.map((d) => {
        const data = d.data();
        return `${String(data.listing_type || 'offer')}__${String(data.sector || 'academic')}__${String(data.title || '').trim().toLowerCase()}`;
      })
    );

    for (let idx = 0; idx < preview.ownedListings.length; idx += 1) {
      const raw = preview.ownedListings[idx];
      if (
        selectedListingSet &&
        !selectedListingSet.has(getBackupRecordSelectionKey('listing', raw, idx))
      ) {
        continue;
      }
      if (raw.is_deleted === true) continue;
      const title = typeof raw.title === 'string' ? raw.title.trim() : '';
      const description = typeof raw.description === 'string' ? raw.description.trim() : '';
      if (Array.from(title).length < 2 || Array.from(description).length < 5) continue;

      const listingType = normalizeListingType(raw.listing_type);
      const sector = normalizeListingSector(raw.sector);
      const fp = `${listingType}__${sector}__${title.toLowerCase()}`;
      if (existingFingerprints.has(fp)) {
        skippedExistingListingsCount += 1;
        continue;
      }

      const backedUpExpiresAt = parseOptionalBackupDate(raw.expires_at);
      const safeListingStatus = resolveSafeListingRecovery(
        {
          status: normalizeBackupListingStatus(raw.status),
          pre_delete_status:
            raw.pre_delete_status === 'active' ||
            raw.pre_delete_status === 'paused' ||
            raw.pre_delete_status === 'closed' ||
            raw.pre_delete_status === 'moderated'
              ? raw.pre_delete_status
              : undefined,
          expires_at: backedUpExpiresAt,
        },
        existingProfile
      );

      const scheduleDays = Array.isArray(raw.schedule_days)
        ? raw.schedule_days.map((d) => String(d).trim()).filter(Boolean).slice(0, 7)
        : [];
      const teachingLanguages = Array.isArray(raw.teaching_languages)
        ? raw.teaching_languages.map((l) => String(l).trim()).filter(Boolean).slice(0, 10)
        : [];

      const newId = generateDocId('lst');
      const payload: Record<string, unknown> = {
        creator_id: cleanUid,
        creator_name: resolvedName.length >= 2 ? resolvedName.slice(0, 480) : 'Sila edu User',
        creator_role: resolvedRole,
        creator_verified: resolvedVerified,
        listing_type: listingType,
        sector,
        title: title.slice(0, 8000),
        description: description.slice(0, 60000),
        session_format: normalizeSessionFormat(raw.session_format),
        pricing_model: normalizePricingModel(raw.pricing_model),
        price: Math.max(0, Math.min(1000000, Number(raw.price) || 0)),
        currency:
          typeof raw.currency === 'string' && raw.currency.trim()
            ? raw.currency.trim().slice(0, 48)
            : 'EGP',
        current_participants: 0,
        max_capacity: Math.max(1, Math.min(500, Math.round(Number(raw.max_capacity) || 1))),
        schedule_days: scheduleDays.length > 0 ? scheduleDays : ['Flexible'],
        total_duration:
          typeof raw.total_duration === 'string' && raw.total_duration.trim()
            ? raw.total_duration.trim().slice(0, 320)
            : '8 Weeks',
        teaching_languages: teachingLanguages,
        status: safeListingStatus.restoredStatus,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (raw.listing_tier === 'free' || raw.listing_tier === 'monthly' || raw.listing_tier === 'annual') {
        payload.listing_tier = raw.listing_tier;
      }
      if (raw.duration_days !== undefined && Number(raw.duration_days) > 0) {
        payload.duration_days = Math.max(1, Math.min(3650, Math.round(Number(raw.duration_days))));
      }
      if (backedUpExpiresAt) {
        payload.expires_at = Timestamp.fromDate(backedUpExpiresAt);
      }

      await setDoc(doc(db, 'listings', newId), payload);
      existingFingerprints.add(fp);
      restoredListingsCount += 1;
    }
  }

  let restoredCourseGroupsCount = 0;
  if (restoreCourseGroups && preview.ownedCourseGroups.length > 0) {
    const existingSnap = await getDocs(
      query(collection(db, 'course_groups'), where('provider_id', '==', cleanUid))
    );
    const existingTitles = new Set(
      existingSnap.docs.map((d) => String(d.data().title || '').trim().toLowerCase())
    );

    for (let idx = 0; idx < preview.ownedCourseGroups.length; idx += 1) {
      const raw = preview.ownedCourseGroups[idx];
      if (
        selectedGroupSet &&
        !selectedGroupSet.has(getBackupRecordSelectionKey('course_group', raw, idx))
      ) {
        continue;
      }
      if (raw.is_deleted === true) continue;
      const title = typeof raw.title === 'string' ? raw.title.trim() : '';
      if (title.length < 2 || existingTitles.has(title.toLowerCase())) continue;

      const memberIds = Array.isArray(raw.member_ids)
        ? raw.member_ids.map(String).filter((id) => Boolean(id) && id !== cleanUid)
        : [];
      const memberNames = Array.isArray(raw.member_names)
        ? raw.member_names.map((n) => String(n || 'Student').slice(0, 480))
        : [];
      const workingDays = Array.isArray(raw.working_days)
        ? raw.working_days.map(String).filter(Boolean).slice(0, 7)
        : [];
      const workingHours =
        typeof raw.working_hours === 'string' ? raw.working_hours.trim().slice(0, 640) : '';

      if (memberIds.length < 1 || memberNames.length !== memberIds.length || workingDays.length < 1 || !workingHours) {
        continue;
      }

      const grpId = generateDocId('grp');
      const grpPayload: Record<string, unknown> = {
        provider_id: cleanUid,
        provider_name: resolvedName.length >= 2 ? resolvedName.slice(0, 480) : 'Sila edu Provider',
        title: title.slice(0, 640),
        member_ids: memberIds,
        member_names: memberNames,
        working_days: workingDays,
        working_hours: workingHours,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (typeof raw.notes === 'string' && raw.notes.trim()) {
        grpPayload.notes = raw.notes.trim().slice(0, 12000);
      }

      await setDoc(doc(db, 'course_groups', grpId), grpPayload);
      existingTitles.add(title.toLowerCase());
      restoredCourseGroupsCount += 1;
    }
  }

  await writeAdminAuditLog({
    adminUid,
    actionType: 'user_backup_restore',
    targetUserId: cleanUid,
    targetCollection: 'users',
    targetDocId: cleanUid,
    reason: reasonCheck.cleanReason,
    summary: `Replayed scoped backup for ${cleanUid} (${preview.backupScope}): profile=${restoredProfile}, children=${restoredChildrenCount}, listings=${restoredListingsCount}, groups=${restoredCourseGroupsCount}; skippedShared=${preview.skippedSharedRecordsCount}, excludedForeign=${preview.excludedForeignRecordsCount}`,
    sharedPartyPreserved: true,
    beforeSnapshot: {
      scope: preview.backupScope,
      skippedSharedRecordsCount: preview.skippedSharedRecordsCount,
      excludedForeignRecordsCount: preview.excludedForeignRecordsCount,
    },
    afterSnapshot: {
      restoredProfile,
      restoredChildrenCount,
      restoredListingsCount,
      restoredCourseGroupsCount,
      ownedSubscriptionsInspected: preview.ownedSubscriptions.length,
    },
  });

  return {
    preview,
    restoredProfile,
    restoredChildrenCount,
    restoredListingsCount,
    skippedExistingListingsCount,
    restoredCourseGroupsCount,
    skippedSharedRecordsCount: preview.skippedSharedRecordsCount,
    excludedForeignRecordsCount: preview.excludedForeignRecordsCount,
  };
}

