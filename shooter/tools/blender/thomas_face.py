"""
Thomas's face from the close-up (spec 0029): the head close-up sheet (front | left profile, images/pedestrians/
thomas2_head.png) is projected onto the head of images/hunyuan/thomas2_baked.glb and baked into its texture: the front
photo on whatever faces forward, the profile on the sides (mirrored for the other side), the generated paint kept on
the crown, the back and below the chin. Overwrites thomas2_baked.glb; the unpainted one is kept as
thomas2_baked_noface.glb (and is the input if it exists, so this can be rerun).

    blender -b --factory-startup -P tools/blender/thomas_face.py       (THOMAS_SRC=thomas2 for the older mesh)

The mapping (mesh metres -> photo pixels, one scale for both views) was lined up by eye on guide lines: the crown at
z = 1.86, the nose's tip at 1.68 (0.16 m in front), the chin at 1.595 and the ears at +-0.094 m all land on the photo.
"""

import math
import os
import shutil

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
HY = os.path.join(HERE, "images", "hunyuan")
NAME = os.environ.get("THOMAS_SRC", "thomas3")  # which generation of him (the head is the same shape in both)
SRC = os.path.join(HY, f"{NAME}_baked_noface.glb")
OUT = os.path.join(HY, f"{NAME}_baked.glb")
if not os.path.exists(SRC):
    shutil.copy(OUT, SRC)
PHOTO = os.path.join(HERE, "images", "pedestrians", "thomas2_head.png")

SCALE = 2283.0  # photo pixels per metre
CROWN_Z, CROWN_PX = 1.86, 10.0
FRONT_CX = 455.0  # the face's middle in the front view
NOSE_PX, NOSE_FWD = 1020.0, 0.160  # the nose's tip in the profile, and how far in front it is on the mesh
CHIN_Z = 1.595
if NAME == "thomas5":
    # The 2026-12-18 A-pose Thomas: his own close-up (images/thomas5/head.png), lined up on this mesh's measured head
    # (crown 1.86, nose tip at 1.68 and 0.146 m in front, beard's end at 1.595).
    PHOTO = os.path.join(HERE, "images", "thomas5", "head.png")
    SCALE = 2245.0
    FRONT_CX = 455.0
    NOSE_PX, NOSE_FWD = 1098.0, 0.146
DZ = 0.0  # how much taller than Thomas the man is (his head's landmarks are Thomas's, this much higher)
if NAME == "hart":
    # Jack Hart (2026-12-18), 1.90 m: images/hart/head.png on his measured head (nose tip 1.73, 0.159 m in front).
    PHOTO = os.path.join(HERE, "images", "hart", "head.png")
    SCALE, CROWN_PX, FRONT_CX = 1990.0, 18.0, 448.0
    NOSE_PX, NOSE_FWD = 1022.0, 0.159
    DZ = 0.04
T5 = NAME in ("thomas5", "hart")


