// Setlists: overview, editor with sets, drag & drop ordering, adding songs.
import * as db from './db.js';
import { esc, toast, normalize, formatDuration, capoText } from './util.js';

function newId() {
  return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

function songMap(songs) {
  return new Map(songs.map((s) => [s.id, s]));
}

/** { seconds, missing } for a list of song ids. */
function duration(ids, byId) {
  let seconds = 0;
  let missing = 0;
  for (const id of ids) {
    const s = byId.get(id);
    if (s?.durationSec) seconds += s.durationSec;
    else missing++;
  }
  return { seconds, missing };
}

function durationText({ seconds, missing }) {
  const base = seconds ? formatDuration(seconds) : '–';
  return missing ? `${base} <span class="muted">(+${missing} ohne Länge)</span>` : base;
}

function allIds(list) {
  return list.sets.flatMap((s) => s.songIds);
}

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

// ---------- overview ----------

export async function setlistsView(view) {
  const [lists, songs] = await Promise.all([db.getAll('setlists'), db.getAll('songs')]);
  const byId = songMap(songs);
  lists.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name, 'de'));

  view.innerHTML = `
    <div class="title-row">
      <h1>Setlists</h1>
      <button class="btn primary" id="new-list">+ Neue Setlist</button>
    </div>
    ${lists.length ? `<ul class="song-list">${lists.map((l) => {
      const ids = allIds(l);
      return `<li><a class="song-row" href="#/setlist/${encodeURIComponent(l.id)}">
        <span class="song-main"><b>${esc(l.name)}</b>
          <span class="muted">${l.date ? esc(formatDate(l.date)) + ' · ' : ''}${ids.length} Songs
          ${l.sets.length > 1 ? ` in ${l.sets.length} Sets` : ''}</span></span>
        <span class="dur">${durationText(duration(ids, byId))}</span>
      </a></li>`;
    }).join('')}</ul>`
    : '<div class="empty card">Noch keine Setlists.</div>'}`;

  view.querySelector('#new-list').addEventListener('click', async () => {
    const list = { id: newId(), name: 'Neue Setlist', date: null, sets: [{ name: 'Set 1', songIds: [] }] };
    await db.put('setlists', list);
    location.hash = `#/setlist/${list.id}`;
  });
}

// ---------- editor ----------

