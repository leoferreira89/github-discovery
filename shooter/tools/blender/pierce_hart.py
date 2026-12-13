"""
Pierce & Hart Investigations (spec 0004 D-10): a 5-storey stone office building on the north side of Delancey Street.
The detective agency has the 2nd floor and the front office on the ground floor (spec 0024): gold-leaf lettering on
the glass, venetian blinds shut tight, a lit amber DETECTIVES blade sign, the firm's name on the vestibule doors and a
brass plate by the entrance.

    blender -b --factory-startup -P tools/blender/pierce_hart.py -- out.glb [preview_dir] [--raw]
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

kit.setup("pierce_hart", width=14, floors=5, ground_h=4.2, floor_h=3.5, parapet=0.9, style="stone",
          paint=(0.06, 0.07, 0.08), seed=214)
from kit import *  # noqa: E402,F401,F403

BAYS = (-4.8, -1.6, 1.6, 4.8)
DOOR_HW, DOOR_TOP = 1.3, 3.3  # vestibule opening
VEST = 1.9  # vestibule depth
GW = (-HX + 0.9, -DOOR_HW - 0.7)  # ground window x range (mirrored on the right)
GZ = (0.9, 3.4)

kit.FRONT_HOLES.append((-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP))
body(shop_depth=VEST + 0.2)

# --------------------------------------------------------------------------- ground floor: rusticated stone base
ground_open = [(GW[0], GW[1], *GZ), (-GW[1], -GW[0], *GZ), (-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP)]
front_skin_floor(0.0, GROUND_H, ground_open)
# Rustication: stone courses standing proud of the wall with deep joints (baked).
for k in range(int(GROUND_H / 0.52)):
    z = k * 0.52
    for xa, xb in ((-HX, GW[0]), (GW[1], -DOOR_HW - 0.35), (DOOR_HW + 0.35, -GW[1]), (-GW[0], HX)):
        box(xa, xb, -0.05, 0.0, z + 0.03, z + 0.49, "stone")
# Plinth
box(-HX - 0.04, HX + 0.04, -0.12, 0.0, 0.0, 0.45, "stone")
# Ground windows: the agency's front office. Deep stone surrounds, blinds shut, gold leaf on the glass.
GROUND_LETTERS = (("PIERCE & HART", "PRIVATE INVESTIGATIONS"), ("DISCREET INQUIRIES", "DAY & NIGHT  ·  2ND FLOOR"))
for (xa, xb), (l1, l2) in zip(((GW[0], GW[1]), (-GW[1], -GW[0])), GROUND_LETTERS):
    box(xa - 0.12, xb + 0.12, -0.14, 0.0, GZ[0] - 0.16, GZ[0], "stone")  # sill
    box(xa - 0.2, xb + 0.2, -0.1, 0.0, GZ[1], GZ[1] + 0.45, "stone")  # flat arch
    for k in range(5):
        vx = xa + (xb - xa) * (k + 0.5) / 5
        box(vx - 0.05, vx + 0.05, -0.12, 0.0, GZ[1] + 0.05, GZ[1] + 0.5, "stone")
    add_window("front", xa, xb, GZ[0], GZ[1], "office_lobby", "blinds_closed", depth=3.0)
    with layer("keep"):
        # Bronze frame: a transom bar and a kick rail.
        box(xa, xb, -0.06, -0.02, GZ[1] - 0.62, GZ[1] - 0.56, "brass")
        box(xa, xb, -0.06, -0.02, GZ[0], GZ[0] + 0.18, "brass")
        for vx in (xa + 0.03, (xa + xb) / 2, xb - 0.03):
            box(vx - 0.03, vx + 0.03, -0.06, -0.02, GZ[1] - 0.56, GZ[1], "brass")  # transom mullions only
        cx = (xa + xb) / 2
        text(l1, cx, -0.012, 2.25, 0.34, "gold", extrude=0.003, max_w=xb - xa - 0.5)
        box(cx - 1.1, cx + 1.1, -0.012, -0.009, 1.98, 2.0, "gold")
        text(l2, cx, -0.012, 1.78, 0.15, "gold", extrude=0.003, max_w=xb - xa - 0.6)

# Entrance: Doric pilasters, entablature with the building name carved in, steps.
for s in (-1, 1):
    px = s * (DOOR_HW + 0.18)
    box(px - 0.2, px + 0.2, -0.22, 0.0, 0.45, DOOR_TOP, "stone")
    box(px - 0.26, px + 0.26, -0.28, 0.0, 0.0, 0.45, "stone")
    box(px - 0.26, px + 0.26, -0.28, 0.0, DOOR_TOP - 0.12, DOOR_TOP, "stone")
    for fx in (-0.12, 0.0, 0.12):  # flutes
        box(px + fx - 0.02, px + fx + 0.02, -0.235, -0.2, 0.6, DOOR_TOP - 0.2, "stone")
box(-DOOR_HW - 0.5, DOOR_HW + 0.5, -0.24, 0.0, DOOR_TOP, DOOR_TOP + 0.62, "stone")
box(-DOOR_HW - 0.6, DOOR_HW + 0.6, -0.36, 0.0, DOOR_TOP + 0.62, DOOR_TOP + 0.76, "stone")
text("PIERCE & HART", 0, -0.245, DOOR_TOP + 0.31, 0.3, "stone", extrude=0.012, max_w=2 * DOOR_HW + 0.6)
with layer("keep"):
    box(-DOOR_HW - 0.35, DOOR_HW + 0.35, -0.75, 0.0, 0.0, 0.15, "stone")  # front step
    box(-DOOR_HW, DOOR_HW, -0.35, 0.0, 0.15, 0.27, "stone")
    # Vestibule: marble walls, mosaic floor, coffered ceiling, double doors at the back.
    box(-DOOR_HW, DOOR_HW, 0.0, VEST, 0.0, 0.27, "mosaic")
    for s in (-1, 1):
        box(s * DOOR_HW - (0.06 if s > 0 else 0), s * DOOR_HW + (0.06 if s < 0 else 0), 0.0, VEST, 0.27, DOOR_TOP, "marble")
    box(-DOOR_HW, DOOR_HW, 0.0, VEST, DOOR_TOP - 0.06, DOOR_TOP, "stone")
    for cy in (0.4, 1.0, 1.6):
        box(-DOOR_HW, DOOR_HW, cy - 0.04, cy + 0.04, DOOR_TOP - 0.18, DOOR_TOP - 0.06, "stone")
    pendant(0.0, VEST / 2, DOOR_TOP - 0.06, 0.45, shade="brass")
    # Back wall: wood double doors with glass, prism transom.
    box(-DOOR_HW, DOOR_HW, VEST, VEST + 0.1, 0.27, DOOR_TOP, "panel")
    for dx in (-0.55, 0.55):
        box(dx - 0.5, dx + 0.5, VEST - 0.05, VEST, 0.27, 2.55, "wood")
        box(dx - 0.36, dx + 0.36, VEST - 0.06, VEST - 0.05, 0.4, 0.95, "panel")
        sphere(dx + (0.38 if dx < 0 else -0.38), VEST - 0.1, 1.15, 0.04, "brass", seg=8)
        box(dx - 0.4, dx + 0.4, VEST - 0.09, VEST - 0.07, 1.12, 1.18, "brass")  # push bar
    box(-1.08, 1.08, VEST - 0.06, VEST, 2.6, 3.15, "wood")
    box(-1.0, 1.0, VEST - 0.065, VEST - 0.06, 2.66, 3.09, "prism")
    # Building directory on the vestibule's left wall.
    box(-DOOR_HW + 0.06, -DOOR_HW + 0.09, 0.5, 1.3, 1.2, 2.1, "brass")
    box(-DOOR_HW + 0.09, -DOOR_HW + 0.1, 0.54, 1.26, 1.24, 2.06, "sign_back")
    for k, line in enumerate(("DIRECTORY", "2  PIERCE & HART", "3  ACME INSURANCE", "4  R. WEISS, ATTY", "5  TO LET")):
        text(line, -DOOR_HW + 0.105, 0.9, 1.95 - k * 0.16, 0.075 if k else 0.09, "gold", facing="+x", extrude=0.002, max_w=0.66)
for dx in (-0.55, 0.55):
    add_window("front", dx - 0.36, dx + 0.36, 1.05, 2.45, "office_lobby", "lit", off=-(VEST - 0.07), depth=4.0)
# The firm's name in gold leaf on the doors' glass.
with layer("keep"):
    for dx, (l1, l2) in ((-0.55, ("PIERCE", "PRIVATE")), (0.55, ("& HART", "INQUIRIES"))):
        text(l1, dx, VEST - 0.08, 2.05, 0.13, "gold", extrude=0.002, max_w=0.62)
        text(l2, dx, VEST - 0.08, 1.86, 0.07, "gold", extrude=0.002, max_w=0.6)
    # Brass name plate on the right pilaster, at eye height.
    px = DOOR_HW + 0.18
    box(px - 0.17, px + 0.17, -0.235, -0.22, 1.3, 1.78, "brass")
    for k, (line, sz) in enumerate((("PIERCE & HART", 0.045), ("INVESTIGATIONS", 0.032), ("2ND FLOOR", 0.03))):
        text(line, px, -0.237, 1.66 - k * 0.12, sz, "ink", extrude=0.001, max_w=0.28)

# Projecting blade sign on the west pier, lit amber all night: DETECTIVES, one letter above the next.
with layer("keep"):
    bx = -3.2
    z0, z1 = GROUND_H + 0.5, GROUND_H + 6.3
    box(bx - 0.1, bx + 0.1, -1.3, -0.25, z0, z1, "sign_back")
    box(bx - 0.13, bx + 0.13, -1.33, -0.22, z1, z1 + 0.06, "brass")
    box(bx - 0.13, bx + 0.13, -1.33, -0.22, z0 - 0.06, z0, "brass")
    for z in (z0 + 0.4, z1 - 0.4):
        box(bx - 0.05, bx + 0.05, -0.25, 0.0, z - 0.04, z + 0.04, "iron")
    word = "DETECTIVES"
    lh = (z1 - z0 - 0.3) / len(word)
    for k, ch in enumerate(word):
        zc = z1 - 0.15 - lh * (k + 0.5)
        for s in (-1, 1):
            text(ch, bx + s * 0.11, -0.78, zc, lh * 0.82, "neon_amber", facing="+x" if s > 0 else "-x",
                 extrude=0.025, max_w=0.85)

# Brass lanterns flanking the entrance (on the wall, well above head height).
with layer("keep"):
    for s in (-1, 1):
        lx = s * (DOOR_HW + 0.18)  # on the pilaster face
        box(lx - 0.08, lx + 0.08, -0.28, -0.22, 2.45, 2.75, "brass")
        pipe((lx, -0.26, 2.6), (lx, -0.54, 2.6), 0.02, "brass")
        box(lx - 0.13, lx + 0.13, -0.67, -0.41, 2.35, 2.42, "brass")
        box(lx - 0.1, lx + 0.1, -0.64, -0.44, 2.42, 2.78, "lamp")
        cyl(lx, -0.54, 2.78, 2.92, 0.17, "brass", seg=4, r2=0.02, rot=RZ(45), smooth=False)
        for cx_ in (-0.12, 0.12):
            for cy_ in (-0.66, -0.42):
                box(lx + cx_ - 0.012, lx + cx_ + 0.012, cy_ - 0.012, cy_ + 0.012, 2.42, 2.78, "brass")

# --------------------------------------------------------------------------- upper floors (offices)
# 2nd floor = the agency: blinds shut, lamps on behind them; stone hoods. 3rd-5th: other tenants.
agency = {0: "blinds_closed", 1: "blinds_closed", 2: "blinds_closed_dim", 3: "blinds_closed"}
upper_floors(BAYS, lambda f, i: agency[i], room="upper2", head="hood", first=1, last=2)
upper_floors(BAYS, cycle_states("dark", "blinds_dark", "lit", "dark", "blinds", "dim", seed=7), room="upper2",
             head="lintel", first=2)

# Gold-leaf lettering on the agency's windows, in the lower sash (in front of the window quads).
z_letter = floor_z(1) + SILL + WIN_H * 0.3
for bx, (l1, l2) in zip(BAYS, (("PIERCE", "& HART"), ("PRIVATE", "INVESTIGATIONS"), ("DISCREET", "INQUIRIES"), ("DAY &", "NIGHT"))):
    with layer("keep"):
        text(l1, bx, -0.007, z_letter + 0.13, 0.2, "gold", extrude=0.002, max_w=WIN_W - 0.3)
        text(l2, bx, -0.007, z_letter - 0.12, 0.13, "gold", extrude=0.002, max_w=WIN_W - 0.25)

# Pilaster strips between bays from the 2nd floor up (giant order) with simple capitals.
for px in (-HX + 0.35, -3.2, 0.0, 3.2, HX - 0.35):
    box(px - 0.22, px + 0.22, -0.1, 0.0, GROUND_H + 0.1, ROOF - 1.25, "stone")
    box(px - 0.3, px + 0.3, -0.16, 0.0, ROOF - 1.45, ROOF - 1.25, "stone")
    box(px - 0.27, px + 0.27, -0.14, 0.0, GROUND_H + 0.1, GROUND_H + 0.35, "stone")

cornice(tablet="1911", depth=0.6)
downpipe(HX - 0.15)
base_grime()
decal(-HX, -HX + 2.4, GROUND_H, ROOF - 1.3, -0.004, "stain")  # rain streak down the west corner

# --------------------------------------------------------------------------- sides: the east wall faces an open lot
side_windows(("west", "east"), room="upper2", states=("blinds_dark", "dark", "blinds", "dim", "dark", "lit"),
             skip=[("east", 3), ("east", 4)])
# Faded painted advert on the east wall's upper floors (baked into the side texture).
SIGN_Z = floor_z(3) + 0.4
box(HX, HX + 0.004, 1.0, DEPTH - 1.0, SIGN_Z, ROOF - 0.6, "cream")
text("PIERCE & HART", HX + 0.006, DEPTH / 2, ROOF - 2.0, 1.0, "ink", facing="+x", extrude=0.003, max_w=DEPTH - 3.0)
text("DISCREET INQUIRIES  ·  DAY & NIGHT", HX + 0.006, DEPTH / 2, SIGN_Z + 1.5, 0.45, "ink_red", facing="+x", extrude=0.003, max_w=DEPTH - 3.0)
decal(1.0, DEPTH - 1.0, SIGN_Z, ROOF - 0.6, HX + 0.008, "stain", axis="+x")

# --------------------------------------------------------------------------- roof
roof_clutter(chimneys=((-HX + 1.2, DEPTH - 2.0), (HX - 1.4, DEPTH - 3.0)), bulkhead=(-2.5, DEPTH - 3.5),
             vents=((3.0, 6.0), (4.2, 9.5)), skylights=((1.5, 4.5),))

build(preview_lights=((0.0, -2.0, 3.2, 300),))
