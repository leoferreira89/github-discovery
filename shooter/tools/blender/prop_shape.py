import math, os, sys
import bpy
from mathutils import Vector

src, out, png = sys.argv[sys.argv.index("--") + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=src)
ob = next(o for o in scene.objects if o.type == "MESH")
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
# Keep the biggest piece only (floaters out).
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="LOOSE")
bpy.ops.object.mode_set(mode="OBJECT")
parts = [o for o in scene.objects if o.type == "MESH"]
ob = max(parts, key=lambda o: len(o.data.polygons))
for o in parts:
    if o is not ob:
        bpy.data.objects.remove(o, do_unlink=True)
m = ob.modifiers.new("d", "DECIMATE")
m.ratio = 80000 / len(ob.data.polygons)
bpy.context.view_layer.objects.active = ob
bpy.ops.object.modifier_apply(modifier="d")
bpy.ops.object.shade_smooth()
print("FACES", len(ob.data.polygons), "DIMS", tuple(round(v, 3) for v in ob.dimensions))
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False)

mat = bpy.data.materials.new("clay")
mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.6, 0.6, 0.62, 1)
ob.data.materials.clear()
ob.data.materials.append(mat)
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.3, 0.3, 0.32, 1)
for nm, rot, e in (("key", (50, 0, 30), 4.0), ("fill", (70, 0, -130), 1.5)):
    lt = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN")); lt.data.energy = e
    lt.rotation_euler = tuple(math.radians(a) for a in rot); scene.collection.objects.link(lt)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam)
cam.data.type = "ORTHO"; cam.data.ortho_scale = 2.6
scene.camera = cam
scene.render.engine = "BLENDER_EEVEE"; scene.view_settings.view_transform = "Standard"
scene.render.resolution_x, scene.render.resolution_y = 900, 600
c = sum((ob.matrix_world @ Vector(b) for b in ob.bound_box), Vector()) / 8
for i, yaw in enumerate((35, 145, 270)):
    a = math.radians(yaw)
    cam.location = c + Vector((math.sin(a) * 6, -math.cos(a) * 6, 3))
    cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = png.replace(".png", f"_{i}.png")
    bpy.ops.render.render(write_still=True)
