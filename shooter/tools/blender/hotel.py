"""
The Riverside Hotel (spec 0004 D-10): the tallest building on Delancey Street, 9 storeys of stone. A red canvas
marquee awning over the revolving door, lobby windows, a vertical red neon HOTEL sign on the east corner, quoins,
a heavy cornice and a water tower, and a fire escape down the front from the 3rd floor (305's way out, spec 0032).
It stands in the south row (spec 0032), turned to face north across the street at Pierce & Hart: its local west wall
is the party wall with the 3-storey diner (only the floors above it have windows); its local east wall faces an alley.

    blender -b --factory-startup -P tools/blender/hotel.py -- out.glb [preview_dir] [--raw]
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

kit.setup("hotel", width=22, floors=9, ground_h=4.8, floor_h=3.3, parapet=1.0, style="stone",
          paint=(0.07, 0.05, 0.04), awning=((0.42, 0.05, 0.05), (0.42, 0.05, 0.05)), seed=1908)
from kit import *  # noqa: E402,F401,F403

BAYS = (-8.75, -5.25, -1.75, 1.75, 5.25, 8.75)
DOOR_HW, DOOR_TOP = 1.9, 3.9
VEST = 2.4
LOBBY = ((-HX + 0.9, -6.4), (-5.6, -DOOR_HW - 0.8), (DOOR_HW + 0.8, 5.6), (6.4, HX - 0.9))
LZ = (0.7, 3.9)

kit.FRONT_HOLES.append((-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP))
body(shop_depth=VEST + 0.2)

# --------------------------------------------------------------------------- ground floor: rusticated base, lobby
front_skin_floor(0.0, GROUND_H, [(a, b, *LZ) for a, b in LOBBY] + [(-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP)])
for k in range(int(GROUND_H / 0.6)):
    z = k * 0.6
    box(-HX, HX, -0.06, 0.0, z + 0.035, z + 0.565, "stone")
box(-HX - 0.05, HX + 0.05, -0.16, 0.0, 0.0, 0.5, "stone")  # plinth
box(-HX - 0.06, HX + 0.06, -0.2, 0.0, GROUND_H - 0.35, GROUND_H, "stone")  # belt
for xa, xb in LOBBY:
    box(xa - 0.12, xb + 0.12, -0.16, 0.0, LZ[0] - 0.16, LZ[0], "stone")
    box(xa - 0.15, xb + 0.15, -0.12, 0.0, LZ[1], LZ[1] + 0.5, "stone")
    for k in range(7):
        vx = xa + (xb - xa) * (k + 0.5) / 7
        box(vx - 0.06, vx + 0.06, -0.14, 0.0, LZ[1] + 0.04, LZ[1] + 0.56, "stone")
    add_window("front", xa, xb, *LZ, "hotel_lobby", "lit", depth=4.5)
    with layer("keep"):  # bronze frames: transom bar + two mullions
        for b0, b1, c0, c1 in ((xa, xb, LZ[1] - 0.75, LZ[1] - 0.69), (xa, xa + 0.06, *LZ), (xb - 0.06, xb, *LZ),
                               (xa, xb, LZ[0], LZ[0] + 0.06), (xa, xb, LZ[1] - 0.06, LZ[1])):
            box(b0, b1, -0.04, -0.004, c0, c1, "brass")
        for mx in np.linspace(xa, xb, 4)[1:-1]:
            box(mx - 0.03, mx + 0.03, -0.04, -0.004, *LZ, "brass")
        box(xa + 0.1, xb - 0.1, -0.14, -0.004, LZ[0] + 0.06, LZ[0] + 0.55, "brass")  # kick panel

# Entrance: bronze-framed vestibule with a revolving door between two swing doors.
with layer("keep"):
    box(-DOOR_HW, DOOR_HW, 0.0, VEST, 0.0, 0.04, "marble")
    for s in (-1, 1):
        box(s * DOOR_HW - (0.08 if s > 0 else 0), s * DOOR_HW + (0.08 if s < 0 else 0), 0.0, VEST, 0.0, DOOR_TOP, "marble")
    box(-DOOR_HW, DOOR_HW, 0.0, VEST, DOOR_TOP - 0.1, DOOR_TOP, "brass")
    for cy in (0.6, 1.2, 1.8):
        box(-DOOR_HW, DOOR_HW, cy - 0.05, cy + 0.05, DOOR_TOP - 0.24, DOOR_TOP - 0.1, "stone")
    pendant(-1.2, 0.8, DOOR_TOP - 0.1, 0.4, shade="brass")
    pendant(1.2, 0.8, DOOR_TOP - 0.1, 0.4, shade="brass")
    box(-DOOR_HW, DOOR_HW, VEST, VEST + 0.12, 0.0, DOOR_TOP, "panel")  # back wall
    # Revolving door: drum floor/ceiling, curved glass sides, four glass wings round a brass post.
    RD_Y, RD_R = VEST - 1.05, 0.95
    cyl(0, RD_Y, 0.04, 0.1, RD_R + 0.05, "brass", seg=32)
    cyl(0, RD_Y, 2.55, 2.85, RD_R + 0.08, "brass", seg=32)
    cyl(0, RD_Y, 0.1, 2.55, 0.05, "brass", seg=10)
    for ang in (30, 120, 210, 300):
        with xf(T(0, RD_Y, 0) @ RZ(ang)):
            box(0.05, RD_R - 0.02, -0.025, 0.025, 0.1, 2.55, "glass")
            box(0.05, RD_R - 0.02, -0.035, 0.035, 0.1, 0.35, "brass")
            box(RD_R - 0.07, RD_R - 0.02, -0.035, 0.035, 0.1, 2.55, "brass")
    for side in (-1, 1):  # curved enclosure walls (glass panels on a 10-sided drum)
        for k in range(4):
            a0 = math.radians(side * (55 + k * 17.5))
            with xf(T(0, RD_Y, 0) @ RZ(math.degrees(a0) + (90 if side > 0 else -90))):
                box(-0.165, 0.165, RD_R + 0.02, RD_R + 0.05, 0.1, 2.55, "glass")
                box(-0.17, -0.14, RD_R + 0.01, RD_R + 0.06, 0.1, 2.55, "brass")
    # Swing doors either side of the drum
    for s in (-1, 1):
        dx = s * 1.45
        box(dx - 0.45, dx + 0.45, VEST - 0.04, VEST, 0.04, 2.7, "brass")
        box(dx - 0.36, dx + 0.36, VEST - 0.05, VEST - 0.04, 0.2, 0.55, "brass")
    box(-DOOR_HW, DOOR_HW, VEST - 0.06, VEST, 2.85, DOOR_TOP - 0.1, "prism")
for s in (-1, 1):
    add_window("front", s * 1.45 - 0.36, s * 1.45 + 0.36, 0.65, 2.6, "hotel_lobby", "lit", off=-(VEST - 0.055), depth=5.0)
add_window("front", -0.9, 0.9, 0.12, 2.5, "hotel_lobby", "lit", off=-(VEST - 0.005), depth=5.0)

# Entrance surround: paired columns and the hotel's name carved in the frieze.
for s in (-1, 1):
    for c in (0.0, 0.55):
        px = s * (DOOR_HW + 0.3 + c)
        cyl(px, -0.25, 0.5, DOOR_TOP - 0.2, 0.2, "stone", seg=16, r2=0.18)
        box(px - 0.27, px + 0.27, -0.52, 0.0, 0.0, 0.5, "stone")
        box(px - 0.27, px + 0.27, -0.52, 0.0, DOOR_TOP - 0.2, DOOR_TOP + 0.05, "stone")
box(-DOOR_HW - 1.2, DOOR_HW + 1.2, -0.52, 0.0, DOOR_TOP + 0.05, GROUND_H - 0.35, "stone")
text("THE RIVERSIDE HOTEL", 0, -0.53, (DOOR_TOP + GROUND_H - 0.3) / 2, 0.34, "stone", extrude=0.015,
     max_w=2 * DOOR_HW + 2.0)

# Marquee awning: red canvas over a steel frame, cantilevered from the wall on chains (no posts on the sidewalk);
# bulbs on the underside, the name in gold on its front fascia.
AW_Z, AW_OUT, AW_HW = DOOR_TOP + 0.15, 3.2, DOOR_HW + 1.6
with layer("keep"):
    box(-AW_HW, AW_HW, -AW_OUT, -0.02, AW_Z, AW_Z + 0.12, "canvas")
    box(-AW_HW, AW_HW, -AW_OUT, -AW_OUT + 0.08, AW_Z, AW_Z + 0.75, "canvas")  # front valance
    for s in (-1, 1):
        box(s * AW_HW - 0.04, s * AW_HW + 0.04, -AW_OUT, -0.02, AW_Z, AW_Z + 0.75, "canvas")
    rot = Matrix.Rotation(math.radians(-8), 4, "X")
    box(-AW_HW, AW_HW, -AW_OUT, 0.0, AW_Z + 0.75, AW_Z + 0.8, "awning", rot=rot, pivot=Vector((0, 0, AW_Z + 0.78)))
    box(-AW_HW + 0.2, AW_HW - 0.2, -AW_OUT - 0.02, -AW_OUT, AW_Z + 0.15, AW_Z + 0.6, "brass")
    text("RIVERSIDE HOTEL", 0, -AW_OUT - 0.03, AW_Z + 0.38, 0.34, "gold", extrude=0.01, max_w=2 * AW_HW - 0.8)
    for s in (-1, 1):  # tie rods
        for x in (s * (AW_HW - 0.3), s * 0.8):
            pipe((x, -AW_OUT + 0.15, AW_Z + 0.75), (x, -0.05, AW_Z + 2.4), 0.02, "iron")
            box(x - 0.08, x + 0.08, -0.06, 0.0, AW_Z + 2.3, AW_Z + 2.5, "iron")
    for bx in np.arange(-AW_HW + 0.3, AW_HW - 0.2, 0.42):  # bulbs under the canopy, two rows
        for by in (-AW_OUT + 0.35, -AW_OUT * 0.55):
            sphere(bx, by, AW_Z - 0.03, 0.045, "bulb", seg=6)

# --------------------------------------------------------------------------- upper floors (rooms)
def hotel_state(f, i):
    return ("cream_curtain", "lit2", "dark", "red_curtain", "dim", "lit2", "drawn_dark", "dark", "cream_curtain")[(f * 5 + i * 3) % 9]


def room_state(f, i):
    st = dict(STATES[hotel_state(f, i)])
    st["panel"] = 1  # the hotel-room panel of the upper-rooms sheet
    return st


upper_floors(BAYS, room_state, room="upper2", head="hood", first=1, last=2)
upper_floors(BAYS, room_state, room="upper2", head="lintel", first=2, last=FLOORS - 1, string_course=False)
upper_floors(BAYS, room_state, room="upper2", head="arch", first=FLOORS - 1, string_course=False)
box(-HX - 0.04, HX + 0.04, -0.14, WALL_T, floor_z(FLOORS - 1) - 0.25, floor_z(FLOORS - 1) + 0.1, "stone")
quoins()
# Wrought-iron balconettes on the second floor.
with layer("keep"):
    z = floor_z(1) + SILL
    for bx in BAYS:
        box(bx - 0.85, bx + 0.85, -0.55, 0.0, z - 0.12, z, "stone")
        box(bx - 0.85, bx + 0.85, -0.57, -0.53, z + 0.85, z + 0.9, "iron")
        for px in np.linspace(bx - 0.82, bx + 0.82, 13):
            box(px - 0.012, px + 0.012, -0.56, -0.54, z, z + 0.86, "iron")
        for s in (-1, 1):
            box(bx + s * 0.85 - 0.02, bx + s * 0.85 + 0.02, -0.57, 0.0, z + 0.85, z + 0.9, "iron")

# Vertical red neon HOTEL sign on the east corner, projecting from the wall over the sidewalk.
SX, S_Z0, S_Z1, S_OUT = HX - 1.0, floor_z(2) + 0.4, floor_z(6) + 1.0, 1.7
with layer("keep"):
    box(SX - 0.14, SX + 0.14, -S_OUT, -0.25, S_Z0, S_Z1, "sign_back")
    for z in (S_Z0 + 0.6, S_Z1 - 0.6):  # brackets
        box(SX - 0.06, SX + 0.06, -0.3, 0.0, z - 0.05, z + 0.05, "iron")
    letter_h = (S_Z1 - S_Z0 - 0.6) / 5
    for k, ch in enumerate("HOTEL"):
        zc = S_Z1 - 0.3 - letter_h * (k + 0.5)
        text(ch, SX + 0.15, -(S_OUT + 0.25) / 2, zc, letter_h * 0.82, "neon_red", facing="+x", extrude=0.03)
        text(ch, SX - 0.15, -(S_OUT + 0.25) / 2, zc, letter_h * 0.82, "neon_red", facing="-x", extrude=0.03)
    for s in (-1, 1):  # neon outline tube on both faces
        xo = SX + s * 0.155
        neon_tube([(xo, -0.35, S_Z0 + 0.1), (xo, -S_OUT + 0.1, S_Z0 + 0.1), (xo, -S_OUT + 0.1, S_Z1 - 0.1),
                   (xo, -0.35, S_Z1 - 0.1), (xo, -0.35, S_Z0 + 0.1)], "neon_red", r=0.022)
    box(SX - 0.16, SX + 0.16, -S_OUT - 0.02, -0.23, S_Z1, S_Z1 + 0.12, "iron")
    box(SX - 0.16, SX + 0.16, -S_OUT - 0.02, -0.23, S_Z0 - 0.12, S_Z0, "iron")

cornice(tablet="1908", depth=0.8)
downpipe(-HX + 0.2)
base_grime()
for x0 in (-6.0, 4.0):
    decal(x0, x0 + 3.0, GROUND_H, ROOF - 1.4, -0.004, "stain")

# --------------------------------------------------------------------------- sides
side_windows(("west", "east"), room="upper2", states=("cream_curtain", "dark", "lit2", "drawn_dark", "dim", "dark"),
             skip=[("west", f) for f in (1, 2)])  # behind the diner

# --------------------------------------------------------------------------- the fire escape, 3rd floor down
fire_escape(5.25, top=2, width=3.0)  # local 3.75..6.75, clear of the marquee (±3.5): world x -53.25

# --------------------------------------------------------------------------- roof
water_tower(-6.0, DEPTH - 4.5)
roof_clutter(chimneys=((-HX + 1.0, 2.5), (HX - 1.0, DEPTH - 2.5)), bulkhead=(4.0, DEPTH - 4.0),
             vents=((0.0, 5.0), (7.0, 6.0), (-2.0, 9.0)), skylights=((-1.5, 3.5), (2.5, 3.5)))

build(preview_lights=((0.0, -3.4, 3.6, 400), (SX, -2.0, 10.0, 200)))
