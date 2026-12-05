/* Sila Unified Service Worker for Push, Background & Closed-App Notifications */

const DB_NAME = 'sila_notifications_sw';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SYNC_TAG = 'sila-notifications-sync';
const DELTA_ACTIVE_CACHE = 'sila-delta-active-v1';
const DELTA_BACKUP_CACHE = 'sila-delta-backup-v1';

function openSwDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function kvGet(key) {
  try {
    const db = await openSwDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function kvSet(key, value) {
  try {
    const db = await openSwDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB storage failures in restricted contexts
  }
}

async function kvDelete(key) {
  try {
    const db = await openSwDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

async function getSeenIds() {
  const list = await kvGet('seenIds');
  return Array.isArray(list) ? list : [];
}

async function addSeenIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const current = await getSeenIds();
  const merged = Array.from(new Set([...current, ...ids])).slice(-250);
  await kvSet('seenIds', merged);
}

function buildDeepLinkUrl(section, relatedId, notifType) {
  const url = new URL('/', self.location.origin);
  if (section) url.searchParams.set('section', section);
  if (relatedId) url.searchParams.set('relatedId', relatedId);
  if (notifType) url.searchParams.set('type', notifType);
  return url.toString();
}

async function showOsNotification(payload) {
  const title = String(payload.title || 'Sila edu');
  const body = String(payload.body || '');
  const section = payload.section || 'workspace';
  const relatedId = payload.relatedId || '';
  const notifType = payload.notifType || payload.type || 'general';
  const tag = payload.tag || payload.id || `sila-${Date.now()}`;

  await self.registration.showNotification(title, {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: false,
    vibrate: [200, 100, 200],
    data: {
      url: buildDeepLinkUrl(section, relatedId, notifType),
      section,
      relatedId,
      notifType,
    },
  });
}

async function refreshFirebaseIdToken(apiKey, refreshToken) {
  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || !data.id_token) return null;
  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token || refreshToken,
  };
}

function readFirestoreField(fields, key) {
  if (!fields || !fields[key]) return '';
  const f = fields[key];
  if (typeof f.stringValue === 'string') return f.stringValue;
  if (typeof f.booleanValue === 'boolean') return f.booleanValue;
  return '';
}

async function checkUnreadNotificationsInBackground() {
  const session = await kvGet('session');
  if (!session || !session.uid || !session.refreshToken || !session.apiKey || !session.projectId) {
    return;
  }

  try {
    const tokenRes = await refreshFirebaseIdToken(session.apiKey, session.refreshToken);
    if (!tokenRes) return;

    if (tokenRes.refreshToken && tokenRes.refreshToken !== session.refreshToken) {
      await kvSet('session', { ...session, refreshToken: tokenRes.refreshToken });
    }

    const dbId = session.databaseId || '(default)';
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      session.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

    const queryBody = {
      structuredQuery: {
        from: [{ collectionId: 'notifications' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: 'recipient_id' },
                  op: 'EQUAL',
                  value: { stringValue: session.uid },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'is_read' },
                  op: 'EQUAL',
                  value: { booleanValue: false },
                },
              },
            ],
          },
        },
        limit: 15,
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenRes.idToken}`,
      },
      body: JSON.stringify(queryBody),
    });

    if (!res.ok) return;
    const rows = await res.json();
    if (!Array.isArray(rows)) return;

    const seenIds = new Set(await getSeenIds());
    const storedPrefs = (await kvGet('alertPrefs')) || {};
    const newlyNotified = [];

    for (const row of rows) {
      if (!row || !row.document || !row.document.name || !row.document.fields) continue;
      const parts = String(row.document.name).split('/');
      const docId = parts[parts.length - 1];
      if (!docId || seenIds.has(docId)) continue;

      const fields = row.document.fields;
      if (readFirestoreField(fields, 'is_dismissed') === true) continue;
      const title = readFirestoreField(fields, 'title') || 'Sila edu';
      const body = readFirestoreField(fields, 'body') || '';
      const section = readFirestoreField(fields, 'target_section') || 'workspace';
      const relatedId = readFirestoreField(fields, 'related_id') || '';
      const notifType = readFirestoreField(fields, 'type') || 'general';

      const allowed =
        notifType === 'admin_notice'
          ? true
          : notifType === 'new_comment'
          ? storedPrefs.comments !== false
          : notifType === 'new_chat' || notifType === 'new_message'
          ? storedPrefs.chats !== false
          : notifType === 'new_enrollment' || notifType === 'payment_approved'
          ? storedPrefs.enrollments !== false
          : notifType === 'class_reminder' || notifType === 'group_added'
          ? storedPrefs.classReminders !== false
          : storedPrefs.listingUpdates !== false;

      if (!allowed) {
        newlyNotified.push(docId);
        continue;
      }

      await showOsNotification({
        id: docId,
        tag: `sila-${docId}`,
        title,
        body,
        section,
        relatedId,
        notifType,
      });

      newlyNotified.push(docId);
      if (newlyNotified.length >= 5) break;
    }

    if (newlyNotified.length > 0) {
      await addSeenIds(newlyNotified);
    }
  } catch {
    // Ignore transient offline/network errors during background sync
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function isDeltaBypassPath(pathname) {
  if (
    pathname === '/sw.js' ||
    pathname === '/version.json' ||
    pathname === '/delta-manifest.json' ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/@') ||
    pathname.startsWith('/node_modules/')
  ) {
    return true;
  }
  if (pathname.startsWith('/src/') && !pathname.startsWith('/src/assets/')) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (isDeltaBypassPath(url.pathname)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const cache = await caches.open(DELTA_ACTIVE_CACHE);
          const cachedIndex = await cache.match('/index.html');
          if (cachedIndex) {
            return cachedIndex;
          }
        } catch {
          // Fall back to network
        }
        return fetch(req);
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      try {
        const cache = await caches.open(DELTA_ACTIVE_CACHE);
        const cached = await cache.match(url.pathname);
        if (cached) {
          return cached;
        }
      } catch {
        // Fall back to network
      }
      return fetch(req);
    })()
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SYNC_SESSION' && msg.session) {
    event.waitUntil(kvSet('session', msg.session));
  } else if (msg.type === 'SYNC_ALERT_PREFS' && msg.prefs) {
    event.waitUntil(kvSet('alertPrefs', msg.prefs));
  } else if (msg.type === 'CLEAR_SESSION') {
    event.waitUntil(Promise.all([kvDelete('session'), kvDelete('seenIds')]));
  } else if (msg.type === 'MARK_SEEN_IDS' && Array.isArray(msg.ids)) {
    event.waitUntil(addSeenIds(msg.ids));
  } else if (msg.type === 'SHOW_NOTIFICATION' && msg.payload) {
    event.waitUntil(
      (async () => {
        if (msg.payload.id) {
          await addSeenIds([String(msg.payload.id)]);
        }
        await showOsNotification(msg.payload);
      })()
    );
  } else if (msg.type === 'CHECK_NOW') {
    event.waitUntil(checkUnreadNotificationsInBackground());
  } else if (msg.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  } else if (msg.type === 'ROLLBACK_DELTA_CACHE') {
    event.waitUntil(
      (async () => {
        try {
          const backupCache = await caches.open(DELTA_BACKUP_CACHE);
          const backupKeys = await backupCache.keys();
          await caches.delete(DELTA_ACTIVE_CACHE);
          if (backupKeys.length > 0) {
            const activeCache = await caches.open(DELTA_ACTIVE_CACHE);
            await Promise.all(
              backupKeys.map(async (keyReq) => {
                const res = await backupCache.match(keyReq);
                if (res) {
                  await activeCache.put(keyReq, res.clone());
                }
              })
            );
          }
        } catch {
          // Ignore rollback cache errors
        }
      })()
    );
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data = null;
      if (event.data) {
        try {
          data = event.data.json();
        } catch {
          try {
            const text = event.data.text();
            data = { title: 'Sila edu', body: text };
          } catch {
            data = null;
          }
        }
      }

      const notifBlock = data && (data.notification || data);
      const customData = (data && data.data) || data || {};
      const title = notifBlock && notifBlock.title;
      const body = notifBlock && notifBlock.body;

      if (title || body) {
        const notifId = customData.notification_id || customData.id;
        if (notifId) {
          await addSeenIds([String(notifId)]);
        }
        await showOsNotification({
          id: notifId,
          tag: notifId ? `sila-${notifId}` : undefined,
          title: title || 'Sila edu',
          body: body || '',
          section: customData.target_section || customData.section || 'workspace',
          relatedId: customData.related_id || customData.relatedId || '',
          notifType: customData.type || 'general',
        });
      } else {
        await checkUnreadNotificationsInBackground();
      }
    })()
  );
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(checkUnreadNotificationsInBackground());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(checkUnreadNotificationsInBackground());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/';

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'NOTIFICATION_CLICK',
            section: data.section || 'workspace',
            relatedId: data.relatedId || '',
            notifType: data.notifType || 'general',
          });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
