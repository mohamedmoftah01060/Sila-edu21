export interface ScheduleMetaPayload {
  s?: number;
  d?: number;
  a?: boolean;
  r?: number;
}

const META_REGEX = /\s*\[sila-meta:(\{[^\]\r\n]*\})\]\s*$/;
const utf8Encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

export function clampUtf8Bytes(value: string, maxBytes: number): string {
  const trimmed = value.trim();
  if (maxBytes <= 0 || !trimmed) return '';
  if (utf8ByteLength(trimmed) <= maxBytes) return trimmed;
  let out = '';
  let used = 0;
  for (const ch of Array.from(trimmed)) {
    const chBytes = utf8ByteLength(ch);
    if (used + chBytes > maxBytes) break;
    out += ch;
    used += chBytes;
  }
  return out.trim();
}

export function stripScheduleMetaFromNotes(rawNotes: unknown): {
  cleanNotes: string;
  meta: ScheduleMetaPayload | null;
} {
  if (typeof rawNotes !== 'string' || !rawNotes.trim()) {
    return { cleanNotes: '', meta: null };
  }
  const match = rawNotes.match(META_REGEX);
  if (!match || match.index === undefined) {
    return { cleanNotes: rawNotes.trim(), meta: null };
  }

  let parsedMeta: ScheduleMetaPayload | null = null;
  try {
    const obj = JSON.parse(match[1]) as Record<string, unknown>;
    const normalized: ScheduleMetaPayload = {};
    if (typeof obj.s === 'number' && Number.isFinite(obj.s) && obj.s > 0) {
      normalized.s = obj.s;
    }
    if (typeof obj.d === 'number' && Number.isFinite(obj.d) && obj.d >= 15 && obj.d <= 480) {
      normalized.d = Math.round(obj.d);
    }
    if (typeof obj.a === 'boolean') {
      normalized.a = obj.a;
    }
    if (typeof obj.r === 'number' && Number.isFinite(obj.r) && obj.r >= 0 && obj.r <= 10080) {
      normalized.r = Math.round(obj.r);
    }
    if (Object.keys(normalized).length > 0) {
      parsedMeta = normalized;
    }
  } catch {
    return { cleanNotes: rawNotes.trim(), meta: null };
  }

  const cleanNotes = rawNotes.slice(0, match.index).trim();
  return { cleanNotes, meta: parsedMeta };
}

export function encodeScheduleMetaIntoNotes(
  rawNotes: string,
  opts: {
    scheduledAt?: Date | null;
    durationMinutes?: number;
    alertsEnabled?: boolean;
    reminderMinutesBefore?: number;
    maxTotalBytes?: number;
  }
): string {
  const maxBytes = opts.maxTotalBytes ?? 2800;
  const { cleanNotes } = stripScheduleMetaFromNotes(rawNotes);

  const meta: ScheduleMetaPayload = {};
  if (opts.scheduledAt && !Number.isNaN(opts.scheduledAt.getTime())) {
    meta.s = opts.scheduledAt.getTime();
  }
  if (
    opts.durationMinutes !== undefined &&
    Number.isFinite(opts.durationMinutes) &&
    Math.round(opts.durationMinutes) !== 60
  ) {
    meta.d = Math.max(15, Math.min(480, Math.round(opts.durationMinutes)));
  }
  if (opts.alertsEnabled === false) {
    meta.a = false;
  }
  if (
    opts.reminderMinutesBefore !== undefined &&
    Number.isFinite(opts.reminderMinutesBefore) &&
    Math.round(opts.reminderMinutesBefore) !== 30
  ) {
    meta.r = Math.max(0, Math.min(10080, Math.round(opts.reminderMinutesBefore)));
  }

  if (Object.keys(meta).length === 0) {
    return clampUtf8Bytes(cleanNotes, maxBytes);
  }

  const tag = `[sila-meta:${JSON.stringify(meta)}]`;
  const tagBytes = utf8ByteLength(tag);
  if (!cleanNotes) {
    return tag;
  }
  const sep = '\n\n';
  const availableForNotes = Math.max(0, maxBytes - tagBytes - utf8ByteLength(sep));
  const clampedNotes = clampUtf8Bytes(cleanNotes, availableForNotes);
  return clampedNotes ? `${clampedNotes}${sep}${tag}` : tag;
}
