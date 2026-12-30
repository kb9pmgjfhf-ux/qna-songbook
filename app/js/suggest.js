// Setlist suggestion: picks songs by labels, tempo, language and status until the
// wanted length per set is reached. Rarely played songs come first. The result is a
// normal setlist that you then adjust in the editor.

import * as db from './db.js';
import { withLiveTimes, seconds } from './livetimes.js';
import { esc, toast, formatDuration, STATUS, newId } from './util.js';

const KEY = 'qna.suggest';
const UNKNOWN_SEC = 210;              // songs without length count 3:30
const TEMPI = ['Ruhig', 'Mittel', 'Uptempo'];
const PRESETS = {
  Trauung: { tags: ['Trauung'], tempo: ['Ruhig'], sets: 1, minutes: 20, order: 'gemischt' },
  Sektempfang: { tags: ['Sektempfang'], tempo: ['Ruhig', 'Mittel'], sets: 1, minutes: 60, order: 'gemischt' },
  Party: { tags: ['Party', 'Mitsingen'], tempo: ['Mittel', 'Uptempo'], sets: 3, minutes: 45, order: 'steigernd' },
  Kneipe: { tags: ['Kneipe', 'Party', 'Mitsingen'], tempo: [], sets: 2, minutes: 45, order: 'steigernd' },
};
const DEFAULTS = {
  preset: 'Party', name: '', tags: PRESETS.Party.tags, skipTags: ['Heikler Text'], tempo: PRESETS.Party.tempo,
  language: [], status: ['0'], sets: 3, minutes: 45, order: 'steigernd',
};

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}

function shuffleWeighted(list, plays) {
  // fewer plays in recent gigs -> earlier; random within that
  return list.map((s) => ({ s, k: Math.random() / (1 + (plays.get(s.id) || 0)) }))
    .sort((a, b) => b.k - a.k).map((x) => x.s);
}

function arrange(songs, order) {
  const rank = (s) => { const i = TEMPI.indexOf(s.tempo); return i < 0 ? 1 : i; };
  if (order === 'steigernd') return [...songs].sort((a, b) => rank(a) - rank(b));
  // mixed: never the same tempo twice in a row if it can be avoided
  const pools = TEMPI.map((_, i) => songs.filter((s) => rank(s) === i));
  const out = [];
  let last = -1;
  while (out.length < songs.length) {
    const choices = pools.map((p, i) => ({ p, i })).filter((x) => x.p.length)
      .sort((a, b) => (a.i === last) - (b.i === last) || b.p.length - a.p.length);
    const pick = choices[0];
    out.push(pick.p.shift());
    last = pick.i;
  }
  return out;
}

function buildSuggestion(songs, opt, plays) {
  const has = (s, list) => list.some((t) => (s.tags || []).includes(t));
  const candidates = songs.filter((s) => opt.status.includes(String(s.status ?? '')))
    .filter((s) => !opt.tags.length || has(s, opt.tags))
    .filter((s) => !has(s, opt.skipTags))
    .filter((s) => !opt.tempo.length || opt.tempo.includes(s.tempo))
    .filter((s) => !opt.language.length || opt.language.includes(s.language));
  const pool = shuffleWeighted(candidates, plays);
  const target = opt.minutes * 60;
  const sets = [];
  for (let i = 0; i < opt.sets; i++) {
    const picked = [];
    let sec = 0;
    while (pool.length && sec < target - 90) {
      // take the first song that does not overshoot the set by more than 2 minutes
      const idx = pool.findIndex((s) => sec + (seconds(s) || UNKNOWN_SEC) <= target + 120);
      if (idx < 0) break;
      const [s] = pool.splice(idx, 1);
      picked.push(s);
      sec += seconds(s) || UNKNOWN_SEC;
    }
    sets.push({ name: `Set ${i + 1}`, songs: arrange(picked, opt.order), sec });
  }
  return { sets, candidates: candidates.length, short: sets.some((s) => s.sec < target - 90) };
}

