"""
The Eye's back room (spec 0054): its props, modelled in Blender, flat materials, small.

    blender -b --factory-startup -P tools/blender/backroom_props.py -- [name ...]

Writes public/models/hy/backroom/prop_<name>.glb in the hyProps convention (map/rooms/hy-props.ts): metres, origin
at the base's centre, the front to the room (+z in three, -Y here), Draco-compressed. The crates' side panels use
the material 'crate_face', which the room swaps for its own painted crate face (the MACHINE PARTS stencil).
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
OUT = os.path.join(ROOT, "public", "models", "hy", "backroom")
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
    # The rooms have no reflections to show a metal by: past half metallic it goes black in the dark (spec 0054).
    p.inputs["Metallic"].default_value = min(metal, 0.45)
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


# Nodes the room looks up by name: kept as meshes of their own (the highlight lights only them).
KEEP = {"doorHinge", "tarp"}


def _special(m):
    # A material that stays its own: the crate's stencilled face (the room swaps in its own), anything that glows.
    if m is None:
        return True
    if m.name.startswith("crate_face"):
        return True
    p = m.node_tree.nodes.get("Principled BSDF")
    return bool(p) and p.inputs["Emission Strength"].default_value > 0 and any(p.inputs["Emission Color"].default_value[:3])


def _vc_material():
    # One material for the whole room's flat colours (spec 0054): each part's colour is in its vertices, so every prop
    # in the room merges into one draw call.
    m = bpy.data.materials.get("backroom_vc")
    if m:
        return m
    m = bpy.data.materials.new("backroom_vc")
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (1, 1, 1, 1)
    p.inputs["Roughness"].default_value = 0.7
    p.inputs["Metallic"].default_value = 0.2
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], p.inputs["Base Color"])
    return m


def _bake(ob, vc):
    me = ob.data
    if not me.polygons:
        return
    col = me.color_attributes.get("Col") or me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    mats = [s.material for s in ob.material_slots] or [None]
    keep = [m for m in mats if m is not None and _special(m)]
    new = [vc] + keep
    remap = {}
    for i, m in enumerate(mats):
        remap[i] = new.index(m) if m in keep else 0
    target = []
    for poly in me.polygons:
        m = mats[poly.material_index] if poly.material_index < len(mats) else None
        c = (1.0, 1.0, 1.0, 1.0)
        if m is not None and not _special(m):
            c = tuple(m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value)
        for li in poly.loop_indices:
            col.data[li].color = c
        target.append(remap.get(poly.material_index, 0))
    me.materials.clear()  # (this resets every face's material index: set them after)
    for m in new:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", target)
    me.update()


def _top(ob):
    while ob.parent is not None and ob.name not in KEEP:
        ob = ob.parent
    return ob


def finalize():
    # Every mesh gets its colours in its vertices, then all of them join into one object (but the named ones).
    vc = _vc_material()
    groups = {}
    for ob in list(bpy.context.scene.objects):
        if ob.type != "MESH":
            continue
        _bake(ob, vc)
        root = _top(ob)
        key = root.name if root.name in KEEP else "main"
        groups.setdefault(key, []).append(ob)
    for key, obs in groups.items():
        if len(obs) < 2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        active = next((o for o in obs if o.name == key), obs[0])
        bpy.context.view_layer.objects.active = active
        bpy.ops.object.join()


def export(name, images="NONE"):
    finalize()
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


# =========================================================================== the back room's props (spec 0054)
# Palette (sRGB), a touch dark for the grade.
PINE, PINE_DK, OAK = 0x8a6a3e, 0x4e3820, 0x6a4a2a
STEEL, STEEL_DK, GALV, RUST = 0x5a605c, 0x343836, 0x8a9094, 0x5a3220
BLACK, RUBBER, RED, OLIVE = 0x0e0e0e, 0x121212, 0x7a1c14, 0x3a4430
CANVAS, BRASS, CAST = 0x5a5640, 0xa08040, 0x2a2c2e


def uvbox(name, material, w, d, h, x=0.0, y=0.0, z=0.0, parent=None):
    """A box with each face's UVs 0..1 (for a texture painted per face, as the crate's side)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for f in bm.faces:
        n = f.normal
        for lp in f.loops:
            vx, vy, vz = lp.vert.co
            if abs(n.x) > 0.5:
                u, v = (vy if n.x > 0 else -vy), vz
            elif abs(n.y) > 0.5:
                u, v = (-vx if n.y > 0 else vx), vz
            else:
                u, v = vx, vy
            lp[uv].uv = (u + 0.5, 0.5 - v)  # glTF flips v; the room's canvas texture does not
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, h / 2), verts=bm.verts)
    ob = mesh_from(bm, name, material, parent)
    ob.location = (x, y, z)
    return ob


def node(name, x=0.0, y=0.0, z=0.0, parent=None):
    e = bpy.data.objects.new(name, None)
    link(e, parent)
    e.location = (x, y, z)
    return e


def join(objs, name):
    """Joins meshes into one object (fewer draw calls); keeps materials as slots."""
    objs = [o for o in objs if o.type == "MESH"]
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def all_meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH" and o.parent is None]


