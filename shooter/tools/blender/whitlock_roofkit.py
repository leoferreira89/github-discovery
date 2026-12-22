"""
The Whitlock's roof kit (map 3, spec 0055 "As built (2026-12-20)"): the things on the roofs he walks, modelled in
Blender as one GLB of named pieces, the facade kit's way (whitlock_kit.py, whose Piece helper this repeats).

    blender -b --factory-startup -P tools/blender/whitlock_roofkit.py

Writes public/models/whitlock/roofkit.glb (Draco) and src/.../map/whitlock/whitlock-roofkit-pieces.ts (each piece's
triangles per material and its bounds). Each piece is one object at the origin, in three's frame: y up, standing on
y = 0, centred on x and z (the coping and the cornice run along x; the cornice's back is on the wall at z = 0, +z out).
Materials by name only (stone, brick, paint, metal, wood, sign): the map puts its shared ones on, so every piece bakes
into the zone batches it is placed in (no new draw calls). Tintable parts are white in their vertex colours.
The user, 2026-12-20: "The rooftops also need to be better done. In the future avoid using simple shapes in places
the player walks."
"""

import math
import os

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "whitlock")
TS = os.path.join(ROOT, "src", "app", "features", "game", "engine", "map", "whitlock", "whitlock-roofkit-pieces.ts")
os.makedirs(OUT, exist_ok=True)

MATS = ["stone", "brick", "paint", "metal", "wood", "sign"]
TILE = {"stone": 2.0, "brick": 4.0, "wood": 2.0, "paint": 2.0, "metal": 2.0, "sign": 1.0}
WHITE = 0xFFFFFF

bpy.ops.wm.read_factory_settings(use_empty=True)
_mat = {}
for n in MATS:
    m = bpy.data.materials.new(n)
    _mat[n] = m


def srgb(hexv):
    return tuple(((hexv >> s) & 255) / 255 for s in (16, 8, 0))