export async function suggestView(view) {
  const [songs, sessions] = await Promise.all([db.getAll('songs').then(withLiveTimes), db.getAll('sessions')]);
  const plays = new Map();
  sessions.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || '')).slice(0, 10)
    .forEach((g) => (g.played || []).forEach((p) => p.songId && plays.set(p.songId, (plays.get(p.songId) || 0) + 1)));
  const allTags = [...new Set(songs.flatMap((s) => s.tags || []))].sort((a, b) => a.localeCompare(b, 'de'));
  const languages = [...new Set(songs.map((s) => s.language).filter(Boolean))].sort();
  const opt = load();
  let result = null;

  const chip = (name, on, attr, label = name) => `<button class="chip ${on ? 'on' : ''}" ${attr}="${esc(name)}">${esc(label)}</button>`;
  const toggle = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };

  function draw() {
    localStorage.setItem(KEY, JSON.stringify(opt));
    // labels that nobody uses yet (e.g. before the label review) would leave the list empty
    result = buildSuggestion(songs, {
      ...opt,
      tags: opt.tags.filter((t) => allTags.includes(t)),
      language: opt.language.filter((l) => languages.includes(l)),   // a value no song has any more
    }, plays);
    const total = result.sets.reduce((n, s) => n + s.sec, 0);
    view.innerHTML = `
      <a href="#/setlists" class="back">‹ Setlists</a>
      <h1>Setlist-Vorschlag</h1>
      <p class="muted">Die App stellt Songs nach euren Vorgaben zusammen, selten gespielte zuerst.
        Danach im Editor wie gewohnt anpassen.</p>
      <div class="card rep-form">
        <div><span class="muted small">Anlass (füllt die Vorgaben)</span>
          <div class="chips">${Object.keys(PRESETS).map((p) => chip(p, opt.preset === p, 'data-preset')).join('')}</div></div>
        ${allTags.length ? `
        <div><span class="muted small">Songs mit einem dieser Labels (keins gewählt = alle)</span>
          <div class="chips">${allTags.map((t) => chip(t, opt.tags.includes(t), 'data-tag')).join('')}</div></div>
        <div><span class="muted small">Ohne diese Labels</span>
          <div class="chips">${allTags.map((t) => chip(t, opt.skipTags.includes(t), 'data-skip')).join('')}</div></div>`
        : '<div class="notice">Noch keine Labels in der Bibliothek – der Vorschlag nutzt dann nur Tempo, Sprache und Status.</div>'}
        <div><span class="muted small">Tempo (keins gewählt = alle)</span>
          <div class="chips">${TEMPI.map((t) => chip(t, opt.tempo.includes(t), 'data-tempo')).join('')}</div></div>
        <div><span class="muted small">Sprache (keine gewählt = alle)</span>
          <div class="chips">${languages.map((t) => chip(t, opt.language.includes(t), 'data-lang')).join('')}</div></div>
        <div><span class="muted small">Status</span>
          <div class="chips">${Object.entries(STATUS).map(([k, v]) => chip(k, opt.status.includes(k), 'data-status', v.label)).join('')}</div></div>
        <div class="sug-row">
          <label>Sets <input class="info-input" type="number" min="1" max="5" data-num="sets" value="${opt.sets}"></label>
          <label>Minuten pro Set <input class="info-input" type="number" min="5" max="120" step="5" data-num="minutes" value="${opt.minutes}"></label>
        </div>
        <div><span class="muted small">Reihenfolge im Set</span>
          <div class="segmented">
            <button data-order="steigernd" class="${opt.order === 'steigernd' ? 'on' : ''}">Steigernd (ruhig → Uptempo)</button>
            <button data-order="gemischt" class="${opt.order === 'gemischt' ? 'on' : ''}">Abwechselnd</button></div></div>
      </div>

      <div class="title-row"><h2>${result.sets.reduce((n, s) => n + s.songs.length, 0)} Songs · ${formatDuration(total)}
          <span class="muted small">(aus ${result.candidates} passenden)</span></h2>
        <span class="btn-row tight"><button class="btn" id="sug-again">Neu würfeln</button>
          <button class="btn primary" id="sug-save" ${result.sets.some((s) => s.songs.length) ? '' : 'disabled'}>Als Setlist anlegen</button></span></div>
      ${result.short ? '<div class="notice">Nicht genug passende Songs für die gewünschte Länge. Mehr Labels, Tempi oder Status zulassen.</div>' : ''}
      ${result.sets.map((set) => `
        <div class="card">
          <b>${esc(set.name)}</b> <span class="muted">· ${set.songs.length} Songs · ${formatDuration(set.sec)}</span>
          <ol class="sug-list">${set.songs.map((s) => `<li>${esc(s.title)} <span class="muted">${esc(s.artist)}${s.tempo ? ` · ${esc(s.tempo)}` : ''}${seconds(s) ? '' : ' · Länge ?'}</span></li>`).join('')}</ol>
        </div>`).join('')}`;
    bind();
  }

  function bind() {
    const on = (sel, fn) => view.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => { fn(b); draw(); }));
    on('[data-preset]', (b) => {
      const p = PRESETS[b.dataset.preset];
      Object.assign(opt, { preset: b.dataset.preset, tags: [...p.tags], tempo: [...p.tempo], sets: p.sets, minutes: p.minutes, order: p.order });
    });
    on('[data-tag]', (b) => toggle(opt.tags, b.dataset.tag));
    on('[data-skip]', (b) => toggle(opt.skipTags, b.dataset.skip));
    on('[data-tempo]', (b) => toggle(opt.tempo, b.dataset.tempo));
    on('[data-lang]', (b) => toggle(opt.language, b.dataset.lang));
    on('[data-status]', (b) => toggle(opt.status, b.dataset.status));
    on('[data-order]', (b) => { opt.order = b.dataset.order; });
    on('#sug-again', () => {});
    view.querySelectorAll('[data-num]').forEach((el) => el.addEventListener('change', () => {
      const n = parseInt(el.value, 10);
      if (n > 0) opt[el.dataset.num] = n;
      draw();
    }));
    view.querySelector('#sug-save').addEventListener('click', async () => {
      const list = {
        id: newId('L'),
        name: `${opt.preset || 'Vorschlag'} ${new Date().toLocaleDateString('de-DE')}`,
        date: null,
        sets: result.sets.map((s) => ({ name: s.name, songIds: s.songs.map((x) => x.id) })),
      };
      await db.put('setlists', list);
      toast('Setlist angelegt – jetzt anpassen und umbenennen.');
      location.hash = `#/setlist/${list.id}`;
    });
  }

  draw();
}
