// Live mode: big sheet, page turning by tap or Bluetooth pedal, instant search,
// "play next" queue, played-song log and capo/transpose "only for today".
import * as db from './db.js';
import { withLiveTimes, seconds } from './livetimes.js';
import { esc, toast, normalize, formatDuration, capoText, isLight, toggleTheme } from './util.js';
import { getRole } from './settings.js';
import { viewFor, transposeKey, instrumentRole } from './chords.js';
import { getNote } from './notes.js';
import { gigListHtml } from './gigs.js';
import { renderSheet, originalKey } from './sheet.js';

const PLAYED_AFTER_MS = 45 * 1000;   // a song counts as played after 45 s on screen
const RESUME_HOURS = 16;             // an unfinished gig can be resumed this long
const FORWARD_KEYS = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
const BACK_KEYS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp']);

const LIVE_SIZE_KEY = 'qna.liveSize';
// smaller start size on a phone, so most lines fit without scrolling sideways
const getLiveSize = () => Number(localStorage.getItem(LIVE_SIZE_KEY)) || (innerWidth < 600 ? 14 : 22);
const setLiveSize = (px) => localStorage.setItem(LIVE_SIZE_KEY, String(Math.min(44, Math.max(12, px))));

// ---------- state of the running live view ----------
let ctx = null;          // { view, session, songs, byId, flat, ... } while the live view is open
let playedTimer = null;
let wakeLock = null;

function newId() {
  return 'G' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

export async function activeSession() {
  const all = await db.getAll('sessions');
  const limit = Date.now() - RESUME_HOURS * 3600 * 1000;
  return all
    .filter((s) => !s.endedAt && new Date(s.startedAt).getTime() > limit)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] || null;
}

function flatten(setlist) {
  if (!setlist) return [];
  return setlist.sets.flatMap((set, si) => set.songIds.map((songId) => ({ songId, setIdx: si, setName: set.name })));
}

// ---------- entry: start page or running gig ----------

export async function liveView(view, action, param) {
  stopLive();
  if (action === 'start') {
    const setlist = param && param !== 'frei' ? await db.get('setlists', decodeURIComponent(param)) : null;
    const old = await activeSession();
    if (old) {
      if (!confirm(`Es läuft noch der Gig „${old.name}“. Beenden und neuen Gig starten?`)) {
        location.replace('#/live');
        return;
      }
      await finishSession(old);
    }
    const session = {
      id: newId(),
      setlistId: setlist?.id || null,
      name: setlist?.name || 'Spontan',
      startedAt: new Date().toISOString(),
      endedAt: null,
      pos: 0,
      current: setlist ? flatten(setlist)[0]?.songId || null : null,
      queue: [],
      played: [],
      overrides: {},
    };
    if (session.current) session.log = [{ songId: session.current, at: session.startedAt }];
    if (setlist?.rehearsal) session.rehearsal = true;   // not kept as a gig, not in the GEMA log
    // date and place for the GEMA log, taken from the setlist if set
    if (setlist?.gig?.place) session.place = setlist.gig.place;
    if (setlist?.date) session.date = setlist.date;
    await db.put('sessions', session);
    location.replace('#/live');
    return;
  }

  const session = await activeSession();
  if (!session) return startPage(view);
  return runLive(view, session);
}

async function startPage(view) {
  const [all, sessions] = await Promise.all([db.getAll('setlists'), db.getAll('sessions')]);
  const lists = all.filter((l) => !l.rehearsal);   // the rehearsal list starts from the Probe page
  lists.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name, 'de'));
  view.innerHTML = `
    <h1>Live</h1>
    <p class="muted">Setlist wählen, um den Gig zu starten. Gespielte Songs werden automatisch protokolliert.</p>
    <div class="card">
      <a class="btn primary" href="#/live/start/frei">Spontan ohne Setlist (nur Suche)</a>
    </div>
    <ul class="song-list">${lists.map((l) => `
      <li><a class="song-row" href="#/live/start/${encodeURIComponent(l.id)}">
        <span class="song-main"><b>${esc(l.name)}</b>
          <span class="muted">${l.sets.reduce((n, s) => n + s.songIds.length, 0)} Songs</span></span>
        <span class="add-mark">Starten ›</span></a></li>`).join('')}
    </ul>
    ${gigListHtml(sessions)}`;
}

// ---------- running gig ----------

