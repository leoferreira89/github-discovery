"""
The Tenement (spec 0004 D-10): a 7-storey brown-brick walk-up on the north side of Delancey Street. Brownstone base
with a stoop and iron railings, barred ground-floor windows, basement grilles, two fire escapes (ladders stowed up),
segmental arches, a bracketed cornice. Its west wall faces the open lot: lot-line brick with a faded painted ad.

    blender -b --factory-startup -P tools/blender/tenement.py -- out.glb [preview_dir] [--raw]
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

kit.setup("tenement", width=18, floors=7, ground_h=3.9, floor_h=3.2, parapet=0.7, style="brownBrick", seed=1899)
from kit import *  # noqa: E402,F401,F403

BAYS = (-7.5, -4.5, -1.5, 1.5, 4.5, 7.5)
GBAYS = (-7.5, -4.5, -2.5, 2.5, 4.5, 7.5)
FLOOR0 = 0.95  # raised ground floor (stoop)
DOOR_HW, DOOR_TOP = 0.85, FLOOR0 + 2.55
GZ = (FLOOR0 + 0.7, FLOOR0 + 2.4)
GWW = 1.15

kit.FRONT_HOLES.append((-DOOR_HW, DOOR_HW, FLOOR0, DOOR_TOP))
body(shop_depth=1.0)

# --------------------------------------------------------------------------- brownstone base
front_skin_floor(0.0, GROUND_H, [(bx - GWW / 2, bx + GWW / 2, *GZ) for bx in GBAYS] + [(-DOOR_HW, DOOR_HW, FLOOR0, DOOR_TOP)])
for k in range(int(GROUND_H / 0.45)):  # brownstone courses (stone texture, deep joints)
    z = k * 0.45
    box(-HX, HX, -0.04, 0.0, z + 0.02, z + 0.43, "stone")
box(-HX - 0.03, HX + 0.03, -0.1, 0.0, GROUND_H - 0.18, GROUND_H, "stone")  # belt course
for bx in GBAYS:
    xa, xb = bx - GWW / 2, bx + GWW / 2
    box(xa - 0.1, xb + 0.1, -0.12, 0.0, GZ[0] - 0.14, GZ[0], "stone")
    lintel(bx, GZ[1], GWW + 0.1, keystone=True)
    st = {-7.5: "cream_curtain", -4.5: "lit", -2.5: "drawn_dark", 2.5: "lit2", 4.5: "dark", 7.5: "red_curtain"}[bx]
    add_window("front", xa, xb, *GZ, "apts_eye", st)
    sash_bars("front", xa, xb, *GZ)
    with layer("keep"):  # security bars
        for gx in np.linspace(xa + 0.1, xb - 0.1, 6):
            box(gx - 0.012, gx + 0.012, -0.1, -0.075, GZ[0], GZ[1], "rust")
        for gz in (GZ[0] + 0.1, (GZ[0] + GZ[1]) / 2, GZ[1] - 0.1):
            box(xa + 0.05, xb - 0.05, -0.1, -0.075, gz - 0.02, gz + 0.02, "rust")
    # Basement window below, behind a grille, nearly dark.
    add_window("front", xa + 0.1, xb - 0.1, 0.12, 0.62, "apts_eye", "dark", depth=1.0)
    with layer("keep"):
        for gx in np.linspace(xa + 0.15, xb - 0.15, 7):
            box(gx - 0.01, gx + 0.01, -0.06, -0.04, 0.1, 0.64, "iron")
        box(xa + 0.05, xb - 0.05, -0.06, -0.04, 0.36, 0.39, "iron")

# Entrance: stoop, railings, recessed wood door with glass, transom with the building's name in gold.
with layer("keep"):
    n_steps = 5
    rise = FLOOR0 / n_steps
    for k in range(n_steps):
        y0 = -0.32 * (n_steps - k)
        box(-DOOR_HW - 0.2, DOOR_HW + 0.2, y0, 0.0, k * rise, (k + 1) * rise, "stone")
    for s in (-1, 1):
        rx = s * (DOOR_HW + 0.15)
        box(rx - 0.12, rx + 0.12, -0.32 * n_steps - 0.1, -0.32 * n_steps + 0.14, 0.0, 1.05, "stone")  # newel
        sphere(rx, -0.32 * n_steps + 0.02, 1.12, 0.09, "stone", seg=10)
        pipe((rx, -0.32 * n_steps + 0.02, 1.1), (rx, -0.05, FLOOR0 + 0.95), 0.025, "iron")
        for k in range(1, n_steps + 1):
            yy = -0.32 * (n_steps - k) - 0.16
            box(rx - 0.012, rx + 0.012, yy - 0.012, yy + 0.012, k * rise, k * rise + 0.95 - 0.02 * k, "iron")
            sphere(rx, yy, k * rise + 0.97 - 0.02 * k, 0.025, "iron", seg=6)
    # Door recess
    box(-DOOR_HW, DOOR_HW, 0.0, 0.6, FLOOR0 - 0.02, FLOOR0, "mosaic")
    for s in (-1, 1):
        box(s * DOOR_HW - 0.05, s * DOOR_HW + 0.05, 0.0, 0.6, FLOOR0, DOOR_TOP, "panel")
    box(-DOOR_HW, DOOR_HW, 0.0, 0.6, DOOR_TOP - 0.05, DOOR_TOP, "panel")
    box(-DOOR_HW, DOOR_HW, 0.6, 0.7, FLOOR0, DOOR_TOP, "wood")
    for dx in (-0.4, 0.4):
        box(dx - 0.38, dx + 0.38, 0.55, 0.6, FLOOR0, FLOOR0 + 2.05, "wood")
        box(dx - 0.28, dx + 0.28, 0.54, 0.55, FLOOR0 + 0.15, FLOOR0 + 0.7, "panel")
        sphere(dx + (0.3 if dx < 0 else -0.3), 0.5, FLOOR0 + 1.0, 0.035, "brass", seg=8)
    box(-0.8, 0.8, 0.55, 0.6, FLOOR0 + 2.1, DOOR_TOP - 0.05, "wood")
    text("THE TENEMENT", 0, 0.535, FLOOR0 + 2.27, 0.13, "gold", extrude=0.003, max_w=1.4)
for dx in (-0.4, 0.4):
    add_window("front", dx - 0.28, dx + 0.28, FLOOR0 + 0.85, FLOOR0 + 1.9, "office_lobby", "dim", off=-0.548, depth=3.0)
add_window("front", -0.75, 0.75, FLOOR0 + 2.12, DOOR_TOP - 0.08, "office_lobby", "dim", off=-0.549, depth=3.0)
# Door surround: brownstone pilasters + pediment hood on consoles; a wall lamp each side.
for s in (-1, 1):
    px = s * (DOOR_HW + 0.2)
    box(px - 0.18, px + 0.18, -0.16, 0.0, FLOOR0, DOOR_TOP + 0.1, "stone")
    box(px - 0.15, px + 0.15, -0.38, 0.0, DOOR_TOP - 0.15, DOOR_TOP + 0.35, "stone")
box(-DOOR_HW - 0.45, DOOR_HW + 0.45, -0.42, 0.0, DOOR_TOP + 0.35, DOOR_TOP + 0.5, "stone")
with layer("keep"):
    for s in (-1, 1):
        lx = s * (DOOR_HW + 0.75)
        box(lx - 0.06, lx + 0.06, -0.05, 0.0, DOOR_TOP - 0.6, DOOR_TOP - 0.35, "iron")
        pipe((lx, -0.03, DOOR_TOP - 0.48), (lx, -0.3, DOOR_TOP - 0.48), 0.018, "iron")
        sphere(lx, -0.32, DOOR_TOP - 0.62, 0.11, "lamp", seg=10)
        cyl(lx, -0.32, DOOR_TOP - 0.52, DOOR_TOP - 0.45, 0.12, "iron", seg=10, r2=0.05)

# --------------------------------------------------------------------------- upper floors
upper_floors(BAYS, cycle_states("lit", "red_curtain", "dark", "cream_curtain", "tv", "drawn_dark", "lit2", "dim",
                                "green_curtain", "dark", seed=3), room="apts_low", head="arch", string_course=False)
# Brick string course at every other floor, sawtooth frieze below the cornice.
for f in (3, 5):
    box(-HX - 0.02, HX + 0.02, -0.06, WALL_T, floor_z(f) - 0.05, floor_z(f) + 0.08, "stone")
for k in range(int(W / 0.24)):
    x = -HX + 0.12 + k * 0.24
    box(x - 0.06, x + 0.06, -0.06, 0.0, ROOF - 1.55, ROOF - 1.33, "brick", rot=RY(45))

# Two fire escapes, each over a pair of bays, ladders stowed above the first landing.
fire_escape(-6.0, width=4.6)
fire_escape(6.0, width=4.6, drop_ladder=False)  # the game drops and climbs this one (map/fire-ladder.ts)
cornice(tablet="1899", depth=0.55)
downpipe(-HX + 0.15)
base_grime()
for x0 in (-6.0, 6.0):  # rust bleeding down the brick from the fire escapes
    decal(x0 - 2.0, x0 + 2.0, GROUND_H, ROOF - 1.4, -0.004, "stain")

# --------------------------------------------------------------------------- west lot-line wall (faces the open lot)
side_windows(("west",), room="apts_low", states=("lit", "dark", "cream_curtain", "dark", "drawn_dark", "dim"),
             skip=[("west", 4), ("west", 5), ("west", 6)])
SIGN_Z = floor_z(4) + 0.3
box(-HX - 0.004, -HX, 0.8, DEPTH - 0.8, SIGN_Z, ROOF - 0.5, "cream")
text("ROOMS", -HX - 0.006, DEPTH / 2, ROOF - 2.2, 1.6, "ink_red", facing="-x", extrude=0.003, max_w=DEPTH - 3.0)
text("BY THE WEEK  ·  STEAM HEAT", -HX - 0.006, DEPTH / 2, SIGN_Z + 1.6, 0.5, "ink", facing="-x", extrude=0.003, max_w=DEPTH - 3.0)
text("INQUIRE WITHIN", -HX - 0.006, DEPTH / 2, SIGN_Z + 0.75, 0.4, "ink", facing="-x", extrude=0.003, max_w=DEPTH - 3.0)
decal(0.8, DEPTH - 0.8, SIGN_Z, ROOF - 0.5, -HX - 0.008, "stain", axis="-x")

# --------------------------------------------------------------------------- roof
water_tower(4.5, DEPTH - 4.5)
roof_clutter(chimneys=((-HX + 1.0, 3.0), (-HX + 1.0, DEPTH - 3.0), (-2.0, DEPTH - 1.2), (2.0, 1.5)),
             bulkhead=(-4.0, DEPTH - 5.0), vents=((0.5, 7.0), (-1.5, 9.5), (7.0, 3.5)))

build(preview_lights=((0.0, -2.6, 2.8, 250),))
