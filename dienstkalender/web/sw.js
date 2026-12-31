/* Erst Netz, bei fehlendem oder zähem Empfang der letzte gespeicherte Stand */
const C = 'dk2', BASE = new URL(self.registration.scope).pathname, FILES = ['', 'me.js', 'host.js', 'cal.js', 'app.js', 'plan.js', 'zeit.js', 'dateien.js', 'style.css', 'figtree.woff2', 'icon-180.png'].map(f => BASE + f);
const put = async (k, r) => { if (r.ok && (r.headers.get('X-Kalender') || /\.(png|woff2)$/.test(k))) await (await caches.open(C)).put(k, r.clone()); return r; };
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(Promise.all(FILES.map(k => fetch(k).then(r => put(k, r)).catch(() => { })))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !FILES.includes(u.pathname)) return;
  /* Fehlerseiten von Home Assistant oder Nabu Casa zählen wie kein Empfang */
  const net = fetch(e.request).then(r => { if (r.status >= 500) throw new Error('nicht erreichbar'); return put(u.pathname, r); });
  e.respondWith((async () => {
    const old = await (await caches.open(C)).match(u.pathname); if (!old) return net.catch(() => fetch(e.request));
    return Promise.race([net.catch(() => old), new Promise(r => setTimeout(() => r(old), 5000))]);
  })());
  e.waitUntil(net.catch(() => { }));
});