async function runLive(view, session) {
  const [songs, setlist] = await Promise.all([
    db.getAll('songs').then(withLiveTimes),
    session.setlistId ? db.get('setlists', session.setlistId) : null,
  ]);
  ctx = {
    view,
    session,
    songs,
    byId: new Map(songs.map((s) => [s.id, s])),
    flat: flatten(setlist),
    setlistName: setlist?.name || null,
    gig: setlist?.gig || null,     // place, schedule, wishes, no-gos from the setlist
    overlay: null,           // 'search' | 'list' | null
    quickOpen: false,
    query: '',
    tags: [],
    scroll: { running: false, raf: 0, last: 0, acc: 0, saveTimer: 0 },
    renderedSong: null,
  };
  anchorPosition();
  document.body.classList.add('live-mode');
  requestWakeLock();
  clearInterval(clockTimer);
  clockTimer = setInterval(updateClock, 20000);
  renderLive();
  if (!session.current) openOverlay('search');
}

export function stopLive() {
  clearInterval(clockTimer);
  stopScroll();
  ctx = null;
  clearTimeout(playedTimer);
  document.body.classList.remove('live-mode');
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* not available without HTTPS – fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (ctx && document.visibilityState === 'visible') requestWakeLock();
});

function saveSession() {
  // Remember which setlist song the position points to, so it survives edits of the setlist.
  ctx.session.posSong = ctx.flat[ctx.session.pos]?.songId ?? ctx.session.posSong ?? null;
  return db.put('sessions', ctx.session);
}

/**
 * The setlist may have been edited during the gig (songs moved, added, a set added).
 * Find the song the position pointed to again; if it is gone, stay at the same place.
 */
function anchorPosition() {
  const s = ctx.session;
  const target = s.posSong ?? s.current;
  if (ctx.flat[s.pos]?.songId === target) return;
  let best = -1;
  ctx.flat.forEach((item, i) => {
    if (item.songId === target && (best < 0 || Math.abs(i - s.pos) < Math.abs(best - s.pos))) best = i;
  });
  if (best >= 0) s.pos = best;
  else s.pos = Math.max(0, Math.min(s.pos, ctx.flat.length - 1));
}

/** Song with today's override applied (never saved to the library). */
function effectiveSong(song) {
  const o = ctx.session.overrides[song.id];
  return o ? { ...song, ...o } : song;
}

function isPlayed(id) {
  return ctx.session.played.some((p) => p.songId === id);
}

function nextSong() {
  const s = ctx.session;
  const id = s.queue.length ? s.queue[0] : ctx.flat[s.pos + 1]?.songId;
  const song = id && ctx.byId.get(id);
  return song ? effectiveSong(song) : null;
}

/** What changes for this person with the next song: capo, or bass/guitar for Moritz. */
function nextHint(next) {
  if (!next) return null;
  const person = getRole() || 'sebastian';
  const cur = ctx.byId.get(ctx.session.current);
  const curSong = cur ? effectiveSong(cur) : null;
  if (person === 'sebastian') {
    const text = next.capo === null || next.capo === undefined ? 'Capo ?' : next.capo ? `Capo ${next.capo}` : 'ohne Capo';
    const changed = !curSong || (curSong.capo ?? null) !== (next.capo ?? null);
    return { text, changed };
  }
  const role = instrumentRole(next, person);
  const curRole = curSong ? instrumentRole(curSong, person) : role;
  const moCapo = next.moritzGuitarCapo || 0;
  const text = role === 'moritz-gitarre' ? `Gitarre${moCapo ? ` · Capo ${moCapo}` : ''}` : 'Bass';
  const changed = role !== curRole || (role === 'moritz-gitarre' && (curSong?.moritzGuitarCapo || 0) !== moCapo);
  return changed ? { text, changed } : null;   // Moritz: only when something changes
}

function nextButtonHtml() {
  const next = nextSong();
  if (!next) return 'Weiter ›';
  const hint = nextHint(next);
  // hint before the title: on long titles the end gets cut off, the capo must stay visible
  return `${hint ? `<span class="next-hint ${hint.changed ? 'chg' : ''}">${esc(hint.text)}</span> ` : 'Nächster: '}<b>${esc(next.title)}</b> ›`;
}

// ---------- set clock: time since the set began and planned time left ----------

let clockTimer = 0;

