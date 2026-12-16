"""Rig a Hunyuan dog with a Quaternius dog's skeleton and clips (2026-12-16).

  blender -b --factory-startup -P tools/blender/dog_rig.py -- donor.gltf dog.glb out.glb preview_dir [--probe]

The donor (Quaternius Shiba Inu / Husky, CC0) is scaled per axis so its body's box matches the dog's, then the dog's
vertices take the donor's skin weights from the nearest donor surface, and the donor's mesh is dropped. The clips come
along unchanged (the armature object's scale stretches them to the new size).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
PROBE = "--probe" in argv
argv = [a for a in argv if not a.startswith("--")]
donor_p, dog_p, out_p, prev_dir = argv[:4]

bpy.ops.wm.read_factory_settings(use_empty=True)


def imp(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def box(obs):
    pts = [o.matrix_world @ Vector(c) for o in obs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


d_obs = imp(donor_p)
arm = next(o for o in d_obs if o.type == "ARMATURE")
# Skinned meshes only: the Quaternius files also hold a stray unweighted Icosphere.
d_mesh = [o for o in d_obs if o.type == "MESH" and o.vertex_groups]
for o in d_obs:
    if o.type == "MESH" and not o.vertex_groups:
        bpy.data.objects.remove(o)
# Rest pose for measuring and transferring.
arm.data.pose_position = "REST"
bpy.context.view_layer.update()
dlo, dhi = box(d_mesh)
head = arm.matrix_world @ arm.data.bones["Head"].head_local
tail = arm.matrix_world @ arm.data.bones["Tail1"].head_local
print(f"DONOR box {tuple(round(v, 3) for v in dlo)} {tuple(round(v, 3) for v in dhi)} head {tuple(round(v, 3) for v in head)} tail {tuple(round(v, 3) for v in tail)}")
print("ACTIONS", [a.name for a in bpy.data.actions])

g_obs = imp(dog_p)
dog = next(o for o in g_obs if o.type == "MESH")
glo, ghi = box([dog])
print(f"DOG box {tuple(round(v, 3) for v in glo)} {tuple(round(v, 3) for v in ghi)}")
if PROBE:
    sys.exit(0)

# Face the donor the dog's way: the dog's nose is at -y. Turn the donor so its head is at -y too.
if head.y > tail.y:
    arm.rotation_euler.z += math.pi
    bpy.context.view_layer.update()
    dlo, dhi = box(d_mesh)
# Scale per axis and move so the boxes match (feet on the ground, centred).
s = Vector(((ghi.x - glo.x) / (dhi.x - dlo.x), (ghi.y - glo.y) / (dhi.y - dlo.y), (ghi.z - glo.z) / (dhi.z - dlo.z)))
print(f"SCALE {tuple(round(v, 3) for v in s)}")
arm.scale = Vector((arm.scale.x * s.x, arm.scale.y * s.y, arm.scale.z * s.z))
bpy.context.view_layer.update()
dlo, dhi = box(d_mesh)
arm.location += Vector(((glo.x + ghi.x) / 2 - (dlo.x + dhi.x) / 2, (glo.y + ghi.y) / 2 - (dlo.y + dhi.y) / 2, glo.z - dlo.z))
bpy.context.view_layer.update()

# The donor's skin weights, read off its surface at rest: for each dog vertex, the nearest point on the donor's
# surface, its triangle's three weights blended by where the point falls. (Blender's Data Transfer modifier, applied
# from a script, left every weight at zero.)
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

tris, wts, pts = [], [], []
for src in d_mesh:
    me = src.data
    me.calc_loop_triangles()
    names = [g.name for g in src.vertex_groups]
    base = len(pts)
    for v in me.vertices:
        pts.append(src.matrix_world @ v.co)
        wts.append({names[g.group]: g.weight for g in v.groups if g.weight > 0})
    tris += [tuple(base + i for i in t.vertices) for t in me.loop_triangles]
bvh = BVHTree.FromPolygons(pts, tris)
print("DONOR meshes", [(s.name, len(s.data.vertices), len(s.vertex_groups)) for s in d_mesh], "weighted", sum(1 for w in wts if w), "tris", len(tris))
deform = {b.name for b in arm.data.bones if b.use_deform}
print("DEFORM", len(deform), sorted(deform)[:5])

dog.parent = None
for o in g_obs:
    if o is not dog and o.name in bpy.data.objects:
        bpy.data.objects.remove(o)
dmw = dog.matrix_world
vw = []
for v in dog.data.vertices:
    p = dmw @ v.co
    hit, _n, ti, _d = bvh.find_nearest(p)
    a, b, c = (pts[i] for i in tris[ti])
    # Barycentric weights of the hit point in its triangle.
    t = barycentric_transform(hit, a, b, c, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
    acc = {}
    for k, i in enumerate(tris[ti]):
        for n, w in wts[i].items():
            if n in deform:
                acc[n] = acc.get(n, 0) + w * max(0.0, t[k])
    vw.append(acc)
# Smooth along the dog's edges: the donor is low-poly, so its weight borders are sharp.
nb = [[] for _ in dog.data.vertices]
for e in dog.data.edges:
    i, j = e.vertices
    nb[i].append(j)
    nb[j].append(i)
for _ in range(4):
    nxt = []
    for i, acc in enumerate(vw):
        m = dict((n, w * 0.5) for n, w in acc.items())
        if nb[i]:
            f = 0.5 / len(nb[i])
            for j in nb[i]:
                for n, w in vw[j].items():
                    m[n] = m.get(n, 0) + w * f
        else:
            m = dict(acc)
        nxt.append(m)
    vw = nxt
# A leg's weights stay on its own side: the donor's legs are close together, so the nearest surface for the inside of
# one thigh can be the other thigh (the walk then tears the inner legs).
side = {}
for b in arm.data.bones:
    if b.use_deform and (b.name.endswith(".L") or b.name.endswith(".R")) and ("Leg" in b.name or "Shoulder" in b.name):
        side[b.name] = 1 if (arm.matrix_world @ b.head_local).x > 0 else -1
# The tail (optional `tail=ymin,xhalf,zmin` in the dog's frame, rear at +y): what lies behind the legs within xhalf
# of the middle swings with the first tail bone only. The donor carries its tail curled up, so a hanging tail's
# nearest donor surface is the back legs, and each further tail bone pivots somewhere in the air above the rump.
tail_arg = next((a.split("=")[1] for a in argv if a.startswith("tail=")), None)
tail_y, tail_x, tail_z = (float(v) for v in tail_arg.split(",")) if tail_arg else (None, None, None)


def smooth(a, b, t):
    t = min(1.0, max(0.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


n_tail = 0
for i, acc in enumerate(vw):
    p = dmw @ dog.data.vertices[i].co
    for n in list(acc):
        if n in side and side[n] * p.x < -0.004:
            del acc[n]
    if tail_y is not None and p.z > tail_z:
        f = smooth(tail_y - 0.01, tail_y + 0.01, p.y) * (1 - smooth(tail_x, tail_x + 0.015, abs(p.x)))
        if f > 0:
            n_tail += 1
            tot = sum(acc.values()) or 1
            for n in acc:
                acc[n] *= (1 - f) / tot
            acc["Tail1"] = acc.get("Tail1", 0) + f
print("TAIL verts", n_tail, "legs", len(side))
for n in deform:
    if n not in dog.vertex_groups:
        dog.vertex_groups.new(name=n)
print("GROUPS on dog", len(dog.vertex_groups), dog.name, dog.data.name, dog.data.users)
for i, acc in enumerate(vw):
    top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
    tot = sum(w for _, w in top) or 1
    for n, w in top:
        dog.vertex_groups[n].add([i], w / tot, "REPLACE")
for src in d_mesh:
    bpy.data.objects.remove(src)

mw = dog.matrix_world.copy()
dog.parent = arm
dog.matrix_world = mw
mod = dog.modifiers.new("arm", "ARMATURE")
mod.object = arm
arm.data.pose_position = "POSE"
arm.name = "dog_rig"

n = sum(1 for v in dog.data.vertices if v.groups)
print("WEIGHTED", n, "of", len(dog.data.vertices))
bpy.ops.export_scene.gltf(filepath=out_p, export_format="GLB", export_animation_mode="ACTIONS", export_force_sampling=True)
print("EXPORTED", out_p)

# Previews: side view of a few frames of each clip.
sc = bpy.context.scene
sc.render.engine = "BLENDER_WORKBENCH"
sc.display.shading.color_type = "TEXTURE"
sc.render.resolution_x, sc.render.resolution_y = 360, 300
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
cam.data.type = "ORTHO"
L = ghi.y - glo.y
cam.data.ortho_scale = L * 1.6
cam.location = (3, (glo.y + ghi.y) / 2, (ghi.z) * 0.55)
cam.rotation_euler = (math.radians(90), 0, math.radians(90))
sc.camera = cam
os.makedirs(prev_dir, exist_ok=True)
ad = arm.animation_data or arm.animation_data_create()
for tr in list(ad.nla_tracks):
    ad.nla_tracks.remove(tr)
for act in bpy.data.actions:
    ad.action = act
    if hasattr(ad, "action_slot") and act.slots:
        ad.action_slot = act.slots[0]
    f0, f1 = (int(v) for v in act.frame_range)
    for k, f in enumerate((f0, (2 * f0 + f1) // 3, (f0 + 2 * f1) // 3)):
        sc.frame_set(f)
        sc.render.filepath = os.path.join(prev_dir, f"{act.name}_{k}.png")
        bpy.ops.render.render(write_still=True)
print("PREVIEWS done")
