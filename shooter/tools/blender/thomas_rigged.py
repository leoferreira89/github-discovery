"""
Thomas, rigged by Mixamo (spec 0031): the user uploaded the Hunyuan3D Thomas (thomas3) to Mixamo, which rigged and
skinned it, and exported his animations with that skin into tools/mocap/mixamo/thomas/. This builds the game model
straight from those files: Mixamo's skeleton, skin and textures, and its clips as they are (no retargeting).
The previous hand-built rig is thomas_rigged_legacy.py (its last build: images/hunyuan/backup_before_mixamo/).

    blender -b --factory-startup -P tools/blender/thomas_rigged.py -- out.glb      (pnpm model:thomas)

Blender: Z up, faces +Y (glTF/three: -Z), feet at z = 0, 1.86 m. Clips are in place (the game moves the root): the hips'
travel is taken out and measured as STRIDE (metres per cycle), which goes into the file as the rig's `strides` extra.
Clip names: the motion state, then _back (backwards), then the grip (none: the long guns, _pistol, _free: bare hands).
shoot_* and punch* are one-offs the game plays additively. gun_mount (right hand) is where a gun's grip goes (guns.py).
"""

import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "thomas_rigged.glb")
HERE = os.path.dirname(os.path.abspath(__file__))
MX = os.path.join(HERE, "..", "mocap", "mixamo")
HEIGHT = 1.86
HIPS = "mixamorig:Hips"

# clip, file (in tools/mocap/mixamo), kind: loop | air (only the frames off the ground, no height: the game does the
# jump) | once[:a-b[:speed]] (a one-off; optionally frames a..b only, sped up) | still:N (frame N held: a standing pose) | reverse (played backwards) | climb (a loop whose hips rise: measured, taken out)
CLIPS = [
    ("idle", "thomas/shooting automatic gun", "still:0"),
    ("idle_pistol", "thomas/Pistol Idle", "loop"),
    ("idle_free", "thomas/Walk forward no gun", "still:arms"),  # arms from the walk, the rest standing (Pistol Idle)
    ("run", "thomas/Run Forward big gun", "loop"),
    ("run_back", "thomas/Run Backwards big gun", "loop"),
    ("walk", "thomas/Walk With Rifle", "loop"),
    ("walk_back", "thomas/Run Backwards big gun", "loop"),
    ("strafe_r", "thomas/Strafe right big gun", "loop"),
    ("strafe_l", "thomas/Strafe left big gun", "loop"),
    ("run_pistol", "thomas/Run forward pistol", "loop"),
    ("run_back_pistol", "thomas/Pistol Run backwards", "loop"),
    ("walk_pistol", "thomas/Pistol Walk", "loop"),
    ("walk_back_pistol", "thomas/Pistol Run backwards", "loop"),
    ("strafe_r_pistol", "thomas/Pistol Strafe Right", "loop"),
    ("strafe_l_pistol", "thomas/Pistol Strafe Left", "loop"),
    ("run_free", "thomas/Running", "loop"),
    ("run_back_free", "thomas/Walk backwards no gun", "loop"),
    ("walk_free", "thomas/Walk forward no gun", "loop"),
    ("walk_back_free", "thomas/Walk backwards no gun", "loop"),
    ("strafe_r_free", "thomas/Right Strafe Walking", "loop"),
    ("strafe_l_free", "thomas/Left Strafe Walking", "loop"),
    ("crouch", "thomas/Idle Crouching big gun", "loop"),
    ("crouch_walk", "thomas/Walk Crouching Backward big gun", "reverse"),
    ("crouch_walk_back", "thomas/Walk Crouching Backward big gun", "loop"),
    ("crouch_strafe_r", "thomas/Walk Crouching Right big gun", "loop"),
    ("crouch_strafe_l", "thomas/Walk Crouching Left big gun", "loop"),
    ("jump", "thomas/jump big gun", "air"),
    ("jump_pistol", "thomas/Pistol jump", "air"),
    ("punch", "thomas/Punching right", "once"),  # as exported (the user's call)
    ("punch_l", "thomas/Punching Left", "once"),
    ("shoot_pistol", "thomas/Shooting pistol", "once"),
    ("shoot_auto", "thomas/shooting automatic gun", "once"),
    ("shoot_shotgun", "thomas/shooting shotgun", "once"),
    ("climb", "thomas/Climbing Ladder", "climb"),
    ("stand_up", "thomas/Stand Up", "once"),  # the opening (spec 0037): up off the bed's edge; another upload: retargeted  # in place: the rise per cycle goes into strides (the game lifts him)
    # Getting up after a dive (2026-12-19): the raw clips, made into getup* below (frames kept, speed).
    ("_getup_front", "thomas/Getting Up Front", "once:44-182:2.5"),
    ("_getup_back", "thomas/Getting Up Knocked", "once:0-58:1.3"),
    # The takedowns (spec 0040): each plays with its own clip on the thug (td_unconscious, knocked_*, dl_victim_ground).
    ("takedown_1", "thomas/Takedown Drop Kick", "once"),
    ("takedown_2", "thomas/Takedown Martelo 3", "once"),
    ("takedown_3", "thomas/Takedown Zombie Punching attack mirrored", "once"),
    ("takedown_4", "thomas/Takedown Double Leg Attacker ground", "once"),  # ground and pound (the owner's pick, 2026-12-18)
]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30


def fcurves(act):
    if hasattr(act, "fcurves"):
        return list(act.fcurves)
    return [fc for layer in act.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]


def import_fbx(path):
    """Imports an FBX; returns (armature, new meshes, everything new)."""
    before = {c: set(getattr(bpy.data, c)) for c in ("objects", "meshes", "materials", "images", "actions", "armatures")}
    bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=False, automatic_bone_orientation=False)
    new = {c: [x for x in getattr(bpy.data, c) if x not in before[c]] for c in before}
    arm = next(o for o in new["objects"] if o.type == "ARMATURE")
    return arm, new


# =========================================================================== the rigged, skinned Thomas
rig, base_new = import_fbx(os.path.join(MX, "thomas", "Pistol Idle.fbx"))
rig.name = "ThomasRig"
body = next(o for o in base_new["objects"] if o.type == "MESH")
body.name = "Thomas"
for o in base_new["objects"]:
    if o not in (rig, body):
        bpy.data.objects.remove(o, do_unlink=True)
rig.animation_data_clear()
for a in base_new["actions"]:
    bpy.data.actions.remove(a)
rig.animation_data_create()
bpy.context.view_layer.update()


def bone_w(name):
    return rig.matrix_world @ rig.pose.bones[name].head


# Face +Y (his right on +X), stand 1.86 m tall with the feet on z = 0.
right = bone_w("mixamorig:RightUpLeg") - bone_w("mixamorig:LeftUpLeg")
fwd = Vector((0, 0, 1)).cross(right)
turn = round(math.atan2(fwd.x, fwd.y) / (math.pi / 2)) * (math.pi / 2)  # +Y is angle 0; Mixamo's are square to the axes
rig.matrix_world = Matrix.Rotation(turn, 4, "Z") @ rig.matrix_world
bpy.context.view_layer.update()
zs = [(body.matrix_world @ v.co).z for v in body.data.vertices]
k = HEIGHT / (max(zs) - min(zs))
rig.matrix_world = Matrix.Translation((0, 0, -min(zs) * k)) @ Matrix.Diagonal((k, k, k, 1)) @ rig.matrix_world
bpy.context.view_layer.update()
rx, ry, rz = (bone_w("mixamorig:Head"))
print(f"RIG turned {math.degrees(turn):+.0f} deg, scaled x{k:.3f}; head at ({rx:+.2f}, {ry:+.2f}, {rz:.2f})")

# =========================================================================== the leg joints, put inside his legs
# Mixamo's auto-rigger set his knees and ankles ~15 cm in front of his legs (the long coat misled it: knee at y +0.15,
# ankle +0.09, while his shins are around -0.04). Every clip then swung his shins and trousers about pivots out in
# front of him, which pulled them into a flat slab on a wide step (the sidestep, 2026-12-19), and the knees pushed
# the coat's front out. The joints are moved into the legs here, before anything is bound to them: the ankle to the
# middle of the shin Mixamo skinned, the knee on the line from the hip joint to it (a touch forward, so it bends the
# right way), the ball of the foot under the boot. Only the joints move (each bone keeps its axes), so the clips'
# rotations are read from a straight leg, as Mixamo meant them.
LEG_FIX = {}  # per side, in the rig's own space: knee and ankle as Mixamo had them (k0, a0) and as moved (k1, a1)