/** Remember when the current set began (first song of a set shown). Returns true if changed. */
function trackSetClock() {
  const s = ctx.session;
  const item = ctx.flat[s.pos];
  if (!item || item.songId !== s.current) return false;
  if (s.setClock?.idx === item.setIdx) return false;
  s.setClock = { idx: item.setIdx, at: new Date().toISOString() };
  return true;
}

function setClockText() {
  const s = ctx.session;
  const item = ctx.flat[s.pos];
  if (!item || !s.setClock || s.setClock.idx !== item.setIdx) return '';
  const since = Math.max(0, Math.floor((Date.now() - Date.parse(s.setClock.at)) / 60000));
  const from = item.songId === s.current ? s.pos : s.pos + 1;
  let sec = 0;
  let guessed = 0;
  for (let i = from; i < ctx.flat.length && ctx.flat[i].setIdx === item.setIdx; i++) {
    const d = seconds(ctx.byId.get(ctx.flat[i].songId));
    if (d) sec += d; else { sec += 210; guessed++; }   // unknown length: count 3:30
  }
  const left = Math.round(sec / 60);
  const name = ctx.flat.some((x) => x.setIdx !== item.setIdx) ? `${item.setName}: ` : '';
  return `${name}seit ${since} min · noch ${guessed ? '~' : ''}${left} min`;
}

function updateClock() {
  const el = ctx?.view.querySelector('.live-clock');
  if (el) el.textContent = setClockText();
}

function bottomInfo(song) {
  const s = ctx.session;
  return [ctx.flat.length ? `${s.pos + 1}/${ctx.flat.length}` : '', s.queue.length ? `${s.queue.length} in Warteschlange` : '',
    song?.bpm ? `♩ ${Math.round(song.bpm)}` : ''].filter(Boolean).join(' · ');
}

function updateBottomBar() {
  ctx.view.querySelector('#live-next').innerHTML = nextButtonHtml();
  const song = ctx.byId.get(ctx.session.current);
  const info = ctx.view.querySelector('.live-bottom .live-info');
  if (info) info.textContent = bottomInfo(song);
  updateClock();
}

function schedulePlayed() {
  clearTimeout(playedTimer);
  const id = ctx?.session.current;
  if (!id || isPlayed(id)) return;
  playedTimer = setTimeout(() => {
    if (!ctx || ctx.session.current !== id || isPlayed(id)) return;
    ctx.session.played.push({ songId: id, at: new Date().toISOString() });
    saveSession();
    if (ctx.overlay === 'list') renderOverlay();
  }, PLAYED_AFTER_MS);
}

function setCurrent(id) {
  ctx.session.current = id;
  // when each song comes up: gives the real lengths (see livetimes.js)
  (ctx.session.log ||= []).push({ songId: id, at: new Date().toISOString() });
  ctx.quickOpen = false;
  saveSession();
  renderLive();
}

function next() {
  const s = ctx.session;
  if (s.queue.length) return setCurrent(s.queue.shift());
  // after a spontaneous song the setlist continues after the last setlist song
  if (s.pos + 1 < ctx.flat.length) {
    s.pos += 1;
    return setCurrent(ctx.flat[s.pos].songId);
  }
  toast(ctx.flat.length ? 'Ende der Setlist.' : 'Über 🔍 den nächsten Song suchen.');
}

function prev() {
  const s = ctx.session;
  const onSetlist = ctx.flat[s.pos]?.songId === s.current;
  if (!onSetlist && ctx.flat[s.pos]) return setCurrent(ctx.flat[s.pos].songId);
  if (s.pos > 0) {
    s.pos -= 1;
    return setCurrent(ctx.flat[s.pos].songId);
  }
  toast('Anfang der Setlist.');
}

function sheetEl() {
  return ctx?.view.querySelector('.live-sheet');
}

function pageForward() {
  const el = sheetEl();
  if (!el) return next();
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) return next();
  el.scrollBy({ top: el.clientHeight * 0.85, behavior: 'smooth' });
}

function pageBack() {
  const el = sheetEl();
  if (!el || el.scrollTop <= 2) return prev();
  el.scrollBy({ top: -el.clientHeight * 0.85, behavior: 'smooth' });
}

// Bluetooth pedals usually send arrow or page keys.
document.addEventListener('keydown', (e) => {
  if (!ctx || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches?.('input, textarea, select')) {
    if (e.key === 'Escape') closeOverlay();
    return;
  }
  if (ctx.overlay) {
    if (e.key === 'Escape') closeOverlay();
    return;
  }
  if (FORWARD_KEYS.has(e.key)) { e.preventDefault(); pageForward(); }
  else if (BACK_KEYS.has(e.key)) { e.preventDefault(); pageBack(); }
  else if (e.key === '/' || e.key === 'f') { e.preventDefault(); openOverlay('search'); }
});

