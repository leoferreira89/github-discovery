"""
The patrolman (2026-12-20) on a Mixamo skeleton without a Mixamo upload (nobody could sign in to Mixamo that night):
the dockrat's rig, its joints moved onto the patrolman's body, and its skin weights carried over from the dockrat's
own body. Writes tools/mocap/mixamo/final/patrolman/idle.fbx (rig + skinned body + the idle), as Mixamo's "Final
animations" would have; the other clips are the dockrat's files, copied beside it (same skeleton, same rest turns).

    blender -b --factory-startup -P tools/blender/patrolman_rig.py -- [donor] [preview_dir]

Input: images/hunyuan/patrolman_baked.glb (thug_painted.py: feet at 0, facing -Y, T-pose, like every upload).
Joints are only moved, never turned (each bone keeps its rest direction and roll), so every Mixamo clip of the donor
plays on him as it does on the donor, his own limb lengths and all.
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
DONOR = ARGS[0] if ARGS else "dockrat"
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None
HERE = os.path.dirname(os.path.abspath(__file__))
FINAL = os.path.join(HERE, "..", "mocap", "mixamo", "final")
BODY = os.environ.get("RIG_BODY") or os.path.join(HERE, "images", "hunyuan", "patrolman_baked.glb")
OUT = os.environ.get("RIG_OUT") or os.path.join(FINAL, "patrolman", "idle.fbx")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

# =========================================================================== the donor: rig, body, idle
bpy.ops.import_scene.fbx(filepath=os.path.join(FINAL, DONOR, "idle.fbx"), ignore_leaf_bones=False, automatic_bone_orientation=False)
rig = next(o for o in scene.objects if o.type == "ARMATURE")
donor = next(o for o in scene.objects if o.type == "MESH")
idle = rig.animation_data.action
rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.matrix_basis = Matrix()
bpy.context.view_layer.update()
PRE = next(b.name for b in rig.data.bones if b.name.endswith("Hips"))[: -len("Hips")]


def world_verts(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)
    m = np.array(ob.matrix_world)
    return co @ m[:3, :3].T + m[:3, 3]


D = world_verts(donor)
H_D = D[:, 2].max() - D[:, 2].min()

# =========================================================================== the patrolman's body, to the donor's height
before = set(scene.objects)
bpy.ops.import_scene.gltf(filepath=BODY)
new = [o for o in scene.objects if o not in before]
body = next(o for o in new if o.type == "MESH")
for o in new:
    if o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
body.parent = None
body.name = "Patrolman"
P0 = world_verts(body)
k = H_D / (P0[:, 2].max() - P0[:, 2].min())
body.matrix_world = Matrix.Diagonal((k, k, k, 1)) @ body.matrix_world
bpy.context.view_layer.update()
P = world_verts(body)
print(f"BODY {len(P)} verts, scaled x{k:.3f} to the donor's {H_D:.3f} m")


def chest_y(V, H):
    band = V[(V[:, 2] > 0.68 * H) & (V[:, 2] < 0.76 * H) & (np.abs(V[:, 0]) < 0.12)]
    return float((band[:, 1].min() + band[:, 1].max()) / 2)


# Chests over each other (the bounding boxes differ: his coat, the dockrat's belly).
dy = chest_y(D, H_D) - chest_y(P, H_D)
body.matrix_world = Matrix.Translation((0, dy, 0)) @ body.matrix_world
bpy.context.view_layer.update()
P = world_verts(body)


# =========================================================================== landmarks, measured alike on both bodies
def arm_at(V, side, u, x0, tip):
    """The arm's middle (z, y) at a fraction u of the way from the shoulder joint's x to the fingertips."""
    x = x0 + u * (tip - x0)
    sel = V[(V[:, 0] * side > x - 0.025) & (V[:, 0] * side < x + 0.025) & (V[:, 2] > 1.1)]
    return float((sel[:, 2].min() + sel[:, 2].max()) / 2), float((sel[:, 1].min() + sel[:, 1].max()) / 2)


def tip(V, side):
    return float((V[:, 0] * side).max())


def chest_half(V, H):
    band = V[(V[:, 2] > 0.66 * H) & (V[:, 2] < 0.72 * H)]
    return float(np.percentile(np.abs(band[:, 0]), 97))


def ankle(V, side):
    band = V[(V[:, 2] > 0.07) & (V[:, 2] < 0.13) & (V[:, 0] * side > 0.02)]
    return float(band[:, 0].mean()), float(band[:, 1].mean())


def bone_w(n):
    return rig.matrix_world @ rig.data.bones[PRE + n].head_local


L = {}
for side, nm in ((1, "Left"), (-1, "Right")):
    xd0 = abs(bone_w(nm + "Arm").x)
    td, tp = tip(D, side), tip(P, side)
    xp0 = xd0 * chest_half(P, H_D) / chest_half(D, H_D)
    L[nm] = {
        "xd0": xd0, "xp0": xp0, "td": td, "tp": tp,
        "d": [arm_at(D, side, u, xd0, td) for u in (0.3, 0.75)],
        "p": [arm_at(P, side, u, xp0, tp) for u in (0.3, 0.75)],
        "ankle_d": ankle(D, side), "ankle_p": ankle(P, side),
    }
    print(f"ARM {nm}: shoulder x {xd0:.3f} -> {xp0:.3f}, tips {td:.3f} -> {tp:.3f}, mid z {L[nm]['d'][0][0]:.3f}/{L[nm]['d'][1][0]:.3f} -> {L[nm]['p'][0][0]:.3f}/{L[nm]['p'][1][0]:.3f}")
arm_line_d = (L["Left"]["d"][0][0] + L["Right"]["d"][0][0]) / 2
arm_line_p = (L["Left"]["p"][0][0] + L["Right"]["p"][0][0]) / 2
print(f"LINES shoulders {arm_line_d:.3f} -> {arm_line_p:.3f}")


def lerp(a, b, t):
    return a + (b - a) * t


def target(name, h):
    """Where a joint goes on his body (h: where it is on the donor's)."""
    n = name[len(PRE):]
    hips_z = bone_w("Hips").z
    if n.startswith(("Left", "Right")):
        side_nm = "Left" if n.startswith("Left") else "Right"
        s = 1 if side_nm == "Left" else -1
        part = n[len(side_nm):]
        a = L[side_nm]
        if part == "Shoulder":
            return Vector((h.x, h.y, h.z + arm_line_p - arm_line_d))
        if part.startswith(("Arm", "ForeArm", "Hand")):
            u = (abs(h.x) - a["xd0"]) / (a["td"] - a["xd0"])
            # The arm's middle on each body, linear in u through the two measured points.
            t = (u - 0.3) / 0.45
            dz = lerp(a["p"][0][0] - a["d"][0][0], a["p"][1][0] - a["d"][1][0], t)
            dyy = lerp(a["p"][0][1] - a["d"][0][1], a["p"][1][1] - a["d"][1][1], t)
            return Vector((s * (a["xp0"] + u * (a["tp"] - a["xp0"])), h.y + dyy, h.z + dz))
        # Legs: the hip joints stay; the feet go over his feet, the knees halfway.
        (axd, ayd), (axp, ayp) = a["ankle_d"], a["ankle_p"]
        f = {"UpLeg": 0.0, "Leg": 0.5}.get(part, 1.0)
        return Vector((h.x + f * (axp - axd), h.y + f * (ayp - ayd), h.z))
    if n in ("Neck", "Head", "HeadTop_End"):
        # With the shoulders (a neck found by width was thrown by the dockrat's scarf and beard).
        return Vector((h.x, h.y, h.z + arm_line_p - arm_line_d))
    if n.startswith("Spine"):
        t = max(0.0, min(1.0, (h.z - hips_z) / (arm_line_d - hips_z)))
        return Vector((h.x, h.y, h.z + t * (arm_line_p - arm_line_d)))
    return h.copy()


# =========================================================================== move the joints (pose, then apply as rest)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for eb in rig.data.edit_bones:
    eb.use_connect = False  # a connected bone can't be moved in pose mode; this changes no rest
bpy.ops.object.mode_set(mode="POSE")
inv = rig.matrix_world.inverted()
goal = {b.name: target(b.name, rig.matrix_world @ b.head_local) for b in rig.data.bones}


def depth(b):
    return 0 if b.parent is None else 1 + depth(b.parent)


worst = 0.0
for b in sorted(rig.data.bones, key=depth):
    pb = rig.pose.bones[b.name]
    bpy.context.view_layer.update()
    now = rig.matrix_world @ pb.head
    d = goal[b.name] - now
    worst = max(worst, (goal[b.name] - rig.matrix_world @ b.head_local).length)
    pb.matrix = Matrix.Translation(inv.to_3x3() @ d) @ pb.matrix
bpy.context.view_layer.update()
print(f"JOINTS moved, furthest {worst * 100:.1f} cm")

# The donor's body, deformed onto the moved joints: the skin weights come from it.
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="DESELECT")
src = donor.copy()
src.data = donor.data.copy()
scene.collection.objects.link(src)
bpy.context.view_layer.objects.active = src
src.select_set(True)
for md in list(src.modifiers):
    if md.type == "ARMATURE":
        bpy.ops.object.modifier_apply(modifier=md.name)