# =========================================================================== crate (unit: scaled per crate in the room)
def crate():
    """1 × 1 × 1: the side panels carry the room's own painted crate face ('crate_face', replaced in three); the frame
    battens round every edge and across the middle, darker pine, stand proud of it."""
    face = mat("crate_face", PINE, 0.85)
    bat = mat("crate_batten", PINE_DK, 0.85)
    uvbox("core", face, 0.94, 0.94, 0.94, z=0.03)
    t = 0.07
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f"post{sx}{sy}", bat, t, t, 1.0, sx * (0.5 - t / 2), sy * (0.5 - t / 2), 0, bevel=0.006)
    for z in (0.0, 1.0 - t):
        for s in (-1, 1):
            box(f"rx{z}{s}", bat, 1.0, t, t, 0, s * (0.5 - t / 2), z, bevel=0.006)
            box(f"ry{z}{s}", bat, t, 1.0, t, s * (0.5 - t / 2), 0, z, bevel=0.006)
    # A batten across the middle of each side, and a diagonal brace on the long sides.
    for s in (-1, 1):
        box(f"mx{s}", bat, 0.9, 0.03, 0.06, 0, s * 0.485, 0.47, bevel=0.004)
        box(f"my{s}", bat, 0.03, 0.9, 0.06, s * 0.485, 0, 0.47, bevel=0.004)
    join(all_meshes(), "crate")
    export("crate")