def mend_legs():
    mw = rig.matrix_world
    rest = rig.data.pose_position
    rig.data.pose_position = "REST"  # the joints as bound, not as the idle left them
    bpy.context.view_layer.update()
    vs = [body.matrix_world @ v.co for v in body.data.vertices]
    toe_y = max(v.y for v in vs if v.z < 0.08)
    plan = {}
    for side, sx in (("Right", 1), ("Left", -1)):
        hip, knee, foot, toe = (bone_w(f"mixamorig:{side}{n}") for n in ("UpLeg", "Leg", "Foot", "ToeBase"))
        shin = [v for v in vs if 0.12 < v.z < 0.3 and v.x * sx > 0.03]
        cx = (min(v.x for v in shin) + max(v.x for v in shin)) / 2
        cy = (min(v.y for v in shin) + max(v.y for v in shin)) / 2
        ankle = Vector((cx, cy - 0.01, foot.z))
        t = (hip.z - knee.z) / (hip.z - ankle.z)
        new_knee = hip.lerp(ankle, t) + Vector((0, 0.015, 0))
        new_toe = Vector((cx, min(toe.y, toe_y - 0.09), toe.z))
        mwi = mw.inverted()
        LEG_FIX[side] = {"k0": mwi @ knee, "a0": mwi @ foot, "k1": mwi @ new_knee, "a1": mwi @ ankle, "hip": mwi @ hip}
        plan[side] = {"Leg": new_knee - knee, "Foot": ankle - foot, "ToeBase": new_toe - toe, "Toe_End": new_toe - toe}
        print(f"LEGS {side}: knee y {knee.y:+.3f} -> {new_knee.y:+.3f}, ankle y {foot.y:+.3f} -> {ankle.y:+.3f} x {foot.x:+.3f} -> {ankle.x:+.3f}, toe y {toe.y:+.3f} -> {new_toe.y:+.3f}")
    inv = mw.inverted().to_3x3()
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    # Each joint to its own place: a bone moved in edit mode can take its children along, so every bone is set from
    # where it was before any of them moved (head and tail by the same step: its axes stay as they are).
    was = {eb.name: (eb.head.copy(), eb.tail.copy(), eb.roll) for eb in rig.data.edit_bones}
    for eb in rig.data.edit_bones:
        if any(k in eb.name for k in ("Leg", "Foot", "Toe")):
            eb.use_connect = False
    for side, moves in plan.items():
        for n, d in moves.items():
            eb = rig.data.edit_bones.get(f"mixamorig:{side}{n}")
            if eb:
                h, t, roll = was[eb.name]
                eb.head, eb.tail, eb.roll = h + inv @ d, t + inv @ d, roll
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.data.pose_position = rest
    bpy.context.view_layer.update()


mend_legs()


def legs_onto_new_joints(act, label):
    """
    A clip made for Mixamo's joints, played on the moved ones: the feet must land where they did. Frame by frame, where
    the ankle was (the clip's own rotations over the old joints) gives where the new ankle goes (the same foot, turned
    the same way); the knee is solved between the hip and that (two bones, bending the way the old knee did), and the
    foot keeps its turn. Only the three leg bones' rotations are rewritten.
    """
    use(act)
    f0, f1 = (int(round(v)) for v in act.frame_range)
    bones = {s: [rig.pose.bones[f"mixamorig:{s}{n}"] for n in ("UpLeg", "Leg", "Foot")] for s in ("Left", "Right")}
    for trio in bones.values():
        for pb in trio:
            pb.rotation_mode = "QUATERNION"
    last = {}
    worst = 0.0
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        for side, (U, L, F) in bones.items():
            j = LEG_FIX[side]
            Um, Lr, Fr = U.matrix.copy(), L.matrix.to_3x3(), F.matrix.to_3x3()
            H = Um.translation.copy()
            old_k = Um @ (U.bone.matrix_local.inverted() @ j["k0"])
            old_a = old_k + Lr @ (L.bone.matrix_local.to_3x3().inverted() @ (j["a0"] - j["k0"]))
            T = old_a + Fr @ (F.bone.matrix_local.to_3x3().inverted() @ (j["a1"] - j["a0"]))
            l1, l2 = (j["k1"] - j["hip"]).length, (j["a1"] - j["k1"]).length
            d = T - H
            dist = min(max(d.length, abs(l1 - l2) + 1e-3), l1 + l2 - 1e-4)
            worst = max(worst, d.length - dist)
            dn = d.normalized()
            T = H + dn * dist
            pole = old_k - H
            pole -= dn * pole.dot(dn)
            if pole.length < 1e-4:
                pole = Um.to_3x3() @ Vector((0, 0, 1))
                pole -= dn * pole.dot(dn)
            pole.normalize()
            a_ = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
            K = H + dn * a_ + pole * math.sqrt(max(l1 * l1 - a_ * a_, 0.0))
            have = L.matrix.translation - H
            U.matrix = Matrix.Translation(H) @ (have.rotation_difference(K - H).to_matrix() @ Um.to_3x3()).to_4x4()
            bpy.context.view_layer.update()
            K = L.matrix.translation.copy()
            have = Lr @ (L.bone.matrix_local.to_3x3().inverted() @ (j["a1"] - j["k1"]))
            L.matrix = Matrix.Translation(K) @ (have.rotation_difference(T - K).to_matrix() @ Lr).to_4x4()
            bpy.context.view_layer.update()
            F.matrix = Matrix.Translation(F.matrix.translation.copy()) @ Fr.to_4x4()
            bpy.context.view_layer.update()
            for pb in (U, L, F):
                q = pb.rotation_quaternion.copy()
                if pb.name in last and last[pb.name].dot(q) < 0:
                    q.negate()
                    pb.rotation_quaternion = q
                last[pb.name] = q
                pb.keyframe_insert("rotation_quaternion", frame=f)
    for fc in fcurves(act):
        fc.update()
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    print(f"LEGS {label}: {f1 - f0 + 1} frames re-solved (furthest reach short by {worst * 100:.1f} cm)")

# =========================================================================== the shirt-sleeves body (spec 0037)
# A second body on the same skeleton: Thomas without his coat (he wakes in shirt sleeves and puts the coat on). The
# game shows one of "Thomas" / "ThomasShirt" at a time (thomas-model.ts). The mesh is images/hunyuan/thomas4_baked.glb
# (Hunyuan3D-2mv from thomas4_front/back.png, 2.1 paint, thug_painted.py): 1.86 m, feet at 0, facing -Y. It is turned
# to face +Y like the rig, its shins put over the coat body's shins, and given the coat body's skin weights (nearest
# face), with each side's leg and arm bones kept off the other side.
SHIRT_SRC = os.path.join(HERE, "images", "hunyuan", "thomas5s_full.glb")


