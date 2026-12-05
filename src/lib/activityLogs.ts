import { getTranslation } from '../i18n/translations';
import { ActivityLog, UserProfile } from '../types/sila';
import { normalizeAppLanguage } from './languages';
import { formatDateOnly, formatDateTime, isValidDate } from './utils';

export type ActivityCategory =
  | 'account'
  | 'listings'
  | 'classroom'
  | 'subscriptions'
  | 'admin'
  | 'backups'
  | 'other';

export type ActivityTone = 'teal' | 'sky' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';

export type ActivityDateRange = 'all' | 'today' | '7d' | '30d';

export interface ActivityLogDescriptor {
  category: ActivityCategory;
  tone: ActivityTone;
  labelAr: string;
  labelEn: string;
}

export interface EnrichedActivityLog {
  log: ActivityLog;
  descriptor: ActivityLogDescriptor;
  actorName: string;
  actorUsername?: string;
  actorRole?: string;
  createdMs: number;
  metadataEntries: Array<[string, string]>;
}

export interface ActivityLogFilters {
  search?: string;
  category?: ActivityCategory | 'all';
  actionType?: string;
  userId?: string;
  dateRange?: ActivityDateRange;
  nowMs?: number;
}

export interface ActivityLogStats {
  total: number;
  todayCount: number;
  last7DaysCount: number;
  uniqueUsersCount: number;
  categoryCounts: Record<ActivityCategory, number>;
  topCategory: ActivityCategory | null;
}

export interface ActivityTimelineGroup {
  key: string;
  label: string;
  items: EnrichedActivityLog[];
}

export const ALL_ACTIVITY_CATEGORIES: ActivityCategory[] = [
  'account',
  'listings',
  'classroom',
  'subscriptions',
  'admin',
  'backups',
  'other',
];

