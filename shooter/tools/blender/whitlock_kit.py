"""
The Whitlock's facade kit (map 3, spec 0055 "As built"): the period pieces Linden Avenue's fronts are dressed with,
modelled in Blender, one GLB of named pieces.

    blender -b --factory-startup -P tools/blender/whitlock_kit.py

Writes public/models/whitlock/kit.glb (Draco) and src/.../map/whitlock/whitlock-kit-pieces.ts (each piece's triangles
per material and its bounds, for the map's budget test). Each piece is one object at the origin, in three's frame:
x along the wall (left to right seen from outside), y up, +z out of the wall (-Y here); the wall's face is z = 0.
Materials are by name only (stone, brick, paint, metal, wood, sign): the map puts its own shared ones on, so every
piece merges into the zone batches it is placed in (no new draw calls). Tintable parts are white in their vertex
colours (the map multiplies the building's colour in); faces turned down are a little darker (cheap occlusion).
UVs are in metres over 2 (stone and wood) or 4 (brick), as the map's own; the awning's run 0..1 over the piece
(the map remaps them onto its stripes).
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "whitlock")
TS = os.path.join(ROOT, "src", "app", "features", "game", "engine", "map", "whitlock", "whitlock-kit-pieces.ts")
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

    def _face(self, verts, mat, colour):
        f = self.bm.faces.new(verts)
        f.material_index = MATS.index(mat)
        self.col[f] = srgb(colour)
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
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        for m in MATS:
            me.materials.append(_mat[m])
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


PIECES = []


def piece(fn):
    PIECES.append(fn)
    return fn


# =========================================================================== cornices

# The main cornice's profile (z out, y up), closed along the wall: frieze, astragal, bed mould, the dentils' band,
# the corona's soffit and drip, the corona, a cyma, the top (seen from the roofs).
CORNICE = [
    (0.0, 0.0), (0.07, 0.0), (0.07, 0.3), (0.11, 0.34), (0.17, 0.42), (0.17, 0.53), (0.5, 0.555), (0.53, 0.58),
    (0.53, 0.71), (0.6, 0.78), (0.64, 0.86), (0.64, 0.9), (0.0, 0.9),
]
# A console bracket (modillion) in side view, under the corona: tall at the wall, scrolled out under the soffit.
CONSOLE = [(0.07, 0.04), (0.14, 0.07), (0.15, 0.22), (0.22, 0.37), (0.4, 0.44), (0.5, 0.49), (0.5, 0.555), (0.07, 0.555)]


@piece
def cornice():
    """2.4 m of the rich cornice: the run, a console every 1.2 m, dentils between them (front and underside only)."""
    p = Piece("cornice")
    p.prism(CORNICE, -1.2, 1.2, "stone", caps=False)
    for c in (-0.6, 0.6):
        p.prism(CONSOLE, c - 0.075, c + 0.075, "stone")
    for x in (-1.06, -0.88, -0.32, -0.14, 0.14, 0.32, 0.88, 1.06):
        p.box(x - 0.03, x + 0.03, 0.42, 0.53, 0.17, 0.25, "stone", top=False, back=False)
    return p


@piece
def cornice_cap():
    """The cornice's end, its profile filled (placed at each end of a run, mirrored for the left)."""
    p = Piece("cornice_cap")
    vs = [p.bm.verts.new((0.0, y, z)) for (z, y) in CORNICE]
    f = p._face(vs, "stone", WHITE)
    f.normal_update()
    if f.normal.x < 0:
        f.normal_flip()
    return p


CORNICE_B = [(0.0, 0.0), (0.05, 0.0), (0.05, 0.38), (0.12, 0.44), (0.36, 0.47), (0.38, 0.5), (0.38, 0.6), (0.42, 0.68), (0.0, 0.68)]
CONSOLE_B = [(0.05, 0.06), (0.12, 0.12), (0.14, 0.3), (0.3, 0.42), (0.36, 0.47), (0.05, 0.47)]


@piece
def cornice_b():
    """1.5 m of the plainer pressed-metal cornice (the far side's tenements): frieze panels, one bracket."""
    p = Piece("cornice_b")
    p.prism(CORNICE_B, -0.75, 0.75, "stone", caps=False)
    p.prism(CONSOLE_B, -0.06, 0.06, "stone")
    for x in (-0.42, 0.42):
        p.box(x - 0.26, x + 0.26, 0.1, 0.3, 0.05, 0.075, "stone", top=False)
    return p


