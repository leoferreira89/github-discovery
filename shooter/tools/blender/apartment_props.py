"""
Thomas's apartment, the new opening (spec 0037 §5): the props that aren't reused, modelled in Blender, small.

    blender -b --factory-startup -P tools/blender/apartment_props.py -- [name ...]

Writes public/models/hy/apartment/prop_<name>.glb, in the hyProps convention (map/rooms/hy-props.ts): metres, origin
at the base's centre, the front to the room (+z in three, -Y here), Draco-compressed. No textures: flat materials
in the props' painted palette (dark walnut, old brass, cream enamel, Bakelite), so they sit with the Hunyuan ones.

- nightstand  0.45 × 0.38 × 0.60   one drawer (its own node "drawer", so it can slide open), a shelf under it
- clock       0.13 × 0.07 × 0.16   a twin-bell alarm clock, its hands at 11:47 (23:47); the face toward +z
- phone       0.42 × 0.24 × 0.13   a rotary desk phone beside a reel-to-reel answering machine ("light": its red lamp)
- frame       0.20 × 0.10 × 0.15   a cheap brass easel frame, the diner snapshot (public/clues/photo_frame.webp) baked in
- coat        0.85 × 0.85 × 0.90   the wet trench coat, draped over the office armchair (prop_armchair, same spot)
- door        1.00 × 0.06 × 2.10   the apartment door: the chain on the inside (+z), "4C" and the peephole outside
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "hy", "apartment")
ARMCHAIR = os.path.join(ROOT, "public", "models", "hy", "office", "prop_armchair.glb")
os.makedirs(OUT, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_mats = {}


def mat(name, rgb, rough=0.6, metal=0.0, emit=None):
    """A flat material (sRGB hex colour)."""
    key = (name, rgb, rough, metal, emit)
    if key in _mats and _mats[key].name in bpy.data.materials:
        return _mats[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    c = [((rgb >> s) & 255) / 255 for s in (16, 8, 0)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    p.inputs["Base Color"].default_value = (*lin, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if emit is not None:
        e = [((emit >> s) & 255) / 255 for s in (16, 8, 0)]
        p.inputs["Emission Color"].default_value = (*e, 1)
        p.inputs["Emission Strength"].default_value = 2.0
    _mats[key] = m
    return m


def link(ob, parent=None):
    bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def mesh_from(bm, name, material, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = False
    return link(bpy.data.objects.new(name, me), parent)


def box(name, material, w, d, h, x=0.0, y=0.0, z=0.0, bevel=0.004, parent=None, rot=None):
    """A box w (x) × d (y) × h (z), its base centre at (x, y, z); bevelled edges catch the light."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, h / 2), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, w / 3, d / 3, h / 3), segments=1, affect="EDGES")
    ob = mesh_from(bm, name, material, parent)
    if rot:
        ob.rotation_euler = rot
    ob.location = (x, y, z)
    return ob