# =========================================================================== the big crate on its side (a hiding place)
def hide_crate():
    W, D, H = 1.4, 1.2, 1.25
    wood = mat("crate_face", PINE, 0.85)
    bat = mat("crate_batten", PINE_DK, 0.85)
    dark = mat("crate_inside", 0x2a1c10, 0.95)
    th = 0.035
    # Five walls; the open side is the front (-Y).
    uvbox("back", wood, W, th, H, 0, D / 2 - th / 2, 0)
    uvbox("left", wood, th, D, H, -W / 2 + th / 2, 0, 0)
    uvbox("right", wood, th, D, H, W / 2 - th / 2, 0, 0)
    uvbox("bottom", wood, W, D, th, 0, 0, 0)
    uvbox("top", wood, W, D, th, 0, 0, H - th)
    box("inside", dark, W - 2 * th - 0.01, 0.01, H - 2 * th - 0.01, 0, D / 2 - th - 0.006, th + 0.005, bevel=0)
    for sx in (-1, 1):
        for sz in (0, 1):
            box(f"rim{sx}{sz}", bat, 0.07, D, 0.07, sx * (W / 2 - 0.035), 0, sz * (H - 0.07), bevel=0.006)
        box(f"post{sx}", bat, 0.07, 0.07, H, sx * (W / 2 - 0.035), -D / 2 + 0.035, 0, bevel=0.006)
    # Straw spilling out of the mouth.
    straw = mat("straw", 0x9a8450, 1.0)
    for i in range(14):
        b = box(f"straw{i}", straw, 0.25, 0.08, 0.02, -0.5 + (i % 7) * 0.16, -D / 2 + 0.05 + (i // 7) * 0.12, th, bevel=0)
        b.rotation_euler = (0, 0, i * 0.7)
    join(all_meshes(), "hideCrate")
    # The lid, off and leant against the side: its own object (the highlight).
    lid = box("lid", wood, W, th, H * 0.95, 0, 0, 0, bevel=0.004)
    for z in (0.08, H * 0.45, H * 0.85):
        box(f"lidBat{z}", bat, W, 0.03, 0.07, 0, -0.03, z, bevel=0.004, parent=lid)
    lid.location = (-W / 2 - 0.08, 0, 0)
    lid.rotation_euler = (0, -0.12, math.pi / 2)
    export("hide_crate")


# =========================================================================== steel lockers, two, the left one ajar
def locker():
    W, D, H = 1.0, 0.5, 1.95
    grey = mat("locker", 0x4c5650, 0.5, 0.6)
    grey2 = mat("locker_door", 0x56605a, 0.45, 0.6)
    dark = mat("locker_dark", 0x0c0d0c, 0.9)
    steel = mat("steel", STEEL, 0.35, 1.0)
    box("carcass", grey, W, D, H - 0.1, 0, 0, 0.1, bevel=0.008)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f"foot{sx}{sy}", grey, 0.04, 0.04, 0.1, sx * (W / 2 - 0.03), sy * (D / 2 - 0.03), 0, bevel=0.003)
    box("divider", grey, 0.02, 0.02, H - 0.12, 0, -D / 2 + 0.005, 0.11, bevel=0)
    box("hollow", dark, W / 2 - 0.05, 0.01, H - 0.2, -W / 4, -D / 2 + 0.03, 0.15, bevel=0)  # inside the open one
    box("shelf", grey, W / 2 - 0.06, D - 0.06, 0.015, -W / 4, 0, 1.6, bevel=0)
    # A coat on the hook inside.
    box("coat", mat("coat", 0x1c1a18, 0.9), 0.32, 0.12, 0.9, -W / 4, 0.05, 0.6, bevel=0.03)
    # The right door, shut.
    box("doorR", grey2, W / 2 - 0.02, 0.02, H - 0.16, W / 4, -D / 2 - 0.01, 0.13, bevel=0.004)
    for i in range(4):
        box(f"ventR{i}", dark, 0.3, 0.012, 0.012, W / 4, -D / 2 - 0.022, 1.55 + i * 0.06, bevel=0)
    box("handleR", steel, 0.025, 0.03, 0.12, 0.06, -D / 2 - 0.035, 1.0, bevel=0.003)
    join(all_meshes(), "locker")
    # The left door, open on its hinge: its own object, the one he hides behind.
    hinge = node("doorHinge", -W / 2 + 0.01, -D / 2 - 0.01, 0.13)
    door = box("door", grey2, W / 2 - 0.02, 0.02, H - 0.16, (W / 2 - 0.02) / 2, 0, 0, bevel=0.004, parent=hinge)
    for i in range(4):
        box(f"vent{i}", dark, 0.3, 0.012, 0.012, (W / 2 - 0.02) / 2, -0.012, 1.42 + i * 0.06, bevel=0, parent=hinge)
    box("handle", steel, 0.025, 0.03, 0.12, W / 2 - 0.08, -0.025, 0.87, bevel=0.003, parent=hinge)
    hinge.rotation_euler = (0, 0, 0.55)
    door.name = "door"
    export("locker")


# =========================================================================== shelving rack, angle-iron, stocked
def rack():
    L, D, H = 3.0, 0.7, 2.45
    iron = mat("angle_iron", 0x3e4442, 0.5, 0.8)
    board = mat("shelf_board", 0x5a4630, 0.85)
    card = mat("carton", 0x8a7a5a, 0.95)
    card2 = mat("carton2", 0x6e5e42, 0.95)
    tinm = mat("tins", 0x8a8e88, 0.4, 0.8)
    for sx in (-1, 0, 1):
        for sy in (-1, 1):
            box(f"up{sx}{sy}", iron, 0.04, 0.04, H, sx * (L / 2 - 0.02), sy * (D / 2 - 0.02), 0, bevel=0.002)
    for z in (0.1, 0.8, 1.5, 2.2):
        box(f"shelf{z}", board, L, D, 0.03, 0, 0, z, bevel=0.002)
        for sy in (-1, 1):
            box(f"lip{z}{sy}", iron, L, 0.03, 0.04, 0, sy * (D / 2 - 0.015), z - 0.01, bevel=0.002)
    # Stock: cartons and tins, irregular; the bottom shelf's +x end left clear (the pale crate and the trench gun).
    import random
    rnd = random.Random(7)
    for z in (0.13, 0.83, 1.53, 2.23):
        x = -L / 2 + 0.1
        while x < L / 2 - 0.3:
            if z < 0.5 and x > 0.3:
                break
            w = 0.3 + rnd.random() * 0.3
            if rnd.random() < 0.2:
                x += w
                continue
            if rnd.random() < 0.3:
                for i in range(3):
                    cyl(f"tin{z}{x}{i}", tinm, 0.06, 0.14, x + 0.07 + i * 0.13, rnd.uniform(-0.15, 0.15), z, seg=12)
            else:
                h = 0.2 + rnd.random() * 0.3
                b = box(f"carton{z}{x}", card if rnd.random() < 0.6 else card2, w - 0.04, 0.4 + rnd.random() * 0.15, h, x + w / 2, rnd.uniform(-0.05, 0.05), z, bevel=0.01)
                b.rotation_euler = (0, 0, rnd.uniform(-0.06, 0.06))
            x += w
    join(all_meshes(), "rack")
    export("rack")


# =========================================================================== workbench with its tool board
def workbench(packing=False):
    L, D = 3.0, 0.8
    top = mat("bench_top", 0x6a5030, 0.8)
    frame = mat("bench_frame", PINE_DK, 0.85)
    board = mat("tool_board", 0x7a6a50, 0.9)
    steel = mat("steel", STEEL, 0.35, 1.0)
    red = mat("toolbox", RED, 0.5, 0.3)
    wood = mat("handle_wood", 0x8a5a32, 0.6)
    box("top", top, L, D, 0.07, 0, 0, 0.88, bevel=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f"leg{sx}{sy}", frame, 0.08, 0.08, 0.88, sx * (L / 2 - 0.1), sy * (D / 2 - 0.08), 0, bevel=0.004)
        box(f"rail{sx}", frame, 0.06, D - 0.1, 0.06, sx * (L / 2 - 0.1), 0, 0.25, bevel=0.003)
    box("shelf", frame, L - 0.2, D - 0.1, 0.025, 0, 0, 0.25, bevel=0.002)
    # The tool board up the back (+Y), and the tools on it.
    box("board", board, L - 0.1, 0.02, 0.6, 0, D / 2 - 0.02, 1.1, bevel=0.003)
    for i in range(7):
        x = -1.2 + i * 0.38
        cyl(f"shaft{i}", wood, 0.012, 0.22, x, D / 2 - 0.05, 1.3, seg=8)
        box(f"head{i}", steel, 0.08 if i % 2 else 0.03, 0.02, 0.05, x, D / 2 - 0.05, 1.5, bevel=0.002)
    box("saw", steel, 0.5, 0.005, 0.12, 0.6, D / 2 - 0.04, 1.37, bevel=0)
    # A vise at the left end, a toolbox at the right, a crowbar and rags on the top (the packing bench: its own goods, in code).
    if packing:
        box("rag", mat("rag", 0x6a6050, 1.0), 0.3, 0.2, 0.02, -1.0, -0.15, 0.95, bevel=0.01)
        join(all_meshes(), "packingBench")
        return
    box("viseBody", mat("vise", 0x3a5a4a, 0.45, 0.6), 0.16, 0.2, 0.14, -L / 2 + 0.25, -D / 2 + 0.12, 0.95, bevel=0.01)
    cyl("viseScrew", steel, 0.012, 0.2, -L / 2 + 0.25, -D / 2 - 0.04, 1.03, axis="-Y", seg=8)
    box("toolbox", red, 0.45, 0.22, 0.18, L / 2 - 0.4, 0.05, 0.95, bevel=0.01)
    box("toolboxLid", red, 0.46, 0.23, 0.03, L / 2 - 0.4, 0.05, 1.13, bevel=0.006)
    bar = box("crowbar", mat("rust", RUST, 0.8, 0.4), 0.75, 0.03, 0.03, 0.2, -0.1, 0.95, bevel=0.004)
    bar.rotation_euler = (0, 0, 0.3)
    box("rag", mat("rag", 0x6a6050, 1.0), 0.3, 0.2, 0.02, -0.5, -0.15, 0.95, bevel=0.01)
    join(all_meshes(), "workbench")


def bench():
    workbench()
    export("workbench")


def packing_bench():
    workbench(True)
    export("packing_bench")


# =========================================================================== open crates: lined (the bay) and half lined (the tin shop)
def _open_crate(lined_all):
    W, D, H = 1.2, 0.8, 0.85
    face = mat("crate_face", PINE, 0.85)
    bat = mat("crate_batten", PINE_DK, 0.85)
    tin = mat("tin_lining", 0xb8c0c6, 0.25, 0.9)
    th = 0.03
    uvbox("front", face, W, th, H, 0, -D / 2 + th / 2, 0)
    uvbox("back", face, W, th, H, 0, D / 2 - th / 2, 0)
    uvbox("l", face, th, D, H, -W / 2 + th / 2, 0, 0)
    uvbox("r", face, th, D, H, W / 2 - th / 2, 0, 0)
    uvbox("floor", face, W, D, th, 0, 0, 0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f"post{sx}{sy}", bat, 0.06, 0.06, H, sx * (W / 2 - 0.03), sy * (D / 2 - 0.03), 0, bevel=0.005)
    for s in (-1, 1):
        box(f"top{s}", bat, W, 0.06, 0.05, 0, s * (D / 2 - 0.03), H - 0.05, bevel=0.004)
    if lined_all:
        box("lining", tin, W - 0.08, D - 0.08, 0.012, 0, 0, H - 0.04, bevel=0)
        for s in (-1, 1):
            box(f"liningSide{s}", tin, W - 0.08, 0.012, 0.6, 0, s * (D / 2 - 0.045), 0.18, bevel=0)
        # The lid, off, leant against the front.
        lid = uvbox("lid", face, W, 0.05, D, 0, 0, 0)
        lid.location = (0, -D / 2 - 0.25, 0)
        lid.rotation_euler = (-0.35, 0, 0)
    else:
        box("lining", tin, (W - 0.08) / 2, D - 0.08, 0.012, -(W - 0.08) / 4, 0, 0.05, bevel=0)
        box("liningSide", tin, W - 0.08, 0.012, 0.6, 0, D / 2 - 0.045, 0.18, bevel=0)
        for i in range(3):
            b = box(f"offcut{i}", tin, 0.3, 0.2, 0.004, 0.25 + i * 0.05, -0.1 + i * 0.08, 0.05 + i * 0.005, bevel=0)
            b.rotation_euler = (0, 0, i * 0.5)
    join(all_meshes(), "openCrate")


def open_crate():
    _open_crate(True)
    export("open_crate")


def open_crate_half():
    _open_crate(False)
    export("open_crate_half")


# =========================================================================== pot-belly stove
def stove():
    iron = mat("cast_iron", 0x2c2c2a, 0.6, 0.4)
    edge = mat("iron_edge", 0x444440, 0.45, 0.45)
    fire = mat("fire", 0xff5a1a, 0.6, emit=0xff4a10)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b = box(f"foot{sx}{sy}", iron, 0.05, 0.05, 0.14, sx * 0.19, sy * 0.19, 0, bevel=0.01)
            b.rotation_euler = (sy * 0.15, -sx * 0.15, 0)
    box("base", iron, 0.5, 0.5, 0.06, 0, 0, 0.12, bevel=0.015)
    cyl("ashpit", iron, 0.2, 0.14, 0, 0, 0.18, seg=24)
    cyl("belly", iron, 0.28, 0.42, 0, 0, 0.32, r2=0.24, seg=28)
    cyl("beltLow", edge, 0.29, 0.03, 0, 0, 0.32, seg=28)
    cyl("beltHigh", edge, 0.25, 0.03, 0, 0, 0.72, seg=28)
    cyl("crown", iron, 0.24, 0.12, 0, 0, 0.74, r2=0.14, seg=24)
    cyl("lid", edge, 0.15, 0.04, 0, 0, 0.86, seg=20)
    cyl("collar", iron, 0.08, 0.1, 0, 0, 0.9, seg=16)
    # The fire door at the front (-Y), its grate glowing.
    box("door", edge, 0.22, 0.03, 0.16, 0, -0.27, 0.42, bevel=0.01)
    box("grate", fire, 0.16, 0.012, 0.06, 0, -0.29, 0.45, bevel=0)
    box("latch", edge, 0.06, 0.03, 0.02, 0.08, -0.3, 0.5, bevel=0.004)
    pot = mat("coffee_pot", 0x6a6a66, 0.35, 0.9)
    cyl("pot", pot, 0.08, 0.16, 0.08, 0.05, 0.9, r2=0.06, seg=16)
    cyl("spout", pot, 0.012, 0.1, 0.16, 0.05, 0.96, axis="X", seg=8)
    export("stove")


# =========================================================================== army cot
def cot():
    L, D = 1.9, 0.75
    frame = mat("cot_frame", 0x3a3e34, 0.6, 0.6)
    canvas = mat("cot_canvas", 0x4a5040, 0.9)
    blanket = mat("blanket", 0x5a4a3a, 0.95)
    pillow = mat("pillow", 0xc8c0a8, 0.95)
    for sy in (-1, 1):
        cyl(f"pole{sy}", frame, 0.018, L, -L / 2, sy * (D / 2 - 0.02), 0.4, axis="X", seg=10)
    for i, x in enumerate((-L / 2 + 0.1, 0, L / 2 - 0.1)):
        for s in (-1, 1):
            b = cyl(f"leg{i}{s}", frame, 0.012, 0.5, x, 0, 0.02, seg=8)
            b.rotation_euler = (s * 0.85, 0, 0)
        cyl(f"cross{i}", frame, 0.012, D - 0.04, x, -(D - 0.04) / 2, 0.4, axis="-Y", seg=8)
    box("canvas", canvas, L - 0.05, D - 0.04, 0.02, 0, 0, 0.39, bevel=0.005)
    b = box("blanket", blanket, 1.5, D - 0.02, 0.1, 0.15, 0, 0.41, bevel=0.04)
    b.rotation_euler = (0, 0, 0.03)
    box("fold", blanket, 0.3, D - 0.1, 0.14, 0.75, 0, 0.42, bevel=0.06)
    box("pillow", pillow, 0.42, 0.55, 0.12, -0.7, 0, 0.42, bevel=0.05)
    join(all_meshes(), "cot")
    export("cot")


# =========================================================================== the hoist's chain block on its trolley
def hoist():
    red = mat("hoist_red", 0x8a2a1a, 0.55, 0.4)
    steel = mat("steel", STEEL, 0.35, 1.0)
    chain = mat("chain", 0x5a5e60, 0.4, 0.9)
    rust = mat("rust", RUST, 0.8, 0.4)
    T = 1.83  # from the hook's bottom to the rail
    box("trolley", steel, 0.3, 0.2, 0.12, 0, 0, T - 0.16, bevel=0.01)
    for sx in (-1, 1):
        cyl(f"wheel{sx}", steel, 0.04, 0.03, sx * 0.1, 0.1, T - 0.06, axis="-Y", seg=12)
        cyl(f"wheelB{sx}", steel, 0.04, 0.03, sx * 0.1, -0.07, T - 0.06, axis="-Y", seg=12)
    box("hanger", steel, 0.04, 0.04, 0.18, 0, 0, T - 0.33, bevel=0.005)
    cyl("block", red, 0.12, 0.22, 0, -0.1, T - 0.6, axis="-Y", seg=20)
    box("blockBody", red, 0.22, 0.14, 0.24, 0, 0, T - 0.62, bevel=0.02)
    for i, z in enumerate([x * 0.06 for x in range(int((T - 0.65) / 0.06))]):
        link_ = box(f"c{i}", chain, 0.025, 0.012 if i % 2 else 0.025, 0.05, 0.05, 0, 0.06 + z, bevel=0.004)
        link_.rotation_euler = (0, 0, (i % 2) * math.pi / 2)
    for i, z in enumerate([x * 0.06 for x in range(int((T - 1.1) / 0.06))]):
        box(f"h{i}", chain, 0.02, 0.02, 0.05, -0.08, 0, 0.6 + z, bevel=0.004)
    hook = cyl("hook", rust, 0.03, 0.08, 0.05, 0, 0.0, seg=10)
    hook.name = "hook"
    join(all_meshes(), "hoist")
    export("hoist")


# =========================================================================== pallet jack
def pallet_jack():
    paint = mat("jack_red", 0xb0401a, 0.55, 0.4)
    steel = mat("steel", STEEL, 0.35, 1.0)
    rubber = mat("rubber", RUBBER, 0.9)
    for sx in (-1, 1):
        box(f"fork{sx}", paint, 0.16, 1.1, 0.07, sx * 0.19, -0.1, 0.03, bevel=0.01)
        cyl(f"roller{sx}", rubber, 0.035, 0.1, sx * 0.19 - 0.05, -0.6, 0.035, axis="X", seg=12)
    box("body", paint, 0.55, 0.22, 0.25, 0, 0.5, 0.03, bevel=0.02)
    cyl("pump", steel, 0.04, 0.35, 0, 0.5, 0.25, seg=12)
    for sx in (-1, 1):
        cyl(f"steer{sx}", rubber, 0.08, 0.05, sx * 0.08 - 0.025, 0.52, 0.08, axis="X", seg=16)
    handle = cyl("handle", paint, 0.02, 1.0, 0, 0.5, 0.55, seg=10)
    handle.rotation_euler = (-0.35, 0, 0)
    box("grip", rubber, 0.36, 0.04, 0.05, 0, 0.84, 1.48, bevel=0.015)
    join(all_meshes(), "palletJack")
    export("pallet_jack")


# =========================================================================== the flatbed truck, its load under a tarp
def truck():
    W, L = 2.3, 6.0  # its nose at +Y (north in the room: the glTF -Z)
    green = mat("truck_green", 0x24332a, 0.45, 0.5)
    black = mat("truck_black", 0x0e0e0e, 0.6, 0.4)
    chrome = mat("chrome", 0xb0b4b4, 0.2, 1.0)
    glass = mat("glass", 0x0c1418, 0.1, 0.3)
    lamp = mat("lamp_glass", 0xd8d0b0, 0.2, emit=0x302a18)
    tyre = mat("tyre", RUBBER, 0.9)
    hub = mat("hub", 0x2a2e2a, 0.5, 0.6)
    bed = mat("bed_boards", 0x6a5030, 0.85)
    stake = mat("stakes", PINE_DK, 0.85)
    tarpm = mat("tarp", 0x4a4a3a, 0.95)
    rope = mat("rope", 0x8a7a5a, 0.95)
    R = 0.45
    # The chassis rails and the axles.
    for sx in (-1, 1):
        box(f"rail{sx}", black, 0.12, L - 0.4, 0.18, sx * 0.45, 0, 0.5, bevel=0.01)
    ax_f, ax_r = L / 2 - 1.05, -L / 2 + 1.25
    for y in (ax_f, ax_r):
        cyl(f"axle{y}", black, 0.05, W - 0.2, -(W - 0.2) / 2, y, R, axis="X", seg=10)
    # Wheels: singles at the front, duals at the back.
    for sx in (-1, 1):
        for y, dual in ((ax_f, False), (ax_r, True)):
            for k in ((0, 1) if dual else (0,)):
                x = sx * (W / 2 - 0.16 - k * 0.27)
                cyl(f"tyre{sx}{y}{k}", tyre, R, 0.24, x - 0.12, y, R, axis="X", seg=24)
                cyl(f"hub{sx}{y}{k}", hub, 0.22, 0.25, x - 0.125, y, R, axis="X", seg=16)
    # The front: fenders, the hood, the radiator shell and grille, the headlamps, the bumper.
    for sx in (-1, 1):
        f = cyl(f"fender{sx}", green, 0.55, 0.32, sx * (W / 2 - 0.16) - 0.16, ax_f, R, axis="X", seg=20)
        f.scale = (1, 1, 1)
        box(f"step{sx}", black, 0.28, 1.2, 0.04, sx * (W / 2 - 0.14), ax_f - 1.0, 0.45, bevel=0.01)
        cyl(f"lamp{sx}", chrome, 0.11, 0.12, sx * 0.62, L / 2 - 0.38, 1.12, axis="-Y", seg=16)
        cyl(f"lampGlass{sx}", lamp, 0.09, 0.02, sx * 0.62, L / 2 - 0.25, 1.12, axis="-Y", seg=16)
    box("hood", green, 1.0, 1.5, 0.55, 0, L / 2 - 1.1, 0.75, bevel=0.06)
    box("grilleShell", green, 1.0, 0.12, 0.85, 0, L / 2 - 0.3, 0.6, bevel=0.04)
    for i in range(9):
        box(f"grille{i}", chrome, 0.02, 0.03, 0.66, -0.36 + i * 0.09, L / 2 - 0.24, 0.68, bevel=0)
    box("bumper", chrome, W - 0.1, 0.1, 0.12, 0, L / 2 - 0.12, 0.42, bevel=0.03)
    # The cab.
    cy = L / 2 - 2.35
    box("cab", green, W - 0.1, 1.3, 1.25, 0, cy, 0.85, bevel=0.06)
    box("roof", green, W - 0.06, 1.38, 0.08, 0, cy - 0.02, 2.1, bevel=0.04)
    box("windscreen", glass, W - 0.4, 0.02, 0.48, 0, cy + 0.66, 1.52, bevel=0)
    for sx in (-1, 1):
        box(f"window{sx}", glass, 0.02, 0.62, 0.42, sx * (W / 2 - 0.04), cy + 0.2, 1.55, bevel=0)
        box(f"door{sx}", black, 0.012, 0.9, 0.012, sx * (W / 2 - 0.045), cy, 1.45, bevel=0)  # its shut line
        box(f"mirror{sx}", chrome, 0.04, 0.02, 0.16, sx * (W / 2 + 0.12), cy + 0.6, 1.6, bevel=0.005)
    box("backWindow", glass, W - 0.8, 0.02, 0.35, 0, cy - 0.66, 1.6, bevel=0)
    # The flatbed and its stake sides.
    by0, by1 = -L / 2 + 0.05, cy - 0.75
    blen = by1 - by0
    bmid = (by0 + by1) / 2
    box("bed", bed, W, blen, 0.08, 0, bmid, 0.68, bevel=0.01)
    for sx in (-1, 1):
        for i in range(6):
            box(f"stake{sx}{i}", stake, 0.06, 0.06, 0.55, sx * (W / 2 - 0.03), by0 + 0.15 + i * (blen - 0.3) / 5, 0.76, bevel=0.005)
        for z in (0.9, 1.2):
            box(f"slat{sx}{z}", stake, 0.03, blen, 0.08, sx * (W / 2 - 0.03), bmid, z, bevel=0.004)
    # The load, a tarp over it, its ropes; a sag in the top.
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=5, use_grid_fill=True)
    for v in bm.verts:
        x, y, z = v.co
        v.co.x = x * (W - 0.25)
        v.co.y = y * (blen - 0.6)
        v.co.z = (z + 0.5) * 0.95 + 0.76
        if z > 0.49:
            v.co.z -= 0.06 * (1 - (2 * x) ** 2) * (1 - (2 * y) ** 2) * 4 * 0.5 + 0.02 * noise.noise(Vector((x * 4, y * 4, 0)))
        if abs(x) > 0.49:
            v.co.x += 0.03 * noise.noise(Vector((y * 6, z * 6, 1)))
    ob = mesh_from(bm, "tarpLoad", tarpm)
    ob.location = (0, bmid + 0.2, 0)
    for p in ob.data.polygons:
        p.use_smooth = True
    for i in range(4):
        y = by0 + 0.6 + i * (blen - 1.2) / 3
        box(f"rope{i}", rope, W - 0.2, 0.025, 0.02, 0, y, 1.73, bevel=0)
        for sx in (-1, 1):
            box(f"ropeSide{i}{sx}", rope, 0.02, 0.025, 0.9, sx * (W / 2 - 0.12), y, 0.8, bevel=0)
    # Tail lamps.
    for sx in (-1, 1):
        box(f"tail{sx}", mat("tail", 0x6a1410, 0.3, emit=0x200404), 0.12, 0.04, 0.08, sx * (W / 2 - 0.15), -L / 2 + 0.03, 0.6, bevel=0.01)
    join(all_meshes(), "truck")
    # The tarp's loose flap at the tail: its own object (the hiding place's highlight).
    flap = box("tarp", tarpm, W - 0.35, 0.05, 0.85, 0, -L / 2 + 0.25, 0.72, bevel=0.01)
    flap.rotation_euler = (-0.25, 0, 0)
    export("truck")


