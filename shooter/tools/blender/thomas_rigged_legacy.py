"""
Thomas, rigged and animated (spec 0002, revision 3): the Hunyuan3D mesh baked by thomas_hy.py
(images/hunyuan/thomas_baked.glb) gets a skeleton, skin weights, a gun mount in his right hand and the game's animation
clips. The guns themselves are in guns.glb (guns.py, spec 0008); the game hangs the equipped one on `gun_mount`.

    blender -b --factory-startup -P tools/blender/thomas_rigged.py -- out.glb [preview_dir]     (pnpm model:thomas)

Blender: Z up, faces +Y (glTF/three: -Z), right hand on +X, feet at z = 0, 1.86 m. The rest pose holds the SMG, so
anything not animated still aims (long guns: the Thompson, the shotgun). Clips (30 fps, in place; the game moves the root):
  idle, walk, run, crouch, crouch_walk   loops
  jump, dive                             once (dive = forward shootdodge: launch, fly level aiming, land prone, get up)
  shoot                                  recoil, made additive in the game and played over any other clip
  pistol                                 two-handed pistol grip (arms reach forward), additive in the game like shoot
  idle_free, walk_free, run_free         bare-handed: the same captures with their arms (spec 0024)
Walk/run/crouch_walk plant their feet for the stride lengths in STRIDE (metres per cycle), which the game uses to set
playback speed from how fast Thomas actually moves.
"""

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "thomas_rigged.glb")
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None
HERE = os.path.dirname(os.path.abspath(__file__))
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(a, b, v):
    t = clamp((v - a) / (b - a))
    return t * t * (3 - 2 * t)


# =========================================================================== mesh
# Which mesh: thomas (the first, T-posed sheet) or thomas2 (spec 0029: the A-posed sheet, coat open), from THOMAS_SRC.
SRC = os.environ.get("THOMAS_SRC", "thomas3")
A_POSE = SRC != "thomas"
FUSED = SRC == "thomas2"  # its arms came out fused into the coat: they get new sleeves (below)
ARMS_OUT = SRC == "thomas3"  # arms held well out (~40 degrees below horizontal), clear of the coat
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "images", "hunyuan", f"{SRC}_baked.glb"))
body = next(o for o in scene.objects if o.type == "MESH")
for o in list(scene.objects):
    if o is not body:
        bpy.data.objects.remove(o)
body.name = "Thomas"
body.parent = None
body.matrix_world = Matrix.Rotation(math.pi, 4, "Z") @ body.matrix_world  # baked facing -Y; the game wants +Y
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# =========================================================================== A-pose -> T-pose (spec 0029)
# The new sheet has the arms hanging out from the body (clear armpits, clean shoulders). The mesh stays as it is; the
# arm bones are laid along the arms instead (every clip aims bones by direction, so it doesn't mind), and the arm's
# skin is what lies within the arm's angle seen from the shoulder joint.
SH_PIVOT = {}
ARM_DIR = {}
ARM_PTS = {}  # side -> (along, outward x, y, z) of the arm's vertices


def arm_centre(t, half=0.03):
    """The middle of the arm's cross-section t metres down it (both arms, mirrored): outward x, y, z."""
    out = []
    for sx in (1, -1):
        p = ARM_PTS[sx]
        sel = p[np.abs(p[:, 0] - t) < half]
        out.append((sel[:, 1:].min(0) + sel[:, 1:].max(0)) / 2)
    return np.mean(out, 0)


def arm_side(x, z, sx, piv, theta, y=None, arm_y=0.0):
    """How much a vertex belongs to the hanging arm: by its angle below horizontal from the shoulder joint; and,
    given y, near the shoulder only what's within the sleeve's depth (the coat's front and back panels stay put)."""
    rx, rz = x * sx - piv[0], z - piv[1]
    if ARMS_OUT:
        # Arms held out, clear of the coat: arm is what's near the arm's line, outside the torso. (Seen from the
        # shoulder joint, the arm's underside by the armpit is too steep for the angle rule below.)
        t = rx * math.cos(theta) - rz * math.sin(theta)
        d = abs(rx * math.sin(theta) + rz * math.cos(theta))
        return smooth(-0.03, 0.05, t) * (1 - smooth(0.1, 0.13, d)) * smooth(0.2, 0.27, x * sx)
    if rx < -0.04:
        return 0.0
    r = math.hypot(rx, rz)
    phi = math.degrees(math.atan2(-rz, rx))
    edge = math.degrees(theta) + 11
    w = (1 - smooth(edge - 6, edge + 4, phi)) * smooth(0.0, 0.14, r) * smooth(-45, -15, phi)
    if y is not None:
        depth = 0.075 + 0.06 * smooth(0.25, 0.4, r)  # the sleeve, then the whole arm once it hangs clear
        w *= 1 - smooth(depth, depth + 0.04, abs(y - arm_y))
    return w


if A_POSE:
    co = np.array([v.co[:] for v in body.data.vertices])
    for sx in (1, -1):
        side = co[:, 0] * sx
        # Between the hand and the elbow the arm hangs clear of the coat: in each slice, past the first empty gap
        # out from the body is arm. Its centres give the arm's line.
        cen = []
        for z0 in ([] if ARMS_OUT else np.arange(0.88, 1.18, 0.03)):
            row = side[(co[:, 2] > z0) & (co[:, 2] < z0 + 0.03) & (side > 0.15)]
            hist, edges = np.histogram(row, bins=np.arange(0.15, 0.7, 0.02))
            empty = np.nonzero(hist == 0)[0]
            if not len(empty):
                continue
            gap = edges[empty[0] + 1]
            out = row[row > gap]
            if len(out) > 10:
                cen.append(((out.min() + out.max()) / 2, z0 + 0.015))
        if ARMS_OUT:  # the arm's middle, slice by slice across x, where it's clear of the coat
            for x0 in np.arange(0.32, 0.56, 0.02):
                a = co[(side > x0) & (side < x0 + 0.02)]
                cen.append((x0 + 0.01, (a[:, 2].min() + a[:, 2].max()) / 2))
        pts = np.array(cen)
        c = pts.mean(0)
        u = np.linalg.svd(pts - c)[2][0]
        if u[1] > 0:
            u = -u  # pointing down the arm
        print("ARM centres", np.round(pts, 3).tolist())
        # The shoulder joint: up the arm's line to the shoulder's height.
        z_sh = 1.45
        t = (z_sh - c[1]) / u[1]
        piv = c + u * t
        theta = math.atan2(-u[1], u[0])  # below horizontal
        print(f"ARM {'R' if sx > 0 else 'L'} pivot x={piv[0]:.3f} z={piv[1]:.3f} angle={math.degrees(theta):.1f}")
        # The arm is what lies within the arm's angle seen from the shoulder joint (the body's side is steeper).
        ys, reach, pts3 = [], 0.0, []
        for v in body.data.vertices:
            x, y, z = v.co
            if arm_side(x, z, sx, piv, theta) > 0.9:
                ys.append(y)
                t = (x * sx - piv[0]) * u[0] + (z - piv[1]) * u[1]
                reach = max(reach, t)
                pts3.append((t, x * sx, y, z))
        ARM_DIR[sx] = (float(u[0]), float(u[1]), reach, theta)
        ARM_PTS[sx] = np.array(pts3)
        SH_PIVOT["R" if sx > 0 else "L"] = (piv[0], float(np.median(ys)), piv[1])

# Broader shoulders (spec 0028): everything out past the collar, from the shoulder cap down the arm, moves out by
# WIDEN, fading in across the shoulder, so the hanging arms clear the coat. The arm bones move out with it.
WIDEN = 0.0 if A_POSE else 0.035  # the new mesh has real shoulders: none of these fixes
BONE_W = 0.0  # the joints stay put: moving them swung the chest front forward on the hanging arm
for v in body.data.vertices:
    c = v.co
    a = abs(c.x)
    if c.z > 1.22 and a > 0.1:
        # Not the head, and not the chest's front (+y): only the shoulder cap and the arm, so he widens, not bulges.
        f = smooth(0.1, 0.2, a) * smooth(1.22, 1.36, c.z) * (1 - smooth(1.55, 1.62, c.z)) * (1 - smooth(0.0, 0.08, c.y))
        c.x += math.copysign(WIDEN * f, c.x)

