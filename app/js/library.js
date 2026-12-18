// Library: instant search, combinable filters, song detail with labels and capo editing.
import * as db from './db.js';
import { esc, toast, normalize, formatDuration, STATUS, capoText } from './util.js';
import { ROLES, getRole, setRole, getSheetSize, setSheetSize } from './settings.js';
import { viewFor, transposeKey, instrumentRole, moritzInstrument } from './chords.js';
import { renderSheet, originalKey } from './sheet.js';

const DECADES = ['50er', '60er', '70er', '80er', '90er', '00er', '10er', '20er'];
const TEMPOS = ['Ruhig', 'Mittel', 'Uptempo'];
const SUGGESTED_TAGS = ['Hochzeit', 'Trauung', 'Sektempfang', 'Party', 'Kneipe', 'Erster Tanz', 'Ruhiger', 'Deutsch'];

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
      </div>`;
    return;
  }

  view.innerHTML = `<div id="lib">
    <div class="lib-head">
      <input type="search" id="lib-search" class="search" placeholder="Titel oder Interpret suchen …"
             autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
             value="${esc(state.query)}">
      <button class="btn" id="filter-toggle"></button>
    </div>
    <div id="active-filters" class="chips active"></div>
    <div id="filter-panel" class="filter-panel" ${state.open ? '' : 'hidden'}></div>
    <div class="lib-meta">
      <span id="lib-count" class="muted"></span>
      <label class="muted">Sortieren:
        <select id="lib-sort">
          <option value="artist" ${state.sort === 'artist' ? 'selected' : ''}>Interpret</option>
          <option value="title" ${state.sort === 'title' ? 'selected' : ''}>Titel</option>
        </select>
      </label>
    </div>
    <ul id="song-list" class="song-list"></ul></div>`;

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

export async function songView(view, id) {
  const song = await db.get('songs', id);
  if (!song) {
    view.innerHTML = '<div class="empty card">Song nicht gefunden. <a href="#/bibliothek">Zur Bibliothek</a></div>';
    return;
  }
  const allSongs = await db.getAll('songs');
  const knownTags = [...new Set([...SUGGESTED_TAGS, ...allSongs.flatMap((s) => s.tags || [])])]
    .sort((a, b) => a.localeCompare(b, 'de'));

  const save = async (message) => {
    song.editedAt = new Date().toISOString();
    await db.put('songs', song);
    if (message) toast(message);
    render();
  };

  const info = [
    ['Status', song.status ? `${STATUS[song.status]?.label ?? song.status} (${STATUS[song.status]?.long ?? ''})` : null],
    ['Gesang', song.vocals],
    ['Gitarre(n)', song.guitars],
    ['Features', (song.features || []).join(', ')],
    ['Tempo', song.tempo],
    ['BPM', song.bpm ? `${song.bpm}${song.bpmCheck ? ` (${song.bpmCheck})` : ''} · Quelle: Deezer` : null],
    ['Moritz spielt', moritzInstrument(song) === 'gitarre' ? 'Gitarre' : 'Bass'],
    ['Sprache', song.language],
    ['Jahrzehnt', song.decade],
    ['Länge', formatDuration(song.durationSec)],
    ['Probebedarf', song.rehearsal],
  ].filter(([, v]) => v);

  const backTo = sessionStorage.getItem('qna.backTo') || '#/bibliothek';
  let editOpen = false;
  let quickOpen = false;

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
      <a href="${esc(backTo)}" class="back">‹ ${backTo.startsWith('#/setlist') ? 'Setlist' : 'Bibliothek'}</a>
      <h1>${esc(song.title)} <span class="muted">· ${esc(song.artist)}</span></h1>

      ${song.remark ? `<div class="card remark">${esc(song.remark)}</div>` : ''}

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
        : '<div class="card muted">Noch kein Sheet. Einfügen per Copy &amp; Paste kommt nach dem MVP.</div>'}

      <details class="edit" id="edit" ${editOpen ? 'open' : ''}>
      <summary>Song bearbeiten: Capo, Labels, Infos</summary>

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
      <div class="card info-grid">
        ${info.map(([k, val]) => `<div class="muted">${esc(k)}</div><div>${esc(val)}</div>`).join('')}
        ${song.tabUrl ? `<div class="muted">Sheet-Quelle</div><div><a href="${esc(song.tabUrl)}" target="_blank" rel="noopener">Ultimate Guitar öffnen</a></div>` : ''}
        ${(song.extraLinks || []).map((l, i) => `<div class="muted">${i ? '' : 'Weitere Links'}</div>
          <div><a href="${esc(l)}" target="_blank" rel="noopener">${esc(l.replace(/^https?:\/\/(www\.)?/, '').slice(0, 50))}</a></div>`).join('')}
      </div>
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
      const next = Math.max(0, Math.min(12, cur + d));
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
    view.querySelectorAll('.segmented:not(.role-switch):not(.instr-switch)').forEach((seg) => {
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
      song.transpose = (song.transpose || 0) + Number(b.dataset.step);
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