function renderLive() {
  if (trackSetClock()) saveSession();
  if (!ctx) return;
  const { view, session } = ctx;
  const person = getRole() || 'sebastian';
  const base = ctx.byId.get(session.current);
  const song = base ? effectiveSong(base) : null;
  const role = song ? instrumentRole(song, person) : person;
  const override = base && session.overrides[base.id];
  const v = song ? viewFor(song, role) : null;
  const sheet = song?.sheet ? renderSheet(song.sheet, v.shift) : null;
  const soundingKey = song?.sheet ? transposeKey(originalKey(song.sheet), v.sounding) : null;
  const offList = song && ctx.flat[session.pos]?.songId !== song.id;

  let capoLabel = '';
  if (song) {
    capoLabel = role === 'moritz-bass' ? 'klingend'
      : v.showCapo ? `Capo ${v.showCapo}` : (role === 'sebastian' && v.capoUnknown ? 'Capo ?' : 'ohne Capo');
  }

  const oldSheet = sheetEl();
  const sameSong = ctx.renderedSong === session.current;
  const keepScroll = oldSheet && sameSong ? oldSheet.scrollTop : 0;
  if (!sameSong) stopScroll();
  ctx.renderedSong = session.current;

  view.innerHTML = `
    <div class="live">
      <header class="live-top">
        <button class="live-btn" id="live-list" aria-label="Setlist">☰</button>
        <div class="live-title">
          ${song ? `<b>${mark(song.id)}${esc(song.title)}</b> <span class="muted">${esc(song.artist)}</span>
            ${offList ? '<span class="badge warn">spontan</span>' : ''}` : '<span class="muted">Kein Song gewählt</span>'}
        </div>
        ${song ? `
          ${sheet?.key ? `<span class="live-key">${v.shift === v.sounding ? esc(sheet.key)
            : `${esc(sheet.key)} <span class="muted">→ ${esc(soundingKey)}</span>`}</span>` : ''}
          <button class="capo-big ${override ? 'today' : ''} ${capoLabel === 'Capo ?' ? 'warn' : ''}" id="live-capo">
            ${esc(capoLabel)}${override ? ' · heute' : ''}</button>` : ''}
        ${song && person === 'moritz' ? `<button class="live-btn instr" id="live-instr" title="Bass/Gitarre für diesen Song">
          ${role === 'moritz-gitarre' ? 'Gitarre' : 'Bass'}</button>` : ''}
        <button class="live-btn" id="live-theme" aria-label="Hell/Dunkel" title="Hell für draußen / Dunkel">${isLight() ? '☾' : '☀︎'}</button>
        <button class="live-btn" data-size="-1" aria-label="Schrift kleiner">A−</button>
        <button class="live-btn" data-size="1" aria-label="Schrift größer">A+</button>
        <button class="live-btn" id="live-search" aria-label="Suchen">🔍</button>
        <button class="live-btn" id="live-exit" aria-label="Live verlassen">✕</button>
      </header>
      ${ctx.quickOpen && song ? quickRow(base, role) : ''}
      ${song && getNote(song, person) ? `<div class="live-remark">${esc(getNote(song, person))}</div>` : ''}
      ${song?.remark ? `<div class="live-remark shared">${esc(song.remark)} <span class="muted">· gemeinsame Bemerkung</span></div>` : ''}
      ${v?.capoUnknown && role !== 'sebastian' ? '<div class="live-remark warn">Capo von Sebastian nicht hinterlegt – gerechnet wie ohne Capo.</div>' : ''}
      <div class="live-sheet" style="font-size:${getLiveSize()}px">${sheet
        ? `<pre class="sheet live-pre">${sheet.html}</pre>`
        : song ? '<div class="empty">Für diesen Song gibt es noch kein Sheet.</div>'
          : '<div class="empty">Über 🔍 einen Song suchen.</div>'}
      </div>
      <footer class="live-bottom">
        <button class="live-nav" id="live-prev">‹<span class="lbl"> Zurück</span></button>
        <div class="live-mid">
          ${sheet ? `<div class="scroll-ctl">
            <button class="live-btn scroll-toggle ${ctx.scroll.running ? 'on' : ''} ${beatClass(song)}" id="scroll-toggle"
              style="${beatStyle(song)}">${scrollLabel(song)}</button>
            <button class="live-btn" data-speed="-1" aria-label="Langsamer">−</button>
            <span class="scroll-pct" id="scroll-pct">${Math.round((base.scrollFactor || 1) * 100)} %</span>
            <button class="live-btn" data-speed="1" aria-label="Schneller">+</button>
          </div>` : ''}
          <span class="muted live-info">${esc(bottomInfo(song))}</span>
          <span class="muted live-clock">${esc(setClockText())}</span>
        </div>
        <button class="live-nav next" id="live-next">${nextButtonHtml()}</button>
      </footer>
      ${ctx.overlay ? '<div class="sheet-overlay live-overlay" id="live-overlay"></div>' : ''}
    </div>`;

  view.querySelector('#live-prev').addEventListener('click', prev);
  view.querySelector('#live-next').addEventListener('click', next);
  view.querySelector('#live-search').addEventListener('click', () => openOverlay('search'));
  view.querySelector('#live-theme').addEventListener('click', (e) => {
    toggleTheme();
    e.currentTarget.textContent = isLight() ? '☾' : '☀︎';
  });
  view.querySelector('#live-list').addEventListener('click', () => openOverlay('list'));
  view.querySelector('#live-exit').addEventListener('click', () => { location.hash = '#/bibliothek'; });
  view.querySelector('#live-instr')?.addEventListener('click', async () => {
    base.moritzInstrument = role === 'moritz-gitarre' ? 'bass' : 'gitarre';
    await db.put('songs', base);   // a property of the song, not only for today
    toast(`Moritz spielt bei „${base.title}“ jetzt ${base.moritzInstrument === 'bass' ? 'Bass' : 'Gitarre'}.`);
    renderLive();
  });
  view.querySelector('#live-capo')?.addEventListener('click', () => { ctx.quickOpen = !ctx.quickOpen; renderLive(); });
  view.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => {
    setLiveSize(getLiveSize() + Number(b.dataset.size) * 2);
    sheetEl().style.fontSize = `${getLiveSize()}px`;
  }));
  // Tap on the right half: forward, left half: back. Scrolling with the finger still works.
  view.querySelector('.live-sheet').addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX > r.left + r.width / 2) pageForward(); else pageBack();
  });
  sheetEl().scrollTop = keepScroll;
  view.querySelector('#scroll-toggle')?.addEventListener('click', () => {
    if (ctx.scroll.running) stopScroll(); else startScroll();
    updateScrollUi();
  });
  view.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
    const f = Math.round(((base.scrollFactor || 1) + Number(b.dataset.speed) * 0.1) * 10) / 10;
    base.scrollFactor = Math.min(3, Math.max(0.2, f));
    updateScrollUi();
    clearTimeout(ctx.scroll.saveTimer);   // remember the speed for this song
    ctx.scroll.saveTimer = setTimeout(() => db.put('songs', base), 800);
  }));
  bindQuick(base);
  if (ctx.overlay) renderOverlay();
  schedulePlayed();
}

