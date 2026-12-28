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
    'Trauung': [
        'S024', 'S035', 'S048', 'S083', 'S088', 'S106', 'S123', 'S138', 'S156', 'S167',
        'S169', 'S186', 'S201', 'S205', 'S224', 'S234', 'S235',
    ],
    'Sektempfang': [
        'S005', 'S006', 'S013', 'S014', 'S016', 'S017', 'S019', 'S022', 'S033', 'S034',
        'S039', 'S040', 'S041', 'S050', 'S052', 'S057', 'S073', 'S074', 'S084', 'S088',
        'S093', 'S095', 'S096', 'S097', 'S098', 'S101', 'S105', 'S106', 'S113', 'S119',
        'S120', 'S121', 'S122', 'S137', 'S139', 'S146', 'S150', 'S153', 'S154', 'S159',
        'S163', 'S164', 'S180', 'S181', 'S186', 'S191', 'S192', 'S204', 'S207', 'S212',
        'S214', 'S219', 'S221', 'S223', 'S225', 'S226', 'S229', 'S230', 'S231', 'S233',
        'S235', 'S236', 'S237',
    ],
    'Erster Tanz': [
        'S024', 'S035', 'S083', 'S106', 'S138', 'S156', 'S167', 'S186', 'S201', 'S224',
        'S226', 'S234', 'S235',
    ],
    'Party': [
        'S001', 'S002', 'S004', 'S007', 'S008', 'S009', 'S010', 'S011', 'S015', 'S020',
        'S021', 'S026', 'S028', 'S029', 'S031', 'S032', 'S037', 'S038', 'S042', 'S043',
        'S046', 'S047', 'S051', 'S053', 'S058', 'S059', 'S060', 'S061', 'S064', 'S066',
        'S067', 'S068', 'S070', 'S072', 'S074', 'S077', 'S078', 'S080', 'S081', 'S082',
        'S086', 'S087', 'S089', 'S090', 'S091', 'S093', 'S094', 'S103', 'S104', 'S108',
        'S109', 'S116', 'S118', 'S121', 'S125', 'S127', 'S128', 'S129', 'S130', 'S145',
        'S146', 'S148', 'S151', 'S152', 'S159', 'S162', 'S168', 'S173', 'S175', 'S176',
        'S179', 'S182', 'S183', 'S185', 'S188', 'S189', 'S194', 'S195', 'S196', 'S198',
        'S199', 'S200', 'S202', 'S215', 'S216', 'S217', 'S220', 'S222',
    ],
    'Mitsingen': [
        'S001', 'S002', 'S008', 'S014', 'S015', 'S020', 'S023', 'S029', 'S031', 'S032',
        'S034', 'S038', 'S041', 'S045', 'S050', 'S051', 'S056', 'S058', 'S063', 'S066',
        'S069', 'S070', 'S075', 'S080', 'S081', 'S082', 'S083', 'S086', 'S090', 'S091',
        'S094', 'S095', 'S098', 'S099', 'S100', 'S101', 'S103', 'S104', 'S106', 'S107',
        'S114', 'S118', 'S124', 'S126', 'S127', 'S128', 'S142', 'S143', 'S145', 'S148',
        'S152', 'S157', 'S163', 'S173', 'S176', 'S177', 'S179', 'S183', 'S184', 'S193',
        'S194', 'S198', 'S199', 'S208', 'S216',
    ],
    'Kneipe': [
        'S003', 'S004', 'S010', 'S012', 'S026', 'S028', 'S030', 'S036', 'S043', 'S044',
        'S046', 'S054', 'S055', 'S056', 'S062', 'S063', 'S065', 'S068', 'S071', 'S075',
        'S077', 'S078', 'S087', 'S092', 'S102', 'S108', 'S116', 'S125', 'S129', 'S130',
        'S132', 'S134', 'S135', 'S140', 'S145', 'S151', 'S155', 'S166', 'S170', 'S171',
        'S172', 'S173', 'S174', 'S175', 'S177', 'S178', 'S180', 'S184', 'S187', 'S190',
        'S193', 'S197', 'S202', 'S203', 'S206', 'S208', 'S210', 'S211', 'S212', 'S215',
        'S217', 'S222', 'S232',
    ],
    # reviewed by Moritz on 28.12.2026: lyrics that do not fit a wedding
    'Heikler Text': [
        'S131', 'S134', 'S141', 'S143', 'S144', 'S147', 'S161', 'S166',
    ],
    # added 28.12.2026: calm background music during dinner
    'Dinner': [
        'S018', 'S025', 'S027', 'S033', 'S048', 'S049', 'S076', 'S105', 'S110', 'S111',
        'S115', 'S117', 'S119', 'S133', 'S136', 'S139', 'S160', 'S164', 'S207', 'S209',
        'S213', 'S218', 'S221', 'S227',
    ],
    # added 28.12.2026: melancholic or rocky songs for late hours
    'Später Abend': [
        'S003', 'S018', 'S023', 'S045', 'S055', 'S069', 'S071', 'S079', 'S085', 'S100',
        'S111', 'S112', 'S114', 'S132', 'S135', 'S136', 'S149', 'S158', 'S165', 'S171',
        'S206', 'S209', 'S218', 'S227', 'S228',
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