# The shoulders sit back in line with the body: the front of each shoulder (the bulge over the chest, +y is his
# front) is pushed back toward his back; the back of the shoulder and the arm past it stay where they are.
SET_BACK = 0.0 if A_POSE else 0.09
for v in body.data.vertices:
    c = v.co
    a = abs(c.x)
    if 1.2 < c.z < 1.66 and 0.1 < a < 0.36:
        f = smooth(0.1, 0.17, a) * (1 - smooth(0.27, 0.36, a)) * smooth(1.2, 1.32, c.z) * (1 - smooth(1.56, 1.66, c.z))
        c.y -= SET_BACK * f * smooth(-0.06, 0.1, c.y)

# =========================================================================== skeleton (T-pose joints, measured)
SH_Z = 1.487
SH_X, ARM_Y, EL_X, WR_X, TIP_X = 0.17 + BONE_W, -0.04, 0.44 + BONE_W, 0.69 + BONE_W, 0.8 + BONE_W
if A_POSE:
    # Measured on the T-posed arms: the shoulder joint, then the elbow and wrist at the old proportions of the reach.
    SH_X = (SH_PIVOT["R"][0] + SH_PIVOT["L"][0]) / 2
    ARM_Y = (SH_PIVOT["R"][1] + SH_PIVOT["L"][1]) / 2
    SH_Z = (SH_PIVOT["R"][2] + SH_PIVOT["L"][2]) / 2
    UX = (ARM_DIR[1][0] + ARM_DIR[-1][0]) / 2
    UZ = (ARM_DIR[1][1] + ARM_DIR[-1][1]) / 2
    REACH = (ARM_DIR[1][2] + ARM_DIR[-1][2]) / 2
    print(f"BONES sh_x={SH_X:.3f} arm_y={ARM_Y:.3f} sh_z={SH_Z:.3f} dir=({UX:.3f},{UZ:.3f}) reach={REACH:.3f}")
REACH_W = 0.83 * REACH if A_POSE else WR_X - SH_X  # shoulder joint to wrist


def arm_pt(sx, t, dy=0.0):
    """A point down the arm's rest line, t metres from the shoulder joint (on the A-posed mesh: the arm's own middle
    there, so the bones run down the real arm even where it bends a little at the elbow)."""
    if A_POSE:
        if t < 0.02:
            return (sx * SH_X, ARM_Y + dy, SH_Z)
        c = arm_centre(min(t, REACH - 0.04))
        return (sx * float(c[0]), float(c[1]) + dy, float(c[2]))
    return (sx * (SH_X + t), ARM_Y + dy, SH_Z)

# Clean sleeves (spec 0029): the generated mesh's arms are fused into the coat, so they tear when they bend. On the
# A-posed mesh each sleeve is pulled in onto its arm's line and a round tube is built over it, down the arm bones, the
# coat's colour; the hands stay as they are. Nothing is cut away, so no holes open.
# Better still: arms from another generation of him with the arms held well clear of the coat (THOMAS_ARMS, default
# thomas3), cut off at the shoulder, swung down onto these arms' line and fitted in; then the old sleeves and hands are
# only pulled in out of sight, and no tube is built.
ARMS_SRC = os.path.join(HERE, "images", "hunyuan", os.environ.get("THOMAS_ARMS", "thomas3") + "_baked.glb")
NEW_ARMS = FUSED and os.path.exists(ARMS_SRC)
ARM_CUT = float(os.environ.get("THOMAS_ARM_CUT", "0.05"))  # how far past the shoulder joint the new arm starts


def sleeve_axis(sx):
    j = [np.array(arm_pt(sx, 0)), np.array(arm_pt(sx, REACH_W * 0.52, -0.005)), np.array(arm_pt(sx, REACH_W, -0.005))]
    return j, [np.linalg.norm(j[1] - j[0]), np.linalg.norm(j[2] - j[1])]


def axis_at(j, ls, s):
    """The point and direction s metres down the arm's two segments (on past the wrist along the forearm)."""
    if s <= ls[0]:
        d = (j[1] - j[0]) / ls[0]
        return j[0] + d * s, d
    d = (j[2] - j[1]) / ls[1]
    return j[1] + d * (s - ls[0]), d


def to_axis(j, ls, p):
    """Arc length along the arm, and distance from it, of the points p (n x 3)."""
    best_s, best_d = None, None
    base = 0.0
    for a, b, l in ((j[0], j[1], ls[0]), (j[1], j[2], ls[1])):
        d = (b - a) / l
        t = np.clip((p - a) @ d, 0, l if base else l)
        if base:
            t = np.maximum((p - a) @ d, 0)  # past the wrist counts as forearm
        dist = np.linalg.norm(p - (a + np.outer(t, d)), axis=1)
        s = base + t
        if best_d is None:
            best_s, best_d = s, dist
        else:
            m = dist < best_d
            best_s, best_d = np.where(m, s, best_s), np.where(m, dist, best_d)
        base += l
    return best_s, best_d


