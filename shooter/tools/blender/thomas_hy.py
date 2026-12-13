"""
Thomas from Hunyuan3D (spec 0002, revision 3).

Sources in tools/blender/images/hunyuan/ (generated once on the public Hugging Face demos, then decimated to 300k faces):
  thomas_shape.glb  body: Hunyuan3D-2mv from thomas_front/left/back.png (the turnaround sheet), 30 steps, octree 512
  thomas_head.glb   head: Hunyuan3D-2 from thomas_face.png (the face close-up), 30 steps, octree 512

This script puts the detailed head on the body (the body's own head is cut away; the seam sits inside the coat collar),
cuts both to a game budget, unwraps them, and paints them by projection, baked into two textures:
  body  <- the three turnaround views, blended by which way each surface faces
  head  <- the face close-up on everything facing forward, the turnaround views on the sides and back

    blender -b --factory-startup -P tools/blender/thomas_hy.py -- out.glb [preview_dir]

Output: one mesh "Thomas" (two materials), feet at z = 0, 1.86 m tall, facing -Y in Blender (+Z in glTF).
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "thomas_hy.glb")
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None
HY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images", "hunyuan")
BODY_FACES, HEAD_FACES = 45000, 30000
BODY_TEX, HEAD_TEX = 2048, 1024
HEIGHT = 1.86

# Head mesh -> body mesh (both in their raw generated units): the head mesh's jaw centre goes to the body's neck and
# the tops of the heads line up (crown to chin then comes out at ~0.23 m, normal for 1.86 m).
HEAD_NECK = Vector((-0.04, 0.0, -0.07))
BODY_NECK = Vector((-0.016, -0.014, 0.764))
HEAD_SCALE = 0.195
# Head mesh -> face photo pixels, from matched landmarks (eyes, nose) on a front render of the head mesh.
PHOTO_SIZE = 1092


def photo_px(x, z):
    return 616 + 610 * x, 526 - 610 * z


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def load_mesh(name):
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HY, name))
    new = [o for o in scene.objects if o not in before]
    ob = next(o for o in new if o.type == "MESH")
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o is not ob:
            bpy.data.objects.remove(o)
    ob.data.materials.clear()
    return ob


def delete_verts(ob, doomed):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if doomed(v.co)], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()


def decimate(ob, faces):
    bpy.context.view_layer.objects.active = ob
    m = ob.modifiers.new("decimate", "DECIMATE")
    m.ratio = min(1.0, faces / len(ob.data.polygons))
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier="decimate")


def unwrap(ob):
    uv = ob.data.uv_layers.new(name="UVMap")
    ob.data.uv_layers.active = uv
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()


# --------------------------------------------------------------------------- shapes
body = load_mesh("thomas_shape.glb")
co = np.array([v.co[:] for v in body.data.vertices])
LO, HI = co.min(0), co.max(0)  # the turnaround views map onto these bounds
print("body bounds", LO.round(3), HI.round(3))
nx, ny = BODY_NECK.x, BODY_NECK.y
# The old head goes entirely: above the collar everything near the neck, and at the front (where the coat is open
# and the old face pushed forward) a wider reach.
delete_verts(body, lambda p: p.z > 0.79 or (p.z > 0.735 and (math.hypot(p.x - nx, p.y - ny) < 0.09
                                                              or (p.y < ny + 0.01 and math.hypot(p.x - nx, p.y - ny) < 0.16)))
             or (p.z > 0.7 and math.hypot(p.x - nx, p.y - ny) < 0.06)  # the new neck fills the shirt collar
             or (p.z > 0.69 and p.y < ny - 0.02 and math.hypot(p.x - nx, p.y - ny) < 0.1))  # old chin under the jaw

head = load_mesh("thomas_head.glb")
# Keep the head, chin (down to z -0.28) and the neck well down into the collar; drop the bust's shoulders and collar (the body's shirt and coat
# collars cover the join).
delete_verts(head, lambda p: p.z < -0.6 or (p.z < -0.28 and math.hypot(p.x - HEAD_NECK.x, p.y - HEAD_NECK.y) > 0.34))
decimate(head, HEAD_FACES)
decimate(body, BODY_FACES)
# The photo mapping is fixed in the head's own units, so record it before moving the head.
photo = head.data.uv_layers.new(name="photo")
for loop in head.data.loops:
    p = head.data.vertices[loop.vertex_index].co
    px, row = photo_px(p.x, p.z)
    photo.data[loop.index].uv = (px / PHOTO_SIZE, 1 - row / PHOTO_SIZE)
for v in head.data.vertices:
    v.co = (v.co - HEAD_NECK) * HEAD_SCALE + BODY_NECK
head.data.update()
unwrap(body)
unwrap(head)
print("faces: body", len(body.data.polygons), "head", len(head.data.polygons))


# --------------------------------------------------------------------------- reference images
def blur(x, r):
    for axis in (0, 1):
        pad = [(0, 0)] * x.ndim
        pad[axis] = (r + 1, r)
        c = np.cumsum(np.pad(x, pad, mode="edge"), axis=axis)
        n = x.shape[axis]
        x = (np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, range(n), axis=axis)) / (2 * r + 1)
    return x


def load_view(name):
    """A turnaround view with its figure's bounding box. The backdrop is a soft gradient, so it is modelled from pixels
    well clear of the figure; the figure's colours are then grown out over it, so samples that land just off the
    silhouette (the generated shape is not an exact match) still pick up the figure, never the grey backdrop."""
    img = bpy.data.images.load(os.path.join(HY, f"thomas_{name}.png"))
    w, h = img.size
    rgb = np.array(img.pixels[:], np.float32).reshape(h, w, 4)[::-1, :, :3].astype(np.float64)  # rows top-down
    bg0 = np.median(np.concatenate([rgb[:20, :20], rgb[:20, -20:]]).reshape(-1, 3), 0)
    core = (np.abs(rgb - bg0).sum(-1) > 0.2).astype(np.float64)
    clear = (blur(core, 8) < 1e-3).astype(np.float64)
    field = blur(rgb * clear[..., None], 40) / np.maximum(blur(clear, 40), 1e-6)[..., None]
    fg = (np.abs(rgb - field).sum(-1) > 0.08).astype(np.float64)
    fg = (blur(fg, 1) > 0.5) & (blur(core, 12) > 0)  # drop speckle and anything far from the figure
    fg = blur(fg.astype(np.float64), 1) > 0.99  # shave the anti-aliased halo
    ys, xs = np.nonzero(fg)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    m = fg.astype(np.float64)
    fill = rgb * m[..., None]
    for r in (2, 4, 8, 16, 32, 64):
        den = blur(m, r)
        grown = blur(fill, r) / np.maximum(den, 1e-6)[..., None]
        sel = (m == 0) & (den > 1e-3)
        fill[sel] = grown[sel]
        m = np.where(sel, 1.0, m)
    res = bpy.data.images.new(f"view_{name}", w, h, alpha=True)
    res.pixels.foreach_set(np.concatenate([fill, np.ones((h, w, 1))], -1)[::-1].astype(np.float32).ravel())
    res.pack()
    print(name, "figure box", box)
    return res, box, (w, h)


VIEWS = {n: load_view(n) for n in ("front", "left", "back")}
FACE_PHOTO = bpy.data.images.load(os.path.join(HY, "thomas_face.png"))


# --------------------------------------------------------------------------- projection materials
class Graph:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()

    def node(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def math(self, op, a, b=None):
        m = self.node("ShaderNodeMath", operation=op)
        for i, x in enumerate((a, b)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                m.inputs[i].default_value = x
            else:
                self.link(x, m.inputs[i])
        return m.outputs[0]

    def vmath(self, op, a, b):
        m = self.node("ShaderNodeVectorMath", operation=op)
        self.link(a, m.inputs[0])
        if op == "SCALE":
            self.link(b, m.inputs["Scale"])
        else:
            self.link(b, m.inputs[1])
        return m.outputs[0]

    def image(self, img, vector):
        t = self.node("ShaderNodeTexImage", extension="EXTEND")
        t.image = img
        self.link(vector, t.inputs[0])
        return t.outputs["Color"]

    def emit(self, color):
        e = self.node("ShaderNodeEmission")
        self.link(color, e.inputs["Color"])
        o = self.node("ShaderNodeOutputMaterial")
        self.link(e.outputs[0], o.inputs["Surface"])


def views_color(g):
    """Colour from the three turnaround views, weighted by how squarely each view sees the surface. Front camera
    looks along +Y (figure faces -Y): image right = +X. Back: image right = -X. The side view shows him facing
    image-right (seen from -X): image right = -Y; the +X side reuses it (near enough symmetric), same lookup."""
    xyz = g.node("ShaderNodeSeparateXYZ")
    g.link(g.node("ShaderNodeTexCoord").outputs["Object"], xyz.inputs[0])
    nrm = g.node("ShaderNodeSeparateXYZ")
    g.link(g.node("ShaderNodeNewGeometry").outputs["Normal"], nrm.inputs[0])

    def sample(name, ax, flip):
        img, (x0, y0, x1, y1), (w, h) = VIEWS[name]
        lo, hi = LO[ax], HI[ax]
        k = (x1 - x0) / (hi - lo)
        u = g.math("MULTIPLY_ADD", xyz.outputs[ax], -k / w if flip else k / w)
        u.node.inputs[2].default_value = (x0 + (hi if flip else -lo) * k) / w
        kz = (y1 - y0) / (HI[2] - LO[2])
        v = g.math("MULTIPLY_ADD", xyz.outputs[2], kz / h)
        v.node.inputs[2].default_value = 1 - (y0 + HI[2] * kz) / h
        comb = g.node("ShaderNodeCombineXYZ")
        g.link(u, comb.inputs[0])
        g.link(v, comb.inputs[1])
        return g.image(img, comb.outputs[0])

    def weight(c, sign):
        m = g.math("ABSOLUTE", c) if sign == 0 else g.math("MAXIMUM", g.math("MULTIPLY", c, sign), 0.0)
        return g.math("POWER", m, 4.0)

    parts = [(sample("front", 0, False), weight(nrm.outputs[1], -1)), (sample("back", 0, True), weight(nrm.outputs[1], 1)),
             (sample("left", 1, True), weight(nrm.outputs[0], 0))]
    total = g.math("ADD", g.math("ADD", g.math("ADD", parts[0][1], parts[1][1]), parts[2][1]), 1e-4)
    color = None
    for c, w in parts:
        term = g.vmath("SCALE", c, g.math("DIVIDE", w, total))
        color = term if color is None else g.vmath("ADD", color, term)
    return color, nrm


def body_material():
    g = Graph("BodyProjection")
    color, _ = views_color(g)
    g.emit(color)
    return g


def head_material():
    """The face photo wherever the head faces forward, fading to the turnaround views round the sides and back."""
    g = Graph("HeadProjection")
    color, nrm = views_color(g)
    uvn = g.node("ShaderNodeUVMap", uv_map="photo")
    face = g.image(FACE_PHOTO, uvn.outputs[0])
    # weight = clamp((-ny - 0.25) / 0.35)
    w = g.math("MULTIPLY_ADD", nrm.outputs[1], -1 / 0.35)
    w.node.inputs[2].default_value = -0.25 / 0.35
    w.node.use_clamp = True
    mix = g.node("ShaderNodeMix", data_type="RGBA")
    g.link(w, mix.inputs["Factor"])
    g.link(color, mix.inputs[6])
    g.link(face, mix.inputs[7])
    g.emit(mix.outputs[2])
    return g


# --------------------------------------------------------------------------- bake
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.cycles.device = "CPU"


def bake(ob, graph, size, name):
    img = bpy.data.images.new(name, size, size, alpha=False)
    target = graph.node("ShaderNodeTexImage")
    target.image = img
    graph.nt.nodes.active = target
    ob.data.materials.clear()
    ob.data.materials.append(graph.mat)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="EMIT", margin=16, uv_layer="UVMap")
    img.pack()
    return img


body_img = bake(body, body_material(), BODY_TEX, "thomas_body")
head_img = bake(head, head_material(), HEAD_TEX, "thomas_head")
print("baked")


def final_material(name, img, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = img
    m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough
    return m


for ob, mat in ((body, final_material("ThomasBody", body_img, 0.8)), (head, final_material("ThomasHead", head_img, 0.6))):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
head.data.uv_layers.remove(head.data.uv_layers["photo"])

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
head.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body.name = "Thomas"

# --------------------------------------------------------------------------- game frame: feet at 0, 1.86 m, face -Y
s = HEIGHT / (HI[2] - LO[2])
body.location = (-(LO[0] + HI[0]) / 2 * s, -(LO[1] + HI[1]) / 2 * s, -LO[2] * s)
body.scale = (s, s, s)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO")
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB, {len(body.data.polygons)} faces)")

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    for img, n in ((body_img, "hy_body_albedo.png"), (head_img, "hy_head_albedo.png")):
        img.filepath_raw = os.path.join(PREVIEW, n)
        img.file_format = "PNG"
        img.save()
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
    views = (("front", (0, -1, 0), 1.95, (0, 0, 0.93)), ("left", (-1, 0, 0), 1.95, (0, 0, 0.93)),
             ("back", (0, 1, 0), 1.95, (0, 0, 0.93)), ("q", (0.6, -0.8, 0.25), 1.95, (0, 0, 0.93)),
             ("face", (0.3, -1, 0.05), 0.4, (0, 0, 1.68)), ("head_side", (-1, -0.15, 0.05), 0.4, (0, 0, 1.68)),
             ("head_back", (0.4, 1, 0.2), 0.4, (0, 0, 1.68)))
    for name, d, ortho, look in views:
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        scene.collection.objects.link(cam)
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = ortho
        look = Vector(look)
        cam.location = look + Vector(d).normalized() * 6
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        scene.render.filepath = os.path.join(PREVIEW, f"hy_{name}.png")
        bpy.ops.render.render(write_still=True)
