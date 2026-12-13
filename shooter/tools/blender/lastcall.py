"""
The Last Call (spec 0004 D-10): a 4-storey brown-brick building on the south side of Delancey Street with a bar on the
ground floor. Maroon glass cladding, glass-block panels either side of a wood door with a porthole, a red canvas
canopy, a sign board with red neon THE LAST CALL and a neon cocktail glass, windows onto the bar with neon in them.
Apartments above, a fire escape, a cornice. The jazz club abuts the west wall; the east wall faces an alley.

    blender -b --factory-startup -P tools/blender/lastcall.py -- out.glb [preview_dir] [--raw]
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

kit.setup("lastcall", width=19, floors=4, ground_h=4.2, floor_h=3.3, parapet=0.8, style="brownBrick",
          paint=(0.16, 0.02, 0.03), awning=((0.45, 0.05, 0.06), (0.45, 0.05, 0.06)), seed=1933)
from kit import *  # noqa: E402,F401,F403

BAYS = (-7.6, -3.8, 0.0, 3.8, 7.6)
DOOR_HW, DOOR_TOP = 0.9, 2.8
REC = 0.7
GB = ((-3.5, -1.5), (1.5, 3.5))  # glass-block panels
BW = ((-8.7, -4.3), (4.3, 8.7))  # bar windows
BZ = (0.85, 2.75)
FASCIA = (3.45, 4.45)

kit.FRONT_HOLES.append((-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP))
body(shop_depth=1.2)

# --------------------------------------------------------------------------- ground floor: the bar
front_skin_floor(0.0, GROUND_H, [(a, b, *BZ) for a, b in BW] + [(-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP)])
# Maroon glass cladding in panels with chrome joint strips (baked), black base.
for r in wall_rects(-HX, HX, 0.35, FASCIA[0], [(a, b, 0.6, 2.75) for a, b in GB] + [(a, b, *BZ) for a, b in BW]
                   + [(-DOOR_HW, DOOR_HW, 0.0, DOOR_TOP)]):
    box(r[0], r[1], -0.05, 0.0, r[2], r[3], "paint")
for x in np.arange(-HX, HX + 0.01, 0.95):
    box(x - 0.012, x + 0.012, -0.06, -0.05, 0.35, FASCIA[0], "chrome")
for z in (0.35, 1.7):
    box(-HX, HX, -0.06, -0.05, z - 0.012, z + 0.012, "chrome")
box(-HX, HX, -0.08, 0.0, 0.0, 0.35, "sign_back")
for xa, xb in BW:
    box(xa - 0.08, xb + 0.08, -0.12, 0.0, BZ[0] - 0.08, BZ[0], "chrome")
    for b0, b1, c0, c1 in ((xa - 0.08, xb + 0.08, BZ[1], BZ[1] + 0.08), (xa - 0.08, xa, *BZ), (xb, xb + 0.08, *BZ)):
        box(b0, b1, -0.1, 0.0, c0, c1, "chrome")
    add_window("front", xa, xb, *BZ, "bar", "lit", depth=3.5)
    # Venetian blinds half drawn in the top of the windows (3D slats, kept), the bar below.
    with layer("keep"):
        for z in np.arange(BZ[1] - 0.06, BZ[1] - 0.62, -0.07):
            box(xa + 0.02, xb - 0.02, -0.03, -0.006, z - 0.012, z, "cream", rot=RX(25))
        box(xa, xb, -0.03, -0.006, BZ[1] - 0.66, BZ[1] - 0.62, "wood")
with layer("keep"):  # neon in the bar windows
    text("COCKTAILS", (BW[0][0] + BW[0][1]) / 2, -0.04, 1.45, 0.34, "neon_pink", extrude=0.02, max_w=3.6)
    text("BEER  ·  WINE", (BW[1][0] + BW[1][1]) / 2, -0.04, 1.45, 0.3, "neon_blue", extrude=0.02, max_w=3.6)
for xa, xb in GB:  # glass blocks (glowing from the bar behind), chrome frame
    box(xa, xb, -0.04, 0.0, 0.6, 2.75, "glassblock")
    box(xa - 0.06, xb + 0.06, -0.08, 0.0, 0.54, 0.6, "chrome")
    box(xa - 0.06, xb + 0.06, -0.08, 0.0, 2.75, 2.81, "chrome")

# Door: recessed, wood with a brass-ringed porthole, a brass kick plate; red light over it.
with layer("keep"):
    box(-DOOR_HW, DOOR_HW, 0.0, REC, 0.0, 0.03, "mosaic")
    for s in (-1, 1):
        box(s * DOOR_HW - 0.05, s * DOOR_HW + 0.05, 0.0, REC, 0.0, DOOR_TOP, "chrome")
    box(-DOOR_HW, DOOR_HW, 0.0, REC, DOOR_TOP - 0.05, DOOR_TOP, "chrome")
    box(-DOOR_HW, DOOR_HW, REC, REC + 0.1, 0.0, DOOR_TOP, "wood")
    box(-0.55, 0.55, REC - 0.06, REC, 0.03, 2.35, "wood")
    for zz in (0.5, 0.9):
        box(-0.45, 0.45, REC - 0.07, REC - 0.06, zz, zz + 0.3, "panel")
    box(-0.5, 0.5, REC - 0.08, REC - 0.06, 0.05, 0.28, "brass")
    box(0.38, 0.45, REC - 0.12, REC - 0.06, 0.95, 1.35, "brass")  # push plate
    PH_Z, PH_R = 1.7, 0.24
    for k in range(16):  # porthole ring
        a0, a1 = 2 * math.pi * k / 16, 2 * math.pi * (k + 1) / 16
        pipe((PH_R * math.cos(a0), REC - 0.08, PH_Z + PH_R * math.sin(a0)),
             (PH_R * math.cos(a1), REC - 0.08, PH_Z + PH_R * math.sin(a1)), 0.035, "brass", seg=6)
    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):  # fill the corners of the square glass outside the ring
        box(min(0, sx * 0.25), max(0, sx * 0.25), REC - 0.075, REC - 0.065, PH_Z + min(0, sz * 0.25),
            PH_Z + max(0, sz * 0.25), "wood", rot=RY(0))
    cyl(0, REC / 2, DOOR_TOP - 0.12, DOOR_TOP - 0.05, 0.14, "chrome", seg=12)
    sphere(0, REC / 2, DOOR_TOP - 0.15, 0.07, "neon_red", seg=8)
add_window("front", -0.2, 0.2, PH_Z - 0.2, PH_Z + 0.2, "bar", "lit", off=-(REC - 0.07), depth=3.0)

# Canopy over the door: red canvas on a chrome frame, cantilevered on rods.
CZ, COUT, CHW = DOOR_TOP + 0.05, 1.6, 1.4
with layer("keep"):
    box(-CHW, CHW, -COUT, -0.02, CZ, CZ + 0.06, "canvas")
    rot = Matrix.Rotation(math.radians(-14), 4, "X")
    box(-CHW, CHW, -COUT, 0.0, CZ + 0.32, CZ + 0.36, "awning", rot=rot, pivot=Vector((0, 0, CZ + 0.34)))
    box(-CHW, CHW, -COUT - 0.04, -COUT, CZ, CZ + 0.3, "canvas")
    for s in (-1, 1):
        box(s * CHW - 0.03, s * CHW + 0.03, -COUT, 0.0, CZ, CZ + 0.3, "canvas")
        pipe((s * (CHW - 0.15), -COUT + 0.1, CZ + 0.3), (s * (CHW - 0.15), -0.05, CZ + 1.1), 0.018, "chrome")
    box(-CHW - 0.02, CHW + 0.02, -COUT - 0.06, -COUT - 0.04, CZ + 0.02, CZ + 0.06, "chrome")
    text("THE LAST CALL", 0, -COUT - 0.045, CZ + 0.16, 0.16, "cream", extrude=0.005, max_w=2 * CHW - 0.3)

# Sign board along the fascia: black enamel, chrome trim, red neon name and a neon cocktail glass.
with layer("keep"):
    box(-7.5, 7.5, -0.35, -0.02, FASCIA[0], FASCIA[1], "sign_back")
    box(-7.55, 7.55, -0.38, -0.02, FASCIA[0] - 0.04, FASCIA[0], "chrome")
    box(-7.55, 7.55, -0.38, -0.02, FASCIA[1], FASCIA[1] + 0.04, "chrome")
    for x in (-7.53, 7.53):
        box(x - 0.02, x + 0.02, -0.38, -0.02, FASCIA[0], FASCIA[1], "chrome")
    # Name left of the door canopy (so the canopy never hides it), a second line to the right.
    text("THE LAST CALL", -4.5, -0.38, (FASCIA[0] + FASCIA[1]) / 2 + 0.06, 0.62, "neon_red", extrude=0.03, max_w=5.4)
    neon_tube([(-7.2, -0.38, FASCIA[0] + 0.12), (-1.8, -0.38, FASCIA[0] + 0.12)], "neon_red", r=0.016)
    text("COCKTAIL LOUNGE", 3.3, -0.38, (FASCIA[0] + FASCIA[1]) / 2, 0.3, "neon_red", extrude=0.02, max_w=3.2)
    # Cocktail glass: bowl outline, stem, foot, olive on a pick.
    GX, GZ = 6.2, FASCIA[0] + 0.15
    neon_tube([(GX - 0.42, -0.38, GZ + 0.8), (GX, -0.38, GZ + 0.35), (GX + 0.42, -0.38, GZ + 0.8),
               (GX - 0.42, -0.38, GZ + 0.8)], "neon_amber", r=0.018)
    neon_tube([(GX, -0.38, GZ + 0.35), (GX, -0.38, GZ + 0.05)], "neon_amber", r=0.018)
    neon_tube([(GX - 0.2, -0.38, GZ + 0.03), (GX + 0.2, -0.38, GZ + 0.03)], "neon_amber", r=0.018)
    neon_tube([(GX - 0.1, -0.38, GZ + 0.55), (GX + 0.22, -0.38, GZ + 0.95)], "neon_amber", r=0.01)
    sphere(GX + 0.02, -0.39, GZ + 0.62, 0.06, "neon_green", seg=8)
    for x in (-6.0, -2.0, 2.0, 6.0):  # sign brackets into the wall above
        pipe((x, -0.3, FASCIA[1]), (x, -0.02, FASCIA[1] + 0.5), 0.02, "iron")

# --------------------------------------------------------------------------- upper floors
upper_floors(BAYS, cycle_states("lit", "dark", "red_curtain", "drawn_dark", "dim", "cream_curtain", "tv", "dark",
                                seed=21), room="apts_low", head="arch", string_course=True)
fire_escape(5.7, width=4.6)
cornice(tablet="1921", depth=0.5)
downpipe(-HX + 0.15)
base_grime()
decal(3.5, 8.0, GROUND_H, ROOF - 1.4, -0.004, "stain")

# --------------------------------------------------------------------------- sides (east wall faces an alley)
side_windows(("east",), room="apts_low", states=("dark", "lit", "drawn_dark", "dim", "cream_curtain", "dark"))

# --------------------------------------------------------------------------- roof
roof_clutter(chimneys=((-HX + 1.0, 3.0), (HX - 1.0, DEPTH - 2.0), (-3.0, DEPTH - 1.2)), bulkhead=(3.0, DEPTH - 4.0),
             vents=((-1.0, 5.0), (6.0, 7.0)), skylights=((-5.0, 6.0),))

build(preview_lights=((0.0, -3.0, 3.2, 250),))
