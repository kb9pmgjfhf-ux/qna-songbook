"""Look up the tempo (BPM) of every song in Deezer's public music database.

Run from the project folder (needs internet, takes a few minutes):
    python3 tools/bpm_abrufen.py

Reads daten/bibliothek.json, writes
  daten/bpm.json                 – all results (used by excel_zu_bibliothek.py)
  daten/bpm-ergaenzung.json      – file to import in the app: adds BPM without
                                   touching anything else (capo, labels, setlists …)
Songs that are already in daten/bpm.json are skipped; delete the file to start over.

Deezer's values are a good starting point, but sometimes doubled or halved
(e.g. 172 instead of 86). Suspicious values are marked "bitte prüfen".
"""
import json
import os
import re
import time
import unicodedata
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, 'daten', 'bibliothek.json')
OUT = os.path.join(ROOT, 'daten', 'bpm.json')
PATCH = os.path.join(ROOT, 'daten', 'bpm-ergaenzung.json')
API = 'https://api.deezer.com'
DELAY = 0.4  # Deezer allows 50 requests per 5 seconds; we stay far below


def norm(text):
    text = unicodedata.normalize('NFD', text or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


def clean_title(title):
    title = re.split(r'\s*/\s*', title)[0]                       # medleys: first song
    title = re.sub(r'\s*\((cover|acoustic|sax|.*version)\)\s*', ' ', title, flags=re.I)
    title = re.sub(r'\s+-\s+.*$', '', title)                     # "The bad touch - Kuschelrock-Version"
    return re.sub(r'\b(acoustic|cover)\b', '', title, flags=re.I).strip()


def clean_artist(artist):
    artist = re.split(r'\s*/\s*|\s*\(', artist)[0]
    return artist.strip()


def get(path, **params):
    url = f'{API}{path}?{urllib.parse.urlencode(params)}' if params else f'{API}{path}'
    req = urllib.request.Request(url, headers={'User-Agent': 'QNA-Songbook/1.0'})
    time.sleep(DELAY)
    return json.load(urllib.request.urlopen(req, timeout=20))


def lookup(artist, title):
    """Return (track, note) for the best Deezer match, or (None, reason)."""
    a, t = clean_artist(artist), clean_title(title)
    for q in (f'artist:"{a}" track:"{t}"', f'{a} {t}'):
        hits = get('/search', q=q, limit=10).get('data', [])
        found = None
        for h in hits:
            if norm(a) in norm(h['artist']['name']) or norm(h['artist']['name']) in norm(a):
                track = get(f"/track/{h['id']}")
                if track.get('bpm'):
                    return track, None
                found = found or track   # matching song, but without tempo: try other versions
        if found:
            return found, None
    return None, 'nicht gefunden'


def suspicious(bpm, tempo):
    if tempo == 'Ruhig' and bpm >= 130:
        return 'bitte prüfen (evtl. doppelt gezählt)'
    if tempo == 'Uptempo' and bpm < 85:
        return 'bitte prüfen (evtl. halb gezählt)'
    return None


def main():
    songs = json.load(open(LIB, encoding='utf-8'))['songs']
    results = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {}
    todo = [s for s in songs if not results.get(s['id'], {}).get('bpm')]
    print(f'{len(todo)} Songs abzufragen …')
    for i, s in enumerate(todo, 1):
        try:
            track, reason = lookup(s['artist'], s['title'])
        except Exception as e:  # network trouble: try again next run
            print(f'  {s["id"]} {s["title"]}: Fehler {e}')
            continue
        if track and track.get('bpm'):
            bpm = round(float(track['bpm']))
            entry = {'bpm': bpm, 'deezer': f"{track['artist']['name']} – {track['title']}",
                     'check': suspicious(bpm, s.get('tempo'))}
        else:
            entry = {'bpm': None, 'deezer': None, 'check': reason or 'Deezer kennt kein Tempo'}
        results[s['id']] = entry
        flag = f" ⚠ {entry['check']}" if entry['check'] else ''
        print(f"  {i}/{len(todo)} {s['artist']} – {s['title']}: {entry['bpm'] or '–'}{flag}")
        if i % 20 == 0:
            json.dump(results, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(results, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    patch = {
        'format': 'qna-ergaenzung',
        'version': 1,
        'fields': ['bpm', 'bpmCheck'],
        'songs': [{'id': k, 'bpm': v['bpm'], 'bpmCheck': v['check']} for k, v in results.items() if v['bpm']],
    }
    json.dump(patch, open(PATCH, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    found = sum(1 for v in results.values() if v['bpm'])
    check = sum(1 for v in results.values() if v['bpm'] and v['check'])
    print(f'Fertig: {found} von {len(results)} mit BPM, davon {check} „bitte prüfen“.')
    print('Für die App:', os.path.relpath(PATCH, ROOT))


if __name__ == '__main__':
    main()
