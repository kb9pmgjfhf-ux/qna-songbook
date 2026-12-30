// Library: instant search, combinable filters, song detail with labels and capo editing.
import * as db from './db.js';
import { esc, toast, normalize, formatDuration, STATUS, capoText, newId } from './util.js';
import { ROLES, getRole, setRole, getSheetSize, setSheetSize } from './settings.js';
import { viewFor, transposeKey, instrumentRole, moritzInstrument } from './chords.js';
import { PERSONS, getNote, setNote, splitRemark } from './notes.js';
import { renderSheet, originalKey } from './sheet.js';
import { liveTimes } from './livetimes.js';
import { convertPaste, convertEdited, plainText, countChords } from './paste.js';

const DECADES = ['50er', '60er', '70er', '80er', '90er', '00er', '10er', '20er'];
const TEMPOS = ['Ruhig', 'Mittel', 'Uptempo'];
// Tempo and language have their own fields and filters, so they are no labels.
const SUGGESTED_TAGS = ['Trauung', 'Sektempfang', 'Dinner', 'Erster Tanz', 'Party', 'Mitsingen', 'Kneipe', 'Später Abend', 'Heikler Text'];

// Filter groups: within a group options are OR, between groups AND.
const GROUPS = [
  { key: 'status', label: 'Status', get: (s) => [s.status], order: Object.keys(STATUS),
    name: (v) => STATUS[v]?.label ?? v },
  { key: 'tags', label: 'Labels', get: (s) => s.tags || [] },
  { key: 'tempo', label: 'Tempo', get: (s) => [s.tempo], order: TEMPOS },
  { key: 'language', label: 'Sprache', get: (s) => [s.language] },
  { key: 'decade', label: 'Jahrzehnt', get: (s) => [s.decade], order: DECADES },
  { key: 'vocals', label: 'Gesang', get: (s) => [s.vocals] },
  { key: 'features', label: 'Features', get: (s) => s.features || [] },
  { key: 'moritz', label: 'Moritz spielt', get: (s) => [moritzInstrument(s) === 'gitarre' ? 'Gitarre' : 'Bass'] },
  { key: 'check', label: 'Prüfen', get: (s) => [
      s.capo === null || s.capo === undefined ? 'capo-missing' : null,
      s.capoCheck ? 'capo-unsure' : null,
      s.sheet ? null : 'no-sheet',
    ],
    order: ['capo-missing', 'capo-unsure', 'no-sheet'],
    name: (v) => ({ 'capo-missing': 'Capo nicht hinterlegt', 'capo-unsure': 'Capo unsicher', 'no-sheet': 'Ohne Sheet' })[v] },
];

// Filter state survives switching tabs (and reloads within the session).
const STATE_KEY = 'qna.libraryState';
const state = Object.assign(
  { query: '', filters: {}, sort: 'artist', open: false },
  JSON.parse(sessionStorage.getItem(STATE_KEY) || '{}'),
);
function saveState() {
  sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
}

function values(song, group) {
  return group.get(song).filter((v) => v !== null && v !== undefined && v !== '');
}

function matches(song, { except } = {}) {
  const tokens = normalize(state.query).split(/\s+/).filter(Boolean);
  if (tokens.length) {
    const hay = normalize(`${song.title} ${song.artist}`);
    if (!tokens.every((t) => hay.includes(t))) return false;
  }
  for (const group of GROUPS) {
    if (group.key === except) continue;
    const wanted = state.filters[group.key];
    if (!wanted?.length) continue;
    const have = values(song, group);
    if (!wanted.some((w) => have.includes(w))) return false;
  }
  return true;
}

function sortSongs(list) {
  const key = state.sort === 'title' ? (s) => normalize(s.title) : (s) => normalize(`${s.artist} ${s.title}`);
  return list.sort((a, b) => key(a).localeCompare(key(b), 'de'));
}

function activeFilterCount() {
  return Object.values(state.filters).reduce((n, list) => n + list.length, 0);
}

// ---------- new song ----------

