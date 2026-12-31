/* Dateiablage: Dienstpläne und andere Dateien, für beide sichtbar. Große Dateien gehen in Stücken zum Server. */
{
const PART = 1400000, MAXF = 25 * 1048576, KINDS = [['plan', 'Dienstpläne'], ['sonst', 'Weitere Dateien']];
const OK = /\.(jpe?g|png|webp|pdf|xlsx|xls|csv|ods|docx|txt)$/i, MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', csv: 'text/csv', txt: 'text/plain' };
const NET = 'Das hat nicht geklappt. Prüfe die Verbindung und versuch es noch einmal.';
const extOf = n => n.split('.').pop().toLowerCase(), size = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';
const day = t => { const d = new Date(t * 1000); return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`; };
let kind = 'plan', L = [], run = 0;

async function call(path, body, raw) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 60000);
  try {
    const r = await fetch('api/files' + path, { cache: 'no-store', signal: c.signal, headers: { 'X-Kalender': '1' }, ...(body === undefined ? {} : { method: 'POST', body: raw ? body : JSON.stringify(body) }) });
    if (r.status === 401) { location.reload(); throw NET; }
    if (r.status === 507) throw 'Die Ablage ist voll. Lösche zuerst alte Dateien.';
    if (!r.ok) throw NET; return await r.json();
  } catch (e) { throw typeof e === 'string' ? e : NET; } finally { clearTimeout(t); }
}
/* iPhone-Fotos im HEIC-Format werden zu JPEG, damit sie überall lesbar sind */
async function ready_(f) {
  let n = f.name || 'Datei', b = f;
  if (/\.hei[cf]$/i.test(n) || /hei[cf]/.test(f.type)) {
    const u = URL.createObjectURL(f);
    try { const i = new Image(); i.src = u; await i.decode(); const s = Math.min(1, 3600 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = i.naturalWidth * s; c.height = i.naturalHeight * s; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); b = await new Promise((r, j) => c.toBlob(x => x ? r(x) : j(), 'image/jpeg', .9)); n = n.replace(/\.\w+$/, '') + '.jpg'; }
    catch { throw `„${n}“ lässt sich nicht als Bild lesen.`; } finally { URL.revokeObjectURL(u); }
  } else if (!OK.test(n) && /^image\/(jpeg|png|webp)$/.test(f.type)) n += '.' + f.type.split('/')[1];
  if (!OK.test(n)) throw `„${n}“ kann ich nicht ablegen. Es gehen Foto, PDF, Excel, Word und Text.`;
  if (b.size > MAXF) throw `„${n}“ ist zu groß. Erlaubt sind 25 MB.`;
  if (!b.size) throw `„${n}“ ist leer.`;
  return { n, b };
}
async function save(f, k, name, step = () => { }) {
  const { n, b } = await ready_(f), ext = extOf(n), base = n.replace(/\.\w+$/, ''), dull = /^(image|img|foto|photo|scan|datei)?[\s_-]*[\d\s_-]*$/i.test(base) || /^[0-9a-f-]{20,}$/i.test(base);
  const { id } = await call('/start', { size: b.size });
  for (let o = 0; o < b.size; o += PART) {
    const send = () => call(`/part?id=${id}&off=${o}`, b.slice(o, o + PART), true);
    try { await send(); } catch { await send(); }
    step(Math.min(1, (o + PART) / b.size));
  }
  return call('/done', { id, ext, kind: k, name: name || (dull ? `${k === 'plan' ? 'Dienstplan' : ext === 'pdf' ? 'Dokument' : 'Foto'} vom ${day(Date.now() / 1000)}` : base) });
}
/* Dienstpläne heißen immer nach Woche und Zeitraum: „KW 1, ab 04.01.-10.01.2027“ */
const mon = d => plus(d, -((wd(d) + 6) % 7)), dd = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
function planName(D) {
  let a = D[0], z = D.at(-1); if (diff(mon(a), z) < 7) { a = mon(a); z = plus(a, 6); }
  const k = week(a), l = week(z); return `KW ${k === l ? k : k + '-' + l}, ab ${dd(a)}-${dd(z)}${z.slice(0, 4)}`;
}
/* Diese Woche zuerst, dann die kommenden, zuletzt die vergangenen */
const weekList = () => { const M = mon(today()); return Array.from({ length: 27 }, (_, i) => plus(M, (i < 17 ? i : 16 - i) * 7)); };
/* Andere Dateien heißen nach ihrem Termin: „Gerichtstermin AG Bonn, 26.02.2027“ */
const dated = (t, a, z) => { const n = String(t).split(',')[0].replace(/^GT\b/, 'Gerichtstermin').trim().slice(0, 55), y = d => d.slice(0, 4); return `${n}, ${z && z > a ? `${dd(a)}${y(a) === y(z) ? '' : y(a)}-${dd(z)}${y(z)}` : dd(a) + y(a)}`; };
function dates() {
  const A = plus(today(), -90), Z = plus(today(), 400), M = new Map(), add = (n, d) => { if (!M.has(n)) M.set(n, d); };
  for (const v of Object.values(S.ev)) if (!v.r && !/geburtstag/i.test(v.t) && v.s >= A && v.s <= Z) add(dated(v.t, v.s, v.e), v.s);
  for (let d = A; d <= Z; d = plus(d, 1)) for (const p of ['d', 'j']) for (const x of duty(d, p)) if (x.t === 'so' && x.n) add(dated(x.n, d), d);
  const T = today(), L = [...M].sort((a, b) => a[1].localeCompare(b[1])); return [...L.filter(x => x[1] >= T), ...L.filter(x => x[1] < T).reverse()].map(x => x[0]);
}
const opts = (A, v) => A.map(n => `<option value="${esc(n)}"${n === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
async function suggest(file) {
  const r = await window.askFile(file, 'Es geht nur um einen passenden Namen für diese Datei. Liefere genau einen Eintrag: den wichtigsten Termin oder Zeitraum, um den es im Dokument geht, auch wenn er vergangen ist, nicht das Datum des Schreibens. titel = kurzer, logischer Name des Dokuments ohne Datum, höchstens 40 Zeichen, z. B. Ladung AG Bonn oder Trainingsplan. datum = Tag des Termins oder erster Tag des Zeitraums, bis_datum = letzter Tag eines Zeitraums. Keine Namen fremder Personen im titel. wiederholung weglassen.');
  if (!r) return ''; const x = (r.termine || []).find(x => isD(x?.datum) && x.titel); if (!x) throw 'Claude hat in der Datei kein Datum gefunden.';
  return dated(x.titel, x.datum, isD(x.bis_datum) ? x.bis_datum : '');
}
/* Aus „Einlesen“: ablegen, oder einen schon abgelegten Plan passend umbenennen */
window.fileKeep = async (files, days, id) => {
  const seq = days.filter(isD), D = [...seq].sort(), W = [...new Set(seq.map(mon))]; if (id && !D.length) return;
  try {
    if (id) return await call('/set', { id, name: planName(D) });
    for (const [i, f] of files.entries()) {
      const n = !D.length ? '' : files.length === 1 ? planName(D) : W.length === files.length ? planName([W[i]]) : `${planName(D)}, Teil ${i + 1}`, r = await save(f, 'plan', n);
      if (r.dup && n && r.dup !== n) await call('/set', { id: r.id, name: n });
    }
  } catch (e) { toast('Der Plan wurde nicht abgelegt. ' + e); }
};

$('bFiles').innerHTML = ico('file', 20) + '<span>Dateien</span>';
$('bFiles').onclick = () => can() && sheet();
function sheet() {
  run++;
  open('files', 'Dateien', `${seg('fK', KINDS, kind)}<button class="drop fd" id="fB">${ico('file', 26)}<span id="fT"></span><small>Foto, PDF, Excel oder Word bis 25 MB</small></button><input type="file" id="fI" multiple hidden accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv,.ods,.docx,.txt"><div id="fW" class="fw" hidden></div><p class="err" id="fE" role="alert" hidden></p><div id="fL" class="li"><p class="dim">Wird geladen</p></div>`);
  const lab = () => $('fT').textContent = kind === 'plan' ? 'Dienstplan ablegen' : 'Datei ablegen', err = t => { if ($('fE')) { $('fE').textContent = t; $('fE').hidden = !t; } };
  lab(); segOn('fK', v => { kind = v; lab(); err(''); $('fW').hidden = true; $('fB').hidden = false; list(); });
  $('fB').onclick = () => $('fI').click();
  $('fI').onchange = () => { const F = [...$('fI').files]; $('fI').value = ''; err(''); if (F.length) kind === 'plan' ? weeks(F) : names_(F); };
  const names_ = F => {
    const D = dates(), off = () => { $('fW').hidden = true; $('fB').hidden = false; };
    $('fW').innerHTML = F.map((f, i) => `<label>${F.length > 1 ? esc(f.name) : 'Wie soll die Datei heißen?'}<select id="fw${i}"><option value="">Name der Datei behalten</option><option value="*">Claude liest den Namen aus (ein paar Cent)</option>${D.length ? `<optgroup label="Nach Termin benennen">${opts(D)}</optgroup>` : ''}</select></label>`).join('') + '<button class="go" id="fG">Ablegen</button><button class="se" id="fX">Abbrechen</button>'; $('fW').onchange = null;
    $('fW').hidden = false; $('fB').hidden = true; $('fX').onclick = off; $('fG').onclick = () => { const N = F.map((f, i) => $('fw' + i).value); off(); put(F, N); };
  };
  /* Dienstpläne: die Woche wird immer selbst gewählt. Ein Vorschlag sähe aus, als wäre der Plan gelesen worden. */
  const weeks = F => {
    const O = weekList(), U = F.map(f => f.type.startsWith('image/') ? URL.createObjectURL(f) : '');
    $('fW').innerHTML = '<p>Welche Woche zeigt der Plan?</p>' + F.map((f, i) => `<div class="fp">${U[i] ? `<img src="${U[i]}" alt="">` : `<span class="ft">${esc(extOf(f.name || '').slice(0, 4))}</span>`}<label>${esc(f.name || 'Foto')}<select id="fw${i}"><option value="">Woche auswählen</option>${O.map(d => `<option value="${d}">${planName([d])}</option>`).join('')}</select></label></div>`).join('') + '<div class="fw" id="fO" hidden><p id="fOt"></p>' + seg('fOc', [['b', 'Beide behalten'], ['r', 'Alten ersetzen']], 'b') + '<p class="dim" id="fOd"></p></div><button class="go" id="fG">Ablegen</button><button class="se" id="fX">Abbrechen</button>';
    $('fW').hidden = false; $('fB').hidden = true;
    /* Gibt es die Woche schon: ersetzen anbieten, sonst bleibt der alte Plan als älterer Stand */
    const names = () => F.map((f, i) => $('fw' + i).value).map(d => d && planName([d])), old = () => L.filter(x => x.kind === 'plan' && names().includes(x.name));
    const look = () => { const O = old(); $('fG').disabled = names().includes(''); $('fO').hidden = !O.length; const K = [...new Set(O.map(x => x.name.split(',')[0]))]; $('fOt').textContent = `${K.join(' und ')} ${K.length > 1 ? 'liegen' : 'liegt'} schon in der Ablage.`; };
    const say = v => $('fOd').textContent = v === 'r' ? 'Der alte Plan wird endgültig gelöscht.' : 'Der alte Plan bleibt als „Älterer Stand“ erhalten.';
    say('b'); segOn('fOc', say);
    look(); $('fW').onchange = e => { if (e.target.tagName === 'SELECT') look(); };
    const off = () => { $('fW').hidden = true; $('fB').hidden = false; for (const u of U) if (u) URL.revokeObjectURL(u); };
    $('fX').onclick = off; $('fG').onclick = () => { const N = names(), O = segV('fOc') === 'r' ? old() : []; off(); put(F, N, O); };
  };
  const put = async (F, N, O = []) => {
    const k = kind, b = $('fB'), dup = [], keep = new Set(); b.disabled = true;
    try { for (const [i, f] of F.entries()) { const ask = N[i] === '*', r = await save(f, k, ask ? '' : N[i] || '', p => { if ($('fT')) $('fT').textContent = `${F.length > 1 ? `Datei ${i + 1} von ${F.length}, ` : ''}${Math.round(p * 100)} %`; }); keep.add(r.id); if (r.dup) dup.push(r.dup);
        if (ask && !r.dup) { if ($('fT')) $('fT').textContent = 'Name wird gelesen'; const n = await suggest(f); if (n) await call('/set', { id: r.id, name: n }); } }
      for (const x of O) if (!keep.has(x.id)) await call('/del', { id: x.id });
      const n = F.length - dup.length; toast([n ? n > 1 ? `${n} Dateien abgelegt` : 'Datei abgelegt' : '', dup.length ? `Schon in der Ablage: ${[...new Set(dup)].join('; ')}` : ''].filter(Boolean).join('. ')); }
    catch (e) { err(typeof e === 'string' ? e : NET); }
    if (view === 'files' && $('fT')) { b.disabled = false; lab(); load(); }
  };
  $('fL').onclick = e => { const b = e.target.closest('[data-f]'); if (b) show(L.find(f => f.id === b.dataset.f)); };
  load();
}
async function load() { const m = run; try { L = (await call('')).files; if (m === run && view === 'files') list(); } catch (e) { if (m === run && view === 'files') $('fL').innerHTML = `<p class="err">${esc(e)}</p>`; } }
function list() {
  if (!$('fL')) return; const A = L.filter(f => f.kind === kind);
  /* Mehrere Fotos desselben Plans, kurz nacheinander abgelegt, gehören zusammen */
  const top = {}, old = f => f.kind === 'plan' && (top[f.name] ??= f.t) - f.t > 600;
  $('fL').innerHTML = A.map(f => `<button class="it" data-f="${esc(f.id)}"><span class="ft">${esc(f.ext === 'jpeg' ? 'jpg' : f.ext)}</span><span>${esc(f.name)}<small>${day(f.t)}, ${esc(PN[f.p])}, ${size(f.size)}${old(f) ? '<br>Älterer Stand' : ''}</small></span>${ico('next', 18)}</button>`).join('') || `<p class="dim">${kind === 'plan' ? 'Noch kein Dienstplan abgelegt.' : 'Noch keine Datei abgelegt.'}</p>`;
}

/* ---- Ansehen ---- */
async function pages(blob, box, alive) {
  const P = await import('./pdfjs.js'); P.GlobalWorkerOptions.workerSrc = new URL('pdfjs-worker.js', document.baseURI).href;
  const task = P.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }), pdf = await task.promise, n = Math.min(pdf.numPages, 20);
  for (let i = 1; i <= n && alive(); i++) {
    const g = await pdf.getPage(i), v = g.getViewport({ scale: 1 }), s = Math.min(2400 / Math.max(v.width, v.height), 4), vp = g.getViewport({ scale: s }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await g.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); c.width = c.height = 0;
    if (alive()) pic(box, b, `Seite ${i}`);
  }
  if (alive() && pdf.numPages > n) box.insertAdjacentHTML('beforeend', `<p class="dim">Hier siehst du die ersten ${n} von ${pdf.numPages} Seiten.</p>`);
  task.destroy();
}
let urls = [];
const pic = (box, b, alt) => { const u = URL.createObjectURL(b), i = new Image(); urls.push(u); i.src = u; i.alt = alt; box.append(i); };
function show(f) {
  if (!f) return; const m = ++run, alive = () => m === run && view === 'file'; let blob = null, z = 1; for (const u of urls) URL.revokeObjectURL(u); urls = [];
  const see = /^(jpe?g|png|webp|pdf)$/.test(f.ext), N = weekList().map(d => planName([d]));
  open('file', f.name, `<div class="fb"><button class="se" id="oB">${ico('prev', 20)}Alle Dateien</button><span class="sp"></span>${see ? '<button class="se" id="oM" aria-label="Verkleinern">−</button><button class="se" id="oP" aria-label="Vergrößern">+</button>' : ''}</div>
   <div class="fv" id="oV" tabindex="0" aria-label="Ansicht"><div id="oW"><p class="dim">Wird geladen</p></div></div><p class="err" id="oE" role="alert" hidden></p>
   ${f.kind === 'plan' ? '<button class="go" id="oR" disabled>Dienste daraus einlesen</button>' : ''}<button class="se" id="oS" disabled>Teilen oder sichern</button>
   ${f.kind === 'plan' ? `<label>Woche des Plans<select id="oK">${N.includes(f.name) ? '' : `<option value="" selected>${esc(f.name)}</option>`}${N.map(n => `<option${n === f.name ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : `<form class="q" id="oF"><input id="oN" value="${esc(f.name)}" maxlength="80" aria-label="Name der Datei"><button class="se">Umbenennen</button></form><label>Nach Termin benennen<select id="oT"><option value="">Termin auswählen</option>${opts(dates(), f.name)}</select></label><button class="se" id="oA" disabled>Claude den Namen auslesen lassen</button><p class="dim" style="font-size:14px;margin-top:-6px">Das kostet ein paar Cent. Nach Termin benennen ist kostenlos.</p>`}<button class="del" id="oD">Datei löschen</button>`);
  const err = t => { if (alive()) { $('oE').textContent = t; $('oE').hidden = false; } }, zoom = n => { const v = $('oV'), x = (v.scrollLeft + v.clientWidth / 2) / v.scrollWidth, y = (v.scrollTop + v.clientHeight / 2) / v.scrollHeight; z = Math.max(1, Math.min(5, n)); $('oW').style.width = z * 100 + '%'; v.scrollLeft = x * v.scrollWidth - v.clientWidth / 2; v.scrollTop = y * v.scrollHeight - v.clientHeight / 2; };
  $('oB').onclick = sheet; if (see) { $('oM').onclick = () => zoom(z / 1.5); $('oP').onclick = () => zoom(z * 1.5); }
  const file = () => new File([blob], f.name.replace(/[\/\\:]/g, '-') + '.' + f.ext, { type: blob.type });
  $('oS').onclick = async () => { const x = file(); try { if (navigator.canShare?.({ files: [x] })) return await navigator.share({ files: [x] }); } catch (e) { if (e.name === 'AbortError') return; } const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = x.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 30000); };
  if ($('oR')) $('oR').onclick = () => window.planSheet([file()], f.id);
  const rename = async n => { if (!n || n === f.name || !can()) return; try { await call('/set', { id: f.id, name: n }); f.name = n; if (alive()) { $('dT').textContent = n; if ($('oN')) $('oN').value = n; } toast('Umbenannt'); } catch (x) { err(x); } };
  if ($('oK')) $('oK').onchange = () => rename($('oK').value); else $('oF').onsubmit = e => { e.preventDefault(); rename($('oN').value.trim()); };
  if ($('oT')) $('oT').onchange = () => rename($('oT').value);
  if ($('oA')) $('oA').onclick = async () => { if (!can()) return; const b = $('oA'); b.disabled = true; b.textContent = 'Wird gelesen'; try { const n = await suggest(file()); if (n) await rename(n); } catch (x) { err(typeof x === 'string' ? x : NET); } if (alive()) { b.disabled = false; b.textContent = 'Claude den Namen auslesen lassen'; } };
  let sure = false; $('oD').onclick = async () => { if (!can()) return; if (!sure) { sure = true; $('oD').textContent = 'Wirklich löschen? Das geht nicht rückgängig.'; setTimeout(() => { sure = false; if (alive()) $('oD').textContent = 'Datei löschen'; }, 5000); return; } try { await call('/del', { id: f.id }); if (alive()) sheet(); toast('Datei gelöscht'); } catch (x) { err(x); } };
  (async () => {
    try { const r = await fetch('api/files/' + f.id, { headers: { 'X-Kalender': '1' } }); if (!r.ok) throw 0; blob = new Blob([await r.arrayBuffer()], { type: MIME[f.ext] || 'application/octet-stream' }); } catch { if (alive()) $('oW').innerHTML = ''; return err('Die Datei lässt sich gerade nicht laden.'); }
    if (!alive()) return; $('oS').disabled = false; for (const i of ['oR', 'oA']) if ($(i)) $(i).disabled = false; const w = $('oW'); w.innerHTML = '';
    if (!see) { w.innerHTML = '<p class="dim">Eine Vorschau gibt es nur für Fotos und PDF. Über „Teilen oder sichern“ kannst du die Datei öffnen.</p>'; return; }
    try { if (f.ext === 'pdf') await pages(blob, w, alive); else pic(w, blob, f.name); } catch { err('Die Vorschau klappt nicht. Über „Teilen oder sichern“ kannst du die Datei öffnen.'); }
  })();
}
}
