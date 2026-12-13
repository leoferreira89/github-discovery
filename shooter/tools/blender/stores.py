"""
The unnamed buildings of Delancey Street (spec 0004 D-11): closed for the night, roll-down steel shutters down and
padlocked, signs unlit; people still live upstairs. One script, one entry per building in STORES:

    blender -b --factory-startup -P tools/blender/stores.py -- out.glb [preview_dir] [--raw] --store=tailor
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

# width/floors/style match map/layout.ts. units: ground-floor openings left→right ("shop", "door", "garage").
# extra: special features. tower: water tower. fe: fire-escape x (None = none). year: cornice tablet.
STORES = {
    "tailor": dict(width=22, floors=4, style="darkBrick", sign="TAILOR", sub="ALTERATIONS · PRESSING", paint=(0.08, 0.1, 0.16),
                   units=("shop", "shop", "door"), head="arch", year="1894", fe=-7.0),
    "drugstore": dict(width=17, floors=5, style="redBrick", sign="DRUGSTORE", sub="PRESCRIPTIONS · SODA FOUNTAIN",
                      paint=(0.05, 0.12, 0.08), units=("door", "shop"), head="lintel", year="1905", fe=4.0, extra="blade_rx"),
    "books": dict(width=16, floors=6, style="darkBrick", sign="BOOKS", sub="BOUGHT & SOLD", paint=(0.14, 0.05, 0.05),
                  units=("shop", "door"), head="arch", year="1898", fe=-3.5, tower=True),
    "barber": dict(width=21, floors=4, style="brownBrick", sign="BARBER SHOP", sub="SHAVE · HAIRCUT · TONIC",
                   paint=(0.06, 0.07, 0.12), awning=((0.55, 0.06, 0.06), (0.85, 0.82, 0.75)), units=("shop", "door", "shop"),
                   head="lintel", year="1910", fe=6.5, extra="pole"),
    "cafe": dict(width=26, floors=5, style="redBrick", sign="CAFE", sub="COFFEE · PASTRY · LUNCHEON", paint=(0.1, 0.06, 0.03),
                 awning=((0.1, 0.24, 0.17), (0.75, 0.7, 0.58)), units=("shop", "shop", "door", "shop"), head="arch",
                 year="1903", fe=-8.5, extra="awnings_up"),
    "laundry": dict(width=18, floors=5, style="redBrick", sign="LAUNDRY", sub="WASH · DRY · FOLD", paint=(0.12, 0.13, 0.14),
                    units=("shop", "door"), head="lintel", year="1912", fe=-4.5),
    "sals": dict(width=16, floors=4, style="brownBrick", sign="SAL'S HOT DOGS", sub="FRANKS · KRAUT · SODA",
                 paint=(0.35, 0.12, 0.03), units=("shop", "door"), head="arch", year="1907", fe=None, extra="blade_rx"),
    "diner": dict(width=20, floors=3, style="stone", sign="DINER", sub="OPEN 6 AM", paint=(0.08, 0.08, 0.09),
                  units=("door", "shop", "shop"), head="lintel", year="1926", fe=None, extra="chrome_band"),
    "jazz": dict(width=22, floors=7, style="redBrick", sign="JAZZ CLUB", sub="LIVE MUSIC NIGHTLY", paint=(0.05, 0.04, 0.09),
                 units=("shop", "door", "shop"), head="arch", year="1901", fe=7.0, tower=True, extra="blade_jazz"),
    "taxi": dict(width=21, floors=5, style="stone", sign="TAXI", sub="CHECKER CAB CO. · GARAGE", paint=(0.08, 0.08, 0.08),
                 awning=((0.85, 0.65, 0.08), (0.05, 0.05, 0.05)), units=("garage", "door", "shop"), head="lintel",
                 year="1922", fe=None, extra="checker"),
    "odeon": dict(width=18, floors=6, style="darkBrick", sign="ODEON", sub="", paint=(0.12, 0.04, 0.05),
                  units=("shop", "shop", "shop"), head="hood", year="1928", fe=None, extra="marquee"),
    "clinic": dict(width=27, floors=4, style="redBrick", sign="SAINT LUCAN CLINIC", sub="DISPENSARY · NIGHT BELL",
                   paint=(0.75, 0.72, 0.66), units=("shop", "door", "shop", "shop"), head="hood", year="1915", fe=None,
                   extra="cross", ink="ink"),
}

KEY = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--store=")), None)
if KEY not in STORES:
    raise SystemExit(f"--store=<{'|'.join(STORES)}> required")
C = STORES[KEY]
kit.setup(KEY, width=C["width"], floors=C["floors"], ground_h=4.1, floor_h=3.3, parapet=0.7, style=C["style"],
          paint=C["paint"], awning=C.get("awning", ((0.25, 0.05, 0.05), (0.7, 0.66, 0.56))), seed=sum(map(ord, KEY)))
from kit import *  # noqa: E402,F401,F403

SH_TOP = 3.0  # shutter opening height
HOUSING = 0.42  # shutter roll box
FASCIA = (SH_TOP + HOUSING, GROUND_H - 0.12)
LETTER = C.get("ink", "cream")

# --------------------------------------------------------------------------- ground-floor units
PIER = 0.55
widths = {"shop": 1.0, "garage": 1.6, "door": 0.0}
DOOR_W = 1.5
free = W - 2 * PIER - PIER * (len(C["units"]) - 1) - DOOR_W * C["units"].count("door")
unit_w = free / sum(widths[u] for u in C["units"])
units, x = [], -HX + PIER
for kind in C["units"]:
    w = DOOR_W if kind == "door" else unit_w * widths[kind]
    units.append((kind, x, x + w))
    x += w + PIER

holes = []
for kind, x0, x1 in units:
    holes.append((x0, x1, 0.0, SH_TOP if kind != "door" else 2.7))
kit.FRONT_HOLES.extend(h for h, u in zip(holes, units) if u[0] == "door")  # door recesses; shutters are baked flat
body(shop_depth=1.2)
front_skin_floor(0.0, GROUND_H, holes)


def shutter(x0, x1, top, padlocks=2):
    """Roll-down shutter, down: corrugated curtain (baked), guide rails, bottom bar, roll box, padlocks."""
    box(x0, x1, 0.06, 0.1, 0.0, top, "shutter")
    for xx in (x0, x1 - 0.07):
        box(xx, xx + 0.07, 0.02, 0.1, 0.0, top, "iron")  # guide channels
    box(x0 + 0.07, x1 - 0.07, 0.03, 0.06, 0.0, 0.1, "iron")  # bottom bar
    with layer("keep"):
        box(x0 - 0.12, x1 + 0.12, -0.34, 0.02, top, top + HOUSING, "rust")
        box(x0 - 0.14, x1 + 0.14, -0.36, 0.02, top + HOUSING - 0.04, top + HOUSING, "rust")
        for k in range(1, int((x1 - x0) / 1.2) + 1):  # seams on the roll box
            sx = x0 + (x1 - x0) * k / (int((x1 - x0) / 1.2) + 1)
            box(sx - 0.01, sx + 0.01, -0.345, -0.33, top + 0.02, top + HOUSING - 0.04, "iron")
        for px in [x0 + 0.35, x1 - 0.35][:padlocks]:
            box(px - 0.1, px + 0.1, -0.02, 0.03, 0.08, 0.14, "iron")  # hasp on the bottom bar
            box(px - 0.04, px + 0.04, -0.05, -0.02, -0.02, 0.06, "iron")  # eye in the sidewalk
            box(px - 0.045, px + 0.045, -0.075, -0.03, 0.0, 0.1, "brass")  # padlock body
            cyl(px, -0.053, 0.1, 0.16, 0.025, "chrome", seg=8)  # shackle
        for hx in (x0 + (x1 - x0) * 0.3, x0 + (x1 - x0) * 0.7):  # lift handles
            box(hx - 0.1, hx + 0.1, -0.005, 0.03, 0.32, 0.36, "iron")
    decal(x0, x1, 0.0, 0.9, -0.002, "stain", flip=True)  # splash grime at the foot


def door(x0, x1):
    """Apartments' street door, open to the hall light behind its glass."""
    cx = (x0 + x1) / 2
    with layer("keep"):
        box(x0, x1, 0.0, 0.6, 0.0, 0.04, "mosaic")
        for xx in (x0, x1):
            box(xx - 0.04, xx + 0.04, 0.0, 0.6, 0.0, 2.7, "brick")
        box(x0 + 0.05, x1 - 0.05, 0.55, 0.6, 0.04, 2.15, "wood")
        box(x0 + 0.2, x1 - 0.2, 0.54, 0.55, 0.15, 0.85, "panel")
        box(x0, x1, 0.55, 0.6, 2.15, 2.7, "wood")
        text(str(40 + sum(map(ord, KEY)) % 60), cx, 0.535, 2.42, 0.2, "gold", extrude=0.003)
        sphere(x1 - 0.25, 0.5, 1.05, 0.035, "brass", seg=8)
        lx = x1 + 0.22
        box(lx - 0.05, lx + 0.05, -0.05, 0.0, 2.3, 2.5, "iron")
        pipe((lx, -0.03, 2.42), (lx, -0.26, 2.42), 0.016, "iron")
        sphere(lx, -0.28, 2.28, 0.09, "lamp", seg=10)
        cyl(lx, -0.28, 2.37, 2.43, 0.1, "iron", seg=10, r2=0.05)
    add_window("front", x0 + 0.2, x1 - 0.2, 1.0, 2.0, "office_lobby", "dim", off=-0.548, depth=2.5)
    box(x0 - 0.18, x1 + 0.18, -0.18, 0.0, 2.7, 2.92, "stone")


