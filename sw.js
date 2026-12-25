// phone version: newest files when online, saved copies when offline
const C = 'nohouse-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => e.waitUntil(caches.open(C).then((c) => Promise.all(e.data.map(async (u) => { if (!await c.match(u)) await c.add(u).catch(() => {}); })))));
self.addEventListener('fetch', (e) => {
  const q = e.request; if (q.method !== 'GET' || !q.url.startsWith(self.location.origin)) return;
  e.respondWith(caches.open(C).then(async (c) => {
    try { let r; for (let i = 0; i < 3; i++) { r = await fetch(q, { cache: 'no-cache' }); if (r.status < 500) break; await new Promise((k) => setTimeout(k, 300 * (i + 1))); }
      if (r.status >= 500) throw Error(r.status); if (r.ok && r.status === 200) c.put(q, r.clone()); return r; }
    catch (err) { const h = await c.match(q, { ignoreSearch: true }); if (h) return h; throw err; }
  }));
});