# =========================================================================== small things on walls and the floor
def fuse_box():
    grey = mat("fuse_grey", 0x5a605a, 0.55, 0.5)
    black = mat("black", BLACK, 0.6)
    plate = mat("warning", 0xc8a030, 0.5)
    brass = mat("brass", BRASS, 0.35, 1.0)
    box("case", grey, 0.5, 0.14, 0.65, 0, 0, 0, bevel=0.01)
    box("lid", grey, 0.46, 0.02, 0.61, 0, -0.08, 0.02, bevel=0.006)
    for z in (0.12, 0.5):
        cyl(f"hinge{z}", brass, 0.01, 0.06, -0.23, -0.09, z, seg=8)
    box("plate", plate, 0.16, 0.005, 0.06, 0, -0.092, 0.5, bevel=0)
    cyl("conduit", black, 0.025, 0.95, 0.15, 0, 0.65, seg=10)
    # The main switch on the side: a knife-switch handle on a lever (its own node, "handle").
    h = node("handle", 0.27, 0, 0.42)
    box("lever", black, 0.03, 0.03, 0.22, 0, 0, 0, bevel=0.005, parent=h)
    cyl("knob", mat("bakelite_red", 0x5a1410, 0.4), 0.025, 0.07, -0.035, 0, 0.22, axis="X", seg=12, parent=h)
    h.rotation_euler = (0, 0.35, 0)
    export("fuse_box")