if FUSED:
    me = body.data
    co = np.array([v.co[:] for v in me.vertices])
    mat0 = body.active_material
    img = next(n.image for n in mat0.node_tree.nodes if n.type == "TEX_IMAGE")
    IW, IH = img.size
    pix = np.empty(IW * IH * 4, np.float32)
    img.pixels.foreach_get(pix)
    pix = pix.reshape(IH, IW, 4)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    ov = list(bm.verts)  # the mesh's own vertices, by index
    # The sleeves wear a patch of the coat's back (worn leather, no seams there): where it sits on the texture, and how
    # many texels a metre.
    vuv = np.zeros((len(co), 2))
    vuv[lv] = uv
    near = np.nonzero((np.abs(co[:, 0] - 0.1) < 0.05) & (co[:, 1] < -0.05) & (np.abs(co[:, 2] - 1.25) < 0.05))[0]
    back = near[np.argmin(co[near, 1])]
    nb = np.nonzero(np.linalg.norm(co - co[back], axis=1) < 0.06)[0]
    dens = np.median(np.linalg.norm(vuv[nb] - vuv[back], axis=1) / np.maximum(np.linalg.norm(co[nb] - co[back], axis=1), 1e-4))
    PATCH_UV, PATCH_D = vuv[back], 0.55 * dens  # half density: a sleeve's patch stays inside the back's island
    print("SLEEVE patch", np.round(PATCH_UV, 3).tolist(), round(float(dens), 3))
    uvl = bm.loops.layers.uv.active
    sleeve_cols = []
    for sx in (1, -1):
        side = "R" if sx > 0 else "L"
        j, ls = sleeve_axis(sx)
        end = ls[0] + ls[1]
        w = np.array([arm_side(x, z, sx, SH_PIVOT[side][::2], ARM_DIR[sx][3]) for x, y, z in co])
        s, d = to_axis(j, ls, co)
        # The radius down the arm, measured where it hangs clear of the coat; the fused top keeps the upper arm's.
        arm = (w > 0.9) & (s > 0.3) & (s < end - 0.02)
        bins = np.arange(0.3, end - 0.02, 0.04)
        prof = [(b + 0.02, float(np.percentile(d[arm & (s >= b) & (s < b + 0.04)], 80))) for b in bins
                if (arm & (s >= b) & (s < b + 0.04)).sum() > 20]
        ps, pr = np.array(prof).T
        pr = np.clip(pr * 1.12, 0.056, 0.068)  # a coat sleeve: ~13 cm across

        def radius(t):
            """A sleeve's shape: a rounded shoulder cap (it starts above the joint and closes like a dome over it), wide
            at the deltoid, tapering through the elbow to the cuff, which flares a touch."""
            r0 = float(pr.max()) * 1.08
            prof_t = [-0.075, -0.06, -0.035, 0.0, 0.08, ls[0], end - 0.04, end]
            prof_r = [0.25 * r0, 0.62 * r0, 0.9 * r0, r0, 0.97 * r0, 0.85 * r0, 0.74 * r0, 0.8 * r0]
            return float(np.interp(t, prof_t, prof_r))
        print(f"SLEEVE {side} radii", np.round(pr, 3).tolist())
        # Pull the old sleeve in under the new one.
        ss = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
        reach = np.clip(w * (20.0 if NEW_ARMS else 3.0), 0, 1) * (ss(0.05, 0.1, s) if NEW_ARMS else ss(0.0, 0.02, s))
        reach *= 1 - ss(end - 0.03, end - 0.01, s) if NEW_ARMS else 1 - ss(end - 0.005, end + 0.01, s)  # hands stay
        for i in np.nonzero(reach > 0.01)[0]:
            r_in = 0.025 if NEW_ARMS else 0.8 * radius(s[i])
            if d[i] > r_in:
                c, _ = axis_at(j, ls, s[i])
                p = co[i]
                ov[i].co = Vector(p + (p - c) / d[i] * (r_in - d[i]) * reach[i])
        # The coat's colour, from what the sleeve was painted.
        lsel = arm[lv]
        px = np.clip((uv[lsel, 0] % 1) * IW, 0, IW - 1).astype(int)
        py = np.clip((uv[lsel, 1] % 1) * IH, 0, IH - 1).astype(int)
        sleeve_cols.append(np.median(pix[py, px, :3], 0))
        if NEW_ARMS:
            continue
        # The tube.
        SEG = 18
        rings, ring_t = [], []
        for t in np.concatenate([np.linspace(-0.075, 0.0, 8), np.linspace(0.02, end + 0.012, 32)]):
            ring_t.append(t)
            c, dv = axis_at(j, ls, t)
            if abs(t - ls[0]) < 0.03:  # round the elbow
                dv = (j[2] - j[0]) / np.linalg.norm(j[2] - j[0])
            b = np.cross(dv, (0, 1, 0))
            b /= np.linalg.norm(b)
            n = np.cross(b, dv)
            r = radius(t)
            rings.append([bm.verts.new(Vector(c + r * (math.cos(a) * b + math.sin(a) * n)))
                          for a in np.linspace(0, 2 * math.pi, SEG, endpoint=False)])
        faces = []
        for r0, r1 in zip(rings, rings[1:]):
            for k in range(SEG):
                faces.append(bm.faces.new((r0[k], r0[(k + 1) % SEG], r1[(k + 1) % SEG], r1[k])))
        for ring, at in ((rings[0], -0.08), (rings[-1], end + 0.012)):
            c, _ = axis_at(j, ls, at)
            mid = bm.verts.new(Vector(c))
            for k in range(SEG):
                faces.append(bm.faces.new((ring[k], ring[(k + 1) % SEG], mid)))
        tv = {}
        for t, ring in zip(ring_t, rings):
            for k, v in enumerate(ring):
                tv[v] = (k / SEG, t)
        circ = 2 * math.pi * 0.055
        for f in faces:
            f.material_index = 0
            f.smooth = True
            ks = [tv[v][0] for v in f.verts if v in tv]
            for loop in f.loops:
                k, t = tv.get(loop.vert, (None, end + 0.012))
                if k is None:
                    k = sum(ks) / len(ks)
                elif k == 0 and max(ks) > 0.5:
                    k = 1.0  # the seam's far side
                loop[uvl].uv = Vector(PATCH_UV + PATCH_D * np.array([(k - 0.5) * circ, (0.33 - t) * 0.5]))
        bmesh.ops.recalc_face_normals(bm, faces=faces)
    bm.to_mesh(me)
    bm.free()


def rotation_between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), float(a @ b)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


if NEW_ARMS:
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=ARMS_SRC)
    donor = next(o for o in scene.objects if o not in before and o.type == "MESH")
    for o in list(scene.objects):
        if o not in before and o is not donor:
            bpy.data.objects.remove(o)
    donor.parent = None
    donor.matrix_world = Matrix.Rotation(math.pi, 4, "Z") @ donor.matrix_world
    dme = donor.data
    dme.transform(donor.matrix_world)
    donor.matrix_world = Matrix()
    dco = np.array([v.co[:] for v in dme.vertices])
    keep = np.zeros(len(dco), bool)
    new_co = dco.copy()
    for sx in (1, -1):
        side = dco[:, 0] * sx
        # The arm's centre line, slice by slice where it's clear of everything (a straight fit through a thick slab
        # of arm leans steep).
        cen = []
        for x0 in np.arange(0.32, 0.56, 0.02):
            a = dco[(side > x0) & (side < x0 + 0.02)]
            cen.append([sx * (x0 + 0.01), (a[:, 1].min() + a[:, 1].max()) / 2, (a[:, 2].min() + a[:, 2].max()) / 2])
        cen = np.array(cen)
        c = cen.mean(0)
        u = np.linalg.svd(cen - c)[2][0]
        if u[0] * sx < 0:
            u = -u  # outward, down the arm
        piv3 = c + u * ((sx * SH_X - c[0]) / u[0])
        rel = dco - piv3
        t = rel @ u
        dist = np.linalg.norm(rel - np.outer(t, u), axis=1)
        sel = (t > ARM_CUT) & (dist < 0.095) & (side > 0.12)
        reach3 = t[sel].max()
        sel &= t < 0.83 * reach3 + 0.01  # the sleeve, to the cuff: his own hands stay
        u2 = np.array([sx * UX, 0.0, UZ])
        piv2 = np.array([sx * SH_X, ARM_Y, SH_Z])
        k = REACH / reach3
        new_co[sel] = piv2 + k * (rel[sel] @ rotation_between(u, u2).T)
        keep |= sel
        print(f"NEW ARM {'R' if sx > 0 else 'L'} angle={math.degrees(math.atan2(-u[2], abs(u[0]))):.1f} "
              f"reach={reach3:.3f} scale={k:.3f} verts={sel.sum()}")
    dbm = bmesh.new()
    dbm.from_mesh(dme)
    dbm.verts.ensure_lookup_table()
    for v in dbm.verts:
        v.co = Vector(new_co[v.index])
    bmesh.ops.delete(dbm, geom=[v for v in dbm.verts if not keep[v.index]], context="VERTS")
    dbm.to_mesh(dme)
    dbm.free()
    if os.environ.get("DBG"):
        g = bpy.data.materials.new("dbg")
        g.diffuse_color = (0, 1, 0, 1)
        g.use_nodes = True
        g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 1, 0, 1)
        dme.materials.clear()
        dme.materials.append(g)
    for o in scene.objects:
        o.select_set(o in (body, donor))
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()


BONES = {  # name: (head, tail, parent)
    "hips": ((0, -0.02, 0.95), (0, -0.02, 1.12), None),
    "spine": ((0, -0.02, 1.12), (0, -0.025, 1.3), "hips"),
    "chest": ((0, -0.025, 1.3), (0, -0.02, 1.53), "spine"),
    "neck": ((0, -0.02, 1.53), (0, 0.0, 1.67), "chest"),
    "head": ((0, 0.0, 1.67), (0, 0.01, 1.86), "neck"),
}
for s, sx in (("R", 1), ("L", -1)):
    BONES.update({
        f"shoulder_{s}": ((sx * 0.05, -0.035, SH_Z + 0.013), (sx * SH_X, ARM_Y, SH_Z), "chest"),
        f"upperarm_{s}": (arm_pt(sx, 0), arm_pt(sx, REACH_W * 0.52, -0.005), f"shoulder_{s}"),
        f"forearm_{s}": (arm_pt(sx, REACH_W * 0.52, -0.005), arm_pt(sx, REACH_W, -0.005), f"upperarm_{s}"),
        f"hand_{s}": (arm_pt(sx, REACH_W, -0.005), arm_pt(sx, REACH_W / 0.83), f"forearm_{s}"),
        f"thigh_{s}": ((sx * 0.1, -0.03, 0.93), (sx * 0.135, -0.04, 0.5), "hips"),
        f"shin_{s}": ((sx * 0.135, -0.04, 0.5), (sx * 0.15, -0.06, 0.1), f"thigh_{s}"),
        f"foot_{s}": ((sx * 0.15, -0.06, 0.1), (sx * 0.16, 0.14, 0.03), f"shin_{s}"),
    })

