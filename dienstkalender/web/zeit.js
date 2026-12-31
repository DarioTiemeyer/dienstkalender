/* Dienstzeiten: geplante und tatsächliche Zeiten je Person mit DuZ (Erschwerniszulagenverordnung NRW) */
{
/* Sätze je Stunde ab Datum: Sonn- und Feiertag, Samstag 13 bis 20 Uhr, Nacht 20 bis 6 Uhr. Ab 2027: GV. NRW. 2026 S. 898 */
const RATES = [['2027-01-01', { sun: 4.25, sat: 1, night: 5 }], ['2026-04-01', { sun: 4.25, sat: .77, night: 1.28 }], ['2025-02-01', { sun: 4.13, sat: .77, night: 1.28 }], ['0000', { sun: 3.91, sat: .77, night: 1.28 }]];
const CATS = [['sun', 'Sonn- und Feiertag'], ['night', 'Nacht'], ['sat', 'Samstag']];
const FH = {};
/* Nur gesetzliche Feiertage und Vorfesttage; Karneval zählt nicht */
const feast = y => { if (FH[y]) return FH[y]; const e = easter(y), day = n => iso(e + n * DAY);
  return FH[y] = { full: new Set([-2, 0, 1, 39, 49, 50, 60].map(day).concat(['01-01', '05-01', '10-03', '11-01', '12-25', '12-26'].map(k => y + '-' + k))), pre: new Set([day(-1), day(48), y + '-12-24', y + '-12-31']) }; };
/* Zeitumstellung: die Stunde von 2 bis 3 Uhr entfällt oder zählt doppelt */
const dst = d => wd(d) === 0 && +d.slice(8) > 24 ? (d.slice(5, 7) === '03' ? 0 : d.slice(5, 7) === '10' ? 2 : 1) : 1;
function kind(d, h, ext) {
  const F = feast(+d.slice(0, 4)), neu = d >= '2027', nt = h >= 20 || h < 6;
  if (wd(d) === 0 || F.full.has(d)) return 'sun';
  if (F.pre.has(d) && h >= 12 && (!neu || h < 20)) return 'sun';
  if (wd(d) === 6 && h >= 13 && h < 20) return 'sat';
  if (nt || (neu && ext && h >= 6 && h < 8)) return 'night';
  return null;
}
/* Anteile je Kalendertag; ext = Nachtdienst über das geplante Ende hinaus verlängert */
function calc(d0, s, e, ext) {
  const w = block({ s, e }), out = []; if (!w) return out; const [a, b] = w, cut = [0, 2, 3, 6, 8, 12, 13, 20, 24];
  for (let n = 0; n < 2; n++) { const d = plus(d0, n), r = RATES.find(r => d >= r[0])[1];
    for (let i = 0; i < 8; i++) { const x = Math.max(a, n * 1440 + cut[i] * 60), y = Math.min(b, n * 1440 + cut[i + 1] * 60); if (y <= x) continue;
      const k = kind(d, cut[i], ext && (n === 1 || a < 360)); if (!k) continue;
      const h = (y - x) / 60 * (cut[i] === 2 ? dst(d) : 1); if (h) out.push({ d, k, h, e: h * r[k] }); } }
  return out;
}
const sum = L => L.reduce((o, q) => ({ h: o.h + q.h, e: o.e + q.e }), { h: 0, e: 0 });
const len = (s, e) => { const w = block({ s, e }); return w ? (w[1] - w[0]) / 60 : 0; };

/* Nürburgring: Stundenlohn je Person aus den Einstellungen, Zulagen für Sonn- und Feiertag und für Nacht kommen einzeln dazu */
const RCAT = [['base', 'Stundenlohn'], ['sun', 'Sonn- und Feiertag'], ['night', 'Nacht']];
function ring(p, d0, s, e) {
  const R = DK.ring?.[p], w = block({ s, e }), out = []; if (!R || !w) return out; const cut = [0, 2, 3, 6, 20, 24];
  for (let n = 0; n < 2; n++) { const d = plus(d0, n); if (d < R.von || d > R.bis) continue;
    for (let i = 0; i < 5; i++) { const x = Math.max(w[0], n * 1440 + cut[i] * 60), y = Math.min(w[1], n * 1440 + cut[i + 1] * 60); if (y <= x) continue;
      const h = (y - x) / 60 * (cut[i] === 2 ? dst(d) : 1), K = ['base']; if (wd(d) === 0 || feast(+d.slice(0, 4)).full.has(d)) K.push('sun'); if (cut[i] >= 20 || cut[i] < 6) K.push('night');
      if (h) for (const k of K) if (R[k]) out.push({ d, k, h, e: h * R[k] }); } }
  return out;
}
/* Nürburgring ist kein Polizeidienst: kein DuZ, dafür eigener Lohn */
const paid = t => t !== 'nr';
const istOf = (d, p) => S.ist[d.slice(0, 7) + '-' + p]?.d?.[d.slice(8)] || {};
function rows(m, p) {
  const out = [], last = plus(shiftM(m, 1) + '-01', -1);
  for (let d = plus(m + '-01', -1); d <= last; d = plus(d, 1)) {
    const I = istOf(d, p), seen = {}, add = (x, key, gone) => {
      const i = I[key], z = paid(x.t), w = block(x), v = i && !i.x ? block(i) : null, ext = !!(w && v && w[1] > 1440 && v[1] > w[1]), here = L => L.filter(q => q.d.startsWith(m)), P = gone ? [] : z ? calc(d, x.s, x.e) : ring(p, d, x.s, x.e), A = !v ? [] : z ? calc(d, i.s, i.e, ext) : ring(p, d, i.s, i.e);
      const r = { d, x, key, i, gone, own: d.startsWith(m), P: here(P), A: here(A), later: sum(i ? A : P).e - sum(here(i ? A : P)).e, ph: gone ? 0 : len(x.s, x.e), ah: v ? len(i.s, i.e) : 0 };
      if (r.own || r.P.length || r.A.length) out.push(r);
    };
    for (const x of duty(d, p)) { if (off(x)) continue; let k = x.t + (x.n ? '#' + x.n : ''); while (seen[k]) k += '+'; seen[k] = 1; add(x, k); }
    for (const k in I) if (!seen[k]) add({ t: k.split(/[#+]/)[0], n: k.split('#')[1]?.replace(/\++$/, ''), s: '', e: '' }, k, true);
  }
  return out;
}
window.zeit = { calc, ring, rows, sum };

const eur = n => (Math.round(n * 100 + 1e-6) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const hrs = n => (Math.round(n * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const rng = (s, e) => s ? `${s}–${e || 'offen'}` : 'Zeit offen';
let zm = '', zp = me, zr = false, edit = '';
const hasRing = p => !!DK.ring?.[p];
/* Wer einen Lohn hinterlegt hat, sieht den Nürburgring nur im eigenen Reiter */
const mine = () => rows(zm, zp).filter(r => zr ? !paid(r.x.t) : paid(r.x.t) || !hasRing(zp));
const id = r => r.d + '|' + r.key;

$('bStamp').innerHTML = ico('clock', 20) + '<span>Dienstzeiten</span>';
$('bStamp').onclick = () => {
  if (!can()) return; zm = ym; zp = me; zr = false; edit = '';
  open('zeit', 'Dienstzeiten', `${seg('zP', [...PS.slice(0, 2), ...(hasRing('d') ? [['r', 'Nürburgring']] : [])], zp)}<div class="zm"><button class="ib" id="zV" aria-label="Voriger Monat">${ico('prev', 24)}</button><h3 id="zM" aria-live="polite"></h3><button class="ib" id="zN" aria-label="Nächster Monat">${ico('next', 24)}</button></div><div id="zL"></div>`);
  segOn('zP', v => { zr = v === 'r'; zp = zr ? 'd' : v; edit = ''; list(); });
  $('zV').onclick = () => { zm = shiftM(zm, -1); edit = ''; list(); }; $('zN').onclick = () => { zm = shiftM(zm, 1); edit = ''; list(); };
  $('zL').onclick = click; list(); $('zL').querySelector('.now')?.scrollIntoView({ block: 'center' });
};
/* Neue Daten vom Server: eine gerade offene Eingabe bleibt stehen */
window.zeitList = () => { if (!edit) list(); };

function row(r) {
  const t = typ(r.x.t), c = safeC(t.c), P = sum(r.P).e, A = sum(r.A).e, z = paid(r.x.t), open_ = edit === id(r), due = r.d <= today();
  const ist = !r.i ? (due ? '<em>Eintragen</em>' : '<span class="dim">–</span>') : r.i.x ? 'Ausgefallen' : rng(r.i.s, r.i.e);
  const known = r.gone || block(r.x), euro = !z && !(DK.ring?.[zp] && (r.P.length || r.A.length || r.i)) ? '<span class="dim">–</span>' : r.i ? `<b>${eur(A)}</b>${!r.gone && known && eur(A) !== eur(P) ? `<small>geplant ${eur(P)}</small>` : ''}` : `<span class="dim">${known ? eur(P) : '–'}</span>`;
  const note = [r.gone ? 'Nicht mehr im Dienstplan' : '', !r.own ? 'Dienst aus dem Vormonat, hier zählt der Teil ab Mitternacht' : r.later > .004 ? `${eur(r.later)} zählen im Folgemonat` : ''].filter(Boolean).join('. ');
  return `<div class="zr${open_ ? ' on' : ''}${r.d === today() ? ' now' : ''}"${r.d === today() ? ' aria-current="date"' : ''}><button class="zb" data-id="${esc(id(r))}" aria-expanded="${open_}"><span class="zd">${WD[wd(r.d)]}<b>${+r.d.slice(8)}.</b></span><span><span class="zk" style="--c:${c}">${esc(r.x.n || t.k)}</span><small>${r.gone ? '' : rng(r.x.s, r.x.e)}</small></span><span class="zi">${ist}</span><span class="ze">${euro}</span></button>${note ? `<p class="zn">${note}</p>` : ''}${open_ ? form(r) : ''}</div>`;
}
/* Heute ohne Dienst: eigene Zeile, damit der Tag trotzdem zu finden ist */
const free = T => `<div class="zr now" aria-current="date"><div class="zb"><span class="zd">${WD[wd(T)]}<b>${+T.slice(8)}.</b></span><span class="dim">${esc(duty(T, zp)[0] ? typ(duty(T, zp)[0].t).n : 'Kein Dienst')}</span></div></div>`;
function days(R) {
  const T = today(), H = R.map(row); if (zr || T.slice(0, 7) !== zm || R.some(r => r.d === T)) return H.join('');
  const i = R.findIndex(r => r.d > T); H.splice(i < 0 ? H.length : i, 0, free(T)); return H.join('');
}
const form = r => { const v = r.i && !r.i.x ? r.i : r.x;
  return `<div class="zf"><div class="two"><label>Tatsächlicher Beginn<input type="time" id="zS" value="${esc(v.s)}"></label><label>Tatsächliches Ende<input type="time" id="zE" value="${esc(v.e)}"></label></div><p class="err" id="zX" role="alert" hidden></p><button class="go" data-a="save">Speichern</button><div class="two">${r.gone ? '' : '<button class="se" data-a="off">Ausgefallen</button>'}${r.i ? '<button class="del" data-a="del">Eintrag löschen</button>' : ''}</div></div>`; };
const line = (n, x, y, c = '') => `<div class="zt ${c}"><span>${n}</span><span>${x}</span><span>${y}</span></div>`;
const head = c => `<div class="zh"><span>Tag</span><span>Dienst</span><span>Tatsächlich</span><span>${c}</span></div>`;
/* Kurzfristige Beschäftigung: höchstens 70 Arbeitstage im Vertragszeitraum */
const MAXD = 70;
function ringDays(p) {
  const V = DK.ring[p], T = today(); let done = 0, plan = 0;
  for (let d = V.von; d <= V.bis && d < '9999'; d = plus(d, 1)) {
    const I = istOf(d, p), K = Object.keys(I).filter(k => k.startsWith('nr')), D = duty(d, p).filter(x => !paid(x.t)).length;
    if (K.some(k => !I[k].x)) done++; else if (D > K.length) d < T ? done++ : plan++;
  }
  return { done, plan };
}
function ringList(R) {
  const P = R.flatMap(r => r.P), A = R.flatMap(r => r.A), V = DK.ring[zp], { done, plan } = ringDays(zp), all = done + plan, pc = n => Math.min(100, n / MAXD * 100), of = (L, k) => sum(L.filter(q => q.k === k));
  const open_ = R.filter(r => r.own && !r.gone && !r.i && !block(r.x)).length, no = R.length && (plus(shiftM(zm, 1) + '-01', -1) < V.von || zm + '-01' > V.bis);
  $('zL').innerHTML = `${R.length ? `<section class="zs zo">${line('', 'Voraussichtlich', 'Tatsächlich', 'zq')}${line('Lohn', eur(sum(P).e), eur(sum(A).e), 'zg')}${RCAT.map(([k, n]) => [n, of(P, k), of(A, k)]).filter(x => x[1].h || x[2].h).map(x => line(x[0], eur(x[1].e), eur(x[2].e))).join('')}${line('Stunden', hrs(of(P, 'base').h), hrs(of(A, 'base').h))}<p>Beträge brutto.${no ? ' Für diesen Monat ist kein Lohn hinterlegt.' : ''}${open_ ? ` Bei ${open_ === 1 ? 'einem Dienst' : open_ + ' Diensten'} fehlt noch die Uhrzeit.` : ''}</p></section>` : ''}
   <section class="zs zo"><div class="zy"><b>${done} von ${MAXD} Arbeitstagen</b><span>${V.von.slice(0, 4)}</span></div><div class="zp" aria-hidden="true"><i style="width:${pc(done)}%"></i><i style="width:${Math.min(100 - pc(done), pc(plan))}%"></i></div><p>${plan ? `${plan} weitere geplant, dann ${all < MAXD ? `${MAXD - all === 1 ? 'bleibt 1 Tag' : `bleiben ${MAXD - all} Tage`}` : 'ist die Grenze erreicht'}.` : `Noch ${Math.max(0, MAXD - done)} frei.`}</p>${all > MAXD ? `<p class="w">Das sind ${all - MAXD} mehr als erlaubt.</p>` : ''}</section>
   ${R.length ? head('Lohn') + days(R) : `<p class="dim">Im ${MON[zm.slice(5) - 1]} sind keine Dienste am Nürburgring eingetragen.</p>`}`;
}
function list() {
  const R = mine(), own = R.filter(r => r.own && !r.gone), Z = R.filter(r => paid(r.x.t)), N = R.filter(r => !paid(r.x.t)), P = Z.flatMap(r => r.P), A = Z.flatMap(r => r.A), p = sum(P), a = sum(A), done = own.filter(r => r.i).length, unk = own.filter(r => !block(r.x)).length;
  $('zM').textContent = MON[zm.slice(5) - 1] + ' ' + zm.slice(0, 4);
  if (zr) return ringList(R);
  if (!R.length) { $('zL').innerHTML = `<p class="dim">Für ${PN[zp]} sind in diesem Monat keine Dienste eingetragen.</p>`; return; }
  const h = k => R.filter(r => r.own).reduce((n, r) => n + r[k], 0);
  const low = t => t.h > 0 && t.h <= 5;
  $('zL').innerHTML = `${head('DuZ')}${days(R)}
   <section class="zs"><h3>Summe ${MON[zm.slice(5) - 1]}</h3>${line('', 'Voraussichtlich', 'Tatsächlich', 'zq')}${line('DuZ', eur(p.e), eur(a.e), 'zg')}
   ${CATS.map(([k, n]) => [n, sum(P.filter(q => q.k === k)), sum(A.filter(q => q.k === k))]).filter(x => x[1].h || x[2].h).map(x => line(x[0], eur(x[1].e), eur(x[2].e))).join('')}
   ${line('DuZ-Stunden', hrs(p.h), hrs(a.h))}${line('Dienststunden', hrs(h('ph')), hrs(h('ah')))}
   <p>${done} von ${own.length} Diensten nachgetragen.${unk ? ` Bei ${unk === 1 ? 'einem Dienst fehlt' : unk + ' Diensten fehlt'} im Plan eine Uhrzeit, ${unk === 1 ? 'er ist' : 'sie sind'} voraussichtlich nicht mitgerechnet.` : ''}</p>
   ${low(p) || low(a) ? '<p class="w">Ausgezahlt wird DuZ erst bei mehr als 5 DuZ-Stunden im Monat.</p>' : ''}<p>Beträge brutto.${N.length ? ' Nürburgring zählt nur bei den Dienststunden mit.' : ''}</p></section>`;
}
function click(e) {
  const act = e.target.closest('[data-a]'), b = e.target.closest('[data-id]');
  if (b) { edit = edit === b.dataset.id ? '' : b.dataset.id; return list(); }
  if (!act || !can()) return; const r = rows(zm, zp).find(r => id(r) === edit); if (!r) { edit = ''; return list(); }
  let v = null; if (act.dataset.a === 'off') v = { x: 1 };
  if (act.dataset.a === 'save') { v = { s: $('zS').value, e: $('zE').value }; if (!isT(v.s) || !isT(v.e) || v.s === v.e) { $('zX').textContent = 'Gib Beginn und Ende an.'; $('zX').hidden = false; return; } }
  const p = zp, old = r.i || null; setIst(r.d, p, r.key, v); edit = ''; list();
  toast(v ? 'Dienstzeit gespeichert' : 'Eintrag gelöscht', () => setIst(r.d, p, r.key, old));
}
function setIst(d, p, key, v) {
  const k = d.slice(0, 7) + '-' + p, o = { ...(S.ist[k]?.d || {}) }, day = { ...(o[d.slice(8)] || {}) };
  if (v) day[key] = v; else delete day[key]; if (Object.keys(day).length) o[d.slice(8)] = day; else delete o[d.slice(8)];
  S.ist[k] = { d: o }; return write('ist/' + k, () => S.ist[k]);
}
}
