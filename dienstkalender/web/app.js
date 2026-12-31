/* Speicher und Oberfläche */
let db = null, ready = false, ym = today().slice(0, 7), sel = '', who = DK.me, me = DK.me, stamp = null, view = '', undoFn = null, tt;
const ls = { get: k => { try { return localStorage.getItem('dk_' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('dk_' + k, v); } catch { } } };
let hidden = new Set((ls.get('hide') || '').split(' ').filter(Boolean));

/* ---- Speichern: je Dokument immer nur ein Schreibvorgang ---- */
const busy = {}, again = {};
const failed = () => toast('Speichern hat nicht geklappt. Prüfe die Verbindung.');
async function write(path, get) {
  if (busy[path]) { again[path] = get; return; }
  busy[path] = 1;
  try { const v = get(); if (v === null) await db.doc(path).delete(); else await db.doc(path).set(JSON.parse(JSON.stringify(v))); }
  catch (e) { failed(); }
  delete busy[path]; const g = again[path]; delete again[path]; if (g) return write(path, g);
}
const can = () => document.body.classList.contains('offline') ? (toast('Ohne Internet kannst du nur nachsehen.'), false) : ready || (toast('Der Kalender lädt noch.'), false);
function setDuty(d, p, L) {
  const k = d.slice(0, 7) + '-' + p, o = { ...(S.mon[k]?.d || {}) }; if (L.length) o[d.slice(8)] = L; else delete o[d.slice(8)];
  S.mon[k] = { d: o }; return write('months/' + k, () => S.mon[k]);
}
function setEv(id, v) { if (v) { S.ev[id] = { ...v, id }; } else delete S.ev[id]; return write('events/' + id, () => { const x = S.ev[id]; if (!x) return null; const c = { ...x }; delete c.id; return c; }); }
function setConf(o) { S.conf = { ...S.conf, ...o }; return write('conf/main', () => S.conf); }
function toast(t, u) { $('tT').textContent = t; undoFn = u || null; $('tU').hidden = !u; const box = $('dlg').open ? $('dlg') : document.body; box.append($('toast')); $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 5000); }
$('tU').onclick = () => { const u = undoFn; $('toast').hidden = true; if (u) { u(); draw(); } };

/* Dienst setzen: gleiche Art nochmal = weg, sonst ersetzt sie den Hauptdienst; Zusatzdienste kommen dazu */
function putType(d, p, id) {
  const old = both(p).map(q => [q, duty(d, q)]), t = typ(id), has = id && old.every(([, L]) => L.some(x => x.t === id));
  for (const [q, L] of old) setDuty(d, q, !id ? [] : has ? L.filter(x => x.t !== id) : [...L.filter(x => x.t !== id && (t.x ? !off(x) : typ(x.t).x && !t.o)), { t: id, s: t.s || '', e: t.e || '' }].sort((a, b) => !!typ(a.t).x - !!typ(b.t).x));
  draw(); return () => { for (const [q, L] of old) setDuty(d, q, L); };
}