// ---------- autoscroll ----------

/** Pixels per second at 100 %: the sheet runs through in about the length of the song. */
function baseSpeed() {
  const el = sheetEl();
  const pre = el?.querySelector('pre');
  if (!pre) return 0;
  const distance = Math.max(0, pre.offsetHeight - el.clientHeight * 0.6);
  const song = ctx.byId.get(ctx.session.current);
  if (seconds(song)) return Math.max(4, distance / (seconds(song) * 0.9));
  return 25 * (getLiveSize() / 22);   // no length known: a calm default
}

// ---------- count-in: the scroll button blinks in the song's tempo until scrolling starts ----------

function beats(song) {
  return Boolean(song?.bpm) && !ctx.scroll.running && ctx.scroll.startedSong !== ctx.session.current;
}
function beatClass(song) {
  return beats(song) ? 'beat' : '';
}
function beatStyle(song) {
  return song?.bpm ? `--beat:${(60 / song.bpm).toFixed(3)}s` : '';
}
function scrollLabel(song) {
  if (ctx.scroll.running) return '❚❚ Pause';
  // "?" = value from Deezer marked as doubtful (maybe double or half the real tempo)
  return beats(song) ? `▶ ♩ ${Math.round(song.bpm)}${song.bpmCheck ? '?' : ''}` : '▶ Scroll';
}

