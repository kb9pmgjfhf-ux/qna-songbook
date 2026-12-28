"""Build daten/bibliothek.json from the QNA Excel list and the downloaded UG sheets.

Run from the project folder:
    python3 tools/excel_zu_bibliothek.py

Optional: python3 tools/excel_zu_bibliothek.py "<Excel-Datei>"
Uses only the Python standard library (no extra installs).
"""
import glob
import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHEETS_DIR = os.path.join(ROOT, 'ug-sheets')
OUT_DIR = os.path.join(ROOT, 'daten')
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}

# Excel uses the short names; the app shows the real names.
NAMES = [('Seb', 'Sebastian'), ('Mo', 'Moritz')]


def read_xlsx(path):
    """Return {sheet name: [ {header: value} ]} using only the standard library."""
    z = zipfile.ZipFile(path)
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS):
            shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    targets = {r.get('Id'): r.get('Target') for r in rels}
    result = {}
    for sheet in wb.find('m:sheets', NS):
        target = targets[sheet.get('{%s}id' % NS['r'])].lstrip('/')
        if not target.startswith('xl/'):
            target = 'xl/' + target
        rows = []
        for row in ET.fromstring(z.read(target)).iter('{%s}row' % NS['m']):
            cells = {}
            for c in row.findall('m:c', NS):
                col = re.match(r'[A-Z]+', c.get('r')).group()
                v = c.find('m:v', NS)
                if c.get('t') == 's' and v is not None:
                    val = shared[int(v.text)]
                elif c.get('t') == 'inlineStr':
                    val = ''.join(x.text or '' for x in c.iter('{%s}t' % NS['m']))
                else:
                    val = v.text if v is not None else None
                if val not in (None, ''):
                    cells[col] = val.strip()
            rows.append(cells)
        if not rows:
            result[sheet.get('name')] = []
            continue
        header = rows[0]
        result[sheet.get('name')] = [
            {header[col]: val for col, val in r.items() if col in header}
            for r in rows[1:] if r
        ]
    return result


def real_names(text):
    if not text:
        return None
    for short, full in NAMES:
        text = re.sub(r'\b%s\b' % short, full, text)
    return text


def to_int(text):
    if text in (None, ''):
        return None
    try:
        return int(float(text))
    except ValueError:
        return None


def split_list(text):
    return [p.strip() for p in re.split(r'[,/]', text or '') if p.strip()]


