// Statistics from the gig logs: most played songs, songs not played for a long time,
// and well-rehearsed songs that never made it into a gig.

import * as db from './db.js';
import { esc } from './util.js';

function day(iso) {
  return iso ? new Date(iso).toLocaleDateString('de-DE') : '';
}

function gigDay(g) {
  return g.date || g.startedAt?.slice(0, 10) || '';
}

export async function statsView(view) {
  const [songs, sessions] = await Promise.all([db.getAll('songs'), db.getAll('sessions')]);
  const gigs = sessions.filter((s) => s.endedAt && s.played?.length);
  const byId = new Map(songs.map((s) => [s.id, s]));
  const count = new Map();
  const last = new Map();
  for (const g of gigs) {
    const d = gigDay(g);
    for (const p of g.played) {
      if (!p.songId || !byId.has(p.songId)) continue;
      count.set(p.songId, (count.get(p.songId) || 0) + 1);
      if (!last.has(p.songId) || last.get(p.songId) < d) last.set(p.songId, d);
    }
  }
  const total = [...count.values()].reduce((a, b) => a + b, 0);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1] || (last.get(b[0]) || '').localeCompare(last.get(a[0]) || '')).slice(0, 25);
  const ready = songs.filter((s) => s.status === '0');
  const longAgo = ready.filter((s) => last.has(s.id)).sort((a, b) => last.get(a.id).localeCompare(last.get(b.id))).slice(0, 25);
  const never = ready.filter((s) => !count.has(s.id))
    .sort((a, b) => a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de'));

  const row = (s, right) => `<li class="stat-row"><span class="song-main"><a href="#/song/${encodeURIComponent(s.id)}"><b>${esc(s.title)}</b></a>
    <span class="muted">${esc(s.artist)}</span></span><span class="muted">${right}</span></li>`;

  view.innerHTML = `
    <a href="#/live" class="back">‹ Live</a>
    <h1>Statistik</h1>
    <div class="card"><div class="stats">
      <div class="stat"><b>${gigs.length}</b><span>Gigs protokolliert</span></div>
      <div class="stat"><b>${total}</b><span>Songs gespielt</span></div>
      <div class="stat"><b>${count.size}</b><span>verschiedene Songs</span></div>
    </div>
    <p class="muted">Gezählt werden die Gig-Protokolle auf diesem Gerät${gigs.length ? ` seit ${day(gigs.map(gigDay).sort()[0])}` : ''}.</p></div>
    ${gigs.length ? `
    <h2>Am häufigsten gespielt</h2>
    <ol class="song-list stat-list">${top.map(([id, n]) => row(byId.get(id), `${n}× · zuletzt ${day(last.get(id))}`)).join('')}</ol>
    <h2>Lange nicht gespielt <span class="muted small">(Status „Sitzt“)</span></h2>
    <ul class="song-list stat-list">${longAgo.map((s) => row(s, `zuletzt ${day(last.get(s.id))}`)).join('') || '<li class="empty">–</li>'}</ul>`
    : '<div class="empty card">Noch keine Gigs protokolliert. Nach dem ersten Gig im Live-Modus steht hier, was ihr wie oft spielt.</div>'}
    <h2>Noch nie live gespielt <span class="muted small">(Status „Sitzt“, ${never.length})</span></h2>
    <ul class="song-list stat-list">${never.map((s) => row(s, '')).join('') || '<li class="empty">Alle schon gespielt.</li>'}</ul>`;
}