function startScroll() {
  const sc = ctx.scroll;
  sc.running = true;
  sc.startedSong = ctx.session.current;   // no more blinking for this song, even after a pause
  sc.last = performance.now();
  sc.acc = 0;
  const tick = (t) => {
    if (!ctx || !ctx.scroll.running) return;
    const el = sheetEl();
    const song = ctx.byId.get(ctx.session.current);
    const dt = Math.min(0.1, (t - sc.last) / 1000);
    sc.last = t;
    sc.acc += baseSpeed() * (song?.scrollFactor || 1) * dt;
    if (sc.acc >= 1) {
      const step = Math.floor(sc.acc);
      el.scrollTop += step;
      sc.acc -= step;
    }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
      stopScroll();
      updateScrollUi();
      return;
    }
    sc.raf = requestAnimationFrame(tick);
  };
  sc.raf = requestAnimationFrame(tick);
}

function stopScroll() {
  if (!ctx?.scroll) return;
  ctx.scroll.running = false;
  cancelAnimationFrame(ctx.scroll.raf);
}

function updateScrollUi() {
  const btn = ctx.view.querySelector('#scroll-toggle');
  if (!btn) return;
  const song = ctx.byId.get(ctx.session.current);
  btn.classList.toggle('on', ctx.scroll.running);
  btn.classList.toggle('beat', beats(song));
  btn.textContent = scrollLabel(song);
  ctx.view.querySelector('#scroll-pct').textContent = `${Math.round((song?.scrollFactor || 1) * 100)} %`;
}

// ---------- capo / transpose "only for today" ----------

function quickRow(song, role) {
  const o = ctx.session.overrides[song.id] || {};
  const capo = o.capo !== undefined ? o.capo : song.capo;
  const tr = o.transpose !== undefined ? o.transpose : (song.transpose || 0);
  const step = (field, label, value) => `
    <div class="quick-item"><span class="muted">${label}</span>
      <button class="btn small" data-today="${field}" data-d="-1">−</button><b>${value}</b>
      <button class="btn small" data-today="${field}" data-d="1">+</button></div>`;
  const moCapo = o.moritzGuitarCapo !== undefined ? o.moritzGuitarCapo : song.moritzGuitarCapo;
  return `<div class="quick-edit live-quick">
    <span class="today-label">Nur für heute</span>
    ${step('capo', 'Capo Sebastian', capo === null || capo === undefined ? '?' : (capo || 'ohne'))}
    ${step('transpose', 'Transpose', tr > 0 ? '+' + tr : tr)}
    ${role === 'moritz-gitarre' ? step('moritzGuitarCapo', 'Capo Moritz', moCapo || 'ohne') : ''}
    ${ctx.session.overrides[song.id] ? '<button class="btn small" id="today-reset">Zurücksetzen</button>' : ''}
  </div>`;
}

function bindQuick(song) {
  if (!song) return;
  ctx.view.querySelectorAll('[data-today]').forEach((b) => b.addEventListener('click', () => {
    const field = b.dataset.today;
    const d = Number(b.dataset.d);
    const o = ctx.session.overrides[song.id] || {};
    const cur = o[field] !== undefined ? o[field] : (song[field] ?? 0);
    o[field] = field === 'transpose'
      ? Math.max(-11, Math.min(11, (cur || 0) + d))
      : Math.max(0, Math.min(12, (cur || 0) + d));
    ctx.session.overrides[song.id] = o;
    saveSession();
    renderLive();
  }));
  ctx.view.querySelector('#today-reset')?.addEventListener('click', () => {
    delete ctx.session.overrides[song.id];
    saveSession();
    renderLive();
  });
}

// ---------- overlays: search and setlist ----------

function openOverlay(kind) {
  ctx.overlay = kind;
  renderLive();
  const input = ctx.view.querySelector('#live-q');
  if (input) input.focus();
}

function closeOverlay() {
  if (!ctx) return;
  ctx.overlay = null;
  renderLive();
}