class Piece:
    """A piece being built: one bmesh, faces tagged with a material and a colour; three's coordinates."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = {}  # face -> (r, g, b)
        self.uvfix = {}  # face -> [(u, v)...] explicit UVs (the awning)
        self.round = False  # faces made while set are shaded smooth (lathes, tubes)
        self.smoothf = set()

    def _face(self, verts, mat, colour):
        f = self.bm.faces.new(verts)
        f.material_index = MATS.index(mat)
        self.col[f] = srgb(colour)
        if self.round:
            self.smoothf.add(f)
        return f

    def prism(self, prof, x0, x1, mat, colour=WHITE, caps=True, back=False, top=True):
        """A profile (z out, y up: a closed polygon) swept along x from x0 to x1. Its back (on the wall) is dropped."""
        a = [self.bm.verts.new((x0, y, z)) for (z, y) in prof]
        b = [self.bm.verts.new((x1, y, z)) for (z, y) in prof]
        n = len(prof)
        faces = []
        for i in range(n):
            j = (i + 1) % n
            faces.append(self._face([a[i], a[j], b[j], b[i]], mat, colour))
        ca = self._face(a[::-1], mat, colour)
        cb = self._face(b, mat, colour)
        faces += [ca, cb]
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        drop = []
        if not caps:
            drop += [ca, cb]
        for f in faces[:n]:
            f.normal_update()
            c = f.calc_center_median()
            if not back and f.normal.z < -0.95 and abs(c.z) < 0.004:
                drop.append(f)
            if not top and f.normal.y > 0.95:
                drop.append(f)
        self._kill(drop)
        return faces

    def prism_z(self, prof, z0, z1, mat, colour=WHITE, back=False):
        """A face-on outline (x, y: a closed polygon) pushed out of the wall from z0 to z1; its back dropped."""
        a = [self.bm.verts.new((x, y, z0)) for (x, y) in prof]
        b = [self.bm.verts.new((x, y, z1)) for (x, y) in prof]
        n = len(prof)
        faces = [self._face([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]], mat, colour) for i in range(n)]
        ca = self._face(a[::-1], mat, colour)
        faces += [ca, self._face(b, mat, colour)]
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        if not back:
            self._kill([ca])
        return faces

    def box(self, x0, x1, y0, y1, z0, z1, mat, colour=WHITE, back=False, bottom=True, top=True):
        prof = [(z0, y0), (z1, y0), (z1, y1), (z0, y1)]
        fs = self.prism(prof, x0, x1, mat, colour, caps=True, back=back, top=top)
        if not bottom:
            self._kill([f for f in fs if f.is_valid and f.normal.y < -0.95])

    def lathe(self, prof, cx, cz, segs, mat, colour=WHITE, star=0.0, phase=0.0, sy=1.0):
        """A profile (r, y) turned round a vertical axis at (cx, cz): closed at both ends; star > 0 flutes it."""
        rings = []
        for (r, y) in prof:
            ring = []
            for k in range(segs):
                t = phase + 2 * math.pi * k / segs
                rr = r * (1 - star if (k % 2 and star) else 1)
                ring.append(self.bm.verts.new((cx + rr * math.cos(t), y, cz + rr * math.sin(t) * sy)))
            rings.append(ring)
        faces = []
        for i in range(len(rings) - 1):
            for k in range(segs):
                q = [rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]]
                faces.append(self._face(q, mat, colour))
        if prof[0][0] > 0:
            faces.append(self._face(rings[0], mat, colour))
        if prof[-1][0] > 0:
            faces.append(self._face(rings[-1], mat, colour))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return faces

    def tube(self, p0, p1, r, segs, mat, colour=WHITE):
        """A capped cylinder from p0 to p1 (any direction)."""
        p0, p1 = Vector(p0), Vector(p1)
        ax = (p1 - p0).normalized()
        u = ax.cross(Vector((0, 1, 0)) if abs(ax.y) < 0.9 else Vector((1, 0, 0))).normalized()
        v = ax.cross(u)
        ra, rb = [], []
        for k in range(segs):
            t = 2 * math.pi * k / segs
            o = u * (r * math.cos(t)) + v * (r * math.sin(t))
            ra.append(self.bm.verts.new(p0 + o))
            rb.append(self.bm.verts.new(p1 + o))
        faces = [self._face([ra[k], ra[(k + 1) % segs], rb[(k + 1) % segs], rb[k]], mat, colour) for k in range(segs)]
        faces += [self._face(ra[::-1], mat, colour), self._face(rb, mat, colour)]
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)

    def quadv(self, pts, mat, colour=WHITE, uvs=None, flip=False):
        vs = [self.bm.verts.new(p) for p in (pts[::-1] if flip else pts)]
        f = self._face(vs, mat, colour)
        if uvs:
            self.uvfix[f] = uvs[::-1] if flip else uvs
        return f

    def _kill(self, faces):
        faces = [f for f in set(faces) if f.is_valid]
        for f in faces:
            self.col.pop(f, None)
            self.uvfix.pop(f, None)
        bmesh.ops.delete(self.bm, geom=faces, context="FACES_ONLY")

    def finish(self):
        bm = self.bm
        bm.normal_update()
        uv = bm.loops.layers.uv.new("UVMap")
        cl = bm.loops.layers.color.new("Col")
        for f in bm.faces:
            mat = MATS[f.material_index]
            tile = TILE[mat]
            n = f.normal
            c = self.col.get(f, (1, 1, 1))
            k = 0.72 if n.y < -0.5 else (0.9 if abs(n.y) < 0.5 and n.z < -0.5 else 1.0)
            fix = self.uvfix.get(f)
            for i, lp in enumerate(f.loops):
                p = lp.vert.co
                if fix:
                    lp[uv].uv = fix[i]
                elif abs(n.x) >= max(abs(n.y), abs(n.z)):
                    lp[uv].uv = (p.z / tile, p.y / tile)
                elif abs(n.y) >= abs(n.z):
                    lp[uv].uv = (p.x / tile, p.z / tile)
                else:
                    lp[uv].uv = (p.x / tile, p.y / tile)
                lp[cl] = (c[0] * k, c[1] * k, c[2] * k, 1.0)
        # three (x, y, z) -> Blender (x, -z, y): a rotation, so the windings hold.
        for v in bm.verts:
            x, y, z = v.co
            v.co = (x, -z, y)
        flags = [f in self.smoothf for f in bm.faces]
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        for m in MATS:
            me.materials.append(_mat[m])
        for i, p in enumerate(me.polygons):
            p.use_smooth = flags[i]
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


PIECES = []


def piece(fn):
    PIECES.append(fn)
    return fn


def rlathe(p, prof, cx, cz, segs, mat, colour=WHITE, star=0.0, phase=0.0):
    p.round = True
    f = p.lathe(prof, cx, cz, segs, mat, colour, star=star, phase=phase)
    p.round = False
    return f


def rtube(p, a, b, r, segs, mat, colour=WHITE):
    p.round = True
    p.tube(a, b, r, segs, mat, colour)
    p.round = False


def ring(p, y, r, h, t, segs, mat, colour=WHITE):
    """A band round a vertical axis: radius r, height h, standing t proud (a hoop, a collar)."""
    rlathe(p, [(r + t, y), (r + t, y + h)], 0, 0, segs, mat, colour)


IRON = 0x2A2826
STEEL = 0x55585A
TIN = 0x7A7C78
CLAY = 0xA4603E
SOOT = 0x141210


# =========================================================================== masonry

@piece
def coping():
    """A saddleback coping stone 1 m long (0.98, the joint between), 0.46 across: its ridge sheds the rain both ways,
    its edges square. The map lays them end to end along every parapet and stretches them to its thickness."""
    p = Piece("coping")
    prof = [(-0.23, 0.0), (0.23, 0.0), (0.23, 0.065), (0.0, 0.125), (-0.23, 0.065)]
    p.prism(prof, -0.49, 0.49, "stone", back=True)
    return p


@piece
def chimney_cap():
    """A chimney stack's top for a 1 x 1 m stack (stretched): two corbelled brick courses, then a stone cap with a
    wash, its edge dripping, and the flaunching (mortar) round where the pots stand. Stands on the stack's top."""
    p = Piece("chimney_cap")
    p.box(-0.53, 0.53, 0.0, 0.075, -0.53, 0.53, "brick", back=True, bottom=False)
    p.box(-0.56, 0.56, 0.075, 0.15, -0.56, 0.56, "brick", 0xE6DCD4, back=True)
    p.box(-0.6, 0.6, 0.15, 0.22, -0.6, 0.6, "stone", back=True)
    # The wash: a low pyramid on the cap.
    bm = p.bm
    c = [bm.verts.new(v) for v in ((-0.6, 0.22, -0.6), (0.6, 0.22, -0.6), (0.6, 0.22, 0.6), (-0.6, 0.22, 0.6))]
    t = [bm.verts.new(v) for v in ((-0.42, 0.28, -0.42), (0.42, 0.28, -0.42), (0.42, 0.28, 0.42), (-0.42, 0.28, 0.42))]
    faces = []
    for i in range(4):
        j = (i + 1) % 4
        faces.append(p._face([c[i], c[j], t[j], t[i]], "stone", 0xE8E4DC))
    faces.append(p._face(t[::-1], "stone", 0xB8B0A4))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        f.normal_update()
        if f.normal.y < 0:
            f.normal_flip()
    return p