def shirt_body():
    if not os.path.exists(SHIRT_SRC):
        print(f"SHIRT skipped: no {SHIRT_SRC}")
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SHIRT_SRC)
    new = [o for o in bpy.data.objects if o not in before]
    sh = next(o for o in new if o.type == "MESH")
    for o in new:
        if o is not sh:
            bpy.data.objects.remove(o, do_unlink=True)
    sh.name = "ThomasShirt"
    sh.data.name = "ThomasShirt"
    sh.parent = None
    mat = sh.data.materials[0]
    mat.name = "ThomasShirtBody"
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            n.image.name = "thomas_shirt_albedo"
    for m in sh.data.materials[1:]:  # his head: the coat body's own, set once both are in (below)
        m.name = "ThomasShirtHead"
    rest = rig.data.pose_position
    rig.data.pose_position = "REST"  # the coat body in its bind pose
    bpy.context.view_layer.update()

    def world(o):
        ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        return [ev.matrix_world @ v.co for v in ev.data.vertices]

    coat = world(body)
    # Face +Y like the rig, and the same height.
    sh.matrix_world = Matrix.Rotation(math.pi, 4, "Z") @ sh.matrix_world
    bpy.context.view_layer.update()
    shv = world(sh)
    czs = [v.z for v in coat]
    szs = [v.z for v in shv]
    s = (max(czs) - min(czs)) / (max(szs) - min(szs))

    def shins(vs, z0):  # the middle of the lower legs (below the coat's hem on both bodies), where the bones are
        b = [v for v in vs if z0 + 0.1 < v.z < z0 + 0.45]
        return Vector(((min(v.x for v in b) + max(v.x for v in b)) / 2, (min(v.y for v in b) + max(v.y for v in b)) / 2, 0))

    hc, hs = shins(coat, min(czs)), shins([v * s for v in shv], min(szs) * s)
    off = Vector((hc.x - hs.x, hc.y - hs.y, min(czs) - min(szs) * s))
    sh.matrix_world = Matrix.Translation(off) @ Matrix.Diagonal((s, s, s, 1)) @ sh.matrix_world
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    sh.select_set(True)
    bpy.context.view_layer.objects.active = sh
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print(f"SHIRT scaled x{s:.3f}, moved ({off.x:+.3f}, {off.y:+.3f}, {off.z:+.3f}); {len(sh.data.polygons)} faces")

    # As for the coat body below: his arms hang lower than the body Mixamo bound, so the rig's arms are turned down
    # onto his for the transfer and he is taken back out of that pose at the end.
    def hands(vs):
        x1 = max(v.x for v in vs)
        b = [v for v in vs if v.x > x1 - 0.04]
        return x1, sum(v.z for v in b) / len(b), sum(v.y for v in b) / len(b)

    ha, hb = hands(coat), hands([v.co for v in sh.data.vertices])
    rig.data.pose_position = "POSE"
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    for side, sx in (("Right", 1), ("Left", -1)):
        sh_w = bone_w(f"mixamorig:{side}Arm")
        d0 = Vector((sx * ha[0], ha[2], ha[1])) - sh_w
        d1 = Vector((sx * hb[0], hb[2], hb[1])) - sh_w
        q = d0.rotation_difference(d1).to_matrix().to_4x4()
        pb = rig.pose.bones[f"mixamorig:{side}Arm"]
        turn_w = Matrix.Translation(sh_w) @ q @ Matrix.Translation(-sh_w)
        pb.matrix = rig.matrix_world.inverted() @ turn_w @ rig.matrix_world @ pb.matrix
        bpy.context.view_layer.update()
        print(f"SHIRT {side} arm turned {math.degrees(d0.angle(d1)):.1f} deg onto his")

    # Skin weights from the coat body: nearest face, interpolated, vertex groups by name.
    dt = sh.modifiers.new("weights", "DATA_TRANSFER")
    dt.object = body
    dt.use_object_transform = True
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    dt.layers_vgroup_select_src = "ALL"
    dt.layers_vgroup_select_dst = "NAME"
    with bpy.context.temp_override(object=sh, active_object=sh, selected_objects=[sh]):
        bpy.ops.object.datalayout_transfer(modifier=dt.name)
        bpy.ops.object.modifier_apply(modifier=dt.name)

    # The coat's skirt and sleeves carry both sides' weights where the shirt's legs and arms are apart: take each
    # side's leg bones off the other leg (below the crotch) and each arm's off the other side (outside the chest).
    hips = bone_w(HIPS)
    crotch = bone_w("mixamorig:LeftUpLeg").z - 0.06
    chest = abs(bone_w("mixamorig:RightArm").x - hips.x) * 0.8
    groups = {g.index: g.name for g in sh.vertex_groups}
    cleaned = 0
    for v in sh.data.vertices:
        dx = v.co.x - hips.x
        if abs(dx) < 0.02:
            continue
        other = "Left" if dx > 0 else "Right"  # his right is +X
        drop = []
        for g in v.groups:
            n = groups[g.group]
            if not n.startswith("mixamorig:" + other) or g.weight == 0:
                continue
            leg = any(p in n for p in ("UpLeg", "Leg", "Foot", "ToeBase"))
            if (leg and v.co.z < crotch) or (not leg and abs(dx) > chest):
                drop.append(g.group)
        for gi in drop:
            sh.vertex_groups[gi].remove([v.index])
            cleaned += 1
    # The thighs sit under the coat's skirt, whose weights (hips, both legs, the hem) step the trousers at the hem
    # line and hang an apron between the legs when he sits. From the crotch to the knee, weight them to the leg bones
    # instead: each thigh to its own UpLeg, easing into Hips at the top and into the knee (Leg) at the bottom, half and
    # half on the inside seam; blended back into the transferred weights above the hip joint and below the knee.
    def grp(n):
        return sh.vertex_groups.get(n) or sh.vertex_groups.new(name=n)

    joints = {s: (bone_w(f"mixamorig:{s}UpLeg"), bone_w(f"mixamorig:{s}Leg")) for s in ("Left", "Right")}
    hip_z = (joints["Left"][0].z + joints["Right"][0].z) / 2
    knee_z = (joints["Left"][1].z + joints["Right"][1].z) / 2

    def ramp(x, a, b):
        t = min(1.0, max(0.0, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)

    thighs = 0
    for v in sh.data.vertices:
        z, dx = v.co.z, v.co.x - hips.x
        if z > hip_z + 0.02 or z < knee_z - 0.2 or abs(dx) > 0.3:
            continue
        own = ramp(z, hip_z + 0.02, hip_z - 0.1) * ramp(z, knee_z - 0.2, knee_z - 0.1)  # 1 on the thigh and knee
        if own <= 0:
            continue
        side = 0.5 + 0.5 * ramp(abs(dx), 0.0, 0.04)
        near, far = ("Right", "Left") if dx > 0 else ("Left", "Right")
        top = ramp(z, hip_z - 0.14, hip_z)  # into the hips
        knee = ramp(z, knee_z + 0.16, knee_z - 0.1)  # into the knee: wide, as Mixamo's knee pivot sits ~15 cm in front of the shin
        w = {f"mixamorig:{near}UpLeg": side, f"mixamorig:{far}UpLeg": 1 - side}
        w = {n: x * (1 - top) * (1 - knee) for n, x in w.items()}
        w[HIPS] = top
        w[f"mixamorig:{near}Leg"] = knee * side
        w[f"mixamorig:{far}Leg"] = knee * (1 - side)
        old = {groups[g.group]: g.weight for g in v.groups}
        tot = sum(old.values()) or 1.0
        for n in set(old) | set(w):
            x = (1 - own) * old.get(n, 0.0) / tot + own * w.get(n, 0.0)
            if x > 1e-4:
                grp(n).add([v.index], x, "REPLACE")
            elif n in old:
                grp(n).remove([v.index])
        thighs += 1
    print(f"SHIRT thighs reweighted: {thighs} vertices (hip joint z {hip_z:.2f}, knee z {knee_z:.2f})")
    with bpy.context.temp_override(object=sh, active_object=sh, selected_objects=[sh]):
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        bpy.ops.object.vertex_group_limit_total(limit=4)
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    print(f"SHIRT weights from the coat body; {cleaned} other-side weights dropped")
    groups = {g.index: g.name for g in sh.vertex_groups}
    mw, mwi = rig.matrix_world, rig.matrix_world.inverted()
    skin = {pb.name: mw @ pb.matrix @ rig.data.bones[pb.name].matrix_local.inverted() @ mwi for pb in rig.pose.bones}
    for v in sh.data.vertices:
        m = Matrix.Diagonal((0, 0, 0, 0))
        tot = 0.0
        for g in v.groups:
            if g.weight > 0 and groups.get(g.group) in skin:
                m = m + skin[groups[g.group]] * g.weight
                tot += g.weight
        if tot > 0:
            v.co = (m * (1 / tot)).inverted() @ v.co
    sh.data.update()
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()

    sh.parent = rig
    sh.matrix_parent_inverse = rig.matrix_world.inverted()
    am = sh.modifiers.new("Armature", "ARMATURE")
    am.object = rig
    rig.data.pose_position = rest
    bpy.context.view_layer.update()
    return sh


shirt = shirt_body()

# =========================================================================== the new coat body (2026-12-18)
# Thomas as redesigned from the canon art (thomas5: images/thomas5/sheet_a.png, his head built on its own and set on,
# thomas_head_graft.py -> images/hunyuan/thomas5_full.glb). It takes the place of the body Mixamo skinned: turned and
# scaled onto it, its shins over the old shins, the old body's skin weights (nearest face), each side's arm and leg
# bones kept off the other side. The skeleton and every clip stay as they are.
COAT_SRC = os.path.join(HERE, "images", "hunyuan", "thomas5_full.glb")


def coat_body(old):
    if not os.path.exists(COAT_SRC):
        print(f"COAT kept: no {COAT_SRC}")
        return old
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=COAT_SRC)
    new = [o for o in bpy.data.objects if o not in before]
    nb = next(o for o in new if o.type == "MESH")
    for o in new:
        if o is not nb:
            bpy.data.objects.remove(o, do_unlink=True)
    nb.parent = None
    for mat in nb.data.materials:
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                n.image.name = mat.name.lower() + "_albedo"
    rest = rig.data.pose_position
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()

    def world(o):
        ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        return [ev.matrix_world @ v.co for v in ev.data.vertices]

    def shins(vs, z0):
        b = [v for v in vs if z0 + 0.1 < v.z < z0 + 0.45]
        return Vector(((min(v.x for v in b) + max(v.x for v in b)) / 2, (min(v.y for v in b) + max(v.y for v in b)) / 2, 0))

    def hands(vs):  # where the arms end: the outermost 4 cm on his +X side
        x1 = max(v.x for v in vs)
        b = [v for v in vs if v.x > x1 - 0.04]
        return x1, sum(v.z for v in b) / len(b), sum(v.y for v in b) / len(b)

    ov = world(old)
    nb.matrix_world = Matrix.Rotation(math.pi, 4, "Z") @ nb.matrix_world
    bpy.context.view_layer.update()
    nv = world(nb)
    ozs, nzs = [v.z for v in ov], [v.z for v in nv]
    s = (max(ozs) - min(ozs)) / (max(nzs) - min(nzs))
    ho, hn = shins(ov, min(ozs)), shins([v * s for v in nv], min(nzs) * s)
    off = Vector((ho.x - hn.x, ho.y - hn.y, min(ozs) - min(nzs) * s))
    nb.matrix_world = Matrix.Translation(off) @ Matrix.Diagonal((s, s, s, 1)) @ nb.matrix_world
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    nb.select_set(True)
    bpy.context.view_layer.objects.active = nb
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    a, b = hands(ov), hands([v.co for v in nb.data.vertices])
    print(f"COAT scaled x{s:.3f}, moved ({off.x:+.3f}, {off.y:+.3f}, {off.z:+.3f}); {len(nb.data.polygons)} faces")
    print(f"COAT hands: old x {a[0]:.3f} z {a[1]:.3f} y {a[2]:+.3f}; new x {b[0]:.3f} z {b[1]:.3f} y {b[2]:+.3f}")

    # His arms hang lower than the body Mixamo bound (its A-pose is wider). The rig's arms are turned down onto his
    # for the transfer, and he is then taken back out of that pose (inverse skinning), so he is bound in the rig's
    # own rest pose like the body he replaces.
    rig.data.pose_position = "POSE"
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    for side, sx in (("Right", 1), ("Left", -1)):
        sh_w = bone_w(f"mixamorig:{side}Arm")
        d0 = Vector((sx * a[0], a[2], a[1])) - sh_w
        d1 = Vector((sx * b[0], b[2], b[1])) - sh_w
        q = d0.rotation_difference(d1).to_matrix().to_4x4()
        pb = rig.pose.bones[f"mixamorig:{side}Arm"]
        turn_w = Matrix.Translation(sh_w) @ q @ Matrix.Translation(-sh_w)
        pb.matrix = rig.matrix_world.inverted() @ turn_w @ rig.matrix_world @ pb.matrix
        bpy.context.view_layer.update()
        print(f"COAT {side} arm turned {math.degrees(d0.angle(d1)):.1f} deg onto his")

    dt = nb.modifiers.new("weights", "DATA_TRANSFER")
    dt.object = old
    dt.use_object_transform = True
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    dt.layers_vgroup_select_src = "ALL"
    dt.layers_vgroup_select_dst = "NAME"
    with bpy.context.temp_override(object=nb, active_object=nb, selected_objects=[nb]):
        bpy.ops.object.datalayout_transfer(modifier=dt.name)
        bpy.ops.object.modifier_apply(modifier=dt.name)

    hips = bone_w(HIPS)
    chest = abs(bone_w("mixamorig:RightArm").x - hips.x) * 0.8
    feet = bone_w("mixamorig:LeftLeg").z  # below the knees the legs are apart, under the hem
    groups = {g.index: g.name for g in nb.vertex_groups}
    cleaned = 0
    for v in nb.data.vertices:
        dx = v.co.x - hips.x
        if abs(dx) < 0.02:
            continue
        other = "Left" if dx > 0 else "Right"  # his right is +X
        for g in list(v.groups):
            n = groups[g.group]
            if not n.startswith("mixamorig:" + other) or g.weight == 0:
                continue
            leg = any(p in n for p in ("UpLeg", "Leg", "Foot", "ToeBase"))
            if (leg and v.co.z < feet) or (not leg and abs(dx) > chest):
                nb.vertex_groups[g.group].remove([v.index])
                cleaned += 1
    with bpy.context.temp_override(object=nb, active_object=nb, selected_objects=[nb]):
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        bpy.ops.object.vertex_group_limit_total(limit=4)
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    print(f"COAT weights from Mixamo's body; {cleaned} other-side weights dropped")
    mw, mwi = rig.matrix_world, rig.matrix_world.inverted()
    skin = {pb.name: mw @ pb.matrix @ rig.data.bones[pb.name].matrix_local.inverted() @ mwi for pb in rig.pose.bones}
    moved = 0
    for v in nb.data.vertices:
        m = Matrix.Diagonal((0, 0, 0, 0))
        tot = 0.0
        for g in v.groups:
            if g.weight > 0 and groups.get(g.group) in skin:
                m = m + skin[groups[g.group]] * g.weight
                tot += g.weight
        if tot > 0:
            p = (m * (1 / tot)).inverted() @ v.co
            moved = max(moved, (p - v.co).length)
            v.co = p
    nb.data.update()
    print(f"COAT taken out of the transfer pose (furthest vertex moved {moved:.2f} m)")
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    nb.parent = rig
    nb.matrix_parent_inverse = rig.matrix_world.inverted()
    am = nb.modifiers.new("Armature", "ARMATURE")
    am.object = rig
    rig.data.pose_position = rest
    bpy.data.objects.remove(old, do_unlink=True)
    nb.name = "Thomas"
    nb.data.name = "Thomas"
    bpy.context.view_layer.update()
    return nb


