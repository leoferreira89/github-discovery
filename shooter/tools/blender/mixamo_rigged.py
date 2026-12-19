"""
A thug or a pedestrian rigged by Mixamo: each character was uploaded to Mixamo's auto-rigger and its clips exported
with the skin into tools/mocap/mixamo/final/<name>/<clip>.fbx (the "Final animations"). This builds the game model
from those files as thomas_rigged.py does Thomas's: Mixamo's skeleton, skin and textures, its clips as they are.

    blender -b --factory-startup -P tools/blender/mixamo_rigged.py -- <name> <height> out.glb
            [--prop=thompson|pistol|umbrella|cigarette] [--clips=idle,walk,...] [--preview=dir]

Blender: Z up, faces +Y, feet at z = 0. Clips are in place: loops lose their hips travel, measured as metres per cycle
and stored on the rig as extras (`strides` JSON, plus stride_walk / stride_run as the game reads them).
One-offs (played once): death, hit, punch, shoot. Everything else loops.
Props, on the right hand: a gun (`gun`, with a `muzzle`), an open umbrella (the right arm is held up under it by IK in
the clips it walks with), or a cigarette (its tip's material is "Ember", which the game lights on each drag).
"""

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector

ARGV = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
ARGS = [a for a in ARGV if not a.startswith("--")]
OPT = dict(a[2:].split("=", 1) for a in ARGV if a.startswith("--") and "=" in a)
NAME, HEIGHT, OUT = ARGS[0], float(ARGS[1]), os.path.abspath(ARGS[2])
PROP = OPT.get("prop")
ONLY = OPT["clips"].split(",") if "clips" in OPT else None
PREVIEW = OPT.get("preview")
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "mocap", "mixamo", "final", NAME)
# The takedowns (spec 0040): played once, with their travel (the game lines the pair up and lets them move).
ONCE = ("death", "hit", "punch", "shoot", "td_unconscious", "knocked_back", "knocked_stomach", "dl_victim_ground", "dl_victim_standing")
HOLD_UMBRELLA = ("idle", "walk", "run", "cower")  # clips the umbrella goes along in

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30


def fcurves(act):
    if hasattr(act, "fcurves"):
        return list(act.fcurves)
    return [fc for layer in act.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]


def import_fbx(path):
    before = {c: set(getattr(bpy.data, c)) for c in ("objects", "meshes", "materials", "images", "actions", "armatures")}
    bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=False, automatic_bone_orientation=False)
    new = {c: [x for x in getattr(bpy.data, c) if x not in before[c]] for c in before}
    arm = next(o for o in new["objects"] if o.type == "ARMATURE")
    return arm, new


files = sorted(f[:-4] for f in os.listdir(SRC) if f.endswith(".fbx"))
names = [n for n in (ONLY or files) if n in files]
assert names, f"no clips in {SRC}"
first = "idle" if "idle" in names else names[0]

# =========================================================================== the rigged, skinned character
rig, base_new = import_fbx(os.path.join(SRC, first + ".fbx"))
rig.name = f"{NAME.title()}Rig"
meshes = [o for o in base_new["objects"] if o.type == "MESH"]
for o in base_new["objects"]:
    if o is not rig and o not in meshes:
        bpy.data.objects.remove(o, do_unlink=True)
rig.animation_data_clear()
for a in base_new["actions"]:
    bpy.data.actions.remove(a)
rig.animation_data_create()
bpy.context.view_layer.update()
PRE = next(b.name for b in rig.data.bones if b.name.endswith("Hips"))[: -len("Hips")]
HIPS = PRE + "Hips"


def B(n):
    return PRE + n


def bone_w(name):
    return rig.matrix_world @ rig.pose.bones[name].head


for pb in rig.pose.bones:  # the rest pose (a bladed stance in the first clip would turn the legs)
    pb.matrix_basis = Matrix()