@piece
def pot():
    """A clay chimney pot (0.47 m): a splayed foot set in the flaunching, the barrel, a rolled rim, soot inside."""
    p = Piece("pot")
    rlathe(p, [(0.13, 0.0), (0.095, 0.08), (0.093, 0.4), (0.116, 0.47), (0.075, 0.43)], 0, 0, 6, "paint", CLAY)
    rlathe(p, [(0.0, 0.432), (0.076, 0.432)], 0, 0, 6, "paint", SOOT)
    return p


@piece
def cornice_run():
    """A stairhead's tin cornice, 1 m (stretched), on the wall at z = 0: a fillet, the cyma, the drip at its crown."""
    p = Piece("cornice_run")
    prof = [(0.0, 0.0), (0.035, 0.0), (0.035, 0.09), (0.06, 0.12), (0.1, 0.17), (0.13, 0.2), (0.15, 0.22), (0.15, 0.27), (0.0, 0.27)]
    p.prism(prof, -0.5, 0.5, "metal", TIN, caps=True)
    return p


# =========================================================================== the water tower

@piece
def tank():
    """A water tower as the roofs of New York have them (6 m, a 2.9 m tank; stretched to its solid): four steel legs on
    plates, braced with rods; the steel grillage and timber deck it stands on; the tank of cedar staves (a groove at
    each joint) held by round iron hoops; its conical roof with a lip, a hatch and a finial; the ladder up its side; the
    outlet pipe down to the roof."""
    p = Piece("tank")
    LEG = 1.05
    H_LEG = 2.52
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * LEG, sz * LEG
            # a steel column (boxed)
            p.box(x - 0.07, x + 0.07, 0.02, H_LEG, z - 0.07, z + 0.07, "metal", STEEL, back=True, bottom=False)
            p.box(x - 0.13, x + 0.13, 0.0, 0.02, z - 0.13, z + 0.13, "metal", IRON, back=True)
    # Cross bracing (rods with a turnbuckle) on each side, and a girt half way up.
    sides = [((-LEG, -LEG), (LEG, -LEG)), ((LEG, -LEG), (LEG, LEG)), ((LEG, LEG), (-LEG, LEG)), ((-LEG, LEG), (-LEG, -LEG))]
    for (ax, az), (bx, bz) in sides:
        for (y0, y1) in ((0.25, 1.25), (1.35, 2.35)):
            rtube(p, (ax, y0, az), (bx, y1, bz), 0.016, 3, "metal", IRON)
            rtube(p, (ax, y1, az), (bx, y0, bz), 0.016, 3, "metal", IRON)
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        dx, dz = (bx - ax), (bz - az)
        L = math.hypot(dx, dz)
        if abs(dx) > abs(dz):
            p.box(ax if ax < bx else bx, ax if ax > bx else bx, 1.27, 1.33, mz - 0.03, mz + 0.03, "metal", STEEL, back=True)
        else:
            p.box(mx - 0.03, mx + 0.03, 1.27, 1.33, min(az, bz), max(az, bz), "metal", STEEL, back=True)
    # The grillage: two main beams, joists across, the deck of planks with gaps.
    for sz in (-1, 1):
        p.box(-1.3, 1.3, H_LEG, H_LEG + 0.16, sz * LEG - 0.06, sz * LEG + 0.06, "metal", STEEL, back=True)
    for k in range(4):
        x = -1.35 + 2.7 * k / 3
        p.box(x - 0.05, x + 0.05, H_LEG + 0.16, H_LEG + 0.26, -1.4, 1.4, "wood", 0xB8A890, back=True)
    for k in range(7):
        z = -1.5 + 3.0 * (k + 0.5) / 7
        p.box(-1.5, 1.5, H_LEG + 0.26, H_LEG + 0.3, z - 0.2, z + 0.2, "wood", 0xC8B8A0 if k % 3 else 0xA89880, back=True)
    # The tank: staves (a groove every joint: the ring alternates a hair in), hoops, the chime at its foot.
    y0 = H_LEG + 0.3
    TH = 2.5
    rlathe(p, [(0.0, y0), (1.42, y0), (1.44, y0 + 0.08), (1.4, y0 + TH)], 0, 0, 18, "wood", 0xD8C8B0, star=0.006)
    for k in range(4):
        ring(p, y0 + 0.22 + k * (TH - 0.5) / 3, 1.425 - 0.012 * k, 0.05, 0.018, 18, "metal", IRON)
    # The roof: a lip over the staves, the cone, its hatch, the finial.
    ry = y0 + TH
    rlathe(p, [(0.0, ry - 0.02), (1.52, ry - 0.02), (1.52, ry + 0.05), (0.12, ry + 0.82), (0.0, ry + 0.84)], 0, 0, 14, "paint", 0x5A524A)
    rlathe(p, [(0.0, ry + 0.84), (0.05, ry + 0.84), (0.045, ry + 0.98), (0.07, ry + 1.02), (0.0, ry + 1.1)], 0, 0, 8, "metal", IRON)
    p.box(-0.25, 0.25, ry + 0.3, ry + 0.4, 0.75, 1.15, "paint", 0x4A443E, back=True)
    # The ladder up its side (+z): from the deck to the roof's lip, hooped over the top.
    for sx in (-0.2, 0.2):
        rtube(p, (sx, 0.0, 1.55), (sx, ry + 0.5, 1.55), 0.02, 4, "metal", IRON)
    k = 0
    y = 0.3
    while y < ry + 0.4:
        rtube(p, (-0.2, y, 1.55), (0.2, y, 1.55), 0.012, 3, "metal", IRON)
        y += 0.42
        k += 1
    # The outlet: a pipe from the tank's floor to the roof, its valve wheel.
    rtube(p, (0.35, 0.0, 0.2), (0.35, y0 + 0.02, 0.2), 0.07, 8, "metal", STEEL)
    ring(p, 1.0, 0.07, 0.06, 0.02, 8, "metal", IRON)
    rtube(p, (0.35, 1.0, 0.2), (0.35, 1.0, 0.45), 0.02, 5, "metal", IRON)
    rlathe(p, [(0.14, 0.985), (0.16, 0.985), (0.16, 1.015), (0.14, 1.015)], 0.35, 0.45, 10, "metal", 0x6A2A20)
    return p


