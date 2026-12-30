// QNA Songbook – app shell: simple hash router and the first views.
import { repertoireView } from './repertoire.js';
import { planMerge, planText } from './merge.js';
import { suggestView } from './suggest.js';
import { statsView } from './stats.js';
import { todoView } from './todo.js';
import { probeView } from './probe.js';
import { VERSION, VERSION_DATE } from './version.js';
import * as db from './db.js';
import { ROLES, getRole, setRole } from './settings.js';
import { esc, toast, shareJson, applyTheme, isLight, toggleTheme } from './util.js';
import { libraryView, songView } from './library.js';
import { setlistsView, setlistView, importSetlist } from './setlists.js';
import { liveView, stopLive, FORWARD_KEYS, BACK_KEYS } from './live.js';
import { gigView } from './gigs.js';
import { splitRemark, mergeIncoming } from './notes.js';

const view = document.getElementById('view');

// ---------- helpers ----------

function updateRoleBadge() {
  const role = getRole();
  document.getElementById('role-badge').textContent = role ? ROLES[role].label : '';
}

// ---------- backup reminder ----------

const BACKUP_DAYS = 7;

function backupState() {
  const last = localStorage.getItem('qna.lastBackup');
  const change = localStorage.getItem('qna.lastChange');
  const changed = Boolean(change && (!last || change > last));
  const days = last ? Math.floor((Date.now() - Date.parse(last)) / 86400000) : null;
  return { last, changed, days, due: changed && (days === null || days >= BACKUP_DAYS) };
}

function updateBackupDot() {
  document.querySelector('[data-route="einstellungen"]')?.classList.toggle('needs-backup', backupState().due);
}

function backupText() {
  const b = backupState();
  const when = b.last
    ? `Letztes Backup: ${new Date(b.last).toLocaleDateString('de-DE')} (${b.days === 0 ? 'heute' : b.days === 1 ? 'gestern' : `vor ${b.days} Tagen`})`
    : 'Noch kein Backup von diesem Gerät.';
  if (b.due) return `<div class="notice">⚠︎ ${when} – seitdem wurde etwas geändert. Bitte ein Backup exportieren und z. B. im iCloud-Ordner sichern.</div>`;
  return `<p class="muted">${when}${b.changed ? ' · seitdem geändert' : ''}</p>`;
}

