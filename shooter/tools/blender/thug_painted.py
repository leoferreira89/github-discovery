"""
A thug textured by Hunyuan3D-2.1's PBR paint model instead of thug_hy.py's three-view projection.
Input: images/hunyuan/<name>_painted/mesh.obj (+ mesh.jpg albedo), from ../hunyuan3d21/paint_thugs.py.

    blender -b --factory-startup -P tools/blender/thug_painted.py -- <name> <height_m> out.glb [preview_dir]

Output matches thug_hy.py: one mesh, one material, feet at z = 0, <height> tall, facing -Y in Blender.
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
NAME, HEIGHT = ARGS[0], float(ARGS[1])
OUT = os.path.abspath(ARGS[2])
PREVIEW = os.path.abspath(ARGS[3]) if len(ARGS) > 3 else None
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images", "hunyuan", f"{NAME}_painted")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

bpy.ops.wm.obj_import(filepath=os.path.join(DIR, "mesh.obj"))
body = next(o for o in scene.objects if o.type == "MESH")
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.shade_smooth()

albedo = next((os.path.join(DIR, f) for f in ("mesh.jpg", "mesh.png") if os.path.exists(os.path.join(DIR, f))), None)
if not albedo:
    sys.exit(f"no albedo texture in {DIR}")
img = bpy.data.images.load(albedo)
rough_path = os.path.join(DIR, "mesh_roughness.jpg")
rough = 0.8
if os.path.exists(rough_path):
    r = bpy.data.images.load(rough_path)
    px = np.array(r.pixels[:], np.float32).reshape(-1, r.channels)
    rough = float(np.clip(px[:, 1].mean(), 0.45, 0.95))  # one value: the game material has no roughness map

m = bpy.data.materials.new(f"{NAME.title()}Body")
m.use_nodes = True
bsdf = m.node_tree.nodes["Principled BSDF"]
t = m.node_tree.nodes.new("ShaderNodeTexImage")
t.image = img
m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = rough
body.data.materials.clear()
body.data.materials.append(m)
body.name = NAME.title()

co = np.array([v.co[:] for v in body.data.vertices])
LO, HI = co.min(0), co.max(0)
s = HEIGHT / (HI[2] - LO[2])
body.location = (-(LO[0] + HI[0]) / 2 * s, -(LO[1] + HI[1]) / 2 * s, -LO[2] * s)
body.scale = (s, s, s)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
print("painted", NAME, "faces", len(body.data.polygons), "roughness", round(rough, 2))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.3, 0.3, 0.32)
    for name, rot, e in (("key", (55, 0, 20), 4.0), ("fill", (65, 0, -60), 1.5), ("rim", (60, 0, 190), 2.5)):
        lt = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
        lt.data.energy = e
        lt.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(lt)
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = scene.render.resolution_y = 700
    for name, d, ortho, look in (("front", (0, -1, 0), HEIGHT + 0.1, (0, 0, HEIGHT / 2)),
                                 ("back", (0, 1, 0), HEIGHT + 0.1, (0, 0, HEIGHT / 2)),
                                 ("q", (0.6, -0.8, 0.25), HEIGHT + 0.1, (0, 0, HEIGHT / 2)),
                                 ("face", (0.3, -1, 0.05), 0.4, (0, 0, HEIGHT - 0.18))):
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        scene.collection.objects.link(cam)
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = ortho
        look = Vector(look)
        cam.location = look + Vector(d).normalized() * 6
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        scene.render.filepath = os.path.join(PREVIEW, f"painted_{name}.png")
        bpy.ops.render.render(write_still=True)
