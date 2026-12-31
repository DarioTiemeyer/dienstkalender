/* Verbindung zum eigenen Server. Stellt dieselbe Schnittstelle bereit, die der Kalender schon kennt. */
{
const D = { months: {}, events: {}, conf: {}, ist: {} }, subs = [];
let rev = '', live = false, epoch = 0, busyPoll = false, bad = 0;
const keep = () => { try { localStorage.setItem('dk_state', JSON.stringify(D)); } catch { } };
try { const o = JSON.parse(localStorage.getItem('dk_state') || 'null'); if (o) for (const k in D) D[k] = o[k] || {}; } catch { }
const docSnap = (c, id) => ({ id, exists: id in D[c], data: () => structuredClone(D[c][id]), metadata: { fromCache: !live } });
const colSnap = c => ({ docs: Object.keys(D[c]).map(id => docSnap(c, id)), metadata: { fromCache: !live } });
const emit = () => { for (const s of subs) s.f(s.id ? docSnap(s.c, s.id) : colSnap(s.c)); };
const offline = on => { document.body.classList.toggle('offline', on); };
const api = async (path, o = {}) => {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(path, { cache: 'no-store', signal: c.signal, ...o, headers: { 'X-Kalender': '1' } });
    if (r.status === 401) { location.reload(); throw new Error('abgemeldet'); }
    if (!r.ok) throw new Error('Fehler ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
};
async function poll() {
  if (busyPoll) return; busyPoll = true; const e = epoch;
  try {
    const r = await api('api/state?rev=' + encodeURIComponent(rev)); bad = 0; offline(false);
    /* Kam währenddessen ein eigener Eintrag dazu, ist diese Antwort veraltet */
    if (e === epoch) { if (r.months) { for (const k in D) D[k] = r[k] || {}; rev = r.rev; keep(); } if (r.months || !live) { live = true; emit(); } }
  } catch { if (++bad > 1 || !live) offline(true); }
  busyPoll = false;
}
async function store(c, id, value) {
  epoch++;
  try {
    await api('api/put', { method: 'POST', body: JSON.stringify({ col: c, id, value }) });
    if (value === null) delete D[c][id]; else D[c][id] = value; keep();
  } catch (err) { setTimeout(emit, 60); throw err; }  /* Anzeige zurück auf den gespeicherten Stand */
  finally { epoch++; setTimeout(poll, 100); }
}
const doc = path => { const [c, id] = path.split('/'); return { set: v => store(c, id, v), delete: () => store(c, id, null), onSnapshot: f => { subs.push({ c, id, f }); f(docSnap(c, id)); } }; };
const collection = c => ({ limit() { return this; }, onSnapshot: f => { subs.push({ c, f }); f(colSnap(c)); } });
window.claude = { use: async n => n === 'db' ? { doc, collection } : n === 'user' ? { isOwner: async () => DK.me === 'd' } : null };
window.host = {
  logout: async () => { await api('api/logout', { method: 'POST' }); /* Die Adresse gehört auch Home Assistant: nur Eigenes löschen */ try { for (const k of Object.keys(localStorage)) if (k.startsWith('dk_')) localStorage.removeItem(k); await caches.delete('dk2'); } catch { } location.replace('./'); },
  load: async text => { const r = await api('api/import', { method: 'POST', body: text }); rev = ''; await poll(); return r.n; }
};
setInterval(() => { if (!document.hidden) poll(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
addEventListener('online', poll); addEventListener('DOMContentLoaded', poll);
navigator.serviceWorker?.register('sw.js').catch(() => { });
}
