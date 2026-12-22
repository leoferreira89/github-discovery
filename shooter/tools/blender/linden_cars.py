"""
Linden Avenue's parked cars (map 3, spec 0055): four of the 1940s fleet, each cut down for the Whitlock's triangle budget
by car_painted.py itself (CAR_FACES: it decimates the painted mesh, then projects the sheet's views onto what is left,
which a decimation after the fact cannot), put on one 2048² atlas (a 1024² quarter each) so they share one material.

    blender -b --factory-startup -P tools/blender/linden_cars.py -- out.glb kind:glb [kind:glb ...] [--preview dir]

Output: one mesh per car, `linden_<kind>` (material LindenCars), each as car_painted.py left it: wheels on z = 0,
centred, front at +Y (glTF −Z).
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ARGS = sys.argv[sys.argv.index("--") + 1 :]
PREVIEW = None
if "--preview" in ARGS:
    i = ARGS.index("--preview")
    PREVIEW = os.path.abspath(ARGS[i + 1])
    ARGS = ARGS[:i] + ARGS[i + 2 :]
OUT = os.path.abspath(ARGS[0])
CARS = [a.split(":", 1) for a in ARGS[1:]]
# Its by-products (the atlas, the previews) named for it: linden_cars_baked.glb → linden_cars_atlas.png, ...
STEM = os.path.splitext(os.path.basename(OUT))[0].removesuffix("_baked")
if len(CARS) > 4:
    sys.exit("four cars at most (a 2 x 2 atlas)")
Q = 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
atlas = np.zeros((2 * Q, 2 * Q, 4), np.float32)
atlas[..., 3] = 1
objs = []
for slot, (kind, path) in enumerate(CARS):
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(path))
    mesh = next(o for o in scene.objects if o not in before and o.type == "MESH")
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    # Bake the import's transform in (the exporter's Y-up turn), so the car stands as car_painted.py built it.
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Its texture into its quarter of the atlas, its UVs with it (pulled in half a texel from the quarter's edges).
    img = next(n.image for n in mesh.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    if img.size[0] != Q or img.size[1] != Q:
        img.scale(Q, Q)
    atlas[(slot // 2) * Q : (slot // 2 + 1) * Q, (slot % 2) * Q : (slot % 2 + 1) * Q] = np.array(img.pixels[:], np.float32).reshape(Q, Q, 4)
    uv = mesh.data.uv_layers.active.data
    co = np.zeros(len(uv) * 2, np.float32)
    uv.foreach_get("uv", co)
    co = np.clip(co.reshape(-1, 2), 0.5 / Q, 1 - 0.5 / Q) * 0.5 + [(slot % 2) * 0.5, (slot // 2) * 0.5]
    uv.foreach_set("uv", co.ravel())
    mesh.name = mesh.data.name = f"linden_{kind}"
    objs.append(mesh)
    print("LINDEN", mesh.name, len(mesh.data.polygons), "faces")

image = bpy.data.images.new("linden_cars", 2 * Q, 2 * Q)
image.pixels.foreach_set(atlas.ravel())
image.filepath_raw = os.path.join(os.path.dirname(OUT), f"{STEM}_atlas.png")
image.file_format = "PNG"
image.save()
m = bpy.data.materials.new("LindenCars")
m.use_nodes = True
bsdf = m.node_tree.nodes["Principled BSDF"]
t = m.node_tree.nodes.new("ShaderNodeTexImage")
t.image = image
m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.35
bsdf.inputs["Metallic"].default_value = 0.3
for o in objs:
    o.data.materials.clear()
    o.data.materials.append(m)
for o in list(scene.objects):
    if o not in objs:
        bpy.data.objects.remove(o)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    for i, o in enumerate(objs):
        o.location.x = (i - (len(objs) - 1) / 2) * 2.6
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.32, 0.32, 0.34, 1)
    for nm, rot, e in (("key", (50, 0, 30), 4.0), ("fill", (70, 0, -130), 1.6)):
        lt = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        lt.data.energy = e
        lt.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(lt)
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1400, 700
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.6 * len(objs) + 1.5
    scene.camera = cam
    look = Vector((0, 0, 0.8))
    for nm, yaw, up in (("front_q", 30, 0.35), ("rear_q", 210, 0.35)):
        a = math.radians(yaw)
        cam.location = look + Vector((math.sin(a), math.cos(a), up)).normalized() * 20
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, f"{STEM}_{nm}.png")
        bpy.ops.render.render(write_still=True)
