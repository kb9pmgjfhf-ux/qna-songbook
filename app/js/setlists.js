// Setlists: overview, editor with sets, drag & drop ordering, adding songs.
import * as db from './db.js';
import { withLiveTimes, seconds } from './livetimes.js';
import { esc, toast, normalize, formatDuration, capoText, shareJson, fileSafe } from './util.js';
import { ROLES, getRole } from './settings.js';
import { activeSession } from './live.js';

function newId() {
  return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

function songMap(songs) {
  return new Map(songs.map((s) => [s.id, s]));
}

/** { seconds, missing } for a list of song ids. */
function duration(ids, byId) {
  let total = 0;
  let missing = 0;
  for (const id of ids) {
    const sec = seconds(byId.get(id));
    if (sec) total += sec;
    else missing++;
  }
  return { seconds: total, missing };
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

/** ★ for wished songs, ⛔ for no-gos of this gig. */
export function gigMark(list, songId) {
  if (list?.gig?.nogos?.includes(songId)) return '<span class="gig-mark nogo" title="No-Go">⛔</span> ';
  if (list?.gig?.wishes?.includes(songId)) return '<span class="gig-mark wish" title="Wunsch">★</span> ';
  return '';
}

// ---------- sharing a single setlist ----------

/** File with one setlist. Songs are referenced by id; artist/title help if an id is unknown. */
async function exportSetlist(list) {
  const songs = await db.getAll('songs');
  const byId = songMap(songs);
  const person = getRole();
  const data = {
    format: 'qna-setlist',
    version: 1,
    exported: new Date().toISOString(),
    from: person ? ROLES[person]?.label : null,
    setlist: list,
    songs: [...new Set([...allIds(list), ...(list.gig?.wishes || []), ...(list.gig?.nogos || [])])]
      .map((id) => ({ id, artist: byId.get(id)?.artist || '', title: byId.get(id)?.title || '' })),
  };
  await shareJson(`Setlist ${fileSafe(list.name)}.json`, data);
}

function validSetlist(l) {
  return l && typeof l.id === 'string' && typeof l.name === 'string' && Array.isArray(l.sets)
    && l.sets.every((s) => s && Array.isArray(s.songIds) && s.songIds.every((id) => typeof id === 'string'));
}

/** Adds or replaces exactly one setlist; songs, labels and other setlists stay untouched. */
export async function importSetlist(data) {
  const incoming = data.setlist;
  if (!validSetlist(incoming)) {
    toast('Die Datei enthält keine gültige Setlist.', { error: true });
    return;
  }
  const list = structuredClone(incoming);
  const songs = await db.getAll('songs');
  const byId = songMap(songs);
  const byName = new Map(songs.map((s) => [normalize(`${s.artist}|${s.title}`), s.id]));
  const info = new Map((data.songs || []).map((s) => [s.id, s]));

  // Unknown id but same artist and title here: use the local song. Otherwise keep a readable name.
  const unknown = {};
  for (const set of list.sets) {
    set.songIds = set.songIds.map((id) => {
      if (byId.has(id)) return id;
      const i = info.get(id);
      const local = i && byName.get(normalize(`${i.artist}|${i.title}`));
      if (local) return local;
      unknown[id] = i ? `${i.artist} – ${i.title}` : id;
      return id;
    });
  }
  if (list.gig) {
    for (const k of ['wishes', 'nogos']) {
      list.gig[k] = (list.gig[k] || []).map((id) => {
        if (byId.has(id)) return id;
        const i = info.get(id);
        return (i && byName.get(normalize(`${i.artist}|${i.title}`))) || null;
      }).filter(Boolean);
    }
  }
  if (Object.keys(unknown).length) list.unknown = unknown; else delete list.unknown;

  const from = data.from ? ` von ${data.from}` : '';
  const existing = await db.get('setlists', list.id);
  if (existing) {
    if (!confirm(`„${existing.name}“ gibt es auf diesem Gerät schon.\n\nDurch die Version${from} ersetzen?`)) {
      if (!confirm('Stattdessen als zusätzliche Setlist hinzufügen?')) return;
      list.id = newId();
      list.name = `${list.name} (${data.from || 'importiert'})`;
    }
  } else if (!confirm(`Setlist „${list.name}“${from} hinzufügen?`)) {
    return;
  }
  list.importedAt = new Date().toISOString();
  await db.put('setlists', list);
  const n = Object.keys(unknown).length;
  toast(n ? `Setlist übernommen. ${n} Song${n > 1 ? 's fehlen' : ' fehlt'} auf diesem Gerät.` : 'Setlist übernommen.', n ? { error: true } : undefined);
  const target = `#/setlist/${encodeURIComponent(list.id)}`;
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));   // already open: redraw
  else location.hash = target;
}