mw = src.matrix_world.copy()
src.parent = None
src.matrix_world = mw
bpy.ops.object.select_all(action="DESELECT")

# The new rest: the joints where they are now (moved, not turned).
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode="OBJECT")
for pb in rig.pose.bones:
    pb.matrix_basis = Matrix()
bpy.context.view_layer.update()

# =========================================================================== skin weights
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = body
body.select_set(True)
for vg in src.vertex_groups:
    body.vertex_groups.new(name=vg.name)
dt = body.modifiers.new("weights", "DATA_TRANSFER")
dt.object = src
dt.use_vert_data = True
dt.data_types_verts = {"VGROUP_WEIGHTS"}
dt.vert_mapping = "POLYINTERP_NEAREST"
dt.layers_vgroup_select_src = "ALL"
dt.layers_vgroup_select_dst = "NAME"
bpy.ops.object.modifier_apply(modifier="weights")
bpy.data.objects.remove(src, do_unlink=True)
bpy.data.objects.remove(donor, do_unlink=True)

# The overcoat's skirt (waist to below the knee): one shell round both legs, which the dockrat (a short peacoat over
# trousers) has no match for: nearest-surface weights cut it down the middle, each half to one thigh, and it would
# tear open between his legs as he walks. It goes instead with the hips at the waist and with both thighs below,
# shared smoothly across the middle; just above the hem it fades back to the transferred weights (the shins under it).
P = world_verts(body)