bpy.context.view_layer.update()
right = bone_w(B("RightUpLeg")) - bone_w(B("LeftUpLeg"))
fwd = Vector((0, 0, 1)).cross(right)
turn = round(math.atan2(fwd.x, fwd.y) / (math.pi / 2)) * (math.pi / 2)
rig.matrix_world = Matrix.Rotation(turn, 4, "Z") @ rig.matrix_world
bpy.context.view_layer.update()
zs = [(m.matrix_world @ v.co).z for m in meshes for v in m.data.vertices]
k = HEIGHT / (max(zs) - min(zs))
rig.matrix_world = Matrix.Translation((0, 0, -min(zs) * k)) @ Matrix.Diagonal((k, k, k, 1)) @ rig.matrix_world
bpy.context.view_layer.update()
print(f"RIG {NAME}: turned {math.degrees(turn):+.0f} deg, scaled x{k:.4f}, {len(meshes)} mesh(es)")

hb = rig.data.bones[HIPS]
basis = rig.matrix_world.to_3x3() @ hb.matrix_local.to_3x3()
UP = max(range(3), key=lambda i: abs(basis.col[i].normalized().z))


def use(act):
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot") and act.slots:
        rig.animation_data.action_slot = act.slots[0]


def hips_fc(act):
    return {fc.array_index: fc for fc in fcurves(act) if fc.data_path == f'pose.bones["{HIPS}"].location'}


def detrend(act, channels):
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


def at(bone, f):
    scene.frame_set(f)
    return bone_w(bone)


BREATH = 120  # frames, a slow breath for still poses


def breathe(act, f0):
    """A still Mixamo pose (one frame) becomes a loop: the chest rises a touch and the head nods with each breath."""
    sway = {"Spine1": 0.025, "Spine2": 0.03, "Neck": -0.03, "Head": 0.04}
    for name, ang in sway.items():
        fcs = {fc.array_index: fc for fc in fcurves(act)
               if fc.data_path == f'pose.bones["{B(name)}"].rotation_quaternion'}
        if len(fcs) != 4:
            continue
        q0 = Quaternion([fcs[i].evaluate(f0) for i in range(4)])
        q1 = q0 @ Quaternion((1, 0, 0), ang)
        for i, fc in fcs.items():
            for f, q in ((f0, q0), (f0 + BREATH / 2, q1), (f0 + BREATH, q0)):
                kp = fc.keyframe_points.insert(f, q[i], options={"FAST"})
                kp.interpolation = "BEZIER"
            fc.update()


# =========================================================================== clips
STRIDE = {}
CLIP_ACTS = []
def local_rest(a, bn):
    b = a.data.bones[bn]
    m = b.matrix_local if b.parent is None else b.parent.matrix_local.inverted() @ b.matrix_local
    return m.to_quaternion()


def onto_rig(arm, act, label):
    """
    A clip from another upload of this character (Mixamo rigged it again, its markers a little elsewhere): each bone's
    keys are turned so it ends up where that upload's bone did, from our rig's own rest (q' = ours^-1 . theirs . q).
    Bones that rest the same (within a degree) are left as they are.
    """
    fixes = {}
    for b in arm.data.bones:
        if b.name not in rig.data.bones:
            continue
        ours, theirs = local_rest(rig, b.name), local_rest(arm, b.name)
        a = ours.rotation_difference(theirs).angle
        if min(a, 2 * math.pi - a) > math.radians(1):
            fixes[b.name] = ours.inverted() @ theirs
    if not fixes:
        return
    by = {}
    for fc in fcurves(act):
        if fc.data_path.endswith("rotation_quaternion"):
            by.setdefault(fc.data_path.split('"')[1], [None] * 4)[fc.array_index] = fc
    for bn, fix in fixes.items():
        quad = by.get(bn)
        if not quad or None in quad:
            continue
        for i in range(len(quad[0].keyframe_points)):
            q = Quaternion([fc.keyframe_points[i].co.y for fc in quad])
            q2 = fix @ q
            for j, fc in enumerate(quad):
                fc.keyframe_points[i].co.y = q2[j]
        for fc in quad:
            fc.update()
    worst = max(min(f.angle, 2 * math.pi - f.angle) for f in fixes.values())
    print(f"REST {label}: another upload, {len(fixes)} bones turned onto our rig (most {math.degrees(worst):.0f} deg)")