function stat(value, label) {
  return `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
}

// ---------- views ----------

/** Compare with the version on the server (needs internet). */
async function checkVersion() {
  const box = document.getElementById('version-check');
  if (!box) return;
  try {
    const res = await fetch(`version.json?${Date.now()}`, { cache: 'no-store' });
    const online = res.ok ? (await res.json()).version : null;
    if (typeof online !== 'number') {
      box.textContent = 'Prüfung nicht möglich';
      return;
    }
    if (online <= VERSION) {
      box.innerHTML = '<span class="ok-text">✓ aktuell</span>';
      return;
    }
    box.innerHTML = `<span class="warn-text">Version ${online} ist online.</span>
      <button class="btn small" id="update-now">Jetzt aktualisieren</button>`;
    document.getElementById('update-now').addEventListener('click', async () => {
      box.textContent = 'lade neue Version …';
      // reload as soon as the new version has taken over (at the latest after 10 s)
      const reload = () => location.reload();
      navigator.serviceWorker?.addEventListener('controllerchange', reload, { once: true });
      setTimeout(reload, 10000);
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update().catch(() => {});
    });
  } catch {
    box.textContent = 'offline – Prüfung nicht möglich';
  }
}

async function settingsView() {
  const role = getRole();
  const [songCount, setlistCount, importInfo] = await Promise.all([
    db.count('songs'), db.count('setlists'), db.get('meta', 'import'),
  ]);
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;

  view.innerHTML = `
    <div class="title-row"><h1>Einstellungen</h1>
      <span class="version-box"><b>Version ${VERSION}</b> <span class="muted">· ${VERSION_DATE}</span>
        <span id="version-check" class="muted small">prüfe …</span></span></div>

    <h2>Wessen Gerät ist das?</h2>
    <p class="muted">Gilt nur für dieses Gerät. Davon hängt ab, welche Akkorde angezeigt werden. Ob Moritz bei einem Song Bass oder Gitarre spielt, ist beim Song selbst hinterlegt.</p>
    <div class="choice" id="roles">
      ${Object.entries(ROLES).map(([key, r]) => `
        <label>
          <input type="radio" name="role" value="${key}" ${key === role ? 'checked' : ''}>
          <span><b>${esc(r.label)}</b><small>${esc(r.detail)}</small></span>
        </label>`).join('')}
    </div>

    <div id="remarks"></div>

    <h2>Darstellung</h2>
    <div class="card">
      <div class="segmented" id="theme-choice">
        <button data-theme="dark" class="${isLight() ? '' : 'on'}">Dunkel</button>
        <button data-theme="light" class="${isLight() ? 'on' : ''}">Hell (für draußen)</button>
      </div>
      <p class="muted">Gilt nur für dieses Gerät. Im Live-Modus umschalten mit ☀︎ oben.</p>
    </div>

    <h2>Daten</h2>
    <div class="card">
      <div class="stats">
        ${stat(songCount, 'Songs')}
        ${stat(setlistCount, 'Setlists')}
      </div>
      <p class="muted">
        ${importInfo
          ? `Zuletzt importiert: ${esc(new Date(importInfo.at).toLocaleString('de-DE'))}
             ${importInfo.source ? ` aus „${esc(importInfo.source)}“` : ''}`
          : 'Noch nichts importiert.'}
        ${persisted === true ? '<br>Speicher ist vor automatischem Löschen geschützt.' : ''}
      </p>
      <div class="btn-row">
        <label class="btn primary">
          Bibliothek importieren …
          <input type="file" id="import-file" accept=".json,application/json" hidden>
        </label>
        <button class="btn" id="export-btn" ${songCount ? '' : 'disabled'}>Backup exportieren</button>
      </div>
      ${backupText()}
      <p class="muted">Import führt zusammen: Neue Songs und Setlists kommen dazu, bei Unterschieden
        gewinnt die neuere Änderung. Vorher zeigt die App, was sich ändert. Komplett ersetzen geht auch.</p>
    </div>

    <h2>Fußpedal testen</h2>
    <div class="card">
      <p class="muted">Pedal verbinden und drücken. Hier erscheint, welche Taste ankommt.
        Der Live-Modus blättert vor mit Pfeil rechts/runter, Bild ab, Leertaste oder Enter
        und zurück mit Pfeil links/hoch oder Bild auf.</p>
      <div class="pedal-test" id="pedal-test">Noch keine Taste gedrückt.</div>
    </div>`;

  document.getElementById('roles').addEventListener('change', (e) => {
    setRole(e.target.value);
    updateRoleBadge();
    toast(`Dieses Gerät gehört jetzt: ${ROLES[e.target.value].label}`);
  });
  document.getElementById('import-file').addEventListener('change', onImport);
  renderRemarks();
  document.getElementById('export-btn').addEventListener('click', onExport);
  checkVersion();
  document.querySelectorAll('#theme-choice button').forEach((b) => b.addEventListener('click', () => {
    if ((b.dataset.theme === 'light') !== isLight()) toggleTheme();
    document.querySelectorAll('#theme-choice button').forEach((x) => x.classList.toggle('on', x === b));
  }));
}

// Shows which key a Bluetooth pedal sends (only while the settings page is open).
document.addEventListener('keydown', (e) => {
  const box = document.getElementById('pedal-test');
  if (!box || e.target.matches('input, textarea, select')) return;
  if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;   // keep normal shortcuts
  e.preventDefault();
  const forward = FORWARD_KEYS.has(e.key);
  const back = BACK_KEYS.has(e.key);
  const name = e.key === ' ' ? 'Leertaste' : e.key;
  box.innerHTML = `Taste: <b>${esc(name)}</b> (Code ${esc(e.code)}) → ${
    forward ? '<span class="ok">blättert vor</span>' : back ? '<span class="ok">blättert zurück</span>'
      : '<span class="warn">wird im Live-Modus noch nicht erkannt</span>'}`;
});

// The shared remarks from the Excel are split once onto Sebastian and Moritz.
async function renderRemarks() {
  const box = document.getElementById('remarks');
  if (!box) return;
  const songs = (await db.getAll('songs')).filter((s) => s.remark)
    .sort((a, b) => a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de'));
  if (!songs.length) { box.innerHTML = ''; return; }
  box.innerHTML = `
    <h2>Bemerkungen aufteilen <span class="muted">(${songs.length} offen)</span></h2>
    <p class="muted">Die gemeinsamen Bemerkungen aus der Excel werden zu persönlichen Notizen.
      Pro Bemerkung wählen, wem sie gehört. Am besten auf einem iPad erledigen und danach die Bibliothek teilen.</p>
    <ul class="song-list remark-list">${songs.map((s) => `
      <li class="remark-row" data-id="${esc(s.id)}">
        <span class="song-main"><b>${esc(s.title)}</b> <span class="muted">${esc(s.artist)}</span>
          <span class="remark-text">${esc(s.remark)}</span></span>
        <span class="btn-row tight">${[['sebastian', 'Sebastian'], ['moritz', 'Moritz'], ['beide', 'Beide'], ['weg', 'Löschen']]
          .map(([k, l]) => `<button class="btn small ${k === 'weg' ? 'danger' : ''}" data-split="${k}">${l}</button>`).join('')}</span>
      </li>`).join('')}</ul>`;
  box.querySelector('.remark-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-split]');
    if (!b) return;
    const row = b.closest('[data-id]');
    const song = await db.get('songs', row.dataset.id);
    splitRemark(song, b.dataset.split);
    await db.put('songs', song);
    row.remove();
    const left = box.querySelectorAll('.remark-row').length;
    if (!left) { box.innerHTML = ''; toast('Alle Bemerkungen aufgeteilt.'); return; }
    box.querySelector('h2 .muted').textContent = `(${left} offen)`;
  });
}

async function onImport(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast('Die Datei ist kein gültiges JSON.', { error: true });
    return;
  }
  if (data?.format === 'qna-setlist') {
    await importSetlist(data);
    return;
  }
  if (data?.format === 'qna-neue-songs') {
    // Adds songs this device does not have yet; existing songs stay exactly as they are.
    const have = new Set((await db.getAll('songs')).map((x) => x.id));
    const fresh = (data.songs || []).filter((x) => x?.id && x.title && x.artist && !have.has(x.id));
    if (!fresh.length) { toast('Alle Songs aus der Datei sind schon vorhanden.'); return; }
    if (!confirm(`${fresh.length > 1 ? `${fresh.length} neue Songs` : 'Einen neuen Song'} hinzufügen?\n\n${fresh.map((x) => `${x.artist} – ${x.title}`).join('\n')}`)) return;
    for (const x of fresh) await db.put('songs', x, { keepTime: true });
    toast(`${fresh.length} Song${fresh.length > 1 ? 's' : ''} hinzugefügt.`);
    render();
    return;
  }
  if (data?.format === 'qna-ergaenzung') {
    // Adds single fields (e.g. BPM) to existing songs; everything else stays as it is.
    const fields = (data.fields || []).join(', ');
    const what = data.mode === 'fill' ? `Bei ${data.songs.length} Songs leere Felder ergänzen (Länge, BPM)? Vorhandene Werte bleiben unverändert.`
      : data.mode === 'add' ? `${data.songs.length} Songs „${fields}“ hinzufügen? Vorhandene bleiben erhalten, alles andere unverändert.`
      : `${data.songs.length} Songs um „${fields}“ ergänzen? Alles andere bleibt unverändert.`;
    if (!confirm(what)) return;
    try {
      const n = await db.patchSongs(data);
      toast(`${n} Songs ergänzt.`);
      render();
    } catch (err) {
      toast('Ergänzen fehlgeschlagen: ' + err.message, { error: true });
    }
    return;
  }
  const problem = db.validateLibrary(data);
  if (problem) {
    toast(problem, { error: true });
    return;
  }
  const local = {
    songs: await db.getAll('songs'), setlists: await db.getAll('setlists'), sessions: await db.getAll('sessions'),
  };
  try {
    // Empty device: simply take the file.
    if (!local.songs.length) {
      if (!confirm(`${data.songs.length} Songs und ${(data.setlists || []).length} Setlists importieren?`)) return;
      await db.replaceLibrary(data);
      await afterImport(`${data.songs.length} Songs importiert.`);
      return;
    }
    // Otherwise merge: per song and setlist the newer change wins, nothing else is touched.
    const plan = planMerge(data, local);
    const lines = planText(plan);
    if (!lines.length) {
      toast('Keine Unterschiede – diese Datei ist schon auf dem Gerät.');
      return;
    }
    if (confirm(`Bibliothek zusammenführen?\n\n${lines.join('\n\n')}\n\nPersönliche Notizen: jeweils die neuere.`)) {
      await db.applyMerge(plan);
      // changes that exist only here are still in no file: keep the backup reminder going
      const ownChanges = plan.keptSongs.length || plan.keptLists.length
        || local.songs.some((s) => !data.songs.some((x) => x.id === s.id));
      await afterImport(`Zusammengeführt: ${plan.newSongs.length} neu, ${plan.updatedSongs.length} aktualisiert.`, !ownChanges);
      return;
    }
    if (!confirm(`Stattdessen die komplette Bibliothek ERSETZEN?\n\nAlle ${local.songs.length} Songs und Setlists auf diesem Gerät werden durch die Datei ersetzt. Persönliche Notizen zu Songs in der Datei bleiben erhalten, jeweils die neuere.`)) return;
    const byId = new Map(local.songs.map((x) => [x.id, x]));
    data.songs = data.songs.map((x) => mergeIncoming(x, byId.get(x.id)));
    await db.replaceLibrary(data);
    await afterImport(`${data.songs.length} Songs importiert (ersetzt).`);
  } catch (err) {
    toast('Import fehlgeschlagen: ' + err.message, { error: true });
  }
}

async function afterImport(message, isBackup = true) {
  // the imported file is the backup (unless this device has more than the file)
  if (isBackup) localStorage.setItem('qna.lastBackup', new Date().toISOString());
  // Ask the browser to keep our data (protects against automatic cleanup).
  if (navigator.storage?.persist) await navigator.storage.persist();
  toast(message);
  render();
}

async function onExport() {
  const day = new Date().toISOString().slice(0, 10);
  const ok = await shareJson(`QNA-Bibliothek-${day}.json`, await db.exportLibrary());
  if (ok) {
    localStorage.setItem('qna.lastBackup', new Date().toISOString());
    updateBackupDot();
    if (location.hash === '#/einstellungen') render();
  }
}

// ---------- router ----------

const routes = {
  bibliothek: () => libraryView(view),
  song: (id) => songView(view, decodeURIComponent(id || '')),
  setlists: () => setlistsView(view),
  setlist: (id) => setlistView(view, decodeURIComponent(id || '')),
  live: (action, param) => liveView(view, action, param),
  gig: (id) => gigView(view, decodeURIComponent(id || '')),
  repertoire: () => repertoireView(view),
  vorschlag: () => suggestView(view),
  statistik: () => statsView(view),
  baustellen: () => todoView(view),
  probe: () => probeView(view),
  einstellungen: settingsView,
};

applyTheme();

async function render() {
  updateBackupDot();
  const [first, ...params] = location.hash.replace(/^#\/?/, '').split('/');
  let name = first;
  if (!(name in routes)) name = getRole() ? 'bibliothek' : 'einstellungen';
  const tab = { song: 'bibliothek', setlist: 'setlists', gig: 'live', repertoire: 'setlists', vorschlag: 'setlists', statistik: 'live', baustellen: 'bibliothek', probe: 'bibliothek' }[name] || name;
  document.querySelectorAll('.tabs a').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === tab);
  });
  if (name !== 'live') stopLive();
  try {
    await routes[name](...params);
    if (name !== 'bibliothek') window.scrollTo(0, 0);
  } catch (err) {
    view.innerHTML = `<div class="card"><b>Fehler:</b> ${esc(err.message)}</div>`;
    console.error(err);
  }
}

// Offline support. On the Mac test server (localhost) it is off by default, so changes
// show up immediately; switch on with localStorage.setItem('qna.sw', '1').
if ('serviceWorker' in navigator
    && (location.hostname !== 'localhost' || localStorage.getItem('qna.sw') === '1')) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'activated' && navigator.serviceWorker.controller) {
          toast('Neue Version geladen – App schließen und neu öffnen, dann ist sie aktiv.');
        }
      });
    });
  }).catch((err) => console.warn('Offline-Modus nicht verfügbar:', err));
}

// One-time cleanup of a few uneven values that came from the Excel.
async function tidyValues() {
  if (await db.get('meta', 'tidy-3')) return;
  const map = {
    vocals: { 'Sebastian (solo)': 'Sebastian', 'Moritz ?': 'Moritz' },
    rehearsal: { 'Bei gelegenheit': 'Mittel', 'Bei Gelegenheit': 'Mittel' },
    language: { 'Deutsch (Pfälzisch)': 'Deutsch', 'Deutsch / Englisch': 'Deutsch' },
  };
  for (const song of await db.getAll('songs')) {
    let changed = false;
    for (const [field, m] of Object.entries(map)) {
      if (m[song[field]]) { song[field] = m[song[field]]; changed = true; }
    }
    if (changed) await db.put('songs', song, { keepTime: true });
  }
  if (await db.count('songs')) await db.put('meta', { key: 'tidy-3', at: new Date().toISOString() });
}

// No zooming by the iPad itself: the font size is changed only with A−/A+.
// Safari ignores "user-scalable=no", so pinch gestures are stopped here and
// double-tap zoom via CSS (touch-action: manipulation).
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

window.addEventListener('hashchange', render);
tidyValues().catch((err) => console.warn(err));
window.addEventListener('rolechange', updateRoleBadge);
updateRoleBadge();
render();
