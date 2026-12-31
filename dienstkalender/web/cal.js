/* Datum, Feiertage, Dienstarten, Wiederholungen und Vorschläge. Reine Logik ohne Oberfläche. */
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const p2 = n => String(n).padStart(2, '0'), DAY = 864e5;
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], WDL = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const utc = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const iso = t => Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '';
const isD = s => /^\d{4}-\d\d-\d\d$/.test(s) && iso(utc(s)) === s;
const isT = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const min = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const plus = (d, n) => iso(utc(d) + n * DAY), diff = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const today = () => { const n = new Date(); return n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate()); };
const wd = d => new Date(utc(d)).getUTCDay();
const shiftM = (m, n) => { const [y, k] = m.split('-').map(Number); return iso(Date.UTC(y, k - 1 + n, 1)).slice(0, 7); };
const long = d => WDL[wd(d)] + ', ' + +d.slice(8) + '. ' + MON[d.slice(5, 7) - 1];
const short = d => WD[wd(d)] + ' ' + +d.slice(8) + '.' + +d.slice(5, 7) + '.';
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const week = d => { const t = utc(d) + (4 - (wd(d) || 7)) * DAY; return Math.ceil(((t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / DAY + 1) / 7); };

/* Feiertage: in NRW und Rheinland-Pfalz gleich */
const easter = y => { const a = y % 19, b = y / 100 | 0, c = y % 100, d = b >> 2, e = b % 4, f = (b + 8) / 25 | 0, g = (b - f + 1) / 3 | 0, h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451 | 0, q = h + l - 7 * m + 114; return Date.UTC(y, (q / 31 | 0) - 1, q % 31 + 1); };
const HC = {};
function hol(d) {
  const y = +d.slice(0, 4);
  if (!HC[y]) {
    const e = easter(y), o = HC[y] = {}, a = (n, t) => o[iso(e + n * DAY)] = t;
    a(-52, 'Weiber\u00adfastnacht'); a(-48, 'Rosen\u00admontag'); a(-2, 'Kar\u00adfreitag'); a(0, 'Oster\u00adsonntag'); a(1, 'Oster\u00admontag'); a(39, 'Himmel\u00adfahrt'); a(49, 'Pfingst\u00adsonntag'); a(50, 'Pfingst\u00admontag'); a(60, 'Fron\u00adleichnam');
    for (const [k, t] of [['01-01', 'Neujahr'], ['05-01', 'Tag der Arbeit'], ['10-03', 'Deutsche Einheit'], ['11-01', 'Aller\u00adheiligen'], ['12-24', 'Heilig\u00adabend'], ['12-25', '1. Weih\u00adnachtstag'], ['12-26', '2. Weih\u00adnachtstag'], ['12-31', 'Silvester']]) o[y + '-' + k] = t;
  }
  return HC[y][d];
}

/* Dienstarten: k steht im Kalenderfeld, x = kommt zusätzlich zu einem anderen Dienst */
const TYPES = [
  { id: 'f', n: 'Frühdienst', k: 'Früh', s: '06:00', e: '14:00', c: '#ffd84d' },
  { id: 's', n: 'Spätdienst', k: 'Spät', s: '14:00', e: '22:00', c: '#3fa65a' },
  { id: 'n', n: 'Nachtdienst', k: 'Nacht', s: '22:00', e: '06:00', c: '#3fa9ff' },
  { id: 'fl', n: 'Lapper 10 bis 18', k: 'Früh L', s: '10:00', e: '18:00', c: '#ff9a4d' },
  { id: 'sl', n: 'Lapper 18 bis 2', k: 'Spät L', s: '18:00', e: '02:00', c: '#2fb8ad' },
  { id: 'am', n: 'AP Meckenheim', k: 'AP Meck', s: '10:00', e: '18:00', c: '#a98bff' },
  { id: 'ar', n: 'AP Rheinbach', k: 'AP RHB', s: '10:00', e: '18:00', c: '#d59bff' },
  { id: 'so', n: 'Sonstiger Dienst', k: 'Sonst.', s: '', e: '', c: '#d8cdb0', x: true },
  { id: 'nr', n: 'Nürburgring', k: 'Ring', s: '', e: '', c: '#ff5f4d', x: true },
  { id: 'fr', n: 'Frei', k: 'Frei', s: '', e: '', c: '#51565f', o: true },
  { id: 'ur', n: 'Urlaub', k: 'Urlaub', s: '', e: '', c: '#f2a0bd', o: true }
];
const inkOn = c => { const n = parseInt(c.slice(1), 16), l = (n >> 16) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114; return l > 125 ? '#15161a' : '#fff'; };
const safeC = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#777777';

/* In Früh, Spät und Nacht: Wagen 41 (oberer Streifenwagen) beginnt und endet eine halbe Stunde früher, der WDF beginnt eine Viertelstunde früher und endet normal */
const early = (t, n) => isT(t) ? (m => p2(m / 60 | 0) + ':' + p2(m % 60))((min(t) + 1440 - n) % 1440) : '';
const times = (id, f) => { const t = typ(id), h = ['f', 's', 'n'].includes(id), s = t.s || '', e = t.e || ''; return h && /(^|[^a-z])wdf([^a-z]|$)/i.test(f || '') ? [early(s, 15), e] : h && /(^|\D)41(\D|$)/.test(f || '') ? [early(s, 30), early(e, 30)] : [s, e]; };

const S = { mon: {}, ev: {}, conf: {}, ist: {} };                 /* mon['2027-01-d'].d['05'] = [Dienst] */
const PN = { ...DK.names, b: 'Beide' }, both = p => p === 'b' ? ['d', 'j'] : [p];
/* Früher gespeicherte Dienstarten kennen für die AP noch keine Zeit */
const types = () => S.conf.types?.map(t => ['am', 'ar'].includes(t.id) && !t.s && !t.e ? { ...t, s: '10:00', e: '18:00' } : t) || TYPES;
const typ = id => types().find(t => t.id === id) || TYPES.find(t => t.id === id) || { id, n: 'Dienst', k: 'Dienst', s: '', e: '', c: '#777777' };
const duty = (d, p) => S.mon[d.slice(0, 7) + '-' + p]?.d?.[d.slice(8)] || [];
const off = x => !!typ(x.t).o;
const dur = (s, e) => { if (!isT(s) || !isT(e)) return ''; let m = min(e) - min(s); if (m <= 0) m += 1440; return (m / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' h'; };
const span = x => x.s ? x.s + (x.e ? ' bis ' + x.e : '') : '';

/* Termin: {t, s, e, f, b, p, l, n, r, x[]}; s und e sind Tage, f und b Uhrzeiten, r = w, 2w, m, y */
function hits(v, d) {
  const len = Math.min(60, Math.max(0, diff(v.s, v.e || v.s)));
  if (!v.r) return d >= v.s && d <= (v.e || v.s);
  for (let k = 0; k <= len; k++) {
    const b = plus(d, -k); if (b < v.s || (v.x || []).includes(b)) continue; const n = diff(v.s, b);
    if (v.r === 'w' && n % 7 === 0 || v.r === '2w' && n % 14 === 0 || v.r === 'm' && b.slice(8) === v.s.slice(8) || v.r === 'y' && b.slice(5) === v.s.slice(5)) return true;
  }
  return false;
}
const events = d => Object.values(S.ev).filter(v => hits(v, d)).sort((a, b) => (a.f || '').localeCompare(b.f || '') || a.t.localeCompare(b.t));

/* Schnelleingabe: „Friseur 16:30“, „Essen 18 bis 20 Uhr“ */
function quick(txt) {
  let f = '', b = ''; const T = '(\\d{1,2})(?:[:.](\\d{2}))?';
  const ok = (h, m) => +h < 24 && +(m || 0) < 60 ? p2(h) + ':' + (m || '00') : '';
  let t = txt.replace(new RegExp(`(?:^|\\s)(?:von |ab |um )?${T}\\s*(?:Uhr)?\\s*(?:-|–|bis)\\s*${T}(?:\\s*Uhr)?(?=\\s|$)`, 'i'), (a, h, m, H, M) => { const x = ok(h, m), y = ok(H, M); if (!x || !y) return a; f = x; b = y; return ' '; });
  if (!f) t = t.replace(/(?:^|\s)(?:um |ab )?(?:(\d{1,2}):(\d{2})(?:\s*Uhr)?|(\d{1,2})(?:[.](\d{2}))?\s*Uhr)(?=\s|$)/i, (a, h, m, H, M) => { const x = ok(h ?? H, m ?? M); if (!x) return a; f = x; return ' '; });
  return { t: t.replace(/\s+/g, ' ').trim(), f, b };
}
/* Häufige Terminnamen mit üblicher Uhrzeit */
function habits() {
  const m = {}; for (const v of Object.values(S.ev)) { if (/geburtstag/i.test(v.t)) continue; const o = m[v.t.toLowerCase()] ||= { t: v.t, n: 0, s: '', f: '' }; o.n++; if (v.s > o.s) { o.s = v.s; o.f = v.f || ''; } }
  return Object.values(m).filter(o => o.n > 1).sort((a, b) => b.n - a.n).slice(0, 4);
}

/* Belegte Minuten eines Dienstes, gezählt ab Tagesbeginn */
const block = x => { if (!isT(x.s) || !isT(x.e)) return null; const a = min(x.s); let b = min(x.e); if (b <= a) b += 1440; return [a, b]; };
function clashes(d) {
  const out = [];
  for (const v of events(d)) {
    if (!v.f) continue; const a = min(v.f), b = v.b && min(v.b) > a ? min(v.b) : a + 60;
    for (const p of both(v.p || 'b')) for (const [dd, o] of [[d, 0], [plus(d, -1), -1440]]) for (const x of duty(dd, p)) {
      if (off(x)) continue; const w = block(x); if (!w) continue; const s = w[0] + o, e = w[1] + o, nm = x.n || typ(x.t).n;
      if (a < e && b > s) out.push({ k: 'c', v, p, t: `${v.t} liegt im Dienst`, u: `${PN[p]} hat ${nm} von ${x.s} bis ${x.e}.` });
      else if (s >= b && s - b < 60) out.push({ k: 'k', v, p, t: `Knapp: ${v.t} vor dem Dienst`, u: `Zwischen Termin und ${nm} (${PN[p]}) ${s === b ? 'bleibt keine Pause' : `liegen ${s - b} Minuten`}.` });
      else if (o && x.t === 'n' && a >= e && a < 780) out.push({ k: 'n', v, p, t: `${v.t} direkt nach der Nacht`, u: `${PN[p]} kommt erst um ${x.e} aus dem Nachtdienst.` });
    }
  }
  return out;
}
function tips(me) {
  const T = today(), L = [], seen = new Set();
  for (let i = 0; i < 45; i++) {
    const d = plus(T, i);
    for (const c of clashes(d)) { const id = [c.k, c.v.id, d, c.p].join('_'); if (!seen.has(id)) { seen.add(id); L.push({ id, t: c.t, u: `${short(d)} ${c.u}`, day: d, w: c.k === 'c' ? 0 : 1 }); } }
    for (const p of ['d', 'j']) { const a = duty(d, p).map(block).filter(Boolean), b = duty(plus(d, 1), p).filter(x => !off(x)).map(block).filter(Boolean); if (a.length && b.length) { const r = 1440 + Math.min(...b.map(x => x[0])) - Math.max(...a.map(x => x[1])); if (r >= 0 && r < 660) L.push({ id: 'r_' + p + d, t: `Kurzer Wechsel für ${PN[p]}`, u: `Zwischen ${short(d)} und ${short(plus(d, 1))} liegen nur ${(r / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Stunden Ruhe.`, day: plus(d, 1), w: 3 }); } }
    if (i < 21) for (const v of events(d)) if (/geburtstag/i.test(v.t) && i > 0) {
      const who = v.t.replace(/geburtstag( von)?/i, '').trim() || 'das Geburtstagskind', g = 'Geschenk für ' + who; if (Object.values(S.ev).some(x => x.t === g && x.s >= T)) continue;
      let k = d; for (let j = 1; j <= 7 && plus(d, -j) >= T; j++) if (wd(plus(d, -j)) && !hol(plus(d, -j)) && duty(plus(d, -j), me).some(off)) { k = plus(d, -j); break; }
      if (k !== d) L.push({ id: 'g_' + v.id + d, t: g + ' besorgen?', u: `Geburtstag ist am ${short(d)} Am ${short(k)} hast du frei.`, day: k, add: { t: g, s: k, e: k, p: me }, w: 2 });
    }
  }
  /* gemeinsame freie Tage ohne Termin, zusammenhängend */
  let run = []; const free = [];
  for (let i = 0; i <= 45; i++) { const d = plus(T, i), ok = i < 45 && ['d', 'j'].every(p => duty(d, p).length && duty(d, p).every(off)) && !events(d).length; if (ok) run.push(d); else { if (run.length) free.push(run); run = []; } }
  for (const r of free.sort((a, b) => b.length - a.length).slice(0, 6).sort((a, b) => a[0].localeCompare(b[0]))) L.push({ id: 'f_' + r[0] + r.length, a: r[0], z: r.at(-1), n: r.length, t: r.length > 1 ? `${r.length} freie Tage zusammen` : 'Ihr habt beide frei', u: r.length > 1 ? `${short(r[0])} bis ${short(r.at(-1))} ist bei euch beiden noch nichts geplant.` : `${short(r[0])} ist noch nichts geplant.`, day: r[0], plan: true, w: 2 });
  /* fehlende Dienste */
  let g = ''; for (let i = 0; i < 28 && !g; i++) if (!duty(plus(T, i), me).length) g = plus(T, i);
  if (g) L.push({ id: 'p_' + me + g, t: 'Dienstplan fehlt noch', u: `Ab ${short(g)} sind für dich nicht alle Tage eingetragen.`, imp: true, w: 1 });
  return L.sort((a, b) => a.w - b.w);
}

const I = { clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>', prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.600"/><circle cx="8" cy="17" r="2.600"/>', share: '<path d="M12 15V4M8 7.500L12 3.500l4 4M6 11H5v9h14v-9h-1"/>', scan: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9h8M8 12h8M8 15h5"/>', pen: '<path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z"/>', tip: '<path d="M9 18h6M10 21h4M8.500 15a6 6 0 117 0c-.700.600-1 1.200-1 2h-5c0-.800-.300-1.400-1-2z"/>', plus: '<path d="M12 5v14M5 12h14"/>', del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>' };
I.file = '<path d="M4 20a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2.500 3H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2z"/>';
const ico = (n, s = 22) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.100" stroke-linecap="round" stroke-linejoin="round">${I[n]}</svg>`;
