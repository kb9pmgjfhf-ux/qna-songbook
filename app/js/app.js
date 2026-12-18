// QNA Songbook – app shell: simple hash router and the first views.
import * as db from './db.js';
import { ROLES, getRole, setRole } from './settings.js';
import { esc, toast } from './util.js';
import { libraryView, songView } from './library.js';
import { setlistsView, setlistView } from './setlists.js';
import { liveView, stopLive } from './live.js';

const view = document.getElementById('view');

// ---------- helpers ----------

function updateRoleBadge() {
  const role = getRole();
  document.getElementById('role-badge').textContent = role ? ROLES[role].label : '';
}

function stat(value, label) {
  return `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
}

// ---------- views ----------

async function settingsView() {
  const role = getRole();
  const [songCount, setlistCount, importInfo] = await Promise.all([
    db.count('songs'), db.count('setlists'), db.get('meta', 'import'),
  ]);
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;

  view.innerHTML = `
    <h1>Einstellungen</h1>

    <h2>Wessen Gerät ist das?</h2>
    <p class="muted">Gilt nur für dieses Gerät. Davon hängt ab, welche Akkorde angezeigt werden. Ob Moritz bei einem Song Bass oder Gitarre spielt, ist beim Song selbst hinterlegt.</p>
    <div class="choice" id="roles">
      ${Object.entries(ROLES).map(([key, r]) => `
        <label>
          <input type="radio" name="role" value="${key}" ${key === role ? 'checked' : ''}>
          <span><b>${esc(r.label)}</b><small>${esc(r.detail)}</small></span>
        </label>`).join('')}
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
      <p class="muted">Import ersetzt die komplette Bibliothek auf diesem Gerät.
        Vorher am besten ein Backup exportieren.</p>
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
  document.getElementById('export-btn').addEventListener('click', onExport);
}

// Shows which key a Bluetooth pedal sends (only while the settings page is open).
document.addEventListener('keydown', (e) => {
  const box = document.getElementById('pedal-test');
  if (!box || e.target.matches('input, textarea, select')) return;
  e.preventDefault();
  const forward = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key);
  const back = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key);
  const name = e.key === ' ' ? 'Leertaste' : e.key;
  box.innerHTML = `Taste: <b>${esc(name)}</b> (Code ${esc(e.code)}) → ${
    forward ? '<span class="ok">blättert vor</span>' : back ? '<span class="ok">blättert zurück</span>'
      : '<span class="warn">wird im Live-Modus noch nicht erkannt</span>'}`;
});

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
  if (data?.format === 'qna-ergaenzung') {
    // Adds single fields (e.g. BPM) to existing songs; everything else stays as it is.
    const fields = (data.fields || []).join(', ');
    if (!confirm(`${data.songs.length} Songs um „${fields}“ ergänzen? Alles andere bleibt unverändert.`)) return;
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
  const current = await db.count('songs');
  const question = `${data.songs.length} Songs und ${(data.setlists || []).length} Setlists importieren?`
    + (current ? `\n\nDie ${current} Songs auf diesem Gerät werden dabei ersetzt.` : '');
  if (!confirm(question)) return;
  try {
    await db.replaceLibrary(data);
    // Ask the browser to keep our data (protects against automatic cleanup).
    if (navigator.storage?.persist) await navigator.storage.persist();
    toast(`${data.songs.length} Songs importiert.`);
    render();
  } catch (err) {
    toast('Import fehlgeschlagen: ' + err.message, { error: true });
  }
}

async function onExport() {
  const data = await db.exportLibrary();
  const day = new Date().toISOString().slice(0, 10);
  const name = `QNA-Bibliothek-${day}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  // On the iPad (with HTTPS) this opens the share sheet incl. AirDrop.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Backup „${name}“ gespeichert.`);
}

// ---------- router ----------

const routes = {
  bibliothek: () => libraryView(view),
  song: (id) => songView(view, decodeURIComponent(id || '')),
  setlists: () => setlistsView(view),
  setlist: (id) => setlistView(view, decodeURIComponent(id || '')),
  live: (action, param) => liveView(view, action, param),
  einstellungen: settingsView,
};

async function render() {
  const [first, ...params] = location.hash.replace(/^#\/?/, '').split('/');
  let name = first;
  if (!(name in routes)) name = getRole() ? 'bibliothek' : 'einstellungen';
  const tab = { song: 'bibliothek', setlist: 'setlists' }[name] || name;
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
          toast('Neue Version geladen – wird beim nächsten Start aktiv.');
        }
      });
    });
  }).catch((err) => console.warn('Offline-Modus nicht verfügbar:', err));
}

window.addEventListener('hashchange', render);
window.addEventListener('rolechange', updateRoleBadge);
updateRoleBadge();
render();
