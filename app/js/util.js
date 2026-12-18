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
