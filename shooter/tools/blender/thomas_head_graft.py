"""
Thomas's own head on his body (2026-12-18). In the full-body Hunyuan mesh the head is too small a part to come out
well (pits for eyes, a mangled mouth), so the head is generated on its own from a head-only sheet
(images/thomas5/headsheet.png -> images/hunyuan/thomas5head_baked.glb, 1 unit tall, bust cut at the neck) and swapped
in: the body's head is cut away above the collar, the new head scaled to a man's size and set on the neck, its neck
running down inside the collar. Two materials (body, head), one object.

    blender -b --factory-startup -P tools/blender/thomas_head_graft.py

Writes images/hunyuan/thomas5_full.glb (A-pose, 1.86 m, feet at 0, facing -Y).
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
HY = os.path.join(HERE, "images", "hunyuan")
# "-- shirt": the same head on him in his shirt sleeves (images/thomas5/sheet_shirt.png -> thomas5s_baked.glb).
SHIRT = "shirt" in sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else False
BODY = os.path.join(HY, "thomas5s_baked.glb" if SHIRT else "thomas5_baked_noface.glb")
HEAD = os.path.join(HY, "thomas5head_baked.glb")
OUT = os.path.join(HY, "thomas5s_full.glb" if SHIRT else "thomas5_full.glb")

K = 0.344  # head units -> metres: crown to the beard's end is 0.80 units, 0.275 m on him
CROWN = 1.865  # where the new crown sits (the old one: 1.86)
FWD = 0.010  # the head's shift forward, to put its nose where the old one was
HEAD_CUT = 0.15  # head units: below this the bust's rim (painted as a white collar) goes
SHEET = os.path.join(HERE, "images", "thomas5", "sheet_shirt.png" if SHIRT else "sheet_a.png")
SH_SCALE, SH_CX, SH_TOP = (483.3, 335.0, 14.0) if SHIRT else (483.3, 338.0, 15.0)  # the sheet's front view: px per metre, his centre line, his crown
CH_X, CH_Z0, CH_Z1 = 0.10, 1.32, 1.60  # the box that is painted again
NECK_Z = 1.60
NECK_BLEND = 1.605  # below this the new neck's tone runs into the throat's  # the body is cut away above this, inside the collar


def load(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    ob = next(o for o in new if o.type == "MESH")
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o is not ob:
            bpy.data.objects.remove(o, do_unlink=True)
    ob.name = name
    return ob


def cut(ob, gone):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if gone(v.co)], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()


def repaint_chest(ob):
    """The open collar, the throat and the tie knot, painted again from the design sheet's front view: Hunyuan's paint
    is at its worst there (smears on the throat, black blots on the collar points). Each texel of the faces that face
    forward in that box takes the sheet's colour where a ray from the front reaches it first."""
    me = ob.data
    img = next(n.image for n in me.materials[0].node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    W, H = img.size
    tex = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    sh = bpy.data.images.load(SHEET)
    sw, sh_h = sh.size
    src = np.array(sh.pixels[:], dtype=np.float32).reshape(sh_h, sw, 4)[::-1]  # row 0 at the top
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bvh = BVHTree.FromBMesh(bm)
    uvl = bm.loops.layers.uv.active
    done = 0
    for f in bm.faces:
        c = f.calc_center_median()
        if not (abs(c.x) < CH_X + 0.03 and CH_Z0 - 0.03 < c.z < CH_Z1 + 0.03 and -f.normal.y > 0.15 and c.y < 0.02):
            continue
        P = [l.vert.co for l in f.loops]
        U = [(l[uvl].uv.x * W, l[uvl].uv.y * H) for l in f.loops]
        x0, x1 = int(min(u[0] for u in U)), int(max(u[0] for u in U)) + 1
        y0, y1 = int(min(u[1] for u in U)), int(max(u[1] for u in U)) + 1
        den = (U[1][1] - U[2][1]) * (U[0][0] - U[2][0]) + (U[2][0] - U[1][0]) * (U[0][1] - U[2][1])
        if abs(den) < 1e-9:
            continue
        for ty in range(y0, y1 + 1):
            for tx in range(x0, x1 + 1):
                px, py = tx + 0.5, ty + 0.5
                a = ((U[1][1] - U[2][1]) * (px - U[2][0]) + (U[2][0] - U[1][0]) * (py - U[2][1])) / den
                b = ((U[2][1] - U[0][1]) * (px - U[2][0]) + (U[0][0] - U[2][0]) * (py - U[2][1])) / den
                c2 = 1 - a - b
                if min(a, b, c2) < -0.35 or not (0 <= tx < W and 0 <= ty < H):
                    continue
                p = P[0] * a + P[1] * b + P[2] * c2
                hit = bvh.ray_cast(Vector((p.x, -2.0, p.z)), Vector((0, 1, 0)))[0]
                if hit is None or abs(hit.y - p.y) > 0.012:
                    continue
                w = smooth(CH_X, CH_X - 0.02, abs(p.x)) * smooth(CH_Z0, CH_Z0 + 0.07, p.z) * smooth(CH_Z1, CH_Z1 - 0.015, p.z)
                w *= smooth(0.15, 0.4, -f.normal.y)
                sx = SH_CX + p.x * SH_SCALE
                sy = SH_TOP + (1.86 - p.z) * SH_SCALE
                ix, iy = int(sx), int(sy)
                if w <= 0 or not (0 <= ix < sw - 1 and 0 <= iy < sh_h - 1):
                    continue
                fx, fy = sx - ix, sy - iy
                col = (src[iy, ix] * (1 - fx) + src[iy, ix + 1] * fx) * (1 - fy) + (src[iy + 1, ix] * (1 - fx) + src[iy + 1, ix + 1] * fx) * fy
                tex[ty, tx, :3] = tex[ty, tx, :3] * (1 - w) + col[:3] * w
                done += 1
    bm.free()
    img.pixels.foreach_set(tex.ravel())
    img.pack()
    print("REPAINT", done, "texels")


def blend_neck(ob):
    """The new neck's last 3 cm take the throat's tone (the sheet's, which the body's throat is painted from), so the
    two skins meet without a line."""
    me = ob.data
    img = next(n.image for n in me.materials[0].node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    W, H = img.size
    tex = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    sh = bpy.data.images.load(SHEET)
    sw, sh_h = sh.size
    src = np.array(sh.pixels[:], dtype=np.float32).reshape(sh_h, sw, 4)[::-1]
    y0, y1 = int(SH_TOP + (1.86 - 1.565) * SH_SCALE), int(SH_TOP + (1.86 - 1.545) * SH_SCALE) + 1
    x0, x1 = int(SH_CX - 0.025 * SH_SCALE), int(SH_CX + 0.025 * SH_SCALE) + 1
    throat = src[y0:y1, x0:x1, :3].reshape(-1, 3).mean(0)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    uvl = bm.loops.layers.uv.active
    hit = {}
    for f in bm.faces:
        if f.calc_center_median().z > NECK_BLEND + 0.01:
            continue
        P = [l.vert.co for l in f.loops]
        U = [(l[uvl].uv.x * W, l[uvl].uv.y * H) for l in f.loops]
        den = (U[1][1] - U[2][1]) * (U[0][0] - U[2][0]) + (U[2][0] - U[1][0]) * (U[0][1] - U[2][1])
        if abs(den) < 1e-9:
            continue
        for ty in range(int(min(u[1] for u in U)), int(max(u[1] for u in U)) + 2):
            for tx in range(int(min(u[0] for u in U)), int(max(u[0] for u in U)) + 2):
                px, py = tx + 0.5, ty + 0.5
                a = ((U[1][1] - U[2][1]) * (px - U[2][0]) + (U[2][0] - U[1][0]) * (py - U[2][1])) / den
                b = ((U[2][1] - U[0][1]) * (px - U[2][0]) + (U[0][0] - U[2][0]) * (py - U[2][1])) / den
                if min(a, b, 1 - a - b) < -0.35 or not (0 <= tx < W and 0 <= ty < H):
                    continue
                p = P[0] * a + P[1] * b + P[2] * (1 - a - b)
                hit[(ty, tx)] = (p.z, abs(p.x) < 0.03 and p.y < 0)
    bm.free()
    low = np.array([tex[k][:3] for k, (z, front) in hit.items() if front and z < NECK_BLEND - 0.02])
    gain = throat / np.maximum(low.mean(0), 1e-4)
    for (ty, tx), (z, _) in hit.items():
        w = smooth(NECK_BLEND, NECK_BLEND - 0.022, z)
        tex[ty, tx, :3] = np.clip(tex[ty, tx, :3] * (1 + (gain - 1) * w), 0, 1)
    img.pixels.foreach_set(tex.ravel())
    img.pack()
    print("NECK", len(hit), "texels, gain", gain)


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


bpy.ops.wm.read_factory_settings(use_empty=True)
body = load(BODY, "Thomas")
head = load(HEAD, "ThomasHead")
body.data.materials[0].name = "ThomasBody"
head.data.materials[0].name = "ThomasHead"

# The body faces -Y: forward is -y. Its head goes, the collar (out at the sides and the back) stays.
repaint_chest(body)

# A clean cut through the neck, higher at the back as a collar stands (a vertex-by-vertex cut leaves the collar in rags), then the old chin's underside.
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, NECK_Z), plane_no=(0, -0.35, 1), clear_outer=True)
for v in bm.verts:  # what is left of the old jaw and throat goes back inside the new neck (deleting it leaves rags)
    if v.co.z > 1.55 and abs(v.co.x) < 0.075 and v.co.y < 0:
        v.co.y = max(v.co.y, -0.045 + 0.008 * smooth(1.55, 1.575, v.co.z))
bm.to_mesh(body.data)
bm.free()
bm = bmesh.new()
bm.from_mesh(head.data)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, HEAD_CUT), plane_no=(0, 0, -1), clear_outer=True)
bm.to_mesh(head.data)
bm.free()
for v in head.data.vertices:
    v.co.x *= K
    v.co.y = v.co.y * K - FWD
    v.co.z = CROWN - (1.0 - v.co.z) * K
    t = 0.2 * smooth(1.625, 1.575, v.co.z)  # the neck narrows into the throat it meets
    v.co.x *= 1 - t
    v.co.y = 0.02 + (v.co.y - 0.02) * (1 - t)
head.data.update()
blend_neck(head)

bpy.ops.object.select_all(action="DESELECT")
head.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
for p in body.data.polygons:
    p.use_smooth = True
zs = [v.co.z for v in body.data.vertices]
print(f"GRAFT {len(body.data.vertices)} verts, {len(body.data.polygons)} faces, z {min(zs):.3f}..{max(zs):.3f}")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print("DONE", OUT)