# Fascia: painted sign board across the shops, cast-iron piers.
for kind, x0, x1 in units:
    if kind == "door":
        door(x0, x1)
    else:
        shutter(x0, x1, SH_TOP)
shops = [(x0, x1) for k, x0, x1 in units if k != "door"]
for x0, x1 in shops:
    box(x0 - 0.12, x1 + 0.12, -0.16, 0.0, FASCIA[0], FASCIA[1], "paint")
    box(x0 - 0.18, x1 + 0.18, -0.24, 0.0, FASCIA[1], FASCIA[1] + 0.1, "paint")
for kind, x0, x1 in units:
    for px in (x0 - PIER / 2, x1 + PIER / 2):
        if -HX < px < HX:
            box(px - 0.2, px + 0.2, -0.14, 0.0, 0.0, FASCIA[1], "paint" if kind != "door" else "stone")
# Sign lettering on the widest shop's fascia (painted, raised); a smaller line on the next one.
order = sorted(shops, key=lambda s: s[0] - s[1])
fz = (FASCIA[0] + FASCIA[1]) / 2
with layer("keep"):
    x0, x1 = order[0]
    text(C["sign"], (x0 + x1) / 2, -0.17, fz, 0.45, LETTER, extrude=0.02, max_w=x1 - x0 - 0.5)
    if C["sub"] and len(order) > 1:
        x0, x1 = order[1]
        text(C["sub"], (x0 + x1) / 2, -0.17, fz, 0.24, LETTER, extrude=0.015, max_w=x1 - x0 - 0.4)
    elif C["sub"]:  # single shop: the second line goes on the shutter's roll box
        text(C["sub"], (x0 + x1) / 2, -0.35, SH_TOP + HOUSING / 2, 0.2, LETTER, extrude=0.006, max_w=x1 - x0 - 0.4)