def field_phone():
    leather = mat("leather", 0x3a2818, 0.7)
    black = mat("bakelite", 0x121110, 0.4)
    steel = mat("steel", STEEL, 0.35, 1.0)
    box("case", leather, 0.28, 0.14, 0.24, 0, 0, 0, bevel=0.015)
    box("flap", leather, 0.27, 0.15, 0.04, 0, 0.005, 0.22, bevel=0.012)
    for x in (-0.09, 0.09):
        box(f"strap{x}", mat("strap", 0x2a1c10, 0.7), 0.025, 0.152, 0.2, x, 0, 0.02, bevel=0.004)
    handset = box("handset", black, 0.24, 0.05, 0.05, 0, -0.02, 0.27, bevel=0.015)
    for x in (-0.1, 0.1):
        cyl(f"cup{x}", black, 0.03, 0.04, x, -0.02, 0.25, seg=12)
    crank = cyl("crank", steel, 0.01, 0.08, 0.14, 0, 0.12, axis="X", seg=8)
    box("crankArm", steel, 0.01, 0.01, 0.07, 0.22, 0, 0.12, bevel=0)
    cyl("crankKnob", black, 0.012, 0.03, 0.22, -0.03, 0.18, axis="-Y", seg=8)
    handset.name = "handset"
    crank.name = "crank"
    export("field_phone")