# =========================================================================== glass, tin and pipes

@piece
def skylight():
    """A hipped skylight on its curb (2.4 x 1.8 m, 0.7 high: stretched): the wooden curb with tin flashing, the glass
    (grimy, wired: dark), iron glazing bars down each slope, the ridge cap, a vent flap on the ridge."""
    p = Piece("skylight")
    L, D, C, H = 2.4, 1.8, 0.35, 0.7
    p.box(-L / 2, L / 2, 0.0, C, -D / 2, D / 2, "wood", 0xC8C0B4, back=True, bottom=False)
    p.box(-L / 2 - 0.04, L / 2 + 0.04, 0.0, 0.1, -D / 2 - 0.04, D / 2 + 0.04, "metal", TIN, back=True, bottom=False)
    p.box(-L / 2 - 0.02, L / 2 + 0.02, C - 0.03, C + 0.02, -D / 2 - 0.02, D / 2 + 0.02, "metal", IRON, back=True, bottom=False)
    bm = p.bm
    r0, r1 = -L / 2 + D / 2, L / 2 - D / 2
    e = [bm.verts.new(v) for v in ((-L / 2, C + 0.02, -D / 2), (L / 2, C + 0.02, -D / 2), (L / 2, C + 0.02, D / 2), (-L / 2, C + 0.02, D / 2))]
    r = [bm.verts.new(v) for v in ((r0, H, 0.0), (r1, H, 0.0))]
    G = 0x3A4A52
    faces = [p._face([e[0], e[1], r[1], r[0]], "paint", G), p._face([e[2], e[3], r[0], r[1]], "paint", G),
             p._face([e[1], e[2], r[1]], "paint", G), p._face([e[3], e[0], r[0]], "paint", G)]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        f.normal_update()
        if f.normal.y < 0:
            f.normal_flip()
    # Glazing bars: from the ridge to the eaves, every 0.3 m, a hair over the glass.
    n = 5
    for k in range(n + 1):
        x = -L / 2 + 0.05 + (L - 0.1) * k / n
        rx = min(max(x, r0), r1)
        for sz in (-1, 1):
            rtube(p, (rx, H + 0.012, 0.0), (x, C + 0.035, sz * (D / 2 - 0.01)), 0.016, 3, "metal", IRON)
    for (ex, rx) in ((-L / 2, r0), (L / 2, r1)):
        for sz in (-1, 1):
            rtube(p, (rx, H + 0.015, 0.0), (ex, C + 0.035, sz * D / 2), 0.02, 4, "metal", IRON)
        rtube(p, (rx, H + 0.012, 0.0), (ex, C + 0.035, 0.0), 0.014, 4, "metal", IRON)
    rtube(p, (r0 - 0.02, H + 0.02, 0.0), (r1 + 0.02, H + 0.02, 0.0), 0.03, 6, "metal", IRON)
    p.box(-0.3, 0.3, H, H + 0.12, -0.12, 0.12, "metal", TIN, back=True, bottom=False)
    return p


