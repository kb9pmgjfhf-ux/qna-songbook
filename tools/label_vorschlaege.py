"""Suggested starting labels for the existing songs.

    python3 tools/label_vorschlaege.py

Writes
  daten/Label-Vorschlaege.md     – list to review (by label)
  daten/label-ergaenzung.json    – file to import in the app; it only ADDS labels,
                                   labels you already set in the app stay.
Edit the lists below (song ids) and run again to change the suggestion.

Basis: the songs themselves (mood, lyrics, how well known), your setlists
(wedding vs. pub gigs) and the tempo from the Excel. Tempo and language are
separate fields with their own filters, so there are no labels for those.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, 'daten', 'bibliothek.json')

LABELS = {
    # calm, romantic, lyrics fit a ceremony
    'Trauung': [
        'S024', 'S035', 'S083', 'S088', 'S106', 'S123', 'S138', 'S156', 'S167', 'S169',
        'S186', 'S201', 'S205', 'S224', 'S234', 'S235',
    ],
    # relaxed, positive, good as background while people talk
    'Sektempfang': [
        'S005', 'S013', 'S014', 'S016', 'S017', 'S019', 'S022', 'S039', 'S040', 'S041',
        'S050', 'S052', 'S057', 'S073', 'S084', 'S088', 'S095', 'S096', 'S097', 'S101',
        'S106', 'S113', 'S120', 'S122', 'S137', 'S150', 'S153', 'S154', 'S163', 'S181',
        'S186', 'S191', 'S192', 'S204', 'S214', 'S219', 'S223', 'S225', 'S226', 'S229',
        'S230', 'S231', 'S235', 'S236', 'S237',
    ],
    # slow dance for the couple
    'Erster Tanz': [
        'S024', 'S035', 'S083', 'S106', 'S138', 'S156', 'S167', 'S186', 'S201', 'S224',
        'S226', 'S234', 'S235',
    ],
    # dance floor
    'Party': [
        'S001', 'S002', 'S007', 'S008', 'S009', 'S010', 'S011', 'S020', 'S021', 'S028',
        'S029', 'S031', 'S037', 'S038', 'S042', 'S043', 'S053', 'S058', 'S060', 'S061',
        'S064', 'S070', 'S072', 'S078', 'S080', 'S081', 'S082', 'S086', 'S089', 'S090',
        'S091', 'S094', 'S103', 'S108', 'S109', 'S118', 'S128', 'S145', 'S152', 'S162',
        'S168', 'S175', 'S176', 'S182', 'S183', 'S185', 'S188', 'S194', 'S195', 'S196',
        'S199', 'S200', 'S216', 'S220',
    ],
    # everybody knows the chorus
    'Mitsingen': [
        'S001', 'S002', 'S008', 'S014', 'S020', 'S029', 'S031', 'S038', 'S041', 'S050',
        'S058', 'S063', 'S070', 'S080', 'S081', 'S082', 'S083', 'S086', 'S090', 'S091',
        'S094', 'S095', 'S101', 'S103', 'S106', 'S107', 'S118', 'S124', 'S126', 'S128',
        'S142', 'S143', 'S145', 'S152', 'S157', 'S163', 'S176', 'S183', 'S194', 'S199',
        'S216',
    ],
    # rougher, punk/rock, or so far only played in pubs
    'Kneipe': [
        'S010', 'S012', 'S028', 'S030', 'S036', 'S043', 'S044', 'S062', 'S063', 'S065',
        'S078', 'S092', 'S102', 'S108', 'S134', 'S145', 'S155', 'S166', 'S170', 'S174',
        'S175', 'S178', 'S187', 'S197', 'S210', 'S211', 'S232',
    ],
    # lyrics about breakup, cheating, death, drugs or explicit: check before a wedding
    'Heikler Text': [
        'S027', 'S032', 'S036', 'S055', 'S056', 'S065', 'S085', 'S110', 'S112', 'S114',
        'S117', 'S124', 'S126', 'S134', 'S136', 'S143', 'S144', 'S147', 'S158', 'S161',
        'S166', 'S172', 'S206', 'S209',
    ],
}


def main():
    songs = {s['id']: s for s in json.load(open(LIB, encoding='utf-8'))['songs']}
    tags = {}
    for label, ids in LABELS.items():
        for i in ids:
            assert i in songs, f'{i} unbekannt'
            tags.setdefault(i, []).append(label)

    patch = {
        'format': 'qna-ergaenzung',
        'version': 1,
        'fields': ['tags'],
        'mode': 'add',
        'songs': [{'id': i, 'tags': t} for i, t in sorted(tags.items())],
    }
    json.dump(patch, open(os.path.join(ROOT, 'daten', 'label-ergaenzung.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)

    lines = ['# Label-Vorschläge zum Prüfen', '',
             f'{len(tags)} von {len(songs)} Songs haben mindestens ein Label. '
             'Tempo und Sprache sind eigene Filter und deshalb keine Labels.', '']
    for label, ids in LABELS.items():
        lines += [f'## {label} ({len(ids)})', '']
        for i in sorted(ids, key=lambda x: (songs[x]['artist'].lower(), songs[x]['title'].lower())):
            s = songs[i]
            lines.append(f"- {s['artist']} – {s['title']}  ·  {s.get('tempo') or '–'}  ·  {i}")
        lines.append('')
    without = sorted((s for i, s in songs.items() if i not in tags), key=lambda s: s['artist'].lower())
    lines += [f'## Ohne Label ({len(without)})', '']
    lines += [f"- {s['artist']} – {s['title']}  ·  {s.get('tempo') or '–'}  ·  {s['id']}" for s in without]
    open(os.path.join(ROOT, 'daten', 'Label-Vorschlaege.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print(f'{len(tags)} Songs mit Labels. Geschrieben: daten/Label-Vorschlaege.md, daten/label-ergaenzung.json')


if __name__ == '__main__':
    main()
