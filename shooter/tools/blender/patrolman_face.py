"""
The patrolman's face (2026-12-20), as thomas_face.py did Thomas's: the ChatGPT close-up (images/thugs/patrolman_head.png,
front | right profile facing left) projected onto the head of images/hunyuan/patrolman_baked.glb and baked into its
texture. The front photo on whatever faces forward (the face and the cap's front, badge and visor), the profile on the
cheeks, temples and ears below the visor (its cap is tilted back, so not above), the generated paint everywhere else.
Overwrites patrolman_baked.glb; the unpainted one is kept as patrolman_baked_noface.glb (the input, if it exists).

    blender -b --factory-startup -P tools/blender/patrolman_face.py

The mapping (mesh metres -> photo pixels, one scale for both views) was lined up on the mesh's measured head (cap top
1.82, visor's lower edge 1.70, nose tip 1.645 and 0.134 m in front, chin 1.575, ears +-0.094 m) and the photo's (cap top
y 15, visor 290, nose 420, chin 565, ears x 230..648).
"""

import os
import shutil

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
HY = os.path.join(HERE, "images", "hunyuan")
SRC = os.path.join(HY, "patrolman_baked_noface.glb")
OUT = os.path.join(HY, "patrolman_baked.glb")
if not os.path.exists(SRC):
    shutil.copy(OUT, SRC)
PHOTO = os.path.join(HERE, "images", "thugs", "patrolman_head.png")

SCALE = 2245.0  # photo pixels per metre
TOP_Z, TOP_PX = 1.82, 15.0
FRONT_CX = 447.0
NOSE_PX, NOSE_FWD = 1102.0, 0.134
CHIN_Z = 1.572
VISOR_Z = 1.695


def smooth(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
body = next(o for o in scene.objects if o.type == "MESH")
mat = body.active_material
base_node = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE")
base = base_node.image
W, H = base.size
photo = bpy.data.images.load(PHOTO)
PW, PH = photo.size
# The backdrop must not land on him where the mesh is bigger than the photo: alpha 0 on the grey.
px = np.array(photo.pixels[:], np.float32).reshape(PH, PW, 4)
bgc = np.median(px[-60:, 820:950, :3].reshape(-1, 3), 0)
d = np.abs(px[..., :3] - bgc).sum(-1)
al = np.clip((d - 0.08) / 0.10, 0, 1)
px[..., 3] = al * al * (3 - 2 * al)
photo.alpha_mode = "STRAIGHT"
photo.pixels.foreach_set(px.ravel())

me = body.data
mw = body.matrix_world
front_uv = me.uv_layers.new(name="front")
side_uv = me.uv_layers.new(name="side")
wts = me.color_attributes.new("face_w", "FLOAT_COLOR", "POINT")
for v in me.vertices:
    p = mw @ v.co
    n = (mw.to_3x3() @ v.normal).normalized()
    fwd, nf = -p.y, -n.y  # he faces -Y
    head = smooth(CHIN_Z - 0.03, CHIN_Z - 0.012, p.z)
    wf = head * smooth(0.2, 0.6, nf) * (1 - smooth(0.115, 0.135, abs(p.x)))
    # Under the chin the photo's dark collar too (the generated paint put skin on the collar's points): forward-facing,
    # down to the shoulders' line.
    collar = (1 - head) * smooth(1.46, 1.48, p.z) * smooth(-0.3, 0.05, nf) * smooth(-0.05, -0.01, fwd) * (1 - smooth(0.17, 0.2, abs(p.x)))
    # The collar's points stand up beside his jaw, facing sideways: the profile would put his neck on them.
    jaw_side = smooth(1.53, 1.545, p.z) * (1 - smooth(1.595, 1.61, p.z)) * smooth(0.055, 0.07, abs(p.x)) * smooth(-0.06, -0.02, fwd)
    wf = max(wf, collar, jaw_side * (1 - smooth(0.17, 0.2, abs(p.x))))
    ws = head * smooth(0.3, 0.7, abs(n.x)) * (1 - wf) * smooth(-0.07, -0.01, fwd)  # not the back of his head
    ws *= (1 - smooth(VISOR_Z - 0.03, VISOR_Z, p.z)) * (1 - smooth(0.1, 0.12, abs(p.x)))  # under the visor, not the collar
    wts.data[v.index].color = (wf, ws, 0, 1)
for poly in me.polygons:
    for li in poly.loop_indices:
        p = mw @ me.vertices[me.loops[li].vertex_index].co
        vpx = TOP_PX + (TOP_Z - p.z) * SCALE
        front_uv.data[li].uv = ((FRONT_CX + p.x * SCALE) / PW, 1 - vpx / PH)
        side_uv.data[li].uv = ((NOSE_PX + (NOSE_FWD + p.y) * SCALE) / PW, 1 - vpx / PH)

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


def tex(img, uvname):
    uvn = node("ShaderNodeUVMap", uv_map=uvname)
    ti = node("ShaderNodeTexImage", image=img, extension="EXTEND")
    t.links.new(uvn.outputs[0], ti.inputs[0])
    return ti.outputs[0], ti.outputs[1]


def times(a, b):
    m = node("ShaderNodeMath", operation="MULTIPLY")
    t.links.new(a, m.inputs[0])
    t.links.new(b, m.inputs[1])
    return m.outputs[0]


attr = node("ShaderNodeAttribute", attribute_name="face_w")
sep = node("ShaderNodeSeparateColor")
t.links.new(attr.outputs[0], sep.inputs[0])
side_c, side_a = tex(photo, "side")
front_c, front_a = tex(photo, "front")
m1 = node("ShaderNodeMix", data_type="RGBA")
t.links.new(times(sep.outputs[1], side_a), m1.inputs[0])
t.links.new(tex(base, orig_uv)[0], m1.inputs[6])
t.links.new(side_c, m1.inputs[7])
m2 = node("ShaderNodeMix", data_type="RGBA")
t.links.new(times(sep.outputs[0], front_a), m2.inputs[0])
t.links.new(m1.outputs[2], m2.inputs[6])
t.links.new(front_c, m2.inputs[7])
em = node("ShaderNodeEmission")
t.links.new(m2.outputs[2], em.inputs[0])
out = node("ShaderNodeOutputMaterial")
t.links.new(em.outputs[0], out.inputs[0])
# Starts as the old paint, scaled up, so what the bake doesn't reach (between the islands) keeps the old colours.
target = base.copy()
target.name = "patrolman_albedo"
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

base_node.image = target
target.pack()
body.data.materials.clear()
body.data.materials.append(mat)
me.uv_layers.remove(me.uv_layers["front"])
me.uv_layers.remove(me.uv_layers["side"])
me.color_attributes.remove(me.color_attributes["face_w"])
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print("DONE", OUT)