# Clips borrowed from Thomas's upload (2026-12-19: the thugs' sidesteps and back step). Another man's legs: his hips
# keys are scaled to ours, so the feet stay on the ground.
BORROWED = ("strafe_l", "strafe_r", "walk_back")


def leg_of(a):
    return (a.data.bones[HIPS].head_local - a.data.bones[B("LeftFoot")].head_local).length


def hips_to_our_legs(arm, act, label):
    k = leg_of(rig) / leg_of(arm)
    if abs(k - 1) < 0.01:
        return
    for fc in hips_fc(act).values():
        for kp in fc.keyframe_points:
            kp.co.y *= k
            kp.handle_left.y *= k
            kp.handle_right.y *= k
        fc.update()
    print(f"LEGS {label}: hips keys x{k:.3f} (his legs to ours)")


for name in names:
    arm, new = import_fbx(os.path.join(SRC, name + ".fbx"))
    act = arm.animation_data.action
    act.use_fake_user = True
    act.name = name
    onto_rig(arm, act, name)
    if name in BORROWED:
        hips_to_our_legs(arm, act, name)
    for o in new["objects"]:
        bpy.data.objects.remove(o, do_unlink=True)
    for c in ("meshes", "materials", "images", "armatures"):
        for x in new[c]:
            if x.users == 0:
                getattr(bpy.data, c).remove(x)
    linear(act)
    use(act)
    f0, f1 = (int(round(v)) for v in act.frame_range)
    if f1 - f0 < 2 and name not in ONCE:
        breathe(act, f0)
        f0, f1 = (int(round(v)) for v in act.frame_range)
    if name in ONCE:
        print(f"CLIP {name}: once, {f1 - f0} frames")
    else:
        travel = at(HIPS, f1) - at(HIPS, f0)
        travel.z = 0
        detrend(act, {0, 1, 2})
        if travel.length > 0.05:
            STRIDE[name] = travel.length
        print(f"CLIP {name}: loop, {f1 - f0} frames, travels {travel.length:.2f} m")
    CLIP_ACTS.append((name, act))
ACTS = dict(CLIP_ACTS)


def settle(act, lie_act, frames, only=None):
    """
    Ends `act` lying flat (2026-12-18: Turn To Knocked Unconscious stops sitting up): over `frames` more frames every
    bone eases into `lie_act`'s last pose, his hips turned to his own heading and left where `act` put them. With `only`
    (a test on bone names), just those bones ease, in their own parents' frames (the ground and pound's arms, left up).
    """
    f_end = int(round(act.frame_range[1]))
    use(lie_act)
    scene.frame_set(int(round(lie_act.frame_range[1])))
    lie = {pb.name: pb.matrix_basis.copy() for pb in rig.pose.bones if only is None or only(pb.name)}
    if only is not None:
        use(act)
        yaw = 0.0
    else:
        yaw = _hips_onto(act, f_end, lie)
    _ease_to(act, f_end, f_end + frames, lie)
    print(f"SETTLE {act.name}: +{frames} frames into {lie_act.name}'s last pose ({len(lie)} bones, turned {math.degrees(yaw):+.0f} deg)")


def _hips_onto(act, f_end, lie):
    """The lying hips turned to `act`'s heading at f_end and put where its hips are (into lie[HIPS]); the yaw."""
    lie_hips_w = rig.matrix_world @ rig.pose.bones[HIPS].matrix
    lat_lie = bone_w(B("RightUpLeg")) - bone_w(B("LeftUpLeg"))
    use(act)
    scene.frame_set(f_end)
    lat_end = bone_w(B("RightUpLeg")) - bone_w(B("LeftUpLeg"))
    end_hips = bone_w(HIPS)
    yaw = math.atan2(lat_end.y, lat_end.x) - math.atan2(lat_lie.y, lat_lie.x)
    target = Matrix.Rotation(yaw, 4, "Z") @ lie_hips_w
    target.translation = Vector((end_hips.x, end_hips.y, lie_hips_w.translation.z))
    hp = rig.pose.bones[HIPS]
    hp.matrix = rig.matrix_world.inverted() @ target
    bpy.context.view_layer.update()
    lie[HIPS] = hp.matrix_basis.copy()
    return yaw