const ACTION_DESCRIPTORS: Record<string, ActivityLogDescriptor> = {
  // Account & Security
  disclaimer_accepted: {
    category: 'account',
    tone: 'emerald',
    labelAr: 'تفعيل الحساب والموافقة على السياسات',
    labelEn: 'Profile Activated & Policies Accepted',
  },
  profile_updated: {
    category: 'account',
    tone: 'sky',
    labelAr: 'تحديث بيانات الملف الشخصي',
    labelEn: 'Profile Updated',
  },
  role_switched: {
    category: 'account',
    tone: 'indigo',
    labelAr: 'تبديل الدور في المنصة',
    labelEn: 'Role Switched',
  },
  credentials_updated: {
    category: 'account',
    tone: 'teal',
    labelAr: 'تحديث اسم المستخدم ورمز الاسترداد',
    labelEn: 'Credentials & Recovery Code Saved',
  },
  recovery_code_updated: {
    category: 'account',
    tone: 'amber',
    labelAr: 'تحديث رمز الاسترداد الشخصي',
    labelEn: 'Recovery Code Updated',
  },
  password_updated: {
    category: 'account',
    tone: 'amber',
    labelAr: 'تغيير كلمة مرور الحساب',
    labelEn: 'Password Changed',
  },

  // Listings & Marketplace
  listing_created: {
    category: 'listings',
    tone: 'teal',
    labelAr: 'نشر إعلان جديد',
    labelEn: 'Listing Published',
  },
  listing_updated: {
    category: 'listings',
    tone: 'sky',
    labelAr: 'تعديل بيانات إعلان',
    labelEn: 'Listing Updated',
  },
  listing_renewed: {
    category: 'listings',
    tone: 'emerald',
    labelAr: 'تجديد صلاحية إعلان',
    labelEn: 'Listing Renewed',
  },
  listing_comment_added: {
    category: 'listings',
    tone: 'sky',
    labelAr: 'إضافة تعليق على إعلان',
    labelEn: 'Listing Comment Added',
  },
  marketplace_rating_submitted: {
    category: 'listings',
    tone: 'amber',
    labelAr: 'إرسال تقييم في الدليل',
    labelEn: 'Marketplace Rating Submitted',
  },

  // Classroom & Communication
  chat_started: {
    category: 'classroom',
    tone: 'sky',
    labelAr: 'بدء محادثة تفاوض',
    labelEn: 'Negotiation Chat Started',
  },
  receipt_uploaded: {
    category: 'classroom',
    tone: 'indigo',
    labelAr: 'رفع إيصال تسجيل حصة',
    labelEn: 'Enrollment Receipt Uploaded',
  },
  enrollment_approved: {
    category: 'classroom',
    tone: 'emerald',
    labelAr: 'اعتماد تسجيل طالب في فصل',
    labelEn: 'Enrollment Approved',
  },
  review_submitted: {
    category: 'classroom',
    tone: 'amber',
    labelAr: 'إرسال مراجعة موثقة للفصل',
    labelEn: 'Verified Review Submitted',
  },
  course_group_created: {
    category: 'classroom',
    tone: 'teal',
    labelAr: 'إنشاء مجموعة دراسية',
    labelEn: 'Course Group Created',
  },
  meeting_room_created: {
    category: 'classroom',
    tone: 'indigo',
    labelAr: 'إنشاء غرفة اجتماع مشفرة',
    labelEn: 'Protected Meeting Room Created',
  },

  // Subscriptions & Payments
  subscription_submitted: {
    category: 'subscriptions',
    tone: 'amber',
    labelAr: 'تقديم طلب اشتراك',
    labelEn: 'Subscription Request Submitted',
  },
  subscription_smart_activated: {
    category: 'subscriptions',
    tone: 'emerald',
    labelAr: 'تفعيل اشتراك ذكي فوري',
    labelEn: 'Smart Subscription Activated',
  },
  subscription_approved: {
    category: 'subscriptions',
    tone: 'emerald',
    labelAr: 'اعتماد اشتراك مشترك',
    labelEn: 'Subscription Approved',
  },
  subscription_expired: {
    category: 'subscriptions',
    tone: 'rose',
    labelAr: 'انتهاء صلاحية اشتراك',
    labelEn: 'Subscription Expired',
  },

  // Backups & Restore
  google_drive_backup: {
    category: 'backups',
    tone: 'teal',
    labelAr: 'نسخ احتياطي إلى Google Drive',
    labelEn: 'Google Drive Backup Created',
  },
  google_drive_backup_updated: {
    category: 'backups',
    tone: 'sky',
    labelAr: 'تحديث نسخة Google Drive',
    labelEn: 'Google Drive Backup Updated',
  },
  google_drive_restore: {
    category: 'backups',
    tone: 'indigo',
    labelAr: 'استعادة بيانات من Google Drive',
    labelEn: 'Data Restored from Drive',
  },
  platform_backup_restore: {
    category: 'backups',
    tone: 'amber',
    labelAr: 'استعادة نسخة احتياطية للمنصة',
    labelEn: 'Platform Backup Restored',
  },

  // Admin & Platform Configuration
  super_admin_activated: {
    category: 'admin',
    tone: 'indigo',
    labelAr: 'تفعيل حساب الإدارة العليا',
    labelEn: 'Super Admin Activated',
  },
  account_moderated: {
    category: 'admin',
    tone: 'rose',
    labelAr: 'إجراء إشرافي على حساب',
    labelEn: 'Account Status Moderated',
  },
  user_permissions_updated: {
    category: 'admin',
    tone: 'amber',
    labelAr: 'تعديل صلاحيات أو باقة مستخدم',
    labelEn: 'User Role or Plan Updated',
  },
  subscriber_profile_updated: {
    category: 'admin',
    tone: 'sky',
    labelAr: 'تحديث ملف مشترك من الإدارة',
    labelEn: 'Subscriber Profile Updated',
  },
  admin_targeted_notification_sent: {
    category: 'admin',
    tone: 'indigo',
    labelAr: 'إرسال إشعار إداري موجّه',
    labelEn: 'Admin Notice Dispatched',
  },
  subscription_settings_updated: {
    category: 'admin',
    tone: 'amber',
    labelAr: 'تحديث إعدادات الاشتراكات',
    labelEn: 'Subscription Settings Updated',
  },
  subscription_setting_updated: {
    category: 'admin',
    tone: 'amber',
    labelAr: 'تعديل إعداد اشتراك',
    labelEn: 'Subscription Setting Patched',
  },
  app_release_published: {
    category: 'admin',
    tone: 'teal',
    labelAr: 'نشر إصدار جديد للتطبيق',
    labelEn: 'App Release Published',
  },
  app_release_setting_updated: {
    category: 'admin',
    tone: 'sky',
    labelAr: 'تحديث إعدادات الإصدار',
    labelEn: 'Release Setting Updated',
  },
  contact_links_updated: {
    category: 'admin',
    tone: 'sky',
    labelAr: 'تحديث روابط التواصل والدعم',
    labelEn: 'Contact Links Updated',
  },
  feature_flag_updated: {
    category: 'admin',
    tone: 'indigo',
    labelAr: 'تعديل ميزة منصة',
    labelEn: 'Feature Flag Updated',
  },
  feature_flags_restored: {
    category: 'admin',
    tone: 'indigo',
    labelAr: 'حفظ إعدادات الميزات الكاملة',
    labelEn: 'Feature Flags Saved',
  },
  remote_variables_updated: {
    category: 'admin',
    tone: 'indigo',
    labelAr: 'تحديث المتغيرات والحدود عن بُعد',
    labelEn: 'Remote Variables Updated',
  },
  soft_delete_defaults_updated: {
    category: 'admin',
    tone: 'amber',
    labelAr: 'تحديث إعدادات الحذف الناعم الافتراضية',
    labelEn: 'Soft-Delete Defaults Updated',
  },
};