def cyl(name, material, r, length, x=0.0, y=0.0, z=0.0, axis="Z", seg=24, r2=None, parent=None, cap=True):
    """A cylinder of radius r (r2 at the far end), `length` along axis, starting at (x, y, z)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=length)
    bmesh.ops.translate(bm, vec=(0, 0, length / 2), verts=bm.verts)
    ob = mesh_from(bm, name, material, parent)
    for p in ob.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    ob.rotation_euler = {"Z": (0, 0, 0), "Y": (-math.pi / 2, 0, 0), "-Y": (math.pi / 2, 0, 0), "X": (0, math.pi / 2, 0)}[axis]
    ob.location = (x, y, z)
    return ob


def sphere(name, material, r, x, y, z, parent=None, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r)
    ob = mesh_from(bm, name, material, parent)
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.location = (x, y, z)
    ob.scale = scale
    return ob


def text(name, material, body, size, x, y, z, rot=(math.pi / 2, 0, 0), depth=0.002, parent=None, align="CENTER"):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    cu.size = size
    cu.extrude = depth
    cu.align_x = align
    cu.align_y = "CENTER"
    ob = link(bpy.data.objects.new(name, cu), parent)
    ob.rotation_euler = rot
    ob.location = (x, y, z)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    ob.select_set(False)
    ob.data.materials.clear()
    ob.data.materials.append(material)
    return ob


def export(name, images="NONE"):
    path = os.path.join(OUT, f"prop_{name}.glb")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_image_format="AUTO" if images == "NONE" else images, export_jpeg_quality=85,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_extras=False, export_animations=False)
    # What it came to: size and triangles.
    lo, hi = Vector((9, 9, 9)), Vector((-9, -9, -9))
    tris = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in bpy.context.scene.objects:
        if ob.type != "MESH":
            continue
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        tris += sum(len(p.vertices) - 2 for p in me.polygons)
        for v in me.vertices:
            w = ob.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
        ev.to_mesh_clear()
    sz = hi - lo
    print(f"PROP {name}: {sz.x:.2f} x {sz.y:.2f} x {sz.z:.2f} m, {tris} tris, {os.path.getsize(path) / 1024:.0f} KB -> {path}")


# Palette (sRGB): the props' painted colours, a touch darker than life for the grade.
WALNUT, WALNUT_DK, BRASS, OLD_BRASS = 0x4a2e1c, 0x2e1c12, 0xb08a4a, 0x8a6a3a
CREAM, BAKELITE, STEEL, BLACK = 0xe2d8bc, 0x141210, 0x6a6e70, 0x0c0b0a


# =========================================================================== nightstand
def nightstand():
    W, D, H = 0.45, 0.38, 0.60
    wood = mat("walnut", WALNUT, 0.55)
    dark = mat("walnut_dark", WALNUT_DK, 0.6)
    brass = mat("brass", BRASS, 0.35, 1.0)
    box("top", wood, W, D, 0.025, z=H - 0.025, bevel=0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(f"leg{sx}{sy}", dark, 0.016, H - 0.025, sx * (W / 2 - 0.03), sy * (D / 2 - 0.03), 0, r2=0.022, seg=12)
    box("carcass", wood, W - 0.03, D - 0.03, 0.17, z=H - 0.2, bevel=0.003)
    box("shelf", wood, W - 0.05, D - 0.05, 0.018, z=0.12, bevel=0.003)
    # The drawer front (its own node, -Y is the front), a brass pull.
    dr = bpy.data.objects.new("drawer", None)
    link(dr)
    dr.location = (0, -(D - 0.03) / 2, H - 0.19)
    box("drawerFront", mat("walnut_front", 0x553422, 0.5), W - 0.06, 0.018, 0.14, 0, -0.009, 0.005, parent=dr)
    box("drawerBox", dark, W - 0.08, D - 0.08, 0.12, 0, (D - 0.08) / 2 + 0.002, 0.015, bevel=0.0, parent=dr)
    pull = cyl("pull", brass, 0.006, 0.09, -0.045, -0.026, 0.075, axis="X", seg=8, parent=dr)
    for x in (-0.04, 0.04):
        cyl(f"pullPost{x}", brass, 0.004, 0.012, x, -0.03, 0.075, axis="-Y", seg=8, parent=dr)
    pull.name = "pull"
    export("nightstand")


# =========================================================================== alarm clock (23:47)
def clock():
    body = mat("clock_red", 0x5a1e18, 0.35, 0.6)  # oxblood enamel over steel
    chrome = mat("chrome", 0xa8a8a4, 0.25, 1.0)
    face = mat("enamel", CREAM, 0.4)
    ink = mat("ink", BLACK, 0.5)
    lume = mat("lume", 0xd8e0b0, 0.5, emit=0x3a4a20)
    R, T, Z = 0.055, 0.04, 0.085  # the case: radius, thickness (along y), centre height
    cyl("case", body, R, T, 0, T / 2, Z, axis="-Y", seg=40)
    cyl("bezel", chrome, R + 0.004, 0.006, 0, -T / 2 - 0.001, Z, axis="-Y", seg=40, r2=R + 0.002, cap=False)  # a ring: open, so the face shows
    cyl("face", face, R - 0.004, 0.002, 0, -T / 2 - 0.002, Z, axis="-Y", seg=40)
    # Twelve ticks, the hours fatter.
    for i in range(60):
        a = i / 60 * math.tau
        big = i % 5 == 0
        r0 = R - (0.014 if big else 0.009)
        L = 0.008 if big else 0.004
        tk = box(f"tick{i}", ink, 0.0025 if big else 0.001, 0.001, L, bevel=0)
        rr = r0 + L / 2
        tk.location = (math.sin(a) * (rr - L / 2), -T / 2 - 0.0042, Z + math.cos(a) * (rr - L / 2))
        tk.rotation_euler = (0, a, 0)
        # box() builds up from its base: move so it's centred on the ring.
        tk.location.x += 0
    # The hands at 11:47: the minute hand at 47 min, the hour hand just short of 12.
    def hand(name, angle, length, width, y):
        h = box(name, ink, width, 0.0012, length, bevel=0)
        h.rotation_euler = (0, angle, 0)
        h.location = (0, y, Z)
        lm = box(name + "Lume", lume, width * 0.5, 0.0006, length * 0.6, bevel=0)
        lm.rotation_euler = (0, angle, 0)
        lm.location = (math.sin(angle) * length * 0.3, y - 0.0008, Z + math.cos(angle) * length * 0.3)
        return h

    hand("minute", 47 / 60 * math.tau, R - 0.012, 0.0035, -T / 2 - 0.004)
    hand("hour", (11 + 47 / 60) / 12 * math.tau, R - 0.024, 0.005, -T / 2 - 0.0055)
    sec = box("second", mat("second_red", 0x9a1a12, 0.5), 0.0008, 0.0008, R - 0.01, bevel=0)
    sec.rotation_euler = (0, 0.12 * math.tau, 0)
    sec.location = (0, -T / 2 - 0.007, Z)
    cyl("hub", chrome, 0.003, 0.005, 0, -T / 2 - 0.003, Z, axis="-Y", seg=10)
    # No glass dome: a transparent one hides the hands at this size (and costs a sorted draw).
    # The bells, their hammer, the handle, the feet, the winding keys at the back.
    for s in (-1, 1):
        b = sphere(f"bell{s}", chrome, 0.026, s * 0.04, T / 2 - 0.01, Z + 0.06, scale=(1, 1, 0.75))
        b.rotation_euler = (0, s * 0.5, 0)
        cyl(f"bellPost{s}", chrome, 0.003, 0.03, s * 0.03, T / 2 - 0.01, Z + 0.035, seg=8).rotation_euler = (0, s * 0.6, 0)
        f = cyl(f"foot{s}", chrome, 0.006, 0.05, s * 0.032, 0, Z - 0.04, seg=10, r2=0.003)
        f.rotation_euler = (math.pi, s * -0.6, 0)
        cyl(f"key{s}", chrome, 0.004, 0.015, s * 0.018, T / 2, Z - 0.015, axis="Y", seg=8)
        box(f"keyWing{s}", chrome, 0.018, 0.002, 0.008, s * 0.018, T / 2 + 0.016, Z - 0.019, bevel=0)
    cyl("hammer", chrome, 0.002, 0.03, 0, T / 2 - 0.004, Z + R - 0.004, seg=6)
    sphere("hammerHead", chrome, 0.005, 0, T / 2 - 0.004, Z + R + 0.03)
    # The handle: a half ring over the top.
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=False, segments=24, radius=0.035)
    ob = mesh_from(bm, "handleRing", chrome)
    ob.rotation_euler = (math.pi / 2, 0, 0)
    ob.location = (0, T / 2 - 0.006, Z + R + 0.012)
    sk = ob.modifiers.new("skin", "SKIN")
    for v in ob.data.skin_vertices[0].data:
        v.radius = (0.0025, 0.0025)
    # Only the top half of the ring.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < 0.005], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    export("clock")


# =========================================================================== rotary phone + answering machine
def phone():
    bak = mat("bakelite", BAKELITE, 0.3)
    chrome = mat("chrome", 0xa8a8a4, 0.25, 1.0)
    face = mat("dial_card", CREAM, 0.5)
    case = mat("machine_case", 0x3a3430, 0.45, 0.2)  # a walnut-grain vinyl box, the 70s kind
    panel = mat("machine_panel", 0x8a8a84, 0.35, 0.8)
    reel = mat("reel", 0x1e1e20, 0.4)
    tape = mat("tape", 0x3a2418, 0.5)
    red = mat("lamp_red", 0x8a1010, 0.3, emit=0xff2010)
    # The phone, on the left (x < 0): a sloped body, the rotary dial, the handset in its cradle.
    px = -0.11
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.17, 0.21, 0.08), verts=bm.verts)
    for v in bm.verts:
        v.co.z += 0.04
        if v.co.z > 0.05:  # the top narrows, and slopes down to the front
            v.co.x *= 0.78
            v.co.y *= 0.8
            if v.co.y < 0:
                v.co.z -= 0.025
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.012, segments=2, affect="EDGES")
    body = mesh_from(bm, "phoneBody", bak)
    for p in body.data.polygons:
        p.use_smooth = True
    body.location = (px, 0, 0)
    # The dial on the sloped front.
    tilt = math.atan2(0.025, 0.21 * 0.8)
    dial = bpy.data.objects.new("dial", None)
    link(dial)
    dial.location = (px, -0.035, 0.068)
    dial.rotation_euler = (tilt + math.pi / 2, 0, 0)
    cyl("dialCard", face, 0.034, 0.002, 0, 0, 0, seg=32, parent=dial)
    cyl("dialRim", chrome, 0.038, 0.002, 0, 0, -0.0015, seg=32, parent=dial)
    for i in range(10):
        a = math.radians(60 + i * 26)
        hole = cyl(f"hole{i}", reel, 0.0055, 0.006, math.cos(a) * 0.026, math.sin(a) * 0.026, 0.002, seg=10, parent=dial)
        hole.rotation_euler = (0, 0, 0)
    cyl("dialHub", chrome, 0.011, 0.006, 0, 0, 0.003, seg=16, parent=dial)
    box("fingerStop", chrome, 0.003, 0.012, 0.004, 0.032, -0.02, 0.004, bevel=0, parent=dial)
    # The cradle prongs and the handset across them.
    for s in (-1, 1):
        box(f"prong{s}", bak, 0.02, 0.03, 0.025, px + s * 0.065, 0.03, 0.07, bevel=0.006)
    hs = bpy.data.objects.new("handset", None)
    link(hs)
    hs.location = (px, 0.03, 0.1)
    grip = cyl("handsetGrip", bak, 0.014, 0.15, -0.075, 0, 0, axis="X", seg=14, parent=hs)
    grip.scale = (1, 1.25, 1)
    for s in (-1, 1):
        cup = sphere(f"cup{s}", bak, 0.03, s * 0.085, 0, -0.008, parent=hs, scale=(0.9, 0.95, 0.75))
    # The cord: a coil from the handset's end round to the body's side.
    pts = []
    for i in range(80):
        t = i / 79
        c = Vector((px - 0.09 - 0.03 * math.sin(t * math.pi), 0.03 - 0.1 * t, 0.09 - 0.08 * t))
        a = t * 60
        pts.append(c + Vector((0, math.cos(a) * 0.006, math.sin(a) * 0.006)))
    cu = bpy.data.curves.new("cord", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.0022
    cu.bevel_resolution = 1
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for p_, c in zip(sp.points, pts):
        p_.co = (*c, 1)
    cord = link(bpy.data.objects.new("cord", cu))
    cord.data.materials.append(bak)
    bpy.context.view_layer.objects.active = cord
    cord.select_set(True)
    bpy.ops.object.convert(target="MESH")
    cord.select_set(False)
    # The machine on the right: a low box, a smoked lid over two reels, keys, the red light.
    mx = 0.1
    box("machineCase", case, 0.22, 0.2, 0.07, mx, 0.01, 0, bevel=0.008)
    box("machinePanel", panel, 0.2, 0.18, 0.004, mx, 0.01, 0.07, bevel=0.002)
    for s in (-1, 1):
        cyl(f"reel{s}", reel, 0.032, 0.006, mx + s * 0.05, 0.035, 0.074, seg=24)
        cyl(f"tape{s}", tape, 0.024 if s < 0 else 0.017, 0.007, mx + s * 0.05, 0.035, 0.074, seg=24)
        cyl(f"spindle{s}", chrome, 0.005, 0.012, mx + s * 0.05, 0.035, 0.074, seg=8)
    for i in range(4):
        box(f"key{i}", mat("key_ivory", CREAM, 0.4), 0.03, 0.022, 0.012, mx - 0.06 + i * 0.038, -0.06, 0.072, bevel=0.002)
    light = sphere("light", red, 0.006, mx + 0.085, -0.06, 0.078)
    light.name = "light"
    text("label", mat("label_ink", 0xd8d0b8, 0.5), "CODE-A-PHONE", 0.011, mx, -0.0905, 0.035, depth=0.0005)
    export("phone")


# =========================================================================== brass photo frame
PHOTO = os.path.join(ROOT, "public", "clues", "photo_frame.webp")
PHOTO_CROP = (330, 130, 1280, 830)  # the snapshot inside the painted frame: x0, y0, x1, y1 (pixels, from the top left)


def photo_material():
    """The snapshot of Thomas and Eleanor in the diner (public/clues/photo_frame.webp, the clue card's own picture),
    cropped to what is inside its frame and baked into the model, so her face is the same everywhere."""
    import numpy as np

    src = bpy.data.images.load(PHOTO)
    w, h = src.size
    px = np.array(src.pixels[:], dtype=np.float32).reshape(h, w, 4)  # rows from the bottom
    x0, y0, x1, y1 = PHOTO_CROP
    crop = px[h - y1 : h - y0, x0:x1]
    img = bpy.data.images.new("photo_frame_crop", x1 - x0, y1 - y0)
    img.pixels = crop.ravel()
    img.scale(512, round(512 * (y1 - y0) / (x1 - x0)))
    path = os.path.join(HERE, "images", "apartment", "photo_frame_crop.png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    m = bpy.data.materials.new("photo")
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = 0.55
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    m.node_tree.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    return m


def frame():
    brass = mat("brass_cheap", 0xa07e44, 0.3, 1.0)
    back = mat("frame_back", 0x2a2018, 0.8)
    photo = photo_material()
    W, H, T, B = 0.2, 0.15, 0.012, 0.012  # outer width, height, depth, border (landscape, like the snapshot)
    tilt = math.radians(12)
    fr = bpy.data.objects.new("frameTilt", None)
    link(fr)
    fr.rotation_euler = (-tilt, 0, 0)
    fr.location = (0, 0.0, 0.0)
    for name, w, h, x, z in (("top", W, B, 0, H - B), ("bottom", W, B, 0, 0), ("left", B, H, -(W - B) / 2, 0),
                             ("right", B, H, (W - B) / 2, 0)):
        box(name, brass, w, T, h, x, 0, z, bevel=0.003, parent=fr)
    box("inner", brass, W - 2 * B + 0.004, 0.004, H - 2 * B + 0.004, 0, 0.002, B - 0.002, bevel=0.001, parent=fr)
    # The picture (UVs fill it: 0..1 across, 0..1 up).
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new()
    w, h = W - 2 * B, H - 2 * B
    vs = [bm.verts.new(c) for c in ((-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, h), (-w / 2, 0, h))]
    f = bm.faces.new(vs)
    for lp, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = c
    ob = mesh_from(bm, "photo", photo, fr)
    ob.location = (0, -0.0025, B)
    box("backing", back, W - 0.01, 0.004, H - 0.01, 0, T / 2, 0.005, bevel=0, parent=fr)
    # The easel leg behind.
    leg = box("easel", back, 0.03, 0.004, H * 0.75, 0, T / 2 + 0.003, 0.0, bevel=0)
    leg.rotation_euler = (math.radians(18), 0, 0)
    leg.location = (0, 0.065, 0.0)  # its foot behind, its top against the backing
    export("frame", images="JPEG")


# =========================================================================== the wet coat over the armchair
def coat():
    """Drapes a coat over the office armchair: a sheet laid down onto it from above (ray cast), its back flap hanging
    behind the chair's back, a sleeve over the right arm. Only the coat is exported: it goes where the armchair is."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=ARMCHAIR)
    chair = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    dg = bpy.context.evaluated_depsgraph_get()
    scene = bpy.context.scene

    def hit_down(x, y):
        ok, loc, *_ = scene.ray_cast(dg, Vector((x, y, 3)), Vector((0, 0, -1)))
        return loc.z if ok else 0.0

    lo = Vector((9, 9, 9))
    hi = Vector((-9, -9, -9))
    for o in chair:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    print(f"ARMCHAIR {hi.x - lo.x:.2f} x {hi.y - lo.y:.2f} x {hi.z - lo.z:.2f}, y {lo.y:.2f}..{hi.y:.2f}")
    # Where the back is: the highest point's y (the back is at +y: the front is -y).
    back_y = max(((y, hit_down(0, y)) for y in [lo.y + i * (hi.y - lo.y) / 60 for i in range(61)]), key=lambda t: t[1])[0]
    fabric = mat("coat_wet", 0x3a2a1e, 0.32)  # a tan gabardine, soaked dark: wet sheen
    lining = mat("coat_lining", 0x2a1a16, 0.5)
    # The sheet: x across the coat's width, s along it from the hem behind the back, over the top, onto the seat.
    NX, NS = 18, 40
    hw = 0.27
    rows = []
    # s from the back's top toward the front; the flap behind is added after.
    front = lo.y + 0.12
    for j in range(NS + 1):
        y = back_y + 0.02 - (back_y + 0.02 - front) * j / NS
        row = []
        for i in range(NX + 1):
            x = -hw + 2 * hw * i / NX
            z = hit_down(x * 0.95, y) + 0.035
            row.append(Vector((x, y, z)))
        rows.append(row)
    # Smooth along s (a coat bridges gaps), never below the chair.
    for _ in range(6):
        for j in range(1, NS):
            for i in range(NX + 1):
                a, b, c = rows[j - 1][i], rows[j][i], rows[j + 1][i]
                b.z = max(b.z, (a.z + c.z) / 2 - 0.005)
        for row in rows:  # and across: cloth bridges the dips between cushions
            for i in range(1, NX):
                row[i].z = max(row[i].z, (row[i - 1].z + row[i + 1].z) / 2 - 0.004)
    # The flap down the back of the chair: from the top row, back and down 0.4 m.
    top = rows[0]
    flap = []
    for j in range(1, 10):
        t = j / 9
        flap.append([Vector((p.x * (1 + 0.15 * t), p.y + 0.03 + 0.06 * math.sin(t * 1.4), p.z - 0.42 * t)) for p in top])
    rows_top_z = sum(p.z for p in top) / len(top) - 0.01
    rows = list(reversed(flap)) + rows
    # The hem over the seat's front edge, falling.
    last = rows[-1]
    for j in range(1, 6):
        t = j / 5
        rows.append([Vector((p.x * (1 + 0.1 * t), p.y - 0.04 * t, p.z - 0.25 * t)) for p in last])
    # Wrinkles: soft folds along the coat's length, more toward the hem.
    for j, row in enumerate(rows):
        for p in row:
            n = noise.noise(Vector((p.x * 7, j * 0.25, 0.3)))
            p.z += n * 0.012
            p.x += math.sin(p.x * 30 + j * 0.3) * 0.004
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in row] for row in rows]
    for j in range(len(vs) - 1):
        for i in range(NX):
            bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
    bm.normal_update()
    sheet = mesh_from(bm, "coat", fabric)
    for p in sheet.data.polygons:
        p.use_smooth = True
    sol = sheet.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = 0.012
    sol.offset = -1
    sheet.data.materials.append(lining)
    sol.material_offset = 1
    # The collar, rolled, at the top of the back.
    cyl("collar", fabric, 0.03, 2 * hw * 0.8, -hw * 0.8, back_y + 0.02, rows_top_z, axis="X", seg=10).scale = (1, 1, 0.6)
    # A sleeve over the right arm (x > 0 is his right as seen from the front? the chair's -x arm, seen from the
    # front: it hangs over toward the viewer's left), down the outside of the arm.
    arm_x = hi.x - 0.08
    arm_top = hit_down(arm_x, (back_y + front) / 2)
    pts = [Vector((hw * 0.8, back_y - 0.1, arm_top + 0.05)), Vector((arm_x, (back_y + front) / 2, arm_top + 0.03)),
           Vector((arm_x + 0.07, (back_y + front) / 2 - 0.05, arm_top - 0.05)), Vector((arm_x + 0.08, front + 0.02, arm_top - 0.32))]
    cu = bpy.data.curves.new("sleeve", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.05
    cu.bevel_resolution = 2
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(pts) - 1)
    for bp, c in zip(sp.bezier_points, pts):
        bp.co = c
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    sp.bezier_points[-1].radius = 0.8
    sleeve = link(bpy.data.objects.new("sleeve", cu))
    sleeve.data.materials.append(fabric)
    bpy.context.view_layer.objects.active = sleeve
    sleeve.select_set(True)
    bpy.ops.object.convert(target="MESH")
    sleeve.select_set(False)
    # A belt end hanging off the seat.
    box("belt", fabric, 0.04, 0.006, 0.3, 0.12, front - 0.01, hit_down(0.12, front + 0.05) - 0.3, bevel=0.0).rotation_euler = (0.1, 0, 0.08)
    for o in chair:  # the chair stays in the game as prop_armchair
        bpy.data.objects.remove(o, do_unlink=True)
    for o in list(bpy.data.objects):
        if o.type == "EMPTY" and not o.children:
            bpy.data.objects.remove(o, do_unlink=True)
    export("coat")


