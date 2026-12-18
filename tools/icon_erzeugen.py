"""Draws the app icon (setlist bars + note) as PNG files, standard library only.

    python3 tools/icon_erzeugen.py
"""
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'app', 'icons')
BG = (20, 22, 26)
FG = (242, 181, 68)


def rrect(x, y, x0, y0, x1, y1, r):
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def inside(x, y):
    """Shapes on a 512 x 512 canvas."""
    if rrect(x, y, 104, 140, 380, 186, 23):   # bar 1
        return True
    if rrect(x, y, 104, 226, 330, 272, 23):   # bar 2
        return True
    if rrect(x, y, 104, 312, 260, 358, 23):   # bar 3
        return True
    if (x - 352) ** 2 + (y - 372) ** 2 <= 50 ** 2:   # note head
        return True
    if 386 <= x <= 404 and 200 <= y <= 372:          # stem
        return True
    return rrect(x, y, 386, 200, 452, 232, 14) and y <= 232  # flag


def draw(size, ss=3):
    rows = []
    scale = 512 / size
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            hits = 0
            for sy in range(ss):
                for sx in range(ss):
                    if inside((px + (sx + .5) / ss) * scale, (py + (sy + .5) / ss) * scale):
                        hits += 1
            a = hits / (ss * ss)
            row += bytes(round(BG[i] + (FG[i] - BG[i]) * a) for i in range(3))
        rows.append(bytes(row))
    raw = b''.join(rows)

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9))
            + chunk(b'IEND', b''))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, size in (('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180)):
        open(os.path.join(OUT, name), 'wb').write(draw(size))
        print('geschrieben:', name)