export function describeActivityAction(actionType: string): ActivityLogDescriptor {
  const key = String(actionType || '').trim();
  const known = ACTION_DESCRIPTORS[key];
  if (known) return known;

  const lower = key.toLowerCase();
  if (lower.includes('backup') || lower.includes('restore') || lower.includes('drive')) {
    return {
      category: 'backups',
      tone: 'indigo',
      labelAr: key || 'عملية نسخ احتياطي',
      labelEn: formatFallbackActionLabel(key),
    };
  }
  if (lower.includes('listing') || lower.includes('rating') || lower.includes('comment')) {
    return {
      category: 'listings',
      tone: 'teal',
      labelAr: key || 'نشاط إعلان',
      labelEn: formatFallbackActionLabel(key),
    };
  }
  if (lower.includes('subscription') || lower.includes('payment')) {
    return {
      category: 'subscriptions',
      tone: 'amber',
      labelAr: key || 'نشاط اشتراك',
      labelEn: formatFallbackActionLabel(key),
    };
  }
  if (
    lower.includes('class') ||
    lower.includes('enrollment') ||
    lower.includes('chat') ||
    lower.includes('group') ||
    lower.includes('meeting') ||
    lower.includes('review')
  ) {
    return {
      category: 'classroom',
      tone: 'sky',
      labelAr: key || 'نشاط فصل ومحادثة',
      labelEn: formatFallbackActionLabel(key),
    };
  }
  if (
    lower.includes('admin') ||
    lower.includes('moderated') ||
    lower.includes('permission') ||
    lower.includes('flag') ||
    lower.includes('release') ||
    lower.includes('remote') ||
    lower.includes('soft_delete')
  ) {
    return {
      category: 'admin',
      tone: 'indigo',
      labelAr: key || 'إجراء إداري',
      labelEn: formatFallbackActionLabel(key),
    };
  }
  if (
    lower.includes('profile') ||
    lower.includes('password') ||
    lower.includes('role') ||
    lower.includes('credential') ||
    lower.includes('recovery') ||
    lower.includes('disclaimer')
  ) {
    return {
      category: 'account',
      tone: 'sky',
      labelAr: key || 'نشاط حساب',
      labelEn: formatFallbackActionLabel(key),
    };
  }

  return {
    category: 'other',
    tone: 'slate',
    labelAr: key || 'نشاط عام',
    labelEn: formatFallbackActionLabel(key) || 'Activity Event',
  };
}

