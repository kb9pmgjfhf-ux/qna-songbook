// Merge a library file into this device instead of replacing everything:
//   - songs and setlists that only exist on one side are kept / added
//   - if both have it, the newer change wins (editedAt); personal notes are merged per person
//   - gig logs are combined
// Songs or setlists deleted on one iPad come back from the other one's file (on purpose:
// nothing gets lost by accident).

import { mergeIncoming } from './notes.js';

const strip = ({ editedAt, notes, importedAt, ...rest }) => rest;

/** JSON with sorted keys: the same content gives the same text, whatever the key order. */
function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') {
    return `{${Object.keys(x).sort().filter((k) => x[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  }
  return JSON.stringify(x ?? null);
}

/** Same content apart from the change time; notes compared too unless ignoreNotes. */
function same(a, b, ignoreNotes = false) {
  return stable(strip(a)) === stable(strip(b))
    && (ignoreNotes || stable(a.notes || {}) === stable(b.notes || {}));
}

const time = (x) => x?.editedAt || '';

export function planMerge(data, local) {
  const plan = {
    songs: [], setlists: [], sessions: [], source: data.source,
    newSongs: [], updatedSongs: [], keptSongs: [],
    newLists: [], updatedLists: [], keptLists: [], newGigs: 0, updatedGigs: 0,
  };
  const songs = new Map(local.songs.map((s) => [s.id, s]));
  for (const inc of data.songs) {
    const mine = songs.get(inc.id);
    if (!mine) {
      plan.songs.push(inc);
      plan.newSongs.push(inc);
      continue;
    }
    if (time(inc) > time(mine)) {
      const merged = mergeIncoming(structuredClone(inc), mine);       // theirs, with my newer notes
      if (!same(merged, mine)) { plan.songs.push(merged); plan.updatedSongs.push(merged); }
    } else {
      const merged = mergeIncoming(structuredClone(mine), inc);       // mine, with their newer notes
      if (!same(merged, mine)) plan.songs.push(merged);                // only a newer note came in
      if (!same(inc, mine, true)) plan.keptSongs.push(mine);
    }
  }
  const lists = new Map(local.setlists.map((l) => [l.id, l]));
  for (const inc of data.setlists || []) {
    const mine = lists.get(inc.id);
    if (!mine) { plan.setlists.push(inc); plan.newLists.push(inc); continue; }
    if (same(inc, mine)) continue;
    if (time(inc) > time(mine)) { plan.setlists.push(inc); plan.updatedLists.push(inc); } else plan.keptLists.push(mine);
  }
  const gigs = new Map(local.sessions.map((g) => [g.id, g]));
  for (const g of data.sessions || []) {
    // finished gigs only; a gig that is still running stays on its own iPad
    if (!g?.endedAt) continue;
    const mine = gigs.get(g.id);
    if (!mine) { plan.sessions.push(g); plan.newGigs++; }
    // a log corrected later (songs added or removed for the GEMA) replaces the older one
    else if ((g.editedAt || '') > (mine.editedAt || '')) { plan.sessions.push(g); plan.updatedGigs++; }
  }
  return plan;
}

/** Text for the confirmation before merging. */
export function planText(plan) {
  const names = (list, get) => {
    const shown = list.slice(0, 6).map(get).join(', ');
    return list.length > 6 ? `${shown} … (+${list.length - 6})` : shown;
  };
  const song = (s) => s.title;
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const lines = [];
  if (plan.newSongs.length) lines.push(`Neu: ${n(plan.newSongs.length, 'Song', 'Songs')} (${names(plan.newSongs, song)})`);
  if (plan.updatedSongs.length) lines.push(`Aktualisiert, weil in der Datei neuer: ${n(plan.updatedSongs.length, 'Song', 'Songs')} (${names(plan.updatedSongs, song)})`);
  if (plan.keptSongs.length) lines.push(`Bleiben wie hier, weil hier neuer: ${n(plan.keptSongs.length, 'Song', 'Songs')} (${names(plan.keptSongs, song)})`);
  if (plan.newLists.length) lines.push(`Neue Setlists: ${names(plan.newLists, (l) => l.name)}`);
  if (plan.updatedLists.length) lines.push(`Setlists aktualisiert: ${names(plan.updatedLists, (l) => l.name)}`);
  if (plan.keptLists.length) lines.push(`Setlists bleiben wie hier (hier neuer): ${names(plan.keptLists, (l) => l.name)}`);
  if (plan.newGigs) lines.push(`Gig-Protokolle dazu: ${plan.newGigs}`);
  if (plan.updatedGigs) lines.push(`Gig-Protokolle korrigiert: ${plan.updatedGigs}`);
  return lines;
}