@piece
def cornice_b_cap():
    p = Piece("cornice_b_cap")
    vs = [p.bm.verts.new((0.0, y, z)) for (z, y) in CORNICE_B]
    f = p._face(vs, "stone", WHITE)
    f.normal_update()
    if f.normal.x < 0:
        f.normal_flip()
    return p


# =========================================================================== windows



@piece
def sill():
    """A stone sill 1 m long (the map stretches it): its weathered top falls to a nosing, a drip under it."""
    p = Piece("sill")
    prof = [(-0.2, 0.0), (0.0, 0.0), (0.095, -0.02), (0.095, -0.07), (0.07, -0.085), (-0.2, -0.085)]
    p.prism(prof, -0.5, 0.5, "stone", back=True)
    return p


@piece
def lintel_flat():
    """A flat stone lintel, 1 m (stretched) by 0.24, 5 cm proud, its top weathered back."""
    p = Piece("lintel_flat")
    p.prism([(0.0, 0.0), (0.05, 0.0), (0.05, 0.2), (0.025, 0.24), (0.0, 0.24)], -0.5, 0.5, "stone")
    return p


@piece
def lintel_key():
    """A lintel with a keystone standing proud of it, wider at the top."""
    p = Piece("lintel_key")
    p.prism([(0.0, 0.0), (0.05, 0.0), (0.05, 0.2), (0.025, 0.24), (0.0, 0.24)], -0.5, 0.5, "stone")
    p.prism_z([(-0.07, -0.04), (0.07, -0.04), (0.1, 0.3), (-0.1, 0.3)], 0.0, 0.09, "stone")
    return p


HOOD = [(0.0, 0.0), (0.05, 0.0), (0.05, 0.16), (0.1, 0.19), (0.15, 0.27), (0.15, 0.31), (0.0, 0.31)]


@piece
def lintel_hood():
    """A hood mould over a window (the parlour floor's): a small cornice on two consoles, 1 m between them."""
    p = Piece("lintel_hood")
    p.prism(HOOD, -0.58, 0.58, "stone")
    for x in (-0.53, 0.53):
        p.prism([(0.0, -0.32), (0.07, -0.28), (0.09, -0.08), (0.11, 0.0), (0.0, 0.0)], x - 0.045, x + 0.045, "stone")
    return p