@piece
def vent():
    """A mushroom vent (1.1 m): a flashed boot, the pipe, a collar, the cap on its standoffs."""
    p = Piece("vent")
    rlathe(p, [(0.42, 0.0), (0.42, 0.03), (0.2, 0.16)], 0, 0, 8, "metal", TIN)
    rlathe(p, [(0.19, 0.0), (0.19, 0.8)], 0, 0, 8, "metal", 0xB8BAB4)
    ring(p, 0.45, 0.19, 0.05, 0.015, 8, "metal", 0x8A8C88)
    rlathe(p, [(0.0, 0.84), (0.38, 0.84), (0.38, 0.9), (0.2, 1.04), (0.0, 1.1)], 0, 0, 10, "metal", 0xB0B2AC)
    for k in range(3):
        a = 2 * math.pi * k / 3
        rtube(p, (0.16 * math.cos(a), 0.76, 0.16 * math.sin(a)), (0.3 * math.cos(a), 0.86, 0.3 * math.sin(a)), 0.012, 4, "metal", IRON)
    return p


@piece
def gooseneck():
    """A gooseneck vent (1.0 m): a pipe up from its boot, bent over and down so the rain can't get in, a wire screen."""
    p = Piece("gooseneck")
    rlathe(p, [(0.3, 0.0), (0.3, 0.02), (0.13, 0.12)], 0, 0, 8, "metal", TIN)
    R = 0.12
    rtube(p, (0.0, 0.0, 0.0), (0.0, 0.72, 0.0), R, 6, "metal", 0x9A9C98)
    bend = 0.22
    prev = None
    for k in range(5):
        a = math.pi * k / 4
        pt = (bend - bend * math.cos(a), 0.72 + bend * math.sin(a), 0.0)
        if prev:
            rtube(p, prev, pt, R, 6, "metal", 0x9A9C98)
        prev = pt
    rtube(p, (2 * bend, 0.72, 0.0), (2 * bend, 0.55, 0.0), R, 6, "metal", 0x9A9C98)
    rlathe(p, [(0.0, 0.0), (R + 0.01, 0.0)], 2 * bend, 0.0, 6, "metal", SOOT)
    p.bm.verts.ensure_lookup_table()
    return p