def _ease_to(act, f_end, f_new, lie):
    """Keys every bone in `lie` at f_new to its pose there, eased from f_end."""
    by = {}
    for fc in fcurves(act):
        if '"' in fc.data_path:
            by.setdefault((fc.data_path.split('"')[1], fc.data_path.rsplit(".", 1)[1]), {})[fc.array_index] = fc
    for (bn, chan), comps in by.items():
        if bn not in lie:
            continue
        if chan == "rotation_quaternion" and len(comps) == 4:
            q0 = Quaternion([comps[i].evaluate(f_end) for i in range(4)])
            q1 = lie[bn].to_quaternion()
            if q0.dot(q1) < 0:
                q1.negate()
            vals = list(q1)
        elif chan == "location":
            vals = list(lie[bn].translation)
        else:
            continue
        for i, fc in comps.items():
            for kp in fc.keyframe_points:
                if abs(kp.co.x - f_end) < 0.5:
                    kp.interpolation = "SINE"
                    kp.easing = "EASE_IN_OUT"
            fc.keyframe_points.insert(f_new, vals[i]).interpolation = "LINEAR"
            fc.update()


if "td_unconscious" in ACTS and "knocked_back" in ACTS:
    settle(ACTS["td_unconscious"], ACTS["knocked_back"], 24)
if "dl_victim_ground" in ACTS and "knocked_back" in ACTS:
    # The ground and pound leaves his arms up: down on the ground, as the man knocked onto his back has them.
    ARM = ("Shoulder", "Arm", "ForeArm", "Hand")
    settle(ACTS["dl_victim_ground"], ACTS["knocked_back"], 18, lambda n: any(n.endswith(side + p) for side in ("Left", "Right") for p in ARM) or "Hand" in n)

# =========================================================================== keyed clips (mixamo_keyed.py)
# --keyed=name:base:kind,... : clips keyed over a Mixamo clip of this rig (a drink, talking, a drunk's sway).
if "keyed" in OPT:
    sys.path.insert(0, HERE)
    import mixamo_keyed

    for spec in OPT["keyed"].split(","):
        nm, base, kind = spec.split(":")
        act = mixamo_keyed.build({"rig": rig, "scene": scene, "B": B, "use": use}, nm, ACTS[base], kind, HEIGHT)
        linear(act)
        CLIP_ACTS.append((nm, act))
        ACTS[nm] = act


def rest_pose():
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()


# =========================================================================== umbrella arm
# The right hand holds the umbrella up in front of the right shoulder, whatever the clip's arm did: two-bone IK
# toward a point fixed to the chest, and the hand turned with the chest (so the umbrella rides steady on the body).
def hold_up(act, ref_rel=None):
    use(act)
    f0, f1 = (int(round(v)) for v in act.frame_range)
    up, fore, hand = (rig.pose.bones[B(n)] for n in ("RightArm", "RightForeArm", "RightHand"))
    chest = rig.pose.bones[B("Spine2")]
    t = bpy.data.objects.new("ik_t", None)
    pl = bpy.data.objects.new("ik_pole", None)
    scene.collection.objects.link(t)
    scene.collection.objects.link(pl)
    c = fore.constraints.new("IK")
    c.target, c.pole_target, c.chain_count = t, pl, 2
    c.pole_angle = math.radians(-90)
    s = HEIGHT / 1.8
    poses = {}
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        cm = rig.matrix_world @ chest.matrix
        rot = cm.to_quaternion()
        base = cm.translation
        t.location = base + rot @ Vector((0, 0, 0)) + Vector((0.2 * s, 0.24 * s, 0.02 * s))
        pl.location = base + Vector((0.6 * s, -0.1 * s, -0.5 * s))
        bpy.context.view_layer.update()
        poses[f] = (up.matrix.copy(), fore.matrix.copy(), (rig.matrix_world @ chest.matrix).to_3x3())
    fore.constraints.remove(c)
    bpy.data.objects.remove(t, do_unlink=True)
    bpy.data.objects.remove(pl, do_unlink=True)
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        mu, mf, crot = poses[f]
        up.matrix = mu
        bpy.context.view_layer.update()
        fore.matrix = mf
        bpy.context.view_layer.update()
        if ref_rel is None:
            ref_rel = crot.inverted() @ (rig.matrix_world @ hand.matrix).to_3x3()
        hm = rig.matrix_world @ hand.matrix
        want = (crot @ ref_rel).to_4x4()
        want.translation = hm.translation
        hand.matrix = rig.matrix_world.inverted() @ want
        bpy.context.view_layer.update()
        for pb in (up, fore, hand):
            pb.keyframe_insert("rotation_quaternion", frame=f)
    linear(act)
    return ref_rel