/** Small form for title and artist; everything else is set on the song page. */
function newSong() {
  const box = document.createElement('div');
  box.className = 'sheet-overlay center';
  box.innerHTML = `<form class="add-box dialog" id="new-song-form">
      <h2>Neuer Song</h2>
      <input class="info-input" id="ns-title" placeholder="Titel" required autocomplete="off">
      <input class="info-input" id="ns-artist" placeholder="Interpret" required autocomplete="off">
      <p class="muted small">Capo, Tempo, Labels und das Sheet trägst du danach auf der Songseite ein.</p>
      <div class="btn-row tight"><button class="btn primary">Anlegen</button>
        <button type="button" class="btn" id="ns-cancel">Abbrechen</button></div>
    </form>`;
  document.body.append(box);
  const close = () => box.remove();
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  box.querySelector('#ns-cancel').addEventListener('click', close);
  box.querySelector('#ns-title').focus();
  box.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = box.querySelector('#ns-title').value.trim();
    const artist = box.querySelector('#ns-artist').value.trim();
    if (!title || !artist) return;
    const all = await db.getAll('songs');
    const dupe = all.find((x) => normalize(x.title) === normalize(title) && normalize(x.artist) === normalize(artist));
    if (dupe && !confirm(`„${dupe.title}“ von ${dupe.artist} gibt es schon. Trotzdem neu anlegen?`)) return;
    // Own id scheme for songs made in the app, so two iPads never create the same id.
    const song = {
      id: newId('N'),
      title, artist, status: 'A', capo: null, transpose: 0, tags: [], features: [],
      sheet: null, createdAt: new Date().toISOString(),
    };
    await db.put('songs', song);
    close();
    toast(`„${title}“ angelegt.`);
    sessionStorage.setItem('qna.newSong', song.id);   // song page opens the paste dialog
    location.hash = `#/song/${encodeURIComponent(song.id)}`;
  });
}

// ---------- list view ----------

export async function libraryView(view) {
  sessionStorage.setItem('qna.backTo', '#/bibliothek');
  const songs = await db.getAll('songs');
  if (!songs.length) {
    view.innerHTML = `
      <h1>Bibliothek</h1>
      <div class="empty card">
        <p>Noch keine Songs auf diesem Gerät.</p>
        <a class="btn primary" href="#/einstellungen">Bibliothek importieren</a>
        <button class="btn" id="new-song">+ Song anlegen</button>
      </div>`;
    view.querySelector('#new-song').addEventListener('click', newSong);
    return;
  }

  view.innerHTML = `<div id="lib">
    <div class="lib-head">
      <button class="btn primary" id="new-song" title="Neuen Song anlegen">+ Song</button>
      <input type="search" id="lib-search" class="search" placeholder="Titel oder Interpret suchen …"
             autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
             value="${esc(state.query)}">
      <button class="btn" id="filter-toggle"></button>
    </div>
    <div id="active-filters" class="chips active"></div>
    <div id="filter-panel" class="filter-panel" ${state.open ? '' : 'hidden'}></div>
    <div class="lib-meta">
      <span id="lib-count" class="muted"></span>
      <a href="#/baustellen" class="lib-link">Baustellen</a>
      <a href="#/probe" class="lib-link">Probe</a>
      <label class="muted">Sortieren:
        <select id="lib-sort">
          <option value="artist" ${state.sort === 'artist' ? 'selected' : ''}>Interpret</option>
          <option value="title" ${state.sort === 'title' ? 'selected' : ''}>Titel</option>
        </select>
      </label>
    </div>
    <ul id="song-list" class="song-list"></ul></div>`;

  view.querySelector('#new-song').addEventListener('click', newSong);
  const search = view.querySelector('#lib-search');
  const update = () => renderResults(view, songs);

  search.addEventListener('input', () => {
    state.query = search.value;
    saveState();
    update();
  });
  view.querySelector('#filter-toggle').addEventListener('click', () => {
    state.open = !state.open;
    saveState();
    view.querySelector('#filter-panel').hidden = !state.open;
    update();
  });
  view.querySelector('#lib-sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    saveState();
    update();
  });
  // One handler for all chips (filter panel and active-filter row).
  // Attached to #lib (re-created on every visit), not to #view, so handlers don't pile up.
  view.querySelector('#lib').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-group]');
    if (!chip) return;
    const { group, value } = chip.dataset;
    if (group === '__clear') {
      state.filters = {};
    } else {
      const list = state.filters[group] || [];
      state.filters[group] = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    }
    saveState();
    update();
  });

  update();
  // On the Mac focus the search right away; on the iPad this would pop up the keyboard.
  if (matchMedia('(hover: hover)').matches) search.focus();
}

