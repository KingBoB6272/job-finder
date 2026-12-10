"""Draws the app icons (a white briefcase on blue) with no extra libraries."""
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BLUE, WHITE = (29, 78, 216), (255, 255, 255)


def draw(n):
    def inside(x, y):
        u, v = x / n, y / n
        body = 0.20 <= u <= 0.80 and 0.36 <= v <= 0.76
        handle = 0.38 <= u <= 0.62 and 0.24 <= v <= 0.36 and not (0.44 <= u <= 0.56 and v >= 0.29)
        band = 0.20 <= u <= 0.80 and 0.52 <= v <= 0.55
        clasp = 0.46 <= u <= 0.54 and 0.50 <= v <= 0.58
        return (body and not band) or handle or clasp
    rows = bytearray()
    for y in range(n):
        rows.append(0)
        for x in range(n):
            rows.extend(WHITE if inside(x, y) else BLUE)
    return rows


def png(n, path):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 2, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(bytes(draw(n)), 9)) + chunk(b"IEND", b"")
    path.write_bytes(data)


for size, dest in [(192, "docs/icon-192.png"), (512, "docs/icon-512.png"), (180, "docs/apple-touch-icon.png"),
                   (128, "extension/icon128.png"), (48, "extension/icon48.png")]:
    p = ROOT / dest
    p.parent.mkdir(parents=True, exist_ok=True)
    png(size, p)
    print("made", dest)