@piece
def stack():
    """A soil stack through the roof (0.8 m): its lead boot, the cast-iron pipe, a hood on top."""
    p = Piece("stack")
    rlathe(p, [(0.2, 0.0), (0.2, 0.015), (0.07, 0.14)], 0, 0, 8, "metal", 0x6A6C6A)
    rlathe(p, [(0.055, 0.0), (0.055, 0.7)], 0, 0, 6, "metal", IRON)
    rlathe(p, [(0.0, 0.66), (0.12, 0.66), (0.12, 0.7), (0.0, 0.81)], 0, 0, 6, "metal", 0x3A3A38)
    return p


@piece
def hatch():
    """A roof scuttle (0.9 m square): its tin-clad curb, the lid, two hinges, a hasp."""
    p = Piece("hatch")
    p.box(-0.45, 0.45, 0.0, 0.32, -0.45, 0.45, "metal", TIN, back=True, bottom=False)
    p.box(-0.5, 0.5, 0.32, 0.38, -0.5, 0.5, "metal", 0x8A8C86, back=True)
    for x in (-0.25, 0.25):
        p.box(x - 0.06, x + 0.06, 0.3, 0.37, -0.52, -0.49, "metal", IRON, back=True)
    p.box(-0.04, 0.04, 0.22, 0.36, 0.5, 0.52, "metal", IRON, back=True)
    return p


