"""Add a new song from an Ultimate Guitar link (for private use only).

    python3 tools/song_hinzufuegen.py "https://tabs.ultimate-guitar.com/tab/…" [options]

Options (all optional; artist and title come from UG if not given):
    --interpret "Name"   --titel "Titel"
    --capo 2             (Sebastian's capo, 0 = ohne; leave out = not set yet)
    --transpose -1
    --gesang Sebastian|Moritz|beide
    --moritz gitarre|bass
    --tempo Ruhig|Mittel|Uptempo   --sprache Deutsch|Englisch
    --status 0|A|B|Z     (default A = Proben)
    --labels "Party,Mitsingen"
    --ohne-link          (no UG link: song without sheet, paste it in the app later)

What it does:
  1. Fetches the sheet once from UG and stores it in ug-sheets/S###.json (private folder).
  2. Looks up length (iTunes/Deezer) and BPM (Deezer) as a suggestion.
  3. Saves the song in daten/neue-songs.json (kept; excel_zu_bibliothek.py adds these
     songs to daten/bibliothek.json) and writes daten/neue-songs-import.json, a file
     the app imports without touching anything else.
"""
import argparse
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'daten')
SHEETS = os.path.join(ROOT, 'ug-sheets')
NEW = os.path.join(DATA, 'neue-songs.json')
IMPORT = os.path.join(DATA, 'neue-songs-import.json')
BROWSER_UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 '
              '(KHTML, like Gecko) Version/17.0 Safari/605.1.15')