def key_board():
    board = mat("key_board", OAK, 0.7)
    steel = mat("steel", STEEL, 0.35, 1.0)
    brass = mat("brass", BRASS, 0.35, 1.0)
    paper = mat("label", 0xe0d6bc, 0.9)
    box("board", board, 0.6, 0.03, 0.42, 0, 0, 0, bevel=0.006)
    box("frame", mat("key_frame", PINE_DK, 0.7), 0.64, 0.02, 0.46, 0, 0.012, -0.02, bevel=0.006)
    for i in range(6):
        x = -0.24 + i * 0.096
        cyl(f"hook{i}", steel, 0.004, 0.035, x, -0.015, 0.3, axis="-Y", seg=6)
        box(f"label{i}", paper, 0.06, 0.003, 0.025, x, -0.017, 0.35, bevel=0)
    # Two keys of the house's on their hooks (the spare to the plate is the room's own, in code).
    for x in (-0.24, 0.144):
        box(f"key{x}", brass, 0.02, 0.006, 0.07, x, -0.04, 0.22, bevel=0.002)
    export("key_board")


def cash_box():
    red = mat("cashbox_red", 0x6a1a14, 0.5, 0.4)
    steel = mat("steel", STEEL, 0.35, 1.0)
    box("body", red, 0.32, 0.22, 0.09, 0, 0, 0, bevel=0.008)
    box("lid", red, 0.33, 0.23, 0.035, 0, 0, 0.088, bevel=0.008)
    cyl("handle", steel, 0.006, 0.12, -0.06, 0, 0.13, axis="X", seg=8)
    box("lock", steel, 0.04, 0.005, 0.03, 0, -0.114, 0.07, bevel=0.002)
    export("cash_box")


