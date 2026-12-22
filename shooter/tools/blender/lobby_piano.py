"""
The Riverside's baby grand and its bench (2026-12-22), modelled in Blender.

    blender -b --factory-startup -P tools/blender/lobby_piano.py [-- --shot out.png]

Writes public/models/hy/hotel/prop_piano.glb in the hyProps convention (map/rooms/hy-props.ts): metres, floor at 0, the
keyboard to the room (+z in three, -Y here), Draco-compressed. One mesh a material: lacquer, ivory, gold (the plate, the
strings, the brass), and the dull rest. The origin is the middle of the case; the bench stands at y = BENCH_Y.
"""
import math, os, sys
import bmesh, bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "models", "hy", "hotel", "prop_piano.glb"))
SHOT = sys.argv[sys.argv.index("--shot") + 1] if "--shot" in sys.argv else None
bpy.ops.wm.read_factory_settings(use_empty=True)

W, FRONT, KEYS_BACK, TAIL = 0.74, -0.76, -0.42, 0.80
RIM0, RIM1, KEY_Z = 0.63, 0.98, 0.735
BENCH_Y = -1.22
LID = math.radians(31)


def mat(name, rgb, rough, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    c = [((rgb >> s) & 255) / 255 for s in (16, 8, 0)]
    p.inputs["Base Color"].default_value = (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    return m


LACQUER = mat("lacquer", 0x14100E, 0.16, 0.05)
IVORY = mat("ivory", 0xE9E0C8, 0.35)
GOLD = mat("gold", 0xB08A3E, 0.36, 0.45)
FELT = mat("felt", 0x4A1212, 0.9)
WOOD = mat("spruce", 0x9A7442, 0.5)
PAPER = mat("paper", 0xE6DCC2, 0.9)
INK = mat("ink", 0x2A2622, 0.9)


def add(bm, name, material, smooth=False, bevel=0.0, segs=2):
    if bevel:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 0.6], offset=bevel, segments=segs, affect="EDGES", clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
    return ob


def box(name, material, x0, x1, y0, y1, z0, z1, bevel=0.004, m=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(x1 - x0, y1 - y0, z1 - z0), verts=bm.verts)
    bmesh.ops.translate(bm, vec=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), verts=bm.verts)
    ob = add(bm, name, material, bevel > 0, min(bevel, (x1 - x0) / 3, (y1 - y0) / 3, (z1 - z0) / 3))
    if m is not None:
        ob.data.transform(m)
    return ob


def lathe(name, material, prof, x, y, seg=20):
    """prof: [(radius, z)...] from the floor up."""
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        rings.append([bm.verts.new((x + r * math.cos(a), y + r * math.sin(a), z)) for a in (2 * math.pi * k / seg for k in range(seg))])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return add(bm, name, material, True)


def rod(name, material, a, b, r, seg=8):
    a, b = Vector(a), Vector(b)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=(b - a).length)
    bm.transform(Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4())
    return add(bm, name, material, True)


# ------------------------------------------------------------------ the case's outline, from the keyboard round the tail
def bez(p0, p1, p2, p3, n):
    out = []
    for i in range(n):
        t = i / n
        out.append(tuple((1 - t) ** 3 * p0[k] + 3 * (1 - t) ** 2 * t * p1[k] + 3 * (1 - t) * t * t * p2[k] + t ** 3 * p3[k] for k in (0, 1)))
    return out


def outline(y0):
    pts = [(W, y0), (W, (y0 + 0.02) / 2 - 0.03)]
    pts += bez((W, -0.03), (W, 0.24), (0.34, 0.20), (0.22, 0.47), 18)
    pts += bez((0.22, 0.47), (0.12, 0.72), (-0.02, TAIL), (-0.30, TAIL), 14)
    pts += bez((-0.30, TAIL), (-0.58, TAIL), (-W, 0.72), (-W, 0.40), 12)
    pts += [(-W, 0.40), (-W, y0)]
    return pts  # counter-clockwise


def inset(pts, d):
    n = len(pts)
    out = []
    for i, p in enumerate(pts):
        a, b = Vector(pts[i - 1]), Vector(pts[(i + 1) % n])
        p = Vector(p)
        e1, e2 = (p - a).normalized(), (b - p).normalized()
        n1, n2 = Vector((-e1.y, e1.x)), Vector((-e2.y, e2.x))
        m = (n1 + n2)
        m = m / max(0.3, m.dot(n1)) if m.length > 1e-6 else n1
        out.append(tuple(p + m * d))
    return out


