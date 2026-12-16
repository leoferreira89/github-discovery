"""Curl the Jack Russell's tail (2026-12-16): Hunyuan made it straight up (a curled tail confuses it), the real dog's
curls forward over his back. The tail's vertices bend about the side axis, more the further up the tail they are.

  blender -b --factory-startup -P tools/blender/dog_tail_curl.py -- in.glb out.glb [preview.png] [--probe]

--probe: only prints the rear of the dog slice by slice (width per height), to find where the tail starts.
"""
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
PROBE = "--probe" in argv
argv = [a for a in argv if a != "--probe"]
src, dst = argv[0], argv[1]
prev = argv[2] if len(argv) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
mesh = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mw = mesh.matrix_world
vs = mesh.data.vertices
P = [mw @ v.co for v in vs]
ys = [p.y for p in P]
zs = [p.z for p in P]
y0, y1, z1 = min(ys), max(ys), max(zs)
L = y1 - y0
# glTF +z (the dog's front) imports as Blender -y: the nose is at y0, the tail at y1.
print(f"DIMS y {y0:.3f}..{y1:.3f} z ..{z1:.3f}")

if PROBE:
    rear = [p for p in P if p.y > y1 - 0.25 * L]
    for i in range(20):
        a, b = z1 * i / 20, z1 * (i + 1) / 20
        sl = [p for p in rear if a <= p.z < b]
        if not sl:
            continue
        print(f"z {a:.3f}-{b:.3f}  n {len(sl):5d}  x {min(p.x for p in sl):+.3f}..{max(p.x for p in sl):+.3f}"
              f"  y {min(p.y for p in sl):+.3f}..{max(p.y for p in sl):+.3f}")
    sys.exit(0)

BASE_Z = float(next(a.split("=")[1] for a in argv if a.startswith("base=")))
CURL = math.radians(float(next((a.split("=")[1] for a in argv if a.startswith("curl=")), "150")))
# The tail: what stands above the rump at the back.
tail = [i for i, p in enumerate(P) if p.z > BASE_Z and p.y > y1 - 0.3 * L]
base_y = sum(P[i].y for i in tail if P[i].z < BASE_Z + 0.02) / max(1, sum(1 for i in tail if P[i].z < BASE_Z + 0.02))
top = max(P[i].z for i in tail)
span = top - BASE_Z
print(f"TAIL {len(tail)} verts, base z {BASE_Z:.3f} y {base_y:.3f}, {span:.3f} long, curl {math.degrees(CURL):.0f} deg")

inv = mw.inverted()
for i in tail:
    p = P[i]
    # How far up the tail (0 at the base, 1 at the tip); the bend grows along it, so the curve is smooth.
    s = (p.z - BASE_Z) / span
    # A circular bend: the tail's line becomes an arc of `CURL` radians, bending forward (towards the head, -y).
    ang = CURL * s
    r = span / CURL
    # The point's offset from the tail's centre line (back-front) stays across the arc.
    off = p.y - base_y
    cx, cz = base_y - r, BASE_Z  # the arc's centre, in front of the base
    ry = cx + (r + off) * math.cos(ang)
    rz = cz + (r + off) * math.sin(ang)
    vs[i].co = inv @ Vector((p.x, ry, rz))
mesh.data.update()

bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=False)

if prev:
    cam = bpy.data.cameras.new("cam")
    co = bpy.data.objects.new("cam", cam)
    bpy.context.scene.collection.objects.link(co)
    co.location = (1.6 * L * 1.6, (y0 + y1) / 2, z1 * 0.6)
    co.rotation_euler = (math.radians(90), 0, math.radians(90))
    cam.type = "ORTHO"
    cam.ortho_scale = L * 1.5
    bpy.context.scene.camera = co
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.rotation_euler = (math.radians(50), 0, math.radians(60))
    bpy.context.scene.collection.objects.link(sun)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.filepath = prev
    bpy.ops.render.render(write_still=True)
print("done")
