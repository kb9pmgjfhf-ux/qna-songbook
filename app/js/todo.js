// "Baustellen": everything that is still missing in the library, to work through
// (e.g. in rehearsal with Sebastian). Each row opens the song page.

import * as db from './db.js';
import { esc, STATUS, capoText } from './util.js';

const KEY = 'qna.todo.all';
const CHECKS = [
  { key: 'capo', title: 'Capo fehlt', hint: 'Mit oder ohne Capo? Unter „Song bearbeiten“ eintragen (0 = ohne).', test: (s) => s.capo === null || s.capo === undefined },
  { key: 'capoCheck', title: 'Capo unsicher', hint: 'Unklarer Eintrag aus der Excel – bitte prüfen.', test: (s) => s.capoCheck && s.capo !== null && s.capo !== undefined, extra: (s) => s.capoCheck },
  { key: 'sheet', title: 'Kein Sheet', hint: 'Auf der Songseite „Sheet einfügen“ (Copy & Paste), oder mir den UG-Link schicken.', test: (s) => !s.sheet },
  { key: 'duration', title: 'Länge fehlt', hint: 'Unter „Song bearbeiten“ eintragen (m:ss). Wichtig für Set-Uhr und Setlist-Dauer.', test: (s) => !s.durationSec },
  { key: 'bpm', title: 'Tempo fehlt', hint: 'In der Probe mit „Tap“ auf der Songseite einklopfen.', test: (s) => !s.bpm },
  { key: 'bpmCheck', title: 'Tempo prüfen', hint: 'Automatisch ermittelt, evtl. doppelt/halb so schnell. Mit „Tap“ prüfen.', test: (s) => s.bpm && s.bpmCheck, extra: (s) => `♩ ${Math.round(s.bpm)} – ${s.bpmCheck}` },
];

export async function todoView(view) {
  const songs = (await db.getAll('songs'))
    .sort((a, b) => a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de'));
  let all = localStorage.getItem(KEY) === '1';
  const open = new Set();

  function draw() {
    const pool = all ? songs : songs.filter((s) => ['0', 'A'].includes(String(s.status)));
    const remarks = songs.filter((s) => s.remark).length;
    view.innerHTML = `
      <h1>Baustellen</h1>
      <p class="muted">Was in der Bibliothek noch fehlt. Antippen öffnet den Song, „‹ Baustellen“ führt zurück.</p>
      <div class="segmented todo-scope">
        <button data-all="0" class="${all ? '' : 'on'}">Nur „Sitzt“ und „Proben“</button>
        <button data-all="1" class="${all ? 'on' : ''}">Alle Songs</button>
      </div>
      ${CHECKS.map((c) => {
        const list = pool.filter(c.test);
        if (!list.length) return `<div class="card todo-done">✓ ${esc(c.title)}: nichts offen</div>`;
        return `<details class="card todo" data-key="${c.key}" ${open.has(c.key) ? 'open' : ''}>
          <summary><b>${esc(c.title)}</b> <span class="badge warn">${list.length}</span></summary>
          <p class="muted small">${esc(c.hint)}</p>
          <ul class="song-list">${list.map((s) => `<li><a class="song-row" href="#/song/${encodeURIComponent(s.id)}">
            <span class="song-main"><b>${esc(s.title)}</b><span class="muted">${esc(s.artist)}${c.extra ? ` · ${esc(c.extra(s))}` : ''}</span></span>
            <span class="song-badges">${s.status && STATUS[s.status] ? `<span class="badge status-${esc(s.status)}">${esc(STATUS[s.status].label)}</span>` : ''}
              <span class="badge">${esc(capoText(s.capo))}</span></span></a></li>`).join('')}</ul>
        </details>`;
      }).join('')}
      ${remarks ? `<a class="card todo-link" href="#/einstellungen"><b>Bemerkungen aufteilen</b> <span class="badge warn">${remarks}</span>
        <span class="muted"> · in den Einstellungen ›</span></a>` : '<div class="card todo-done">✓ Bemerkungen aufgeteilt</div>'}`;
    view.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => {
      all = b.dataset.all === '1';
      localStorage.setItem(KEY, all ? '1' : '0');
      draw();
    }));
    view.querySelectorAll('details.todo').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) open.add(d.dataset.key); else open.delete(d.dataset.key);
      sessionStorage.setItem('qna.todo.open', [...open].join(','));
    }));
  }
  (sessionStorage.getItem('qna.todo.open') || '').split(',').filter(Boolean).forEach((k) => open.add(k));
  sessionStorage.setItem('qna.backTo', '#/baustellen');
  draw();
}