function renderOverlay() {
  const box = ctx.view.querySelector('#live-overlay');
  box.innerHTML = `<div class="add-box">${ctx.overlay === 'search' ? searchHtml() : listHtml()}</div>`;
  box.addEventListener('click', (e) => { if (e.target === box) closeOverlay(); });
  box.querySelector('#overlay-close').addEventListener('click', closeOverlay);

  if (ctx.overlay === 'search') {
    const input = box.querySelector('#live-q');
    input.addEventListener('input', () => { ctx.query = input.value; fillResults(box); });
    box.querySelector('#live-tags').addEventListener('click', (e) => {
      const t = e.target.closest('[data-tag]')?.dataset.tag;
      if (!t) return;
      ctx.tags = ctx.tags.includes(t) ? ctx.tags.filter((x) => x !== t) : [...ctx.tags, t];
      e.target.closest('[data-tag]').classList.toggle('on');
      fillResults(box);
    });
    fillResults(box);
  } else {
    box.querySelector('#live-setlist').addEventListener('click', (e) => {
      const i = e.target.closest('[data-pos]')?.dataset.pos;
      if (i === undefined) return;
      ctx.session.pos = Number(i);
      ctx.overlay = null;
      setCurrent(ctx.flat[Number(i)].songId);
    });
    box.querySelector('#end-gig').addEventListener('click', endGig);
    box.querySelector('#edit-setlist')?.addEventListener('click', async () => {
      await saveSession();
      // The gig keeps running; "Zurück zum Gig" in the editor (or the Live tab) continues it.
      location.hash = `#/setlist/${encodeURIComponent(ctx.session.setlistId)}`;
    });
    // Open with the current song in view instead of at the top of a long list.
    box.querySelector('.add-row.current')?.scrollIntoView({ block: 'center' });
    box.querySelector('#clear-queue')?.addEventListener('click', () => {
      ctx.session.queue = [];
      saveSession();
      renderLive();
    });
  }
}

// Quick filters for spontaneous blocks: own labels plus tempo and language.
function filterOptions() {
  const tags = new Set();
  for (const s of ctx.songs) for (const t of s.tags || []) tags.add(t);
  return [...[...tags].sort((a, b) => a.localeCompare(b, 'de')), 'Ruhig', 'Mittel', 'Uptempo', 'Deutsch', 'Englisch'];
}

function songHasFilter(s, f) {
  return (s.tags || []).includes(f) || s.tempo === f || s.language === f;
}

function searchHtml() {
  return `
    <div class="add-head">
      <input type="search" class="search" id="live-q" placeholder="Song suchen …" value="${esc(ctx.query)}"
             autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      <button class="btn" id="overlay-close">Schließen</button>
    </div>
    <div class="chips live-chips" id="live-tags">${filterOptions().map((t) =>
      `<button class="chip ${ctx.tags.includes(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <ul class="song-list" id="add-results"></ul>`;
}

function fillResults(box) {
  const tokens = normalize(ctx.query).split(/\s+/).filter(Boolean);
  const hits = ctx.songs
    .filter((s) => tokens.every((t) => normalize(`${s.title} ${s.artist}`).includes(t)))
    .filter((s) => ctx.tags.every((t) => songHasFilter(s, t)))
    .sort((a, b) => (a.status === '0' ? 0 : 1) - (b.status === '0' ? 0 : 1)
      || normalize(a.title).localeCompare(normalize(b.title), 'de'))
    .slice(0, 100);
  const list = box.querySelector('#add-results');
  list.innerHTML = hits.map((s) => `
    <li class="live-hit">
      <button class="add-row" data-now="${esc(s.id)}">
        <span class="song-main"><b>${mark(s.id)}${esc(s.title)}</b><span class="muted">${esc(s.artist)}
          · ${esc(capoText(s.capo))}${s.durationSec ? ' · ' + formatDuration(s.durationSec) : ''}</span></span>
        ${isPlayed(s.id) ? '<span class="played">✓ gespielt</span>' : ''}
      </button>
      <button class="btn small" data-queue="${esc(s.id)}">Als Nächstes</button>
    </li>`).join('') || '<li class="empty">Keine Treffer.</li>';
  list.onclick = (e) => {
    const now = e.target.closest('[data-now]')?.dataset.now;
    const queued = e.target.closest('[data-queue]')?.dataset.queue;
    const picked = now || queued;
    if (picked && ctx.gig?.nogos?.includes(picked)
        && !confirm(`„${ctx.byId.get(picked)?.title}“ steht für diesen Gig auf der No-Go-Liste. Trotzdem spielen?`)) return;
    if (now) {
      ctx.overlay = null;
      setCurrent(now);
    } else if (queued) {
      ctx.session.queue.push(queued);
      saveSession();
      updateBottomBar();
      toast(`„${ctx.byId.get(queued).title}“ kommt als Nächstes.`);
      if (!ctx.session.current) { ctx.overlay = null; next(); }
    }
  };
}