arm_data = bpy.data.armatures.new("ThomasRig")
rig = bpy.data.objects.new("ThomasRig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, (h, t, parent) in BONES.items():
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail, eb.roll = h, t, 0.0
for name, (h, t, parent) in BONES.items():
    if parent:
        arm_data.edit_bones[name].parent = arm_data.edit_bones[parent]
        arm_data.edit_bones[name].use_connect = (Vector(BONES[parent][1]) - Vector(h)).length < 1e-4
bpy.ops.object.mode_set(mode="OBJECT")
NAMES = list(BONES)


# =========================================================================== skin weights
def seg_dist(p, bone):
    a, b = Vector(BONES[bone][0]), Vector(BONES[bone][1])
    ab = b - a
    t = clamp((p - a).dot(ab) / ab.length_squared)
    return (a + ab * t - p).length


def nearest(p, bones, power=6):
    """Smooth inverse-distance weights over a chain of bones (soft joints)."""
    w = {b: 1.0 / max(seg_dist(p, b), 1e-3) ** power for b in bones}
    t = sum(w.values())
    return {b: v / t for b, v in w.items()}


def torso_w(p):
    if p.z < 1.1:
        return {"hips": 1.0}
    return nearest(p, ("hips", "spine", "chest", "neck", "head"), 4)


def leg_w(side, p):
    return nearest(p, ("hips", f"thigh_{side}", f"shin_{side}", f"foot_{side}"))


def coat_w(p):
    """The coat skirt hangs from the hips and is dragged part way by each thigh (more towards the hem)."""
    t = smooth(0.98, 0.45, p.z)
    right = smooth(-0.1, 0.1, p.x)
    back = 0.7 if p.y < -0.03 else 1.0
    wr, wl = 0.6 * t * right * back, 0.6 * t * (1 - right) * back
    return {"hips": 1 - wr - wl, "thigh_R": wr, "thigh_L": wl}


ARMPIT = 0.2 + WIDEN + 1.40  # (|x|, z) of the armpit: arm where |x| + z is past it
PEC_Y = 0.04  # in front of this (+y is his front) and inside the shoulder cap, it's chest, not arm


def weigh(p):
    if A_POSE:
        # Arm and body blended across the shoulder by how far into the arm's angle the vertex lies.
        sx = 1 if p.x > 0 else -1
        side = "R" if sx > 0 else "L"
        w = arm_side(p.x, p.z, sx, SH_PIVOT[side][::2], ARM_DIR[sx][3])
        body_w = {} if w >= 0.999 else weigh_body(p)
        if w <= 0.001:
            return body_w
        arm_w = nearest(p, ("chest", f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}", f"hand_{side}"))
        out = {b: v * (1 - w) for b, v in body_w.items()}
        for b, v in arm_w.items():
            out[b] = out.get(b, 0.0) + v * w
        return out
    return weigh_body(p)


def weigh_body(p):
    side = "R" if p.x > 0 else "L"
    ax = abs(p.x)
    # The arm starts at a slanted line through the armpit (spec 0028): the whole shoulder cap and the top of the
    # sleeve go with the arm, so a lowered arm doesn't leave half its shoulder behind on the chest.
    pec = False  # p.y > PEC_Y and ax < 0.24 + WIDEN
    in_arm = not A_POSE and ax > 0.13 and p.z > 1.25 and ax + p.z > ARMPIT and not pec
    if in_arm:
        return nearest(p, ("chest", f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}", f"hand_{side}"))
    if p.z > 1.0:
        return torso_w(p)
    if p.z < 0.43:
        return leg_w(side, p)
    if ax < 0.13 and p.y > 0.0:  # trousers showing through the open coat
        return leg_w(side, p)
    return coat_w(p)


V = len(body.data.vertices)
W = np.zeros((V, len(NAMES)))
col = {n: i for i, n in enumerate(NAMES)}
for v in body.data.vertices:
    for b, w in weigh(v.co).items():
        W[v.index, col[b]] = w
# Neighbour smoothing softens the region borders (coat/trousers) without blurring the arm into the torso (spec 0028).
edges = np.array([e.vertices[:] for e in body.data.edges])
deg = np.bincount(edges.ravel(), minlength=V).astype(float)[:, None]
for _ in range(10 if FUSED else 2):  # the new mesh is denser, and its arm is fused to the coat high up: blend wider
    acc = np.zeros_like(W)
    np.add.at(acc, edges[:, 0], W[edges[:, 1]])
    np.add.at(acc, edges[:, 1], W[edges[:, 0]])
    W = 0.5 * W + 0.5 * acc / np.maximum(deg, 1)
# glTF carries four influences per vertex.
top = np.argsort(-W, axis=1)[:, :4]
keep = np.zeros_like(W, bool)
np.put_along_axis(keep, top, True, axis=1)
W = np.where(keep & (W > 0.01), W, 0)
W /= W.sum(1, keepdims=True)
for i, n in enumerate(NAMES):
    g = body.vertex_groups.new(name=n)
    for vi in np.nonzero(W[:, i])[0]:
        g.add([int(vi)], float(W[vi, i]), "REPLACE")
body.parent = rig
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = rig
# =========================================================================== rest pose: hands on the SMG
GUN_C = Vector((0.085, 0.3, 1.3))  # receiver centre; the gun points +Y
GRIP_R = GUN_C + Vector((0.0, -0.08, -0.09))
GRIP_L = GUN_C + Vector((-0.005, 0.13, -0.075))


def two_bone(shoulder, target, la, lb, pole):
    d = target - shoulder
    dist = min(d.length, (la + lb) * 0.999)
    dn = d.normalized()
    cos_a = clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1)
    perp = (pole - dn * pole.dot(dn)).normalized()
    elbow = shoulder + dn * (la * cos_a) + perp * (la * math.sqrt(1 - cos_a * cos_a))
    return elbow, shoulder + dn * dist


def aim_bone(pb, head, tail):
    rest = pb.bone.matrix_local
    rest_dir = (rest.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = rest_dir.rotation_difference((tail - head).normalized())
    m = (q.to_matrix() @ rest.to_3x3()).to_4x4()
    m.translation = head
    pb.matrix = m
    bpy.context.view_layer.update()


bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
pbs = rig.pose.bones
for side, target, pole, sh_fwd in (("R", GRIP_R, Vector((1.0, -0.4, -1.0)), 0.04), ("L", GRIP_L, Vector((-1.0, 0.0, -1.2)), 0.08)):
    sx = 1 if side == "R" else -1
    sh_head = Vector(BONES[f"shoulder_{side}"][0])
    sh_tail = Vector((sx * 0.16, sh_fwd, SH_Z - 0.01))
    aim_bone(pbs[f"shoulder_{side}"], sh_head, sh_tail)
    la = (Vector(BONES[f"upperarm_{side}"][1]) - Vector(BONES[f"upperarm_{side}"][0])).length
    lb = (Vector(BONES[f"forearm_{side}"][1]) - Vector(BONES[f"forearm_{side}"][0])).length
    hand = (Vector(BONES[f"hand_{side}"][1]) - Vector(BONES[f"hand_{side}"][0])).length
    wrist_target = target - (target - sh_tail).normalized() * 0.05
    elbow, wrist = two_bone(sh_tail, wrist_target, la, lb, pole)
    aim_bone(pbs[f"upperarm_{side}"], sh_tail, elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, wrist)
    aim_bone(pbs[f"hand_{side}"], wrist, wrist + (target - wrist).normalized() * hand)
pbs["chest"].rotation_mode = "XYZ"
pbs["chest"].rotation_euler = (0, math.radians(-6), 0)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rebind  # noqa: E402  (spec 0029: the file is bound to the unposed mesh, so the arms bend once)

BIND_SHIFT = rebind.bake_rest(body, rig)


# =========================================================================== gun mount + muzzle, parented to the right hand
# gun_mount: where a gun's grip origin goes (guns.py), axes as the world (gun forward +Y). muzzle: the old SMG's muzzle,
# a fallback until the game has hung a gun.
mount = bpy.data.objects.new("gun_mount", None)
mount.location = GRIP_R
scene.collection.objects.link(mount)
muzzle = bpy.data.objects.new("muzzle", None)
muzzle.location = GUN_C + Vector((0, 0.48, 0.01))
scene.collection.objects.link(muzzle)
bpy.context.view_layer.update()
for ob in (mount, muzzle):
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = "hand_R"
    bpy.context.view_layer.update()
    ob.matrix_world = mw

# =========================================================================== animation helpers
REST = {pb.name: pb.bone.matrix_local.to_quaternion() for pb in rig.pose.bones}
HIPS_REST = rig.pose.bones["hips"].bone.matrix_local.to_3x3()
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"


def sag_angle(v):
    """Angle of a direction in the side (y, z) plane, 0 = straight down, positive = forward; +X rotation adds to it."""
    return math.atan2(v.y, -v.z)


def rest_vec(b):
    return Vector(rig.data.bones[b].tail_local) - Vector(rig.data.bones[b].head_local)


THIGH_LEN = rest_vec("thigh_R").length
SHIN_LEN = rest_vec("shin_R").length
REST_ANG = {b: sag_angle(rest_vec(b)) for b in ("thigh_R", "shin_R", "foot_R", "thigh_L", "shin_L", "foot_L")}
HIP_JOINT = {s: Vector(rig.data.bones[f"thigh_{s}"].head_local) for s in "RL"}
ANKLE_Z = rig.data.bones["shin_R"].tail_local.z
HIPS_HEAD = Vector(rig.data.bones["hips"].head_local)


class Pose(dict):
    """bone -> (rx, ry, rz) Euler in armature axes, applied at the bone's rest orientation; plus hips offset."""

    def __init__(self):
        super().__init__()
        self.hips_loc = Vector()


def apply_pose(p):
    for pb in rig.pose.bones:
        e = p.get(pb.name, (0, 0, 0))
        qw = Euler(e, "XYZ").to_quaternion()
        r = REST[pb.name]
        pb.rotation_quaternion = r.inverted() @ qw @ r
    rig.pose.bones["hips"].location = HIPS_REST.inverted() @ p.hips_loc


def key_pose(frame):
    for pb in rig.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=frame)
    rig.pose.bones["hips"].keyframe_insert("location", frame=frame)


def leg_ik(p, side, ankle, foot_pitch=0.0, x=None, yaw=0.0):
    """Plant the ankle at (y, z) in armature space (side plane). Hips pitch is p['hips'][0].
    With `x` (armature x of the ankle) the whole leg also swings out or in about the hip's forward axis (sidesteps);
    the foot turns back by the same angle so the sole stays flat. `yaw` turns the whole leg (knee and toes) about the
    vertical through the hip (+ = toward his left), with the ankle still landing where asked. A hips roll or turn
    (p['hips'][1], [2]) moves the hip joints with it, and the thigh is set so the leg still lands where asked."""
    hips_e = p.get("hips", (0, 0, 0))
    hp = hips_e[0]
    tilted = bool(hips_e[1] or hips_e[2])
    hips_m = Euler(hips_e, "XYZ").to_matrix() if tilted else Matrix.Rotation(hp, 3, "X")
    hip = HIPS_HEAD + p.hips_loc + hips_m @ (HIP_JOINT[side] - HIPS_HEAD)
    ab = 0.0
    if x is not None:
        dx, dy, dz = x - hip.x, ankle[0] - hip.y, ankle[1] - hip.z
        if yaw:  # solve in the leg's turned frame
            dx, dy = dx * math.cos(yaw) + dy * math.sin(yaw), -dx * math.sin(yaw) + dy * math.cos(yaw)
            ankle = (hip.y + dy, ankle[1])
        ab = -math.atan2(dx, -dz)  # about +Y: swings the leg's down vector toward +x for negative angles
        ankle = (ankle[0], hip.z - math.hypot(dx, dz))
    d = Vector((0, ankle[0] - hip.y, ankle[1] - hip.z))
    dist = min(d.length, (THIGH_LEN + SHIN_LEN) * 0.999)
    cos_a = clamp((THIGH_LEN ** 2 + dist ** 2 - SHIN_LEN ** 2) / (2 * THIGH_LEN * dist), -1, 1)
    th = sag_angle(d) + math.acos(cos_a)  # knee in front of the line hip-ankle
    knee = Vector((0, hip.y + THIGH_LEN * math.sin(th), hip.z - THIGH_LEN * math.cos(th)))
    end = Vector((0, hip.y, hip.z)) + d.normalized() * dist
    sh = sag_angle(end - knee)
    a_t = th - REST_ANG[f"thigh_{side}"] - hp
    a_s = sh - REST_ANG[f"shin_{side}"] - hp - a_t
    a_f = foot_pitch - (hp + a_t + a_s)
    if tilted:  # the thigh's turn on top of the hips' own, so the leg ends up as solved
        p[f"thigh_{side}"] = tuple((hips_m.inverted() @ Euler((a_t + hp, ab, yaw), "XYZ").to_matrix()).to_euler("XYZ"))
    else:
        p[f"thigh_{side}"] = (a_t, ab, yaw)
    p[f"shin_{side}"] = (a_s, 0, 0)
    p[f"foot_{side}"] = (a_f, -ab, 0)


ACTIONS = []


def clip(name, frames, build, loop=True, step=1):
    """build(t in [0,1]) -> Pose, keyed every `step` frames from 0 to `frames` (the last frame repeats the first in loops)."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    for f in list(range(0, frames, step)) + [frames]:
        apply_pose(build(f / frames))
        key_pose(f)
    ACTIONS.append((name, act, frames))
    return act


def mix(a, b, t):
    return a + (b - a) * t


# =========================================================================== locomotion
STRIDE = {}


def gait(name, frames, travel, stance, lift, hips_drop, bob, lean, kick=0.0, crouch=0.0):
    """Feet planted on the ground for `stance` of the cycle, moving back by `travel` (m) relative to the hips; swing
    forward through the air. Distance covered per cycle = travel / stance."""
    STRIDE[name] = travel / stance
    front, back = travel * 0.42, -travel * 0.58

    def foot(u):
        if u < stance:  # planted, heel strike -> toe off
            s = u / stance
            y = mix(front, back, s)
            z = ANKLE_Z + 0.06 * smooth(0.6, 1.0, s) * (1 + kick)
            return y, z, -0.35 * smooth(0.6, 1.0, s) + 0.15 * (1 - smooth(0.0, 0.15, s))
        s = (u - stance) / (1 - stance)
        y = mix(back, front, smooth(0.0, 1.0, s))
        y -= kick * 0.25 * math.sin(math.pi * min(1, s * 1.4))
        z = ANKLE_Z + 0.06 * (1 - s) + lift * math.sin(math.pi * s ** 0.8)
        return y, z, mix(-0.35, 0.15, s) - kick * 0.6 * math.sin(math.pi * s)

    def build(t):
        p = Pose()
        p.hips_loc = Vector((0, 0, -hips_drop - crouch + bob * math.cos(4 * math.pi * (t - stance / 2))))
        hp = -lean - crouch * 0.6
        p["hips"] = (hp, 0, 0.05 * math.sin(2 * math.pi * t))
        p["spine"] = (crouch * 0.3, 0, -0.04 * math.sin(2 * math.pi * t))
        p["chest"] = (lean + crouch * 0.3, 0, 0)  # keeps the gun level
        p["head"] = (0.02 * math.cos(4 * math.pi * t), 0, 0)
        for side, off in (("R", 0.0), ("L", 0.5)):
            y, z, fp = foot((t + off) % 1.0)
            leg_ik(p, side, (y + (0.04 if side == "R" else -0.06) * crouch * 3, z), fp)
        return p

    return clip(name, frames, build)


def sidestep(name, frames, direction, stance=0.3, cross=0.38, ahead=0.1, lift=0.3, lead_lift=0.12, lean=0.06,
             turn=0.25, hips_drop=0.02, bob=0.015, shift=0.07, tilt=0.1, toes=0.45, arms=0.12):
    """A crossover sidestep (`direction` +1 = to his right; spec 0030), as in the user's reference: the body leans and
    turns a little toward the way he goes; the trailing foot rises, crosses in front of the leading one and steps
    down past it (`cross` m beyond it, `ahead` m in front); then the leading foot rises, moves out and lands
    `stance` * 2 from the other, back in a stance. Per cycle the body covers 2 * stance + cross. The weight goes over
    the leading leg (`shift`) and the hips tilt (`tilt` rad) so that hip drops: the leading knee bends under the lean
    while the trailing leg stretches. Both feet (knees with them) turn `toes` rad toward the way he goes."""
    travel = 2 * stance + cross
    STRIDE[name] = travel
    lead, trail = ("R", "L") if direction > 0 else ("L", "R")

    def world(u):
        """Each foot's (along the direction, forward, lift) at cycle time u; the hips start at 0."""
        st, sl = smooth(0.05, 0.47, u), smooth(0.55, 0.95, u)  # trailing foot first, then the leading one
        arc_t = math.sin(math.pi * clamp((u - 0.05) / 0.42))
        arc_l = math.sin(math.pi * clamp((u - 0.55) / 0.40))
        trail_x = mix(-stance, stance + cross, st)
        lead_x = mix(stance, stance + travel, sl)
        return {
            trail: (trail_x, ahead + 0.12 * arc_t, lift * arc_t),  # knee high, out in front of the planted shin
            lead: (lead_x, -0.02 * arc_l, lead_lift * arc_l),
        }

    def build(t):
        p = Pose()
        p.hips_loc = Vector((direction * shift, 0, -hips_drop + bob * math.cos(4 * math.pi * t)))
        p["hips"] = (-0.04, direction * tilt, 0)  # +Y drops the +x hip
        # Leans into the step (+Y tips the top toward +x) and turns a little toward it (+Z turns him to his left).
        p["spine"] = (0, direction * lean, -direction * turn)
        p["chest"] = (0.04, 0, 0)  # keeps the gun level
        p["head"] = (0, -direction * lean * 0.7, direction * turn * 0.6)  # eyes level, still looking ahead
        # The arms swing a little against the legs: forward on the trailing side as that leg comes across.
        sw = arms * math.sin(2 * math.pi * (t - 0.05))
        p[f"upperarm_{trail}"] = (sw, 0, 0)
        p[f"upperarm_{lead}"] = (-sw * 0.7, 0, -direction * arms * 0.5)  # and out a touch for balance
        for side, (wx, fy, up) in world(t).items():
            x = direction * (wx - travel * t)  # relative to the hips, which move on steadily
            leg_ik(p, side, (fy, ANKLE_Z + up), 0.0, x=x, yaw=-direction * toes)
        return p

    return clip(name, frames, build)


def idle_pose(t, crouch=0.0):
    p = Pose()
    br = math.sin(2 * math.pi * t)
    p.hips_loc = Vector((0, 0, -0.015 - crouch))
    p["hips"] = (-crouch * 0.6, 0, 0)
    p["spine"] = (crouch * 0.3 + 0.008 * br, 0, 0)
    p["chest"] = (crouch * 0.3 + 0.014 * br, 0, 0)
    p["head"] = (-0.012 * br, 0, 0)
    p.hips_loc.z += 0.002 * br
    leg_ik(p, "R", (0.06 + 0.12 * crouch, ANKLE_Z))
    leg_ik(p, "L", (-0.04 - 0.14 * crouch, ANKLE_Z), 0.0)
    return p


# Idle, walk and run from motion capture (spec 0024: CMU takes, tools/blender/mocap.py) unless MOCAP=0; the
# hand-keyed versions stay as the fallback.
if os.environ.get("MOCAP", "1") != "0":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import mocap  # noqa: E402

    # Standing still (spec 0028): only breathing, not the capture's sway.
    clip("idle", 120, lambda t: idle_pose(t), step=4)
    STRIDE["walk"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_15.bvh"), "walk", period_guess=1.1, actions=ACTIONS)
    STRIDE["run"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_36.bvh"), "run", period_guess=0.7, actions=ACTIONS)
    # Bare-handed versions with the captured arms (the game plays these when no gun is out).
    mocap.retarget(rig, os.path.join(mocap.CMU, "16_15.bvh"), "walk_free", period_guess=1.1, arms=True, actions=ACTIONS)
    mocap.retarget(rig, os.path.join(mocap.CMU, "16_36.bvh"), "run_free", period_guess=0.7, arms=True, actions=ACTIONS)
    import armswing  # noqa: E402

    armswing.swing(rig, ACTIONS, "run_free")  # spec 0029: the capture held them up in front of the chest
else:
    clip("idle", 90, lambda t: idle_pose(t), step=3)
    gait("walk", 26, travel=0.74, stance=0.58, lift=0.1, hips_drop=0.06, bob=0.015, lean=0.04)
    gait("run", 18, travel=1.0, stance=0.32, lift=0.2, hips_drop=0.1, bob=0.035, lean=0.18, kick=1.0)
clip("crouch", 60, lambda t: idle_pose(t, 0.36), step=3)
gait("crouch_walk", 30, travel=0.6, stance=0.6, lift=0.08, hips_drop=0.0, bob=0.012, lean=0.0, crouch=0.33)
sidestep("strafe_r", 20, +1)  # hand-keyed fallbacks; the Mixamo takes below replace them when present
sidestep("strafe_l", 20, -1)

# Mixamo takes (spec 0031; tools/mocap/mixamo, picked by the user). Each replaces the clip of that name. Clip names: the
# motion state, then _back (moving backwards, played forward), then the grip: none for the long guns (arms in the rest
# hold), _pistol (arms from the game's pistol hold), _free (bare hands, the take's own arms).
# Moving at the game's normal pace (6 m/s) and sprinting are both "run"; "walk" is only the slow aimed walk.
# thomas/: exported from Mixamo on Thomas's own mesh (his proportions); the rest on Mixamo's stock character.
# kind: loop (default), tail (the end, held), air (feet off the ground only), once (a one-off, additive in the game).
MIXAMO_CLIPS = [
    # clip                  file                                    arms   kind
    ("idle_pistol",         "thomas/Pistol Idle",                   False),
    ("run",                 "thomas/Run Forward big gun",           False),
    ("run_back",            "thomas/Run Backwards big gun",         False),
    ("strafe_r",            "thomas/Strafe right big gun",          False),
    ("strafe_l",            "thomas/Strafe left big gun",           False),
    ("run_pistol",          "thomas/Run forward pistol",            False),
    ("run_back_pistol",     "thomas/Pistol Run backwards",          False),
    ("strafe_r_pistol",     "thomas/Pistol Strafe Right",           False),
    ("strafe_l_pistol",     "thomas/Pistol Strafe Left",            False),
    ("run_free",            "Slow Run",                             True),
    ("run_back_free",       "Running Backward",                     True),
    ("walk_free",           "thomas/Walk forward no gun",           True),
    ("walk_back_free",      "thomas/Walk backwards no gun",         True),
    ("strafe_r_free",       "thomas/Right Strafe no gun",           True),
    ("strafe_l_free",       "thomas/Left Strafe no gun",            True),
    ("crouch",              "thomas/Idle Crouching big gun",        False),
    ("crouch_walk",         "Crouched Walking Big Gun",             False),
    ("crouch_walk_back",    "thomas/Walk Crouching Backward big gun", False),
    ("crouch_strafe_r",     "thomas/Walk Crouching Right big gun",  False),
    ("crouch_strafe_l",     "thomas/Walk Crouching Left big gun",   False),
    ("jump",                "thomas/jump big gun",                  False, "air"),
    ("jump_pistol",         "thomas/Pistol jump",                   False, "air"),
    ("jump_free",           "Jumping No Gun",                       True, "air"),
    ("punch",               "thomas/Punching right",                True, "once"),
    ("punch_l",             "thomas/Punching Left",                 True, "once"),
    ("shoot_pistol",        "thomas/Shooting pistol",               True, "once"),
    ("shoot_auto",          "thomas/shooting automatic gun",        True, "once"),
    ("shoot_shotgun",       "thomas/shooting shotgun",              True, "once"),
]
if os.environ.get("MOCAP", "1") != "0":
    _mx = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "mocap", "mixamo")
    for nm, fn, arms, *kind in MIXAMO_CLIPS:
        path = os.path.join(_mx, fn + ".fbx")
        if not os.path.exists(path):
            continue
        for old in [x for x in ACTIONS if x[0] == nm]:
            ACTIONS.remove(old)
            old[1].name = nm + "_replaced"
        stride = mocap.retarget(rig, path, nm, kind=(kind or ["loop"])[0], arms=arms, actions=ACTIONS)
        if stride:
            STRIDE[nm] = stride
        else:
            STRIDE.pop(nm, None)


# =========================================================================== jump
def keyed(points):
    """Piecewise-smooth interpolation between (t, Pose builder args) keys."""

    def build(t):
        for (t0, a), (t1, b) in zip(points[:-1], points[1:]):
            if t <= t1:
                s = smooth(t0, t1, t)
                p = Pose()
                p.hips_loc = a.hips_loc.lerp(b.hips_loc, s)
                for k in set(a) | set(b):
                    ea, eb = a.get(k, (0, 0, 0)), b.get(k, (0, 0, 0))
                    p[k] = tuple(mix(x, y, s) for x, y in zip(ea, eb))
                return p
        return points[-1][1]

    return build


def fk(hips_loc=(0, 0, 0), **bones):
    p = Pose()
    p.hips_loc = Vector(hips_loc)
    for k, v in bones.items():
        p[k] = v if isinstance(v, tuple) else (v, 0, 0)
    return p


def legs_fk(p, side, thigh, shin, foot=0.0):
    p[f"thigh_{side}"] = (thigh, 0, 0)
    p[f"shin_{side}"] = (shin, 0, 0)
    p[f"foot_{side}"] = (foot, 0, 0)
    return p


def j_pose(hz, hp, tr, sr, tl, sl, fr=0.0, fl=0.0, chest=0.0, head=0.0):
    p = fk((0, 0, hz), hips=hp, chest=chest - hp, head=head)
    legs_fk(p, "R", tr, sr, fr)
    legs_fk(p, "L", tl, sl, fl)
    return p


crouched = idle_pose(0, 0.2)
clip("jump", 24, keyed([
    (0.0, crouched),
    (0.12, j_pose(0.0, -0.1, -0.1, -0.05, -0.15, -0.1, 0.4, 0.4)),  # push off, toes pointed
    (0.45, j_pose(0.05, -0.05, 0.9, -1.3, 0.4, -0.9, 0.2, 0.2)),  # knees up
    (1.0, j_pose(0.0, -0.05, 0.4, -0.6, 0.15, -0.5, 0.1, 0.1)),  # reaching down for the landing
]), loop=False)

# =========================================================================== dive (forward shootdodge)
FLY = -1.42  # hips pitch: body level, face down


def dive_pose(hz, hp, legs, arms, chest=0.0, neck=0.0, head=0.0, hy=0.0):
    """arms: extra lift of both arms (+X) so the gun stays on target while the body pitches."""
    p = fk((0, hy, hz), hips=hp, spine=chest * 0.5, chest=chest * 0.5, neck=neck, head=head)
    (tr, sr, fr), (tl, sl, fl) = legs
    legs_fk(p, "R", tr, sr, fr)
    legs_fk(p, "L", tl, sl, fl)
    for s in "RL":
        p[f"upperarm_{s}"] = (arms, 0, 0)
    p["shoulder_R"] = (arms * 0.2, 0, 0)
    p["shoulder_L"] = (arms * 0.2, 0, 0)
    return p


STAND = ((0, 0, 0), (0, 0, 0))
clip("dive", 60, keyed([
    (0.0, idle_pose(0, 0.0)),
    (0.08, dive_pose(-0.25, -0.5, ((0.9, -1.2, 0.3), (0.5, -1.0, 0.3)), 0.3, chest=0.2)),  # crouch to launch
    (0.16, dive_pose(-0.15, -1.1, ((0.0, -0.1, 0.5), (-0.2, -0.3, 0.5)), 0.9, chest=0.15, neck=0.4, head=0.3)),
    (0.26, dive_pose(-0.3, FLY, ((0.1, -0.25, 0.6), (0.0, -0.45, 0.6)), 1.25, chest=0.15, neck=0.55, head=0.45)),
    (0.4, dive_pose(-0.42, FLY, ((0.15, -0.3, 0.6), (0.05, -0.55, 0.6)), 1.3, chest=0.18, neck=0.6, head=0.45)),
    (0.47, dive_pose(-0.76, FLY - 0.08, ((0.05, -0.2, 0.7), (0.0, -0.3, 0.7)), 1.3, chest=0.3, neck=0.65, head=0.45)),  # land
    (0.58, dive_pose(-0.78, FLY - 0.08, ((0.05, -0.2, 0.7), (0.0, -0.3, 0.7)), 1.25, chest=0.32, neck=0.65, head=0.45)),  # slide, aiming
    (0.72, dive_pose(-0.5, -0.75, ((1.5, -2.3, 0.4), (1.2, -2.1, 0.4)), 0.5, chest=0.3, neck=0.3, head=0.2, hy=-0.1)),  # to the knees
    (0.86, dive_pose(-0.25, -0.35, ((1.0, -1.4, 0.3), (0.5, -1.0, 0.3)), 0.1, chest=0.25, hy=-0.05)),  # crouch
    (1.0, idle_pose(0, 0.0)),
]), loop=False)

# =========================================================================== shoot (recoil; additive in game)
SHOOT_BONES = ("chest", "shoulder_R", "upperarm_R", "forearm_R", "hand_R", "shoulder_L", "upperarm_L", "forearm_L", "hand_L")
act = bpy.data.actions.new("shoot")
act.use_fake_user = True
rig.animation_data.action = act
for f, kick in ((0, 0.0), (1, 1.0), (4, 0.0)):
    p = Pose()
    p["chest"] = (0.025 * kick, 0, 0)
    p["upperarm_R"] = (0.05 * kick, 0, 0)
    p["hand_R"] = (0.1 * kick, 0, 0)
    p["upperarm_L"] = (0.04 * kick, 0, 0)
    p["hand_L"] = (0.06 * kick, 0, 0)
    apply_pose(p)
    for b in SHOOT_BONES:
        rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=f)
ACTIONS.append(("shoot", act, 4))

# =========================================================================== pistol grip (additive in game)
# Frame 0 is the rest pose (the reference the game makes the clip additive against), frame 1 the pistol hold: both
# arms reach forward, the right hand's grip point on PISTOL_R, the left hand cupping it from below. The hands keep
# their rest orientation, so the gun hung on gun_mount stays level and pointing forward.
PISTOL_R = Vector((0.05, 0.47, 1.36))
PISTOL_L = PISTOL_R + Vector((-0.035, -0.01, -0.035))
act = bpy.data.actions.new("pistol")
act.use_fake_user = True
rig.animation_data.action = act
apply_pose(Pose())
for b in SHOOT_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=0)
bpy.ops.object.mode_set(mode="POSE")
for side, grip_rest, target, pole in (("R", GRIP_R, PISTOL_R, Vector((1.0, -0.4, -1.0))), ("L", GRIP_L, PISTOL_L, Vector((-1.0, 0.0, -1.2)))):
    ua, fa, hb = (rig.data.bones[f"{n}_{side}"] for n in ("upperarm", "forearm", "hand"))
    wrist_target = target - (grip_rest - hb.head_local)  # the grip point sits on the hand as in the rest pose
    elbow, wrist = two_bone(ua.head_local.copy(), wrist_target, ua.length, fa.length, pole)
    aim_bone(pbs[f"upperarm_{side}"], ua.head_local.copy(), elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, wrist)
    m = hb.matrix_local.copy()
    m.translation = wrist
    pbs[f"hand_{side}"].matrix = m
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode="OBJECT")
for b in SHOOT_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=1)
reach = (rig.pose.bones["hand_R"].head - Vector(rig.data.bones["hand_R"].head_local)).length
print(f"PISTOL hand_R moved {reach:.3f} m")
ACTIONS.append(("pistol", act, 1))