@piece
def arch():
    """A jack arch of fanned brick headers over a window (1 m span, stretched), a stone keystone at its middle."""
    p = Piece("arch")
    n = 8
    # flat (a jack arch): the windows' heads are square, so the arch sits right on them
    rise, d = 0.0, 0.025
    xs = [-0.56 + 1.12 * i / n for i in range(n + 1)]
    lo = [(x, rise * (1 - (x / 0.56) ** 2)) for x in xs]
    # the joints radial: each header fans out from the arch's centre a little
    hi = [(x * 1.12, y + 0.26) for (x, y) in lo]
    for i in range(n):
        if i in (n // 2 - 1, n // 2):
            continue  # the keystone's place
        (a, b), (c, e) = lo[i], lo[i + 1]
        (f, g), (h, k) = hi[i], hi[i + 1]
        tone = 0xE2D2C8 if i % 2 else WHITE
        p.quadv([(a, b, d), (c, e, d), (h, k, d), (f, g, d)], "brick", tone)
        p.quadv([(a, b, 0.0), (c, e, 0.0), (c, e, d), (a, b, d)], "brick", tone)
        p.quadv([(f, g, d), (h, k, d), (h, k, 0.0), (f, g, 0.0)], "brick", tone)
    p.prism_z([(-0.14, rise - 0.03), (0.14, rise - 0.03), (0.17, rise + 0.32), (-0.17, rise + 0.32)], 0.0, 0.06, "stone")
    return p


# =========================================================================== shopfronts

@piece
def col_shaft():
    """A cast-iron column's shaft, fluted, 1 m (stretched to the shop's height less base and capital)."""
    p = Piece("col_shaft")
    p.lathe([(0.11, 0.0), (0.11, 1.0)], 0, 0.1, 12, "metal", star=0.12)
    return p


@piece
def col_base():
    """Its base: a square plinth and two tori (0.42 m)."""
    p = Piece("col_base")
    p.box(-0.17, 0.17, 0.0, 0.2, -0.07, 0.27, "metal", bottom=False)
    p.lathe([(0.0, 0.2), (0.165, 0.2), (0.15, 0.28), (0.13, 0.31), (0.11, 0.42), (0.0, 0.42)], 0, 0.1, 10, "metal")
    return p


@piece
def col_cap():
    """Its capital: a necking, the bell flaring to a square abacus (0.4 m)."""
    p = Piece("col_cap")
    p.lathe([(0.0, 0.0), (0.13, 0.04), (0.12, 0.07), (0.19, 0.27), (0.0, 0.27)], 0, 0.1, 10, "metal")
    p.prism([(-0.1, 0.27), (0.3, 0.27), (0.32, 0.34), (0.32, 0.4), (-0.12, 0.4), (-0.12, 0.34)], -0.22, 0.22, "metal", back=True)
    return p


@piece
def bulkhead():
    """The kickplate under a display window, 1 m (stretched) by 0.55: a frame round a raised, bevelled field."""
    p = Piece("bulkhead")
    p.box(-0.5, 0.5, 0.0, 0.55, 0.0, 0.04, "paint")
    p.prism([(0.04, 0.1), (0.06, 0.12), (0.06, 0.43), (0.04, 0.45)], -0.42, 0.42, "paint")
    # the sill board on it, out over the frame
    p.box(-0.52, 0.52, 0.55, 0.6, -0.05, 0.08, "paint")
    return p


@piece
def fascia():
    """The sign board's frame, 1 m (stretched) by 0.62: bed mould under it, the board's stiles, a crown over it."""
    p = Piece("fascia")
    p.prism([(0.0, -0.04), (0.06, -0.04), (0.08, 0.0), (0.08, 0.04), (0.0, 0.04)], -0.5, 0.5, "paint")
    p.prism([(0.0, 0.52), (0.08, 0.52), (0.1, 0.55), (0.14, 0.58), (0.2, 0.6), (0.2, 0.64), (0.0, 0.64)], -0.5, 0.5, "paint")
    return p


@piece
def awning():
    """1 m of a canvas awning (the map strings them along a shop): the slope out from its roller, the valance with two
    scallops, its underside; the roller bar. The canvas's UVs run 0..1 over the piece (u along, v down the slope)."""
    p = Piece("awning")
    out, drop, val = 1.25, 0.62, 0.26
    n = 6
    for i in range(n):
        x0 = -0.5 + i / n
        x1 = -0.5 + (i + 1) / n
        u0, u1 = i / n, (i + 1) / n
        top = [(x0, 0.0, 0.0), (x1, 0.0, 0.0), (x1, -drop, out), (x0, -drop, out)]
        p.quadv(top[::-1], "sign", uvs=[(u0, 1.0), (u1, 1.0), (u1, 0.25), (u0, 0.25)][::-1])
        p.quadv(top, "sign", 0xB0A8A0, uvs=[(u0, 1.0), (u1, 1.0), (u1, 0.25), (u0, 0.25)])
        # the valance: a scallop every half metre (its bottom edge dips between them)
        d0 = val * (0.6 + 0.4 * abs(math.sin(math.pi * 2 * (x0 + 0.5))))
        d1 = val * (0.6 + 0.4 * abs(math.sin(math.pi * 2 * (x1 + 0.5))))
        fr = [(x0, -drop, out), (x1, -drop, out), (x1, -drop - d1, out), (x0, -drop - d0, out)]
        p.quadv(fr[::-1], "sign", uvs=[(u0, 0.25), (u1, 0.25), (u1, 0.25 - d1), (u0, 0.25 - d0)][::-1])
        p.quadv(fr, "sign", 0xB0A8A0, uvs=[(u0, 0.25), (u1, 0.25), (u1, 0.25 - d1), (u0, 0.25 - d0)])
    p.tube((-0.5, 0.02, 0.06), (0.5, 0.02, 0.06), 0.06, 6, "metal", 0x2A2A2A)
    p.tube((-0.5, -drop + 0.02, out - 0.02), (0.5, -drop + 0.02, out - 0.02), 0.018, 4, "metal", 0x2A2A2A)
    return p


@piece
def door_leaf():
    """A panelled door's leaf, 1 m by 1 m (stretched to the door): stiles and rails round two raised lower panels; its
    upper half open (the map glazes it)."""
    p = Piece("door_leaf")
    t = 0.05
    p.box(-0.5, -0.38, 0.0, 1.0, 0.0, t, "paint")
    p.box(0.38, 0.5, 0.0, 1.0, 0.0, t, "paint")
    for (y0, y1) in ((0.0, 0.1), (0.42, 0.5), (0.92, 1.0)):
        p.box(-0.38, 0.38, y0, y1, 0.0, t, "paint")
    p.box(-0.03, 0.03, 0.1, 0.42, 0.0, t, "paint")
    for x in (-0.205, 0.205):
        p.prism([(t, 0.12), (t + 0.012, 0.14), (t + 0.012, 0.38), (t, 0.4)], x - 0.155, x + 0.155, "paint")
    return p


# =========================================================================== the pavement's things

RED = 0x8A1A12


@piece
def hydrant():
    """A New York hydrant: its flange on the kerb, the barrel, the bonnet, the operating nut, two hose nozzles with
    caps on chains and the pumper nozzle to the road."""
    p = Piece("hydrant")
    p.lathe([(0.0, 0.0), (0.17, 0.0), (0.17, 0.05), (0.13, 0.07), (0.12, 0.1), (0.115, 0.52), (0.135, 0.55), (0.135, 0.6),
             (0.11, 0.7), (0.06, 0.78), (0.0, 0.8)], 0, 0, 10, "metal", RED)
    p.lathe([(0.0, 0.79), (0.035, 0.79), (0.035, 0.85), (0.0, 0.85)], 0, 0, 5, "metal", 0x3A2A22)
    for (dx, dz, r, L) in ((1, 0, 0.045, 0.12), (-1, 0, 0.045, 0.12), (0, 1, 0.065, 0.13)):
        a = (dx * 0.1, 0.42, dz * 0.1)
        b = (dx * (0.1 + L), 0.42, dz * (0.1 + L))
        p.tube(a, b, r, 8, "metal", RED)
        c = (dx * (0.1 + L + 0.03), 0.42, dz * (0.1 + L + 0.03))
        p.tube(b, c, r + 0.012, 6, "metal", 0x6A1410)
    return p


@piece
def mailbox():
    """A collection box of the forties (olive drab): the box on its four legs, the rounded top, the pull-down chute,
    the plate on its front."""
    p = Piece("mailbox")
    G = 0x3A4A34
    for x in (-0.19, 0.19):
        for z in (-0.17, 0.17):
            p.box(x - 0.02, x + 0.02, 0.0, 0.3, z - 0.02, z + 0.02, "metal", G)
    p.box(-0.22, 0.22, 0.3, 1.05, -0.2, 0.2, "metal", G)
    arc = [(0.2 * math.cos(t), 1.05 + 0.14 * math.sin(t)) for t in [math.pi * k / 8 for k in range(9)]]
    p.prism([(z, y) for (z, y) in arc], -0.22, 0.22, "metal", G, back=True)
    p.box(-0.15, 0.15, 0.82, 0.95, 0.2, 0.24, "metal", 0x2E3A2A)
    p.box(-0.12, 0.12, 0.5, 0.7, 0.2, 0.215, "metal", 0x8A8A80)
    return p


@piece
def alarm():
    """A fire-alarm post: the fluted iron pedestal, the red box with its pull, the red globe lamp over it."""
    p = Piece("alarm")
    p.box(-0.16, 0.16, 0.0, 0.12, -0.16, 0.16, "metal", RED)
    p.lathe([(0.0, 0.12), (0.11, 0.12), (0.08, 0.2), (0.065, 0.3), (0.065, 1.15), (0.09, 1.2), (0.0, 1.2)], 0, 0, 12, "metal", RED, star=0.1)
    p.box(-0.14, 0.14, 1.2, 1.62, -0.1, 0.1, "metal", RED)
    p.prism([(-0.1, 1.62), (0.1, 1.62), (0.0, 1.7)], -0.15, 0.15, "metal", RED, back=True)
    p.box(-0.06, 0.06, 1.36, 1.46, 0.1, 0.13, "metal", 0xC8B070)
    p.lathe([(0.0, 1.7), (0.03, 1.7), (0.03, 1.9), (0.0, 1.9)], 0, 0, 6, "metal", 0x1A1A1A)
    p.lathe([(0.0, 1.9), (0.06, 1.91), (0.09, 1.98), (0.09, 2.04), (0.06, 2.1), (0.0, 2.12)], 0, 0, 10, "paint", 0xC8281A)
    return p


@piece
def ashcan():
    """A galvanised ash can with its two hoops, handles and its lid on."""
    p = Piece("ashcan")
    G = 0x8A8E8A
    p.lathe([(0.0, 0.0), (0.24, 0.0), (0.247, 0.18), (0.262, 0.195), (0.25, 0.21), (0.256, 0.5), (0.27, 0.515), (0.258, 0.53),
             (0.27, 0.74), (0.285, 0.75), (0.285, 0.77), (0.2, 0.8), (0.0, 0.81)], 0, 0, 10, "metal", G)
    p.box(-0.07, 0.07, 0.81, 0.84, -0.015, 0.015, "metal", G)
    return p


@piece
def crate():
    """A produce crate of slats on corner posts, open at the top (the map stacks them)."""
    p = Piece("crate")
    W, D, H = 0.6, 0.4, 0.32
    for x in (-W / 2, W / 2 - 0.04):
        for z in (-D / 2, D / 2 - 0.04):
            p.box(x, x + 0.04, 0.0, H, z, z + 0.04, "wood")
    for k in range(2):
        y = 0.03 + k * 0.16
        p.box(-W / 2, W / 2, y, y + 0.1, D / 2 - 0.012, D / 2, "wood", back=True)
        p.box(-W / 2, W / 2, y, y + 0.1, -D / 2, -D / 2 + 0.012, "wood", back=True)
        p.box(-W / 2, -W / 2 + 0.012, y, y + 0.1, -D / 2, D / 2, "wood", back=True)
        p.box(W / 2 - 0.012, W / 2, y, y + 0.1, -D / 2, D / 2, "wood", back=True)
    p.box(-W / 2, W / 2, 0.0, 0.015, -D / 2, D / 2, "wood", back=True)
    return p


@piece
def newsstand():
    """A newsdealer's slatted box against a wall, its lid propped, bundles of the evening papers on it."""
    p = Piece("newsstand")
    p.box(-0.45, 0.45, 0.0, 0.85, 0.0, 0.42, "wood", back=False)
    p.box(-0.47, 0.47, 0.85, 0.9, -0.02, 0.46, "wood")
    for k, (x, h) in enumerate(((-0.25, 0.12), (0.05, 0.09), (0.28, 0.14))):
        p.box(x - 0.15, x + 0.15, 0.9, 0.9 + h, 0.08, 0.38, "paint", 0xC8C4B4 if k != 1 else 0xB8B2A0)
        p.box(x - 0.005, x + 0.005, 0.9, 0.9 + h + 0.005, 0.07, 0.39, "paint", 0x6A5A40)
    return p


@piece
def stoop_rail():
    """An iron railing for a door's few steps: newel posts with ball finials, a sloping top rail, balusters (1 m run,
    0.5 m rise, stretched)."""
    p = Piece("stoop_rail")
    I = 0x1A1A1A
    p.box(-0.03, 0.03, 0.0, 1.05, -0.03, 0.03, "metal", I)
    p.lathe([(0.0, 1.05), (0.03, 1.06), (0.045, 1.1), (0.03, 1.14), (0.0, 1.15)], 0, 0, 6, "metal", I)
    p.box(0.97, 1.03, 0.5, 1.55, -0.03, 0.03, "metal", I)
    p.tube((0.0, 0.98, 0.0), (1.0, 1.48, 0.0), 0.022, 6, "metal", I)
    for k in range(1, 6):
        x = k / 6
        p.box(x - 0.008, x + 0.008, 0.5 * x, 0.98 + 0.5 * x, -0.008, 0.008, "metal", I)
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
        # Blender (x, y, z) -> three (x, z, -y)
        stats[ob.name] = {"tris": tris, "min": [lo[0], lo[2], -hi[1]], "max": [hi[0], hi[2], -lo[1]]}
    bpy.ops.object.select_all(action="SELECT")
    path = os.path.join(OUT, "kit.glb")
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_materials="EXPORT",
              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_extras=False,
              export_animations=False, export_yup=True)
    try:
        bpy.ops.export_scene.gltf(export_vertex_color="ACTIVE", **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(export_colors=True, **kw)
    total = sum(sum(s["tris"].values()) for s in stats.values())
    print(f"KIT {len(obs)} pieces, {total} tris, {os.path.getsize(path) / 1024:.0f} KB -> {path}")
    for n, s in stats.items():
        print(f"  {n}: {s['tris']}  {[round(v, 2) for v in s['min']]}..{[round(v, 2) for v in s['max']]}")
    lines = [
        "// Generated by tools/blender/whitlock_kit.py: do not edit. The facade kit's pieces (public/models/whitlock/kit.glb):",
        "// triangles per material and bounds (three's frame, metres), for the fallback boxes and the budget test.",
        "export const KIT_PIECES = {",
    ]
    for n, s in stats.items():
        tri = ", ".join(f"{k}: {v}" for k, v in sorted(s["tris"].items()))
        mn = ", ".join(f"{v:.3f}" for v in s["min"])
        mx = ", ".join(f"{v:.3f}" for v in s["max"])
        lines.append(f"  {n}: {{ tris: {{ {tri} }}, min: [{mn}], max: [{mx}] }},")
    lines.append("} as const;")
    lines.append("")
    lines.append("export type KitPiece = keyof typeof KIT_PIECES;")
    lines.append("")
    with open(TS, "w", newline="\n") as fh:
        fh.write("\n".join(lines))


main()