@piece
def aerial():
    """A wireless aerial on its mast (4.4 m): a pipe in a clamp on a timber foot, three crossbars of elements on
    porcelain insulators, a spreader for the long wire. The map runs the wires."""
    p = Piece("aerial")
    p.box(-0.35, 0.35, 0.0, 0.1, -0.12, 0.12, "wood", 0x8A7A64, back=True)
    p.box(-0.06, 0.06, 0.1, 0.4, -0.06, 0.06, "metal", IRON, back=True)
    rtube(p, (0.0, 0.1, 0.0), (0.0, 4.4, 0.0), 0.022, 6, "metal", 0x3A3A3A)
    for (y, l) in ((3.8, 1.8), (3.3, 1.4), (2.8, 1.0)):
        rtube(p, (-l / 2, y, 0.0), (l / 2, y, 0.0), 0.009, 4, "metal", 0x3A3A3A)
        for s in (-1, 1):
            rlathe(p, [(0.0, y - 0.04), (0.022, y), (0.0, y + 0.04)], s * 0.08, 0.0, 5, "paint", 0xD8D4C8)
    rtube(p, (0.0, 4.2, -0.4), (0.0, 4.2, 0.4), 0.012, 4, "metal", 0x3A3A3A)
    return p


# =========================================================================== the pigeon coop

@piece
def coop():
    """A pigeon coop (2.6 x 2.2 x 1.8 m: stretched): on legs, the floor half a metre up; plank walls on three sides,
    the front of wire mesh in a frame with its door; a landing board and the trap over it; a lean-to roof of tarred
    boards falling to the back, its eaves out over the walls."""
    p = Piece("coop")
    L, D, H = 2.6, 2.2, 1.8
    F = 0.5
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.box(sx * (L / 2 - 0.1) - 0.04, sx * (L / 2 - 0.1) + 0.04, 0.0, F, sz * (D / 2 - 0.1) - 0.04, sz * (D / 2 - 0.1) + 0.04, "wood", 0x6A5A48, back=True)
    p.box(-L / 2, L / 2, F, F + 0.05, -D / 2, D / 2, "wood", 0xA89880, back=True)
    top_f, top_b = H, H - 0.3  # the roof falls from the front (+z) to the back
    # Plank walls: back and sides, boards upright with a finger's gap, battens across.
    n = 10
    for k in range(n):
        x = -L / 2 + L * (k + 0.5) / n
        tone = 0xC8B8A0 if k % 3 else 0xA89880
        p.box(x - L / n / 2 + 0.006, x + L / n / 2 - 0.006, F + 0.05, top_b, -D / 2, -D / 2 + 0.025, "wood", tone, back=True)
    m = 8
    for sx in (-1, 1):
        for k in range(m):
            z = -D / 2 + D * (k + 0.5) / m
            h = top_b + (top_f - top_b) * (z + D / 2) / D
            tone = 0xC0B098 if k % 4 else 0x9A8A74
            p.box(sx * L / 2 - 0.0125, sx * L / 2 + 0.0125, F + 0.05, h, z - D / m / 2 + 0.006, z + D / m / 2 - 0.006, "wood", tone, back=True)
    for y in (F + 0.3, top_b - 0.2):
        p.box(-L / 2 + 0.03, L / 2 - 0.03, y, y + 0.08, -D / 2 + 0.025, -D / 2 + 0.045, "wood", 0x8A7A64, back=True)
    # The front: a frame, the mesh (wires both ways), the door in it.
    fz = D / 2
    for x in (-L / 2 + 0.04, -0.35, 0.35, L / 2 - 0.04):
        p.box(x - 0.04, x + 0.04, F + 0.05, top_f, fz - 0.05, fz, "wood", 0x9A8A74, back=True)
    for y in (F + 0.05, F + 0.4, top_f - 0.08):
        p.box(-L / 2, L / 2, y, y + 0.06, fz - 0.05, fz, "wood", 0x9A8A74, back=True)
    for k in range(int(L / 0.11)):
        x = -L / 2 + 0.05 + k * 0.11
        p.box(x - 0.0025, x + 0.0025, F + 0.4, top_f - 0.08, fz - 0.03, fz - 0.025, "metal", 0x8A8A84, back=True)
    for k in range(int((top_f - F - 0.5) / 0.11)):
        y = F + 0.45 + k * 0.11
        p.box(-L / 2, L / 2, y - 0.0025, y + 0.0025, fz - 0.035, fz - 0.03, "metal", 0x8A8A84, back=True)
    # The landing board and the trap's hood over it, on the front at the top.
    p.box(-0.5, 0.5, top_f - 0.45, top_f - 0.42, fz, fz + 0.3, "wood", 0xB0A088, back=True)
    p.box(-0.5, 0.5, top_f - 0.18, top_f - 0.15, fz, fz + 0.2, "wood", 0x8A7A64, back=True)
    # The roof: tarred boards, a lean-to with eaves all round.
    bm = p.bm
    e = 0.15
    a = [bm.verts.new(v) for v in ((-L / 2 - e, top_b - 0.03, -D / 2 - e), (L / 2 + e, top_b - 0.03, -D / 2 - e),
                                   (L / 2 + e, top_f + 0.03, D / 2 + e), (-L / 2 - e, top_f + 0.03, D / 2 + e))]
    b = [bm.verts.new((v.co.x, v.co.y + 0.04, v.co.z)) for v in a]
    faces = [p._face(b, "paint", 0x3A3634), p._face(a[::-1], "paint", 0x2A2624)]
    for i in range(4):
        j = (i + 1) % 4
        faces.append(p._face([a[i], a[j], b[j], b[i]], "paint", 0x2E2A28))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return p