/* ---- Monat ---- */
/* Eigene Dienste stehen oben und kräftig, die des anderen darunter und abgedunkelt */
const oth = () => me === 'd' ? 'j' : 'd';
const chip = (x, p) => { const t = typ(x.t), c = safeC(t.c), sub = ['am', 'ar'].includes(x.t) ? '' : x.f || (x.t === 'so' ? x.s : ''); return `<span class="s${p === me ? '' : ' o'}" style="--c:${c};--t:${inkOn(c)}">${esc(x.t === 'so' && x.n ? (x.n.length > 7 ? x.n.slice(0, 7).replace(/\s\S*$/, '') : x.n) : t.k)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>`; };
/* Sonstiger Dienst neben einem Hauptdienst (z. B. GT) erscheint im Monat klein wie ein Termin */
const side = (x, L) => x.t === 'so' && L.some(y => y.t !== 'so' && !off(y));
const mini = (x, p) => `<span class="e" style="--c:var(--${p})">${x.s ? `<i>${esc(x.s)} </i>` : ''}${esc(x.n || typ(x.t).k)}</span>`;
const evC = v => `var(--${v.p === 'd' || v.p === 'j' ? v.p : 'b'})`;
const brief = t => { t = t.replace(/\u00ad/g, ''); return { 'Heiligabend': 'Heiligab.', 'Weiberfastnacht': 'Weiberf.', 'Ostersonntag': 'Ostern', 'Ostermontag': 'Ostermo.', 'Pfingstsonntag': 'Pfingsten', 'Pfingstmontag': 'Pfingstmo.', 'Fronleichnam': 'Fronleich.', 'Himmelfahrt': 'Himmelf.', 'Tag der Arbeit': '1. Mai', 'Deutsche Einheit': 'Dt. Einheit', '1. Weihnachtstag': '1. Weihn.', '2. Weihnachtstag': '2. Weihn.' }[t] || t; };
function draw() {
  $('mon').textContent = MON[ym.slice(5) - 1] + ' ' + ym.slice(0, 4);
  const first = ym + '-01', st = plus(first, -((wd(first) + 6) % 7)), end = plus(shiftM(ym, 1) + '-01', -1), T = today(); let h = '';
  for (let w = st; w <= end; w = plus(w, 7)) {
    let need = 0, row = '';
    for (let i = 0; i < 7; i++) {
      const d = plus(w, i), H = hol(d), E = events(d), a = duty(d, me), b = duty(d, oth());
      const lab = [long(d), H?.replace(/\u00ad/g, ''), ...a.map(x => PN[me] + ' ' + (x.n || typ(x.t).n)), ...b.map(x => PN[oth()] + ' ' + (x.n || typ(x.t).n)), ...E.map(v => (v.f ? v.f + ' ' : '') + v.t)].filter(Boolean).join(', ');
      need = Math.max(need, 28 + (H ? 13 : 0) + [...a, ...b].reduce((n, x) => n + (side(x, a.includes(x) ? a : b) ? 14 : x.f && !['am', 'ar'].includes(x.t) || x.t === 'so' && x.s ? 29 : 19), 0) + E.length * 14);
      row += `<button class="day${i > 4 ? ' we' : ''}${d.slice(0, 7) !== ym ? ' off' : ''}${d === T ? ' now' : ''}" data-d="${d}" aria-label="${esc(lab)}">${i ? '' : `<span class="kw">${week(d)}</span>`}<b>${+d.slice(8)}</b>${H ? `<span class="h">${brief(H)}</span>` : ''}${a.filter(x => !side(x, a)).map(x => chip(x, me)).join('')}${b.filter(x => !side(x, b)).map(x => chip(x, oth())).join('')}${a.filter(x => side(x, a)).map(x => mini(x, me)).join('')}${b.filter(x => side(x, b)).map(x => mini(x, oth())).join('')}${E.map(v => `<span class="e" style="--c:${evC(v)}">${v.f ? `<i>${esc(v.f)} </i>` : ''}${esc(v.t.replace(/geburtstag/i, 'Geb.'))}</span>`).join('')}</button>`;
    }
    h += `<div class="wk" style="flex-grow:${Math.max(62, Math.min(need, 130))}">${row}</div>`;
  }
  $('grid').innerHTML = h; fit();
  const n = ready ? tips(me).filter(t => !t.plan && !hidden.has(t.id)).length : 0;
  $('bTips').innerHTML = ico('tip', 20) + '<span>Tipps</span>' + (n ? `<span class="n">${n}</span>` : '');
  if (view === 'day' && $('dlg').open) dayParts(); if (view === 'tips' && $('dlg').open) window.tipList?.(); if (view === 'zeit' && $('dlg').open) window.zeitList?.();
}
/* Alles auf eine Seite: was nicht passt, wird vom letzten Termin an zum farbigen Punkt */
function fit() {
  for (const c of $('grid').querySelectorAll('.day')) {
    const over = () => c.scrollHeight > c.clientHeight + 1; if (!over()) continue;
    const box = document.createElement('span'); box.className = 'dots'; c.append(box);
    const dot = x => { const i = document.createElement('i'); i.style.background = x.className === 'h' ? 'var(--b)' : x.style.getPropertyValue('--c'); box.prepend(i); x.remove(); };
    for (const x of [...c.querySelectorAll('.e')].reverse()) { if (!over()) break; dot(x); }
    const h = c.querySelector('.h'); if (h && over()) dot(h);
    if (over()) for (const x of c.querySelectorAll('.s small')) x.remove();
    for (const x of [...c.querySelectorAll('.s')].slice(1).reverse()) { if (!over()) break; dot(x); }
    if (!box.children.length) box.remove();
  }
}
let gh = 0; const gro = new ResizeObserver(() => { const k = $('grid').clientHeight + 'x' + $('grid').clientWidth; if (k !== gh) { gh = k; draw(); } }); gro.observe($('grid')); document.fonts?.ready.then(() => draw());
const go = n => { ym = shiftM(ym, n); draw(); const g = $('grid'); g.scrollTop = 0; g.classList.remove('up', 'dn'); void g.offsetWidth; g.classList.add(n > 0 ? 'up' : 'dn'); };
for (const [i, n] of [['prev', 'prev'], ['next', 'next'], ['gear', 'gear'], ['dX', 'x']]) $(i).innerHTML = ico(n, 24);
$('bPlan').innerHTML = ico('scan', 20) + '<span>Einlesen</span>';
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1); $('now').onclick = () => { ym = today().slice(0, 7); draw(); document.querySelector('.now')?.scrollIntoView({ block: 'center' }); };
/* Nach oben wischen = nächster Monat, nach unten = voriger; das Raster folgt dem Finger */
let tx = 0, ty = 0, swiped = false, pull = 0, top0 = false, end0 = false, t0 = 0, raf = 0, flip = 0;
{
  const g = $('grid'), reset = () => { cancelAnimationFrame(raf); g.style.transition = ''; g.style.transform = ''; pull = 0; };
  g.addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; swiped = false; pull = 0; t0 = e.timeStamp; top0 = g.scrollTop <= 0; end0 = g.scrollTop + g.clientHeight >= g.scrollHeight - 2; g.style.transition = 'none'; }, { passive: true });
  g.addEventListener('touchmove', e => { const x = e.touches[0].clientX - tx, y = e.touches[0].clientY - ty; pull = Math.abs(y) > Math.abs(x) && ((y < 0 && end0) || (y > 0 && top0)) ? y : 0; const a = Math.abs(pull), v = pull ? `translateY(${Math.sign(pull) * a * .6 / (1 + a / 500)}px)` : ''; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => g.style.transform = v); }, { passive: true });
  g.addEventListener('touchend', e => { const x = e.changedTouches[0].clientX - tx, y = e.changedTouches[0].clientY - ty, p = pull, dt = Math.max(1, e.timeStamp - t0), ok = p && Math.abs(y) > 1.5 * Math.abs(x) && (Math.abs(y) > 70 || (Math.abs(y) > 30 && Math.abs(y) / dt > .4));
    if (!ok) return reset();
    cancelAnimationFrame(raf); pull = 0; swiped = true; setTimeout(() => swiped = false, 500); const s = y < 0 ? -1 : 1;
    g.style.transition = 'transform .16s cubic-bezier(.4,0,1,1), opacity .16s ease-in'; g.style.transform = `translateY(${s * 140}px)`; g.style.opacity = '0';
    clearTimeout(flip); flip = setTimeout(() => { g.style.transition = 'none'; g.style.transform = ''; g.style.opacity = ''; go(-s); requestAnimationFrame(() => g.style.transition = ''); }, 160); }, { passive: true });
  g.addEventListener('touchcancel', reset, { passive: true });
}
$('grid').onclick = e => { const b = e.target.closest('[data-d]'); if (!b || swiped || !can()) return; if (stamp !== null) { const y = $('grid').scrollTop, u = putType(b.dataset.d, who, stamp); $('grid').scrollTop = y; undoLast = u; return; } daySheet(b.dataset.d); };
let undoLast = null;

