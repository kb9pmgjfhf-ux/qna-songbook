// Repertoire list for customers (e.g. wedding couples): artist and title only, no
// capo or internal notes. Printed or saved as PDF through the iPad's print dialog.

import * as db from './db.js';
import { esc, STATUS } from './util.js';

const KEY = 'qna.repertoire';
const DEFAULTS = {
  title: 'Repertoire',
  subtitle: 'Quite nice actually · Akustik-Duo',
  note: 'Eine Auswahl unserer Songs. Wünsche gern vorab – vieles weitere spielen wir auf Anfrage.',
  status: ['0', 'A'],
  tags: [],
  skipTags: ['Heikler Text'],
  group: 'sprache',
};
const GROUPS = {
  alpha: 'Alphabetisch',
  sprache: 'Nach Sprache',
  jahrzehnt: 'Nach Jahrzehnt',
  label: 'Nach Label',
};
// Excel values -> readable names, in time order
const DECADES = { '50er': '50er', '60er': '60er', '70er': '70er', '80er': '80er', '90er': '90er', '00er': '2000er', '10er': '2010er', '20er': '2020er' };

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}

function byArtist(a, b) {
  return a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de');
}

function pick(songs, opt) {
  return songs.filter((s) => opt.status.includes(String(s.status ?? '')))
    .filter((s) => !opt.tags.length || opt.tags.some((t) => (s.tags || []).includes(t)))
    .filter((s) => !opt.skipTags.some((t) => (s.tags || []).includes(t)))
    .sort(byArtist);
}

function groups(list, opt) {
  if (opt.group === 'alpha') return [['', list]];
  const out = new Map();
  const add = (name, s) => { if (!out.has(name)) out.set(name, []); out.get(name).push(s); };
  for (const s of list) {
    if (opt.group === 'sprache') add(s.language || 'Weitere', s);
    else if (opt.group === 'jahrzehnt') add(DECADES[s.decade] || 'Weitere', s);
    else {
      const t = (opt.tags.length ? opt.tags : [...new Set(list.flatMap((x) => x.tags || []))])
        .filter((x) => (s.tags || []).includes(x));
      if (t.length) t.forEach((x) => add(x, s)); else add('Weitere', s);
    }
  }
  const order = opt.group === 'sprache' ? ['Deutsch', 'Englisch']
    : opt.group === 'jahrzehnt' ? Object.values(DECADES) : [];
  return [...out.entries()].sort(([a], [b]) => {
    if (a === 'Weitere') return 1;
    if (b === 'Weitere') return -1;
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return a.localeCompare(b, 'de');
  });
}

/** Leave out internal hints like "(Sax)" that only matter to the band. */
function customerTitle(title) {
  return title.replace(/\s*\((sax|saxofon|kazoo|melodica|akkordeon)\)/gi, '').trim();
}

function docHtml(list, opt) {
  return `<div class="rep-doc">
    <h1>${esc(opt.title)}</h1>
    ${opt.subtitle ? `<div class="rep-sub">${esc(opt.subtitle)}</div>` : ''}
    ${opt.note ? `<p class="rep-note">${esc(opt.note)}</p>` : ''}
    ${groups(list, opt).map(([name, songs]) => `
      <section class="rep-group">
        ${name ? `<h2>${esc(name)}</h2>` : ''}
        <ul>${songs.map((s) => `<li><b>${esc(s.artist)}</b> – ${esc(customerTitle(s.title))}</li>`).join('')}</ul>
      </section>`).join('')}
  </div>`;
}

export async function repertoireView(view) {
  const songs = await db.getAll('songs');
  const allTags = [...new Set(songs.flatMap((s) => s.tags || []))].sort((a, b) => a.localeCompare(b, 'de'));
  const opt = load();

  const chip = (name, on, attr, label = name) => `<button class="chip ${on ? 'on' : ''}" ${attr}="${esc(name)}">${esc(label)}</button>`;

  function draw() {
    localStorage.setItem(KEY, JSON.stringify(opt));
    const list = pick(songs, opt);
    view.innerHTML = `
      <div class="no-print">
        <a href="#/setlists" class="back">‹ Setlists</a>
        <div class="title-row"><h1>Repertoireliste</h1>
          <button class="btn primary" id="rep-print">PDF / Drucken</button></div>
        <p class="muted">Für Kunden: nur Interpret und Titel. „PDF / Drucken“ öffnet den Druckdialog;
          dort über „Teilen“ bzw. „Als PDF sichern“ eine PDF-Datei erzeugen.</p>
        <div class="card rep-form">
          <label>Überschrift <input class="info-input" data-opt="title" value="${esc(opt.title)}"></label>
          <label>Unterzeile <input class="info-input" data-opt="subtitle" value="${esc(opt.subtitle)}"></label>
          <label>Text <textarea class="info-input" data-opt="note" rows="2">${esc(opt.note)}</textarea></label>
          <div><span class="muted small">Songs mit Status</span>
            <div class="chips">${Object.entries(STATUS).map(([k, v]) => chip(k, opt.status.includes(k), 'data-status-key', v.label)).join('')}</div></div>
          ${allTags.length ? `
          <div><span class="muted small">Nur Songs mit einem dieser Labels (keins gewählt = alle)</span>
            <div class="chips">${allTags.map((t) => chip(t, opt.tags.includes(t), 'data-tag')).join('')}</div></div>
          <div><span class="muted small">Songs mit diesen Labels weglassen</span>
            <div class="chips">${allTags.map((t) => chip(t, opt.skipTags.includes(t), 'data-skip')).join('')}</div></div>` : ''}
          <div><span class="muted small">Gliederung</span>
            <div class="segmented">${Object.entries(GROUPS).map(([k, v]) =>
              `<button data-group="${k}" class="${opt.group === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
          <div class="muted">${list.length} Songs auf der Liste</div>
        </div>
        <h2>Vorschau</h2>
      </div>
      <div class="rep-paper">${docHtml(list, opt)}</div>`;
    bind();
  }

  function toggle(arr, v) {
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
  }

  function bind() {
    view.querySelector('#rep-print').addEventListener('click', () => window.print());
    view.querySelectorAll('[data-opt]').forEach((el) => el.addEventListener('change', () => {
      opt[el.dataset.opt] = el.value.trim();
      draw();
    }));
    view.querySelectorAll('[data-status-key]').forEach((b) => b.addEventListener('click', () => { toggle(opt.status, b.dataset.statusKey); draw(); }));
    view.querySelectorAll('[data-tag]').forEach((b) => b.addEventListener('click', () => { toggle(opt.tags, b.dataset.tag); draw(); }));
    view.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', () => { toggle(opt.skipTags, b.dataset.skip); draw(); }));
    view.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { opt.group = b.dataset.group; draw(); }));
  }

  draw();
}