def prism(name, material, pts, z0, z1, bevel=0.0, m=None):
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, z0)) for x, y in pts]
    hi = [bm.verts.new((x, y, z1)) for x, y in pts]
    bm.faces.new(lo[::-1])
    bm.faces.new(hi)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    ob = add(bm, name, material, True, bevel)
    if m is not None:
        ob.data.transform(m)
    return ob


# The rim: a ring, its top edge rounded.
ring_o = outline(KEYS_BACK)
ring_i = inset(ring_o, 0.042)
bm = bmesh.new()
prof = [(0.0, RIM0), (0.0, RIM1 - 0.008), (0.19, RIM1), (0.81, RIM1), (1.0, RIM1 - 0.008), (1.0, 0.80)]
cols = []
for o, i in zip(ring_o, ring_i):
    cols.append([bm.verts.new((o[0] + (i[0] - o[0]) * t, o[1] + (i[1] - o[1]) * t, z)) for t, z in prof])
for a, b in zip(cols, cols[1:] + cols[:1]):
    for k in range(len(prof) - 1):
        bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
add(bm, "rim", LACQUER, True)
prism("bottom", LACQUER, inset(ring_o, 0.01), RIM0, RIM0 + 0.02)
prism("soundboard", WOOD, inset(ring_o, 0.04), 0.835, 0.845)
# The iron plate, gilt: its web round the edge and struts fanning to the tail; the strings over the board.
plate_o, plate_i = inset(ring_o, 0.05), inset(ring_o, 0.13)
bm = bmesh.new()
cols = [[bm.verts.new((*o, 0.850)), bm.verts.new((*o, 0.878)), bm.verts.new((*i, 0.878)), bm.verts.new((*i, 0.850))] for o, i in zip(plate_o, plate_i)]
for a, b in zip(cols, cols[1:] + cols[:1]):
    for k in range(3):
        bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
add(bm, "plate", GOLD, True)
box("pinblock", GOLD, -W + 0.06, W - 0.06, KEYS_BACK + 0.05, KEYS_BACK + 0.19, 0.850, 0.884, 0.006)
ends = [(-0.52, 0.66), (-0.30, 0.70), (-0.06, 0.62), (0.16, 0.38)]
for i, (x, y) in enumerate(ends):
    rod(f"strut{i}", GOLD, (-0.42 + i * 0.27, KEYS_BACK + 0.16, 0.893), (x, y, 0.885), 0.011, 6)


def reach(x0, y0, dx, dy):
    """How far a string from (x0, y0) runs before the plate's inner edge."""
    inner = inset(ring_o, 0.10)
    best = 0.2
    for i in range(len(inner)):
        ax, ay = inner[i]
        bx, by = inner[(i + 1) % len(inner)]
        den = dx * (by - ay) - dy * (bx - ax)
        if abs(den) < 1e-9:
            continue
        t = ((ax - x0) * (by - ay) - (ay - y0) * (bx - ax)) / den
        u = ((ax - x0) * dy - (ay - y0) * dx) / den
        if t > 0.05 and 0 <= u <= 1:
            best = max(best, t) if best == 0.2 else min(best, t)
    return best


bm = bmesh.new()
for i in range(46):
    x0 = -0.62 + i * (1.24 / 45)
    ang = math.radians(-9 + 9 * i / 45) if i > 9 else math.radians(16)
    dx, dy = math.sin(ang), math.cos(ang)
    y0 = KEYS_BACK + 0.12
    L = reach(x0, y0, dx, dy)
    z = 0.900 if i > 9 else 0.908
    w = 0.0016 if i > 9 else 0.0028
    v = [bm.verts.new(p) for p in ((x0 - w, y0, z), (x0 + w, y0, z), (x0 + dx * L + w, y0 + dy * L, z), (x0 + dx * L - w, y0 + dy * L, z))]
    bm.faces.new(v)
add(bm, "strings", GOLD)
box("dampers", FELT, -0.60, 0.42, KEYS_BACK + 0.235, KEYS_BACK + 0.26, 0.905, 0.918, 0.002)
box("damperRail", LACQUER, -0.60, 0.42, KEYS_BACK + 0.225, KEYS_BACK + 0.27, 0.918, 0.932, 0.003)

