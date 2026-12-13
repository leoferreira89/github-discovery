"""
A thug (enemy) from Hunyuan3D: the multi-view shape (images/hunyuan/<name>_shape.glb, from <name>_front/left/back.png)
cut to a game budget, unwrapped and painted by projecting the three turnaround views, baked into one texture.
Same route as thomas_hy.py without the separate head bust.

    blender -b --factory-startup -P tools/blender/thug_hy.py -- <name> <height_m> out.glb [preview_dir]

Output: one mesh (one material), feet at z = 0, <height> tall, facing -Y in Blender (+Z in glTF).
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
NAME, HEIGHT = ARGS[0], float(ARGS[1])
OUT = os.path.abspath(ARGS[2])
PREVIEW = os.path.abspath(ARGS[3]) if len(ARGS) > 3 else None
HY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images", "hunyuan")
BODY_FACES, BODY_TEX = 40000, 2048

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
body = load_mesh(f"{NAME}_shape.glb")
co = np.array([v.co[:] for v in body.data.vertices])
LO, HI = co.min(0), co.max(0)  # the turnaround views map onto these bounds
print("body bounds", LO.round(3), HI.round(3))
decimate(body, BODY_FACES)
unwrap(body)
print("faces", len(body.data.polygons))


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
    img = bpy.data.images.load(os.path.join(HY, f"{NAME}_{name}.png"))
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


body_img = bake(body, body_material(), BODY_TEX, f"{NAME}_body")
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


body.data.materials.clear()
body.data.materials.append(final_material(f"{NAME.title()}Body", body_img, 0.8))
body.name = NAME.title()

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
    for img, n in ((body_img, "hy_body_albedo.png"),):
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
    views = (("front", (0, -1, 0), HEIGHT + 0.1, (0, 0, HEIGHT / 2)), ("left", (-1, 0, 0), HEIGHT + 0.1, (0, 0, HEIGHT / 2)),
             ("back", (0, 1, 0), HEIGHT + 0.1, (0, 0, HEIGHT / 2)), ("q", (0.6, -0.8, 0.25), HEIGHT + 0.1, (0, 0, HEIGHT / 2)),
             ("face", (0.3, -1, 0.05), 0.4, (0, 0, HEIGHT - 0.18)), ("head_side", (-1, -0.15, 0.05), 0.4, (0, 0, HEIGHT - 0.18)),
             ("head_back", (0.4, 1, 0.2), 0.4, (0, 0, HEIGHT - 0.18)))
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