def norm(text):
    text = unicodedata.normalize('NFD', text or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


def get(url, ua=BROWSER_UA, raw=False):
    req = urllib.request.Request(url, headers={'User-Agent': ua, 'Accept-Language': 'de,en;q=0.8'})
    body = urllib.request.urlopen(req, timeout=25).read().decode('utf-8', 'replace')
    return body if raw else json.loads(body)


def fetch_ug(url):
    page = get(url, raw=True)
    m = re.search(r'class="js-store" data-content="([^"]+)"', page)
    if not m:
        sys.exit('Auf der UG-Seite wurde kein Sheet gefunden (evtl. Pro- oder Official-Sheet).')
    data = json.loads(html.unescape(m.group(1)))['store']['page']['data']
    tab, view = data['tab'], data['tab_view']
    content = (view.get('wiki_tab') or {}).get('content')
    if not content:
        sys.exit('Die UG-Seite enthält keinen Text (Pro- oder Official-Sheet). Bitte in der App per Copy & Paste einfügen.')
    meta = view.get('meta') or {}
    return {
        'artist': tab.get('artist_name'), 'song': tab.get('song_name'), 'type': tab.get('type'),
        'version': tab.get('version'), 'tonality': tab.get('tonality_name') or '',
        'capo': meta.get('capo'), 'tuning': (meta.get('tuning') or {}).get('value'),
        'content': content.replace('\r\n', '\n'),
    }


def lookup(artist, title):
    """Length and BPM suggestion from Deezer (BPM) and iTunes/Deezer (length)."""
    result = {}
    try:
        q = urllib.parse.urlencode({'q': f'{artist} {title}', 'limit': 10})
        for hit in get(f'https://api.deezer.com/search?{q}', ua='SetlistTool/0.1').get('data', []):
            a = norm(hit['artist']['name'])
            if norm(artist) in a or a in norm(artist):
                time.sleep(0.4)
                track = get(f"https://api.deezer.com/track/{hit['id']}", ua='SetlistTool/0.1')
                result.setdefault('durationSec', track.get('duration'))
                if track.get('bpm'):
                    result['bpm'] = round(float(track['bpm']))
                    break
    except Exception as e:
        print('  Deezer nicht erreichbar:', e)
    if not result.get('durationSec'):
        try:
            q = urllib.parse.urlencode({'term': f'{artist} {title}', 'entity': 'song', 'limit': 5, 'country': 'de'})
            for r in get(f'https://itunes.apple.com/search?{q}', ua='SetlistTool/0.1').get('results', []):
                if norm(artist) in norm(r.get('artistName')):
                    result['durationSec'] = round(r['trackTimeMillis'] / 1000)
                    break
        except Exception as e:
            print('  iTunes nicht erreichbar:', e)
    return result


def next_id():
    used = set()
    lib = os.path.join(DATA, 'bibliothek.json')
    if os.path.exists(lib):
        used |= {s['id'] for s in json.load(open(lib, encoding='utf-8'))['songs']}
    used |= {os.path.splitext(f)[0] for f in os.listdir(SHEETS) if f.startswith('S')}
    if os.path.exists(NEW):
        used |= {s['id'] for s in json.load(open(NEW, encoding='utf-8'))}
    n = max(int(i[1:]) for i in used if re.fullmatch(r'S\d+', i)) + 1
    return 'S%03d' % n


def main():
    p = argparse.ArgumentParser(description='Neuen Song per UG-Link anlegen')
    p.add_argument('link', nargs='?')
    p.add_argument('--interpret'); p.add_argument('--titel')
    p.add_argument('--capo', type=int); p.add_argument('--transpose', type=int, default=0)
    p.add_argument('--gesang'); p.add_argument('--moritz', choices=['bass', 'gitarre'], default='bass')
    p.add_argument('--tempo'); p.add_argument('--sprache'); p.add_argument('--jahrzehnt')
    p.add_argument('--status', default='A'); p.add_argument('--labels', default='')
    p.add_argument('--ohne-link', action='store_true')
    a = p.parse_args()
    if not a.link and not a.ohne_link:
        sys.exit('Bitte einen UG-Link angeben (oder --ohne-link mit --interpret und --titel).')

    ug = None
    if a.link:
        print('Hole Sheet von UG …')
        ug = fetch_ug(a.link)
    artist = a.interpret or (ug and ug['artist'])
    title = a.titel or (ug and ug['song'])
    if not artist or not title:
        sys.exit('Interpret und Titel fehlen.')

    new = json.load(open(NEW, encoding='utf-8')) if os.path.exists(NEW) else []
    lib = os.path.join(DATA, 'bibliothek.json')
    existing = (json.load(open(lib, encoding='utf-8'))['songs'] if os.path.exists(lib) else []) + new
    dupe = next((s for s in existing if norm(s['artist']) == norm(artist) and norm(s['title']) == norm(title)), None)
    if dupe:
        sys.exit(f"Den Song gibt es schon: {dupe['id']} {dupe['artist']} – {dupe['title']}")

    sid = next_id()
    print(f'{sid}: {artist} – {title}')
    print('Suche Länge und BPM …')
    found = lookup(artist, title)
    vocals = {'beide': 'Sebastian + Moritz'}.get((a.gesang or '').lower(), a.gesang)
    song = {
        'id': sid, 'title': title, 'artist': artist, 'status': a.status,
        'capo': a.capo, 'transpose': a.transpose, 'capoCheck': None, 'moritzGuitarCapo': None,
        'moritzInstrument': a.moritz, 'vocals': vocals, 'guitars': None, 'features': [],
        'tempo': a.tempo, 'language': a.sprache, 'decade': a.jahrzehnt, 'rehearsal': 'Neu',
        'remark': None, 'tabUrl': a.link, 'extraLinks': [],
        'durationSec': found.get('durationSec'),
        'durationNote': 'Länge der Originalaufnahme' if found.get('durationSec') else None,
        'bpm': found.get('bpm'), 'bpmCheck': None, 'bpmSource': 'deezer' if found.get('bpm') else None,
        'tags': [t.strip() for t in a.labels.split(',') if t.strip()],
        'sheet': None, 'createdAt': time.strftime('%Y-%m-%dT%H:%M:%S'),
        'editedAt': time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime()) + 'Z',
    }
    if ug:
        fetched = time.strftime('%Y-%m-%d %H:%M')
        json.dump({'id': sid, 'link': a.link, 'interpret_excel': artist, 'titel_excel': title,
                   'capo_excel': a.capo, 'transpose_excel': a.transpose, 'ug_artist': ug['artist'],
                   'ug_song': ug['song'], 'ug_type': ug['type'], 'ug_version': ug['version'],
                   'ug_tonality': ug['tonality'], 'ug_capo': ug['capo'], 'ug_tuning': ug['tuning'],
                   'fetched': fetched, 'content': ug['content']},
                  open(os.path.join(SHEETS, sid + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        song['sheet'] = {'source': 'ultimate-guitar', 'format': 'ug', 'content': ug['content'], 'url': a.link,
                         'type': ug['type'], 'authorCapo': ug['capo'], 'authorTonality': ug['tonality'],
                         'authorTuning': ug['tuning'], 'fetched': fetched}

    new.append(song)
    json.dump(new, open(NEW, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump({'format': 'qna-neue-songs', 'version': 1, 'exported': time.strftime('%Y-%m-%dT%H:%M:%S'),
               'songs': new}, open(IMPORT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    print('Gespeichert.')
    print(f"  Sheet: {'ja, ' + str(song['sheet']['content'].count('[ch]')) + ' Akkorde' if song['sheet'] else 'nein'}"
          + (f" · UG-Autor: Capo {ug['capo']}, Tonart {ug['tonality'] or '?'}, Stimmung {ug['tuning']}" if ug else ''))
    print(f"  Länge: {song['durationSec'] or '–'} s · BPM: {song['bpm'] or '–'}")
    print(f"  Capo Sebastian: {'nicht gesetzt' if song['capo'] is None else song['capo']} · Transpose: {song['transpose']}")
    print('Für die App: daten/neue-songs-import.json importieren (fügt nur neue Songs hinzu).')


if __name__ == '__main__':
    main()