function formatFallbackActionLabel(raw: string): string {
  const clean = raw.trim();
  if (!clean) return 'Activity Event';
  return clean
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getActivityCategoryLabel(category: ActivityCategory, lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  switch (category) {
    case 'account':
      return getTranslation(safeLang, 'activityCatAccount');
    case 'listings':
      return getTranslation(safeLang, 'activityCatListings');
    case 'classroom':
      return getTranslation(safeLang, 'activityCatClasses');
    case 'subscriptions':
      return getTranslation(safeLang, 'activityCatSubscriptions');
    case 'admin':
      return getTranslation(safeLang, 'activityCatAdmin');
    case 'backups':
      return getTranslation(safeLang, 'activityCatBackups');
    default:
      return getTranslation(safeLang, 'activityCatOther');
  }
}

export function formatMetadataEntries(
  metadata?: Record<string, string | number | boolean>
): Array<[string, string]> {
  if (!metadata || typeof metadata !== 'object') return [];
  return Object.entries(metadata)
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    .map(([key, value]) => [key, typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value)]);
}

export function enrichActivityLogs(
  logs: ActivityLog[],
  usersById?: Map<string, Pick<UserProfile, 'uid' | 'full_name' | 'username' | 'role'>>
): EnrichedActivityLog[] {
  const enriched = logs.map((log) => {
    const actor = usersById?.get(log.user_id);
    const createdMs = isValidDate(log.created_at) ? log.created_at.getTime() : 0;
    return {
      log,
      descriptor: describeActivityAction(log.action_type),
      actorName: actor?.full_name || log.user_id || 'Unknown',
      actorUsername: actor?.username,
      actorRole: actor?.role,
      createdMs,
      metadataEntries: formatMetadataEntries(log.metadata),
    };
  });
  enriched.sort((a, b) => b.createdMs - a.createdMs);
  return enriched;
}

export function mergeActivityLogLists(primary: ActivityLog[], older: ActivityLog[]): ActivityLog[] {
  const byId = new Map<string, ActivityLog>();
  for (const item of older) {
    byId.set(item.id, item);
  }
  for (const item of primary) {
    byId.set(item.id, item);
  }
  const merged = Array.from(byId.values());
  merged.sort((a, b) => {
    const aMs = isValidDate(a.created_at) ? a.created_at.getTime() : 0;
    const bMs = isValidDate(b.created_at) ? b.created_at.getTime() : 0;
    return bMs - aMs;
  });
  return merged;
}