# ------------------------------------------------------------------ the keyboard end
box("keybed", LACQUER, -W, W, FRONT, KEYS_BACK + 0.02, RIM0 - 0.03, RIM0 + 0.045, 0.006)
box("keyslip", LACQUER, -W + 0.09, W - 0.09, FRONT, FRONT + 0.022, RIM0 + 0.03, KEY_Z - 0.006, 0.004)
for s in (-1, 1):
    x0, x1 = sorted((s * W, s * (W - 0.05)))
    # The cheeks: down from the rim in a curve to the front.
    side = [(KEYS_BACK + 0.004, RIM1)] + [(KEYS_BACK - 0.02 - 0.20 * t, RIM1 - 0.13 * (1 - math.cos(math.pi * t)) / 2) for t in [k / 10 for k in range(11)]]
    side += [(FRONT + 0.03, RIM1 - 0.135), (FRONT + 0.004, RIM1 - 0.16), (FRONT, RIM1 - 0.2), (FRONT, RIM0), (KEYS_BACK + 0.004, RIM0)]
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for y, z in side]
    b = [bm.verts.new((x1, y, z)) for y, z in side]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(len(side)):
        j = (i + 1) % len(side)
        bm.faces.new((a[i], b[i], b[j], a[j]))
    add(bm, f"cheek{s}", LACQUER, True, 0.004)
    bx0, bx1 = sorted((s * (W - 0.05), s * 0.617))
    box(f"block{s}", LACQUER, bx0, bx1, FRONT + 0.012, KEYS_BACK, KEY_Z - 0.05, KEY_Z + 0.022, 0.005)
KW = 1.224 / 52
kx = lambda i: -0.612 + i * KW
bm = bmesh.new()
for i in range(52):
    c = bmesh.ops.create_cube(bm, size=1)["verts"]
    bmesh.ops.scale(bm, vec=(KW - 0.0011, 0.148, 0.022), verts=c)
    bmesh.ops.translate(bm, vec=(kx(i) + KW / 2, FRONT + 0.10, KEY_Z - 0.011), verts=c)
add(bm, "whites", IVORY)
bm = bmesh.new()
# A0 first: the blacks sit after A, C, D, F, G.
for i in range(51):
    if "ABCDEFG"[i % 7] in "BE":
        continue
    cx = kx(i + 1)
    y0, y1 = FRONT + 0.077, FRONT + 0.174
    lo = [bm.verts.new((cx + sx * 0.0058, y, KEY_Z - 0.004)) for sx, y in ((-1, y0), (1, y0), (1, y1), (-1, y1))]
    hi = [bm.verts.new((cx + sx * 0.0045, y, KEY_Z + 0.0115)) for sx, y in ((-1, y0 + 0.007), (1, y0 + 0.007), (1, y1), (-1, y1))]
    bm.faces.new(hi)
    for k in range(4):
        bm.faces.new((lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]))
