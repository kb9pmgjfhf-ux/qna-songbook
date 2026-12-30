// Real song lengths from the gigs: live mode notes when each song comes up
// (session.log). The time until the next song is how long you really played it.
// The median over all gigs is used for set clock, setlist length, suggestions and
// autoscroll instead of the length of the original recording. Nothing is saved in
// the song itself; it is worked out from the gig logs each time.

import * as db from './db.js';

const MIN = 45;            // shorter: just skipped through
const MAX_PLAIN = 600;     // without a known length: anything over 10 min is a break
const MAX_FACTOR = 1.8;    // with a known length: more than 1.8× is a break or chat

function median(list) {
  const a = [...list].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
}

export function liveTimes(songs, sessions) {
  const byId = new Map(songs.map((s) => [s.id, s]));
  const found = new Map();
  for (const g of sessions) {
    const log = g.log || [];
    for (let i = 0; i + 1 < log.length; i++) {
      const { songId, at } = log[i];
      if (log[i + 1].songId === songId) continue;   // (older logs: same song tapped again)
      const sec = (Date.parse(log[i + 1].at) - Date.parse(at)) / 1000;
      const known = byId.get(songId)?.durationSec;
      const max = known ? known * MAX_FACTOR : MAX_PLAIN;
      if (sec < MIN || sec > max) continue;
      if (!found.has(songId)) found.set(songId, []);
      found.get(songId).push(Math.round(sec));
    }
  }
  const out = new Map();
  for (const [id, list] of found) out.set(id, { sec: median(list), count: list.length });
  return out;
}

/** Adds liveSec / liveCount to the song objects in memory (not saved). */
export async function withLiveTimes(songs) {
  const times = liveTimes(songs, await db.getAll('sessions'));
  for (const s of songs) {
    const t = times.get(s.id);
    if (t) { s.liveSec = t.sec; s.liveCount = t.count; }
  }
  return songs;
}

/** Length to plan with: as played live if known, else the original recording. */
export function seconds(song) {
  return song?.liveSec || song?.durationSec || 0;
}