def width(z):
    band = P[(P[:, 2] > z - 0.01) & (P[:, 2] < z + 0.01) & (np.abs(P[:, 0]) < 0.45)]
    return float(np.percentile(np.abs(band[:, 0]), 98)) if len(band) > 20 else 0.0


hips_z = bone_w("Hips").z
knee_z = bone_w("LeftLeg").z
prof = [(float(z), width(z)) for z in np.arange(0.2, hips_z, 0.01)]
legs_w = width(0.25)
coat_w = width(hips_z - 0.1)
hem = next((z for z, w in prof if w > (legs_w + coat_w) / 2), knee_z)
top = hips_z - 0.02
print(f"SKIRT legs {legs_w:.3f} coat {coat_w:.3f} half-widths; hem at {hem:.2f} m, waist {top:.2f} m, knee {knee_z:.2f} m")


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


G = {vg.name: vg for vg in body.vertex_groups}
HIPS, LUL, RUL = PRE + "Hips", PRE + "LeftUpLeg", PRE + "RightUpLeg"
for nm in (HIPS, LUL, RUL):
    if nm not in G:
        G[nm] = body.vertex_groups.new(name=nm)
idx = {vg.index: vg.name for vg in body.vertex_groups}
to_w = body.matrix_world
n_skirt = 0
arm_z = min(arm_line_p, 1.2)
for v in body.data.vertices:
    p = to_w @ v.co
    if p.z < hem - 0.005 or p.z > top or p.z > arm_z - 0.3:
        continue
    n_skirt += 1
    old = {idx[g.group]: g.weight for g in v.groups}
    tot = sum(old.values()) or 1.0
    old = {n: w / tot for n, w in old.items()}
    left = smooth((p.x + 0.09) / 0.18)  # +x is his left
    hip_share = 1 - smooth((top - p.z) / 0.22)
    rule = {HIPS: hip_share, LUL: (1 - hip_share) * left, RUL: (1 - hip_share) * (1 - left)}
    keep = 1 - smooth((p.z - hem) / 0.08)  # at the hem: what was transferred (into the shins)
    out = {n: keep * old.get(n, 0) + (1 - keep) * rule.get(n, 0) for n in set(old) | set(rule)}
    for n, w in out.items():
        if w > 1e-4:
            G[n].add([v.index], w, "REPLACE")
        elif n in old:
            G[n].remove([v.index])
print(f"SKIRT {n_skirt} vertices reweighted")

bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
bpy.ops.object.mode_set(mode="OBJECT")

# On the rig, as Mixamo's bodies are: parented, an armature modifier.
mw = body.matrix_world.copy()
body.parent = rig
body.matrix_world = mw
md = body.modifiers.new("Armature", "ARMATURE")
md.object = rig

# =========================================================================== export, with the idle
rig.animation_data.action = idle
if hasattr(rig.animation_data, "action_slot") and idle.slots:
    rig.animation_data.action_slot = idle.slots[0]
scene.frame_start, scene.frame_end = (int(round(v)) for v in idle.frame_range)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
body.select_set(True)
bpy.ops.export_scene.fbx(filepath=OUT, use_selection=True, add_leaf_bones=False, primary_bone_axis="Y", secondary_bone_axis="X",
                         armature_nodetype="NULL", bake_anim=True, bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False,
                         bake_anim_force_startend_keying=True, bake_anim_simplify_factor=0.0, path_mode="COPY", embed_textures=True,
                         apply_scale_options="FBX_SCALE_NONE", use_armature_deform_only=False, mesh_smooth_type="FACE")
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    # The bind pose with the joints drawn over it, front and side.
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.resolution_x, scene.render.resolution_y = 600, 600
    rig.show_in_front = True
    rig.data.display_type = "STICK"
    for nm, d in (("front", (0, -1, 0)), ("side", (1, 0, 0))):
        cam = bpy.data.objects.new(nm, bpy.data.cameras.new(nm))
        scene.collection.objects.link(cam)
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = 1.9
        look = Vector((0, 0, H_D / 2))
        cam.location = look + Vector(d) * 6
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        scene.render.filepath = os.path.join(PREVIEW, f"patrolman_fit_{nm}.png")
        bpy.ops.render.render(write_still=True)