# =========================================================================== bare hands (additive in game)
def arm_to(side, wrist, pole, hand_dir=None):
    """In pose mode: the arm's wrist on `wrist` (armature space, from the rest shoulder), elbow toward `pole`."""
    ua, fa, hb = (rig.data.bones[f"{n}_{side}"] for n in ("upperarm", "forearm", "hand"))
    elbow, w = two_bone(ua.head_local.copy(), wrist, ua.length, fa.length, pole)
    aim_bone(pbs[f"upperarm_{side}"], ua.head_local.copy(), elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, w)
    d = (hand_dir or (w - elbow)).normalized()
    aim_bone(pbs[f"hand_{side}"], w, w + d * hb.length)


def arms_frame(frame, arms):
    """Keys the arm bones at `frame` with each arm placed by arm_to (others at rest)."""
    apply_pose(Pose())
    bpy.ops.object.mode_set(mode="POSE")
    for side, (wrist, pole, hand_dir) in arms.items():
        arm_to(side, Vector(wrist), Vector(pole), Vector(hand_dir) if hand_dir else None)
    bpy.ops.object.mode_set(mode="OBJECT")
    for b in SHOOT_BONES:
        rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=frame)


# Arms hanging loose, a little bent: frame 0 is the rest pose (the reference), frame 1 the hold.
HANG = {
    # Out from the coat a hand's width (spec 0028), so the arms read as arms, not part of the coat.
    # The wrist straight under the shoulder, a little out, the arm all but straight (from the measured reach).
    "R": ((SH_X + 0.075, ARM_Y + 0.01, SH_Z - 0.97 * REACH_W), (0.3, -1.0, 0.0), (0.07, 0.05, -1.0)),
    "L": ((-SH_X - 0.075, ARM_Y + 0.01, SH_Z - 0.97 * REACH_W), (-0.3, -1.0, 0.0), (-0.07, 0.05, -1.0)),
}
GUARD = {
    "R": ((0.13, 0.24, 1.38), (1.0, -0.2, -1.0), (0.0, 0.45, 1.0)),
    "L": ((-0.14, 0.3, 1.42), (-1.0, -0.2, -1.0), (0.0, 0.45, 1.0)),
}
CROSS = {"R": ((0.03, 0.66, 1.4), (1.0, 0.0, -1.0), (0.0, 1.0, 0.0)), "L": GUARD["L"]}
act = bpy.data.actions.new("unarmed")
act.use_fake_user = True
rig.animation_data.action = act
apply_pose(Pose())
for b in SHOOT_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=0)
arms_frame(1, HANG)
ACTIONS.append(("unarmed", act, 1))