def chute_door():
    iron = mat("cast_iron", CAST, 0.6, 0.6)
    edge = mat("iron_edge", 0x3a3c3e, 0.5, 0.7)
    rust = mat("rust", RUST, 0.8, 0.4)
    box("frame", iron, 0.8, 0.05, 0.7, 0, 0, 0, bevel=0.01)
    flap = box("flap", edge, 0.66, 0.03, 0.56, 0, -0.035, 0.07, bevel=0.008)
    for x in (-0.3, 0.3):
        for z in (0.04, 0.66):
            cyl(f"rivet{x}{z}", iron, 0.012, 0.012, x, -0.03, z, axis="-Y", seg=8)
    box("handle", rust, 0.2, 0.04, 0.03, 0, -0.06, 0.52, bevel=0.006)
    text("coal", edge, "COAL", 0.12, 0, -0.051, 0.3, depth=0.004)
    flap.name = "flap"
    export("chute_door")


def floor_plate():
    steel = mat("tread", 0x4a524e, 0.45, 0.8)
    rust = mat("rust", RUST, 0.8, 0.4)
    box("plate", steel, 1.1, 1.1, 0.012, 0, 0, 0, bevel=0.003)
    # Diamond tread: a grid of small raised bars, alternating.
    for i in range(10):
        for j in range(10):
            b = box(f"t{i}{j}", steel, 0.05, 0.012, 0.004, -0.48 + i * 0.107, -0.48 + j * 0.107, 0.012, bevel=0)
            b.rotation_euler = (0, 0, 0.6 if (i + j) % 2 else -0.6)
    box("ring", rust, 0.28, 0.06, 0.02, -0.38, 0, 0.012, bevel=0.004)
    for s in (-1, 1):
        box(f"hinge{s}", rust, 0.16, 0.08, 0.025, 0.52, s * 0.35, 0.0, bevel=0.004)
    join(all_meshes(), "floorPlate")
    export("floor_plate")