function renderResults(view, songs) {
  const hits = sortSongs(songs.filter((s) => matches(s)));
  const total = activeFilterCount();

  view.querySelector('#filter-toggle').textContent = total ? `Filter (${total})` : 'Filter';
  view.querySelector('#lib-count').textContent =
    hits.length === songs.length ? `${songs.length} Songs` : `${hits.length} von ${songs.length} Songs`;

  // Active filters as removable chips, always visible.
  const active = [];
  for (const group of GROUPS) {
    for (const v of state.filters[group.key] || []) {
      active.push(`<button class="chip on" data-group="${group.key}" data-value="${esc(v)}">
        ${esc(group.name ? group.name(v) : v)} ✕</button>`);
    }
  }
  if (active.length > 1) active.push('<button class="chip clear" data-group="__clear">Alle entfernen</button>');
  view.querySelector('#active-filters').innerHTML = active.join('');

  // Filter panel with counts (how many songs each option would leave).
  if (state.open) {
    view.querySelector('#filter-panel').innerHTML = GROUPS.map((group) => {
      const base = songs.filter((s) => matches(s, { except: group.key }));
      const counts = new Map();
      for (const s of base) for (const v of new Set(values(s, group))) counts.set(v, (counts.get(v) || 0) + 1);
      const selected = state.filters[group.key] || [];
      for (const v of selected) if (!counts.has(v)) counts.set(v, 0);
      if (!counts.size) return '';
      const opts = [...counts.keys()].sort((a, b) => {
        const ia = group.order ? group.order.indexOf(a) : -1;
        const ib = group.order ? group.order.indexOf(b) : -1;
        if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return String(a).localeCompare(String(b), 'de');
      });
      return `<div class="filter-group">
        <div class="filter-label">${esc(group.label)}</div>
        <div class="chips">${opts.map((v) => `
          <button class="chip ${selected.includes(v) ? 'on' : ''}" data-group="${group.key}" data-value="${esc(v)}">
            ${esc(group.name ? group.name(v) : v)} <span>${counts.get(v)}</span></button>`).join('')}
        </div></div>`;
    }).join('');
  }

  const list = view.querySelector('#song-list');
  if (!hits.length) {
    list.innerHTML = '<li class="empty">Keine Treffer.</li>';
    return;
  }
  list.innerHTML = hits.map((s) => `
    <li><a class="song-row" href="#/song/${encodeURIComponent(s.id)}">
      <span class="song-main">
        <b>${esc(s.title)}</b>
        <span class="muted">${esc(s.artist)}</span>
      </span>
      <span class="song-badges">
        ${s.status && s.status !== '0' ? `<span class="badge status-${esc(s.status)}">${esc(STATUS[s.status]?.label ?? s.status)}</span>` : ''}
        ${(s.tags || []).map((t) => `<span class="badge tag">${esc(t)}</span>`).join('')}
        <span class="badge ${s.capo === null || s.capo === undefined || s.capoCheck ? 'warn' : ''}">${esc(capoText(s.capo))}${s.capoCheck && s.capo != null ? ' ?' : ''}</span>
        ${s.transpose ? `<span class="badge">Tr ${s.transpose > 0 ? '+' : ''}${s.transpose}</span>` : ''}
        ${s.sheet ? '' : '<span class="badge warn">kein Sheet</span>'}
        <span class="dur muted">${esc(formatDuration(s.durationSec))}</span>
      </span>
    </a></li>`).join('');
}

// ---------- song detail ----------

function fretButtons(name, current, { allowUnset }) {
  const opts = [];
  if (allowUnset) opts.push(['', '?']);
  opts.push(['0', 'ohne']);
  for (let i = 1; i <= 9; i++) opts.push([String(i), String(i)]);
  const cur = current === null || current === undefined ? '' : String(current);
  return `<div class="segmented" data-field="${name}">${opts.map(([v, label]) =>
    `<button class="${v === cur ? 'on' : ''}" data-value="${v}">${label}</button>`).join('')}</div>`;
}

/** Only web links (a link from an import file must not run code). */
const safeUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