export function filterActivityLogs(
  items: EnrichedActivityLog[],
  filters: ActivityLogFilters
): EnrichedActivityLog[] {
  const nowMs = Number.isFinite(filters.nowMs) ? Number(filters.nowMs) : Date.now();
  const q = (filters.search || '').trim().toLowerCase();
  const category = filters.category || 'all';
  const actionType = (filters.actionType || 'all').trim();
  const userId = (filters.userId || 'all').trim();
  const dateRange = filters.dateRange || 'all';

  let minMs = 0;
  if (dateRange === 'today') {
    const d = new Date(nowMs);
    minMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  } else if (dateRange === '7d') {
    minMs = nowMs - 7 * 86_400_000;
  } else if (dateRange === '30d') {
    minMs = nowMs - 30 * 86_400_000;
  }

  return items.filter((item) => {
    if (category !== 'all' && item.descriptor.category !== category) return false;
    if (actionType !== 'all' && item.log.action_type !== actionType) return false;
    if (userId !== 'all' && item.log.user_id !== userId) return false;
    if (minMs > 0 && item.createdMs < minMs) return false;

    if (q) {
      const metaText = item.metadataEntries
        .map(([k, v]) => `${k} ${v}`)
        .join(' ')
        .toLowerCase();
      const haystack = [
        item.log.action_type,
        item.log.summary,
        item.log.user_id,
        item.log.id,
        item.descriptor.labelAr,
        item.descriptor.labelEn,
        item.actorName,
        item.actorUsername ? `@${item.actorUsername}` : '',
        metaText,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function computeActivityLogStats(
  items: EnrichedActivityLog[],
  nowMs: number = Date.now()
): ActivityLogStats {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const d = new Date(safeNow);
  const startOfTodayMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const last7DaysMs = safeNow - 7 * 86_400_000;

  const categoryCounts: Record<ActivityCategory, number> = {
    account: 0,
    listings: 0,
    classroom: 0,
    subscriptions: 0,
    admin: 0,
    backups: 0,
    other: 0,
  };

  let todayCount = 0;
  let last7DaysCount = 0;
  const userIds = new Set<string>();

  for (const item of items) {
    categoryCounts[item.descriptor.category] += 1;
    if (item.createdMs >= startOfTodayMs) todayCount += 1;
    if (item.createdMs >= last7DaysMs) last7DaysCount += 1;
    if (item.log.user_id) userIds.add(item.log.user_id);
  }

  let topCategory: ActivityCategory | null = null;
  let topCount = 0;
  for (const cat of ALL_ACTIVITY_CATEGORIES) {
    if (categoryCounts[cat] > topCount) {
      topCount = categoryCounts[cat];
      topCategory = cat;
    }
  }

  return {
    total: items.length,
    todayCount,
    last7DaysCount,
    uniqueUsersCount: userIds.size,
    categoryCounts,
    topCategory,
  };
}

function toDayKey(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'unknown';
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function groupActivityLogsByDay(
  items: EnrichedActivityLog[],
  lang: string,
  nowMs: number = Date.now()
): ActivityTimelineGroup[] {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const todayKey = toDayKey(safeNow);
  const yesterdayKey = toDayKey(safeNow - 86_400_000);
  const groupsMap = new Map<string, ActivityTimelineGroup>();

  const safeLang = normalizeAppLanguage(lang, 'en');
  for (const item of items) {
    const key = toDayKey(item.createdMs);
    let group = groupsMap.get(key);
    if (!group) {
      let label: string;
      if (key === todayKey) {
        label = getTranslation(safeLang, 'dateGroupToday');
      } else if (key === yesterdayKey) {
        label = getTranslation(safeLang, 'dateGroupYesterday');
      } else if (key === 'unknown') {
        label = getTranslation(safeLang, 'dateGroupUnknown');
      } else {
        label = formatDateOnly(item.log.created_at, lang);
      }
      group = { key, label, items: [] };
      groupsMap.set(key, group);
    }
    group.items.push(item);
  }

  return Array.from(groupsMap.values());
}

function escapeCsvCell(raw: string): string {
  let str = String(raw ?? '');
  // Guard spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function getActivityActionLabel(
  descriptor: Pick<ActivityLogDescriptor, 'labelAr' | 'labelEn'>,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  return safeLang === 'ar' ? descriptor.labelAr : descriptor.labelEn;
}

export function buildActivityLogsCsv(items: EnrichedActivityLog[], lang: string): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  const headers = [
    getTranslation(safeLang, 'activityCsvColId'),
    getTranslation(safeLang, 'activityCsvColTimestamp'),
    getTranslation(safeLang, 'activityCsvColCategory'),
    getTranslation(safeLang, 'activityCsvColLabel'),
    getTranslation(safeLang, 'activityCsvColCode'),
    getTranslation(safeLang, 'activityCsvColActor'),
    getTranslation(safeLang, 'activityCsvColUserId'),
    getTranslation(safeLang, 'activityCsvColSummary'),
    getTranslation(safeLang, 'activityCsvColMetadata'),
  ];

  const rows = items.map((item) => {
    const label = getActivityActionLabel(item.descriptor, safeLang);
    const category = getActivityCategoryLabel(item.descriptor.category, safeLang);
    const ts = isValidDate(item.log.created_at)
      ? `${item.log.created_at.toISOString()} (${formatDateTime(item.log.created_at, safeLang)})`
      : '';
    const metaStr = item.metadataEntries.map(([k, v]) => `${k}=${v}`).join('; ');
    return [
      item.log.id,
      ts,
      category,
      label,
      item.log.action_type,
      item.actorUsername ? `${item.actorName} (@${item.actorUsername})` : item.actorName,
      item.log.user_id,
      item.log.summary,
      metaStr,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
}

export function buildActivityLogsJson(items: EnrichedActivityLog[]): string {
  return JSON.stringify(
    items.map((item) => ({
      id: item.log.id,
      user_id: item.log.user_id,
      actor_name: item.actorName,
      actor_username: item.actorUsername ?? null,
      category: item.descriptor.category,
      action_type: item.log.action_type,
      label_ar: item.descriptor.labelAr,
      label_en: item.descriptor.labelEn,
      summary: item.log.summary,
      metadata: item.log.metadata ?? {},
      created_at: isValidDate(item.log.created_at) ? item.log.created_at.toISOString() : null,
    })),
    null,
    2
  );
}