export async function setlistView(view, id) {
  const [list, songs] = await Promise.all([db.get('setlists', id), db.getAll('songs')]);
  if (!list) {
    view.innerHTML = '<div class="empty card">Setlist nicht gefunden. <a href="#/setlists">Zu den Setlists</a></div>';
    return;
  }
  const byId = songMap(songs);
  sessionStorage.setItem('qna.backTo', location.hash);
  let addTarget = list.sets.length - 1;
  let addOpen = false;
  let addQuery = '';

  async function save(message) {
    list.editedAt = new Date().toISOString();
    await db.put('setlists', list);
    if (message) toast(message);
  }

  function songRow(sid, setIdx, idx, number) {
    const s = byId.get(sid);
    if (!s) {
      return `<li class="set-row" data-id="${esc(sid)}"><span class="drag" aria-label="Ziehen">⠿</span>
        <span class="num">${number}</span><span class="song-main muted">Unbekannter Song (${esc(sid)})</span>
        <button class="icon-btn" data-remove="${setIdx}:${idx}" aria-label="Entfernen">✕</button></li>`;
    }
    const capoWarn = s.capo === null || s.capo === undefined || s.capoCheck;
    return `<li class="set-row" data-id="${esc(sid)}">
      <span class="drag" aria-label="Ziehen">⠿</span>
      <span class="num">${number}</span>
      <a class="song-main" href="#/song/${encodeURIComponent(sid)}">
        <b>${esc(s.title)}</b><span class="muted">${esc(s.artist)}</span></a>
      <span class="song-badges">
        <span class="badge ${capoWarn ? 'warn' : ''}">${esc(capoText(s.capo))}${s.capoCheck && s.capo != null ? ' ?' : ''}</span>
        <span class="dur muted">${esc(formatDuration(s.durationSec))}</span>
      </span>
      <button class="icon-btn" data-remove="${setIdx}:${idx}" aria-label="Entfernen">✕</button>
    </li>`;
  }

  function render() {
    const total = duration(allIds(list), byId);
    let number = 0;
    view.innerHTML = `
      <a href="#/setlists" class="back">‹ Setlists</a>
      <div class="list-head">
        <input class="title-input" id="list-name" value="${esc(list.name)}" aria-label="Name der Setlist">
        <input type="date" class="date-input" id="list-date" value="${esc(list.date || '')}" aria-label="Datum">
      </div>
      <div class="list-summary">
        <span><b>${allIds(list).length}</b> Songs · Gesamt <b>${durationText(total)}</b></span>
        <span class="btn-row tight">
          <button class="btn small" id="add-open">+ Songs hinzufügen</button>
          <button class="btn small" id="add-set">+ Set</button>
          <button class="btn small" id="copy-list">Kopieren</button>
          <button class="btn small danger" id="delete-list">Löschen</button>
        </span>
      </div>
      <div id="sets">
        ${list.sets.map((set, si) => `
          ${si ? '<div class="pause">Pause</div>' : ''}
          <section class="set">
            <div class="set-head">
              <input class="set-name" data-set-name="${si}" value="${esc(set.name)}" aria-label="Name des Sets">
              <span class="muted">${set.songIds.length} Songs · ${durationText(duration(set.songIds, byId))}</span>
              ${list.sets.length > 1 ? `<button class="icon-btn" data-delete-set="${si}" aria-label="Set löschen">✕</button>` : ''}
            </div>
            <ul class="set-songs" data-set="${si}">
              ${set.songIds.map((sid, i) => songRow(sid, si, i, ++number)).join('')}
            </ul>
            ${set.songIds.length ? '' : '<p class="muted drop-hint">Leer – Songs hinzufügen oder hierher ziehen.</p>'}
          </section>`).join('')}
      </div>
      ${addOpen ? addPanel() : ''}`;
    bind();
  }

  // ----- add songs panel -----

  function addPanel() {
    return `
      <div class="sheet-overlay" id="add-panel">
        <div class="add-box">
          <div class="add-head">
            <input type="search" class="search" id="add-search" placeholder="Song suchen …"
                   autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(addQuery)}">
            <button class="btn" id="add-close">Fertig</button>
          </div>
          <div class="add-target">Hinzufügen zu:
            <span class="segmented">${list.sets.map((s, i) =>
              `<button data-target="${i}" class="${i === addTarget ? 'on' : ''}">${esc(s.name)}</button>`).join('')}</span>
          </div>
          <ul class="song-list" id="add-results"></ul>
        </div>
      </div>`;
  }

  function renderAddResults() {
    const box = view.querySelector('#add-results');
    if (!box) return;
    const tokens = normalize(addQuery).split(/\s+/).filter(Boolean);
    const inList = new Set(allIds(list));
    const hits = songs
      .filter((s) => {
        const hay = normalize(`${s.title} ${s.artist}`);
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => normalize(a.title).localeCompare(normalize(b.title), 'de'))
      .slice(0, 80);
    box.innerHTML = hits.map((s) => `
      <li><button class="add-row ${inList.has(s.id) ? 'added' : ''}" data-add="${esc(s.id)}">
        <span class="song-main"><b>${esc(s.title)}</b><span class="muted">${esc(s.artist)}</span></span>
        <span class="add-mark">${inList.has(s.id) ? '✓ drin' : '+'}</span>
      </button></li>`).join('') || '<li class="empty">Keine Treffer.</li>';
  }

  // ----- events -----

  function bind() {
    view.querySelector('#list-name').addEventListener('change', (e) => {
      list.name = e.target.value.trim() || 'Ohne Namen';
      save();
    });
    view.querySelector('#list-date').addEventListener('change', (e) => {
      list.date = e.target.value || null;
      save();
    });
    view.querySelectorAll('[data-set-name]').forEach((input) => input.addEventListener('change', () => {
      list.sets[Number(input.dataset.setName)].name = input.value.trim() || 'Set';
      save();
    }));
    view.querySelector('#add-set').addEventListener('click', async () => {
      list.sets.push({ name: `Set ${list.sets.length + 1}`, songIds: [] });
      addTarget = list.sets.length - 1;
      await save();
      render();
    });
    view.querySelectorAll('[data-delete-set]').forEach((b) => b.addEventListener('click', async () => {
      const i = Number(b.dataset.deleteSet);
      const set = list.sets[i];
      if (set.songIds.length && !confirm(`„${set.name}“ mit ${set.songIds.length} Songs löschen?`)) return;
      list.sets.splice(i, 1);
      addTarget = Math.min(addTarget, list.sets.length - 1);
      await save('Set gelöscht.');
      render();
    }));
    view.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
      const [si, i] = b.dataset.remove.split(':').map(Number);
      list.sets[si].songIds.splice(i, 1);
      await save();
      render();
    }));
    view.querySelector('#copy-list').addEventListener('click', async () => {
      const copy = structuredClone(list);
      copy.id = newId();
      copy.name = `${list.name} (Kopie)`;
      copy.date = null;
      await db.put('setlists', copy);
      toast('Kopie angelegt.');
      location.hash = `#/setlist/${copy.id}`;
    });
    view.querySelector('#delete-list').addEventListener('click', async () => {
      if (!confirm(`Setlist „${list.name}“ wirklich löschen? Das lässt sich nicht rückgängig machen.`)) return;
      await db.remove('setlists', list.id);
      toast('Setlist gelöscht.');
      location.hash = '#/setlists';
    });

    // add panel
    view.querySelector('#add-open').addEventListener('click', () => {
      addOpen = true;
      render();
      const input = view.querySelector('#add-search');
      if (matchMedia('(hover: hover)').matches) input.focus();
    });
    const panel = view.querySelector('#add-panel');
    if (panel) {
      renderAddResults();
      view.querySelector('#add-close').addEventListener('click', () => { addOpen = false; render(); });
      panel.addEventListener('click', (e) => { if (e.target === panel) { addOpen = false; render(); } });
      view.querySelector('#add-search').addEventListener('input', (e) => { addQuery = e.target.value; renderAddResults(); });
      panel.querySelectorAll('[data-target]').forEach((b) => b.addEventListener('click', () => {
        addTarget = Number(b.dataset.target);
        panel.querySelectorAll('[data-target]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      view.querySelector('#add-results').addEventListener('click', async (e) => {
        const sid = e.target.closest('[data-add]')?.dataset.add;
        if (!sid) return;
        const set = list.sets[addTarget];
        if (allIds(list).includes(sid) && !confirm('Der Song ist schon in der Setlist. Trotzdem noch einmal hinzufügen?')) return;
        set.songIds.push(sid);
        await save(`„${byId.get(sid).title}“ → ${set.name}`);
        renderAddResults(); // the list behind the panel is redrawn when the panel closes
      });
    }

    view.querySelectorAll('.drag').forEach((handle) => handle.addEventListener('pointerdown', startDrag));
  }

  // ----- drag & drop (works with mouse, finger and pencil) -----

  function startDrag(e) {
    e.preventDefault();
    const handle = e.currentTarget;
    const row = handle.closest('.set-row');
    const rect = row.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const placeholder = document.createElement('li');
    placeholder.className = 'placeholder';
    placeholder.style.height = `${rect.height}px`;
    row.after(placeholder);
    Object.assign(row.style, { position: 'fixed', left: `${rect.left}px`, width: `${rect.width}px`, top: `${rect.top}px`, zIndex: 50 });
    row.classList.add('dragging');
    handle.setPointerCapture(e.pointerId);
    let scrollTimer = null;
    let lastY = e.clientY;

    const place = (y) => {
      row.style.top = `${y - offsetY}px`;
      const listsEls = [...view.querySelectorAll('.set-songs')];
      let target = listsEls[listsEls.length - 1];
      for (const ul of listsEls) {
        const r = ul.closest('.set').getBoundingClientRect();
        if (y < r.bottom) { target = ul; break; }
      }
      const others = [...target.children].filter((li) => li !== row && li !== placeholder);
      const before = others.find((li) => {
        const r = li.getBoundingClientRect();
        return y < r.top + r.height / 2;
      });
      if (before) target.insertBefore(placeholder, before);
      else target.appendChild(placeholder);
    };

    const autoScroll = () => {
      const edge = 80;
      let dy = 0;
      if (lastY < edge + 60) dy = -12;
      else if (lastY > innerHeight - edge) dy = 12;
      if (dy) { scrollBy(0, dy); place(lastY); }
    };
    scrollTimer = setInterval(autoScroll, 30);

    const move = (ev) => { lastY = ev.clientY; place(ev.clientY); };
    const end = async () => {
      clearInterval(scrollTimer);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      placeholder.replaceWith(row);
      row.removeAttribute('style');
      row.classList.remove('dragging');
      // read the new order straight from the page
      list.sets.forEach((set, si) => {
        const ul = view.querySelector(`.set-songs[data-set="${si}"]`);
        set.songIds = [...ul.querySelectorAll('.set-row')].map((li) => li.dataset.id);
      });
      await save();
      render();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  render();
}
