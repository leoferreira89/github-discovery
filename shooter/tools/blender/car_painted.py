"""
A car from Hunyuan3D: the 2mv shape painted by Hunyuan3D-2.1 (images/hunyuan/<name>_painted/mesh.obj + mesh.jpg),
cut to a game budget and stretched to the real car's size (Hunyuan rescales each view on its own, so the
proportions come out stubby), front at +Y like cars.py.

    blender -b --factory-startup -P tools/blender/car_painted.py -- <name> <length> <width> <height> out.glb [preview_dir]

Output: one mesh `car_<name>` (one material, Paint<Name>), wheels on z = 0, centred, facing +Y (glTF -Z).
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
NAME = ARGS[0]
L, W, H = (float(v) for v in ARGS[1:4])
OUT = os.path.abspath(ARGS[4])
PREVIEW = os.path.abspath(ARGS[5]) if len(ARGS) > 5 else None
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images", "hunyuan", f"{NAME}_painted")
FACES = int(os.environ.get("CAR_FACES", 24000))  # the 1940s fleet: 12000 (cars40.sh), nobody sees the difference

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.wm.obj_import(filepath=os.path.join(DIR, "mesh.obj"))
meshes = [o for o in scene.objects if o.type == "MESH"]
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(body.data.polygons) > FACES:
    d = body.modifiers.new("d", "DECIMATE")
    d.ratio = FACES / len(body.data.polygons)
    bpy.ops.object.modifier_apply(modifier="d")
bpy.ops.object.shade_smooth()

albedo = next(os.path.join(DIR, f) for f in ("mesh.jpg", "mesh.png") if os.path.exists(os.path.join(DIR, f)))
m = bpy.data.materials.new(f"Paint{NAME.split('_')[-1].title()}")
m.use_nodes = True
bsdf = m.node_tree.nodes["Principled BSDF"]
t = m.node_tree.nodes.new("ShaderNodeTexImage")
t.image = bpy.data.images.load(albedo)
m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.35
bsdf.inputs["Metallic"].default_value = 0.3
bsdf.inputs["Coat Weight"].default_value = 0.6
body.data.materials.clear()
body.data.materials.append(m)

# Long axis along Y, front at +Y: Hunyuan's front view faces -Y.
co = np.array([v.co[:] for v in body.data.vertices])
ext = co.max(0) - co.min(0)
if ext[0] > ext[1]:
    body.rotation_euler = (0, 0, math.pi / 2)
else:
    body.rotation_euler = (0, 0, math.pi)
bpy.ops.object.transform_apply(rotation=True)
co = np.array([v.co[:] for v in body.data.vertices])
lo, hi = co.min(0), co.max(0)
s = np.array([W, L, H]) / (hi - lo)
body.location = tuple(-(lo + hi) / 2 * s * [1, 1, 0] - [0, 0, lo[2] * s[2]])
body.scale = tuple(s)
bpy.ops.object.transform_apply(location=True, scale=True)
body.name = body.data.name = f"car_{NAME.split('_')[-1]}"


def project_views():
    """Hunyuan paints from the front picture only, so it guesses the rear (no tail lights) and the wheels.
    Re-bake the albedo with the sheet's side picture on the outward sides and its rear picture on the back."""
    hy = os.path.join(os.path.dirname(DIR))
    side_p, back_p = (os.path.join(hy, f"{NAME}_proj_{v}.png") for v in ("left", "back"))
    if not (os.path.exists(side_p) and os.path.exists(back_p)):
        print("no projection cut-outs, keeping Hunyuan's paint")
        return
    nt = m.node_tree
    N = nt.nodes
    lk = nt.links.new

    def math(op, a, b=None, clamp=False):
        n = N.new("ShaderNodeMath")
        n.operation = op
        n.use_clamp = clamp
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                lk(v, n.inputs[i])
        return n.outputs[0]

    pos = N.new("ShaderNodeSeparateXYZ")
    lk(N.new("ShaderNodeTexCoord").outputs["Object"], pos.inputs[0])
    nrm = N.new("ShaderNodeSeparateXYZ")
    lk(N.new("ShaderNodeNewGeometry").outputs["Normal"], nrm.inputs[0])
    x, y, z = pos.outputs
    nx, ny, _ = nrm.outputs

    def sample(path, u):
        uv = N.new("ShaderNodeCombineXYZ")
        lk(u, uv.inputs[0])
        lk(math("DIVIDE", z, H), uv.inputs[1])
        tex = N.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path)
        tex.extension = "CLIP"
        lk(uv.outputs[0], tex.inputs[0])
        return tex

    side = sample(side_p, math("DIVIDE", math("ADD", y, L / 2), L))  # nose to the right = car's right side
    back = sample(back_p, math("DIVIDE", math("ADD", x, W / 2), W))  # seen from behind, +X on the right
    # Lettering (POLICE, a bakery's name) would read backwards on the far side from the mirrored picture: a picture
    # of that side itself (nose to the left, unmirrored: <name>_proj_other.png) goes there instead, when there is one.
    other_p = os.path.join(hy, f"{NAME}_proj_other.png")
    if os.path.exists(other_p):
        other = sample(other_p, math("DIVIDE", math("SUBTRACT", L / 2, y), L))
        far = N.new("ShaderNodeMix")
        far.data_type = "RGBA"
        lk(math("LESS_THAN", x, 0), far.inputs["Factor"])
        lk(side.outputs["Color"], far.inputs[6])
        lk(other.outputs["Color"], far.inputs[7])
        far_a = math("ADD", math("MULTIPLY", side.outputs["Alpha"], math("GREATER_THAN", x, 0)),
                     math("MULTIPLY", other.outputs["Alpha"], math("LESS_THAN", x, 0)))
        side_color, side_alpha = far.outputs[2], far_a
        print("other side projected")
    else:
        side_color, side_alpha = side.outputs["Color"], side.outputs["Alpha"]
    # Outward-facing sides only (not the inside of a pickup bed), the rear only behind the rear axle.
    ws = math("MULTIPLY", math("MULTIPLY", math("SUBTRACT", math("MULTIPLY", nx, math("SIGN", x)), 0.45), 4, True),
              side_alpha)
    behind = math("MULTIPLY", math("SUBTRACT", math("MULTIPLY", y, -1), L * 0.3), 10, True)
    wb = math("MULTIPLY", math("MULTIPLY", math("MULTIPLY", math("SUBTRACT", math("MULTIPLY", ny, -1), 0.45), 4, True),
                               behind), back.outputs["Alpha"])
    mix1 = N.new("ShaderNodeMix")
    mix1.data_type = "RGBA"
    lk(ws, mix1.inputs["Factor"])
    lk(t.outputs["Color"], mix1.inputs[6])
    lk(side_color, mix1.inputs[7])
    mix2 = N.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    lk(wb, mix2.inputs["Factor"])
    lk(mix1.outputs[2], mix2.inputs[6])
    lk(back.outputs["Color"], mix2.inputs[7])
    emit = N.new("ShaderNodeEmission")
    lk(mix2.outputs[2], emit.inputs[0])
    out = N["Material Output"]
    keep = out.inputs["Surface"].links[0].from_socket
    lk(emit.outputs[0], out.inputs["Surface"])

    size = t.image.size[0]
    baked = bpy.data.images.new(f"{NAME}_albedo", size, size)
    target = N.new("ShaderNodeTexImage")
    target.image = baked
    N.active = target
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    scene.cycles.device = "CPU"
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.bake(type="EMIT", margin=16)
    baked.filepath_raw = os.path.join(DIR, "albedo_projected.png")
    baked.file_format = "PNG"
    baked.save()
    # Back to the plain material, now reading the baked albedo.
    lk(keep, out.inputs["Surface"])
    t.image = baked
    for n in (emit, mix1, mix2, side, back, target):
        N.remove(n)
    print("projected side + rear views")


project_views()
print("CAR", body.name, "faces", len(body.data.polygons), "stretch", tuple(round(v / s.min(), 2) for v in s))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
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
    scene.render.resolution_x, scene.render.resolution_y = 1000, 650
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = L * 1.15
    scene.camera = cam
    look = Vector((0, 0, H / 2))
    for nm, yaw, up in (("front_q", 35, 0.45), ("rear_q", 215, 0.45), ("side", 90, 0.05)):
        a = math.radians(yaw)
        cam.location = look + Vector((math.sin(a), math.cos(a), up)).normalized() * 12
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, f"{NAME}_{nm}.png")
        bpy.ops.render.render(write_still=True)