if PROP == "umbrella":
    rel = None
    for n in HOLD_UMBRELLA:
        if n in ACTS:
            rel = hold_up(ACTS[n], rel)
            print(f"CLIP {n}: right arm up under the umbrella")


def material(nm, color, rough, emit=None, metal=0.0):
    m = bpy.data.materials.new(nm)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 3.0
    return m


def on_hand(ob, frame_act=None, frame=0):
    """Parents ob to the right hand where it stands now (posed by frame_act at frame)."""
    if frame_act:
        use(frame_act)
        scene.frame_set(frame)
    bpy.context.view_layer.update()
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = B("RightHand")
    bpy.context.view_layer.update()
    ob.matrix_world = mw


attached = []
palm = None


def palm_at():
    h = rig.pose.bones[B("RightHand")]
    mid = rig.pose.bones.get(B("RightHandMiddle1"))
    tip = mid.head if mid else h.tail
    return rig.matrix_world @ (h.head + (tip - h.head) * 0.6)


# =========================================================================== props
if PROP in ("thompson", "pistol"):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "..", "..", "public", "models", "guns.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    gun = next(o for o in new if o.name.split(".")[0] == PROP)
    muzzle = next(o for o in new if o.name.split(".")[0] == f"muzzle_{PROP}")
    for o in new:
        if o not in (gun, muzzle) and o.parent is None and o.type != "MESH":
            pass
    for o in new:
        if o not in (gun, muzzle):
            bpy.data.objects.remove(o, do_unlink=True)
    gun.name, muzzle.name = "gun", "muzzle"
    gun.parent = None
    aim = ACTS.get("idle") or CLIP_ACTS[0][1]
    use(aim)
    scene.frame_set(int(aim.frame_range[0]))
    grip = palm_at()
    if PROP == "thompson":
        lp = rig.pose.bones[B("LeftHand")]
        lmid = rig.pose.bones.get(B("LeftHandMiddle1"))
        lpalm = rig.matrix_world @ (lp.head + ((lmid.head if lmid else lp.tail) - lp.head) * 0.6)
        ahead = (lpalm - grip).normalized()
    else:
        ahead = Vector((0, 1, 0))
    side = ahead.cross(Vector((0, 0, 1))).normalized()
    up = side.cross(ahead).normalized()
    m = Matrix((side, ahead, up)).transposed().to_4x4()
    m.translation = grip - up * 0.02
    gun.matrix_world = m
    bpy.context.view_layer.update()
    mw = muzzle.matrix_world.copy()
    muzzle.parent = None
    muzzle.matrix_world = mw
    on_hand(gun)
    on_hand(muzzle)
    attached += [gun, muzzle]
    print(f"GUN {PROP}: grip ({grip.x:+.2f}, {grip.y:+.2f}, {grip.z:.2f}), aims ({ahead.x:+.2f}, {ahead.y:+.2f}, {ahead.z:+.2f})")

