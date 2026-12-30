// Small shared helpers.

export function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

let toastTimer;
export function toast(message, { error = false } = {}) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('error', error);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, error ? 6000 : 3000);
}

/** Lowercase, without accents and apostrophes – for forgiving search. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(/ß/g, 'ss');
}

export function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export const STATUS = {
  0: { label: 'Sitzt', long: 'wird beherrscht' },
  A: { label: 'Proben', long: 'mal wieder proben' },
  B: { label: 'B-Side', long: 'aktuell nicht in Sets' },
  Z: { label: 'Zukunft', long: 'vielleicht irgendwann' },
};

export function capoText(capo) {
  if (capo === null || capo === undefined) return 'Capo ?';
  return capo === 0 ? 'ohne Capo' : `Capo ${capo}`;
}

/**
 * Hand a JSON file to the user: share sheet on the iPad (AirDrop, "In Dateien sichern"),
 * otherwise a normal download. Returns false if the user cancelled.
 */
export async function shareJson(name, data) {
  return shareFile(name, JSON.stringify(data), 'application/json');
}

/** Same for any text file (e.g. CSV). */
export async function shareFile(name, text, type) {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`„${name}“ gespeichert.`);
  return true;
}

/** Characters that are not allowed in file names on iPad/Mac. */
export function fileSafe(text) {
  return String(text || '').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Setlist';
}

// ---------- light / dark ----------

export function isLight() {
  return localStorage.getItem('qna.theme') === 'light';
}

export function applyTheme() {
  const light = isLight();
  document.documentElement.classList.toggle('light', light);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f3f3f1' : '#14161a');
}

export function toggleTheme() {
  localStorage.setItem('qna.theme', isLight() ? 'dark' : 'light');
  applyTheme();
}

/** New record id, e.g. newId('L') for a setlist, newId('G') for a gig. */
export function newId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

/** ★ for wished songs, ⛔ for no-gos of a gig (gig = setlist.gig). */
export function gigMark(gig, songId) {
  if (gig?.nogos?.includes(songId)) return '<span class="gig-mark nogo" title="No-Go">⛔</span> ';
  if (gig?.wishes?.includes(songId)) return '<span class="gig-mark wish" title="Wunsch">★</span> ';
  return '';
}
