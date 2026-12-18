// Chord transposition and the capo/transpose rule agreed with Moritz (see CLAUDE.md).

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 }; // H = German B

// Keys that are usually written with flats.
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1]);       // F Bb Eb Ab Db
const FLAT_MINOR = new Set([2, 7, 0, 5, 10, 3]);    // Dm Gm Cm Fm Bbm Ebm

const CHORD_RE = /^([A-H])([#b]?)(.*?)(?:\/([A-H])([#b]?))?$/;

function noteIndex(letter, accidental) {
  let i = BASE[letter];
  if (accidental === '#') i += 1;
  if (accidental === 'b') i -= 1;
  return (i + 12) % 12;
}

/** Parse "F#m7/C#" into parts; returns null for things like "N.C." or "x2". */
export function parseChord(text) {
  const m = CHORD_RE.exec(text.trim());
  if (!m) return null;
  return {
    root: noteIndex(m[1], m[2]),
    quality: m[3],
    bass: m[4] ? noteIndex(m[4], m[5]) : null,
  };
}

export function isMinor(quality) {
  return /^m(?!aj)/.test(quality);
}

/** Should a key (root index + minor flag) be spelled with flats? */
export function prefersFlats(root, minor) {
  return minor ? FLAT_MINOR.has(root) : FLAT_MAJOR.has(root);
}

/** Transpose one chord symbol by n semitones. Unknown symbols stay unchanged. */
export function transposeChord(text, n, useFlats) {
  if (!n) return text;
  const c = parseChord(text);
  if (!c) return text;
  const names = useFlats ? FLATS : SHARPS;
  const root = names[(c.root + n + 120) % 12];
  const bass = c.bass === null ? '' : '/' + names[(c.bass + n + 120) % 12];
  return root + c.quality + bass;
}

/** Key name like "F#" or "Bbm", transposed by n. */
export function transposeKey(key, n) {
  const c = key && parseChord(key);
  if (!c) return null;
  const minor = isMinor(c.quality);
  const root = (c.root + n + 120) % 12;
  return (prefersFlats(root, minor) ? FLATS : SHARPS)[root] + (minor ? 'm' : '');
}

/** Which instrument Moritz plays in a song: 'bass' (default) or 'gitarre'. */
export function moritzInstrument(song) {
  if (song.moritzInstrument) return song.moritzInstrument;
  // from the Excel column "Gitarre(n)": "Moritz" or "2 Gitarren" means Moritz plays guitar
  return /Moritz|2 Gitarren/.test(song.guitars || '') ? 'gitarre' : 'bass';
}

/** Person ('sebastian' | 'moritz') → the view for this song. */
export function instrumentRole(song, person) {
  if (person === 'moritz') return moritzInstrument(song) === 'gitarre' ? 'moritz-gitarre' : 'moritz-bass';
  return person || 'sebastian';
}

/**
 * What a device shows for a song, depending on its role.
 * Rule (confirmed 18.12.2026): all values refer to the UG sheet as stored.
 *   Sebastian sees:  sheet + transpose, plus "Capo X"
 *   sounding:        sheet + transpose + capo
 *   Moritz bass:     sounding
 *   Moritz guitar:   sounding − own capo (if set), plus "Capo X"
 */
export function viewFor(song, role) {
  const transpose = song.transpose || 0;
  const capoUnknown = song.capo === null || song.capo === undefined;
  const capo = capoUnknown ? 0 : song.capo;
  const sounding = transpose + capo;
  const moCapo = song.moritzGuitarCapo || 0;

  if (role === 'moritz-bass') {
    return { shift: sounding, showCapo: null, sounding, capoUnknown };
  }
  if (role === 'moritz-gitarre') {
    return { shift: sounding - moCapo, showCapo: moCapo || null, sounding, capoUnknown };
  }
  // Sebastian (and default when no role is chosen yet)
  return { shift: transpose, showCapo: capoUnknown ? null : capo, sounding, capoUnknown };
}