function mark(songId) {
  if (ctx.gig?.nogos?.includes(songId)) return '<span class="gig-mark nogo" title="No-Go">⛔</span> ';
  if (ctx.gig?.wishes?.includes(songId)) return '<span class="gig-mark wish" title="Wunsch">★</span> ';
  return '';
}

function gigInfoCard() {
  const g = ctx.gig;
  if (!g) return '';
  const names = (ids) => (ids || []).map((id) => ctx.byId.get(id)?.title || id).join(', ');
  const parts = [
    g.place ? `<div><b>Ort:</b> ${esc(g.place)}</div>` : '',
    g.ablauf ? `<div class="pre-line"><b>Ablauf:</b> ${esc(g.ablauf)}</div>` : '',
    g.wishes?.length || g.wishText ? `<div><b>★ Wünsche:</b> ${esc([names(g.wishes), g.wishText].filter(Boolean).join(' · '))}</div>` : '',
    g.nogos?.length || g.nogoText ? `<div><b>⛔ No-Gos:</b> ${esc([names(g.nogos), g.nogoText].filter(Boolean).join(' · '))}</div>` : '',
  ].filter(Boolean);
  return parts.length ? `<details class="card live-gig-info"><summary><b>Gig-Infos</b></summary>${parts.join('')}</details>` : '';
}

function listHtml() {
  const s = ctx.session;
  let lastSet = -1;
  const rows = ctx.flat.map((item, i) => {
    const song = ctx.byId.get(item.songId);
    const head = item.setIdx !== lastSet ? `<li class="set-label">${esc(item.setName)}</li>` : '';
    lastSet = item.setIdx;
    return `${head}<li><button class="add-row ${i === s.pos ? 'current' : ''}" data-pos="${i}">
      <span class="num">${i + 1}</span>
      <span class="song-main"><b>${mark(item.songId)}${esc(song?.title ?? item.songId)}</b><span class="muted">${esc(song?.artist ?? '')}</span></span>
      ${isPlayed(item.songId) ? '<span class="played">✓</span>' : ''}</button></li>`;
  }).join('');
  const queue = s.queue.map((id) => `<li class="muted">↳ ${esc(ctx.byId.get(id)?.title ?? id)}</li>`).join('');
  return `
    <div class="add-head">
      <div class="live-list-title"><b>${esc(s.name)}</b>
        <span class="muted">${s.played.length} gespielt</span></div>
      <button class="btn" id="overlay-close">Schließen</button>
    </div>
    ${gigInfoCard()}
    ${queue ? `<div class="card"><b>Warteschlange</b><ul class="plain">${queue}</ul>
      <button class="btn small" id="clear-queue">Leeren</button></div>` : ''}
    <ul class="song-list" id="live-setlist">${rows || '<li class="empty">Spontan-Gig ohne Setlist.</li>'}</ul>
    <div class="btn-row overlay-actions">
      ${s.setlistId ? '<button class="btn" id="edit-setlist">Setlist bearbeiten</button>' : ''}
      <button class="btn danger" id="end-gig">${s.rehearsal ? 'Probe beenden' : 'Gig beenden'}</button>
    </div>`;
}

/** End a gig; a gig in which nothing was played is not kept. */
async function finishSession(s) {
  s.endedAt = new Date().toISOString();
  s.overrides = {};
  if (s.played.length && !s.rehearsal) await db.put('sessions', s);
  else await db.remove('sessions', s.id);
}

async function endGig() {
  const s = ctx.session;
  if (s.rehearsal) {
    if (!confirm('Probe beenden?')) return;
    await finishSession(s);
    stopLive();
    toast('Probe beendet.');
    location.hash = '#/probe';
    return;
  }
  if (!confirm(`Gig „${s.name}“ beenden? ${s.played.length} Songs wurden als gespielt protokolliert.\n\n„Nur für heute“-Änderungen verfallen.`)) return;
  await finishSession(s);
  stopLive();
  if (s.played.length) {   // straight to the log, to check it and save it for the GEMA
    toast('Gig beendet. Hier ist das Protokoll.');
    location.hash = `#/gig/${encodeURIComponent(s.id)}`;
    return;
  }
  toast('Gig beendet.');
  location.hash = '#/live';
  // hashchange does not fire when we are already on #/live
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

