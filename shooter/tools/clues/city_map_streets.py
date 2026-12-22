"""
Street names on Hart's city map (2026-12-22, the user: Linden Avenue looks like a downtown street in the game, so on the
map it goes by Downtown; the winding avenue in the suburb, Ashgrove Heights, gets a name of its own for a later chapter).

  python city_map_streets.py <the original city_map.webp or city_map_clean.webp> <out.webp>

Run it on the ORIGINAL drawing (git: b8c8b8e:shooter/public/clues/city_map.webp), not on its own output.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = 'C:/Windows/Fonts/palab.ttf'
INK = np.array([33, 24, 17], float)
SS = 8  # letters are drawn this many times bigger, then brought down
rng = np.random.default_rng(7)

im = Image.open(sys.argv[1]).convert('RGB')
a = np.asarray(im, float).copy()
H, W, _ = a.shape
# The paper's own grain, from the blank margin under the title.
grain = a[158:238, 1400:1510]
grain = grain - np.asarray(Image.fromarray(grain.astype('uint8')).filter(ImageFilter.GaussianBlur(9)), float)


def paper(h, w):
    """Grain for a patch of h by w."""
    y = rng.integers(0, 80 - h)
    row = np.concatenate([grain[y:y + h], grain[y:y + h, ::-1]] * 2, axis=1)  # mirrored on, so it has no seam
    return row[:, :w]


def text(curve, label, cap, gap):
    """Letters along a curve [(x, y)...] (their middle line), centred on it; `cap` px high, `gap` px apart."""
    size = cap / 0.70 * SS
    font = ImageFont.truetype(FONT, int(size))
    pts = np.array(curve, float)
    xs = np.linspace(pts[0, 0], pts[-1, 0], 400)
    k = np.polyfit(pts[:, 0], pts[:, 1], min(3, len(pts) - 1))
    ys = np.polyval(k, xs)
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(xs), np.diff(ys)))])
    widths = [font.getlength(c) * 0.96 / SS for c in label]
    at = (s[-1] - sum(widths) - gap * (len(label) - 1)) / 2
    layer = Image.new('L', (W * 2, 400 * 2), 0)  # (twice the map's size, for smooth turning)
    for c, w in zip(label, widths):
        mid = at + w / 2
        x, y = np.interp(mid, s, xs), np.interp(mid, s, ys)
        slope = np.degrees(np.arctan(np.polyval(np.polyder(k), x)))
        n = int(size * 2)
        g = Image.new('L', (n, n), 0)
        ImageDraw.Draw(g).text((n / 2, n / 2 + cap * SS / 2), c, font=font, fill=255, anchor='ms', stroke_width=3, stroke_fill=255)
        g = g.resize((int(n * 0.96 / SS * 2), int(n / SS * 2)), Image.LANCZOS).rotate(-slope, Image.BICUBIC)
        box = (round(x * 2 - g.width / 2), round(y * 2 - g.height / 2))
        layer.paste(Image.composite(Image.new('L', g.size, 255), layer.crop((*box, box[0] + g.width, box[1] + g.height)), g), box)
        at += w + gap
    m = np.asarray(layer.resize((W, 400), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.35)), float) / 255
    m = np.clip(m * 1.05, 0, 1)[..., None] * 0.96
    a[:400] = a[:400] * (1 - m) + INK * m


# ------------------------------------------------ the suburb's avenue: LINDEN AVE. comes off
curve = [(1020, 261.7), (1046.7, 275.8), (1080, 284.2), (1113.3, 289.2), (1146.7, 295.3), (1171.7, 305)]
k = np.polyfit([p[0] for p in curve], [p[1] for p in curve], 3)
yy, xx = np.mgrid[0:400, 0:W]
band = (np.abs(yy - np.polyval(k, xx)) < 9.2) & (xx > 1034) & (xx < 1162)
lum = a[:400].mean(axis=2)
dark = band & (lum < 172)
dark = np.asarray(Image.fromarray((dark * 255).astype('uint8')).filter(ImageFilter.MaxFilter(5)), bool) & band
good = (band & ~dark).astype(float)


def blur(v, r):
    """A Gaussian blur, down then across."""
    g = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2)
    g /= g.sum()
    return np.apply_along_axis(np.convolve, 1, np.apply_along_axis(np.convolve, 0, v, g, 'same'), g, 'same')


den = blur(good, 5) + 1e-6
fill = np.stack([blur(a[:400, :, c] * good, 5) / den for c in range(3)], axis=2)
for y, x in zip(*np.nonzero(dark)):
    a[y, x] = fill[y, x] + grain[y % 80, x % 110]
text(curve, 'ALDER AVE.', 11.6, 1.7)

# ------------------------------------------------ Linden Avenue, by Downtown: a wide street north of the elevated line
X0, X1, Y0, Y1 = 922, 1090, 360, 381
CROSS = [(921, 924), (963, 967), (1017, 1022), (1049, 1053), (1089, 1092)]  # side streets off its north kerb
CROSS_S = [(921, 924), (955, 959), (979, 984), (1018, 1024), (1088, 1092)]  # ... and its south
street = np.median(a[384:396, 400:455].reshape(-1, 3), axis=0)  # Garnet Street's own colour
crease = a[366:369, X0:X1].mean(axis=(0, 2))
crease = crease / np.median(crease)
fold = np.ones(X1 - X0)
fold[980 - X0:996 - X0] = np.clip(np.convolve(crease, np.ones(2) / 2, 'same')[980 - X0:996 - X0], 0.8, 1.12)
patch = street + paper(Y1 - Y0, X1 - X0) + 3 * np.sin(np.linspace(0, 9, X1 - X0))[None, :, None]
a[Y0:Y1, X0:X1] = patch * fold[None, :, None]
line = np.array([92, 66, 44], float)


def kerb(y, gaps):
    for x in range(X0, X1):
        if any(g0 <= x <= g1 for g0, g1 in gaps):
            continue
        for d, w in ((0, 0.85), (1, 0.35), (-1, 0.25)):
            w *= 0.85 + 0.15 * np.sin(x * 0.7)
            a[y + d, x] = a[y + d, x] * (1 - w) + line * w


kerb(Y0, CROSS)
kerb(Y1, CROSS_S)
text([(X0 + 12, 370.7), (1052, 370.7)], 'LINDEN AVE.', 11.6, 1.7)

Image.fromarray(np.clip(a, 0, 255).astype('uint8')).save(sys.argv[2], quality=92, method=6)
