// Renders an Ultimate Guitar sheet ([ch]…[/ch], [tab]…[/tab], [Verse]) as HTML,
// transposed by `shift` semitones, keeping chords aligned above the lyrics.
import { esc } from './util.js';
import { parseChord, isMinor, prefersFlats, transposeChord, transposeKey } from './chords.js';

const CH_RE = /\[ch\](.*?)\[\/ch\]/g;

/** Original key: the author's key if UG has one, otherwise the first chord. */
export function originalKey(sheet) {
  if (sheet.authorTonality) return sheet.authorTonality;
  // first real chord (skips "N.C.", "x2" and the like)
  const m = [...sheet.content.matchAll(CH_RE)].find((x) => parseChord(x[1]));
  return m ? m[1].replace(/\/.*$/, '').replace(/^([A-H][#b]?)(m(?!aj))?.*$/, '$1$2') : null;
}

function renderLine(line, shift, useFlats) {
  const raw = line.replace(/\[\/?tab\]/g, '');
  const trimmed = raw.trim();

  // Section headers like [Verse 1] or [Chorus]
  if (/^\[[^\]]+\]$/.test(trimmed) && !trimmed.includes('[ch]')) {
    return `<span class="sec">${esc(trimmed.slice(1, -1))}</span>`;
  }

  // Split into text and chords; when a chord gets longer or shorter,
  // take away or add spaces after it so the next chords stay in place.
  let out = '';
  let debt = 0;
  let last = 0;
  const parts = [];
  for (const m of raw.matchAll(CH_RE)) {
    parts.push({ text: raw.slice(last, m.index) });
    parts.push({ chord: m[1] });
    last = m.index + m[0].length;
  }
  parts.push({ text: raw.slice(last) });

  parts.forEach((p, i) => {
    if (p.chord !== undefined) {
      const shown = transposeChord(p.chord, shift, useFlats);
      debt += shown.length - p.chord.length;
      out += `<span class="ch">${esc(shown)}</span>`;
      return;
    }
    let text = p.text;
    if (debt > 0) {
      const spaces = /^ */.exec(text)[0].length;
      const nextIsChord = parts[i + 1]?.chord !== undefined;
      const keep = nextIsChord ? 1 : 0;
      const remove = Math.max(0, Math.min(debt, spaces - keep));
      text = text.slice(remove);
      debt -= remove;
    } else if (debt < 0) {
      text = ' '.repeat(-debt) + text;
      debt = 0;
    }
    out += esc(text);
  });
  return out;
}

/** Returns { html, key } for the given sheet and shift. */
export function renderSheet(sheet, shift) {
  const key0 = originalKey(sheet);
  const key = key0 ? transposeKey(key0, shift) : null;
  let useFlats = false;
  if (key) {
    const c = parseChord(key);
    useFlats = prefersFlats(c.root, isMinor(c.quality));
  }
  const html = sheet.content
    .split('\n')
    .map((line) => renderLine(line, shift, useFlats))
    .join('\n');
  return { html, key };
}