export async function songView(view, id) {
  const song = await db.get('songs', id);
  if (!song) {
    view.innerHTML = '<div class="empty card">Song nicht gefunden. <a href="#/bibliothek">Zur Bibliothek</a></div>';
    return;
  }
  const allSongs = await db.getAll('songs');
  const live = liveTimes(allSongs, await db.getAll('sessions')).get(song.id);
  const knownTags = [...new Set([...SUGGESTED_TAGS, ...allSongs.flatMap((s) => s.tags || [])])]
    .sort((a, b) => a.localeCompare(b, 'de'));

  const here = location.hash;
  const save = async (message) => {
    song.editedAt = new Date().toISOString();
    await db.put('songs', song);
    if (message) toast(message);
    if (location.hash === here) render();   // not if you already went on to another page
  };

  const backTo = sessionStorage.getItem('qna.backTo') || '#/bibliothek';
  let editOpen = false;
  let quickOpen = false;
  let noteEditing = false;
  let pasteOpen = sessionStorage.getItem('qna.newSong') === song.id;
  sessionStorage.removeItem('qna.newSong');
  let pasteText = song.sheet ? plainText(song.sheet.content) : '';

  function noteBlock() {
    const person = getRole() || 'sebastian';
    const name = PERSONS[person];
    const note = getNote(song, person);
    const remark = song.remark ? `<div class="card remark shared">
        <div class="muted small">Gemeinsame Bemerkung aus der Excel – wem gehört sie?</div>
        <div>${esc(song.remark)}</div>
        <div class="btn-row tight">${[['sebastian', 'Sebastian'], ['moritz', 'Moritz'], ['beide', 'Beide'], ['weg', 'Löschen']]
          .map(([k, l]) => `<button class="btn small" data-split="${k}">${l}</button>`).join('')}</div>
      </div>` : '';
    if (noteEditing) {
      return `${remark}<div class="card remark note-edit">
        <div class="muted small">Notiz von ${esc(name)} – sieht nur ${esc(name)}</div>
        <textarea id="note-text" rows="3" placeholder="z. B. Akkordeon, Einsatz nach 2 Takten …">${esc(note)}</textarea>
        <div class="btn-row tight"><button class="btn primary small" id="note-save">Speichern</button>
          <button class="btn small" id="note-cancel">Abbrechen</button></div></div>`;
    }
    return `${remark}${note
      ? `<button class="card remark note" id="note-open" title="Notiz bearbeiten"><span class="muted small">Notiz ${esc(name)} ✎</span>
          <span class="note-text">${esc(note)}</span></button>`
      : `<button class="btn small note-add" id="note-open">+ Notiz für ${esc(name)}</button>`}`;
  }

  function choice(field, options, current) {
    const list = [['', '–'], ...options.map((o) => (Array.isArray(o) ? o : [o, o]))];
    return `<div class="segmented info-choice" data-info="${field}">${list.map(([v, l]) =>
      `<button class="${(current ?? '') === v ? 'on' : ''}" data-value="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  }

  function infoForm() {
    const allFeatures = [...new Set(['Sax', 'Kick', 'Akkordeon', 'Melodica', ...allSongs.flatMap((s) => s.features || [])])];
    const row = (label, html) => `<div class="field"><div class="field-label">${label}</div>${html}</div>`;
    const text = (field, value, attrs = '') =>
      `<input type="text" class="info-input" data-text="${field}" value="${esc(value ?? '')}" ${attrs}>`;
    return `<div class="card info-form">
      ${row('Titel', text('title', song.title))}
      ${row('Interpret', text('artist', song.artist))}
      ${row('Status', choice('status', Object.entries(STATUS).map(([k, st]) => [k, st.label]), song.status))}
      ${row('Gesang', choice('vocals', ['Sebastian', 'Moritz', ['Sebastian + Moritz', 'Beide']], song.vocals))}
      ${row('Tempo', choice('tempo', TEMPOS, song.tempo))}
      ${row('Sprache', choice('language', ['Englisch', 'Deutsch', ...(['Englisch', 'Deutsch'].includes(song.language) || !song.language ? [] : [song.language])], song.language))}
      ${row('Jahrzehnt', choice('decade', DECADES, song.decade))}
      ${row('Probebedarf', choice('rehearsal', ['Neu', 'Hoch', 'Mittel', 'Läuft fast', 'Läuft', 'Selbstläufer'], song.rehearsal))}
      ${row('Features', `<div class="chips" id="feature-chips">${allFeatures.map((f) =>
        `<button class="chip ${(song.features || []).includes(f) ? 'on' : ''}" data-feature="${esc(f)}">${esc(f)}</button>`).join('')}</div>`)}
      <div class="info-pair">
        ${row('Länge (m:ss)', `${text('duration', song.durationSec ? formatDuration(song.durationSec) : '', 'inputmode="numeric" placeholder="3:40"')}
          <div class="muted small">${song.durationSec && song.durationNote ? esc(song.durationNote) : ''}${live
            ? `${song.durationSec && song.durationNote ? ' · ' : ''}live gespielt: ca. ${formatDuration(live.sec)} (${live.count}× gemessen, zählt für Setlists)` : ''}</div>`)}
        ${row('BPM', `<div class="bpm-row">${text('bpm', song.bpm ?? '', 'inputmode="numeric"')}
            <button class="btn" id="tap" title="Im Takt mindestens 4× tippen">♩ Tap</button></div>
          <div class="muted small" id="bpm-note">${song.bpm ? `${bpmSourceText(song)}${song.bpmCheck ? ` · ${esc(song.bpmCheck)}` : ''}` : 'Im Takt auf „Tap“ tippen, um das Tempo zu messen.'}</div>`)}
      </div>
      ${row('Gitarre(n) laut Excel', text('guitars', song.guitars))}
      ${safeUrl(song.tabUrl) ? row('Sheet-Quelle', `<a href="${esc(song.tabUrl)}" target="_blank" rel="noopener">Ultimate Guitar öffnen</a>`) : ''}
      ${(song.extraLinks || []).filter(safeUrl).length ? row('Weitere Links', song.extraLinks.filter(safeUrl).map((l) =>
        `<div><a href="${esc(l)}" target="_blank" rel="noopener">${esc(l.replace(/^https?:\/\/(www\.)?/, '').slice(0, 50))}</a></div>`).join('')) : ''}
    </div>`;
  }

  function pasteDialog() {
    return `<div class="sheet-overlay" id="paste-overlay"><div class="add-box paste-box">
      <div class="add-head"><b class="paste-title">Sheet ${song.sheet ? 'bearbeiten' : 'einfügen'} · ${esc(song.title)}</b>
        <button class="btn" id="paste-cancel">Abbrechen</button>
        <button class="btn primary" id="paste-save">Speichern</button></div>
      <p class="muted small">${song.sheet
        ? `Zeilen löschen, Hinweise ergänzen, Akkorde ändern. Unveränderte Zeilen behalten ihre Akkorde.
           Neue Akkorde über die Textzeile schreiben.${song.sheet.original ? '' : ' Das Original bleibt gespeichert und lässt sich wiederherstellen.'}`
        : `Text mit Akkorden einfügen, z. B. von Ultimate Guitar (alles markieren, kopieren, hier einfügen).
           Akkorde über dem Text werden erkannt und lassen sich danach transponieren.
           Schreibe die Akkorde so, wie sie im Sheet stehen; Capo und Transpose stellt ihr separat ein.`}</p>
      <textarea id="paste-text" spellcheck="false" autocapitalize="off" autocorrect="off"
        placeholder="[Verse 1]&#10;C        G&#10;Text der ersten Zeile …">${esc(pasteText)}</textarea>
      <div class="muted small" id="paste-info"></div>
      <pre class="sheet paste-preview" id="paste-preview"></pre>
    </div></div>`;
  }

  function pastedContent() {
    return song.sheet ? convertEdited(pasteText, song.sheet.content) : convertPaste(pasteText);
  }

  function updatePastePreview() {
    const content = pastedContent();
    const n = countChords(content);
    const r = content ? renderSheet({ content }, 0) : { html: '', key: null };
    view.querySelector('#paste-preview').innerHTML = r.html || '<span class="muted">Vorschau</span>';
    view.querySelector('#paste-info').textContent = content
      ? `${n} Akkorde erkannt${r.key ? ` · Tonart vermutlich ${r.key}` : ''}${n ? '' : ' – Akkorde bitte über die Textzeilen schreiben.'}`
      : '';
  }

  function bindPaste() {
    const open = () => { pasteOpen = true; render(); };
    view.querySelector('#paste-open')?.addEventListener('click', open);
    view.querySelector('#paste-open-2')?.addEventListener('click', open);
    view.querySelector('#sheet-restore')?.addEventListener('click', () => {
      if (!confirm('Alle Änderungen am Sheet verwerfen und das Original wiederherstellen?')) return;
      song.sheet.content = song.sheet.original;
      delete song.sheet.original;
      delete song.sheet.edited;
      pasteText = plainText(song.sheet.content);
      save('Original-Sheet wiederhergestellt.');
    });
    if (!pasteOpen) return;
    const area = view.querySelector('#paste-text');
    area.addEventListener('input', () => { pasteText = area.value; updatePastePreview(); });
    updatePastePreview();
    if (!pasteText) area.focus();
    view.querySelector('#paste-cancel').addEventListener('click', () => { pasteOpen = false; render(); });
    view.querySelector('#paste-save').addEventListener('click', () => {
      const content = pastedContent();
      if (!content) { toast('Bitte zuerst Text einfügen.', { error: true }); return; }
      if (song.sheet) {
        if (content !== song.sheet.content && song.sheet.source !== 'paste' && !song.sheet.original) {
          song.sheet.original = song.sheet.content;   // keep the downloaded version
        }
        song.sheet.content = content;
        song.sheet.edited = new Date().toISOString();
      } else {
        song.sheet = { source: 'paste', format: 'ug', content, pasted: new Date().toISOString() };
      }
      pasteText = plainText(content);
      pasteOpen = false;
      save(`Sheet gespeichert (${countChords(content)} Akkorde).`);
    });
  }

  function bpmSourceText(s) {
    return { manuell: 'selbst eingetragen', acousticbrainz: 'gemessen (AcousticBrainz)' }[s.bpmSource] || 'Vorschlag von Deezer';
  }

  // Tap tempo: tap along at least 4 times; after a short pause the value is saved.
  let taps = [];
  let tapTimer = 0;
  function onTap() {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    taps = taps.slice(-12);
    const input = view.querySelector('[data-text="bpm"]');
    const note = view.querySelector('#bpm-note');
    if (taps.length < 4) {
      note.textContent = `Weiter tippen … (${taps.length}/4)`;
    } else {
      const gaps = taps.slice(1).map((t, i) => t - taps[i]);
      const bpm = Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length));
      input.value = bpm;
      note.textContent = `${bpm} BPM – wird gespeichert, wenn du aufhörst zu tippen.`;
    }
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => {
      if (location.hash !== here) return;
      if (taps.length >= 4) {
        song.bpm = Number(input.value);
        song.bpmCheck = null;
        song.bpmSource = 'manuell';
        taps = [];
        save(`Tempo ${song.bpm} BPM gespeichert.`);
      } else {
        taps = [];
        note.textContent = 'Mindestens 4× im Takt tippen.';
      }
    }, 2200);
  }

  function bindNotesAndInfo() {
    bindPaste();
    view.querySelector('#tap')?.addEventListener('click', onTap);
    const person = getRole() || 'sebastian';
    view.querySelector('#note-open')?.addEventListener('click', () => { noteEditing = true; render(); view.querySelector('#note-text')?.focus(); });
    view.querySelector('#note-cancel')?.addEventListener('click', () => { noteEditing = false; render(); });
    view.querySelector('#note-save')?.addEventListener('click', () => {
      setNote(song, person, view.querySelector('#note-text').value);
      noteEditing = false;
      save('Notiz gespeichert.');
    });
    view.querySelectorAll('[data-split]').forEach((b) => b.addEventListener('click', () => {
      splitRemark(song, b.dataset.split);
      save(b.dataset.split === 'weg' ? 'Bemerkung gelöscht.' : 'Bemerkung übernommen.');
    }));
    view.querySelectorAll('[data-info]').forEach((seg) => seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      song[seg.dataset.info] = b.dataset.value || null;
      save();
    }));
    view.querySelector('#feature-chips').addEventListener('click', (e) => {
      const f = e.target.closest('[data-feature]')?.dataset.feature;
      if (!f) return;
      const list = song.features || [];
      song.features = list.includes(f) ? list.filter((x) => x !== f) : [...list, f];
      save();
    });
    view.querySelectorAll('[data-text]').forEach((input) => input.addEventListener('change', () => {
      const field = input.dataset.text;
      const value = input.value.trim();
      if (field === 'duration') {
        const m = value.match(/^(\d+):(\d{1,2})$/);
        if (value && !m) { toast('Länge bitte als Minuten:Sekunden, z. B. 3:40', { error: true }); return; }
        song.durationSec = m ? Number(m[1]) * 60 + Number(m[2]) : null;
        song.durationNote = null;   // own value now
      } else if (field === 'bpm') {
        const n = Math.round(Number(value.replace(',', '.')));
        if (value && !(n > 20 && n < 300)) { toast('BPM bitte als Zahl, z. B. 96', { error: true }); return; }
        song.bpm = value ? n : null;
        song.bpmCheck = null;
        song.bpmSource = value ? 'manuell' : null;
      } else if ((field === 'title' || field === 'artist') && !value) {
        toast('Titel und Interpret dürfen nicht leer sein.', { error: true });
        input.value = song[field];
        return;
      } else {
        song[field] = value || null;
      }
      save('Gespeichert.');
    }));
  }

  function render() {
    const person = getRole() || 'sebastian';
    const role = instrumentRole(song, person);
    const v = viewFor(song, role);
    const sheet = song.sheet ? renderSheet(song.sheet, v.shift) : null;
    const size = getSheetSize();
    const soundingKey = song.sheet ? transposeKey(originalKey(song.sheet), v.sounding) : null;
    const keyLabel = !sheet?.key ? ''
      : v.shift === v.sounding
        ? `<span class="muted">Tonart <b class="key">${esc(sheet.key)}</b></span>`
        : `<span class="muted">Griffe <b class="key">${esc(sheet.key)}</b> · klingt <b class="key">${esc(soundingKey)}</b></span>`;
    const badgeText = role === 'moritz-bass' ? 'Bass · klingend'
      : v.showCapo ? `Capo ${v.showCapo}`
        : (role === 'sebastian' && v.capoUnknown ? 'Capo ?' : 'ohne Capo');
    const badgeClass = role === 'moritz-bass' || (!v.showCapo && !(role === 'sebastian' && v.capoUnknown)) ? 'muted'
      : (v.showCapo ? '' : 'warn');
    const capoBadge = `<button class="capo-big ${badgeClass}" id="quick-toggle"
      aria-expanded="${quickOpen}" title="Capo und Transpose ändern">${esc(badgeText)} <span class="pen">✎</span></button>`;
    const stepper = (field, label, value) => `
      <div class="quick-item"><span class="muted">${label}</span>
        <button class="btn small" data-q="${field}" data-d="-1" aria-label="${label} weniger">−</button>
        <b>${value}</b>
        <button class="btn small" data-q="${field}" data-d="1" aria-label="${label} mehr">+</button></div>`;
    const tr = song.transpose || 0;
    const quickRow = !quickOpen ? '' : `
      <div class="quick-edit">
        ${stepper('capo', 'Capo Sebastian', song.capo === null || song.capo === undefined ? '?' : (song.capo || 'ohne'))}
        ${stepper('transpose', 'Transpose', tr > 0 ? '+' + tr : tr)}
        ${role === 'moritz-gitarre' ? stepper('moritzGuitarCapo', 'Capo Moritz', song.moritzGuitarCapo || 'ohne') : ''}
        <span class="muted quick-hint">Wird gespeichert.</span>
      </div>`;

    view.innerHTML = `
      <a href="${esc(backTo)}" class="back">‹ ${{ '#/baustellen': 'Baustellen', '#/probe': 'Probe' }[backTo]
        || (backTo.startsWith('#/setlist') ? 'Setlist' : 'Bibliothek')}</a>
      <h1>${esc(song.title)} <span class="muted">· ${esc(song.artist)}</span></h1>

      ${noteBlock()}

      <div class="sheet-bar">
        <div class="role-group">
          <div class="segmented role-switch">${Object.entries(ROLES).map(([key, r]) =>
            `<button data-role="${key}" class="${key === person ? 'on' : ''}">${esc(r.label)}</button>`).join('')}</div>
          ${person === 'moritz' ? `<div class="segmented instr-switch" title="Gilt für diesen Song">
            <button data-instr="bass" class="${role === 'moritz-bass' ? 'on' : ''}">Bass</button>
            <button data-instr="gitarre" class="${role === 'moritz-gitarre' ? 'on' : ''}">Gitarre</button></div>` : ''}
        </div>
        <div class="sheet-bar-right">
          ${keyLabel}
          ${capoBadge}
          <button class="btn small" data-size="-1" aria-label="Schrift kleiner">A−</button>
          <button class="btn small" data-size="1" aria-label="Schrift größer">A+</button>
        </div>
      </div>
      ${quickRow}
      ${v.capoUnknown && role !== 'sebastian' ? `<div class="notice">⚠︎ Capo von Sebastian ist nicht hinterlegt –
        gerechnet wird wie ohne Capo. Unten unter „Song bearbeiten“ eintragen.</div>` : ''}
      ${song.capoCheck ? `<div class="notice">⚠︎ Capo unsicher: ${esc(song.capoCheck)}</div>` : ''}
      ${sheet
        ? `<pre class="sheet" style="font-size:${size}px">${sheet.html}</pre>`
        : `<div class="card no-sheet"><span class="muted">Noch kein Sheet.</span>
            <button class="btn primary" id="paste-open">Sheet einfügen</button></div>`}
      ${pasteOpen ? pasteDialog() : ''}

      <details class="edit" id="edit" ${editOpen ? 'open' : ''}>
      <summary>Song bearbeiten: Capo, Labels, Infos</summary>

      <h2>Sheet</h2>
      <div class="card">
        <p class="muted small">${song.sheet ? (song.sheet.source === 'paste'
          ? `Eingefügt am ${esc(new Date(song.sheet.pasted).toLocaleDateString('de-DE'))}.`
          : 'Von Ultimate Guitar.') : 'Noch kein Sheet.'}${song.sheet?.edited
          ? ` Bearbeitet am ${esc(new Date(song.sheet.edited).toLocaleDateString('de-DE'))}.` : ''}</p>
        <div class="btn-row tight">
          <button class="btn" id="paste-open-2">${song.sheet ? 'Sheet bearbeiten' : 'Sheet einfügen'}</button>
          ${song.sheet?.original ? '<button class="btn" id="sheet-restore">Original wiederherstellen</button>' : ''}
        </div>
      </div>

      <h2>Capo und Transpose</h2>
      <div class="card">
        ${song.capoCheck ? `<div class="notice">⚠︎ ${esc(song.capoCheck)}
          <button class="btn small" id="capo-ok">Ist geprüft</button></div>` : ''}
        <div class="field"><div class="field-label">Capo Sebastian</div>
          ${fretButtons('capo', song.capo, { allowUnset: true })}</div>
        <div class="field"><div class="field-label">Transpose (Halbtöne)</div>
          <div class="stepper">
            <button class="btn" data-step="-1">−</button>
            <b>${song.transpose > 0 ? '+' : ''}${song.transpose || 0}</b>
            <button class="btn" data-step="1">+</button>
          </div></div>
        <div class="field"><div class="field-label">Eigener Capo Moritz (Gitarre)</div>
          ${fretButtons('moritzGuitarCapo', song.moritzGuitarCapo ?? 0, { allowUnset: false })}</div>
        <p class="muted">Klingend: ${v.sounding === 0 ? 'wie das Sheet' : `Sheet ${v.sounding > 0 ? '+' : ''}${v.sounding} Halbtöne`}.
        ${song.sheet?.authorCapo ? ` Der UG-Autor nennt Capo ${esc(song.sheet.authorCapo)} – das wird nicht eingerechnet.` : ''}</p>
      </div>

      <h2>Labels</h2>
      <div class="card">
        <div class="chips" id="tag-chips">${knownTags.map((t) => `
          <button class="chip ${(song.tags || []).includes(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
        </div>
        <form id="tag-form" class="tag-form">
          <input type="text" id="tag-input" placeholder="Neues Label …" autocomplete="off">
          <button class="btn">Hinzufügen</button>
        </form>
      </div>

      <h2>Infos</h2>
      ${infoForm()}
      </details>`;

    view.querySelectorAll('[data-instr]').forEach((b) => b.addEventListener('click', () => {
      song.moritzInstrument = b.dataset.instr;
      save(`Moritz spielt bei diesem Song ${b.dataset.instr === 'bass' ? 'Bass' : 'Gitarre'}.`);
    }));
    view.querySelector('#quick-toggle').addEventListener('click', () => {
      quickOpen = !quickOpen;
      render();
    });
    view.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
      const field = b.dataset.q;
      const d = Number(b.dataset.d);
      if (field === 'transpose') {
        song.transpose = Math.max(-11, Math.min(11, (song.transpose || 0) + d));
        save();
        return;
      }
      const cur = song[field] ?? 0;
      const next = Math.max(0, Math.min(9, cur + d));   // same range as the capo buttons
      song[field] = field === 'moritzGuitarCapo' && next === 0 ? null : next;
      save();
    }));
    view.querySelector('#edit').addEventListener('toggle', (e) => { editOpen = e.target.open; });
    view.querySelector('.role-switch').addEventListener('click', (e) => {
      const r = e.target.closest('[data-role]')?.dataset.role;
      if (!r) return;
      setRole(r);
      window.dispatchEvent(new Event('rolechange'));
      render();
    });
    view.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => {
      setSheetSize(getSheetSize() + Number(b.dataset.size) * 2);
      view.querySelector('.sheet')?.style.setProperty('font-size', `${getSheetSize()}px`);
    }));
    bindNotesAndInfo();
    view.querySelectorAll('.segmented[data-field]').forEach((seg) => {
      seg.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const field = seg.dataset.field;
        const value = b.dataset.value === '' ? null : Number(b.dataset.value);
        song[field] = field === 'moritzGuitarCapo' && value === 0 ? null : value;
        save(field === 'capo' ? `Capo Sebastian: ${capoText(value)}` : `Capo Moritz: ${capoText(value)}`);
      });
    });
    view.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      song.transpose = Math.max(-11, Math.min(11, (song.transpose || 0) + Number(b.dataset.step)));
      save();
    }));
    view.querySelector('#capo-ok')?.addEventListener('click', () => {
      song.capoCheck = null;
      save('Als geprüft markiert.');
    });
    view.querySelector('#tag-chips').addEventListener('click', (e) => {
      const tag = e.target.closest('[data-tag]')?.dataset.tag;
      if (!tag) return;
      const tags = song.tags || [];
      song.tags = tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag];
      save();
    });
    view.querySelector('#tag-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const tag = view.querySelector('#tag-input').value.trim();
      if (!tag) return;
      if (!knownTags.includes(tag)) knownTags.push(tag);
      song.tags = [...new Set([...(song.tags || []), tag])];
      save(`Label „${tag}“ hinzugefügt.`);
    });
  }

  render();
}