# A punch, made additive against its own first frame (the hanging arms): up into a guard, a right cross, back.
act = bpy.data.actions.new("punch")
act.use_fake_user = True
rig.animation_data.action = act
for f, arms in ((0, HANG), (3, GUARD), (6, CROSS), (9, GUARD), (16, HANG)):
    arms_frame(f, arms)
ACTIONS.append(("punch", act, 16))

# Bare-handed idle (spec 0028): standing still and breathing, the arms hanging loose away from the coat, the
# shoulders rising a little with each breath.
act = bpy.data.actions.new("idle_free")
act.use_fake_user = True
rig.animation_data.action = act
FREE_FRAMES = 120
for f in list(range(0, FREE_FRAMES, 4)) + [FREE_FRAMES]:
    br = math.sin(2 * math.pi * f / FREE_FRAMES)
    apply_pose(idle_pose(f / FREE_FRAMES))
    bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="POSE")
    for side, (wrist, pole, hand_dir) in HANG.items():
        arm_to(side, Vector(wrist) + Vector((0, 0, 0.004 * br)), Vector(pole), Vector(hand_dir))
    bpy.ops.object.mode_set(mode="OBJECT")
    key_pose(f)
ACTIONS.append(("idle_free", act, FREE_FRAMES))

for name, a, _ in ACTIONS:
    for fc in getattr(a, "fcurves", []):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
