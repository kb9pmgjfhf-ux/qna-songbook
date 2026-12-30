// Gig log: the songs actually played at a gig, to correct and hand on (GEMA).
// A gig is a "session" from live mode: { id, name, startedAt, endedAt, played: [{ songId, at }], … }.
// Extra fields set here: date (yyyy-mm-dd), place, and free entries { artist, title, at, free: true }
// for songs that are not in the library.
import * as db from './db.js';
import { esc, toast, normalize, shareFile, fileSafe } from './util.js';

function gigDate(gig) {
  return gig.date || gig.startedAt.slice(0, 10);
}

function formatDay(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Rows for display and export: artist and title only, in the order played. */
function rows(gig, byId) {
  return gig.played.map((p, i) => {
    const s = p.songId ? byId.get(p.songId) : null;
    return { i, artist: s?.artist ?? p.artist ?? '?', title: s?.title ?? p.title ?? p.songId ?? '?', at: p.at, free: !!p.free };
  });
}

/** CSV for Numbers/Excel: semicolons and a BOM, so German Excel reads umlauts and columns right. */
function toCsv(gig, list) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = [['Gig', gig.name], ['Datum', formatDay(gigDate(gig))], ['Ort', gig.place || ''], []];
  const body = [['Nr', 'Interpret', 'Titel'], ...list.map((r, n) => [n + 1, r.artist, r.title])];
  return '\ufeff' + [...head, ...body].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

export async function gigView(view, id) {
  const [gig, songs] = await Promise.all([db.get('sessions', id), db.getAll('songs')]);
  if (!gig) {
    view.innerHTML = '<div class="empty card">Gig nicht gefunden. <a href="#/live">Zu Live</a></div>';
    return;
  }
  const byId = new Map(songs.map((s) => [s.id, s]));
  let addOpen = false;
  let query = '';

  const save = async (message) => {
    gig.editedAt = new Date().toISOString();   // corrections reach the other iPad on the next merge
    try {
      await db.put('sessions', gig);
      if (message) toast(message);
    } catch (err) {
      toast(`Nicht gespeichert: ${err.message}`);
    }
  };

  function resultsHtml() {
    const q = normalize(query.trim());
    if (!q) return '<li class="muted empty">Titel oder Interpret eingeben …</li>';
    const hits = songs.filter((s) => normalize(`${s.title} ${s.artist}`).includes(q)).slice(0, 30);
    return hits.map((s) => `<li><button class="add-row" data-add="${esc(s.id)}">
        <span class="song-main"><b>${esc(s.title)}</b><span class="muted">${esc(s.artist)}</span></span>
        <span class="add-mark">+</span></button></li>`).join('')
      || '<li class="muted empty">Nicht in der Bibliothek – unten frei eintragen.</li>';
  }

  function render() {
    const list = rows(gig, byId);
    view.innerHTML = `
      <a href="#/live" class="back no-print">‹ Live</a>
      <div class="no-print">
        <div class="list-head">
          <input class="title-input" id="gig-name" value="${esc(gig.name)}" aria-label="Name des Gigs">
          <input type="date" class="date-input" id="gig-date" value="${esc(gigDate(gig))}" aria-label="Datum">
        </div>
        <input class="info-input gig-place" id="gig-place" value="${esc(gig.place || '')}" placeholder="Ort / Anlass, z. B. Hochzeit Müller, Kaiserslautern">
        <div class="list-summary">
          <span><b>${list.length}</b> Songs gespielt${gig.endedAt ? '' : ' · <span class="warn">Gig läuft noch</span>'}</span>
          <span class="btn-row tight">
            <button class="btn small" id="add-open">+ Song ergänzen</button>
            <button class="btn small primary" id="print">PDF / Drucken</button>
            <button class="btn small" id="csv">Tabelle (CSV)</button>
            <button class="btn small danger" id="delete-gig">Löschen</button>
          </span>
        </div>
        <p class="muted small">Ein Song zählt als gespielt, wenn er im Live-Modus mindestens 45 Sekunden angezeigt wurde.
          Falsch gezählte Songs mit ✕ entfernen.</p>
        <ol class="song-list gig-list">${list.map((r, n) => `
          <li class="gig-row"><span class="num">${n + 1}</span>
            <span class="song-main"><b>${esc(r.title)}</b><span class="muted">${esc(r.artist)}${r.free ? ' · frei eingetragen' : ''}</span></span>
            <span class="muted small">${esc(new Date(r.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }))}</span>
            <button class="icon-btn" data-remove="${r.i}" aria-label="Entfernen">✕</button></li>`).join('')
          || '<li class="empty muted">Keine Songs protokolliert.</li>'}</ol>
      </div>

      <!-- what the PDF / printout shows -->
      <div class="print-only gig-print">
        <h1>Musikfolge</h1>
        <p><b>${esc(gig.name)}</b><br>${esc(formatDay(gigDate(gig)))}${gig.place ? ` · ${esc(gig.place)}` : ''}<br>
          Quite nice actually</p>
        <table><thead><tr><th>Nr</th><th>Interpret</th><th>Titel</th></tr></thead>
          <tbody>${list.map((r, n) => `<tr><td>${n + 1}</td><td>${esc(r.artist)}</td><td>${esc(r.title)}</td></tr>`).join('')}</tbody></table>
      </div>

      ${addOpen ? `<div class="sheet-overlay" id="gig-add"><div class="add-box">
        <div class="add-head">
          <input type="search" class="search" id="gig-q" placeholder="Song suchen …" value="${esc(query)}" autocomplete="off">
          <button class="btn" id="add-close">Fertig</button>
        </div>
        <ul class="song-list" id="add-results">${resultsHtml()}</ul>
        <form class="free-entry" id="free-form">
          <div class="muted small">Nicht in der Bibliothek? Frei eintragen:</div>
          <input class="info-input" id="free-artist" placeholder="Interpret" required>
          <input class="info-input" id="free-title" placeholder="Titel" required>
          <button class="btn">Eintragen</button>
        </form>
      </div></div>` : ''}`;
    bind();
  }

  function addPlayed(entry) {
    const last = gig.played[gig.played.length - 1]?.at;
    gig.played.push({ ...entry, at: gig.endedAt || last || new Date().toISOString(), added: true });
  }

  function bind() {
    const v = (sel) => view.querySelector(sel);
    v('#gig-name').addEventListener('change', (e) => { gig.name = e.target.value.trim() || gig.name; save('Gespeichert.'); render(); });
    v('#gig-date').addEventListener('change', (e) => { gig.date = e.target.value || null; save('Gespeichert.'); render(); });
    v('#gig-place').addEventListener('change', (e) => { gig.place = e.target.value.trim(); save('Gespeichert.'); render(); });
    view.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
      const [removed] = gig.played.splice(Number(b.dataset.remove), 1);
      const s = removed.songId ? byId.get(removed.songId) : null;
      save(`„${s?.title ?? removed.title}“ entfernt.`);
      render();
    }));
    v('#add-open').addEventListener('click', () => { addOpen = true; render(); v('#gig-q').focus(); });
    v('#print').addEventListener('click', () => window.print());
    v('#csv').addEventListener('click', () => {
      const name = `GEMA ${fileSafe(gig.name)} ${gigDate(gig)}.csv`;
      shareFile(name, toCsv(gig, rows(gig, byId)), 'text/csv');
    });
    v('#delete-gig').addEventListener('click', async () => {
      if (!confirm(`Protokoll „${gig.name}“ löschen? Das lässt sich nicht rückgängig machen.`)) return;
      await db.remove('sessions', gig.id);
      toast('Protokoll gelöscht.');
      location.hash = '#/live';
    });
    if (!addOpen) return;
    v('#gig-add').addEventListener('click', (e) => { if (e.target.id === 'gig-add') { addOpen = false; render(); } });
    v('#add-close').addEventListener('click', () => { addOpen = false; render(); });
    v('#gig-q').addEventListener('input', (e) => { query = e.target.value; v('#add-results').innerHTML = resultsHtml(); });
    v('#add-results').addEventListener('click', (e) => {
      const sid = e.target.closest('[data-add]')?.dataset.add;
      if (!sid) return;
      addPlayed({ songId: sid });
      save(`„${byId.get(sid).title}“ ergänzt.`);
      render();
    });
    v('#free-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const artist = v('#free-artist').value.trim();
      const title = v('#free-title').value.trim();
      if (!artist || !title) return;
      addPlayed({ artist, title, free: true });
      save(`„${title}“ eingetragen.`);
      render();
    });
  }

  render();
}

/** All finished gigs, newest first, for the live start page. */
export function gigListHtml(sessions) {
  const done = sessions.filter((s) => s.endedAt)
    .sort((a, b) => gigDate(b).localeCompare(gigDate(a)) || b.startedAt.localeCompare(a.startedAt));
  if (!done.length) return '';
  return `<div class="title-row"><h2>Gespielte Gigs <span class="muted">(Protokolle für die GEMA)</span></h2>
      <a class="btn small" href="#/statistik">Statistik</a></div>
    <ul class="song-list">${done.map((s) => `
      <li><a class="song-row" href="#/gig/${encodeURIComponent(s.id)}">
        <span class="song-main"><b>${esc(s.name)}</b>
          <span class="muted">${esc(formatDay(gigDate(s)))}${s.place ? ` · ${esc(s.place)}` : ''} · ${s.played.length} Songs</span></span>
        <span class="add-mark">Protokoll ›</span></a></li>`).join('')}</ul>`;
}
