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

/**
 * A line without chords that starts with a section word is a heading only if it looks
 * like one: in [ ], with a colon, or followed by little more than a number, x2 or (…).
 * "Chorus", "[Verse 2]", "Refrain x2", "Bridge (Sax):", "Intro riff" are headings;
 * lyrics like "Break my heart again" or "Ende gut, alles gut" are not.
 */
function looksLikeHeading(line, rest) {
  if (/^\[.*\]$/.test(line) || line.includes(':')) return true;
  const words = rest.split(/\s+/).filter((w) => !/^(\d+|x\s?\d+|\d+x|\([^)]*\))$/i.test(w));
  return words.length <= 1 && !/[,.!?]/.test(rest);
}

function isChord(token) {
  return CHORD.test(token);
}

// Authors decorate chords: "|F", "(D*)", "Asus2,". Strip that before testing.
function core(token) {
  return token.replace(/^[(|]+/, '').replace(/[)|*,.:]+$/, '');
}

// Other things that may stand on a chord line: bars, repeats, fingerings (320003), arrows …
const FILLER = /^(x?\d+x?|\(?\d+x\)?|\(?x\d+\)?|[0-9x]{6}|_+|=+|-+|\*+|>|->|N\.?C\.?|%|\/|\.\.\.?)$/i;

/** A line made only of chords (and bar lines, "x2", fingerings …) with at least one chord. */
function isChordLine(line) {
  const tokens = line.trim().split(/[\s|]+/).filter(Boolean);
  if (!tokens.length) return false;
  let chords = 0;
  for (const t of tokens) {
    if (isChord(core(t))) chords++;
    else if (!FILLER.test(t) && !EXTRA.test(t)) return false;
  }
  return chords > 0;
}

function markChords(line) {
  return line.replace(/[^\s|]+/g, (t) => {
    const c = core(t);
    return isChord(c) ? t.replace(c, `[ch]${c}[/ch]`) : t;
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

function clean(text) {
  return String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\u00a0/g, ' ');
}

/** One pasted line -> one or two lines in the app format. */
function convertLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return [''];
  if (SECTION.test(trimmed) && !isChordLine(trimmed)) {
    const word = trimmed.match(/^\[?\s*[^\s:\]]+(\s+\d+)?/)[0];
    const rest = trimmed.slice(word.length).replace(/^[\]\s:]+/, '');
    const chords = rest && rest.split(/[\s|]+/).some((t) => isChord(core(t)));
    if (!chords && looksLikeHeading(trimmed, rest)) {
      const name = trimmed.replace(/^\[|\]$|:$/g, '').trim();
      return [`[${name.charAt(0).toUpperCase()}${name.slice(1)}]`];
    }
    if (chords) return [markChords(line.trimEnd())];      // "Intro: G D Em" keeps its chords
  }
  if (isChordLine(line)) return [markChords(line.trimEnd())];
  if (hasInlineChords(line)) return splitInline(line);
  return [line.trimEnd()];
}

export function convertPaste(text) {
  const raw = clean(text);
  if (raw.includes('[ch]')) return raw.trim();   // already in Ultimate Guitar's format
  return raw.split('\n').flatMap(convertLine).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Edited text of an existing sheet: lines that are unchanged keep their original
 * chord marks (exactly as on Ultimate Guitar); only changed or new lines are detected anew.
 */
export function convertEdited(text, originalContent) {
  const known = new Map();
  for (const line of String(originalContent || '').split('\n')) {
    const plain = plainText(line).trimEnd();
    if (!known.has(plain) || line.includes('[ch]')) known.set(plain, line);
  }
  return clean(text).split('\n')
    .flatMap((line) => (known.has(line.trimEnd()) ? [known.get(line.trimEnd())] : convertLine(line)))
    .join('\n').trim();
}

/** Back to plain text for editing a pasted sheet. */
export function plainText(content) {
  return String(content || '').replace(/\[\/?ch\]/g, '').replace(/\[\/?tab\]/g, '');
}

export function countChords(content) {
  return (String(content).match(/\[ch\]/g) || []).length;
}