/* ---- Fenster ---- */
let shut = 0;
function open(v, title, html) { clearTimeout(shut); $('dlg').classList.remove('out'); view = v; $('dT').textContent = title; $('dB').innerHTML = html; $('toast').hidden = true; if (!$('dlg').open) $('dlg').showModal(); $('dlg').scrollTop = 0; }
const close = () => { const d = $('dlg'); if (!d.open || d.classList.contains('out')) return; d.classList.add('out'); shut = setTimeout(() => { d.classList.remove('out'); d.close(); }, 180); };
$('dX').onclick = close; $('dlg').onclick = e => { if (e.target === $('dlg')) close(); }; $('dlg').onclose = () => { view = ''; window.stopAsk?.(); if (!$('toast').hidden) document.body.append($('toast')); };
const seg = (id, L, v) => `<div class="seg" id="${id}" role="group">${L.map(([k, n]) => `<button type="button" data-v="${k}" aria-pressed="${k === v}">${n}</button>`).join('')}</div>`;
const segOn = (id, f) => $(id).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; for (const x of $(id).children) x.setAttribute('aria-pressed', x === b); f(b.dataset.v); };
const segV = id => $(id).querySelector('[aria-pressed=true]').dataset.v;
const PS = [['d', esc(PN.d)], ['j', esc(PN.j)], ['b', 'Beide']];
const typeChips = f => types().map(t => `<button type="button" data-t="${esc(t.id)}" aria-pressed="${!!f(t)}" style="--c:${safeC(t.c)};--t:${inkOn(safeC(t.c))}">${esc(t.k)}</button>`).join('');