elif PROP == "umbrella":
    hold = ACTS.get("idle") or ACTS.get("walk")
    use(hold)
    scene.frame_set(int(hold.frame_range[0]))
    g = palm_at()
    top = HEIGHT + 0.42
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.009, radius2=0.009, depth=top - g.z + 0.12,
                          matrix=Matrix.Translation(Vector((g.x, g.y, (g.z - 0.12 + top) / 2))))
    canopy = bmesh.ops.create_cone(bm, cap_ends=False, segments=8, radius1=0.64, radius2=0.02, depth=0.36,
                                   matrix=Matrix.Translation(Vector((g.x, g.y, top - 0.12))))
    for f in {f for v in canopy["verts"] for f in v.link_faces}:
        f.material_index = 1
    hook = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.016, radius2=0.016, depth=0.1,
                                 matrix=Matrix.Translation(Vector((g.x, g.y - 0.03, g.z - 0.12))) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    for f in {f for v in hook["verts"] for f in v.link_faces}:
        f.material_index = 2
    me = bpy.data.meshes.new("umbrella")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material("UmbrellaShaft", (0.25, 0.25, 0.27), 0.3))
    me.materials.append(material("UmbrellaCloth", (0.04, 0.04, 0.045), 0.45))
    me.materials.append(material("UmbrellaHandle", (0.12, 0.05, 0.02), 0.45))
    ob = bpy.data.objects.new("umbrella", me)
    scene.collection.objects.link(ob)
    on_hand(ob)
    attached.append(ob)

elif PROP == "cigarette":
    rest_pose()
    i2, m2 = rig.pose.bones.get(B("RightHandIndex2")), rig.pose.bones.get(B("RightHandMiddle2"))
    i1, p1 = rig.pose.bones.get(B("RightHandIndex1")), rig.pose.bones.get(B("RightHandPinky1"))
    h = rig.pose.bones[B("RightHand")]
    base = rig.matrix_world @ ((i2.head + m2.head) / 2 if i2 and m2 else h.tail)
    across = (rig.matrix_world.to_3x3() @ (i1.head - p1.head)).normalized() if i1 and p1 else Vector((0, 1, 0))
    q = Vector((0, 0, 1)).rotation_difference(across)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.0045, radius2=0.0045, depth=0.07,
                          matrix=Matrix.Translation(base + across * 0.025) @ q.to_matrix().to_4x4())
    ember = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.005, radius2=0.004, depth=0.008,
                                  matrix=Matrix.Translation(base + across * 0.064) @ q.to_matrix().to_4x4())
    for f in {f for v in ember["verts"] for f in v.link_faces}:
        f.material_index = 1
    me = bpy.data.meshes.new("cigarette")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material("Paper", (0.85, 0.83, 0.78), 0.6))
    me.materials.append(material("Ember", (1.0, 0.35, 0.08), 0.6, emit=(1.0, 0.3, 0.05)))
    ob = bpy.data.objects.new("cigarette", me)
    scene.collection.objects.link(ob)
    on_hand(ob)
    attached.append(ob)

elif PROP in ("pint", "tumbler"):
    # A glass in the right hand (2026-12-16), set upright against the palm in the holding pose (idle_hold, a keyed
    # clip): the game shows it only for the people who drink (its meshes are named after it).
    hold = next((ACTS[n] for n in ("idle_hold", "drunk_hold") if n in ACTS), None) or ACTS[names[0]]
    use(hold)
    scene.frame_set(int(hold.frame_range[0]))
    bpy.context.view_layer.update()
    palm = palm_at()
    R, H = (0.037, 0.15) if PROP == "pint" else (0.036, 0.085)
    # Toward the body from the palm (the right hand's palm faces in), the glass's middle at the palm.
    centre = palm - Vector((1, 0, 0)) * (R + 0.012) + Vector((0, 0.01, 0))
    bm = bmesh.new()
    gl = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=R * 0.85, radius2=R, depth=H,
                               matrix=Matrix.Translation(centre))
    fill = 0.72 if PROP == "pint" else 0.35
    drink = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=R * 0.8, radius2=R * (0.85 + 0.12 * fill),
                                  depth=H * fill - 0.008, matrix=Matrix.Translation(centre - Vector((0, 0, H * (1 - fill) / 2 - 0.002))))
    for f in {f for v in drink["verts"] for f in v.link_faces}:
        f.material_index = 1
    if PROP == "pint":
        foam = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=R * 0.96, radius2=R * 0.97, depth=0.014,
                                     matrix=Matrix.Translation(centre + Vector((0, 0, H * fill - H / 2 + 0.003))))
        for f in {f for v in foam["verts"] for f in v.link_faces}:
            f.material_index = 2
    me = bpy.data.meshes.new(PROP)
    bm.to_mesh(me)
    bm.free()
    glass = material("Glass", (0.85, 0.9, 0.92), 0.05)
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.3
    me.materials.append(glass)
    me.materials.append(material("Beer" if PROP == "pint" else "Rye", (0.45, 0.22, 0.04), 0.15))
    me.materials.append(material("Foam", (0.92, 0.88, 0.78), 0.9))
    ob = bpy.data.objects.new(PROP, me)
    scene.collection.objects.link(ob)
    on_hand(ob)
    attached.append(ob)
    print(f"GLASS {PROP} at ({centre.x:+.2f}, {centre.y:+.2f}, {centre.z:.2f})")

