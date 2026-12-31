/* Dienste übernehmen und Vorschläge */
{
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z]+/g, ' ').trim();
const same = (a, b) => { const x = norm(a).split(' '), y = norm(b.replace(/\(.*?\)/g, '')).split(' '); return !!x[0] && x.every(w => y.includes(w)); };
const cap = s => String(s ?? '').trim().slice(0, 60);


/* Claude liest das Foto im Chat und gibt die Dienste als Text zurück; hier wird er eingefügt und geprüft */
$('bPlan').onclick = () => can() && planSheet();
window.planSheet = () => {
  let p = me; const N = () => S.conf.names || {};
  open('plan', 'Dienstplan übernehmen', `<p class="dim">Schick das Foto vom Plan an Claude und bitte um die Dienste für den Kalender. Füge die Antwort hier ein.</p>${seg('lP', PS.slice(0, 2), p)}<label>Name im Plan<input id="lN" value="${esc(N()[p])}" placeholder="Nachname, genau wie im Plan" autocomplete="off"></label><label>Text von Claude<textarea id="lX" style="min-height:150px" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><p class="err" id="lE" role="alert" hidden></p><button class="go" id="lG">Dienste prüfen</button>`);
  segOn('lP', v => { p = v; $('lN').value = N()[p] || ''; });
  $('lG').onclick = () => {
    const er = t => { $('lE').textContent = t; $('lE').hidden = false; }, name = $('lN').value.trim(), x = $('lX').value; if (!name) return er('Trag ein, wie der Name im Plan steht.');
    let r; try { r = JSON.parse(x.slice(x.indexOf('{'), x.lastIndexOf('}') + 1).replace(/[\u201c\u201d\u201e]/g, '"')); } catch { return er('Der Text ist nicht vollständig. Kopiere ihn noch einmal ganz.'); }
    if (!Array.isArray(r.dienste)) return er('In dem Text stehen keine Dienste.');
    if (N()[p] !== name) setConf({ names: { ...N(), [p]: name } }); review(r, p, name);
  };
};
function review(r, p, name) {
  const R = [], seen = new Set(), D = new Set((Array.isArray(r?.tage) ? r.tage : []).filter(isD));
  for (const x of Array.isArray(r?.dienste) ? r.dienste : []) {
    if (!isD(x?.datum)) continue; const t = types().some(t => t.id === x.art) ? x.art : 'so', n = t === 'so' ? cap(x.titel) : '', k = x.datum + t + n; if (seen.has(k)) continue; seen.add(k); D.add(x.datum);
    const ok = same(name, String(x.name_gelesen || '')), f = [cap(x.funktion), cap(x.wagen)].filter(Boolean).join(' ').slice(0, 16);
    const [ts, te] = times(t, f);
    R.push({ d: x.datum, t, n, f: t === 'so' ? '' : f, s: isT(x.von) ? x.von : ts, e: isT(x.bis) ? x.bis : isT(x.von) ? '' : te, on: ok && x.sicher !== false, w: !ok ? `Im Plan gelesen: „${cap(x.name_gelesen) || 'unklar'}“. Bitte prüfen.` : x.sicher === false ? 'Schlecht lesbar. Bitte prüfen.' : '' });
  }
  const hit = R.length;
  if (hit) for (const d of D) if (!R.some(x => x.d === d)) R.push({ d, t: 'fr', n: '', f: '', s: '', e: '', on: !duty(d, p).length, w: '', g: 1 });
  R.sort((a, b) => a.d.localeCompare(b.d) || !!typ(a.t).x - !!typ(b.t).x);
  if (!hit) { open('plan', 'Nichts gefunden', `<p>„${esc(name)}“ steht nicht im gelesenen Plan.${r?.hinweis ? ' ' + esc(cap(r.hinweis)) : ''}</p><p class="dim">Prüfe die Schreibweise .</p><button class="go" id="rB">Noch einmal versuchen</button>`); $('rB').onclick = window.planSheet; return; }
  open('review', 'Stimmt das so?', `<p class="dim">${PN[p]}, ${hit} ${hit === 1 ? 'Dienst' : 'Dienste'} gefunden.${r.hinweis ? ' ' + esc(String(r.hinweis).slice(0, 250)) : ''}</p><div>${R.map((x, i) => {
    const old = duty(x.d, p).map(y => y.n || typ(y.t).n).join(' und ');
    return `<div class="rv"><input type="checkbox" id="rc${i}" ${x.on ? 'checked' : ''} aria-label="${esc(long(x.d))} übernehmen"><b>${WD[wd(x.d)]}<small>${+x.d.slice(8)}.${+x.d.slice(5, 7)}.</small></b><select id="rt${i}" aria-label="Dienstart">${types().map(t => `<option value="${esc(t.id)}"${t.id === x.t ? ' selected' : ''}>${esc(t.id === 'so' && x.n ? x.n : t.n)}</option>`).join('')}</select>${off(x) ? '' : `<div class="two"><input type="time" id="rs${i}" value="${x.s}" aria-label="Beginn"><input type="time" id="re${i}" value="${x.e}" aria-label="Ende"></div>`}${x.f ? `<p>${esc(x.f)}</p>` : ''}${x.w ? `<p class="w">${esc(x.w)}</p>` : ''}${old ? `<p>Bisher: ${esc(old)}</p>` : ''}${x.g ? '<p>Name steht an diesem Tag nicht im Plan.</p>' : ''}</div>`; }).join('')}</div><button class="go" id="rG">In den Kalender übernehmen</button>`);
  R.forEach((x, i) => $('rt' + i).onchange = () => { if ($('rs' + i)) [$('rs' + i).value, $('re' + i).value] = times($('rt' + i).value, x.f); });
  $('rG').onclick = () => {
    const by = {}; R.forEach((x, i) => { if (!$('rc' + i).checked) return; const t = $('rt' + i).value, T = typ(t), o = { t, s: T.o ? '' : $('rs' + i)?.value ?? T.s, e: T.o ? '' : $('re' + i)?.value ?? T.e }; if (x.f && !T.o) o.f = x.f; if (x.n && t === 'so') o.n = x.n; (by[x.d] ||= []).push(o); });
    const K = Object.keys(by).sort(); if (!K.length) return toast('Kein Tag ausgewählt.');
    const old = K.map(d => [d, duty(d, p)]);
    for (const d of K) setDuty(d, p, [...by[d], ...duty(d, p).filter(y => y.t === 'nr' && !by[d].some(z => z.t === 'nr'))]);
    ym = K[0].slice(0, 7); draw(); close(); toast(`${K.length} ${K.length === 1 ? 'Tag' : 'Tage'} übernommen`, () => { for (const [d, L] of old) setDuty(d, p, L); });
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
