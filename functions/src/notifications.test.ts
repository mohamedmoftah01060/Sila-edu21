import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NON_ADMIN_NOTIF_MAX_PER_WINDOW,
  NotificationFunctionError,
  consumeSenderNotificationQuotaTransactional,
  sendAdminTargetedNotificationsCore,
  sendBulkRelationshipNotificationsCore,
  type NotificationAdminBatchLike,
  type NotificationAdminFirestoreLike,
  type NotificationDocRefLike,
  type NotificationDocSnapLike,
} from './notifications.js';

function createMemoryNotifDb(initial: Record<string, Record<string, unknown>> = {}) {
  const store = new Map<string, Record<string, unknown>>();
  for (const [k, v] of Object.entries(initial)) {
    store.set(k, structuredClone(v));
  }

  const makeSnap = (path: string): NotificationDocSnapLike => {
    const val = store.get(path);
    return {
      exists: val !== undefined,
      data: () => (val ? structuredClone(val) : undefined),
    };
  };

  const readDoc = async (ref: NotificationDocRefLike) => makeSnap(ref.path || '');

  const db: NotificationAdminFirestoreLike = {
    collection(name: string) {
      return {
        doc(id: string) {
          return { path: `${name}/${id}`, id };
        },
        where(field: string, _op: string, value: unknown) {
          const filters: Array<[string, unknown]> = [[field, value]];
          let cap = 100;
          const q = {
            where(f: string, _o: string, v: unknown) {
              filters.push([f, v]);
              return q;
            },
            limit(n: number) {
              cap = n;
              return q;
            },
            async get() {
              const docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
              for (const [path, val] of store.entries()) {
                if (!path.startsWith(`${name}/`)) continue;
                if (filters.every(([f, v]) => val[f] === v)) {
                  const id = path.slice(name.length + 1);
                  docs.push({ id, data: () => structuredClone(val) });
                  if (docs.length >= cap) break;
                }
              }
              return { docs };
            },
          };
          return q;
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const staged = new Map<string, Record<string, unknown>>();
      const tx = {
        async get(ref: NotificationDocRefLike) {
          const path = ref.path || '';
          if (staged.has(path)) {
            return { exists: true, data: () => staged.get(path) };
          }
          return makeSnap(path);
        },
        set(ref: NotificationDocRefLike, data: Record<string, unknown>) {
          const path = ref.path || '';
          const prev = staged.get(path) ?? store.get(path) ?? {};
          staged.set(path, { ...prev, ...structuredClone(data) });
        },
      };
      const result = await fn(tx);
      for (const [path, val] of staged.entries()) {
        store.set(path, val);
      }
      return result;
    },
    batch(): NotificationAdminBatchLike {
      const ops: Array<{ path: string; data: Record<string, unknown> }> = [];
      return {
        set(ref: NotificationDocRefLike, data: Record<string, unknown>) {
          ops.push({ path: ref.path || '', data: structuredClone(data) });
        },
        async commit() {
          for (const op of ops) {
            store.set(op.path, op.data);
          }
        },
      };
    },
  };

  return { db, store, readDoc };
}

test('consumeSenderNotificationQuotaTransactional enforces per-sender rate limit and resets after window', async () => {
  const { db } = createMemoryNotifDb();
  const baseMs = 1_700_000_000_000;

  const first = await consumeSenderNotificationQuotaTransactional({
    db,
    senderUid: 'teacher_1',
    units: 35,
    nowMs: baseMs,
  });
  assert.equal(first.allowed, true);
  assert.equal(first.count, 35);

  const within = await consumeSenderNotificationQuotaTransactional({
    db,
    senderUid: 'teacher_1',
    units: 6,
    nowMs: baseMs + 10_000,
  });
  assert.equal(within.allowed, false);
  assert.equal(within.limit, NON_ADMIN_NOTIF_MAX_PER_WINDOW);

  // Different sender is unaffected
  const other = await consumeSenderNotificationQuotaTransactional({
    db,
    senderUid: 'teacher_2',
    units: 10,
    nowMs: baseMs + 10_000,
  });
  assert.equal(other.allowed, true);

  // Window reset allows again
  const afterWindow = await consumeSenderNotificationQuotaTransactional({
    db,
    senderUid: 'teacher_1',
    units: 5,
    nowMs: baseMs + 11 * 60 * 1000,
  });
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.count, 5);
});

test('sendBulkRelationshipNotificationsCore rejects non-members/strangers and permits verified group members', async () => {
  const { db, store, readDoc } = createMemoryNotifDb({
    'users/acad_1': { uid: 'acad_1', role: 'academy', full_name: 'Alpha Academy', account_status: 'active' },
    'users/stranger_1': { uid: 'stranger_1', role: 'student', full_name: 'Stranger', account_status: 'active' },
    'course_groups/grp_1': {
      provider_id: 'acad_1',
      assigned_teacher_uid: 'tch_1',
      member_ids: ['stu_1', 'stu_2'],
    },
  });

  // Stranger cannot dispatch course_group notifications
  await assert.rejects(
    () =>
      sendBulkRelationshipNotificationsCore({
        db,
        readDoc,
        auth: { uid: 'stranger_1', emailVerified: true },
        input: {
          sourceType: 'course_group',
          sourceId: 'grp_1',
          recipients: [
            {
              recipientId: 'stu_1',
              type: 'class_reminder',
              title: 'Fake',
              body: 'Spam',
            },
          ],
        },
        nowMs: 1_700_000_000_000,
        nowValue: 'SERVER_TS',
        generateId: () => 'ntf_1',
      }),
    (err: unknown) => err instanceof NotificationFunctionError && err.code === 'permission-denied'
  );

  // Academy cannot smuggle an unrelated victim into a group notification
  await assert.rejects(
    () =>
      sendBulkRelationshipNotificationsCore({
        db,
        readDoc,
        auth: { uid: 'acad_1', emailVerified: true },
        input: {
          sourceType: 'course_group',
          sourceId: 'grp_1',
          recipients: [
            {
              recipientId: 'unrelated_victim',
              type: 'group_added',
              title: 'Spam',
              body: 'You were added',
            },
          ],
        },
        nowMs: 1_700_000_000_000,
        nowValue: 'SERVER_TS',
        generateId: () => 'ntf_2',
      }),
    (err: unknown) => err instanceof NotificationFunctionError && err.code === 'permission-denied'
  );

  // Legitimate dispatch to group members succeeds
  let seq = 0;
  const res = await sendBulkRelationshipNotificationsCore({
    db,
    readDoc,
    auth: { uid: 'acad_1', emailVerified: true },
    input: {
      sourceType: 'course_group',
      sourceId: 'grp_1',
      recipients: [
        { recipientId: 'stu_1', type: 'group_added', title: 'Welcome', body: 'Added to group' },
        { recipientId: 'tch_1', type: 'group_added', title: 'Assigned', body: 'Assigned to group' },
      ],
    },
    nowMs: 1_700_000_000_000,
    nowValue: 'SERVER_TS',
    generateId: () => `ntf_${++seq}`,
  });
  assert.equal(res.sentCount, 2);
  assert.equal(store.get('notifications/ntf_1')?.recipient_id, 'stu_1');
  assert.equal(store.get('notifications/ntf_2')?.recipient_id, 'tch_1');
});

test('sendAdminTargetedNotificationsCore requires admin privileges and sends admin_notice', async () => {
  const { db, store, readDoc } = createMemoryNotifDb({
    'admins/admin_1': { role: 'super_admin' },
  });

  await assert.rejects(
    () =>
      sendAdminTargetedNotificationsCore({
        db,
        readDoc,
        auth: { uid: 'regular_user', emailVerified: true },
        recipientIds: ['stu_1'],
        senderName: 'Attacker',
        title: 'Fake Admin Notice',
        body: 'Click here',
        nowMs: 1_700_000_000_000,
        nowValue: 'SERVER_TS',
        generateId: () => 'adm_1',
      }),
    (err: unknown) => err instanceof NotificationFunctionError && err.code === 'permission-denied'
  );

  const ok = await sendAdminTargetedNotificationsCore({
    db,
    readDoc,
    auth: { uid: 'admin_1', emailVerified: true },
    recipientIds: ['stu_1', 'stu_2'],
    senderName: 'Sila Admin',
    title: 'Maintenance Notice',
    body: 'Scheduled tonight.',
    targetSection: 'marketplace',
    nowMs: 1_700_000_000_000,
    nowValue: 'SERVER_TS',
    generateId: () => `adm_${Math.random().toString(36).slice(2, 8)}`,
  });
  assert.equal(ok.sentCount, 2);
  const created = Array.from(store.entries()).filter(([k]) => k.startsWith('notifications/'));
  assert.equal(created.length, 2);
  assert.equal(created[0][1].type, 'admin_notice');
});