add(bm, "blacks", LACQUER)
box("feltStrip", FELT, -0.615, 0.615, FRONT + 0.172, FRONT + 0.182, KEY_Z - 0.01, KEY_Z + 0.006, 0)
# The fallboard, open: leaning back a little behind the keys, the maker's name in gilt.
tilt = Matrix.Translation((0, FRONT + 0.195, KEY_Z)) @ Matrix.Rotation(math.radians(-12), 4, "X")
box("fallboard", LACQUER, -0.62, 0.62, 0, 0.018, -0.01, 0.17, 0.006, tilt)
cu = bpy.data.curves.new("name", "FONT")
cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y, cu.resolution_u = "Kell & Marrow", 0.036, 0.0006, "CENTER", "CENTER", 3
ob = bpy.data.objects.new("name", cu)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.convert(target="MESH")
ob.data.materials.clear()
ob.data.materials.append(GOLD)
ob.data.transform(tilt @ Matrix.Translation((0, -0.001, 0.085)) @ Matrix.Rotation(math.radians(90), 4, "X"))
# The shelf over the action, and the music desk with his sheets on it.
box("shelf", LACQUER, -W + 0.04, W - 0.04, KEYS_BACK - 0.05, KEYS_BACK + 0.085, RIM1 - 0.075, RIM1 - 0.055, 0.004)
desk = Matrix.Translation((0, KEYS_BACK + 0.05, RIM1 - 0.05)) @ Matrix.Rotation(math.radians(-20), 4, "X")
box("desk", LACQUER, -0.34, 0.34, 0, 0.012, 0, 0.235, 0.005, desk)
box("deskLip", LACQUER, -0.34, 0.34, -0.03, 0.012, -0.004, 0.012, 0.003, desk)
for s in (-1, 1):
    box(f"sheet{s}", PAPER, min(0.004 * s, 0.226 * s), max(0.004 * s, 0.226 * s), -0.004, -0.001, 0.012, 0.300, 0, desk @ Matrix.Rotation(math.radians(2.0 * s), 4, "Y"))
    bm = bmesh.new()
    for staff in range(8):
        for line in range(5):
            z = 0.278 - staff * 0.032 - line * 0.0036
            x0, x1 = sorted((0.018 * s, 0.212 * s))
            bm.faces.new([bm.verts.new((x, -0.0046, zz)) for x, zz in ((x0, z), (x1, z), (x1, z + 0.0009), (x0, z + 0.0009))])
        for n in range(11):
            nx = min(abs(0.03 * s), 1) * s + s * n * 0.0165
            nz = 0.264 - staff * 0.032 + ((n * 7 + staff * 5) % 9) * 0.0018
            bm.faces.new([bm.verts.new((nx + dx, -0.0048, nz + dz)) for dx, dz in ((-0.0024, -0.0016), (0.0024, -0.0008), (0.0024, 0.0018), (-0.0024, 0.0010))])
            bm.faces.new([bm.verts.new((nx + dx, -0.0048, nz + dz)) for dx, dz in ((0.0016, 0), (0.0024, 0), (0.0024, 0.0135), (0.0016, 0.0135))])
    add(bm, f"notes{s}", INK).data.transform(desk @ Matrix.Rotation(math.radians(2.0 * s), 4, "Y"))

# ------------------------------------------------------------------ the lid, up on its stick; its front leaf folded back
hinge = Matrix.Translation((-W, 0, RIM1 + 0.004)) @ Matrix.Rotation(-LID, 4, "Y") @ Matrix.Translation((W, 0, 0))
lid_o = inset(outline(KEYS_BACK + 0.10), -0.012)
prism("lid", LACQUER, lid_o, 0.0, 0.017, 0.005, hinge)
leaf = Matrix.Translation((0, KEYS_BACK + 0.11, 0.019))
box("leaf", LACQUER, -W - 0.005, W + 0.005, 0, 0.30, 0, 0.015, 0.005, hinge @ leaf)
top = hinge @ Vector((0.60, 0.02, 0.0))
rod("stick", LACQUER, (0.655, 0.0, RIM1 - 0.03), top, 0.010, 8)
for k in range(3):
    y = -0.22 + k * 0.28
    rod(f"hinge{k}", GOLD, (-W - 0.004, y, RIM1 + 0.006), (-W - 0.004, y + 0.07, RIM1 + 0.006), 0.006, 8)

# ------------------------------------------------------------------ legs, lyre, bench
LEG = [(0.026, 0.045), (0.036, 0.055), (0.036, 0.075), (0.027, 0.09), (0.030, 0.12), (0.040, 0.30), (0.050, 0.44), (0.052, 0.47), (0.040, 0.485), (0.040, 0.495), (0.060, 0.51), (0.062, 0.535), (0.052, 0.55), (0.068, 0.57), (0.068, 0.62)]
for x, y in ((-0.63, -0.60), (0.63, -0.60), (-0.32, 0.56)):
    lathe("leg", LACQUER, LEG, x, y)
    lathe("ferrule", GOLD, [(0.020, 0.028), (0.030, 0.034), (0.030, 0.056), (0.026, 0.060)], x, y, 14)
    rod("caster", GOLD, (x - 0.011, y, 0.022), (x + 0.011, y, 0.022), 0.022, 14)
    box("legBlock", LACQUER, x - 0.08, x + 0.08, y - 0.08, y + 0.08, 0.585, RIM0, 0.006)
for s in (-1, 1):
    rod("lyre", LACQUER, (s * 0.055, -0.44, 0.13), (s * 0.085, -0.44, 0.62), 0.014, 12)