# =========================================================================== the apartment door
def door():
    """The slab with its frame casing; origin at the bottom of the doorway's middle; +z (here -Y) the inside."""
    W, H, T = 0.9, 2.05, 0.045
    paint = mat("door_paint", 0x3a3a30, 0.55)  # old olive enamel, the hallway's
    panel = mat("door_panel", 0x34342c, 0.6)
    casing = mat("casing", 0x2e2a22, 0.6)
    brass = mat("brass_old", OLD_BRASS, 0.4, 1.0)
    numerals = mat("brass_numerals", 0xc8a058, 0.3, 1.0)
    steel = mat("chain_steel", STEEL, 0.35, 1.0)
    glass = mat("peep_glass", 0x101418, 0.1)
    box("slab", paint, W, T, H, 0, 0, 0, bevel=0.004)
    # Four raised panels on each face.
    for face in (-1, 1):
        for (zx, zz, ph) in ((-0.2, 0.15, 0.75), (0.2, 0.15, 0.75), (-0.2, 1.05, 0.85), (0.2, 1.05, 0.85)):
            box(f"panel{face}{zx}{zz}", panel, 0.3, 0.008, ph, zx, face * (T / 2 + 0.002), zz, bevel=0.004)
    # The casing round the opening (on the inside face; the wall is the room's).
    for name, w, h, x, z in (("caseL", 0.07, H + 0.07, -(W / 2 + 0.035), 0), ("caseR", 0.07, H + 0.07, W / 2 + 0.035, 0),
                             ("caseTop", W + 0.14, 0.07, 0, H)):
        box(name, casing, w, 0.02, h, x, -(T / 2 + 0.012), z, bevel=0.005)
    # Knob and lock on both faces (the lock side is +x), a deadbolt thumb turn inside.
    for face in (-1, 1):
        y = face * (T / 2)
        box(f"rose{face}", brass, 0.06, 0.006, 0.16, W / 2 - 0.075, y + face * 0.003, 0.88, bevel=0.003)
        sphere(f"knob{face}", brass, 0.028, W / 2 - 0.075, y + face * 0.045, 0.96, scale=(1, 0.8, 1))
        cyl(f"neck{face}", brass, 0.01, 0.035, W / 2 - 0.075, y, 0.96, axis="-Y" if face < 0 else "Y", seg=12)
        cyl(f"bolt{face}", brass, 0.02, 0.006, W / 2 - 0.075, y, 1.18, axis="-Y" if face < 0 else "Y", seg=16)
    box("thumbTurn", brass, 0.008, 0.014, 0.03, W / 2 - 0.075, -(T / 2 + 0.012), 1.165, bevel=0.002)
    # The chain: its slide track on the door, a chain of links hanging slack to the guard on the frame (inside: -Y).
    yi = -(T / 2 + 0.004)
    box("chainTrack", brass, 0.13, 0.008, 0.022, W / 2 - 0.14, yi, 1.42, bevel=0.002)
    guard = box("chainGuard", brass, 0.03, 0.012, 0.06, W / 2 + 0.045, -(T / 2 + 0.03), 1.39, bevel=0.003)
    a = Vector((W / 2 + 0.045, -(T / 2 + 0.04), 1.425))
    b = Vector((W / 2 - 0.19, yi - 0.006, 1.43))
    n = 13
    for i in range(n):
        t = (i + 0.5) / n
        p = a.lerp(b, t)
        p.z -= math.sin(t * math.pi) * 0.07  # slack
        ring = bpy.data.objects.new(f"link{i}", None)
        link(ring)
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=False, segments=10, radius=0.008)
        for v in bm.verts:
            v.co.x *= 1.5
        lk = mesh_from(bm, f"linkMesh{i}", steel)
        sk = lk.modifiers.new("skin", "SKIN")
        for v in lk.data.skin_vertices[0].data:
            v.radius = (0.0018, 0.0018)
        lk.location = p
        d = b - a
        lk.rotation_euler = (math.pi / 2 if i % 2 else 0, 0, math.atan2(d.y, d.x))
        bpy.data.objects.remove(ring, do_unlink=True)
    sphere("chainKnob", brass, 0.007, b.x, b.y, b.z)
    # Outside (+Y): the peephole, the brass "4C".
    yo = T / 2
    cyl("peepRim", brass, 0.012, 0.006, 0, yo, 1.55, axis="Y", seg=16)
    cyl("peepGlass", glass, 0.006, 0.007, 0, yo, 1.55, axis="Y", seg=12)
    num = text("number", numerals, "4C", 0.13, 0, yo + 0.006, 1.66, rot=(math.pi / 2, 0, math.pi), depth=0.003)
    # Three screw heads on the hinge side, inside.
    for z in (0.25, 1.0, 1.8):
        box(f"hinge{z}", brass, 0.02, 0.006, 0.09, -W / 2 + 0.005, -(T / 2 + 0.003), z, bevel=0.002)
    export("door")


BUILD = {"nightstand": nightstand, "clock": clock, "phone": phone, "frame": frame, "coat": coat, "door": door}
for name in ARGS or list(BUILD):
    reset()
    _mats.clear()
    BUILD[name]()