# =========================================================================== build, export, manifest

def main():
    obs = []
    stats = {}
    for fn in PIECES:
        pc = fn()
        ob = pc.finish()
        obs.append(ob)
        tris = {}
        for poly in ob.data.polygons:
            m = MATS[poly.material_index]
            tris[m] = tris.get(m, 0) + len(poly.vertices) - 2
        lo = [min((v.co[i] for v in ob.data.vertices), default=0) for i in range(3)]
        hi = [max((v.co[i] for v in ob.data.vertices), default=0) for i in range(3)]
        stats[ob.name] = {"tris": tris, "min": [lo[0], lo[2], -hi[1]], "max": [hi[0], hi[2], -lo[1]]}
    bpy.ops.object.select_all(action="SELECT")
    path = os.path.join(OUT, "roofkit.glb")
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_materials="EXPORT",
              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_extras=False,
              export_animations=False, export_yup=True)
    try:
        bpy.ops.export_scene.gltf(export_vertex_color="ACTIVE", **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(export_colors=True, **kw)
    total = sum(sum(s["tris"].values()) for s in stats.values())
    print(f"ROOFKIT {len(obs)} pieces, {total} tris, {os.path.getsize(path) / 1024:.0f} KB -> {path}")
    for n, s in stats.items():
        print(f"  {n}: {s['tris']}  {[round(v, 2) for v in s['min']]}..{[round(v, 2) for v in s['max']]}")
    lines = [
        "// Generated by tools/blender/whitlock_roofkit.py: do not edit. The roof kit's pieces (public/models/whitlock/roofkit.glb):",
        "// triangles per material and bounds (three's frame, metres), for the fallback boxes and the budget test.",
        "export const ROOF_PIECES = {",
    ]
    for n, s in stats.items():
        tri = ", ".join(f"{k}: {v}" for k, v in sorted(s["tris"].items()))
        mn = ", ".join(f"{v:.3f}" for v in s["min"])
        mx = ", ".join(f"{v:.3f}" for v in s["max"])
        lines.append(f"  {n}: {{ tris: {{ {tri} }}, min: [{mn}], max: [{mx}] }},")
    lines.append("} as const;")
    lines.append("")
    lines.append("export type RoofPiece = keyof typeof ROOF_PIECES;")
    lines.append("")
    with open(TS, "w", newline="\n") as fh:
        fh.write("\n".join(lines))


main()
