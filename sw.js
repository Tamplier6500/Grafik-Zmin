const CACHE_NAME = 'shift-schedule-v28';
const NOTIF_DB_NAME = 'shift_schedule_notif_db';
const NOTIF_STORE_NAME = 'settings_store';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

const OPTIONAL_ASSETS = [
  './icon-192.png',
  './icon-512.png',
  'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Core assets must be cached for guaranteed offline startup
      await cache.addAll(CORE_ASSETS);
      // Optional assets (icons, SheetJS CDN) cached best-effort so missing icons never break offline mode
      await Promise.allSettled(
        OPTIONAL_ASSETS.map((url) =>
          fetch(url, { mode: url.startsWith('http') ? 'cors' : 'same-origin' })
            .then((res) => {
              if (res && (res.status === 200 || res.type === 'opaque')) {
                return cache.put(url, res);
              }
            })
            .catch(() => {})
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// --- Background Notification Check via IndexedDB ---
function pad2(n) {
  return String(n).padStart(2, '0');
}

function toISODate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatDisplayDate(str) {
  const [y, m, d] = str.split('-');
  return `${d}.${m}.${y}`;
}

function openNotifDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOTIF_DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(NOTIF_STORE_NAME)) {
        db.createObjectStore(NOTIF_STORE_NAME);
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = () => reject(req.error);
  });
}

async function checkAndFireBackgroundNotifications() {
  try {
    const db = await openNotifDB();
    const payload = await new Promise((resolve) => {
      const tx = db.transaction(NOTIF_STORE_NAME, 'readonly');
      const getReq = tx.objectStore(NOTIF_STORE_NAME).get('payload');
      getReq.onsuccess = () => resolve(getReq.result || null);
      getReq.onerror = () => resolve(null);
    });

    if (!payload || !payload.notifications || !payload.notifications.enabled) return;
    const cfg = payload.notifications;
    const [hh, mm] = (cfg.time || '09:00').split(':').map(Number);
    const leadDaysList = Array.isArray(cfg.leadDays) && cfg.leadDays.length ? cfg.leadDays : [0];
    const sentLog = cfg.sentLog || {};

    const now = new Date();
    const nowTs = now.getTime();
    const baseDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let updated = false;

    for (let offset = 0; offset <= 30; offset++) {
      const targetDate = new Date(baseDay);
      targetDate.setDate(baseDay.getDate() + offset);
      const iso = toISODate(targetDate);
      const mmdd = iso.slice(5);
      const dispDate = formatDisplayDate(iso);

      const lines = [];
      if (cfg.includeExams !== false && payload.exams && Array.isArray(payload.exams[iso]) && payload.exams[iso].length) {
        lines.push(`📝 Екзамен: ${payload.exams[iso].join(', ')}`);
      }
      if (cfg.includeEvents !== false && payload.events && Array.isArray(payload.events[iso]) && payload.events[iso].length) {
        payload.events[iso].forEach((ev) => lines.push(`📌 ${ev}`));
      }
      if (cfg.includeBirthdays !== false && Array.isArray(payload.birthdays)) {
        payload.birthdays
          .filter((b) => b && b.mmdd === mmdd)
          .forEach((b) => lines.push(`🎂 ДН: ${b.name}`));
      }

      if (!lines.length) continue;

      for (const lead of leadDaysList) {
        const fireDate = new Date(targetDate);
        fireDate.setDate(targetDate.getDate() - Number(lead));
        fireDate.setHours(hh || 9, mm || 0, 0, 0);
        const fireTs = fireDate.getTime();
        const tag = `sched_${iso}_lead_${lead}`;

        if (fireTs <= nowTs && (nowTs - fireTs) <= 18 * 3600 * 1000 && !sentLog[tag]) {
          sentLog[tag] = nowTs;
          updated = true;
          const leadLabel = lead === 0 ? 'Сьогодні' : (lead === 1 ? 'Завтра' : `Через ${lead} дн.`);
          await self.registration.showNotification(`📅 ${leadLabel} (${dispDate})`, {
            body: lines.join('\n'),
            tag,
            icon: './icon-192.png',
            badge: './icon-192.png',
            vibrate: [200, 100, 200],
            renotify: true,
            requireInteraction: true,
            data: { url: './index.html', iso }
          });
        }
      }
    }

    if (updated) {
      cfg.sentLog = sentLog;
      await new Promise((resolve) => {
        const tx = db.transaction(NOTIF_STORE_NAME, 'readwrite');
        tx.objectStore(NOTIF_STORE_NAME).put(payload, 'payload');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch (e) {}
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'check-schedule-notifications') {
    event.waitUntil(checkAndFireBackgroundNotifications());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-schedule-notifications') {
    event.waitUntil(checkAndFireBackgroundNotifications());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'SCHEDULE_NOTIFICATIONS') {
    event.waitUntil(checkAndFireBackgroundNotifications());
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Version check stays network-only so offline check catches cleanly
  if (url.pathname.endsWith('version.json')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }

  // Instant Offline-First (Stale-While-Revalidate) for HTML navigation:
  // Opens immediately from cache with zero network delay even in airplane mode or weak signal,
  // while refreshing the cache in background when internet is available.
  if (event.request.mode === 'navigate' || url.pathname.endsWith('index.html') || url.pathname === '/') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match('./index.html') || await cache.match(event.request);
        const networkFetch = fetch(event.request, { cache: 'no-cache' })
          .then((response) => {
            if (response && response.status === 200) {
              cache.put('./index.html', response.clone());
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }
        const netRes = await networkFetch;
        return netRes || new Response('Офлайн-версія ще не закешована. Відкрийте додаток один раз з інтернетом.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })
    );
    return;
  }

  // Cache-First for all local assets and SheetJS CDN
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (response && (response.status === 200 || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => {
          if (event.request.destination === 'document') {
            return caches.match('./index.html');
          }
          return new Response('', { status: 504 });
        });
    })
  );
});