# --------------------------------------------------------------------------- building-specific touches
extra = C.get("extra", "")
with layer("keep"):
    if extra in ("blade_rx", "blade_jazz"):
        # Projecting blade sign, its neon switched off for the night.
        word = {"blade_rx": "Rx" if KEY == "drugstore" else "SAL'S", "blade_jazz": "JAZZ"}[extra]
        bx = HX - 0.9
        z0, z1 = GROUND_H + 0.4, GROUND_H + (2.6 if extra == "blade_rx" else 5.5)
        box(bx - 0.1, bx + 0.1, -1.25, -0.2, z0, z1, "sign_back")
        for z in (z0 + 0.3, z1 - 0.3):
            box(bx - 0.05, bx + 0.05, -0.25, 0.0, z - 0.04, z + 0.04, "iron")
        letters = list(word) if extra == "blade_jazz" else [word]
        lh = (z1 - z0 - 0.4) / len(letters)
        for k, ch in enumerate(letters):
            zc = z1 - 0.2 - lh * (k + 0.5)
            for s in (-1, 1):
                text(ch, bx + s * 0.11, -0.72, zc, min(lh * 0.8, 0.8), "neon_off", facing="+x" if s > 0 else "-x",
                     extrude=0.025, max_w=0.9)
    if extra == "pole":  # barber pole by the door (still, unlit)
        dx = next(x1 for k, x0, x1 in units if k == "door") + 0.32
        cyl(dx, -0.25, 1.0, 2.3, 0.1, "awning", seg=16)
        cyl(dx, -0.25, 2.3, 2.45, 0.12, "chrome", seg=16, r2=0.06)
        sphere(dx, -0.25, 2.5, 0.08, "bulb_off", seg=10)
        cyl(dx, -0.25, 0.85, 1.0, 0.12, "chrome", seg=16)
        box(dx - 0.05, dx + 0.05, -0.15, 0.0, 1.5, 1.9, "chrome")
    if extra == "chrome_band":
        box(-HX, HX, -0.06, 0.0, FASCIA[1] + 0.12, FASCIA[1] + 0.22, "chrome")
        box(-HX, HX, -0.06, 0.0, 0.0, 0.25, "chrome")
    if extra == "checker":  # checker band over the garage
        x0, x1 = shops[0]
        box(x0 - 0.12, x1 + 0.12, -0.2, -0.16, FASCIA[0] - 0.02, FASCIA[0] + 0.14, "awning")
    if extra == "cross":  # clinic's (unlit) red-cross light box
        cx_ = next(x1 for k, x0, x1 in units if k == "door") + 0.45
        box(cx_ - 0.35, cx_ + 0.35, -0.5, -0.1, 2.9, 3.6, "cream")
        box(cx_ - 0.06, cx_ + 0.06, -0.12, 0.0, 3.1, 3.4, "iron")
        for (a, b, c, d) in ((-0.07, 0.07, 3.05, 3.45), (-0.2, 0.2, 3.18, 3.32)):
            for yy in (-0.505, -0.095):
                box(cx_ + a, cx_ + b, yy - 0.005, yy + 0.005, c, d, "ink_red")
    if extra == "marquee":  # cinema marquee: dark bulbs, the name in unlit neon, a CLOSED letter board
        MZ, MOUT = SH_TOP + HOUSING + 0.05, 2.4
        box(-HX + 1.0, HX - 1.0, -MOUT, -0.02, MZ, MZ + 0.9, "paint")
        box(-HX + 1.1, HX - 1.1, -MOUT - 0.01, -MOUT, MZ + 0.12, MZ + 0.78, "cream")
        text("CLOSED FOR RENOVATION", 0, -MOUT - 0.02, MZ + 0.45, 0.28, "ink", extrude=0.006, max_w=W - 3.5)
        box(-2.6, 2.6, -MOUT + 0.05, -MOUT + 0.2, MZ + 0.9, MZ + 1.0, "iron")
        text("ODEON", 0, -MOUT + 0.1, MZ + 1.45, 0.9, "neon_off", extrude=0.06, max_w=5.0)
        for bx_ in np.arange(-HX + 1.2, HX - 1.0, 0.3):
            sphere(bx_, -MOUT - 0.04, MZ + 0.05, 0.04, "bulb_off", seg=6)
            sphere(bx_, -MOUT - 0.04, MZ + 0.86, 0.04, "bulb_off", seg=6)
            sphere(bx_, -MOUT * 0.5, MZ - 0.03, 0.04, "bulb_off", seg=6)
        for s in (-1, 1):
            pipe((s * (HX - 1.5), -MOUT + 0.1, MZ + 0.9), (s * (HX - 1.5), -0.05, MZ + 2.4), 0.025, "iron")
        # Vertical ODEON sign up the facade
        bz0, bz1 = MZ + 1.2, ROOF - 1.6
        box(-0.12, 0.12, -1.3, -0.2, bz0, bz1, "sign_back")
        lh = (bz1 - bz0 - 0.4) / 5
        for k, ch in enumerate("ODEON"):
            zc = bz1 - 0.2 - lh * (k + 0.5)
            for s in (-1, 1):
                text(ch, s * 0.13, -0.75, zc, lh * 0.8, "neon_off", facing="+x" if s > 0 else "-x", extrude=0.025)
        for z in np.arange(bz0 + 0.15, bz1, 0.35):
            for s in (-1, 1):
                sphere(s * 0.13, -1.28, z, 0.035, "bulb_off", seg=6)