rod("lyreBrace", GOLD, (0, -0.42, 0.15), (0, -0.05, 0.62), 0.006, 6)
box("lyreBox", LACQUER, -0.13, 0.13, -0.50, -0.38, 0.075, 0.145, 0.012)
for i in (-1, 0, 1):
    box("pedal", GOLD, i * 0.062 - 0.017, i * 0.062 + 0.017, -0.60, -0.49, 0.088, 0.099, 0.004)
bw, bd = 0.40, 0.18
box("benchFrame", LACQUER, -bw, bw, BENCH_Y - bd, BENCH_Y + bd, 0.375, 0.445, 0.006)
# The seat: buttoned leather, domed.
bm = bmesh.new()
nx, ny = 24, 12
grid = [[None] * (ny + 1) for _ in range(nx + 1)]
for i in range(nx + 1):
    for j in range(ny + 1):
        u, v = i / nx * 2 - 1, j / ny * 2 - 1
        dome = (1 - abs(u) ** 6) * (1 - abs(v) ** 4)
        dimple = sum(math.exp(-(((u - bx) * bw) ** 2 + ((v - by) * bd) ** 2) / 0.0004) for bx in (-0.66, -0.22, 0.22, 0.66) for by in (-0.4, 0.4))
        grid[i][j] = bm.verts.new((u * (bw - 0.005), BENCH_Y + v * (bd - 0.005), 0.455 + 0.05 * dome ** 0.5 - 0.016 * min(1, dimple)))
for i in range(nx):
    for j in range(ny):
        bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
edge = [e for e in bm.edges if e.is_boundary]
r = bmesh.ops.extrude_edge_only(bm, edges=edge)
for v in [v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)]:
    v.co.z = 0.44
add(bm, "seat", FELT, True)
for sx in (-1, 1):
    for sy in (-1, 1):
        lathe("benchLeg", LACQUER, [(0.014, 0.0), (0.018, 0.01), (0.018, 0.03), (0.014, 0.045), (0.020, 0.22), (0.024, 0.30), (0.018, 0.315), (0.028, 0.335), (0.028, 0.38)], sx * (bw - 0.045), BENCH_Y + sy * (bd - 0.045), 14)
# A brandy glass for the tips on the shelf's bass side: a few bills folded in it.
TIP = (-0.55, KEYS_BACK + 0.015)
GREEN = mat("bills", 0x5A6A4A, 0.9)
GLASS = mat("tipGlass", 0xB8C4C4, 0.1, 0.3)
z = RIM1 - 0.055
lathe("tip", GLASS, [(0.026, z), (0.026, z + 0.003), (0.007, z + 0.007), (0.007, z + 0.022), (0.026, z + 0.04), (0.031, z + 0.06), (0.026, z + 0.085)], *TIP, 16)
for k, (a, t) in enumerate(((0.2, 9), (1.5, -14), (2.5, 6))):
    box("bill", GREEN, -0.014, 0.014, -0.0012, 0.0012, 0, 0.075, 0, Matrix.Translation((*TIP, z + 0.05)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(math.radians(t), 4, "Y"))

# ------------------------------------------------------------------ one mesh a material, and out
by = {}
for ob in list(bpy.context.scene.objects):
    by.setdefault(ob.data.materials[0].name, []).append(ob)
for name, obs in by.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    obs[0].name = name
tris = sum(len(p.vertices) - 2 for o in bpy.context.scene.objects for p in o.data.polygons)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_animations=False)
print(f"PIANO {tris} tris, {os.path.getsize(OUT) / 1024:.0f} KB")

if SHOT:
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 24
    sc.render.resolution_x, sc.render.resolution_y = 1100, 760
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.33, 0.3, 1)
    sc.world = w
    lamp = bpy.data.objects.new("l", bpy.data.lights.new("l", "AREA"))
    lamp.data.energy, lamp.data.size, lamp.location = 120, 1.5, (1.5, -1.5, 3)
    lamp.rotation_euler = (Vector((0, 0, 0.7)) - lamp.location).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(lamp)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    for i, (p, t, f) in enumerate((((2.3, -2.4, 1.75), (0, -0.2, 0.75), 38), ((0.35, -1.5, 1.45), (0, -0.4, 0.8), 32))):
        cam.location, cam.data.lens = p, f
        cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = SHOT.replace(".png", f"{i}.png")
        bpy.ops.render.render(write_still=True)