def main():
    if len(sys.argv) > 1:
        excel = sys.argv[1]
    else:
        files = sorted(glob.glob(os.path.join(ROOT, '*.xlsx')), key=os.path.getmtime)
        if not files:
            sys.exit('Keine Excel-Datei im Projektordner gefunden.')
        excel = files[-1]
    print('Excel:', os.path.basename(excel))
    book = read_xlsx(excel)

    songs, warnings = [], []
    for r in book['Songs']:
        sid = r.get('ID')
        if not sid:
            continue
        capo = to_int(r.get('Capo'))
        capo_check = r.get('Capo-Hinweis')
        if capo_check and 'Capo - 1' in capo_check:
            capo = None  # "Capo -1" is not a real fret: leave it open until checked
        remark = r.get('Bemerkung')
        mo_capo = None
        m = re.search(r'Mo capo (\d+)', remark or '', re.I)
        if m:
            mo_capo = int(m.group(1))
        # Text next to the links (e.g. "| Sax!") belongs to the remark
        link_text = ' '.join(w for w in (r.get('Weitere Links') or '').split()
                             if not w.startswith('http') and w != '|')
        if link_text:
            remark = f'{remark} · {link_text}' if remark else link_text
        length = r.get('Länge (Radioversion)')
        song = {
            'id': sid,
            'title': r.get('Titel'),
            'artist': r.get('Interpret'),
            'status': r.get('Status') or None,
            'capo': capo,                      # Sebastian's capo; None = not set yet
            'transpose': to_int(r.get('Transpose')) or 0,
            'capoCheck': capo_check,           # unclear original entry, show in the app
            'moritzGuitarCapo': mo_capo,       # only when Moritz plays guitar with own capo
            # Moritz plays guitar when the Excel says so in "Gitarre(n)"
            'moritzInstrument': 'gitarre' if re.search(r'\bMo\b|2 Gitarren', r.get('Gitarre(n)') or '') else 'bass',
            'vocals': {'Sebastian (solo)': 'Sebastian', 'Moritz ?': 'Moritz'}.get(real_names(r.get('Gesang')), real_names(r.get('Gesang'))),
            'guitars': real_names(r.get('Gitarre(n)')),
            'features': split_list(r.get('Features')),
            'tempo': r.get('Tempo (Vorschlag)'),
            'language': {'Deutsch (Pfälzisch)': 'Deutsch', 'Deutsch / Englisch': 'Deutsch'}.get(r.get('Sprache (Vorschlag)'), r.get('Sprache (Vorschlag)')),
            'decade': r.get('Jahrzehnt (Vorschlag)'),
            'rehearsal': {'Bei gelegenheit': 'Mittel', 'Bei Gelegenheit': 'Mittel'}.get(r.get('Probebedarf (Stand Hochzeit Hagens)'), r.get('Probebedarf (Stand Hochzeit Hagens)')),
            'remark': real_names(remark),
            'tabUrl': r.get('Tab-Link'),
            'extraLinks': [w for w in (r.get('Weitere Links') or '').split() if w.startswith('http')],
            'durationSec': round(float(length) * 86400) if length else None,
            'tags': [],
            'sheet': None,
        }
        path = os.path.join(SHEETS_DIR, sid + '.json')
        if os.path.exists(path):
            ug = json.load(open(path, encoding='utf-8'))
            song['sheet'] = {
                'source': 'ultimate-guitar',
                'format': 'ug',
                'content': ug['content'].replace('\r\n', '\n'),
                'url': ug['link'],
                'type': ug.get('ug_type'),
                'authorCapo': ug.get('ug_capo'),
                'authorTonality': ug.get('ug_tonality'),
                'authorTuning': ug.get('ug_tuning'),
                'fetched': ug.get('fetched'),
            }
        songs.append(song)

    # songs added later with tools/song_hinzufuegen.py
    new_file = os.path.join(OUT_DIR, 'neue-songs.json')
    if os.path.exists(new_file):
        known = {s['id'] for s in songs}
        songs += [s for s in json.load(open(new_file, encoding='utf-8')) if s['id'] not in known]

    # BPM from tools/bpm_abrufen.py, if it has been run
    bpm_file = os.path.join(OUT_DIR, 'bpm.json')
    if os.path.exists(bpm_file):
        bpm = json.load(open(bpm_file, encoding='utf-8'))
        for s in songs:
            b = bpm.get(s['id'])
            if b and b.get('bpm'):
                s['bpm'] = b['bpm']
                s['bpmCheck'] = b.get('check')

    # gaps filled by tools/luecken_ergaenzen.py (only where the Excel/Deezer had nothing)
    gaps_file = os.path.join(OUT_DIR, 'luecken.json')
    if os.path.exists(gaps_file):
        gaps = json.load(open(gaps_file, encoding='utf-8'))
        for s in songs:
            g = gaps.get(s['id']) or {}
            if not s.get('durationSec') and g.get('durationSec'):
                s['durationSec'] = g['durationSec']
                s['durationNote'] = 'Länge der Originalaufnahme'
            if not s.get('bpm') and g.get('bpm'):
                s['bpm'] = g['bpm']
                s['bpmCheck'] = 'gemessen, bitte prüfen'
                s['bpmSource'] = 'acousticbrainz'

    # labels: the list in tools/label_vorschlaege.py
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from label_vorschlaege import LABELS
    for label, ids in LABELS.items():
        for s in songs:
            if s['id'] in ids and label not in s['tags']:
                s['tags'].append(label)

    by_id = {s['id']: s for s in songs}
    gigs = {}
    for r in book.get('Auftritte', []):
        name = r.get('Auftritt')
        if not name:
            continue
        sid = r.get('Song-ID')
        if sid not in by_id:
            warnings.append(f'Auftritt {name}: unbekannte Song-ID {sid}')
            continue
        gigs.setdefault(name, []).append((to_int(r.get('Pos.')) or 0, sid))
    setlists = []
    for i, (name, items) in enumerate(gigs.items(), 1):
        items.sort()
        setlists.append({
            'id': 'L%03d' % i,
            'name': name,
            'date': None,
            'sets': [{'name': 'Set 1', 'songIds': [sid for _, sid in items]}],
        })

    # Time of this build as the change time: in a merge on the iPad the Excel version
    # wins over older changes on the device, newer changes there stay.
    stamp = time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime()) + 'Z'
    for s in songs:
        s.setdefault('editedAt', stamp)
    for l in setlists:
        l.setdefault('editedAt', stamp)

    library = {
        'format': 'qna-bibliothek',
        'version': 1,
        'exported': time.strftime('%Y-%m-%dT%H:%M:%S'),
        'source': os.path.basename(excel),
        'songs': songs,
        'setlists': setlists,
    }
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, 'bibliothek.json')
    json.dump(library, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    print(f"Songs: {len(songs)}, davon mit Sheet: {sum(1 for s in songs if s['sheet'])}")
    print(f"Capo nicht hinterlegt: {sum(1 for s in songs if s['capo'] is None)}, "
          f"Capo unsicher: {sum(1 for s in songs if s['capoCheck'])}")
    print(f'Setlists: {len(setlists)}')
    for w in warnings:
        print('WARNUNG:', w)
    print('Geschrieben:', os.path.relpath(out, ROOT), f'({os.path.getsize(out) // 1024} KB)')


if __name__ == '__main__':
    main()