/* ---- Tag: antippen und sofort eintragen ---- */
function daySheet(d) {
  sel = d; if (who === 'b') who = me;
  open('day', long(d), `<div id="yL"></div>
    ${seg('yP', PS, who)}
    <div><h3 style="margin-bottom:8px">Dienst</h3><div class="chips" id="yT"></div></div>
    <div><h3 style="margin-bottom:8px">Termin</h3><form class="q" id="yF"><input id="yQ" aria-label="Termin" placeholder="z. B. Friseur 16:30" autocomplete="off" enterkeyhint="done"><button class="go">Eintragen</button></form><div class="chips" id="yH" style="margin-top:8px"></div></div>
    <button class="se" id="yM">Dienst an mehreren Tagen eintragen</button>`);
  $('yM').onclick = stampStart;
  dayParts();
  segOn('yP', v => { who = v; dayParts(); });
  $('yT').onclick = e => { const b = e.target.closest('[data-t]'); if (b && can()) putType(sel, who, b.dataset.t); };
  $('yF').onsubmit = e => { e.preventDefault(); const q = quick($('yQ').value); if (!q.t || !can()) return; $('yQ').value = ''; addEv({ t: q.t, s: sel, e: sel, f: q.f, b: q.b, p: who }); };
  $('yH').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'yD') { const q = quick($('yQ').value); return evSheet(null, { t: q.t, s: sel, e: sel, f: q.f, b: q.b, p: who }); } const h = habits()[b.dataset.i]; $('yQ').value = h.t + ' ' + (h.f || ''); $('yQ').focus(); };
  $('yL').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.ev) evSheet(b.dataset.ev); else dutySheet(b.dataset.p, +b.dataset.i); };
}
function addEv(v) { const id = rid(); setEv(id, v); draw(); toast(`${v.t} eingetragen`, () => setEv(id, null)); }
function dayParts() {
  const H = hol(sel), rows = [];
  for (const p of [me, oth()]) duty(sel, p).forEach((x, i) => { const t = typ(x.t); rows.push(`<button class="it" data-p="${p}" data-i="${i}" style="--c:${safeC(t.c)}"><span class="bar"></span><span>${esc(x.n || t.n)}${x.f ? ', ' + esc(x.f === 'WDF' ? 'Wachdienstführer' : x.f) : ''}<small>${PN[p]}${x.s ? ', ' + esc(span(x)) : off(x) ? '' : ', Zeit offen'}</small></span><span class="dim" style="flex:none">${dur(x.s, x.e)}</span></button>`); });
  for (const v of events(sel)) rows.push(`<button class="it" data-ev="${esc(v.id)}" style="--c:${evC(v)}"><span class="bar"></span><span>${esc(v.t)}<small>${PN[v.p] || 'Beide'}${v.f ? ', ' + esc(v.f) + (v.b ? ' bis ' + esc(v.b) : '') : ', ganztägig'}${v.l ? ', ' + esc(v.l) : ''}</small></span></button>`);
  $('yL').innerHTML = (H ? `<p style="color:var(--b);padding-bottom:4px">${H}</p>` : '') + (rows.length ? `<div class="li">${rows.join('')}</div>` : '<p class="dim">Noch nichts eingetragen.</p>') + clashes(sel).map(c => `<p style="color:var(--acc);padding-top:8px">${esc(c.t)}. ${esc(c.u)}</p>`).join('');
  $('yT').innerHTML = typeChips(t => both(who).every(p => duty(sel, p).some(x => x.t === t.id)));
  $('yH').innerHTML = habits().map((h, i) => `<button type="button" data-i="${i}">${esc(h.t)}${h.f ? ' ' + esc(h.f) : ''}</button>`).join('') + '<button type="button" id="yD">Mit Details</button>';
}
function dutySheet(p, i) {
  const d = sel, L = duty(d, p), x = L[i]; if (!x) return;
  open('duty', 'Dienst bearbeiten', `<p class="dim">${PN[p]}, ${long(d)}</p><label>Art<select id="uT">${types().map(t => `<option value="${esc(t.id)}"${t.id === x.t ? ' selected' : ''}>${esc(t.n)}</option>`).join('')}</select></label>
   <div class="two"><label>Beginn<input type="time" id="uS" value="${esc(x.s)}"></label><label>Ende<input type="time" id="uE" value="${esc(x.e)}"></label></div>
   <div class="two"><label>Funktion oder Wagen<input id="uF" value="${esc(x.f)}" placeholder="z. B. F2 48"></label><label>Eigener Name<input id="uN" value="${esc(x.n)}" placeholder="optional"></label></div>
   <button class="go" id="uG">Speichern</button><button class="del" id="uD">Dienst löschen</button>`);
  const auto = () => [$('uS').value, $('uE').value] = times($('uT').value, $('uF').value); $('uT').onchange = auto;
  let was = x.f || ''; $('uF').oninput = () => { const v = $('uF').value, t = $('uT').value; if (times(t, v)[0] !== times(t, was)[0]) auto(); was = v; };
  const put = L2 => { setDuty(d, p, L2); daySheet(d); draw(); };
  $('uG').onclick = () => put(L.map((y, k) => k === i ? { t: $('uT').value, s: $('uS').value, e: $('uE').value, f: $('uF').value.trim(), n: $('uN').value.trim() } : y));
  $('uD').onclick = () => { put(L.filter((y, k) => k !== i)); toast('Dienst gelöscht', () => setDuty(d, p, L)); };
}
function evSheet(id, neu) {
  const v = id ? S.ev[id] : neu, d = sel; if (!v) return;
  open('ev', id ? 'Termin bearbeiten' : 'Neuer Termin', `<label>Titel<input id="vT" value="${esc(v.t)}"></label>${seg('vP', PS, PN[v.p] ? v.p : 'b')}
   <div class="two"><label>Von<input type="date" id="vS" value="${esc(v.s)}"></label><label>Bis<input type="date" id="vE" value="${esc(v.e || v.s)}"></label></div>
   <div class="two"><label>Beginn<input type="time" id="vF" value="${esc(v.f)}"></label><label>Ende<input type="time" id="vB" value="${esc(v.b)}"></label></div><p class="dim" style="font-size:14px;margin-top:-8px">Ohne Uhrzeit gilt der Termin ganztägig.</p>
   <label>Wiederholen<select id="vR">${[['', 'Nie'], ['w', 'Jede Woche'], ['2w', 'Alle zwei Wochen'], ['m', 'Jeden Monat'], ['y', 'Jedes Jahr']].map(([k, n]) => `<option value="${k}"${(v.r || '') === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
   <label>Ort<input id="vL" value="${esc(v.l)}"></label><label>Notiz<textarea id="vN">${esc(v.n)}</textarea></label><p class="err" id="vX" role="alert" hidden></p>
   <button class="go" id="vG">Speichern</button>${id ? (v.r ? '<button class="se" id="vO">Nur an diesem Tag löschen</button>' : '') + `<button class="del" id="vD">${v.r ? 'Alle Wiederholungen löschen' : 'Termin löschen'}</button>` : ''}`);
  segOn('vP', () => { }); $('vS').onchange = () => { if ($('vE').value < $('vS').value) $('vE').value = $('vS').value; };
  const err = t => { $('vX').textContent = t; $('vX').hidden = false; };
  $('vG').onclick = () => {
    const o = { t: $('vT').value.trim(), s: $('vS').value, e: $('vE').value || $('vS').value, f: $('vF').value, b: $('vB').value, p: segV('vP'), r: $('vR').value, l: $('vL').value.trim(), n: $('vN').value.trim(), x: v.x || [] };
    if (!o.t) return err('Gib dem Termin einen Titel.'); if (!isD(o.s) || o.e < o.s) return err('Das Ende liegt vor dem Beginn.'); if (!can()) return;
    setEv(id || rid(), o); sel = o.s; ym = o.s.slice(0, 7); draw(); close(); toast('Termin gespeichert');
  };
  const back = t => { draw(); close(); toast(t, () => setEv(id, v)); };
  if (id) $('vD').onclick = () => { setEv(id, null); back('Termin gelöscht'); };
  if ($('vO')) $('vO').onclick = () => { let b = d; for (let k = 0; k <= 60 && !hits({ ...v, e: v.s }, b); k++) b = plus(b, -1); setEv(id, { ...v, x: [...(v.x || []), b] }); back('Nur dieser Termin gelöscht'); };
}

/* ---- Mehrere Tage nacheinander eintragen ---- */
function stampStart() { if (!can()) return; close(); stamp = types()[0].id; if (who === 'b') who = me; $('dock').hidden = true; $('stamp').hidden = false; stampBar(); }
function stampBar() {
  const y = $('sT')?.scrollLeft || 0;
  $('stamp').innerHTML = `<div class="row"><div style="flex:1">${seg('sP', PS, who)}</div><button class="se" id="sX" style="min-height:46px">Fertig</button></div><div class="chips one" id="sT">${typeChips(t => t.id === stamp)}<button type="button" data-t="" aria-pressed="${stamp === ''}">Leeren</button></div><p class="dim" style="font-size:14px">Dienst wählen, dann die Tage antippen. Nochmal tippen entfernt ihn.</p>`;
  $('sT').scrollLeft = y; segOn('sP', v => who = v);
  $('sT').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { stamp = b.dataset.t; stampBar(); } };
  $('sX').onclick = () => { stamp = null; $('stamp').hidden = true; $('dock').hidden = false; };
}

/* ---- Einstellungen ---- */
$('gear').onclick = () => { if (!can()) return; const N = S.conf.names || {};
  open('set', 'Einstellungen', `<label>Ich bin${seg('gM', PS.slice(0, 2), me)}</label>
   <h3>Namen im Dienstplan</h3><div class="two"><label>${esc(PN.d)}<input id="gD" value="${esc(N.d)}" placeholder="Nachname wie im Plan"></label><label>${esc(PN.j)}<input id="gJ" value="${esc(N.j)}" placeholder="Nachname wie im Plan"></label></div>
   <h3>Dienstarten</h3><div id="gT" style="display:grid;gap:14px"></div><button class="se" id="gA">Dienstart hinzufügen</button>
   <p class="dim">Neue Zeiten gelten für Dienste, die du ab jetzt einträgst.</p>
   <button class="go" id="gG">Speichern</button>
   <h3>Daten</h3><p class="dim">Sichern lädt alle Einträge als Datei. Einlesen ergänzt den Kalender und ersetzt Monate und Termine, die in der Datei stehen.</p>
   <a class="se lk" href="api/export" download>Einträge sichern</a><button class="se" id="gI">Einträge einlesen</button><input type="file" id="gJf" hidden accept=".json,application/json"><p class="err" id="gE" role="alert" hidden></p>
   <button class="del" id="gO">Auf diesem Gerät abmelden</button>`);
  $('gI').onclick = () => $('gJf').click();
  $('gJf').onchange = async () => { const f = $('gJf').files[0]; if (!f) return; try { const n = await host.load(await f.text()); close(); toast(`${n} Einträge eingelesen`); } catch { $('gE').textContent = 'Die Datei ließ sich nicht einlesen. Nimm eine Datei, die aus dem Dienstkalender stammt.'; $('gE').hidden = false; } };
  $('gO').onclick = () => host.logout().catch(() => toast('Abmelden geht nur mit Internet.'));
  let L = types().map(t => ({ ...t }));
  const read = () => L = L.map((t, i) => ({ ...t, n: $('gn' + i).value.trim() || t.n, k: $('gk' + i).value.trim() || t.k, s: $('gs' + i).value, e: $('ge' + i).value, c: $('gc' + i).value }));
  const show = () => $('gT').innerHTML = L.map((t, i) => `<div style="display:grid;gap:7px;border-bottom:1px solid var(--line);padding-bottom:14px"><div class="q"><input type="color" id="gc${i}" value="${safeC(t.c)}" aria-label="Farbe"><input id="gn${i}" value="${esc(t.n)}" aria-label="Name"><input id="gk${i}" value="${esc(t.k)}" maxlength="8" aria-label="Kurzname im Kalender" style="width:96px;flex:none">${TYPES.some(x => x.id === t.id) ? '' : `<button class="ib" data-x="${i}" aria-label="Löschen">${ico('del')}</button>`}</div>${t.o ? `<input type="hidden" id="gs${i}"><input type="hidden" id="ge${i}">` : `<div class="two"><input type="time" id="gs${i}" value="${esc(t.s)}" aria-label="Beginn"><input type="time" id="ge${i}" value="${esc(t.e)}" aria-label="Ende"></div>`}</div>`).join('');
  show(); segOn('gM', () => { });
  $('gA').onclick = () => { read(); L.push({ id: 'u' + rid(), n: 'Neuer Dienst', k: 'Neu', s: '', e: '', c: '#8fd3c8' }); show(); };
  $('gT').onclick = e => { const b = e.target.closest('[data-x]'); if (b) { read(); L.splice(+b.dataset.x, 1); show(); } };
  $('gG').onclick = () => { read(); me = who = segV('gM'); ls.set('me', me); setConf({ types: L, names: { d: $('gD').value.trim(), j: $('gJ').value.trim() } }); draw(); close(); toast('Gespeichert'); };
};

/* ---- Start ---- */
async function boot() {
  draw(); let last = today(); setInterval(() => { if (today() !== last) { last = today(); draw(); } }, 60000);
  if (!window.claude?.use) return $('note').textContent = 'Öffne den Kalender in Claude, damit deine Einträge geladen werden.';
  const bad = t => { if (!ready) { $('note').hidden = false; $('note').textContent = t; } };
  const slow = setTimeout(() => { if (!document.body.classList.contains('offline')) bad('Das Laden dauert länger als sonst. Prüfe die Verbindung.'); }, 12000);
  const user = claude.use('user').then(async u => { const own = await u?.isOwner?.().catch(() => true) ?? true; me = who = ls.get('me') || (own ? 'd' : 'j'); });
  db = await claude.use('db'); await Promise.race([user, new Promise(r => setTimeout(r, 4000))]);
  if (!db) { clearTimeout(slow); return bad('Melde dich bei Claude an, um den Kalender zu öffnen.'); }
  const need = new Set(['months', 'events', 'conf', 'ist']), got = (k, q) => { if (!q.metadata.fromCache) need.delete(k); if (!need.size && !ready) { ready = true; clearTimeout(slow); $('note').hidden = true; } draw(); };
  const no = () => bad('Der Kalender lässt sich gerade nicht laden.');
  const merge = (q, pre, old) => { const o = {}; for (const x of q.docs) o[x.id] = { ...x.data(), id: x.id }; for (const p of [...Object.keys(busy)]) if (p.startsWith(pre)) { const id = p.slice(pre.length); if (old[id]) o[id] = old[id]; else delete o[id]; } return o; };
  db.collection('months').limit(1000).onSnapshot(q => { S.mon = merge(q, 'months/', S.mon); for (const k in S.mon) S.mon[k] = { d: S.mon[k].d || {} }; got('months', q); }, no);
  db.collection('ist').limit(1000).onSnapshot(q => { S.ist = merge(q, 'ist/', S.ist); for (const k in S.ist) S.ist[k] = { d: S.ist[k].d || {} }; got('ist', q); }, no);
  db.collection('events').limit(1000).onSnapshot(q => { S.ev = merge(q, 'events/', S.ev); got('events', q); }, no);
  db.doc('conf/main').onSnapshot(q => { if (q.exists && !busy['conf/main']) S.conf = { ...q.data() }; got('conf', q); }, no);
}
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ ym, q: $('yQ')?.value, d: view === 'day' ? sel : '' }));
const back = d => { if (d?.ym) { ym = d.ym; draw(); } if (d?.d) { daySheet(d.d); $('yQ').value = d.q || ''; } };
boot(); if (hot?.ready) hot.ready(back); else back(hot?.data);
