/* Dienstplan lesen und Vorschläge */
{
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z]+/g, ' ').trim();
const same = (a, b) => { const x = norm(a).split(' '), y = norm(b.replace(/\(.*?\)/g, '')).split(' '); return !!x[0] && x.every(w => y.includes(w)); };
const cap = s => String(s ?? '').trim().slice(0, 60);


/* ganzer Plan plus vergrößerte Hälften, damit kleine Namen lesbar bleiben */
async function views(src, w, h, max) {
  const cut = (x, y, a, b) => { const s = Math.min(2, 2000 / Math.max(a, b)), c = document.createElement('canvas'); c.width = a * s; c.height = b * s; c.getContext('2d').drawImage(src, x, y, a, b, 0, 0, c.width, c.height); return jpg(c); };
  const out = [await cut(0, 0, w, h)]; if (max < 3) return out;
  if (w >= h) out.push(await cut(0, 0, w * .56, h), await cut(w * .44, 0, w * .56, h)); else out.push(await cut(0, 0, w, h * .56), await cut(0, h * .44, w, h * .56));
  return out;
}
const b64 = b => new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.onerror = () => j('Die Datei lässt sich nicht lesen.'); f.readAsDataURL(b); });
const xl = async () => { if (!window.XLSX) await new Promise((r, j) => { const s = document.createElement('script'); s.src = 'xlsx.js'; s.onload = r; s.onerror = () => j('Excel lässt sich gerade nicht öffnen.'); document.head.append(s); }); };
async function prep(f) {
  const n = f.name || 'Datei', ex = n.split('.').pop().toLowerCase(), pdf = ex === 'pdf' || f.type === 'application/pdf';
  if (f.size > (pdf ? 8 : 40) * 1048576) throw `„${n}“ ist zu groß.`;
  if (pdf) return { parts: [{ type: 'application/pdf', data: await b64(f) }] };
  if (f.type.startsWith('image/') || /^(jpe?g|png|heic|heif|webp)$/.test(ex)) { const u = URL.createObjectURL(f); try { const i = new Image(); i.src = u; await i.decode(); const L = await views(i, i.naturalWidth, i.naturalHeight, 3); return { parts: await Promise.all(L.map(async b => ({ type: 'image/jpeg', data: await b64(b) }))) }; } catch { throw `„${n}“ lässt sich nicht als Bild lesen.`; } finally { URL.revokeObjectURL(u); } }
  if (/^(xlsx|xls|csv|ods)$/.test(ex)) { await xl(); const wb = XLSX.read(await f.arrayBuffer()); return { text: wb.SheetNames.map(s => `[Blatt ${s}]\n` + XLSX.utils.sheet_to_csv(wb.Sheets[s], { FS: ';', blankrows: false })).join('\n').slice(0, 80000) }; }
  if (ex === 'docx') { await xl(); const x = XLSX.CFB.find(XLSX.CFB.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' }), '/word/document.xml'); if (!x) throw `„${n}“ lässt sich nicht lesen.`; const h = new TextDecoder().decode(new Uint8Array(x.content)).replace(/<w:tab\/>/g, '\t').replace(/<\/w:tc>/g, ' | ').replace(/<\/w:(p|tr)>|<w:br\/>/g, '\n').replace(/<[^>]+>/g, ''); return { text: new DOMParser().parseFromString(h.replace(/</g, '&lt;'), 'text/html').documentElement.textContent.replace(/\n\s*\| /g, ' | ').slice(0, 60000) }; }
  if (/^(txt|md)$/.test(ex)) return { text: (await f.text()).slice(0, 60000) };
  throw `„${n}“ kann ich nicht lesen. Es gehen Foto, PDF, Excel, Word und Text.`;
}
const jpg = c => new Promise((r, j) => c.toBlob(b => b ? r(b) : j('Bild nicht lesbar.'), 'image/jpeg', .85));
const MSG = { guthaben: 'Das Guthaben für Claude in Home Assistant ist aufgebraucht.', ki: 'Claude in Home Assistant antwortet gerade nicht. Versuch es gleich noch einmal.', antwort: 'Der Plan ließ sich nicht sicher lesen. Mach ein schärferes Foto.', sonst: 'Das hat nicht geklappt. Versuch es noch einmal.' };
const HTTP = { 413: 'Die Dateien sind zusammen zu groß. Nimm weniger auf einmal.', 429: 'Gerade läuft schon ein Plan oder es waren sehr viele. Versuch es später noch einmal.', 501: 'In Home Assistant ist keine KI eingerichtet.', 502: 'Der Kalender ist gerade nicht erreichbar.' };
let run = 0; window.stopAsk = () => { run++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function readPlan(files, people, mine, more) {
  const L = []; for (const f of files) L.push(await prep(f));
  const r = await fetch('api/plan', { method: 'POST', headers: { 'X-Kalender': '1' }, body: JSON.stringify({ ...more, people, files: L, types: types().filter(t => !t.o).map(t => ({ id: t.id, n: t.n })) }) });
  if (!r.ok) throw HTTP[r.status] || MSG.sonst;
  const { id } = await r.json(); let bad = 0;
  for (let k = 0; k < 150 && mine === run; k++) {
    await wait(2000);
    try { const q = await fetch('api/plan/' + id, { cache: 'no-store', headers: { 'X-Kalender': '1' } }); if (!q.ok) throw 0; const j = await q.json(); bad = 0; if (j.state === 'done') return j.result; if (j.state === 'error') throw MSG[j.error] || MSG.sonst; }
    catch (e) { if (typeof e === 'string') throw e; if (++bad > 8) throw 'Die Verbindung ist abgerissen. Versuch es noch einmal.'; }
  }
  if (mine === run) throw MSG.ki;
}
/* Für die Dateiablage: eine einzelne Datei mit eigener Frage lesen lassen */
window.askFile = (file, hinweis) => readPlan([file], ['d', 'j'].map(p => ({ p, name: PN[p] })), ++run, { art: 'termine', hinweis });
$('bPlan').onclick = () => can() && planSheet();
window.planSheet = (pre, fid) => {
  const kept = Array.isArray(pre); let files = kept ? pre : [], w = me, k = 'plan'; const N = () => S.conf.names || {}, sel = () => both(w), note = {};
  open('plan', 'Einlesen', `${seg('lK', [['plan', 'Dienstplan'], ['termine', 'Etwas anderes']], k)}<div id="lW">${seg('lP', PS, w)}</div><div id="lN" class="two"></div>
   <button class="drop" id="lB">${ico('scan', 30)}<span id="lF">Foto oder Datei hinzufügen</span><small id="lS"></small></button><input type="file" id="lI" multiple hidden accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv,.ods,.docx,.txt">
   <label><span id="lL"></span><textarea id="lT" maxlength="1500"></textarea></label>
   <label class="ck" id="lC"><input type="checkbox" id="lA" checked>Plan unter Dateien ablegen</label>
   <p class="err" id="lE" role="alert" hidden></p><button class="go" id="lG"></button><p class="dim" id="lH" style="font-size:14px"></p>`);
  const idle = () => { $('lG').textContent = k === 'plan' ? 'Dienste suchen' : 'Termine suchen'; $('lH').textContent = 'Claude liest es über euer Home Assistant, das kostet jedes Mal ein paar Cent.'; };
  const show = () => {
    const P = k === 'plan'; $('lE').hidden = true; $('lW').hidden = $('lN').hidden = !P; $('lC').hidden = !P || kept;
    $('lN').innerHTML = sel().map(p => `<label${w === 'b' ? '' : ' style="grid-column:1/-1"'}>${esc(PN[p])} im Plan<input id="ln_${p}" value="${esc(N()[p])}" placeholder="Nachname wie im Plan" autocomplete="off"></label>`).join('');
    $('lS').textContent = P ? 'Foto, PDF oder Excel, auch mehrere Wochen. Fotografiere gerade und nah.' : 'Foto, PDF, Excel oder Word. Du kannst auch nur etwas schreiben.';
    $('lL').textContent = P ? 'Hinweis dazu (freiwillig)' : 'Was soll eingetragen werden?';
    $('lT').placeholder = P ? 'z. B. Nur die 3. Woche übernehmen' : `z. B. Trainingsplan von ${PN.j}. Trag nur die Gruppe Erwachsene am Dienstag ein.`; $('lT').value = note[k] || ''; idle();
  }; show();
  segOn('lK', v => { note[k] = $('lT').value; k = v; show(); }); segOn('lP', v => { note[k] = $('lT').value; w = v; show(); });
  if (kept) $('lF').textContent = files[0].name;
  $('lB').onclick = () => $('lI').click();
  $('lI').onchange = () => { files = [...$('lI').files].slice(0, 4); $('lF').textContent = files.length ? files.length === 1 ? files[0].name : files.length + ' Dateien gewählt' : 'Foto oder Datei hinzufügen'; $('lE').hidden = true; };
  $('lG').onclick = async () => {
    const er = t => { $('lE').textContent = t; $('lE').hidden = false; }, T = k === 'termine', hinweis = $('lT').value.trim();
    const P = T ? ['d', 'j'].map(p => ({ p, name: [PN[p], N()[p]].filter(Boolean).join(' ') })) : sel().map(p => ({ p, name: $('ln_' + p).value.trim() })), miss = P.find(x => !x.name);
    if (miss) { er('Trag ein, wie der Name im Plan steht.'); return $('ln_' + miss.p).focus(); }
    if (!files.length && !(T && hinweis)) return er(T ? 'Füge eine Datei hinzu oder schreib, was eingetragen werden soll.' : 'Füge ein Foto oder eine Datei hinzu.');
    $('lE').hidden = true; const b = $('lG'), mine = ++run; b.disabled = true; b.textContent = 'Wird gelesen'; $('lH').textContent = 'Das dauert meist unter einer Minute. Lass den Kalender so lange offen.';
    try {
      const r = await readPlan(files, P, mine, { art: k, hinweis }); if (mine !== run || !r) return;
      if (T) return reviewEv(r);
      if ((kept || $('lA').checked) && P.some(x => r[x.p]?.dienste?.length)) window.fileKeep(files, P.map(x => r[x.p]?.tage || []).sort((a, b) => b.length - a.length)[0], kept && files === pre ? fid : '');
      if (P.some(x => N()[x.p] !== x.name)) setConf({ names: { ...N(), ...Object.fromEntries(P.map(x => [x.p, x.name])) } });
      const step = i => i < P.length && review(r[P[i].p] || {}, P[i].p, P[i].name, i + 1 < P.length ? () => step(i + 1) : null); step(0);
    } catch (e) { if (mine === run && $('lE')) { idle(); er(typeof e === 'string' ? e : MSG.sonst); b.disabled = false; } }
  };
};
/* Gefundene Termine prüfen und gesammelt eintragen */
function reviewEv(r) {
  const RN = { w: 'Jede Woche', '2w': 'Alle zwei Wochen', m: 'Jeden Monat', y: 'Jedes Jahr' };
  const R = (Array.isArray(r?.termine) ? r.termine : []).filter(x => isD(x?.datum) && cap(x.titel)).map(x => {
    const v = { t: cap(x.titel), s: x.datum, e: isD(x.bis_datum) && x.bis_datum > x.datum ? x.bis_datum : x.datum, f: isT(x.von) ? x.von : '', b: isT(x.von) && isT(x.bis) ? x.bis : '', p: ['d', 'j', 'b'].includes(x.person) ? x.person : me, r: RN[x.wiederholung] ? x.wiederholung : '', l: cap(x.ort), n: String(x.notiz || '').slice(0, 300), x: [] };
    return { v, dup: events(v.s).some(y => y.t.toLowerCase() === v.t.toLowerCase() && (y.f || '') === v.f), sure: x.sicher !== false };
  }).sort((a, b) => a.v.s.localeCompare(b.v.s) || a.v.f.localeCompare(b.v.f));
  const hint = r?.hinweis ? `<p class="dim">${esc(String(r.hinweis).slice(0, 400))}</p>` : '';
  if (!R.length) { open('plan', 'Keine Termine gefunden', `${hint || '<p class="dim">Beschreib im Textfeld genauer, was du brauchst, oder nimm ein schärferes Foto.</p>'}<button class="go" id="rB">Noch einmal versuchen</button>`); $('rB').onclick = window.planSheet; return; }
  open('review', 'Stimmt das so?', `<p class="dim">${R.length} ${R.length === 1 ? 'Termin' : 'Termine'} gefunden.</p>${hint}<div>${R.map(({ v, dup, sure }, i) => `<div class="rv"><input type="checkbox" id="rc${i}" ${!dup && sure ? 'checked' : ''} aria-label="${esc(v.t)}, ${esc(long(v.s))} übernehmen"><b>${WD[wd(v.s)]}<small>${+v.s.slice(8)}.${+v.s.slice(5, 7)}.</small></b><input id="rt${i}" value="${esc(v.t)}" aria-label="Titel"><div class="two"><input type="time" id="rs${i}" value="${v.f}" aria-label="Beginn"><input type="time" id="re${i}" value="${v.b}" aria-label="Ende"></div><div class="two"><input type="date" id="rd${i}" value="${v.s}" aria-label="Tag"><select id="rp${i}" aria-label="Für wen">${PS.map(([p, n]) => `<option value="${p}"${p === v.p ? ' selected' : ''}>${n}</option>`).join('')}</select></div>${[v.e > v.s ? 'Bis ' + short(v.e) : '', RN[v.r], v.l, v.n].filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')}${sure ? '' : '<p class="w">Unsicher gelesen. Bitte prüfen.</p>'}${dup ? '<p class="w">Steht schon im Kalender.</p>' : ''}</div>`).join('')}</div><p class="err" id="rE" role="alert" hidden></p><button class="go" id="rG">In den Kalender übernehmen</button>`);
  $('rG').onclick = async () => {
    const out = {}; R.forEach(({ v }, i) => { const s = $('rd' + i).value, t = $('rt' + i).value.trim(); if (!$('rc' + i).checked || !isD(s) || !t) return; const f = $('rs' + i).value; out[rid()] = { ...v, t, s, e: v.e > v.s ? plus(s, diff(v.s, v.e)) : s, f, b: f ? $('re' + i).value : '', p: $('rp' + i).value }; });
    const K = Object.keys(out); if (!K.length) return toast('Kein Termin ausgewählt.'); if (!can()) return;
    const b = $('rG'); b.disabled = true;
    try { await host.load(JSON.stringify({ app: 'dienstkalender', events: out })); ym = out[K[0]].s.slice(0, 7); draw(); close(); toast(`${K.length} ${K.length === 1 ? 'Termin' : 'Termine'} eingetragen`, () => { for (const id of K) setEv(id, null); }); }
    catch { b.disabled = false; $('rE').textContent = 'Speichern hat nicht geklappt. Versuch es noch einmal.'; $('rE').hidden = false; }
  };
}
function review(r, p, name, next) {
  const R = [], seen = new Set(), D = new Set((Array.isArray(r?.tage) ? r.tage : []).filter(isD));
  for (const x of Array.isArray(r?.dienste) ? r.dienste : []) {
    if (!isD(x?.datum)) continue; const t = types().some(t => t.id === x.art) ? x.art : 'so', n = t === 'so' ? cap(x.titel) : '', k = x.datum + t + n; if (seen.has(k)) continue; seen.add(k); D.add(x.datum);
    const ok = same(name, String(x.name_gelesen || '')), f = [cap(x.funktion), cap(x.wagen)].filter(Boolean).join(' ').slice(0, 16);
    const [ts, te] = times(t, f);
    R.push({ d: x.datum, t, n, f: t === 'so' ? '' : f, s: isT(x.von) ? x.von : ts, e: isT(x.bis) ? x.bis : te, on: ok && x.sicher !== false, w: !ok ? `Im Plan gelesen: „${cap(x.name_gelesen) || 'unklar'}“. Bitte prüfen.` : x.sicher === false ? 'Schlecht lesbar. Bitte prüfen.' : '' });
  }
  const hit = R.length;
  if (hit) for (const d of D) if (!R.some(x => x.d === d)) R.push({ d, t: 'fr', n: '', f: '', s: '', e: '', on: !duty(d, p).length, w: '', g: 1 });
  R.sort((a, b) => a.d.localeCompare(b.d) || !!typ(a.t).x - !!typ(b.t).x);
  if (!hit) { open('plan', 'Nichts gefunden', `<p>„${esc(name)}“ steht nicht im gelesenen Plan (${esc(PN[p])}).${r?.hinweis ? ' ' + esc(cap(r.hinweis)) : ''}</p><p class="dim">Prüfe die Schreibweise .</p><button class="go" id="rB">${next ? 'Weiter' : 'Noch einmal versuchen'}</button>`); $('rB').onclick = next || window.planSheet; return; }
  open('review', 'Stimmt das so?', `<p class="dim"><b style="color:var(--ink)">${PN[p]}</b>, ${hit} ${hit === 1 ? 'Dienst' : 'Dienste'} gefunden.${r.hinweis ? ' ' + esc(String(r.hinweis).slice(0, 250)) : ''}</p><div>${R.map((x, i) => {
    const old = duty(x.d, p).map(y => y.n || typ(y.t).n).join(' und ');
    return `<div class="rv"><input type="checkbox" id="rc${i}" ${x.on ? 'checked' : ''} aria-label="${esc(long(x.d))} übernehmen"><b>${WD[wd(x.d)]}<small>${+x.d.slice(8)}.${+x.d.slice(5, 7)}.</small></b><select id="rt${i}" aria-label="Dienstart">${types().map(t => `<option value="${esc(t.id)}"${t.id === x.t ? ' selected' : ''}>${esc(t.id === 'so' && x.n ? x.n : t.n)}</option>`).join('')}</select>${off(x) ? '' : `<div class="two"><input type="time" id="rs${i}" value="${x.s}" aria-label="Beginn"><input type="time" id="re${i}" value="${x.e}" aria-label="Ende"></div>`}${x.f ? `<p>${esc(x.f)}</p>` : ''}${x.w ? `<p class="w">${esc(x.w)}</p>` : ''}${old ? `<p>Bisher: ${esc(old)}</p>` : ''}${x.g ? '<p>Name steht an diesem Tag nicht im Plan.</p>' : ''}</div>`; }).join('')}</div><button class="go" id="rG">${next ? 'Übernehmen und weiter' : 'In den Kalender übernehmen'}</button>`);
  R.forEach((x, i) => $('rt' + i).onchange = () => { if ($('rs' + i)) [$('rs' + i).value, $('re' + i).value] = times($('rt' + i).value, x.f); });
  $('rG').onclick = () => {
    const by = {}; R.forEach((x, i) => { if (!$('rc' + i).checked) return; const t = $('rt' + i).value, T = typ(t), o = { t, s: T.o ? '' : $('rs' + i)?.value ?? T.s, e: T.o ? '' : $('re' + i)?.value ?? T.e }; if (x.f && !T.o) o.f = x.f; if (x.n && t === 'so') o.n = x.n; (by[x.d] ||= []).push(o); });
    const K = Object.keys(by).sort(); if (!K.length) return next ? next() : toast('Kein Tag ausgewählt.');
    const old = K.map(d => [d, duty(d, p)]);
    for (const d of K) setDuty(d, p, [...by[d], ...duty(d, p).filter(y => y.t === 'nr' && !by[d].some(z => z.t === 'nr'))]);
    ym = K[0].slice(0, 7); draw(); if (next) return next(); close(); toast(`${K.length} ${K.length === 1 ? 'Tag' : 'Tage'} übernommen`, () => { for (const [d, L] of old) setDuty(d, p, L); });
  };
}


/* ---- Vorschläge ---- */
$('bTips').onclick = () => {
  if (!can()) return; open('tips', 'Vorschläge', `<div id="tL" style="display:grid;gap:14px"></div>`); window.tipList();
  $('tL').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; const t = tips(me).find(x => x.id === b.dataset.id); if (!t) return;
    if (b.dataset.k === 'no') { hidden.add(t.id); ls.set('hide', [...hidden].slice(-200).join(' ')); return draw(); }
    if (t.imp) return window.planSheet(); if (t.add) return addEv(t.add); ym = t.day.slice(0, 7); if (t.plan) who = 'b'; draw(); const w = who; daySheet(t.day); if (t.plan) $('yP').children[2].click(); else who = w; };
};
window.tipList = () => { if (!$('tL')) return; const L = tips(me).filter(t => !hidden.has(t.id)); const m3 = d => MON[d.slice(5, 7) - 1].slice(0, 3), dm = d => +d.slice(8) + '. ' + m3(d), W = d => WD[wd(d)];
  const range = t => t.n < 2 ? dm(t.a) : t.a.slice(0, 7) === t.z.slice(0, 7) ? `${+t.a.slice(8)}. bis ${dm(t.z)}` : `${dm(t.a)} bis ${dm(t.z)}`;
  const tile = t => `<button class="fr" data-k="go" data-id="${esc(t.id)}"><b>${range(t)}</b><small>${t.n < 2 ? W(t.a) + ', 1 Tag' : `${W(t.a)} bis ${W(t.z)}, ${t.n} Tage`}</small></button>`;
  const row = t => `<div class="tr"><div><b>${esc(t.t)}</b><p>${esc(t.u)}</p></div><button class="ta" data-k="go" data-id="${esc(t.id)}">${t.imp ? 'Plan lesen' : t.add ? 'Eintragen' : 'Öffnen'}</button><button class="ib" data-k="no" data-id="${esc(t.id)}" aria-label="Ausblenden">${ico('x', 18)}</button></div>`;
  const sec = (h, A, f, c) => A.length ? `<section><h3>${h}</h3><div class="${c}">${A.map(f).join('')}</div></section>` : '';
  $('tL').innerHTML = sec('Gemeinsam frei', L.filter(t => t.plan), tile, 'frs') + sec('Zu erledigen', L.filter(t => t.imp || t.add), row, 'trs') + sec('Achtung', L.filter(t => !t.plan && !t.imp && !t.add), row, 'trs') || '<p class="dim">Gerade ist nichts offen. Hier erscheinen Überschneidungen, gemeinsame freie Tage und anstehende Geburtstage.</p>'; };
}
