// Personal notes: one per person and song, stored as
//   song.notes = { sebastian: { text, at }, moritz: { text, at } }
// "at" is the time of the last change; on a library import the newer note wins,
// so importing the other person's library never throws away a newer note of yours.
// The old shared remark from the Excel (song.remark) is split once onto the persons.

export const PERSONS = { sebastian: 'Sebastian', moritz: 'Moritz' };

export function getNote(song, person) {
  return song.notes?.[person]?.text || '';
}

export function setNote(song, person, text) {
  song.notes = song.notes || {};
  song.notes[person] = { text: text.trim(), at: new Date().toISOString() };
}

/** target: 'sebastian' | 'moritz' | 'beide' | 'weg' */
export function splitRemark(song, target) {
  const remark = (song.remark || '').trim();
  const persons = target === 'beide' ? ['sebastian', 'moritz'] : target in PERSONS ? [target] : [];
  for (const p of persons) {
    const old = getNote(song, p);
    setNote(song, p, old && old !== remark ? `${old} · ${remark}` : remark);
  }
  song.remark = null;
  song.remarkSplitAt = new Date().toISOString();   // remembered, so an older import cannot bring it back
}

/** Merge notes of a song from another device into the local one (newer note wins per person). */
export function mergeIncoming(incoming, local) {
  if (!local) return incoming;
  const notes = { ...(incoming.notes || {}) };
  for (const p of Object.keys(PERSONS)) {
    const mine = local.notes?.[p];
    const theirs = incoming.notes?.[p];
    if (mine && (!theirs || (mine.at || '') > (theirs.at || ''))) notes[p] = mine;
  }
  incoming.notes = notes;
  // Remark already split here but not in the file: keep it split.
  if (local.remarkSplitAt && incoming.remark && !incoming.remarkSplitAt) {
    incoming.remark = null;
    incoming.remarkSplitAt = local.remarkSplitAt;
  }
  return incoming;
}