# Rolled-up awnings for the cafe: a tight canvas roll in a metal box over each shutter.
if extra == "awnings_up":
    with layer("keep"):
        for x0, x1 in shops:
            with xf(T((x0 + x1) / 2, -0.45, SH_TOP + HOUSING + 0.12) @ RY(90)):
                cyl(0, 0, -(x1 - x0) / 2, (x1 - x0) / 2, 0.11, "awning", seg=12)
            for xx in (x0 + 0.1, x1 - 0.1):
                pipe((xx, -0.02, SH_TOP + HOUSING + 0.3), (xx, -0.45, SH_TOP + HOUSING + 0.12), 0.015, "iron")

# --------------------------------------------------------------------------- upper floors (people live upstairs)
n_bays = max(3, round((W - 2.0) / 3.6))
BAYS = tuple(np.linspace(-HX + W / (2 * n_bays), HX - W / (2 * n_bays), n_bays))
upper_floors(BAYS, cycle_states("dark", "lit", "drawn_dark", "dim", "red_curtain", "dark", "cream_curtain", "tv",
                                "green_curtain", "dark", seed=len(KEY) * 7), room="apts_low", head=C["head"],
             string_course=C["style"] == "stone")
if C["style"] != "stone":
    for f in range(1, FLOORS, 2):
        box(-HX - 0.02, HX + 0.02, -0.07, WALL_T, floor_z(f) - 0.06, floor_z(f) + 0.06, "stone")
else:
    quoins()
if C["fe"] is not None and FLOORS >= 4:
    fire_escape(C["fe"], width=4.4 if W >= 18 else 3.6)
    decal(C["fe"] - 2.0, C["fe"] + 2.0, GROUND_H, ROOF - 1.4, -0.004, "stain")
cornice(tablet=C["year"], depth=0.5)
downpipe(HX - 0.15 if KEY not in ("jazz", "drugstore", "sals") else -HX + 0.15)
base_grime()

# --------------------------------------------------------------------------- sides and roof
side_windows(("west", "east"), room="apts_low", states=("dark", "lit", "drawn_dark", "dim", "cream_curtain", "dark"))
if C.get("tower"):
    water_tower(HX - 3.5, DEPTH - 4.5)
roof_clutter(chimneys=((-HX + 1.0, 2.5), (-HX + 1.0, DEPTH - 2.5), (HX - 1.0, DEPTH - 1.5)),
             bulkhead=(-HX + 4.0, DEPTH - 4.5), vents=((0.5, 5.0), (HX - 3.0, 7.5)))

build(preview_lights=((0.0, -3.0, 3.0, 250),))
