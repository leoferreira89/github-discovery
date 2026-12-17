"""
A furniture prop from Hunyuan3D (the office, spec 0027): the 2mv shape painted by Hunyuan3D-2.1
(images/hunyuan/<name>_painted/mesh.obj + mesh.jpg), cut to a game budget, stretched to the real piece's size and
re-baked with the sheet's side and back pictures projected on (car_painted.py's method).

    blender -b --factory-startup -P tools/blender/prop_painted.py -- <name> <depth> <width> <height> out.glb [preview_dir]

Output: one mesh `prop_<name>` (one material, Prop<Name>), standing on z = 0, centred, its front at -Y (glTF +Z, the
front of a RoomKit piece).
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
FACES = int(os.environ.get("PROP_FACES", "12000"))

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
PIECE = NAME[len("prop_"):] if NAME.startswith("prop_") else NAME  # sink_cabinet: the whole name, not just "cabinet"
m = bpy.data.materials.new("Prop" + "".join(w.title() for w in PIECE.split("_")))
m.use_nodes = True
bsdf = m.node_tree.nodes["Principled BSDF"]
t = m.node_tree.nodes.new("ShaderNodeTexImage")
t.image = bpy.data.images.load(albedo)
m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.6
bsdf.inputs["Metallic"].default_value = 0.0
body.data.materials.clear()
body.data.materials.append(m)

# Front at +Y while projecting (as car_painted.py): Hunyuan's front view faces -Y.
body.rotation_euler = (0, 0, math.pi)
bpy.ops.object.transform_apply(rotation=True)
co = np.array([v.co[:] for v in body.data.vertices])
lo, hi = co.min(0), co.max(0)
if os.environ.get("SHEET_RATIO") == "1":
    # Spec 0038: a width or depth that stretches the sheet's own proportions (at the given height) by more than 15%
    # gives way to the sheet's.
    k = H / (hi - lo)[2]
    for i, nm in ((0, "width"), (1, "depth")):
        own = float((hi - lo)[i] * k)
        given = W if i == 0 else L
        if abs(given / own - 1) > 0.15:
            print(f"SHEET {nm} {given:.2f} -> {own:.2f} m (the sheet's proportions at {H:.2f} m tall)")
            if i == 0:
                W = own
            else:
                L = own
s = np.array([W, L, H]) / (hi - lo)
body.location = tuple(-(lo + hi) / 2 * s * [1, 1, 0] - [0, 0, lo[2] * s[2]])
body.scale = tuple(s)
bpy.ops.object.transform_apply(location=True, scale=True)
body.name = body.data.name = f"prop_{PIECE}"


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
    nx, ny, nz = nrm.outputs

    def sample(path, u, v=None):
        uv = N.new("ShaderNodeCombineXYZ")
        lk(u, uv.inputs[0])
        lk(v if v is not None else math("DIVIDE", z, H), uv.inputs[1])
        tex = N.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path)
        tex.extension = "CLIP"
        lk(uv.outputs[0], tex.inputs[0])
        return tex

    side = sample(side_p, math("DIVIDE", math("ADD", y, L / 2), L))  # nose to the right = car's right side
    back = sample(back_p, math("DIVIDE", math("ADD", x, W / 2), W))  # seen from behind, +X on the right
    # Outward-facing sides only (not the inside of a pickup bed), the rear only behind the rear axle.
    ws = math("MULTIPLY", math("MULTIPLY", math("SUBTRACT", math("MULTIPLY", nx, math("SIGN", x)), 0.45), 4, True),
              side.outputs["Alpha"])
    behind = math("MULTIPLY", math("SUBTRACT", math("MULTIPLY", y, -1), L * 0.3), 10, True)
    wb = math("MULTIPLY", math("MULTIPLY", math("MULTIPLY", math("SUBTRACT", math("MULTIPLY", ny, -1), 0.45), 4, True),
                               behind), back.outputs["Alpha"])
    mix1 = N.new("ShaderNodeMix")
    mix1.data_type = "RGBA"
    lk(ws, mix1.inputs["Factor"])
    lk(t.outputs["Color"], mix1.inputs[6])
    lk(side.outputs["Color"], mix1.inputs[7])
    mix2 = N.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    lk(wb, mix2.inputs["Factor"])
    lk(mix1.outputs[2], mix2.inputs[6])
    lk(back.outputs["Color"], mix2.inputs[7])
    last = mix2.outputs[2]
    extra = []
    if os.environ.get("TOP_FROM_SIDE") == "1":
        # An animal (2026-12-16): Hunyuan paints from the front picture, where the head hides the back, so the head's
        # colour runs down the spine. Behind the neck, paint what faces up with the side picture's colour a little
        # below its top line (the back as seen from the side: its real patches, white elsewhere).
        # 10% below the top line, and only where the picture is solid: its soft edge is dark (the dog's outline).
        top = sample(side_p, math("DIVIDE", math("ADD", y, L / 2), L), math("DIVIDE", math("SUBTRACT", z, H * 0.1), H))
        neck = math("MULTIPLY", math("SUBTRACT", L * 0.18, y), 12, True)
        solid = math("MULTIPLY", math("SUBTRACT", top.outputs["Alpha"], 0.9), 10, True)
        wt = math("MULTIPLY", math("MULTIPLY", math("MULTIPLY", math("SUBTRACT", nz, 0.25), 3, True), neck), solid)
        mix3 = N.new("ShaderNodeMix")
        mix3.data_type = "RGBA"
        lk(wt, mix3.inputs["Factor"])
        lk(last, mix3.inputs[6])
        lk(top.outputs["Color"], mix3.inputs[7])
        last = mix3.outputs[2]
        extra = [top, mix3]
        print("top painted from the side view")
    elif os.environ.get("TOP_FROM_SIDE") == "box":
        # A cabinet piece (the TV, spec 0038): Hunyuan paints the unseen top with the front's screen grey. Paint what
        # faces up in the upper half with the side picture's colour just under its top line (the lid's edge, the wood).
        top = sample(side_p, math("DIVIDE", math("ADD", y, L / 2), L), math("DIVIDE", math("SUBTRACT", z, H * 0.03), H))
        upper = math("MULTIPLY", math("SUBTRACT", z, H * 0.5), 10, True)
        solid = math("MULTIPLY", math("SUBTRACT", top.outputs["Alpha"], 0.9), 10, True)
        wt = math("MULTIPLY", math("MULTIPLY", math("MULTIPLY", math("SUBTRACT", nz, 0.5), 4, True), upper), solid)
        mix3 = N.new("ShaderNodeMix")
        mix3.data_type = "RGBA"
        lk(wt, mix3.inputs["Factor"])
        lk(last, mix3.inputs[6])
        lk(top.outputs["Color"], mix3.inputs[7])
        last = mix3.outputs[2]
        extra = [top, mix3]
        print("top painted from the side view (box)")
    emit = N.new("ShaderNodeEmission")
    lk(last, emit.inputs[0])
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
    for n in (emit, mix1, mix2, side, back, target, *extra):
        N.remove(n)
    print("projected side + rear views")


project_views()
# Front back to -Y: glTF +Z, a RoomKit piece's front.
body.rotation_euler = (0, 0, math.pi)
bpy.ops.object.transform_apply(rotation=True)
print("PROP", body.name, "faces", len(body.data.polygons), "stretch", tuple(round(v / s.min(), 2) for v in s),
      f"size {L:.2f} deep x {W:.2f} wide x {H:.2f} tall")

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
    cam.data.ortho_scale = max(L, W, H) * 1.4
    scene.camera = cam
    look = Vector((0, 0, H / 2))
    for nm, yaw, up in (("front_q", 35, 0.45), ("rear_q", 215, 0.45), ("side", 90, 0.05)):
        a = math.radians(yaw)
        cam.location = look + Vector((math.sin(a), math.cos(a), up)).normalized() * 12
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, f"{NAME}_{nm}.png")
        bpy.ops.render.render(write_still=True)