print("STRIDE", {k: round(v, 3) for k, v in STRIDE.items()}, "metres per cycle")

# =========================================================================== export
rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.rotation_quaternion = Quaternion()
    pb.location = Vector()
for name, a, _ in ACTIONS:
    tr = rig.animation_data.nla_tracks.new()
    tr.name = name
    tr.strips.new(name, 0, a)
    tr.mute = True
bpy.ops.object.select_all(action="DESELECT")
for ob in (rig, body, mount, muzzle):
    ob.select_set(True)
rig["strides"] = json.dumps({k: round(v, 4) for k, v in STRIDE.items()})  # read by the game (thomas-model.ts)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO",
                          export_animations=True, export_animation_mode="NLA_TRACKS", export_frame_range=False,
                          export_anim_slide_to_zero=True, export_force_sampling=True, export_attributes=True, export_extras=True)

rebind.rebind_unposed(OUT, BIND_SHIFT)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

# =========================================================================== previews: side view strip per clip
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.3, 0.3, 0.32)
    for nm, rot, e in (("key", (55, 0, 60), 4.0), ("fill", (65, 0, -60), 1.5)):
        lt = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        lt.data.energy = e
        lt.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(lt)
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 320, 400
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.4
    scene.camera = cam
    view = os.environ.get("RIG_VIEW", "side")
    d = {"side": Vector((1, 0.15, 0.1)), "front": Vector((0.15, 1, 0.1)), "q": Vector((0.8, 0.8, 0.3))}[view].normalized()
    look = Vector((0, 0.3, 0.95))
    cam.location = look + d * 6
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
    for tr in rig.animation_data.nla_tracks:
        tr.mute = True
    only = os.environ.get("RIG_CLIPS")
    for name, a, frames in ACTIONS:
        if only and name not in only.split(","):
            continue
        rig.animation_data.action = a
        n = 6 if frames > 4 else 2
        for i in range(n):
            f = round(frames * i / (n - (0 if name in ("walk", "run", "crouch_walk", "idle", "crouch", "strafe_r", "strafe_l") else 1)))
            scene.frame_set(f)
            scene.render.filepath = os.path.join(PREVIEW, f"{name}_{i}.png")
            bpy.ops.render.render(write_still=True)