body = coat_body(body)
# One head for both bodies: the shirt body's head is the same mesh, so it takes the coat body's material and texture.
_head = next((m for m in body.data.materials if m.name.startswith("ThomasHead")), None)
if shirt and _head:
    for i, m in enumerate(shirt.data.materials):
        if m.name.startswith("ThomasShirtHead"):
            shirt.data.materials[i] = _head
            bpy.data.materials.remove(m)

# The hips' location channel that is (mostly) world up.
hb = rig.data.bones[HIPS]
basis = rig.matrix_world.to_3x3() @ hb.matrix_local.to_3x3()
UP = max(range(3), key=lambda i: abs(basis.col[i].normalized().z))


# =========================================================================== clips
def use(act):
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot") and act.slots:
        rig.animation_data.action_slot = act.slots[0]


def hips_fc(act):
    return {fc.array_index: fc for fc in fcurves(act) if fc.data_path == f'pose.bones["{HIPS}"].location'}


def crop(act, a, b):
    """Keeps frames a..b, moved to start at 0."""
    for fc in fcurves(act):
        for kp in reversed(list(fc.keyframe_points)):
            if kp.co.x < a - 0.01 or kp.co.x > b + 0.01:
                fc.keyframe_points.remove(kp)
        for kp in fc.keyframe_points:
            kp.co.x -= a
            kp.handle_left.x -= a
            kp.handle_right.x -= a
        fc.update()


def detrend(act, channels):
    """Takes the straight-line drift (start to end) out of the hips' location channels: in place, and loops close."""
    f0, f1 = act.frame_range
    for i, fc in hips_fc(act).items():
        if i not in channels or len(fc.keyframe_points) < 2:
            continue
        v0, v1 = fc.evaluate(f0), fc.evaluate(f1)
        for kp in fc.keyframe_points:
            d = (v1 - v0) * (kp.co.x - f0) / max(f1 - f0, 1e-6)
            kp.co.y -= d
            kp.handle_left.y -= d
            kp.handle_right.y -= d
        fc.update()


def linear(act):
    for fc in fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"


# =========================================================================== retargeting (other Mixamo uploads)
# Some files come from a different upload of Thomas to Mixamo (a T-pose rest, other bone lengths): their actions are
# local rotations from THAT rest, so copied as they are the arms go wrong. Those are found by comparing the rests and
# retargeted: each bone is turned to point where the source's points in the world (keeping our rig's own roll about
# it), frame by frame, and the hips move as the source's do, scaled by the legs' length ratio. Files from the base
# upload are copied as before.
RETARGET_DEG = 2.0  # a rest direction off by more than this, on any bone, means another upload


def rest_mismatch(arm):
    worst, bone = 0.0, ""
    for b in rig.data.bones:
        sb = arm.data.bones.get(b.name)
        if not sb:
            continue
        a = b.matrix_local.to_3x3().col[1].normalized()
        s = sb.matrix_local.to_3x3().col[1].normalized()
        d = math.degrees(a.angle(s, 0.0))
        if d > worst:
            worst, bone = d, b.name
    return worst, bone


def topo(bones):
    out = []

    def walk(b):
        out.append(b)
        for c in b.children:
            walk(c)

    for b in bones:
        if b.parent is None:
            walk(b)
    return out


def wquat(m):
    return m.to_3x3().normalized().to_quaternion()