def padlock():
    brass = mat("padlock_brass", 0x9a8a3a, 0.35, 0.85)
    steel = mat("steel", STEEL, 0.3, 1.0)
    box("body", brass, 0.1, 0.05, 0.08, 0, 0, 0, bevel=0.012)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=False, segments=16, radius=0.032)
    ob = mesh_from(bm, "shackleRing", steel)
    ob.data.vertices.foreach_set("co", [c for v in ob.data.vertices for c in (v.co.x, 0, v.co.y * 1.0)])
    cyl("shackleL", steel, 0.007, 0.05, -0.032, 0, 0.075, seg=8)
    cyl("shackleR", steel, 0.007, 0.05, 0.032, 0, 0.075, seg=8)
    bpy.data.objects.remove(ob)
    box("shackleTop", steel, 0.078, 0.014, 0.014, 0, 0, 0.12, bevel=0.006)
    cyl("keyhole", mat("black", BLACK, 0.6), 0.006, 0.004, 0, -0.026, 0.03, axis="-Y", seg=8)
    export("padlock")


def shutter():
    W, H = 3.0, 2.9
    steel = mat("shutter_steel", 0x4a524e, 0.5, 0.7)
    dark = mat("shutter_dark", 0x2a2e2c, 0.6, 0.6)
    rust = mat("rust", RUST, 0.8, 0.4)
    chain = mat("chain", 0x6a6e70, 0.4, 0.9)
    for i, z in enumerate([0.05 + k * 0.1 for k in range(int(H / 0.1))]):
        box(f"slat{i}", steel if i % 2 else dark, W, 0.035, 0.09, 0, 0, z, bevel=0.012)
    box("bottomBar", rust, W, 0.07, 0.08, 0, -0.01, 0, bevel=0.01)
    for s in (-1, 1):
        box(f"guide{s}", rust, 0.09, 0.12, H + 0.05, s * (W / 2 + 0.045), 0, 0, bevel=0.01)
    cyl("roll", rust, 0.17, W + 0.3, -(W + 0.3) / 2, 0.08, H + 0.15, axis="X", seg=20)
    box("rollBox", rust, W + 0.3, 0.32, 0.32, 0, 0.05, H, bevel=0.02)
    for i in range(10):
        b = box(f"link{i}", chain, 0.04, 0.012 if i % 2 else 0.03, 0.025, -W / 2 + 0.15 + i * 0.045, -0.05, 0.28 + math.sin(i * 0.6) * 0.06, bevel=0.004)
        b.rotation_euler = (0, 0.3, 0)
    box("padlock", mat("padlock_brass", 0x9a8a3a, 0.35, 0.85), 0.08, 0.04, 0.1, -W / 2 + 0.55, -0.06, 0.2, bevel=0.01)
    join(all_meshes(), "shutter")
    export("shutter")


BUILD = {
    "crate": crate, "hide_crate": hide_crate, "locker": locker, "rack": rack, "workbench": bench,
    "packing_bench": packing_bench,
    "open_crate": open_crate, "open_crate_half": open_crate_half, "stove": stove, "cot": cot, "hoist": hoist,
    "pallet_jack": pallet_jack, "truck": truck, "fuse_box": fuse_box, "field_phone": field_phone,
    "key_board": key_board, "cash_box": cash_box, "chute_door": chute_door, "floor_plate": floor_plate,
    "padlock": padlock, "shutter": shutter,
}
for name in ARGS or list(BUILD):
    reset()
    _mats.clear()
    BUILD[name]()