elif PROP == "can":
    # A beggar's tin for dimes, upright between his hands in the sit (held in the right).
    hold = ACTS.get("sit") or ACTS[names[0]]
    use(hold)
    scene.frame_set(int(hold.frame_range[0]))
    bpy.context.view_layer.update()
    lh = rig.pose.bones[B("LeftHand")]
    lmid = rig.pose.bones.get(B("LeftHandMiddle1"))
    left = rig.matrix_world @ (lh.head + ((lmid.head if lmid else lh.tail) - lh.head) * 0.6)
    right = palm_at()
    R, H = 0.04, 0.12
    # Just inside the right fist, toward the left hand, so the fingers wrap its side.
    centre = right + (left - right).normalized() * (R + 0.035) + Vector((0, 0, 0.02))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=12, radius1=R, radius2=R, depth=H,
                          matrix=Matrix.Translation(centre))
    bottom = bmesh.ops.create_circle(bm, cap_ends=True, segments=12, radius=R,
                                     matrix=Matrix.Translation(centre - Vector((0, 0, H / 2))))
    inside = bmesh.ops.create_circle(bm, cap_ends=True, segments=12, radius=R * 0.97,
                                     matrix=Matrix.Translation(centre + Vector((0, 0, H * 0.3))))
    for f in {f for v in bottom["verts"] + inside["verts"] for f in v.link_faces}:
        f.material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("can")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material("Tin", (0.55, 0.55, 0.52), 0.35, metal=0.9))
    me.materials.append(material("TinDark", (0.08, 0.075, 0.07), 0.8))
    ob = bpy.data.objects.new("can", me)
    scene.collection.objects.link(ob)
    on_hand(ob)
    attached.append(ob)
    print(f"CAN at ({centre.x:+.2f}, {centre.y:+.2f}, {centre.z:.2f}), hands {(left - right).length:.2f} m apart")

# =========================================================================== export
rest_pose()
for name, act in CLIP_ACTS:
    tr = rig.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 0, act)
    if hasattr(st, "action_slot") and act.slots:
        st.action_slot = act.slots[0]
    tr.mute = True
strides = {n: round(v, 4) for n, v in STRIDE.items()}
rig["strides"] = json.dumps(strides)
if "walk" in strides:
    rig["stride_walk"] = strides["walk"]
if "run" in strides:
    rig["stride_run"] = strides["run"]
print("STRIDE", strides)

bpy.ops.object.select_all(action="DESELECT")
for ob in [rig] + meshes + attached:
    ob.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO",
                          export_animations=True, export_animation_mode="NLA_TRACKS", export_frame_range=False,
                          export_anim_slide_to_zero=True, export_force_sampling=True, export_extras=True)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

# =========================================================================== previews (workbench, quick)
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    for tr in rig.animation_data.nla_tracks:
        tr.mute = True
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.resolution_x, scene.render.resolution_y = 240, 300
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.6
    scene.camera = cam
    d = Vector((0.8, 0.9, 0.25)).normalized()
    look = Vector((0, 0.1, 0.95))
    cam.location = look + d * 6
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
    for name, act in CLIP_ACTS:
        use(act)
        f0, f1 = (int(round(v)) for v in act.frame_range)
        for i in range(4):
            scene.frame_set(f0 + round((f1 - f0) * i / 3))
            scene.render.filepath = os.path.join(PREVIEW, f"{NAME}_{name}_{i}.png")
            bpy.ops.render.render(write_still=True)
