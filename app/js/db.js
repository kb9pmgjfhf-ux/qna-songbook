// Local storage of the library in the browser (IndexedDB). Nothing leaves the device.

const DB_NAME = 'qna-songbook';
const DB_VERSION = 2; // 2: + sessions (live gigs)
const LIBRARY_FORMAT = 'qna-bibliothek';
const LIBRARY_VERSION = 1;

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('setlists')) db.createObjectStore('setlists', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        // another tab with a newer version asks us to let go
        req.result.onversionchange = () => { req.result.close(); location.reload(); };
        resolve(req.result);
      };
      req.onerror = () => { dbPromise = null; reject(req.error); };   // try again next time
      req.onblocked = () => alert('Bitte andere Tabs mit QNA Songbook schließen und neu laden.');
    });
  }
  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Abgebrochen'));
  });
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAll(store) {
  const db = await open();
  return request(db.transaction(store).objectStore(store).getAll());
}

export async function get(store, key) {
  const db = await open();
  return request(db.transaction(store).objectStore(store).get(key));
}

/** Time of the last change to the user's data, for the backup reminder. */
function markChanged() {
  localStorage.setItem('qna.lastChange', new Date().toISOString());
}

/**
 * Save one record. Songs get the time of the change (editedAt), so a later merge can
 * tell which of two versions is newer; keepTime leaves it as it is (imports, cleanups).
 */
export async function put(store, value, { keepTime = false } = {}) {
  if (store !== 'meta') markChanged();
  if (store === 'songs' && !keepTime) value.editedAt = new Date().toISOString();
  let record = value;
  if (store === 'songs') {
    // liveSec/liveCount are worked out from the gig logs, never saved; the caller keeps them
    const { liveSec, liveCount, ...rest } = value;
    record = rest;
  }
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(record);
  return done(tx);
}

export async function remove(store, key) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return done(tx);
}

export async function count(store) {
  const db = await open();
  return request(db.transaction(store).objectStore(store).count());
}

/** Check that a parsed file is a library export; returns an error text or null. */
export function validateLibrary(data) {
  if (!data || data.format !== LIBRARY_FORMAT) return 'Das ist keine QNA-Bibliotheksdatei.';
  if (data.version > LIBRARY_VERSION) return 'Die Datei stammt aus einer neueren App-Version.';
  if (!Array.isArray(data.songs)) return 'In der Datei fehlen die Songs.';
  // every song needs at least id, title and artist; a broken file must not replace the library
  const bad = data.songs.findIndex((s) => !s || typeof s.id !== 'string' || typeof s.title !== 'string'
    || typeof s.artist !== 'string' || (s.sheet && typeof s.sheet.content !== 'string'));
  if (bad >= 0) return `Die Datei ist beschädigt (Song Nr. ${bad + 1}). Es wurde nichts geändert.`;
  if ((data.setlists || []).some((l) => !l || typeof l.id !== 'string' || !Array.isArray(l.sets))) {
    return 'Die Datei ist beschädigt (Setlist). Es wurde nichts geändert.';
  }
  return null;
}

/** Replace the whole library with the content of an export file. */
export async function replaceLibrary(data) {
  const db = await open();
  const tx = db.transaction(['songs', 'setlists', 'sessions', 'meta'], 'readwrite');
  const finished = done(tx);
  try {
    const songs = tx.objectStore('songs');
    const setlists = tx.objectStore('setlists');
    songs.clear();
    setlists.clear();
    for (const s of data.songs) songs.put(s);
    for (const l of data.setlists || []) setlists.put(l);
    // played-song logs: keep the ones on this device, add the ones from the file
    // (only finished gigs: a gig still running on the other iPad must not start here)
    for (const g of data.sessions || []) if (g?.endedAt) tx.objectStore('sessions').put(g);
    tx.objectStore('meta').put({
      key: 'import',
      at: new Date().toISOString(),
      source: data.source || null,
      exported: data.exported || null,
    });
  } catch (err) {
    finished.catch(() => {});
    tx.abort();   // nothing is changed, not even the clear
    throw err;
  }
  return finished;
}

/** Write the result of a merge (see merge.js): only the listed records change. */
export async function applyMerge(plan) {
  const db = await open();
  const tx = db.transaction(['songs', 'setlists', 'sessions', 'meta'], 'readwrite');
  for (const s of plan.songs) tx.objectStore('songs').put(s);
  for (const l of plan.setlists) tx.objectStore('setlists').put(l);
  for (const g of plan.sessions) tx.objectStore('sessions').put(g);
  tx.objectStore('meta').put({ key: 'import', at: new Date().toISOString(), source: plan.source || null, merged: true });
  return done(tx);
}

/** Set only the listed fields on songs that exist on this device. Returns how many changed. */
export async function patchSongs(patch) {
  const allowed = new Set(patch.fields || []);
  const db = await open();
  const tx = db.transaction('songs', 'readwrite');
  const store = tx.objectStore('songs');
  let changed = 0;
  for (const p of patch.songs || []) {
    const song = await request(store.get(p.id));
    if (!song) continue;
    const before = JSON.stringify(song);
    for (const [k, v] of Object.entries(p)) {
      if (k === 'id' || !allowed.has(k)) continue;
      // mode "add": lists (e.g. labels) are extended, never shortened
      // mode "fill": only empty fields are filled, nothing you entered is overwritten
      if (patch.mode === 'fill' && song[k] !== null && song[k] !== undefined && song[k] !== '') continue;
      song[k] = patch.mode === 'add' && Array.isArray(v) ? [...new Set([...(song[k] || []), ...v])] : v;
    }
    if (JSON.stringify(song) === before) continue;   // nothing new for this song
    song.editedAt = new Date().toISOString();
    store.put(song);
    changed++;
  }
  if (changed) markChanged();
  await done(tx);
  return changed;
}

/** Build an export object (same format as the import file). */
export async function exportLibrary() {
  return {
    format: LIBRARY_FORMAT,
    version: LIBRARY_VERSION,
    exported: new Date().toISOString(),
    source: 'QNA Songbook App',
    songs: await getAll('songs'),
    setlists: await getAll('setlists'),
    sessions: await getAll('sessions'),
  };
}
