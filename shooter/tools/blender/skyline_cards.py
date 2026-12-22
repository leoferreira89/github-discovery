"""
The far city's cards (spec 0056 A6): original 1930s-40s New York buildings, modelled here from boxes, prisms and window
panes, each rendered from one side at a slant (two faces show, so no card looks flat) into a slot of one 2048 x 2048 atlas.

  R  how light the wall is (its material under an overcast with one soft side light, the setbacks' own shade in it)
  G  windows lit all night (and the floodlit crowns, clocks)
  B  windows that come and go
  A  the building's outline

Two passes a building (Cycles on the CPU: no GPU lock needed), at twice the size, brought down by pack().
map/whitlock/whitlock-far-city.ts has the same slots (SLOTS below = its TOWER, MID, STRIP and BRIDGE); keep the two in step.

  blender -b -P tools/blender/skyline_cards.py -- out_dir [name ...]     the renders (all, or the named ones)
  python tools/blender/skyline_cards.py pack out_dir                      the atlas: PNG, then KTX2 (toktx, UASTC)
"""
import math
import os
import random
import sys

# name: (x, y, w, h) in the atlas (pixels, from the top left), metres tall the slot stands for
SLOTS = {}
for i in range(16):
    SLOTS[f't{i}'] = (256 * (i % 8), 512 * (i // 8), 256, 512, (200, 170, 185, 160, 150, 144, 175, 130, 150, 138, 165, 140, 124, 155, 114, 134)[i])
for i in range(16):
    SLOTS[f'm{i}'] = (256 * (i % 8), 1024 + 256 * (i // 8), 256, 256, (58, 60, 70, 64, 48, 72, 52, 62, 58, 76, 50, 56, 64, 54, 46, 46)[i])
SLOTS['bridge'] = (0, 1536, 1024, 256, 160)
SLOTS['bridge2'] = (1024, 1536, 1024, 256, 160)
for i in range(4):
    SLOTS[f's{i}'] = (1024 * (i % 2), 1792 + 128 * (i // 2), 1024, 128, 34)
PAD = 3


def pack(out):
    import subprocess
    from PIL import Image
    atlas = Image.new('RGBA', (2048, 2048), (0, 0, 0, 0))
    for name, (x, y, w, h, _) in SLOTS.items():
        a = Image.open(f'{out}/{name}_a.png').convert('RGBA').resize((w, h), Image.BOX)
        b = Image.open(f'{out}/{name}_b.png').convert('RGBA').resize((w, h), Image.BOX)
        r = a.getchannel('R')
        # The panes' pass has a black ground: its red and green are the two masks as they are.
        atlas.paste(Image.merge('RGBA', (r, b.getchannel('R'), b.getchannel('G'), a.getchannel('A'))), (x, y))
    png = f'{out}/whitlock_far_city.png'
    atlas.save(png)
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
    dst = os.path.join(root, 'public/textures/baked/whitlock_far_city.ktx2')
    subprocess.check_call(['C:/Program Files/KTX-Software/bin/toktx.exe', '--t2', '--genmipmap', '--assign_oetf', 'linear', '--assign_primaries', 'none',
                           '--encode', 'uastc', '--uastc_quality', '2', '--uastc_rdo_l', '1.5', '--zcmp', '19', '--lower_left_maps_to_s0t0', dst, png])
    print(dst, os.path.getsize(dst) // 1024, 'KB')


if 'pack' in sys.argv:
    pack(sys.argv[sys.argv.index('pack') + 1])
    sys.exit(0)

import bpy  # noqa: E402

BRICK, STONE, DARK, GLASS, LIT, COMES, FLOOD, CLOCK = range(8)


class B:
    """One building: quads by material."""

    def __init__(self, seed):
        self.v, self.f, self.m = [], [], []
        self.r = random.Random(seed)
        self.lit = 0.34

    def quad(self, a, b, c, d, m):
        i = len(self.v)
        self.v += [a, b, c, d]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.m.append(m)

    def box(self, x, y, z0, w, d, h, m=BRICK):
        x0, x1, y0, y1, z1 = x - w / 2, x + w / 2, y - d / 2, y + d / 2, z0 + h
        self.quad((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), m)
        self.quad((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1), m)
        self.quad((x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1), m)
        self.quad((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), m)
        self.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), DARK if m != FLOOD else FLOOD)

    def prism(self, x, y, z0, r0, r1, h, n=12, m=BRICK, turn=0.0):
        for k in range(n):
            a, b = 2 * math.pi * k / n + turn, 2 * math.pi * (k + 1) / n + turn
            p = lambda t, r, z: (x + math.cos(t) * r, y + math.sin(t) * r, z)
            self.quad(p(a, r0, z0), p(b, r0, z0), p(b, r1, z0 + h), p(a, r1, z0 + h), m)
            self.quad(p(a, r1, z0 + h), p(b, r1, z0 + h), (x, y, z0 + h), (x, y, z0 + h), DARK)

    def pane(self, face, x, y, w, d, u, z, ww, wh, m):
        e = 0.12
        if face == 0:  # the front (-y)
            yy = y - d / 2 - e
            self.quad((x + u - ww / 2, yy, z), (x + u + ww / 2, yy, z), (x + u + ww / 2, yy, z + wh), (x + u - ww / 2, yy, z + wh), m)
        else:  # the sides (+x and -x: whichever the camera sees)
            for s in (1, -1):
                xx = x + s * (w / 2 + e)
                self.quad((xx, y + u - ww / 2, z), (xx, y + u + ww / 2, z), (xx, y + u + ww / 2, z + wh), (xx, y + u - ww / 2, z + wh), m)

    def block(self, x, y, z0, w, d, h, m=BRICK, pitch=3.7, floor=3.9, ww=1.75, wh=2.25, piers=0.0, lit=None, first=1.0, cornice=0.0, dark_floors=0.12):
        """A box with its windows: some floors nearly all dark, some offices lit along (the cleaners), the rest by chance."""
        self.box(x, y, z0, w, d, h, m)
        lit = self.lit if lit is None else lit
        r = self.r
        nf = int((h - first - 1.2) / floor)
        for i in range(nf):
            z = z0 + first + i * floor + (floor - wh) * 0.4
            k = 0.05 if r.random() < dark_floors else (0.8 if r.random() < 0.05 else lit * (0.6 + 0.8 * r.random()))
            for face, run in ((0, w), (1, d)):
                n = max(1, int((run - 1.2) / pitch))
                for j in range(n):
                    u = (j - (n - 1) / 2) * pitch
                    q = r.random()
                    kind = GLASS if q > k else (COMES if r.random() < 0.3 else LIT)
                    self.pane(face, x, y, w, d, u, z, ww, wh, kind)
        if piers:
            for face, run in ((0, w), (1, d)):
                n = max(1, int((run - 1.2) / pitch))
                for j in range(n + 1):
                    u = (j - n / 2) * pitch
                    if face == 0:
                        self.box(x + u, y - d / 2 - piers / 2, z0, 0.7, piers, h + 0.8, STONE if m == STONE else m)
                    else:
                        for s in (1, -1):
                            self.box(x + s * (w / 2 + piers / 2), y + u, z0, piers, 0.7, h + 0.8, STONE if m == STONE else m)
        if cornice:
            self.box(x, y, z0 + h - 0.4, w + cornice * 2, d + cornice * 2, 1.0, STONE)
        return z0 + h

    def flood(self, x, y, z0, w, d, h):
        """A lit band (a floodlit setback or a lantern storey), just proud of the wall."""
        self.box(x, y, z0, w + 0.3, d + 0.3, h, FLOOD)

    def tank(self, x, y, z, k=1.0):
        for sx in (-1, 1):
            for sy in (-1, 1):
                self.box(x + sx * 1.3 * k, y + sy * 1.3 * k, z, 0.28, 0.28, 3.2 * k, DARK)
        self.prism(x, y, z + 3.2 * k, 2.1 * k, 2.1 * k, 3.8 * k, 12, BRICK)
        self.prism(x, y, z + 7.0 * k, 2.3 * k, 0.05, 1.7 * k, 12, DARK)

    def roof(self, x, y, z, w, d, tanks=1):
        r = self.r
        self.box(x + (r.random() - 0.5) * w * 0.4, y, z, 4 + r.random() * 3, 4, 3 + r.random() * 1.5, BRICK)
        for _ in range(tanks):
            self.tank(x + (r.random() - 0.5) * w * 0.7, y + (r.random() - 0.5) * d * 0.4, z, 0.9 + r.random() * 0.35)
        for _ in range(2):
            self.box(x + (r.random() - 0.5) * w * 0.85, y + (r.random() - 0.5) * d * 0.6, z, 1.1, 1.1, 2 + r.random() * 2, BRICK)

    def mast(self, x, y, z, h, r=0.9):
        self.prism(x, y, z, r, r * 0.6, h * 0.45, 8, STONE)
        self.prism(x, y, z + h * 0.45, r * 0.45, 0.12, h * 0.55, 6, DARK)


# ---------------------------------------------------------------- the towers (H: the slot's height in metres; width H/2)

def t0(b):  # a tall office tower, five setbacks, a round lantern and its mast
    z = b.block(0, 0, 0, 62, 34, 26, STONE, piers=0.5)
    z = b.block(0, 0, z, 46, 30, 38, STONE, piers=0.5)
    z = b.block(0, 0, z, 34, 26, 52, STONE, piers=0.6)
    z = b.block(0, 0, z, 26, 20, 26, STONE, piers=0.6)
    z = b.block(0, 0, z, 17, 14, 9, STONE)
    b.flood(0, 0, z, 13, 11, 1.2)
    b.prism(0, 0, z, 5.4, 4.6, 12, 12, STONE)
    b.prism(0, 0, z + 12, 4.7, 3.2, 2.4, 12, FLOOD)
    b.mast(0, 0, z + 14, 24, 1.5)


def t1(b):  # a shaft under a steep copper pyramid
    z = b.block(0, 0, 0, 50, 32, 30, STONE, cornice=0.6)
    z = b.block(0, 0, z, 27, 27, 82, BRICK, cornice=0.7)
    b.flood(0, 0, z, 23, 23, 3)
    z = b.block(0, 0, z, 23, 23, 9, STONE, cornice=0.5)
    b.prism(0, 0, z, 15.5, 2.2, 26, 4, DARK, math.pi / 4)
    b.prism(0, 0, z + 26, 2.4, 2.4, 3.4, 8, FLOOD)
    b.prism(0, 0, z + 29.4, 2.4, 0.1, 7, 8, DARK)


def t2(b):  # stepped crown of rounded fins, lit slits between, a needle
    z = b.block(0, 0, 0, 56, 34, 32, BRICK, piers=0.4)
    z = b.block(0, 0, z, 36, 30, 34, BRICK, piers=0.5)
    z = b.block(0, 0, z, 25, 24, 50, STONE, piers=0.6)
    w = 23
    for i in range(5):
        b.box(0, 0, z, w, w, 5.2, STONE)
        for s in range(-2, 3):
            b.quad((s * w * 0.18 - 0.5, -w / 2 - 0.15, z + 0.6), (s * w * 0.18 + 0.5, -w / 2 - 0.15, z + 0.6), (s * w * 0.18 + 0.1, -w / 2 - 0.15, z + 4.6), (s * w * 0.18 - 0.1, -w / 2 - 0.15, z + 4.6), LIT)
            for q in (1, -1):
                b.quad((q * (w / 2 + 0.15), s * w * 0.18 - 0.5, z + 0.6), (q * (w / 2 + 0.15), s * w * 0.18 + 0.5, z + 0.6), (q * (w / 2 + 0.15), s * w * 0.18 + 0.1, z + 4.6), (q * (w / 2 + 0.15), s * w * 0.18 - 0.1, z + 4.6), LIT)
        z += 5.2
        w *= 0.76
    b.prism(0, 0, z, w / 2, 0.1, 30, 8, STONE)


def t3(b):  # a broad slab, thin end on, dead flat on top
    z = b.block(-14, 0, 0, 40, 30, 34, STONE, piers=0.4)
    b.block(16, 0, 0, 30, 30, 26, STONE, piers=0.4)
    z = b.block(-4, 0, 0, 40, 17, 104, STONE, piers=0.7)
    z = b.block(-4, 0, z, 30, 14, 26, STONE, piers=0.7)
    b.block(-4, 0, z, 18, 12, 9, STONE)
    b.mast(-9, 0, z + 9, 11, 0.5)


def t4(b):  # gothic: buttressed corners up to pinnacles, a steep lantern
    z = b.block(0, 0, 0, 44, 32, 36, STONE, piers=0.6, cornice=0.4)
    z = b.block(0, 0, z, 26, 24, 56, STONE, piers=0.9)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box(sx * 12.5, sy * 11.5, z - 20, 3, 3, 27, STONE)
            b.prism(sx * 12.5, sy * 11.5, z + 7, 1.9, 0.05, 9, 4, STONE, math.pi / 4)
    b.flood(0, 0, z, 19, 18, 1.6)
    z = b.block(0, 0, z, 19, 18, 17, STONE, piers=0.7)
    b.prism(0, 0, z, 12, 5, 9, 8, DARK, math.pi / 8)
    b.prism(0, 0, z + 9, 5, 4.6, 6, 8, FLOOD)
    b.prism(0, 0, z + 15, 5, 0.05, 15, 8, DARK)


def t5(b):  # twin-towered apartment house by a park
    z = b.block(0, 0, 0, 62, 26, 62, BRICK, pitch=3.4, cornice=0.7, lit=0.42)
    for s in (-1, 1):
        q = b.block(s * 19, 0, z, 17, 17, 28, BRICK, pitch=3.4, lit=0.4, cornice=0.5)
        b.prism(s * 19, 0, q, 7.2, 6.4, 7, 12, STONE)
        b.prism(s * 19, 0, q + 7, 4.2, 4.0, 5.5, 10, FLOOD)
        b.prism(s * 19, 0, q + 12.5, 4.8, 0.05, 8, 10, DARK)


def t6(b):  # a ziggurat of many small steps
    w, z = 66.0, 0.0
    for i, h in enumerate((24, 16, 15, 14, 14, 14, 13, 12, 9)):
        z = b.block(((-1) ** i) * 1.4, 0, z, w, w * 0.52, h, BRICK if i < 6 else STONE, piers=0.4 if i > 2 else 0)
        w *= 0.83
    b.flood(0, 0, z, w * 0.7, w * 0.5, 2.2)
    b.box(0, 0, z + 2.2, w * 0.6, w * 0.4, 5, STONE)
    b.mast(0, 0, z + 7, 24, 0.9)


def t7(b):  # a residential hotel: a slab with a bulky top and a big iron sign frame (nothing on it)
    z = b.block(0, 0, 0, 34, 24, 88, BRICK, pitch=3.3, lit=0.45, cornice=0.8)
    z = b.block(0, 0, z, 24, 18, 11, BRICK, pitch=3.3)
    for i in range(7):
        b.box(-9 + i * 3, -8, z, 0.35, 0.35, 11, DARK)
    for i in range(4):
        b.box(0, -8, z + 1 + i * 3, 18.4, 0.35, 0.35, DARK)
    b.tank(5, 3, z, 1.2)


def t8(b):  # a domed tower (a newspaper's), its drum lit
    z = b.block(0, 0, 0, 46, 30, 40, STONE, cornice=0.7)
    z = b.block(0, 0, z, 24, 24, 58, STONE, cornice=1.0, piers=0.5)
    b.prism(0, 0, z, 10, 10, 7, 16, FLOOD)
    for k in range(16):
        a = 2 * math.pi * k / 16
        b.box(math.cos(a) * 10.4, math.sin(a) * 10.4, z, 0.9, 0.9, 7.4, STONE)
    z += 7.4
    for i in range(6):
        a0, a1 = math.pi / 2 * i / 6, math.pi / 2 * (i + 1) / 6
        b.prism(0, 0, z + math.sin(a0) * 12, 10.8 * math.cos(a0) + 0.01, 10.8 * math.cos(a1) + 0.01, 12 * (math.sin(a1) - math.sin(a0)), 16, DARK)
    b.prism(0, 0, z + 12, 1.8, 1.8, 4, 8, FLOOD)
    b.prism(0, 0, z + 16, 2, 0.05, 6, 8, DARK)


def t9(b):  # a loft tower: heavy, wedding-cake, tanks on it
    z = b.block(0, 0, 0, 54, 36, 52, BRICK, pitch=4.4, ww=2.9, lit=0.22)
    z = b.block(2, 0, z, 40, 28, 18, BRICK, pitch=4.4, ww=2.9, lit=0.25)
    z = b.block(4, 0, z, 26, 20, 14, BRICK, pitch=4.4, ww=2.9, lit=0.3)
    b.roof(4, 0, z, 26, 18, 2)
    b.tank(-14, -4, z - 14, 1.2)


def t10(b):  # a slim tower with cut corners and a tiara of fins
    z = b.block(0, 0, 0, 40, 30, 28, STONE, piers=0.4)
    z = b.block(0, 0, z, 30, 26, 24, STONE, piers=0.5)
    b.block(0, 0, z, 23, 15, 78, BRICK, piers=0.7)
    z = b.block(0, 0, z, 15, 23, 78, BRICK, piers=0.7)
    b.flood(0, 0, z, 12, 12, 7)
    for i in range(-3, 4):
        b.box(i * 2.6, -7.5, z - 3, 0.9, 1.2, 17 - abs(i) * 2.6, STONE)
        for s in (1, -1):
            b.box(s * 7.8, i * 2.6, z - 3, 1.2, 0.9, 17 - abs(i) * 2.6, STONE)
    b.mast(0, 0, z + 7, 20, 0.7)


def t11(b):  # two office towers of a pair of streets, one behind the other
    b.block(-15, 8, 0, 26, 22, 112, STONE, piers=0.5)
    b.block(-15, 8, 112, 16, 14, 10, STONE)
    z = b.block(12, -6, 0, 32, 26, 74, BRICK, cornice=0.7)
    z = b.block(12, -6, z, 20, 18, 14, BRICK, cornice=0.5)
    b.roof(12, -6, z, 18, 14, 1)


def t12(b):  # a clock tower (an insurance company's)
    z = b.block(0, 0, 0, 48, 30, 38, STONE, cornice=0.8)
    z = b.block(0, 0, z, 19, 19, 38, STONE, cornice=0.7)
    b.box(0, 0, z, 18, 18, 13, STONE)
    for k in range(20):
        a, c = 2 * math.pi * k / 20, 2 * math.pi * (k + 1) / 20
        R = 5.0
        b.quad((0, -9.2, z + 6.5), (math.cos(a) * R, -9.2, z + 6.5 + math.sin(a) * R), (math.cos(c) * R, -9.2, z + 6.5 + math.sin(c) * R), (0, -9.2, z + 6.5), CLOCK)
        for s in (1, -1):
            b.quad((s * 9.2, 0, z + 6.5), (s * 9.2, math.cos(a) * R, z + 6.5 + math.sin(a) * R), (s * 9.2, math.cos(c) * R, z + 6.5 + math.sin(c) * R), (s * 9.2, 0, z + 6.5), CLOCK)
    z += 13
    b.box(0, 0, z, 20.5, 20.5, 1.2, STONE)
    b.prism(0, 0, z + 1.2, 12.4, 4, 13, 4, DARK, math.pi / 4)
    b.prism(0, 0, z + 14.2, 3.2, 3.0, 4, 8, FLOOD)
    b.prism(0, 0, z + 18.2, 3.4, 0.05, 7, 8, DARK)


def t13(b):  # a lone shaft with vertical bands, a drum of beacon rooms on it
    z = b.block(0, 0, 0, 52, 30, 20, STONE)
    z = b.block(0, 0, z, 25, 25, 96, STONE, piers=1.0, pitch=4.2)
    z = b.block(0, 0, z, 19, 19, 11, STONE, piers=0.7)
    b.prism(0, 0, z, 6.5, 6.5, 5, 12, STONE)
    b.prism(0, 0, z + 5, 5, 5, 3, 12, FLOOD)
    b.mast(0, 0, z + 8, 14, 0.9)


def t14(b):  # an old skyscraper: a deep cornice, a mansard with dormers, corner cupolas
    z = b.block(0, 0, 0, 42, 28, 72, STONE, cornice=1.6, first=2)
    b.prism(0, 0, z, 26, 19, 11, 4, DARK, math.pi / 4)
    for i in range(-2, 3):
        b.box(i * 6.4, -14.6 + 1.5, z + 2, 2.4, 2, 4, STONE)
        b.pane(0, i * 6.4, -13.1, 2.4, 2, 0, z + 2.8, 1.4, 2.2, LIT if i % 2 else GLASS)
    for s in (-1, 1):
        b.prism(s * 18.5, -11.5, z, 2.8, 2.8, 8, 10, STONE)
        b.prism(s * 18.5, -11.5, z + 8, 3.1, 0.05, 6, 10, DARK)


def t15(b):  # a stepped apartment tower with corner tanks hidden in a brick belvedere
    z = b.block(0, 0, 0, 48, 28, 58, BRICK, pitch=3.3, lit=0.42)
    z = b.block(-3, 0, z, 36, 24, 18, BRICK, pitch=3.3, lit=0.4)
    z = b.block(-5, 0, z, 25, 20, 14, BRICK, pitch=3.3, lit=0.4)
    b.box(-5, 0, z, 13, 12, 11, BRICK)
    b.flood(-5, 0, z + 11, 11, 10, 1.6)
    b.prism(-5, 0, z + 12.6, 8, 0.05, 8, 4, DARK, math.pi / 4)


# ---------------------------------------------------------------- the lower ones (H x H)

def tenement(b, x, w, d, h, y=0.0, m=BRICK, tanks=1, lit=0.36):
    z = b.block(x, y, 0, w, d, h, m, pitch=2.9, floor=3.3, ww=1.35, wh=1.95, cornice=0.5, lit=lit)
    b.roof(x, y, z, w, d, tanks)


def m0(b):
    tenement(b, -14, 22, 16, 27)
    tenement(b, 9, 23, 16, 34, tanks=2)


def m1(b):
    z = b.block(0, 0, 0, 42, 20, 42, BRICK, pitch=3.3, cornice=0.6)
    b.roof(0, 0, z, 38, 18, 2)


def m2(b):  # a church with its steeple
    b.box(8, 0, 0, 26, 18, 14, STONE)
    for s in range(4):
        b.box(8, 0, 14 + s * 2.2, 26, 18 - s * 4.4, 2.2, DARK)
    for i in range(4):
        b.pane(0, 8, 0, 26, 18, -9 + i * 6, 3, 1.8, 7, LIT if i in (1, 2) else GLASS)
    b.box(-11, 0, 0, 10, 10, 30, STONE)
    b.pane(0, -11, 0, 10, 10, 0, 21, 2.6, 5.5, LIT)
    b.pane(1, -11, 0, 10, 10, 0, 21, 2.6, 5.5, GLASS)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.prism(-11 + sx * 4.4, sy * 4.4, 30, 0.9, 0.05, 5, 4, STONE)
    b.prism(-11, 0, 30, 5.2, 0.05, 30, 8, DARK, math.pi / 8)


def m3(b):  # a setback apartment house
    z = b.block(0, 0, 0, 40, 20, 30, BRICK, pitch=3.3, lit=0.42)
    z = b.block(2, 0, z, 30, 17, 11, BRICK, pitch=3.3, lit=0.42)
    z = b.block(4, 0, z, 18, 14, 8, BRICK, pitch=3.3)
    b.tank(4, 0, z, 1.1)


def m4(b):  # a gas holder in its frame
    b.prism(0, 0, 0, 17, 17, 27, 24, DARK)
    b.prism(0, 0, 27, 17, 2, 3, 24, DARK)
    for k in range(16):
        a = 2 * math.pi * k / 16
        b.box(math.cos(a) * 18.6, math.sin(a) * 18.6, 0, 0.6, 0.6, 40, BRICK)
    for z in (13, 26.5, 39.6):
        for k in range(32):
            a, c = 2 * math.pi * k / 32, 2 * math.pi * (k + 1) / 32
            p = lambda t, q: (math.cos(t) * 18.6, math.sin(t) * 18.6, z + q)
            b.quad(p(a, 0), p(c, 0), p(c, 0.6), p(a, 0.6), BRICK)


def m5(b):  # the power house: four stacks
    b.block(0, 0, 0, 58, 26, 24, BRICK, pitch=6, floor=9, ww=3, wh=6.5, lit=0.5, dark_floors=0)
    b.box(6, 0, 24, 40, 18, 8, BRICK)
    for i in range(4):
        b.prism(-12 + i * 11, 0, 30, 2.7, 1.9, 35, 14, BRICK)
        b.prism(-12 + i * 11, 0, 65, 2.2, 2.2, 1.4, 14, DARK)


def m6(b):  # a warehouse and its two big tanks
    z = b.block(-2, 0, 0, 40, 24, 28, BRICK, pitch=4.6, floor=4.2, ww=2.2, lit=0.14, cornice=0.5)
    b.tank(-12, 0, z, 1.5)
    b.tank(6, 2, z, 1.5)
    b.box(14, 0, z, 6, 6, 6, BRICK)


def m7(b):  # three tenements stepping up the hill
    tenement(b, -17, 15, 16, 24)
    tenement(b, -1, 17, 16, 30, 1)
    b.block(16, 0, 0, 18, 18, 46, BRICK, pitch=3.2, cornice=0.7)
    b.roof(16, 0, 46, 15, 14, 1)


def m8(b):  # a school or a hospital: a long front, a cupola
    z = b.block(0, 0, 0, 48, 18, 26, STONE, pitch=3.4, cornice=0.7, lit=0.5)
    b.prism(0, 0, z, 27, 18, 6, 4, DARK, math.pi / 4)
    b.prism(0, 0, z + 5, 3.4, 3.4, 5, 10, FLOOD)
    b.prism(0, 0, z + 10, 3.8, 0.05, 6, 10, DARK)


def m9(b):  # a brewery: a stepped tower, a stack
    b.block(8, 0, 0, 36, 22, 24, BRICK, pitch=4.4, ww=2.0, lit=0.2, cornice=0.5)
    z = b.block(-8, 0, 0, 18, 18, 42, BRICK, pitch=4.4, ww=2.0, lit=0.2, cornice=0.8)
    b.prism(-8, 0, z, 11, 3, 7, 4, DARK, math.pi / 4)
    b.prism(24, 3, 0, 2.4, 1.5, 62, 14, BRICK)


def m10(b):  # a works with a saw-tooth roof and its stack
    b.block(0, 0, 0, 40, 20, 14, BRICK, pitch=5, floor=6, ww=3.6, wh=3.6, lit=0.6, dark_floors=0)
    for i in range(6):
        x = -17 + i * 6.8
        b.quad((x - 3, -10, 14), (x + 3, -10, 14), (x + 3, -10, 19), (x + 3, -10, 19), BRICK)
        b.quad((x + 3, -10, 14), (x + 3, 10, 14), (x + 3, 10, 19), (x + 3, -10, 19), COMES if i % 3 == 1 else GLASS)
        b.quad((x - 3, -10, 14), (x + 3, -10, 19), (x + 3, 10, 19), (x - 3, 10, 14), DARK)
    b.prism(12, 5, 0, 2.1, 1.3, 42, 14, BRICK)


def m11(b):  # a corner hotel with a mansard
    z = b.block(0, 0, 0, 32, 22, 38, STONE, pitch=3.3, cornice=1.1, lit=0.48)
    b.prism(0, 0, z, 21, 15, 7, 4, DARK, math.pi / 4)
    b.box(6, 0, z + 7, 3, 3, 4, BRICK)


def m12(b):  # lofts, two of them, tanks
    z = b.block(-10, 0, 0, 24, 22, 40, BRICK, pitch=4.2, ww=2.9, lit=0.2, cornice=0.6)
    b.tank(-10, 0, z, 1.3)
    z = b.block(14, 2, 0, 22, 20, 50, STONE, pitch=4.2, ww=2.9, lit=0.25, cornice=0.6)
    b.box(14, 2, z, 7, 7, 5, BRICK)


def m13(b):  # a round-headed temple dome among tenements
    tenement(b, -14, 20, 14, 23, 4)
    b.block(10, 0, 0, 26, 20, 18, STONE, pitch=5.5, floor=12, ww=2.2, wh=8, lit=0.4, dark_floors=0, cornice=0.7)
    b.prism(10, 0, 18, 10, 10, 4, 16, STONE)
    for i in range(6):
        a0, a1 = math.pi / 2 * i / 6, math.pi / 2 * (i + 1) / 6
        b.prism(10, 0, 22 + math.sin(a0) * 11, 10.4 * math.cos(a0) + 0.01, 10.4 * math.cos(a1) + 0.01, 11 * (math.sin(a1) - math.sin(a0)), 16, DARK)
    b.prism(10, 0, 33, 1, 1, 3, 8, FLOOD)


def m14(b):  # an iron water tower, high on its legs
    tenement(b, 10, 20, 14, 18)
    for k in range(6):
        a = 2 * math.pi * k / 6
        b.box(-10 + math.cos(a) * 5, math.sin(a) * 5, 0, 0.5, 0.5, 27, DARK)
    for z in (9, 18):
        b.box(-10, 0, z, 10.6, 10.6, 0.4, DARK)
    b.prism(-10, 0, 25, 1, 6.3, 3, 16, DARK)
    b.prism(-10, 0, 28, 6.3, 6.3, 7, 16, STONE)
    b.prism(-10, 0, 35, 6.6, 0.05, 4, 16, DARK)


def m15(b):  # low walk-ups, a line of them
    for i, h in enumerate((16, 20, 17)):
        tenement(b, -13.5 + i * 13.4, 13, 14, h, tanks=1 if i == 1 else 0)


def bridge(b, lattice=False):
    """The whole of it, its deck's end to end 640 m in a slot 640 x 160: two towers, cables, hangers, the truss."""
    deck, top, tx, r = 42.0, 124.0, 170.0, b.r
    b.box(0, 0, deck - 6, 640, 14, 0.9, DARK)
    b.box(0, 0, deck, 640, 14, 1.3, STONE)
    n = 128
    for i in range(n):
        x = -320 + i * 5
        b.quad((x, -7.2, deck - 5.4), (x + 0.9, -7.2, deck - 5.4), (x + 5, -7.2, deck), (x + 4.1, -7.2, deck), DARK)
    for s in (-1, 1):
        for y in (-7, 7):
            if lattice:
                b.box(s * tx, y, 0, 7, 4, top, STONE)
            else:
                b.box(s * tx - 8, y, 0, 5, 5, top, STONE)
                b.box(s * tx + 8, y, 0, 5, 5, top, STONE)
        w = 21 if not lattice else 7
        for z in ((deck + 24, 3), (deck + 50, 3), (top - 9, 9)) if not lattice else ((deck + 22, 2), (deck + 44, 2), (deck + 66, 2), (top - 2, 4)):
            b.box(s * tx, 0, z[0], w, 18, z[1], STONE)
        if not lattice:
            b.prism(s * tx, 0, top, 8, 3, 7, 4, STONE, math.pi / 4)
        else:
            for sx in (-1, 1):
                b.prism(s * tx + sx * 2.4, -7, top + 2, 1.6, 0.05, 8, 6, STONE)
        b.box(s * tx, 0, 0, 34, 24, 12, STONE)
    prev = None
    for i in range(161):
        x = -320 + i * 4
        z = cable(x, deck, top, tx)
        if prev:
            for y in (-7, 7):
                b.quad((prev[0], y, prev[1] - 0.9), (x, y, z - 0.9), (x, y, z + 0.9), (prev[0], y, prev[1] + 0.9), STONE)
        prev = (x, z)
        if i % 3 == 0 and z > deck + 3:
            b.box(x, -7, deck, 0.4, 0.4, z - deck, DARK)
    for i in range(-5, 6):
        if abs(i) > 3:
            b.box(i * 58, 0, 0, 6, 12, deck - 6, STONE)


def cable(x, deck, top, tx):
    if abs(x) <= tx:
        return deck + 6 + (top - deck - 6) * (x / tx) ** 2
    k = (320 - abs(x)) / (320 - tx)
    return deck + 1 + (top - deck - 1) * k ** 1.25


def strip(b):
    """272 m of roofs end to end: tenements, a taller one now and then, tanks, stacks."""
    r = b.r
    x = -135.5
    while x < 135:
        w = min(9 + r.random() * 13, 135.6 - x)
        if w < 6:
            break
        h = 11 + r.random() * 9 + (7 if r.random() < 0.18 else 0)
        dark = r.random() < 0.15
        z = b.block(x + w / 2, r.random() * 3, 0, w - 0.1, 14, h, STONE if r.random() < 0.2 else BRICK, pitch=2.9, floor=3.3, ww=1.4, wh=1.95, cornice=0.4 if r.random() < 0.7 else 0, lit=0.08 if dark else 0.3 + r.random() * 0.25)
        if r.random() < 0.8:
            b.box(x + w * (0.2 + r.random() * 0.5), 2, z, 3, 3, 2.6, BRICK)
        if r.random() < 0.38 and h < 24:
            b.tank(x + w * (0.3 + r.random() * 0.4), 0, z, 0.75 + r.random() * 0.25)
        for _ in range(3):
            b.box(x + w * r.random(), 0, z, 0.8, 0.8, 1.2 + r.random() * 1.8, BRICK)
        x += w


def scene_for(name, out):
    x, y, w, h, metres = SLOTS[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    seed = sum(ord(c) * 31 ** i for i, c in enumerate(name)) % 99991
    b = B(seed)
    if name[0] == 's':
        strip(b)
    elif name == 'bridge':
        bridge(b)
    elif name == 'bridge2':
        bridge(b, True)
    else:
        globals()[name](b)
    me = bpy.data.meshes.new(name)
    me.from_pydata(b.v, [], b.f)
    mats = []
    # (albedo; what the panes' pass shows: red all night, green comes and goes)
    for alb, em in ((0.34, (0, 0)), (0.6, (0, 0)), (0.13, (0, 0)), (0.05, (0, 0)), (0.3, (1, 0)), (0.3, (0, 1)), (0.6, (0.42, 0)), (0.6, (0.9, 0))):
        m = bpy.data.materials.new('m')
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        o = nt.nodes.new('ShaderNodeOutputMaterial')
        d = nt.nodes.new('ShaderNodeBsdfDiffuse')
        d.inputs['Color'].default_value = (alb, alb, alb, 1)
        e = nt.nodes.new('ShaderNodeEmission')
        e.inputs['Color'].default_value = (em[0], em[1], 0, 1)
        nt.links.new(d.outputs[0], o.inputs[0])
        me.materials.append(m)
        mats.append((nt, o, d, e))
    me.polygons.foreach_set('material_index', b.m)
    ob = bpy.data.objects.new(name, me)
    sc = bpy.context.scene
    sc.collection.objects.link(ob)
    # Turned so two faces show: more for the towers, hardly for the long ones.
    k = random.Random(seed + 5)
    turn = 0 if name[0] in 'sb' else math.radians(k.choice((-1, 1)) * (24 + 16 * k.random()))
    ob.rotation_euler[2] = turn
    world = bpy.data.worlds.new('w')
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (1, 1, 1, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.angle = 0.5
    sun.rotation_euler = (math.radians(52), 0, math.radians(-48))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    pad = PAD / h * metres
    wide = metres * w / h
    cam.data.ortho_scale = max(wide, metres)
    cam.data.clip_end = 2000
    # The slot's foot is the ground, less a hair (the card's last row must be all wall).
    cam.location = (0, -600, metres / 2 + (0.4 if name[0] != 's' else 0.2))
    cam.rotation_euler = (math.pi / 2, 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    r = sc.render
    r.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    r.threads_mode = 'FIXED'
    r.threads = 10
    r.film_transparent = True
    r.resolution_x, r.resolution_y = w * 2, h * 2
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Raw'
    sc.display_settings.display_device = 'sRGB'
    top = max(v[2] for v in b.v)
    print(name, 'top', round(top, 1), 'of', metres, 'pad', round(pad, 1), 'faces', len(b.f))
    assert top < metres - pad, name
    bg.inputs[1].default_value = 0.75
    sun.data.energy = 2.6
    sc.cycles.samples = 48
    r.filepath = f'{out}/{name}_a.png'
    bpy.ops.render.render(write_still=True)
    for nt, o, _d, e in mats:
        nt.links.new(e.outputs[0], o.inputs[0])
    bg.inputs[1].default_value = 0
    sun.data.energy = 0
    sc.cycles.samples = 16
    r.filepath = f'{out}/{name}_b.png'
    bpy.ops.render.render(write_still=True)


args = sys.argv[sys.argv.index('--') + 1:]
os.makedirs(args[0], exist_ok=True)
for nm in args[1:] or list(SLOTS):
    scene_for(nm, os.path.abspath(args[0]))
