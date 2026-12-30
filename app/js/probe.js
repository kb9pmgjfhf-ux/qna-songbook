// Rehearsal: songs that need practice (status "Proben" or a high rehearsal need),
// longest not rehearsed first. Tick off what you rehearsed, mark what now works,
// or play the selection in live mode (a rehearsal is not kept as a gig).

import * as db from './db.js';
import { esc, toast, capoText, STATUS } from './util.js';

const NEED = ['Hoch', 'Neu', 'Mittel', 'Läuft fast'];
const KEY = 'qna.probe';

function daysAgo(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - Date.parse(iso)) / 86400000);
}

export async function probeView(view) {
  const songs = await db.getAll('songs');
  const opt = { status: true, need: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  const picked = new Set(JSON.parse(sessionStorage.getItem('qna.probe.picked') || '[]'));
  const today = new Date().toLocaleDateString('sv');   // local date as YYYY-MM-DD

  function list() {
    return songs.filter((s) => (opt.status && s.status === 'A') || (opt.need && s.status === '0' && NEED.includes(s.rehearsal)))
      .sort((a, b) => (a.lastRehearsed || '').localeCompare(b.lastRehearsed || '')
        || NEED.indexOf(a.rehearsal) - NEED.indexOf(b.rehearsal)
        || a.title.localeCompare(b.title, 'de'));
  }

  function draw() {
    localStorage.setItem(KEY, JSON.stringify({ status: opt.status, need: opt.need }));
    sessionStorage.setItem('qna.probe.picked', JSON.stringify([...picked]));
    const items = list();
    view.innerHTML = `
      <h1>Probe</h1>
      <p class="muted">Was geübt werden muss – am längsten nicht geprobt zuerst. Songs ankreuzen und im
        Live-Modus durchspielen; die Probe zählt nicht als Gig.</p>
      <div class="chips">
        <button class="chip ${opt.status ? 'on' : ''}" data-opt="status">Status „Proben“</button>
        <button class="chip ${opt.need ? 'on' : ''}" data-opt="need">„Sitzt“, aber Probebedarf (Hoch, Neu, Mittel, Läuft fast)</button>
      </div>
      <div class="title-row probe-actions"><span class="muted">${items.length} Songs · ${picked.size} ausgewählt</span>
        <span class="btn-row tight">
          <button class="btn small" id="pick-all">${picked.size ? 'Auswahl leeren' : 'Alle auswählen'}</button>
          <button class="btn primary" id="probe-live" ${picked.size ? '' : 'disabled'}>Im Live-Modus durchspielen</button>
        </span></div>
      <ul class="song-list">${items.map((s) => {
        const d = daysAgo(s.lastRehearsed);
        const when = s.lastRehearsed === today ? 'heute geprobt ✓' : d === null ? 'noch nie geprobt' : `geprobt vor ${d} Tag${d === 1 ? '' : 'en'}`;
        return `<li class="probe-row ${s.lastRehearsed === today ? 'done' : ''}">
          <label class="probe-pick"><input type="checkbox" data-pick="${esc(s.id)}" ${picked.has(s.id) ? 'checked' : ''}></label>
          <a class="song-main" href="#/song/${encodeURIComponent(s.id)}"><b>${esc(s.title)}</b>
            <span class="muted">${esc(s.artist)} · ${esc(when)}</span></a>
          <span class="song-badges">
            <span class="badge status-${esc(s.status)}">${esc(STATUS[s.status]?.label || '')}</span>
            ${s.rehearsal ? `<span class="badge">${esc(s.rehearsal)}</span>` : ''}
            ${s.capo === null || s.capo === undefined ? `<span class="badge warn">${esc(capoText(s.capo))}</span>` : ''}
            ${s.sheet ? '' : '<span class="badge warn">kein Sheet</span>'}
          </span>
          <button class="btn small" data-done="${esc(s.id)}" title="Heute geprobt">Geprobt</button>
          <button class="btn small" data-works="${esc(s.id)}" title="Status „Sitzt“, Probebedarf „Läuft“">Sitzt ✓</button>
        </li>`;
      }).join('') || '<li class="empty">Nichts zu proben. 🎉</li>'}</ul>`;
    bind();
  }

  async function update(id, change, message) {
    const s = songs.find((x) => x.id === id);
    Object.assign(s, change);
    await db.put('songs', s);
    toast(message);
    draw();
  }

  function bind() {
    view.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => { opt[b.dataset.opt] = !opt[b.dataset.opt]; draw(); }));
    view.querySelectorAll('[data-pick]').forEach((c) => c.addEventListener('change', () => {
      if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick);
      draw();
    }));
    view.querySelector('#pick-all').addEventListener('click', () => {
      if (picked.size) picked.clear(); else list().forEach((s) => picked.add(s.id));
      draw();
    });
    view.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', () => {
      update(b.dataset.done, { lastRehearsed: today }, 'Als geprobt markiert.');
    }));
    view.querySelectorAll('[data-works]').forEach((b) => b.addEventListener('click', () => {
      const s = songs.find((x) => x.id === b.dataset.works);
      update(s.id, { status: '0', rehearsal: 'Läuft', lastRehearsed: today }, `„${s.title}“ sitzt jetzt.`);
      picked.delete(s.id);
    }));
    view.querySelector('#probe-live').addEventListener('click', async () => {
      const ids = list().map((s) => s.id).filter((id) => picked.has(id));
      const day = new Date().toLocaleDateString('de-DE');
      // one rehearsal setlist per day, replaced each time
      const listObj = { id: 'PROBE', name: `Probe ${day}`, date: today, rehearsal: true, sets: [{ name: 'Probe', songIds: ids }] };
      await db.put('setlists', listObj);
      location.hash = '#/live/start/PROBE';
    });
  }

  sessionStorage.setItem('qna.backTo', '#/probe');
  draw();
}