def smooth(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
body = next(o for o in scene.objects if o.type == "MESH")
mat = body.active_material
nodes, links = mat.node_tree.nodes, mat.node_tree.links
base_node = next(n for n in nodes if n.type == "TEX_IMAGE")
base = base_node.image
W, H = base.size
print("texture", base.name, W, H)
photo = bpy.data.images.load(PHOTO)
PW, PH = photo.size
if T5:
    # The backdrop must not land on the head where the mesh's hair is bigger than the photo's: alpha 0 on the grey.
    px = np.array(photo.pixels[:], np.float32).reshape(PH, PW, 4)
    bgc = np.median(px[-40:, :40, :3].reshape(-1, 3), 0)
    d = np.abs(px[..., :3] - bgc).sum(-1)
    al = np.clip((d - 0.10) / 0.10, 0, 1)
    px[..., 3] = al * al * (3 - 2 * al)
    photo.alpha_mode = "STRAIGHT"
    photo.pixels.foreach_set(px.ravel())

# Per vertex: where it lands on each photo, and how much of each photo it takes.
me = body.data
mw = body.matrix_world
front_uv = me.uv_layers.new(name="front")
side_uv = me.uv_layers.new(name="side")
wts = me.color_attributes.new("face_w", "FLOAT_COLOR", "POINT")
vw = {}
for v in me.vertices:
    p = mw @ v.co
    p.z -= DZ
    n = (mw.to_3x3() @ v.normal).normalized()
    fwd, nf = -p.y, -n.y  # the mesh faces -Y
    head = smooth(CHIN_Z - 0.03, CHIN_Z + 0.005, p.z) * (1 - smooth(1.83, 1.86, p.z))
    if T5:
        # Nothing below the beard's end (the photo's collar sits lower than the mesh's), and the whole face takes the
        # front photo, the sides of the eye sockets and the nose too (the generated paint drew rings there).
        head = smooth(CHIN_Z - 0.006, CHIN_Z + 0.012, p.z) * (1 - smooth(1.83, 1.86, p.z))
    wf = head * (smooth(0.15, 0.55, nf) if T5 and abs(p.x) < 0.07 else smooth(0.3, 0.75, nf)) * (1 - smooth(0.11, 0.13, abs(p.x)))
    wf *= 1 - (1 - smooth(1.6, 1.625, p.z)) * smooth(0.05, 0.07, abs(p.x))  # below the jaw, only the neck
    ws = head * smooth(0.3, 0.75, abs(n.x)) * (1 - wf) * smooth(-0.06, 0.0, fwd)  # not the back of the head
    ws *= (1 - smooth(0.1, 0.12, abs(p.x))) * smooth(1.625, 1.65, p.z)  # not the collar or the coat's shoulders
    if NAME == "hart":
        ws *= smooth(-0.025, 0.015, fwd)  # his ears and the hair behind them keep the generated paint (the photo's don't line up)
    vw[v.index] = (wf, ws)
    wts.data[v.index].color = (wf, ws, 0, 1)
for poly in me.polygons:
    for li in poly.loop_indices:
        vi = me.loops[li].vertex_index
        p = mw @ me.vertices[vi].co
        p.z -= DZ
        vpx = CROWN_PX + (CROWN_Z - p.z) * SCALE
        ufront = FRONT_CX + p.x * SCALE
        uside = NOSE_PX + (NOSE_FWD + p.y) * SCALE
        front_uv.data[li].uv = (ufront / PW, 1 - vpx / PH)
        side_uv.data[li].uv = (uside / PW, 1 - vpx / PH)

# The bake material: base paint, then the profile, then the front photo, by the weights.
orig_uv = next(l.name for l in me.uv_layers if l.name not in ("front", "side"))
bm = bpy.data.materials.new("face_bake")
bm.use_nodes = True
t = bm.node_tree
t.nodes.clear()


def node(kind, **kw):
    n = t.nodes.new(kind)
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def tex(img, uvname, alpha=False):
    uvn = node("ShaderNodeUVMap", uv_map=uvname)
    ti = node("ShaderNodeTexImage", image=img, extension="EXTEND")
    t.links.new(uvn.outputs[0], ti.inputs[0])
    return (ti.outputs[0], ti.outputs[1]) if alpha else ti.outputs[0]


def times(a, b):
    m = node("ShaderNodeMath", operation="MULTIPLY")
    t.links.new(a, m.inputs[0])
    t.links.new(b, m.inputs[1])
    return m.outputs[0]


attr = node("ShaderNodeAttribute", attribute_name="face_w")
sep = node("ShaderNodeSeparateColor")
t.links.new(attr.outputs[0], sep.inputs[0])
m1 = node("ShaderNodeMix", data_type="RGBA")
side_c, side_a = tex(photo, "side", True)
front_c, front_a = tex(photo, "front", True)
t.links.new(times(sep.outputs[1], side_a) if T5 else sep.outputs[1], m1.inputs[0])
t.links.new(tex(base, orig_uv), m1.inputs[6])
t.links.new(side_c, m1.inputs[7])
m2 = node("ShaderNodeMix", data_type="RGBA")
t.links.new(times(sep.outputs[0], front_a) if T5 else sep.outputs[0], m2.inputs[0])
t.links.new(m1.outputs[2], m2.inputs[6])
t.links.new(front_c, m2.inputs[7])
em = node("ShaderNodeEmission")
t.links.new(m2.outputs[2], em.inputs[0])
out = node("ShaderNodeOutputMaterial")
t.links.new(em.outputs[0], out.inputs[0])
# More texels for the face. It starts as the old paint, scaled up, so whatever the bake doesn't reach (the gaps between
# the islands, which show as black cracks once he moves) keeps the old colours.
target = base.copy()
target.name = f"{NAME}_albedo"
target.scale(max(W, 2048), max(H, 2048))
scene.render.bake.use_clear = False
tgt = node("ShaderNodeTexImage", image=target)
uvt = node("ShaderNodeUVMap", uv_map=orig_uv)
t.links.new(uvt.outputs[0], tgt.inputs[0])
t.nodes.active = tgt

body.data.materials.clear()
body.data.materials.append(bm)
me.uv_layers.active = me.uv_layers[orig_uv]
scene.render.engine = "CYCLES"
scene.cycles.samples = 4
scene.cycles.device = "CPU"
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.bake(type="EMIT", margin=16, uv_layer=orig_uv)
print("baked")

# Back to the original material with the new paint; drop the helpers.
base_node.image = target
target.pack()
body.data.materials.clear()
body.data.materials.append(mat)
me.uv_layers.remove(me.uv_layers["front"])
me.uv_layers.remove(me.uv_layers["side"])
me.color_attributes.remove(me.color_attributes["face_w"])
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print("DONE", OUT)