def retarget(arm, src_act, label):
    """A new action on our rig that follows `arm` (playing src_act) in world space."""
    arm.animation_data.action = src_act
    if hasattr(arm.animation_data, "action_slot") and src_act.slots:
        arm.animation_data.action_slot = src_act.slots[0]

    def rest_w(o, n):
        return o.matrix_world @ o.data.bones[n].head_local

    # Face +Y like the rig (the same rule as the rig's).
    r_ = rest_w(arm, "mixamorig:RightUpLeg") - rest_w(arm, "mixamorig:LeftUpLeg")
    f_ = Vector((0, 0, 1)).cross(r_)
    t_ = round(math.atan2(f_.x, f_.y) / (math.pi / 2)) * (math.pi / 2)
    arm.matrix_world = Matrix.Rotation(t_, 4, "Z") @ arm.matrix_world
    bpy.context.view_layer.update()

    def leg(o):
        return (rest_w(o, "mixamorig:LeftUpLeg") - rest_w(o, "mixamorig:LeftLeg")).length + (
            rest_w(o, "mixamorig:LeftLeg") - rest_w(o, "mixamorig:LeftFoot")).length

    ratio = leg(rig) / leg(arm)
    q_rig = wquat(rig.matrix_world)
    order = topo(rig.data.bones)
    q_rest = {b.name: b.matrix_local.to_3x3().normalized().to_quaternion() for b in order}
    off = {}
    for b in order:
        sb = arm.data.bones.get(b.name)
        if not sb:
            continue
        qt = wquat(rig.matrix_world @ b.matrix_local)
        qs = wquat(arm.matrix_world @ sb.matrix_local)
        align = (qt @ Vector((0, 1, 0))).rotation_difference(qs @ Vector((0, 1, 0)))
        off[b.name] = qs.inverted() @ align @ qt
    hips_t0 = rest_w(rig, HIPS)
    hips_s0 = rest_w(arm, HIPS)
    hb_ = rig.data.bones[HIPS]

    act = bpy.data.actions.new(label)
    act.use_fake_user = True
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
    use(act)
    f0, f1 = (int(round(v)) for v in src_act.frame_range)
    # The limbs for the IK pass below: (upper, lower, end, end placed from the hips), their lengths, the arms' ratio.
    IK_CHAINS = []
    for s_ in ("Left", "Right"):
        IK_CHAINS.append((f"mixamorig:{s_}Arm", f"mixamorig:{s_}ForeArm", f"mixamorig:{s_}Hand", False))
        IK_CHAINS.append((f"mixamorig:{s_}UpLeg", f"mixamorig:{s_}Leg", f"mixamorig:{s_}Foot", True))
    ik_len, ik_ratio = {}, {}
    for top, mid, end, _ in IK_CHAINS:
        ik_len[top] = (rest_w(rig, mid) - rest_w(rig, top)).length
        ik_len[mid] = (rest_w(rig, end) - rest_w(rig, mid)).length
        ik_ratio[end] = (ik_len[top] + ik_len[mid]) / ((rest_w(arm, mid) - rest_w(arm, top)).length + (rest_w(arm, end) - rest_w(arm, mid)).length)
    prev = {}
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        arm_q = {}  # armature-space rotation of each of our bones this frame
        for b in order:
            n = b.name
            sp = arm.pose.bones.get(n)
            if sp is not None and n in off:
                a = q_rig.inverted() @ (wquat(arm.matrix_world @ sp.matrix) @ off[n])
            elif b.parent is not None:
                a = arm_q[b.parent.name] @ (q_rest[b.parent.name].inverted() @ q_rest[n])
            else:
                a = q_rest[n]
            arm_q[n] = a
            pb = rig.pose.bones[n]
            if b.parent is None:
                p_w = hips_t0 + (arm.matrix_world @ arm.pose.bones[n].head - hips_s0) * ratio if n == HIPS else rig.matrix_world @ b.head_local
                p_a = rig.matrix_world.inverted() @ p_w
                basis = b.matrix_local.inverted() @ (Matrix.Translation(p_a) @ a.to_matrix().to_4x4())
                q = basis.to_quaternion()
                pb.location = basis.translation
                pb.keyframe_insert("location", frame=f)
            else:
                ql = q_rest[b.parent.name].inverted() @ q_rest[n]
                q = ql.inverted() @ arm_q[b.parent.name].inverted() @ a
            if n in prev:
                q.make_compatible(prev[n])
            prev[n] = q.copy()
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=f)
        # The limbs are not in the same proportions (the other upload's elbows and knees sit elsewhere), so with the
        # directions alone the hands and feet land off. Each limb is bent (two-bone IK, in the source's own bend plane)
        # so its end is where the source's is: a hand from its shoulder, scaled by the arms' length ratio (both hands on
        # the rifle); a foot where the hips' mapping puts it (planted as the hips move). The hand and foot keep the
        # source's orientation.
        bpy.context.view_layer.update()
        for top, mid, end, from_hips in IK_CHAINS:
            s_top = arm.matrix_world @ arm.pose.bones[top].head
            s_mid = arm.matrix_world @ arm.pose.bones[mid].head
            s_end = arm.matrix_world @ arm.pose.bones[end].head
            o = bone_w(top)
            goal = hips_t0 + (s_end - hips_s0) * ratio if from_hips else o + (s_end - s_top) * ik_ratio[end]
            l1, l2 = ik_len[top], ik_len[mid]
            v = goal - o
            d = min(max(v.length, abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4)
            u = v.normalized()
            bend = (s_mid - s_top) - (s_end - s_top).normalized() * (s_mid - s_top).dot((s_end - s_top).normalized())
            if bend.length < 1e-6:
                continue
            bend.normalize()
            a_ = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
            elbow = o + u * a_ + bend * math.sqrt(max(l1 * l1 - a_ * a_, 0.0))
            tip = o + u * d
            for n, want in ((top, elbow - o), (mid, tip - elbow)):
                wq = q_rig @ arm_q[n]
                have = wq @ Vector((0, 1, 0))
                arm_q[n] = q_rig.inverted() @ (have.rotation_difference(want.normalized()) @ wq)
            for n in (top, mid, end):
                b = rig.data.bones[n]
                ql = q_rest[b.parent.name].inverted() @ q_rest[n]
                q = ql.inverted() @ arm_q[b.parent.name].inverted() @ arm_q[n]
                q.make_compatible(prev[n])
                prev[n] = q.copy()
                pb = rig.pose.bones[n]
                pb.rotation_quaternion = q
                pb.keyframe_insert("rotation_quaternion", frame=f)
            bpy.context.view_layer.update()

    # How close it came, frame by frame: each joint against the source's, from the hips (the source scaled by the legs'
    # ratio), and from the joint its limb hangs from (scaled by that limb's own length ratio: the two uploads' arms and
    # spines are not in proportion); and the bone directions.
    def chain_len(o, names):
        return sum((rest_w(o, names[i]) - rest_w(o, names[i + 1])).length for i in range(len(names) - 1))

    limbs = {}
    for s_ in ("Left", "Right"):
        limbs[f"mixamorig:{s_}Hand"] = [f"mixamorig:{s_}Arm", f"mixamorig:{s_}ForeArm", f"mixamorig:{s_}Hand"]
        limbs[f"mixamorig:{s_}Foot"] = [f"mixamorig:{s_}UpLeg", f"mixamorig:{s_}Leg", f"mixamorig:{s_}Foot"]
    limbs["mixamorig:Head"] = [HIPS, "mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2", "mixamorig:Neck", "mixamorig:Head"]
    lr = {j: chain_len(rig, c) / chain_len(arm, c) for j, c in limbs.items()}
    bent = {n for c in IK_CHAINS for n in c[:2]}  # the IK pass turns these off the source's directions on purpose
    dirs = [b.name for b in order if b.name in off and arm.pose.bones.get(b.name) is not None and b.name not in bent]
    errs = {j: [] for j in limbs}
    lerr = {j: [] for j in limbs}
    angs = []
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        hs = arm.matrix_world @ arm.pose.bones[HIPS].head
        ht = bone_w(HIPS)
        for j, c in limbs.items():
            pj = arm.matrix_world @ arm.pose.bones[j].head
            errs[j].append(((bone_w(j) - ht) - (pj - hs) * ratio).length)
            ps = arm.matrix_world @ arm.pose.bones[c[0]].head
            lerr[j].append(((bone_w(j) - bone_w(c[0])) - (pj - ps) * lr[j]).length)
        for j in dirs:
            ys = wquat(arm.matrix_world @ arm.pose.bones[j].matrix) @ Vector((0, 1, 0))
            yt = wquat(rig.matrix_world @ rig.pose.bones[j].matrix) @ Vector((0, 1, 0))
            angs.append(math.degrees(ys.angle(yt, 0.0)))
    short = lambda j: j.split(":")[-1]
    print(f"RETARGET {label}: {f1 - f0} frames, legs x{ratio:.3f}, {len(dirs)} other bones max {max(angs):.3f} deg off")
    for j in limbs:
        print(f"    {short(j):10s} from hips mean {100 * sum(errs[j]) / len(errs[j]):5.1f} max {100 * max(errs[j]):5.1f} cm"
              f" | from {short(limbs[j][0]):9s} (x{lr[j]:.3f}) mean {100 * sum(lerr[j]) / len(lerr[j]):4.2f} max {100 * max(lerr[j]):4.2f} cm")
    rig.animation_data.action = None
    return act


loaded = {}  # file -> its imported action (copied per clip)
STRIDE = {}
CLIP_ACTS = []
for name, fn, kind in CLIPS:
    path = os.path.join(MX, fn + ".fbx")
    if not os.path.exists(path):
        print("MISSING", fn)
        continue
    if fn not in loaded:
        arm, new = import_fbx(path)
        src = arm.animation_data.action
        src.use_fake_user = True
        worst, wb = rest_mismatch(arm)
        if worst > RETARGET_DEG:
            print(f"REST {fn}: {wb} off by {worst:.1f} deg: another upload, retargeted")
            src = retarget(arm, src, fn.split("/")[-1])
        for o in new["objects"]:
            bpy.data.objects.remove(o, do_unlink=True)
        for c in ("meshes", "materials", "images", "armatures"):
            for x in new[c]:
                if x.users == 0:
                    getattr(bpy.data, c).remove(x)
        legs_onto_new_joints(src, fn)
        loaded[fn] = src
    act = loaded[fn].copy()
    act.name = name
    linear(act)
    use(act)
    f0, f1 = (int(round(v)) for v in act.frame_range)

    def at(bone, f):
        scene.frame_set(f)
        return bone_w(bone)

    if kind.startswith("still"):
        arg = kind.split(":")[1]
        if arg == "arms":  # the walk's passing frame (feet together, arms hanging), legs and body from standing
            f = min(range(f0, f1 + 1), key=lambda f: (at("mixamorig:LeftFoot", f) - at("mixamorig:RightFoot", f)).length)
        else:
            f = f0 + int(arg)
        crop(act, f, f + 1)
        for fc in fcurves(act):
            if len(fc.keyframe_points) == 2:
                fc.keyframe_points[1].co.y = fc.keyframe_points[0].co.y
            fc.update()
        if arg == "arms":
            stand = {(fc.data_path, fc.array_index): fc for fc in fcurves(loaded["thomas/Pistol Idle"])}
            for fc in fcurves(act):
                if any(k in fc.data_path for k in ("Shoulder", "Arm", "Hand", "Neck", "Head")):
                    continue
                src = stand.get((fc.data_path, fc.array_index))
                if src:
                    for kp in fc.keyframe_points:
                        kp.co.y = src.evaluate(src.keyframe_points[0].co.x)
                    fc.update()
        for i, fc in hips_fc(act).items():
            if i != UP:  # stand where the root is
                for kp in fc.keyframe_points:
                    kp.co.y = 0.0
                fc.update()
    elif kind == "air":
        low = min(min(at("mixamorig:LeftToeBase", f).z, at("mixamorig:RightToeBase", f).z) for f in range(f0, f1 + 1))
        up = [f for f in range(f0, f1 + 1)
              if min(at("mixamorig:LeftToeBase", f).z, at("mixamorig:RightToeBase", f).z) > low + 0.08]
        stand = hips_fc(act)[UP].evaluate(f0)
        a, b = (max(f0, up[0] - 1), min(f1, up[-1] + 1)) if up else (f0, f1)
        crop(act, a, b)
        detrend(act, {0, 1, 2} - {UP})
        fc = hips_fc(act)[UP]
        for kp in fc.keyframe_points:  # the game lifts him: the hips keep their standing height
            kp.co.y = stand
        fc.update()
        print(f"CLIP {name}: air frames {a}-{b} of {f0}-{f1}")
    elif kind.startswith("once"):
        parts = kind.split(":")
        if len(parts) > 1:
            a, b = (int(v) for v in parts[1].split("-"))
            crop(act, f0 + a, f0 + b)
        if len(parts) > 2:
            speed = float(parts[2])
            for fc in fcurves(act):
                for kp in fc.keyframe_points:
                    kp.co.x /= speed
                    kp.handle_left.x /= speed
                    kp.handle_right.x /= speed
                fc.update()
        g0, g1 = (int(round(v)) for v in act.frame_range)
        h0, h1 = at(HIPS, g0), at(HIPS, g1)
        feet0 = (at("mixamorig:LeftFoot", g0) + at("mixamorig:RightFoot", g0)) / 2
        feet1 = (at("mixamorig:LeftFoot", g1) + at("mixamorig:RightFoot", g1)) / 2
        d = h0 - h1
        print(f"ONCE {name}: {g1 - g0} frames ({(g1 - g0) / scene.render.fps:.2f} s); hips start {h0.x:+.2f} {h0.y:+.2f} {h0.z:.2f},"
              f" end {h1.x:+.2f} {h1.y:+.2f} {h1.z:.2f} (start - end {d.x:+.2f} {d.y:+.2f} {d.z:+.2f}); feet start"
              f" {feet0.x:+.2f} {feet0.y:+.2f} {feet0.z:.2f}, end {feet1.x:+.2f} {feet1.y:+.2f} {feet1.z:.2f}")
    else:
        travel = at(HIPS, f1) - at(HIPS, f0)
        if kind == "climb":
            travel.x = travel.y = 0
        else:
            travel.z = 0
        detrend(act, {0, 1, 2})
        if kind == "reverse":
            for fc in fcurves(act):
                for kp in fc.keyframe_points:
                    kp.co.x = f0 + f1 - kp.co.x
                    kp.handle_left.x, kp.handle_right.x = f0 + f1 - kp.handle_right.x, f0 + f1 - kp.handle_left.x
                fc.update()
        if kind == "climb":
            # Mixamo hangs the climber off to one side and up a rung: hips over the root, lowest foot on z = 0
            # (the game's height is his feet's); and how far ahead his hands reach (the game stands him that far off).
            for i, fc in hips_fc(act).items():
                if i != UP:
                    for kp in fc.keyframe_points:
                        kp.co.y = kp.handle_left.y = kp.handle_right.y = 0.0
                    fc.update()
            frames = range(f0, f1 + 1)
            low = min(min(at("mixamorig:LeftToeBase", f).z, at("mixamorig:RightToeBase", f).z) for f in frames)
            fc = hips_fc(act)[UP]
            dz = low / basis.col[UP].z
            for kp in fc.keyframe_points:
                kp.co.y -= dz
                kp.handle_left.y -= dz
                kp.handle_right.y -= dz
            fc.update()
            hands = [(at("mixamorig:LeftHand", f) + at("mixamorig:RightHand", f)) / 2 for f in frames]
            reach = sum(h.y for h in hands) / len(hands)
            side = sum(h.x for h in hands) / len(hands)
            print(f"CLIMB feet were {low:.2f} m up; hands {reach:.2f} m ahead, {side:.2f} m to the side")
        if travel.length > 0.05:
            STRIDE[name] = travel.length
        print(f"CLIP {name}: {fn} {f1 - f0} frames, travels {travel.length:.2f} m")
    CLIP_ACTS.append((name, act))

# =========================================================================== the dive, from the old rig
# Mixamo has no shootdodge: the hand-keyed dive of the previous rig (its last build, backup_before_mixamo/) is copied
# over by pointing each Mixamo bone where the old skeleton's matching segment points, frame by frame.
LEGACY = os.path.join(HERE, "images", "hunyuan", "backup_before_mixamo", "thomas_rigged.glb")
# Mixamo bone: (old joint it starts at, old joint it points to), as (bone, "head" | "tail").
SEGMENTS = {
    "Hips": (("hips", "head"), ("spine", "head")),
    "Spine": (("spine", "head"), ("chest", "head")),
    "Spine1": (("chest", "head"), ("neck", "head")),
    "Spine2": (("chest", "head"), ("neck", "head")),
    "Neck": (("neck", "head"), ("head", "head")),
    "Head": (("head", "head"), ("head", "tail")),
}
for side in ("Left", "Right"):
    s_ = side[0]
    SEGMENTS.update({
        f"{side}Shoulder": ((f"shoulder_{s_}", "head"), (f"upperarm_{s_}", "head")),
        f"{side}Arm": ((f"upperarm_{s_}", "head"), (f"forearm_{s_}", "head")),
        f"{side}ForeArm": ((f"forearm_{s_}", "head"), (f"hand_{s_}", "head")),
        f"{side}Hand": ((f"hand_{s_}", "head"), (f"hand_{s_}", "tail")),
        f"{side}UpLeg": ((f"thigh_{s_}", "head"), (f"shin_{s_}", "head")),
        f"{side}Leg": ((f"shin_{s_}", "head"), (f"foot_{s_}", "head")),
        f"{side}Foot": ((f"foot_{s_}", "head"), (f"foot_{s_}", "tail")),
    })
# Bones also turned about their length to match: (old joints across them, left to right).
ACROSS = {"Hips": (("thigh_L", "head"), ("thigh_R", "head")), "Spine2": (("upperarm_L", "head"), ("upperarm_R", "head"))}


def legacy_clip(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=LEGACY)
    new = [o for o in bpy.data.objects if o not in before]
    old = next(o for o in new if o.type == "ARMATURE")
    src = next(a for a in bpy.data.actions if a.name.startswith(name) and a not in [x for _, x in CLIP_ACTS])
    old.animation_data.action = src
    if hasattr(old.animation_data, "action_slot") and src.slots:
        old.animation_data.action_slot = src.slots[0]
    for o in new:
        if o is not old:
            o.hide_set(True)
    f0, f1 = (int(round(v)) for v in src.frame_range)

    def joint(j, at):
        pb = old.pose.bones[j[0]]
        return old.matrix_world @ (pb.head if j[1] == "head" else pb.tail)

    rig.animation_data.action = None
    order = [b for b in rig.pose.bones if b.name.split(":")[-1] in SEGMENTS]  # parents come first
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    # At rest: each bone's local axis that points to the character's right (for ACROSS).
    rest_right = {}
    for pb in order:
        n = pb.name.split(":")[-1]
        if n in ACROSS:
            rest_right[n] = (rig.matrix_world @ pb.matrix).to_quaternion().inverted() @ Vector((1, 0, 0))
    scene.frame_set(f0)
    old_hips0 = joint(("hips", "head"), 0)
    hips_lift = bone_w(HIPS).z - old_hips0.z  # the two rigs' hips heights differ a little
    act = bpy.data.actions.new(name)
    use(act)
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        for pb in rig.pose.bones:
            pb.matrix_basis = Matrix()
        bpy.context.view_layer.update()
        for pb in order:
            n = pb.name.split(":")[-1]
            a_, b_ = SEGMENTS[n]
            want = (joint(b_, f) - joint(a_, f)).normalized()
            loc, rot, sca = (rig.matrix_world @ pb.matrix).decompose()
            have = rot @ Vector((0, 1, 0))
            new_rot = have.rotation_difference(want) @ rot
            if n in ACROSS:
                r_want = joint(ACROSS[n][1], f) - joint(ACROSS[n][0], f)
                r_want = (r_want - want * r_want.dot(want)).normalized()
                r_have = new_rot @ rest_right[n]
                r_have = (r_have - want * r_have.dot(want)).normalized()
                new_rot = r_have.rotation_difference(r_want) @ new_rot
            if n == "Hips":
                o = joint(("hips", "head"), f)
                loc = Vector((o.x - old_hips0.x, o.y - old_hips0.y, o.z + hips_lift))
            mw = Matrix.Translation(loc) @ new_rot.to_matrix().to_4x4() @ Matrix.Diagonal(sca.to_4d())
            pb.matrix = rig.matrix_world.inverted() @ mw
            bpy.context.view_layer.update()
        for pb in order:
            pb.keyframe_insert("rotation_quaternion", frame=f - f0)
        rig.pose.bones[HIPS].keyframe_insert("location", frame=f - f0)
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    linear(act)
    print(f"CLIP {name}: from the old rig, {f1 - f0} frames")
    return act


if os.path.exists(LEGACY):
    CLIP_ACTS.append(("dive", legacy_clip("dive")))

# =========================================================================== shootdodges back, left and right
# Max Payne style (spec 0031): he still faces where he aims, and flies backwards on his back, or sideways on his side.
# Made from the forward dive: where it pitches him forward by an angle, these tip him back (or sideways) by the same
# angle instead (turning the whole body about the hips), and the arms are bent by IK to reach straight ahead (+Y) while
# he is tipped over.
FLAT_FROM = 45  # the forward dive's pitch (deg) at which the others are already level


def directional_dive(name, base, axis, sign):
    act = base.copy()
    act.name = name
    use(act)
    f0, f1 = (int(round(v)) for v in act.frame_range)
    hips = rig.pose.bones[HIPS]
    tilt = {}
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        d = bone_w("mixamorig:Spine2") - bone_w(HIPS)
        th = math.atan2(d.y, d.z)  # how far the forward dive has pitched him (0 upright, ~90 deg flat)
        tilt[f] = th
        # Undo the forward pitch, then tip him the other way.
        # ... and further than the forward dive pitches him: flat out (level with the ground) from early in the flight
        # (the user's call, 2026-12-19: on his side or his back he flew half upright).
        k = max(0.0, min(1.0, th / math.radians(FLAT_FROM)))
        over = math.radians(90) * k * k * (3 - 2 * k)
        R = Matrix.Rotation(sign * max(th, over), 4, axis) @ Matrix.Rotation(th, 4, "X")
        mw = rig.matrix_world @ hips.matrix
        p = mw.translation.copy()
        mw = Matrix.Translation(p) @ R @ Matrix.Translation(-p) @ mw
        hips.matrix = rig.matrix_world.inverted() @ mw
        bpy.context.view_layer.update()
        hips.keyframe_insert("rotation_quaternion", frame=f)
        hips.keyframe_insert("location", frame=f)

    def tipped(f):  # 0 standing .. 1 tipped well over
        return max(0.0, min(1.0, (tilt[f] - math.radians(20)) / math.radians(40)))

    if axis == "X":
        # On his back: curled forward a little (the forward dive arches the back, which here would bend him backwards),
        # chin down, so he looks ahead over his feet (where he aims), not back at the sky behind him.
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            for bone, deg in (("mixamorig:Spine", 6), ("mixamorig:Spine1", 6), ("mixamorig:Spine2", 6),
                              ("mixamorig:Neck", 25), ("mixamorig:Head", 20)):
                pb = rig.pose.bones[bone]
                loc, rot, sca = (rig.matrix_world @ pb.matrix).decompose()
                have = rot @ Vector((0, 1, 0))
                ang = math.radians(deg) * tipped(f)
                side = have.cross(Vector((0, 0, 1)))
                if side.length < 1e-4 or ang == 0:
                    continue
                want = Matrix.Rotation(ang, 3, side.normalized()) @ have
                new = have.rotation_difference(want) @ rot
                pb.matrix = rig.matrix_world.inverted() @ (Matrix.Translation(loc) @ new.to_matrix().to_4x4() @ Matrix.Diagonal(sca.to_4d()))
                bpy.context.view_layer.update()
                pb.keyframe_insert("rotation_quaternion", frame=f)

    # Arms: IK toward a point ahead of the chest, by how far he is tipped over.
    arms = {s_: (rig.pose.bones[f"mixamorig:{s_}Arm"], rig.pose.bones[f"mixamorig:{s_}ForeArm"]) for s_ in ("Left", "Right")}
    empties, cons = {}, []
    for s_, (arm, fore) in arms.items():
        t = bpy.data.objects.new(f"ik_{s_}", None)
        pl = bpy.data.objects.new(f"pole_{s_}", None)
        scene.collection.objects.link(t)
        scene.collection.objects.link(pl)
        c = fore.constraints.new("IK")
        c.target, c.pole_target, c.chain_count = t, pl, 2
        c.pole_angle = math.radians(-90)
        empties[s_] = (t, pl)
        cons.append((fore, c))
    pose = {}
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        w = max(0.0, min(1.0, (tilt[f] - math.radians(20)) / math.radians(40)))
        chest = bone_w("mixamorig:Spine2")
        aim = chest + Vector((0, 0.55, 0.05 + (0.3 if axis == "X" else 0.0)))
        for s_, (t, pl) in empties.items():
            out = 1 if s_ == "Right" else -1
            t.location = aim + Vector((0.03 * out, -0.05 if s_ == "Left" else 0.0, 0))
            pl.location = bone_w(f"mixamorig:{s_}Arm") + Vector((0.4 * out, 0, -0.4))
        for _, c in cons:
            c.influence = w
        bpy.context.view_layer.update()
        pose[f] = {pb.name: pb.matrix.copy() for pair in arms.values() for pb in pair}
    for fore, c in cons:
        fore.constraints.remove(c)
    for t, pl in empties.values():
        bpy.data.objects.remove(t, do_unlink=True)
        bpy.data.objects.remove(pl, do_unlink=True)
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        for pair in arms.values():
            for pb in pair:
                pb.matrix = pose[f][pb.name]
                bpy.context.view_layer.update()
                pb.keyframe_insert("rotation_quaternion", frame=f)
    linear(act)
    print(f"CLIP {name}: tipped about {axis} {sign:+d}, peak {math.degrees(max(tilt.values())):.0f} deg")
    return act


_dive = next((a for n, a in CLIP_ACTS if n == "dive"), None)
if _dive:
    for nm, axis, sign in (("dive_back", "X", 1), ("dive_right", "Y", 1), ("dive_left", "Y", -1)):
        CLIP_ACTS.append((nm, directional_dive(nm, _dive, axis, sign)))

# =========================================================================== getting up after a dive
# 2026-12-19: Mixamo's own get-ups (from the stomach; from the back), one per dive. Each starts where its dive leaves
# him lying and ends standing over the root, facing ahead:
#  - turned about the vertical so he lies as the dive left him (the sideways dives: head to that side), the turn (and
#    the fighting stance Mixamo ends in) unwound as he comes to his feet;
#  - his hips' travel over the ground is taken out of the clip and written to the rig's `motions` extra instead
#    ([seconds, metres right, metres ahead] samples): the game moves him by it, so his feet stay where they are planted.
PRONE_FRAME = 32  # the dives' lying frame (1.07 s)
MOTION = {}


def heading(f):
    """Which way his chest faces at frame f: radians about the vertical, 0 ahead (+Y), positive to his left."""
    scene.frame_set(f)
    across = bone_w("mixamorig:RightArm") - bone_w("mixamorig:LeftArm")
    fw = Vector((0, 0, 1)).cross(across)
    return math.atan2(-fw.x, fw.y)


def getup(name, src, dive, yaw0):
    act = src.copy()
    act.name = name
    hips = rig.pose.bones[HIPS]
    use(dive)
    scene.frame_set(PRONE_FRAME)
    lying = bone_w(HIPS).copy()
    lying.z = 0
    use(act)
    f0, f1 = (int(round(v)) for v in act.frame_range)
    end = heading(f1)
    mats = {}
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        mats[f] = (rig.matrix_world @ hips.matrix).copy()
    p0 = mats[f0].translation.copy()
    for fc in fcurves(act):
        if fc.data_path in (f'pose.bones["{HIPS}"].location', f'pose.bones["{HIPS}"].rotation_quaternion'):
            fc.keyframe_points.clear()
    samples = []
    turn0 = Matrix.Rotation(yaw0, 3, "Z")
    for f in range(f0, f1 + 1):
        u = (f - f0) / max(f1 - f0, 1)
        e = max(0.0, min(1.0, (u - 0.45) / 0.5))
        e = e * e * (3 - 2 * e)
        yaw = yaw0 + (-end - yaw0) * e
        loc, rot, sca = mats[f].decompose()
        went = turn0 @ Vector((loc.x - p0.x, loc.y - p0.y, 0))
        root = lying * u + went  # the game's share: he ends standing over the root
        here = lying * (1 - u)  # the clip's: from where the dive left his hips to over the root
        new = (Matrix.Translation(Vector((here.x, here.y, loc.z)))
               @ (Matrix.Rotation(yaw, 3, "Z").to_quaternion() @ rot).to_matrix().to_4x4() @ Matrix.Diagonal(sca.to_4d()))
        scene.frame_set(f)
        hips.matrix = rig.matrix_world.inverted() @ new
        bpy.context.view_layer.update()
        hips.keyframe_insert("rotation_quaternion", frame=f)
        hips.keyframe_insert("location", frame=f)
        if (f - f0) % 2 == 0 or f == f1:
            samples.append([round((f - f0) / scene.render.fps, 3), round(root.x, 3), round(root.y, 3)])
    linear(act)
    MOTION[name] = samples
    print(f"GETUP {name}: {f1 - f0} frames ({(f1 - f0) / scene.render.fps:.2f} s); lying {lying.x:+.2f} {lying.y:+.2f}; faces"
          f" {math.degrees(heading(f0)):+.0f} deg at the start, {math.degrees(heading(f1)):+.0f} at the end; the root goes"
          f" {samples[-1][1]:+.2f} right, {samples[-1][2]:+.2f} ahead")
    return act


_raw = {n: a for n, a in CLIP_ACTS if n.startswith("_getup")}
CLIP_ACTS[:] = [(n, a) for n, a in CLIP_ACTS if not n.startswith("_getup")]
_dives = {n: a for n, a in CLIP_ACTS if n.startswith("dive")}
if _dive and len(_raw) == 2:
    for nm, src, dv, yaw0 in (("getup", "_getup_front", "dive", 0.0), ("getup_back", "_getup_back", "dive_back", 0.0),
                              ("getup_right", "_getup_front", "dive_right", -math.pi / 2),
                              ("getup_left", "_getup_front", "dive_left", math.pi / 2)):
        CLIP_ACTS.append((nm, getup(nm, _raw[src], _dives[dv], yaw0)))

# =========================================================================== the coat's skirt (2026-12-19)
# His coat is one shell from the waist to below the knee, skinned to the hips and thighs: running, his shins swung
# through it. The skirt gets bones of its own, COAT_CHAINS chains round him (coat_<i>_a at the waist, _b at mid thigh,
# _c a leaf at the hem), children of the hips; the skirt's vertices are weighted to them (by angle round him and by
# height) instead of to the legs. No clip keys them: the game swings them (coat-sim.ts), pushed out by his legs.
COAT_CHAINS = 8
COAT_TOP_BELOW_HIPS = 0.04  # the skirt starts this far under the hips joint (m)
COAT_LEG_RADIUS = 0.105  # (0.12 while the shin joints sat in front of his legs) nearer than this to a shin's axis, under the hem's level, is trouser, not coat


def free_legs(skirt, knee, top):
    """
    The body is one closed shell: under the hem a flat skin joins the coat to each trouser leg, and there is no thigh
    inside the coat. A leg stepping out pulled that skin into a board between his knee and the coat (the sidestep,
    2026-12-19). The skin is cut away (faces with both a skirt and a leg vertex), each trouser leg is run up to the
    hip joint as a plain tube on the thigh bone, and around the knee the leg is weighted cleanly: shin below, thigh
    above. The coat's bottom is left open: its material is drawn on both sides.
    """
    import bmesh

    me = body.data
    mw = body.matrix_world
    names = {g.index: g.name for g in body.vertex_groups}
    gi = {g.name: g.index for g in body.vertex_groups}
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dl = bm.verts.layers.deform.verify()
    limit = knee["Left"].z + 0.06
    leg = set()
    for v in bm.verts:
        if v.index in skirt or (mw @ v.co).z >= limit:
            continue
        w = v[dl]
        if sum(x for g, x in w.items() if any(k in names[g] for k in ("Leg", "Foot", "Toe"))) > 0.5:
            leg.add(v.index)
    cut = [f for f in bm.faces if any(v.index in skirt for v in f.verts) and any(v.index in leg for v in f.verts)]
    cut_edges = {e for f in cut for e in f.edges if all(v.index in leg for v in e.verts)}
    leg_verts = [v for v in bm.verts if v.index in leg]  # the vertices themselves: the cut renumbers them
    bmesh.ops.delete(bm, geom=cut, context="FACES")
    leg_verts = [v for v in leg_verts if v.is_valid]
    # Round the knee: his own side's shin below, thigh above.
    for v in leg_verts:
        p = mw @ v.co
        side = "Right" if p.x > 0 else "Left"
        up = (p.z - (knee[side].z - 0.07)) / 0.14
        if up <= 0:
            continue
        up = min(1.0, up)
        up = up * up * (3 - 2 * up)
        w = v[dl]
        keep = {g: x * (1 - up) for g, x in w.items()}
        w.clear()
        for g, x in keep.items():
            if x > 1e-4:
                w[g] = x
        w[gi[f"mixamorig:{side}UpLeg"]] = w.get(gi[f"mixamorig:{side}UpLeg"], 0.0) + up
    # The open top of each leg, run up to the hip joint.
    rim = [e for e in cut_edges if e.is_valid and e.is_boundary]  # only where the skin was cut: the shell has other open edges
    new_faces = 0
    if rim:
        out = bmesh.ops.extrude_edge_only(bm, edges=rim)
        fresh = [g for g in out["geom"] if isinstance(g, bmesh.types.BMVert)]
        inv = mw.inverted()
        for v in fresh:
            p = mw @ v.co
            side = "Right" if p.x > 0 else "Left"
            hip, kn = bone_w(f"mixamorig:{side}UpLeg"), knee[side]
            axis = (hip - kn).normalized()
            radial = (p - kn) - axis * (p - kn).dot(axis)
            if radial.length > 0.085:
                radial = radial.normalized() * 0.085
            v.co = inv @ (hip - axis * 0.04 + radial)
            w = v[dl]
            w.clear()
            w[gi[f"mixamorig:{side}UpLeg"]] = 1.0
        for f in [g for g in out["geom"] if isinstance(g, bmesh.types.BMFace)]:
            c = mw @ f.calc_center_median()
            side = "Right" if c.x > 0 else "Left"
            hip, kn = bone_w(f"mixamorig:{side}UpLeg"), knee[side]
            axis = (hip - kn).normalized()
            radial = (c - kn) - axis * (c - kn).dot(axis)
            if (mw.to_3x3() @ f.normal).dot(radial) < 0:
                f.normal_flip()
            f.smooth = True
            new_faces += 1
    bm.to_mesh(me)
    bm.free()
    me.update()
    for mat in me.materials:
        if mat:
            mat.use_backface_culling = False
    print(f"LEGS freed of the coat: {len(cut)} joining faces cut, {len(leg)} leg vertices, thighs of {new_faces} faces")


def coat_skirt():
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    was = rig.data.pose_position
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    hips = bone_w(HIPS)
    top = hips.z - COAT_TOP_BELOW_HIPS
    groups = {g.index: g.name for g in body.vertex_groups}
    mw = body.matrix_world
    knee = {s_: bone_w(f"mixamorig:{s_}Leg") for s_ in ("Left", "Right")}
    foot = {s_: bone_w(f"mixamorig:{s_}Foot") for s_ in ("Left", "Right")}

    def shin_dist(p):
        best = 9.0
        for s_ in knee:
            a, b = knee[s_], foot[s_]
            t = max(0.0, min(1.0, (p - a).dot(b - a) / (b - a).length_squared))
            best = min(best, (p - (a + (b - a) * t)).length)
        return best

    # The skirt: under the waist, not an arm or a hand, not the trouser legs coming out under the hem.
    skirt = {}
    for v in body.data.vertices:
        p = mw @ v.co
        if p.z > top or p.z < 0.25:
            continue
        w = {groups[g.group]: g.weight for g in v.groups if g.weight > 0}
        if sum(x for n, x in w.items() if any(k in n for k in ("Arm", "Hand", "Shoulder"))) > 0.25:
            continue
        if sum(x for n, x in w.items() if "Foot" in n or "Toe" in n) > 0.05:
            continue
        if p.z < knee["Left"].z + 0.06 and shin_dist(p) < COAT_LEG_RADIUS:
            continue
        skirt[v.index] = p
    # The hem: the lowest of what is clearly not a leg (well off both shins), stray bits aside.
    far = sorted(p.z for p in skirt.values() if shin_dist(p) > 0.17)
    hem = far[len(far) // 50]
    skirt = {i: p for i, p in skirt.items() if p.z >= hem - 0.01}
    mid = (top + hem) / 2

    def ang(p):
        return math.atan2(p.x - hips.x, p.y - hips.y) % (2 * math.pi)  # 0 ahead (+Y), growing to his right

    step = 2 * math.pi / COAT_CHAINS
    centre = [(i + 0.5) * step for i in range(COAT_CHAINS)]

    def ring(z, i):  # where the coat is, at height z, in chain i's sector
        pts = [p for p in skirt.values() if abs(p.z - z) < 0.05 and abs((ang(p) - centre[i] + math.pi) % (2 * math.pi) - math.pi) < step / 2]
        r = sum(math.hypot(p.x - hips.x, p.y - hips.y) for p in pts) / len(pts) if pts else 0.2
        return Vector((hips.x + math.sin(centre[i]) * r, hips.y + math.cos(centre[i]) * r, z))

    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    inv = rig.matrix_world.inverted()
    eb = rig.data.edit_bones
    for i in range(COAT_CHAINS):
        a, b, c = ring(top - 0.03, i), ring(mid, i), ring(hem + 0.03, i)
        a.z, c.z = top, hem
        parent = eb[HIPS]
        for nm, h, t in (("a", a, b), ("b", b, c), ("c", c, c + (c - b).normalized() * 0.05)):
            e = eb.new(f"coat_{i}_{nm}")
            e.head, e.tail = inv @ h, inv @ t
            e.parent = parent
            e.use_connect = False
            e.use_deform = nm != "c"
            parent = e
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()

    vg = {n: (body.vertex_groups.get(n) or body.vertex_groups.new(name=n))
          for i in range(COAT_CHAINS) for n in (f"coat_{i}_a", f"coat_{i}_b")}

    def smooth(x):
        x = max(0.0, min(1.0, x))
        return x * x * (3 - 2 * x)

    for vi, p in skirt.items():
        t = (top - p.z) / (top - hem)  # 0 at the waist, 1 at the hem
        k = smooth(t / 0.22)  # how much of him is skirt (the rest stays what it was: hips, spine)
        low = smooth((t - 0.3) / 0.5)  # of that, the lower bone's share
        f = (ang(p) / step - 0.5) % COAT_CHAINS
        i0 = int(f) % COAT_CHAINS
        i1 = (i0 + 1) % COAT_CHAINS
        u = smooth(f - int(f))
        v = body.data.vertices[vi]
        for g in v.groups:
            g.weight *= 1 - k
        for i, share in ((i0, 1 - u), (i1, u)):
            if share * k > 0.001:
                vg[f"coat_{i}_a"].add([vi], share * k * (1 - low), "ADD")
                vg[f"coat_{i}_b"].add([vi], share * k * low, "ADD")
    with bpy.context.temp_override(object=body, active_object=body, selected_objects=[body]):
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        bpy.ops.object.vertex_group_limit_total(limit=4)
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    free_legs(skirt, knee, top)
    rig.data.pose_position = was
    bpy.context.view_layer.update()
    print(f"COAT skirt: {len(skirt)} vertices on {COAT_CHAINS} chains, waist {top:.2f} m, hem {hem:.2f} m")


coat_skirt()

# =========================================================================== gun mounts + muzzle, on the right hand
# Each placed in its aim (the first frame of that gun's shot clip): the grip in the right palm, the barrel straight
# ahead (+Y, where he aims), level. guns.py: a gun's origin is its rear grip, it points +Y, Z up. gun_mount: long guns;
# gun_mount_pistol: the pistols (the hand closes differently round them).
def make_mount(name, clip):
    use(next(a for n, a in CLIP_ACTS if n == clip))
    scene.frame_set(0)
    hand = rig.pose.bones["mixamorig:RightHand"]
    palm = rig.matrix_world @ (hand.head + (hand.tail - hand.head) * 0.55)
    grip = Matrix.Translation(palm - Vector((0, 0, 0.02)))
    ob = bpy.data.objects.new(name, None)
    scene.collection.objects.link(ob)
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = "mixamorig:RightHand"
    bpy.context.view_layer.update()
    ob.matrix_world = grip
    print(f"MOUNT {name} grip at ({palm.x:+.2f}, {palm.y:+.2f}, {palm.z:.2f})")
    return ob, grip


mount, grip = make_mount("gun_mount", "shoot_auto")
pistol_mount, _ = make_mount("gun_mount_pistol", "shoot_pistol")
use(next(a for n, a in CLIP_ACTS if n == "shoot_auto"))
scene.frame_set(0)
muzzle = bpy.data.objects.new("muzzle", None)
scene.collection.objects.link(muzzle)
muzzle.parent = rig
muzzle.parent_type = "BONE"
muzzle.parent_bone = "mixamorig:RightHand"
bpy.context.view_layer.update()
muzzle.matrix_world = grip @ Matrix.Translation((0, 0.5, 0.05))

# =========================================================================== export
rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.matrix_basis = Matrix()
for name, act in CLIP_ACTS:
    tr = rig.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 0, act)
    if hasattr(st, "action_slot") and act.slots:
        st.action_slot = act.slots[0]
    tr.mute = True
print("STRIDE", {k: round(v, 3) for k, v in STRIDE.items()}, "metres per cycle")
rig["strides"] = json.dumps({k: round(v, 4) for k, v in STRIDE.items()})  # read by the game (thomas-model.ts)
rig["motions"] = json.dumps(MOTION)

bpy.ops.object.select_all(action="DESELECT")
for ob in (rig, body, shirt, mount, pistol_mount, muzzle):
    if ob:
        ob.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO",
                          export_animations=True, export_animation_mode="NLA_TRACKS", export_frame_range=False,
                          export_anim_slide_to_zero=True, export_force_sampling=True, export_extras=True)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")