// ---------- overview ----------

export async function setlistsView(view) {
  const [all, songs] = await Promise.all([db.getAll('setlists'), db.getAll('songs').then(withLiveTimes)]);
  const lists = all.filter((l) => !l.rehearsal);   // the rehearsal list lives on the Probe page
  const byId = songMap(songs);
  lists.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name, 'de'));

  view.innerHTML = `
    <div class="title-row">
      <h1>Setlists</h1>
      <span class="btn-row tight">
        <a class="btn" href="#/repertoire">Repertoireliste</a>
        <a class="btn" href="#/vorschlag">Vorschlag …</a>
        <label class="btn">Setlist importieren …
          <input type="file" id="setlist-file" accept=".json,application/json" hidden></label>
        <button class="btn primary" id="new-list">+ Neue Setlist</button>
      </span>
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
  view.querySelector('#setlist-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      toast('Die Datei ist kein gültiges JSON.', { error: true });
      return;
    }
    if (data?.format !== 'qna-setlist') {
      toast('Das ist keine Setlist-Datei. Bibliotheken bitte unter Einstellungen importieren.', { error: true });
      return;
    }
    await importSetlist(data);
  });
}

// ---------- editor ----------

export async function setlistView(view, id) {
  const [list, songs] = await Promise.all([db.get('setlists', id), db.getAll('songs').then(withLiveTimes)]);
  if (!list) {
    view.innerHTML = '<div class="empty card">Setlist nicht gefunden. <a href="#/setlists">Zu den Setlists</a></div>';
    return;
  }
  const byId = songMap(songs);
  sessionStorage.setItem('qna.backTo', location.hash);
  // A gig with this setlist is running: show where we are and the way back.
  const running = await activeSession();
  const gig = running?.setlistId === id ? running : null;
  const played = new Set((gig?.played || []).map((p) => p.songId));
  let addTarget = list.sets.length - 1;
  let addOpen = false;
  let addQuery = '';
  let gigOpen = false;

  async function save(message) {
    list.editedAt = new Date().toISOString();
    await db.put('setlists', list);
    if (message) toast(message);
  }

  function songRow(sid, setIdx, idx, number) {
    const s = byId.get(sid);
    if (!s) {
      return `<li class="set-row" data-id="${esc(sid)}"><span class="drag" aria-label="Ziehen">⠿</span>
        <span class="num">${number}</span><span class="song-main muted">⚠︎ Fehlt auf diesem Gerät: ${esc(list.unknown?.[sid] || sid)}</span>
        <button class="icon-btn" data-remove="${setIdx}:${idx}" aria-label="Entfernen">✕</button></li>`;
    }
    const capoWarn = s.capo === null || s.capo === undefined || s.capoCheck;
    const now = gig && (gig.posSong ?? gig.current) === sid;
    const mark = gigMark(list, sid);
    return `<li class="set-row ${now ? 'gig-now' : ''} ${played.has(sid) ? 'gig-played' : ''} ${list.gig?.nogos?.includes(sid) ? 'nogo' : ''}" data-id="${esc(sid)}">
      <span class="drag" aria-label="Ziehen">⠿</span>
      <span class="num">${number}</span>
      <a class="song-main" href="#/song/${encodeURIComponent(sid)}">
        <b>${mark}${esc(s.title)}${played.has(sid) ? ' <span class="played">✓</span>' : ''}</b><span class="muted">${esc(s.artist)}</span></a>
      <span class="song-badges">
        <span class="badge ${capoWarn ? 'warn' : ''}">${esc(capoText(s.capo))}${s.capoCheck && s.capo != null ? ' ?' : ''}</span>
        <span class="dur muted" ${s.liveSec ? 'title="so lange spielt ihr ihn live"' : ''}>${esc(formatDuration(seconds(s)))}${s.liveSec ? ' ●' : ''}</span>
      </span>
      <button class="icon-btn" data-remove="${setIdx}:${idx}" aria-label="Entfernen">✕</button>
    </li>`;
  }

  function render() {
    const total = duration(allIds(list), byId);
    let number = 0;
    view.innerHTML = `
      ${gig ? `<a href="#/live" class="gig-banner">▶ Gig läuft – <b>zurück zum Gig</b>
        <span>Änderungen gelten sofort. ✓ = schon gespielt, gelb = aktueller Song.</span></a>`
        : '<a href="#/setlists" class="back">‹ Setlists</a>'}
      <div class="list-head">
        <input class="title-input" id="list-name" value="${esc(list.name)}" aria-label="Name der Setlist">
        <input type="date" class="date-input" id="list-date" value="${esc(list.date || '')}" aria-label="Datum">
      </div>
      <div class="list-summary">
        <span><b>${allIds(list).length}</b> Songs · Gesamt <b>${durationText(total)}</b></span>
        <span class="btn-row tight">
          <button class="btn small" id="add-open">+ Songs hinzufügen</button>
          <button class="btn small" id="add-set">+ Set</button>
          <button class="btn small" id="share-list">Teilen</button>
          <button class="btn small" id="print-list">Drucken</button>
          <button class="btn small" id="copy-list">Kopieren</button>
          <button class="btn small danger" id="delete-list">Löschen</button>
        </span>
      </div>
      ${gigInfoHtml()}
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
      ${addOpen ? addPanel() : ''}
      ${printHtml()}`;
    bind();
  }

  // ----- paper setlist (print / PDF): big, with capo, as a backup on stage -----

  function printHtml() {
    let n = 0;
    const g = list.gig || {};
    return `<div class="print-only setlist-print">
      <h1>${esc(list.name)}</h1>
      <p>${[list.date ? formatDate(list.date) : '', g.place].filter(Boolean).map(esc).join(' · ')}</p>
      ${list.sets.map((set) => `
        <section class="sp-set">
          <h2>${esc(set.name)} <small>${set.songIds.length} Songs · ${esc(formatDuration(duration(set.songIds, byId).seconds))}</small></h2>
          <table>${set.songIds.map((sid) => {
            const x = byId.get(sid);
            const capo = x ? capoText(x.capo) + (x.transpose ? ` · Tr ${x.transpose > 0 ? '+' : ''}${x.transpose}` : '') : '';
            return `<tr><td class="sp-n">${++n}</td>
              <td><b>${gigMark(list, sid).replace(/<[^>]+>/g, '')}${esc(x?.title || list.unknown?.[sid] || sid)}</b> <span>${esc(x?.artist || '')}</span></td>
              <td class="sp-capo">${esc(capo)}</td><td class="sp-dur">${esc(formatDuration(seconds(x)))}</td></tr>`;
          }).join('')}</table>
        </section>`).join('')}
    </div>`;
  }

  // ----- gig infos: place, schedule, wishes, no-gos -----

  function gigInfoHtml() {
    const g = list.gig || {};
    const pickList = (key, label, hint) => `
      <div class="gig-pick" data-pick="${key}">
        <span class="muted small">${label}</span>
        <div class="chips">${(g[key] || []).map((sid) => `<span class="chip on">${key === 'wishes' ? '★' : '⛔'} ${esc(byId.get(sid)?.title || sid)}
          <button class="chip-x" data-unpick="${key}:${esc(sid)}" aria-label="Entfernen">✕</button></span>`).join('')}</div>
        <input type="search" class="info-input" data-pick-search="${key}" placeholder="${hint}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
        <ul class="song-list pick-results" data-pick-results="${key}"></ul>
      </div>`;
    const count = (g.wishes?.length || 0) + (g.nogos?.length || 0);
    return `<details class="gig-info card" ${gigOpen ? 'open' : ''}>
      <summary><b>Gig-Infos</b> <span class="muted">${[g.place, count ? `${g.wishes?.length || 0} Wünsche · ${g.nogos?.length || 0} No-Gos` : '']
        .filter(Boolean).map(esc).join(' · ') || 'Ort, Ablauf, Wünsche, No-Gos'}</span></summary>
      <div class="rep-form">
        <label>Ort <input class="info-input" data-gig="place" value="${esc(g.place || '')}" placeholder="z. B. Weingut Müller, Bad Dürkheim"></label>
        <label>Ablauf <textarea class="info-input" data-gig="ablauf" rows="4" placeholder="z. B. 14:00 Trauung · 15:00 Sektempfang · ab 21:00 Party">${esc(g.ablauf || '')}</textarea></label>
        ${pickList('wishes', 'Wunschsongs (★ in Setlist und Live-Modus)', 'Wunschsong suchen …')}
        <label>Weitere Wünsche / Infos des Paares <textarea class="info-input" data-gig="wishText" rows="2">${esc(g.wishText || '')}</textarea></label>
        ${pickList('nogos', 'No-Gos (⛔, Warnung im Live-Modus)', 'Song suchen, der nicht gespielt werden soll …')}
        <label>Weitere No-Gos <textarea class="info-input" data-gig="nogoText" rows="2" placeholder="z. B. kein Helene Fischer, nichts über Ex-Freundinnen">${esc(g.nogoText || '')}</textarea></label>
      </div>
    </details>`;
  }

  function bindGigInfo() {
    const box = view.querySelector('.gig-info');
    box.addEventListener('toggle', () => { gigOpen = box.open; });
    box.querySelectorAll('[data-gig]').forEach((el) => el.addEventListener('change', () => {
      list.gig = { ...(list.gig || {}), [el.dataset.gig]: el.value.trim() };
      save();
    }));
    box.querySelectorAll('[data-pick-search]').forEach((input) => input.addEventListener('input', () => {
      const key = input.dataset.pickSearch;
      const tokens = normalize(input.value).split(/\s+/).filter(Boolean);
      const results = box.querySelector(`[data-pick-results="${key}"]`);
      const hits = tokens.length ? songs.filter((x) => tokens.every((t) => normalize(`${x.title} ${x.artist}`).includes(t))).slice(0, 8) : [];
      results.innerHTML = hits.map((x) => `<li><button class="add-row" data-pick-add="${key}:${esc(x.id)}">
        <span class="song-main"><b>${esc(x.title)}</b><span class="muted">${esc(x.artist)}</span></span><span class="add-mark">+</span></button></li>`).join('');
      results.querySelectorAll('[data-pick-add]').forEach((b) => b.addEventListener('click', async () => {
        const [k, sid] = b.dataset.pickAdd.split(':');
        const g = list.gig = { ...(list.gig || {}) };
        g[k] = [...new Set([...(g[k] || []), sid])];
        const other = k === 'wishes' ? 'nogos' : 'wishes';
        g[other] = (g[other] || []).filter((x) => x !== sid);
        await save();
        render();
        view.querySelector(`[data-pick-search="${k}"]`)?.focus();
      }));
    }));
    box.querySelectorAll('[data-unpick]').forEach((b) => b.addEventListener('click', async () => {
      const [k, sid] = b.dataset.unpick.split(':');
      list.gig[k] = (list.gig[k] || []).filter((x) => x !== sid);
      await save();
      render();
    }));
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
    bindGigInfo();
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
    view.querySelector('#share-list').addEventListener('click', () => exportSetlist(list));
    view.querySelector('#print-list').addEventListener('click', () => window.print());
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
