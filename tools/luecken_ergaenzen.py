"""Fill gaps: song length and BPM for songs that have none yet.

    python3 tools/luecken_ergaenzen.py

Sources (free, no account):
  Length: iTunes Search API, then Deezer – the length of the ORIGINAL recording.
  BPM:    MusicBrainz (finds the recording) + AcousticBrainz (measured tempo).
Medleys ("A / B") are skipped: their length depends on your own arrangement.

Writes daten/luecken.json (results) and daten/luecken-ergaenzung.json
(import in the app: fills only empty fields, everything else stays).
"""
import json
import os
import re
import statistics
import time
import unicodedata
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, 'daten', 'bibliothek.json')
OUT = os.path.join(ROOT, 'daten', 'luecken.json')
PATCH = os.path.join(ROOT, 'daten', 'luecken-ergaenzung.json')
UA = 'SetlistTool/0.1 ( noreply@example.org )'


def norm(text):
    text = unicodedata.normalize('NFD', text or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


def clean_title(title):
    title = re.sub(r'\s*\((cover|sax|acoustic)\)\s*', ' ', title, flags=re.I)
    title = re.sub(r'\s+-\s+.*$', '', title)
    return re.sub(r'\b(acoustic|cover)\b', '', title, flags=re.I).strip()


def clean_artist(artist):
    artist = re.sub(r'\s*\(.*?\)', '', artist)
    return re.split(r'\s*/\s*', artist)[0].strip()


def is_medley(song):
    return '/' in song['title']


def fetch(url, pause=0.5, tries=4):
    for n in range(tries):
        time.sleep(pause * (n + 1))
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            data = json.load(urllib.request.urlopen(req, timeout=20))
        except Exception:
            continue
        if isinstance(data, dict) and 'busy' in str(data.get('error', '')):
            time.sleep(5 * (n + 1))
            continue
        return data
    return None


def artist_ok(a, b):
    a, b = norm(a), norm(b)
    return a and b and (a in b or b in a)


def length_itunes(artist, title):
    q = urllib.parse.urlencode({'term': f'{artist} {title}', 'entity': 'song', 'limit': 10, 'country': 'de'})
    data = fetch(f'https://itunes.apple.com/search?{q}') or {}
    for r in data.get('results', []):
        if artist_ok(artist, r.get('artistName')) and norm(title)[:12] in norm(r.get('trackName')):
            return round(r['trackTimeMillis'] / 1000), f"iTunes: {r['artistName']} – {r['trackName']}"
    return None


def length_deezer(artist, title):
    q = urllib.parse.urlencode({'q': f'{artist} {title}', 'limit': 10})
    data = fetch(f'https://api.deezer.com/search?{q}') or {}
    for r in data.get('data', []):
        if artist_ok(artist, r['artist']['name']):
            return r['duration'], f"Deezer: {r['artist']['name']} – {r['title']}"
    return None


def bpm_acousticbrainz(artist, title):
    q = urllib.parse.quote(f'recording:"{title}" AND artist:"{artist}"')
    data = fetch(f'https://musicbrainz.org/ws/2/recording/?query={q}&fmt=json&limit=15', pause=1.1)
    if not data:
        return None, 'MusicBrainz nicht erreichbar'
    ids = [r['id'] for r in data.get('recordings', []) if r.get('score', 0) >= 90][:25]
    if not ids:
        return None, 'nicht gefunden'
    ab = fetch('https://acousticbrainz.org/api/v1/low-level?features=rhythm.bpm&recording_ids=' + ';'.join(ids)) or {}
    values = [round(sub['rhythm']['bpm']) for k, v in ab.items() if k != 'mbid_mapping' and isinstance(v, dict)
              for sub in v.values() if sub.get('rhythm', {}).get('bpm')]
    if not values:
        return None, 'kein Tempo gemessen'
    return round(statistics.median(values)), f'AcousticBrainz ({len(values)} Messungen)'


def main():
    songs = json.load(open(LIB, encoding='utf-8'))['songs']
    results = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {}
    for s in songs:
        r = results.setdefault(s['id'], {})
        artist, title = clean_artist(s['artist']), clean_title(s['title'])
        label = f"{s['artist']} – {s['title']}"
        if not s.get('durationSec') and not r.get('durationSec') and not is_medley(s):
            hit = length_itunes(artist, title) or length_deezer(artist, title)
            if hit:
                r['durationSec'], r['lengthSource'] = hit
            print(f"Länge  {label}: {r.get('durationSec') or '–'}")
        if not s.get('bpm') and not r.get('bpm') and not is_medley(s):
            bpm, note = bpm_acousticbrainz(artist, title)
            if bpm:
                r['bpm'], r['bpmSource'] = bpm, note
            else:
                r['bpmMissing'] = note
            print(f"BPM    {label}: {bpm or '–'} ({note})")
        json.dump(results, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    entries = []
    for sid, r in results.items():
        e = {'id': sid}
        if r.get('durationSec'):
            e['durationSec'] = r['durationSec']
            e['durationNote'] = 'Länge der Originalaufnahme'
        if r.get('bpm'):
            e['bpm'] = r['bpm']
            e['bpmCheck'] = 'gemessen, bitte prüfen'
            e['bpmSource'] = 'acousticbrainz'
        if len(e) > 1:
            entries.append(e)
    patch = {'format': 'qna-ergaenzung', 'version': 1, 'mode': 'fill',
             'fields': ['durationSec', 'durationNote', 'bpm', 'bpmCheck', 'bpmSource'], 'songs': entries}
    json.dump(patch, open(PATCH, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f"Fertig: {sum(1 for e in entries if 'durationSec' in e)} Längen, {sum(1 for e in entries if 'bpm' in e)} BPM.")


if __name__ == '__main__':
    main()
