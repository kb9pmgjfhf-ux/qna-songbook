// Turn pasted text into the app's sheet format, so chords can be transposed.
// Understands:
//   - chords above lyrics (as copied from Ultimate Guitar or most chord websites)
//   - ChordPro style chords inside the lyrics: "[Am]Hello [C]world"
//   - Ultimate Guitar's own format with [ch]…[/ch] (kept as it is)
//   - section names like "Verse 1", "Chorus:", "Refrain" or "[Bridge]"
// In the app format a chord is written as [ch]Am[/ch] on its own chord line.

const CHORD = /^\(?[A-H](#|b)?(m|maj|min|dim|aug|sus|add|M|°|ø|\+|-)?\d*((maj|sus|add|b|#|\+|-|\/)?\d+)*(\([^)]*\))?(\/[A-H](#|b)?)?\)?$/;
const EXTRA = /^(\||\|\||x\d+|\(x\d+\)|\d+x|N\.?C\.?|%|-+|\/|\.\.\.?)$/i;
const SECTION = /^\[?\s*(intro|verse|strophe|pre-?chorus|chorus|refrain|bridge|outro|solo|interlude|instrumental|zwischenspiel|ende|coda|hook|break)\b[^\]]*?\]?\s*:?\s*$/i;

export function isChord(token) {
  return CHORD.test(token);
}

/** A line made only of chords (and bar lines, "x2" …) with at least one chord. */
function isChordLine(line) {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  let chords = 0;
  for (const t of tokens) {
    if (isChord(t)) chords++;
    else if (!EXTRA.test(t)) return false;
  }
  return chords > 0;
}

function markChords(line) {
  return line.replace(/\S+/g, (t) => {
    if (!isChord(t)) return t;
    const bare = t.replace(/^\(|\)$/g, '');
    return t.replace(bare, `[ch]${bare}[/ch]`);
  });
}

/** "[Am]Hello [C]world" -> chord line above the lyric line. */
function splitInline(line) {
  let chords = '';
  let text = '';
  const re = /\[([^\]]+)\]/g;
  let last = 0;
  let m;
  while ((m = re.exec(line))) {
    text += line.slice(last, m.index);
    last = re.lastIndex;
    if (!isChord(m[1])) { text += m[0]; continue; }
    const col = Math.max(text.length, chords.length ? chords.length + 1 : 0);
    text = text.padEnd(col);
    chords = chords.padEnd(col) + m[1];
  }
  text += line.slice(last);
  return [markChords(chords), text.trimEnd()];
}

function hasInlineChords(line) {
  const m = line.match(/\[([^\]]+)\]/g) || [];
  return m.some((b) => isChord(b.slice(1, -1))) && line.replace(/\[[^\]]+\]/g, '').trim().length > 0;
}

export function convertPaste(text) {
  const raw = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\u00a0/g, ' ');
  if (raw.includes('[ch]')) return raw.trim();   // already in Ultimate Guitar's format
  const out = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) { out.push(''); continue; }
    if (SECTION.test(trimmed) && !isChordLine(trimmed)) {
      const name = trimmed.replace(/^\[|\]$|:$/g, '').trim();
      out.push(`[${name.charAt(0).toUpperCase()}${name.slice(1)}]`);
      continue;
    }
    if (isChordLine(line)) { out.push(markChords(line.trimEnd())); continue; }
    if (hasInlineChords(line)) { out.push(...splitInline(line)); continue; }
    out.push(line.trimEnd());
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Back to plain text for editing a pasted sheet. */
export function plainText(content) {
  return String(content || '').replace(/\[\/?ch\]/g, '').replace(/\[\/?tab\]/g, '');
}

export function countChords(content) {
  return (String(content).match(/\[ch\]/g) || []).length;
}
