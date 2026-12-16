"""
The Pawn Shop (spec 0004 D-10): a 6-storey dark-brick walk-up on the north side of Delancey Street (spec 0032)
with a pawnbroker on the ground floor. Barred display windows onto the cluttered shop, green neon PAWN / LOANS, the
three gold balls on an iron bracket, a gate housing over the shopfront, the apartments' own door to the side, a fire
escape and a water tower. The Tenement abuts the west wall; the east wall faces an alley. The fire escape is on the
east side, over the apartments' door, well clear of the Tenement's working ladder and the subway stairs.

    blender -b --factory-startup -P tools/blender/pawnshop.py -- out.glb [preview_dir] [--raw]
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

kit.setup("pawnshop", width=19, floors=6, ground_h=4.0, floor_h=3.3, parapet=0.7, style="darkBrick",
          paint=(0.05, 0.13, 0.09), seed=1902)
from kit import *  # noqa: E402,F401,F403

BAYS = (-7.6, -3.8, 0.0, 3.8, 7.6)
SX0, SX1, SH_TOP = -9.0, 3.2, 3.25  # shopfront opening
REC = 1.0  # door recess depth
DX0, DX1 = -4.3, -2.5  # shop door
WIN = ((SX0 + 0.25, DX0 - 0.1), (DX1 + 0.1, SX1 - 0.25))
BULK, WTOP = 0.55, 2.85
AD = (4.6, 6.1)  # apartments' door

kit.FRONT_HOLES.append((SX0, SX1, 0.0, SH_TOP))
kit.FRONT_HOLES.append((AD[0], AD[1], 0.0, 2.75))
body(shop_depth=1.35)

# --------------------------------------------------------------------------- ground floor
front_skin_floor(0.0, GROUND_H, [(SX0, SX1, 0.0, SH_TOP), (AD[0], AD[1], 0.0, 2.75), (7.0, 8.6, 1.0, 2.8)])
# Cast-iron pilasters framing the shopfront (baked), fascia with a moulded cornice.
for px in (SX0 - 0.15, SX1 + 0.15):
    box(px - 0.2, px + 0.2, -0.18, 0.0, 0.0, GROUND_H - 0.1, "paint")
    for z in np.arange(0.4, GROUND_H - 0.5, 0.5):
        box(px - 0.15, px + 0.15, -0.22, -0.18, z, z + 0.3, "paint")
box(SX0 - 0.3, SX1 + 0.3, -0.18, 0.0, SH_TOP, GROUND_H - 0.12, "paint")
box(SX0 - 0.4, SX1 + 0.4, -0.3, 0.0, GROUND_H - 0.12, GROUND_H, "paint")
box(SX0 - 0.3, SX1 + 0.3, -0.24, 0.0, SH_TOP - 0.02, SH_TOP + 0.06, "paint")
with layer("keep"):
    text("THE PAWN SHOP", (SX0 + SX1) / 2 - 1.2, -0.2, (SH_TOP + GROUND_H) / 2 + 0.05, 0.42, "gold", extrude=0.02, max_w=7.0)
    text("EST. 1902", SX1 - 1.3, -0.2, (SH_TOP + GROUND_H) / 2 + 0.05, 0.22, "gold", extrude=0.015)
    # Roll-down gate housing over the opening (gate rolled up).
    box(SX0, SX1, -0.42, -0.18, SH_TOP - 0.3, SH_TOP, "rust")
    for s in (SX0 + 0.05, SX1 - 0.12):
        box(s, s + 0.07, -0.34, -0.26, 0.0, SH_TOP - 0.3, "rust")  # gate guide rails

    # Shop recess: floor, bulkheads, display windows, recessed door, prism transom.
    box(SX0, SX1, 0.0, REC + 0.05, 0.0, 0.04, "mosaic")
    for xa, xb in WIN:
        box(xa, xb, -0.12, 0.08, 0.0, BULK, "panel")
        box(xa + 0.1, xb - 0.1, -0.13, -0.12, 0.1, BULK - 0.1, "wood")
        box(xa - 0.06, xb + 0.06, -0.14, 0.08, BULK - 0.04, BULK, "brass")  # sill
        for b0, b1, c0, c1 in ((xa - 0.05, xa + 0.03, BULK, WTOP), (xb - 0.03, xb + 0.05, BULK, WTOP),
                               (xa - 0.05, xb + 0.05, WTOP, WTOP + 0.08)):
            box(b0, b1, -0.06, 0.04, c0, c1, "paint")
        box(xa, xb, -0.04, 0.04, WTOP + 0.08, SH_TOP - 0.3, "paint")
        box(xa + 0.05, xb - 0.05, -0.05, -0.04, WTOP + 0.12, SH_TOP - 0.34, "prism")
        # Security bars over the glass: verticals + three rails.
        for gx in np.arange(xa + 0.12, xb - 0.05, 0.2):
            box(gx - 0.013, gx + 0.013, -0.12, -0.095, BULK, WTOP, "iron")
        for gz in (BULK + 0.12, (BULK + WTOP) / 2, WTOP - 0.1):
            box(xa, xb, -0.125, -0.095, gz - 0.025, gz + 0.025, "iron")
    for s, xx in ((-1, DX0), (1, DX1)):  # recess side walls (glazed returns)
        box(xx - 0.05, xx + 0.05, 0.0, REC, 0.0, SH_TOP - 0.3, "paint")
    box(DX0, DX1, REC, REC + 0.08, 0.0, SH_TOP - 0.3, "paint")
    box(DX0 + 0.1, DX1 - 0.1, REC - 0.05, REC, 0.04, 2.45, "wood")
    box(DX0 + 0.22, DX1 - 0.22, REC - 0.06, REC - 0.05, 0.15, 0.75, "panel")
    sphere(DX1 - 0.3, REC - 0.1, 1.05, 0.04, "brass", seg=8)
    box(DX0, DX1, 0.0, REC, SH_TOP - 0.34, SH_TOP - 0.3, "paint")
    pendant((DX0 + DX1) / 2, REC / 2, SH_TOP - 0.34, 0.25)
    text("OPEN", (DX0 + DX1) / 2, REC - 0.065, 2.2, 0.14, "neon_red", extrude=0.01)

for xa, xb in WIN:
    add_window("front", xa, xb, BULK, WTOP, "pawn", "lit", depth=3.5)
add_window("front", DX0 + 0.22, DX1 - 0.22, 0.95, 2.35, "pawn", "lit", off=-(REC - 0.058), depth=3.0)

# Green neon in the display windows: PAWN (left) and LOANS (right), with an outline tube.
with layer("keep"):
    for (xa, xb), word in zip(WIN, ("PAWN", "LOANS")):
        cx = (xa + xb) / 2
        text(word, cx, -0.135, WTOP - 0.55, 0.55, "neon_green", extrude=0.02, max_w=xb - xa - 0.8)
        neon_tube([(xa + 0.25, -0.135, WTOP - 0.95), (xb - 0.25, -0.135, WTOP - 0.95)], "neon_green", r=0.015)

# The three gold balls on a scrolled iron bracket at the west corner of the shop.
BX, BZ = SX0 - 0.15, GROUND_H + 0.6
with layer("keep"):
    box(BX - 0.12, BX + 0.12, -0.08, 0.0, BZ - 0.35, BZ + 0.35, "iron")
    pipe((BX, -0.05, BZ), (BX, -1.35, BZ), 0.035, "iron")
    pipe((BX, -0.05, BZ - 0.3), (BX, -0.9, BZ - 0.02), 0.025, "iron")
    for k in range(6):  # scroll
        a = k / 6 * math.pi
        sphere(BX, -0.45 - 0.18 * math.cos(a), BZ - 0.15 - 0.1 * math.sin(a), 0.03, "iron", seg=6)
    for by, bz in ((-1.05, -0.55), (-1.45, -0.55), (-1.25, -0.88)):
        pipe((BX, -1.25, BZ), (BX, by, bz + 0.13), 0.008, "iron")
        sphere(BX, by, bz, 0.14, "gold", seg=14)

# Apartments' door: wood with a glass panel, a transom with the street number, a stone hood, a lamp.
with layer("keep"):
    box(AD[0], AD[1], 0.0, 0.6, 0.0, 0.04, "mosaic")
    for xx in AD:
        box(xx - 0.04, xx + 0.04, 0.0, 0.6, 0.0, 2.75, "brick")
    box(AD[0] + 0.05, AD[1] - 0.05, 0.55, 0.6, 0.04, 2.15, "wood")
    box(AD[0] + 0.2, AD[1] - 0.2, 0.54, 0.55, 0.15, 0.85, "panel")
    box(AD[0], AD[1], 0.55, 0.6, 2.15, 2.75, "wood")
    text("63", (AD[0] + AD[1]) / 2, 0.535, 2.45, 0.2, "gold", extrude=0.003)
    sphere(AD[1] - 0.25, 0.5, 1.05, 0.035, "brass", seg=8)
    lx = AD[1] + 0.35
    box(lx - 0.06, lx + 0.06, -0.05, 0.0, 2.3, 2.55, "iron")
    pipe((lx, -0.03, 2.45), (lx, -0.28, 2.45), 0.018, "iron")
    sphere(lx, -0.3, 2.3, 0.1, "lamp", seg=10)
    cyl(lx, -0.3, 2.4, 2.47, 0.11, "iron", seg=10, r2=0.05)
add_window("front", AD[0] + 0.2, AD[1] - 0.2, 1.0, 2.0, "office_lobby", "dim", off=-0.548, depth=2.5)
box(AD[0] - 0.2, AD[1] + 0.2, -0.2, 0.0, 2.75, 3.0, "stone")
box(AD[0] - 0.3, AD[1] + 0.3, -0.3, 0.0, 3.0, 3.1, "stone")
# Ground-floor apartment window east of the door (barred).
add_window("front", 7.0, 8.6, 1.0, 2.8, "apts_eye", "drawn_dark")
sash_bars("front", 7.0, 8.6, 1.0, 2.8)
lintel(7.8, 2.8, 1.6)
sill(7.8, 1.0, 1.6)
with layer("keep"):
    for gx in np.linspace(7.1, 8.5, 7):
        box(gx - 0.012, gx + 0.012, -0.1, -0.075, 1.0, 2.8, "rust")

# --------------------------------------------------------------------------- upper floors
upper_floors(BAYS, cycle_states("dark", "lit", "drawn_dark", "red_curtain", "dim", "tv", "green_curtain", "dark",
                                "cream_curtain", seed=11), room="apts_low", head="lintel", string_course=False)
for f in (1, 3, 5):
    box(-HX - 0.02, HX + 0.02, -0.07, WALL_T, floor_z(f) - 0.06, floor_z(f) + 0.06, "stone")
fire_escape(5.7, width=4.6)
cornice(tablet="1902", depth=0.5)
downpipe(HX - 0.15)
base_grime()
decal(-8.0, -3.4, GROUND_H, ROOF - 1.4, -0.004, "stain")

# --------------------------------------------------------------------------- sides
side_windows(("west", "east"), room="apts_low", states=("dark", "lit", "drawn_dark", "dim", "cream_curtain", "dark"),
             skip=[("east", 1), ("east", 2)])

# --------------------------------------------------------------------------- roof
water_tower(4.5, DEPTH - 4.5)
roof_clutter(chimneys=((-HX + 1.0, 2.5), (-HX + 1.0, DEPTH - 2.5), (0.0, DEPTH - 1.2)), bulkhead=(-4.5, DEPTH - 4.5),
             vents=((1.0, 5.0), (-1.5, 8.0)))

build(preview_lights=((-3.4, -3.0, 2.8, 300),))
