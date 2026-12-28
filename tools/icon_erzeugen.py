"""App icon from the band logo (daten/logo.svg), using macOS tools only.

    python3 tools/icon_erzeugen.py

Puts the whole logo centred on a white square, renders it with Quick Look
(qlmanage) and scales it with sips to the sizes the app needs:
  app/icons/apple-touch-icon.png (180), icon-192.png, icon-512.png
"""
import os
import re
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO = os.path.join(ROOT, 'daten', 'logo.svg')
OUT = os.path.join(ROOT, 'app', 'icons')
SIZES = {'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512}
SQUARE = 420   # logo is 375 x 285; the margin keeps the frame clear of the rounded corners


def main():
    svg = open(LOGO, encoding='utf-8').read()
    start = svg.index('<svg')
    end = svg.index('>', start)
    w, h = [float(x) for x in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups()]
    head = re.sub(r'\s(width|height)="[^"]*"', '', svg[start:end])
    inner = f'{head} x="{(SQUARE - w) / 2}" y="{(SQUARE - h) / 2}" width="{w}" height="{h}"{svg[end:]}'
    square = ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
              f'width="1024" height="1024" viewBox="0 0 {SQUARE} {SQUARE}">'
              f'<rect width="{SQUARE}" height="{SQUARE}" fill="#ffffff"/>{inner}</svg>')
    tmp = tempfile.mkdtemp()
    try:
        path = os.path.join(tmp, 'icon.svg')
        open(path, 'w', encoding='utf-8').write(square)
        subprocess.run(['qlmanage', '-t', '-s', '1024', '-o', tmp, path], check=True, capture_output=True)
        big = path + '.png'
        # via JPEG to drop the alpha channel: iOS wants opaque icons
        flat = os.path.join(tmp, 'flat.jpg')
        subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '100', big, '-o', flat],
                       check=True, capture_output=True)
        for name, size in SIZES.items():
            target = os.path.join(OUT, name)
            subprocess.run(['sips', '-s', 'format', 'png', '-z', str(size), str(size), flat, '-o', target],
                           check=True, capture_output=True)
            print('Geschrieben:', os.path.relpath(target, ROOT))
    finally:
        shutil.rmtree(tmp)


if __name__ == '__main__':
    main()
