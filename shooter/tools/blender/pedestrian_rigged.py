"""
A pedestrian (spec 0020), rigged and animated: the Hunyuan3D mesh baked by thug_painted.py / thug_hy.py
(images/hunyuan/<name>_baked.glb) gets the thugs' skeleton, measured from the mesh, and skin weights; then a rest pose
for its role, a prop, and its clips.

    blender -b --factory-startup -P tools/blender/pedestrian_rigged.py -- <name> <role> out.glb [preview_dir] [--coat]

Roles and clips (30 fps, in place; walk/run strides stored on the rig as extras, as for the thugs):
  walker    arms swing           idle, walk, run
  umbrella  right hand holds an open umbrella over his head (the prop is parented to hand_R)
                                 idle, walk, run
  smoker    a cigarette in the right hand (ember material "Ember"), left hand in the pocket
                                 smoke (an 8 s loop: a drag, then the hand comes down), walk, run
  sitter    sits against a wall, knees up      sit (breathing; now and then a hand held out), cower
  staff     hotel staff (spec 0026), arms free  idle, walk, run, desk (hands on a counter, writes in the register,
                                 looks up), attend (hands behind the back, weight shifts, a glance round), sit_chair
Shares thug_rigged.py's measuring, skeleton, skinning and animation helpers (copied, Blender scripts run alone).
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

ARGS = [a for a in sys.argv[sys.argv.index("--") + 1 :] if not a.startswith("--")]
NAME, ROLE = ARGS[0], ARGS[1]
COAT = "--coat" in sys.argv
OUT = os.path.abspath(ARGS[2])
PREVIEW = os.path.abspath(ARGS[3]) if len(ARGS) > 3 else None
assert ROLE in ("walker", "umbrella", "smoker", "sitter", "staff"), ROLE
WEAPON = "none"
HERE = os.path.dirname(os.path.abspath(__file__))
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(a, b, v):
    t = clamp((v - a) / (b - a))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


# =========================================================================== mesh
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "images", "hunyuan", f"{NAME}_baked.glb"))
body = next(o for o in scene.objects if o.type == "MESH")
for o in list(scene.objects):
    if o is not body:
        bpy.data.objects.remove(o)
body.name = NAME.title()
body.parent = None
body.matrix_world = Matrix.Rotation(math.pi, 4, "Z") @ body.matrix_world  # baked facing -Y; the game wants +Y
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Pedestrians are many and small on screen: a lighter mesh than the thugs' 40k faces.
PED_FACES = 14000
if len(body.data.polygons) > PED_FACES:
    dec = body.modifiers.new("decimate", "DECIMATE")
    dec.ratio = PED_FACES / len(body.data.polygons)
    bpy.ops.object.modifier_apply(modifier="decimate")
print("faces", len(body.data.polygons))

# =========================================================================== measure the T-pose
CO = np.array([v.co[:] for v in body.data.vertices])
X, Y, Z = CO[:, 0], CO[:, 1], CO[:, 2]
H = float(Z.max())
K = H / 1.86  # Thomas's proportions, scaled
SPAN = float((X.max() - X.min()) / 2)
ax = np.abs(X)
forearm = (ax > 0.62 * SPAN) & (ax < 0.8 * SPAN)
SH_Z = float(np.median(Z[forearm]))
ARM_Y = float(np.median(Y[forearm]))
band = (Z > SH_Z - 0.26 * K) & (Z < SH_Z - 0.2 * K)
CHEST_HW = float(np.percentile(ax[band], 98))
SH_X = max(0.72 * CHEST_HW, 0.16 * K)
shins = (Z > 0.12 * H) & (Z < 0.3 * H)
LEG_X = float(np.median(ax[shins]))
LEG_Y = float(np.median(Y[shins]))
mid = (Z > 0.6 * H) & (Z < 0.7 * H) & (ax < 0.12 * K)
TORSO_Y = float((Y[mid].min() + Y[mid].max()) / 2)


def front_at(z0, z1, half=0.15):
    sel = (Z > z0) & (Z < z1) & (ax < half * K)
    return float(Y[sel].max())


BELLY_FRONT = front_at(SH_Z - 0.4 * K, SH_Z - 0.1 * K)
print(f"MEASURE H={H:.3f} span={SPAN:.3f} SH_Z={SH_Z:.3f} armY={ARM_Y:.3f} chest_hw={CHEST_HW:.3f} sh_x={SH_X:.3f} "
      f"leg_x={LEG_X:.3f} leg_y={LEG_Y:.3f} torso_y={TORSO_Y:.3f} belly_front={BELLY_FRONT:.3f}")

# =========================================================================== skeleton
HIPS_Z = 0.511 * H
CHEST_TOP = SH_Z + 0.043 * K
HIPS_TOP = mix(HIPS_Z, CHEST_TOP, 0.29)
SPINE_TOP = mix(HIPS_Z, CHEST_TOP, 0.6)
NECK_TOP = SH_Z + 0.49 * (H - SH_Z)
ty = TORSO_Y
BONES = {  # name: (head, tail, parent)
    "hips": ((0, ty, HIPS_Z), (0, ty, HIPS_TOP), None),
    "spine": ((0, ty, HIPS_TOP), (0, ty - 0.005, SPINE_TOP), "hips"),
    "chest": ((0, ty - 0.005, SPINE_TOP), (0, ty, CHEST_TOP), "spine"),
    "neck": ((0, ty, CHEST_TOP), (0, ty + 0.02 * K, NECK_TOP), "chest"),
    "head": ((0, ty + 0.02 * K, NECK_TOP), (0, ty + 0.03 * K, H), "neck"),
}
tip = SPAN - 0.03 * K
elbow_x, wrist_x = mix(SH_X, tip, 0.43), mix(SH_X, tip, 0.83)
for s, sx in (("R", 1), ("L", -1)):
    BONES.update({
        f"shoulder_{s}": ((sx * 0.3 * SH_X, ty - 0.01, SH_Z + 0.013 * K), (sx * SH_X, ARM_Y, SH_Z), "chest"),
        f"upperarm_{s}": ((sx * SH_X, ARM_Y, SH_Z), (sx * elbow_x, ARM_Y, SH_Z), f"shoulder_{s}"),
        f"forearm_{s}": ((sx * elbow_x, ARM_Y, SH_Z), (sx * wrist_x, ARM_Y, SH_Z), f"upperarm_{s}"),
        f"hand_{s}": ((sx * wrist_x, ARM_Y, SH_Z), (sx * tip, ARM_Y, SH_Z), f"forearm_{s}"),
        f"thigh_{s}": ((sx * 0.7 * LEG_X, LEG_Y + 0.01, 0.5 * H), (sx * 0.92 * LEG_X, LEG_Y, 0.269 * H), "hips"),
        f"shin_{s}": ((sx * 0.92 * LEG_X, LEG_Y, 0.269 * H), (sx * LEG_X, LEG_Y - 0.02 * K, 0.054 * H), f"thigh_{s}"),
        f"foot_{s}": ((sx * LEG_X, LEG_Y - 0.02 * K, 0.054 * H), (sx * 1.05 * LEG_X, LEG_Y + 0.18 * K, 0.016 * H), f"shin_{s}"),
    })

arm_data = bpy.data.armatures.new(f"{NAME.title()}Rig")
rig = bpy.data.objects.new(f"{NAME.title()}Rig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, (h, t, parent) in BONES.items():
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail, eb.roll = h, t, 0.0
for name, (h, t, parent) in BONES.items():
    if parent:
        arm_data.edit_bones[name].parent = arm_data.edit_bones[parent]
        arm_data.edit_bones[name].use_connect = (Vector(BONES[parent][1]) - Vector(h)).length < 1e-4
bpy.ops.object.mode_set(mode="OBJECT")
NAMES = list(BONES)


# =========================================================================== skin weights
def seg_dist(p, bone):
    a, b = Vector(BONES[bone][0]), Vector(BONES[bone][1])
    ab = b - a
    t = clamp((p - a).dot(ab) / ab.length_squared)
    return (a + ab * t - p).length


def nearest(p, bones, power=6):
    w = {b: 1.0 / max(seg_dist(p, b), 1e-3) ** power for b in bones}
    t = sum(w.values())
    return {b: v / t for b, v in w.items()}


def weigh(p):
    side = "R" if p.x > 0 else "L"
    a = abs(p.x)
    # The arm starts at a slanted line through the armpit (spec 0028), so the shoulder cap goes with the arm.
    if a > 0.75 * SH_X and p.z > SH_Z - 0.24 * K and a + p.z > CHEST_HW + SH_Z - 0.087 * K:
        return nearest(p, ("chest", f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}", f"hand_{side}"))
    if p.z > 0.538 * H:
        if p.z < 0.59 * H:
            return {"hips": 1.0}
        return nearest(p, ("hips", "spine", "chest", "neck", "head"), 4)
    leg = nearest(p, ("hips", f"thigh_{side}", f"shin_{side}", f"foot_{side}"))
    if not COAT or p.z < 0.23 * H or (a < 0.07 * K and p.y > TORSO_Y):  # trousers below the hem / in the opening
        return leg
    t = smooth(0.527 * H, 0.242 * H, p.z)
    right = smooth(-0.1 * K, 0.1 * K, p.x)
    back = 0.7 if p.y < TORSO_Y - 0.02 else 1.0
    wr, wl = 0.6 * t * right * back, 0.6 * t * (1 - right) * back
    return {"hips": 1 - wr - wl, "thigh_R": wr, "thigh_L": wl}


V = len(body.data.vertices)
W = np.zeros((V, len(NAMES)))
col = {n: i for i, n in enumerate(NAMES)}
for v in body.data.vertices:
    for b, w in weigh(v.co).items():
        W[v.index, col[b]] = w
edges = np.array([e.vertices[:] for e in body.data.edges])
deg = np.bincount(edges.ravel(), minlength=V).astype(float)[:, None]
for _ in range(2):  # a narrow seam, not a blur between arm and torso (spec 0028)
    acc = np.zeros_like(W)
    np.add.at(acc, edges[:, 0], W[edges[:, 1]])
    np.add.at(acc, edges[:, 1], W[edges[:, 0]])
    W = 0.5 * W + 0.5 * acc / np.maximum(deg, 1)
top = np.argsort(-W, axis=1)[:, :4]
keep = np.zeros_like(W, bool)
np.put_along_axis(keep, top, True, axis=1)
W = np.where(keep & (W > 0.01), W, 0)
W /= W.sum(1, keepdims=True)
for i, n in enumerate(NAMES):
    g = body.vertex_groups.new(name=n)
    for vi in np.nonzero(W[:, i])[0]:
        g.add([int(vi)], float(W[vi, i]), "REPLACE")
body.parent = rig
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = rig



# =========================================================================== rest pose: weapon in hand / guard up
def two_bone(shoulder, target, la, lb, pole):
    d = target - shoulder
    dist = min(d.length, (la + lb) * 0.999)
    dn = d.normalized()
    cos_a = clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1)
    perp = (pole - dn * pole.dot(dn)).normalized()
    elbow = shoulder + dn * (la * cos_a) + perp * (la * math.sqrt(1 - cos_a * cos_a))
    return elbow, shoulder + dn * dist


def aim_bone(pb, head, tail):
    rest = pb.bone.matrix_local
    rest_dir = (rest.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = rest_dir.rotation_difference((tail - head).normalized())
    m = (q.to_matrix() @ rest.to_3x3()).to_4x4()
    m.translation = head
    pb.matrix = m
    bpy.context.view_layer.update()


def bone_len(b):
    return (Vector(BONES[b][1]) - Vector(BONES[b][0])).length


LA, LB, LH = bone_len("upperarm_R"), bone_len("forearm_R"), bone_len("hand_R")


def reach_arm(side, sh_tail, target, pole, hand_dir=None):
    """Two-bone IK from the shoulder tail to `target` (the knuckles / grip); the hand points along hand_dir."""
    pbs = rig.pose.bones
    wrist_target = target - (target - sh_tail).normalized() * (0.05 * K if hand_dir is None else 0.0)
    if hand_dir is not None:
        wrist_target = target - hand_dir.normalized() * LH * 0.6
    elbow, wrist = two_bone(sh_tail, wrist_target, LA, LB, pole)
    aim_bone(pbs[f"upperarm_{side}"], sh_tail, elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, wrist)
    d = (target - wrist) if hand_dir is None else hand_dir
    aim_bone(pbs[f"hand_{side}"], wrist, wrist + d.normalized() * LH)

# =========================================================================== rest pose for the role
ARM_REACH = LA + LB + LH * 0.6
HEAD_FRONT = front_at(NECK_TOP, NECK_TOP + 0.12 * K, 0.08)
MOUTH = Vector((0.01 * K, HEAD_FRONT + 0.02 * K, NECK_TOP - 0.01 * K))
HIP_FRONT = front_at(HIPS_Z - 0.05 * K, HIPS_Z + 0.08 * K, 0.2)


def hang(sx):
    return Vector((sx * (SH_X + 0.05 * K), ARM_Y + 0.03 * K, SH_Z - ARM_REACH * 0.97))


DOWN = Vector((0, 0.08, -1))
REST_ARMS = {  # side: (target, pole, hand direction)
    "R": (hang(1), Vector((0.3, -1, 0)), DOWN),
    "L": (hang(-1), Vector((-0.3, -1, 0)), DOWN),
}
GRIP = None
if ROLE == "umbrella":
    GRIP = Vector((0.12 * K, BELLY_FRONT + 0.07 * K, SH_Z - 0.24 * K))
    REST_ARMS["R"] = (GRIP, Vector((1, -0.3, -1)), Vector((-0.2, 1, 0.1)))
elif ROLE == "smoker":
    pocket = Vector((-(CHEST_HW + 0.01 * K), HIP_FRONT - 0.04 * K, HIPS_Z + 0.02 * K))
    REST_ARMS["L"] = (pocket, Vector((-1, -0.6, 0)), Vector((0.1, 0.3, -1)))

bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
pbs = rig.pose.bones
for side in "RL":
    sx = 1 if side == "R" else -1
    sh_head = Vector(BONES[f"shoulder_{side}"][0])
    sh_tail = Vector((sx * SH_X * 0.95, ARM_Y + 0.01 * K, SH_Z - 0.03 * K))
    aim_bone(pbs[f"shoulder_{side}"], sh_head, sh_tail)
    tgt, pole, hd = REST_ARMS[side]
    reach_arm(side, sh_tail, tgt, pole, hd)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rebind  # noqa: E402  (spec 0029: the file is bound to the unposed mesh, so the arms bend once)

BIND_SHIFT = rebind.bake_rest(body, rig)


# =========================================================================== props, parented to the right hand
def material(name, rgb, rough, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 3.0
    return m


attached = []
hand_tip = Vector(rig.data.bones["hand_R"].tail_local)
if ROLE == "umbrella":
    bm = bmesh.new()
    top = H + 0.42 * K
    shaft_c = Vector((GRIP.x, GRIP.y, (GRIP.z - 0.12 + top) / 2))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.009, radius2=0.009, depth=top - GRIP.z + 0.12,
                          matrix=Matrix.Translation(shaft_c))
    for f in bm.faces:
        f.material_index = 0
    # The canopy: eight panels, a shallow cone; the hook handle under the hand.
    canopy = bmesh.ops.create_cone(bm, cap_ends=False, segments=8, radius1=0.64, radius2=0.02, depth=0.36,
                                   matrix=Matrix.Translation(Vector((GRIP.x, GRIP.y, top - 0.12))))
    for f in {f for v in canopy["verts"] for f in v.link_faces}:
        f.material_index = 1
    hook = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.016, radius2=0.016, depth=0.1,
                                 matrix=Matrix.Translation(Vector((GRIP.x, GRIP.y - 0.03, GRIP.z - 0.12))) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    for f in {f for v in hook["verts"] for f in v.link_faces}:
        f.material_index = 2
    me = bpy.data.meshes.new("umbrella")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    me.materials.append(material("UmbrellaShaft", (0.25, 0.25, 0.27), 0.3))
    me.materials.append(material("UmbrellaCloth", (0.04, 0.04, 0.045), 0.45))
    me.materials.append(material("UmbrellaHandle", (0.12, 0.05, 0.02), 0.45))
    ob = bpy.data.objects.new("umbrella", me)
    scene.collection.objects.link(ob)
    attached.append(ob)
elif ROLE == "smoker":
    bm = bmesh.new()
    d = (hand_tip - Vector(rig.data.bones["hand_R"].head_local)).normalized()
    side = Vector((0, 1, 0))
    base = hand_tip + side * 0.01 - d * 0.02
    q = Vector((0, 0, 1)).rotation_difference(side)
    m = Matrix.Translation(base + side * 0.035) @ q.to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.0045, radius2=0.0045, depth=0.07, matrix=m)
    ember = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.005, radius2=0.004, depth=0.008,
                                  matrix=Matrix.Translation(base + side * 0.074) @ q.to_matrix().to_4x4())
    for f in {f for v in ember["verts"] for f in v.link_faces}:
        f.material_index = 1
    me = bpy.data.meshes.new("cigarette")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material("Paper", (0.85, 0.83, 0.78), 0.6))
    me.materials.append(material("Ember", (1.0, 0.35, 0.08), 0.6, emit=(1.0, 0.3, 0.05)))
    ob = bpy.data.objects.new("cigarette", me)
    scene.collection.objects.link(ob)
    attached.append(ob)
bpy.context.view_layer.update()
for ob in attached:
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = "hand_R"
    bpy.context.view_layer.update()
    ob.matrix_world = mw

# =========================================================================== animation helpers (as thomas_rigged.py)
REST = {pb.name: pb.bone.matrix_local.to_quaternion() for pb in rig.pose.bones}
HIPS_REST = rig.pose.bones["hips"].bone.matrix_local.to_3x3()
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"


def sag_angle(v):
    return math.atan2(v.y, -v.z)


def rest_vec(b):
    return Vector(rig.data.bones[b].tail_local) - Vector(rig.data.bones[b].head_local)


THIGH_LEN = rest_vec("thigh_R").length
SHIN_LEN = rest_vec("shin_R").length
REST_ANG = {b: sag_angle(rest_vec(b)) for b in ("thigh_R", "shin_R", "foot_R", "thigh_L", "shin_L", "foot_L")}
HIP_JOINT = {s: Vector(rig.data.bones[f"thigh_{s}"].head_local) for s in "RL"}
ANKLE_Z = rig.data.bones["shin_R"].tail_local.z
HIPS_HEAD = Vector(rig.data.bones["hips"].head_local)


class Pose(dict):
    def __init__(self):
        super().__init__()
        self.hips_loc = Vector()


def apply_pose(p):
    for pb in rig.pose.bones:
        e = p.get(pb.name, (0, 0, 0))
        qw = Euler(e, "XYZ").to_quaternion()
        r = REST[pb.name]
        pb.rotation_quaternion = r.inverted() @ qw @ r
    rig.pose.bones["hips"].location = HIPS_REST.inverted() @ p.hips_loc


def key_pose(frame):
    for pb in rig.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=frame)
    rig.pose.bones["hips"].keyframe_insert("location", frame=frame)


def leg_ik(p, side, ankle, foot_pitch=0.0):
    hp = p.get("hips", (0, 0, 0))[0]
    pitch = Matrix.Rotation(hp, 3, "X")
    hip = HIPS_HEAD + p.hips_loc + pitch @ (HIP_JOINT[side] - HIPS_HEAD)
    d = Vector((0, ankle[0] - hip.y, ankle[1] - hip.z))
    dist = min(d.length, (THIGH_LEN + SHIN_LEN) * 0.999)
    cos_a = clamp((THIGH_LEN ** 2 + dist ** 2 - SHIN_LEN ** 2) / (2 * THIGH_LEN * dist), -1, 1)
    th = sag_angle(d) + math.acos(cos_a)
    knee = Vector((0, hip.y + THIGH_LEN * math.sin(th), hip.z - THIGH_LEN * math.cos(th)))
    end = Vector((0, hip.y, hip.z)) + d.normalized() * dist
    sh = sag_angle(end - knee)
    a_t = th - REST_ANG[f"thigh_{side}"] - hp
    a_s = sh - REST_ANG[f"shin_{side}"] - hp - a_t
    a_f = foot_pitch - (hp + a_t + a_s)
    p[f"thigh_{side}"] = (a_t, 0, 0)
    p[f"shin_{side}"] = (a_s, 0, 0)
    p[f"foot_{side}"] = (a_f, 0, 0)


ACTIONS = []


def clip(name, frames, build, loop=True, step=1, post=None):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    for f in list(range(0, frames, step)) + [frames]:
        apply_pose(build(f / frames))
        if post:
            bpy.context.view_layer.update()
            post(f / frames)
        key_pose(f)
    ACTIONS.append((name, act, frames))
    return act


STRIDE = {}


def gait(name, frames, travel, stance, lift, hips_drop, bob, lean, kick=0.0):
    travel *= K
    STRIDE[name] = travel / stance
    front, back = travel * 0.42, -travel * 0.58

    def foot(u):
        if u < stance:
            s = u / stance
            y = mix(front, back, s)
            z = ANKLE_Z + 0.06 * K * smooth(0.6, 1.0, s) * (1 + kick)
            return y, z, -0.35 * smooth(0.6, 1.0, s) + 0.15 * (1 - smooth(0.0, 0.15, s))
        s = (u - stance) / (1 - stance)
        y = mix(back, front, smooth(0.0, 1.0, s))
        y -= kick * 0.25 * K * math.sin(math.pi * min(1, s * 1.4))
        z = ANKLE_Z + 0.06 * K * (1 - s) + lift * K * math.sin(math.pi * s ** 0.8)
        return y, z, mix(-0.35, 0.15, s) - kick * 0.6 * math.sin(math.pi * s)

    def build(t):
        p = Pose()
        p.hips_loc = Vector((0, 0, (-hips_drop + bob * math.cos(4 * math.pi * (t - stance / 2))) * K))
        p["hips"] = (-lean, 0, 0.05 * math.sin(2 * math.pi * t))
        p["spine"] = (0, 0, -0.04 * math.sin(2 * math.pi * t))
        p["chest"] = (lean * 0.5, 0, 0)
        for s_, ph_ in FREE_ARMS:
            sw_ = SWING * math.sin(2 * math.pi * t + ph_)
            p[f"upperarm_{s_}"] = (sw_, 0, 0)
            p[f"forearm_{s_}"] = (max(0.0, sw_) * 0.6 - 0.08, 0, 0)
        p["head"] = (0.02 * math.cos(4 * math.pi * t), 0, 0)
        for side, off in (("R", 0.0), ("L", 0.5)):
            y, z, fp = foot((t + off) % 1.0)
            leg_ik(p, side, (y + LEG_Y, z), fp)
        return p

    return clip(name, frames, build)


def idle_pose(t, bounce=0.0):
    p = Pose()
    br = math.sin(2 * math.pi * t)
    p.hips_loc = Vector((0, 0, (-0.015 - bounce * (0.5 + 0.5 * math.sin(4 * math.pi * t))) * K))
    p["hips"] = (0, 0, 0.04 * bounce * math.sin(2 * math.pi * t))
    p["spine"] = (0.01 * br, 0, 0)
    p["chest"] = (0.012 * br, 0, 0)
    p["head"] = (-0.01 * br, 0, 0)
    leg_ik(p, "R", (LEG_Y - 0.05 * K, ANKLE_Z))
    leg_ik(p, "L", (LEG_Y + 0.09 * K, ANKLE_Z), 0.0)
    return p



def keyed(points):
    def build(t):
        for (t0, a), (t1, b) in zip(points[:-1], points[1:]):
            if t <= t1:
                s = smooth(t0, t1, t)
                p = Pose()
                p.hips_loc = a.hips_loc.lerp(b.hips_loc, s)
                for k in set(a) | set(b):
                    ea, eb = a.get(k, (0, 0, 0)), b.get(k, (0, 0, 0))
                    p[k] = tuple(mix(x, y, s) for x, y in zip(ea, eb))
                return p
        return points[-1][1]

    return build


def fk(base, hips_loc=None, **bones):
    p = Pose()
    p.update(base)
    p.hips_loc = base.hips_loc.copy() if hips_loc is None else Vector(hips_loc)
    for k, v in bones.items():
        p[k] = v if isinstance(v, tuple) else (v, 0, 0)
    return p


STAND = idle_pose(0)

# =========================================================================== the role's clips
SWING = 0.0
FREE_ARMS = []


def walks(travel_walk=0.66, swing=0.32):
    global SWING, FREE_ARMS
    FREE_ARMS = [(s, math.pi * (0 if s == "L" else 1)) for s in ("R", "L") if REST_ARMS[s][0] == hang(1 if s == "R" else -1)]
    if os.environ.get("MOCAP", "1") != "0":
        # Motion capture (spec 0024): the whole gait, and the arm swing for whichever hands are free.
        sys.path.insert(0, HERE)
        import mocap  # noqa: E402

        free = {s for s, _ in FREE_ARMS}
        STRIDE["walk"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_15.bvh"), "walk", period_guess=1.1, arms=free, actions=ACTIONS)
        STRIDE["run"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_36.bvh"), "run", period_guess=0.7, arms=free, actions=ACTIONS)
        import armswing  # noqa: E402

        armswing.swing(rig, ACTIONS, "run", sides=free)  # spec 0029: a runner's arms, the umbrella hand left alone
    else:
        SWING = swing
        gait("walk", 32, travel=travel_walk, stance=0.6, lift=0.08, hips_drop=0.04, bob=0.012, lean=0.03)
        SWING = swing * 1.8
        gait("run", 18, travel=1.0, stance=0.33, lift=0.2, hips_drop=0.09, bob=0.035, lean=0.2, kick=1.0)
    SWING = 0.0
    FREE_ARMS = []


if ROLE in ("walker", "umbrella", "staff"):
    clip("idle", 90, lambda t: idle_pose(t), step=3)
    walks()
if ROLE == "staff":
    COUNTER = 1.02  # the front desk's top, metres

    def desk_body(t):
        # 0-0.18 waiting, 0.2-0.66 head down writing, 0.7-0.92 looks up (at whoever is at the desk), then back.
        p = idle_pose(t * 3)
        down = smooth(0.18, 0.24, t) * (1 - smooth(0.64, 0.7, t))
        p["spine"] = (-0.06 - 0.05 * down, 0, 0)
        p["chest"] = (-0.05 - 0.05 * down, 0, 0)
        glance = 0.18 * smooth(0.72, 0.78, t) * (1 - smooth(0.86, 0.92, t))
        p["head"] = (0.04 - 0.3 * down, 0, glance)
        return p

    def desk_arms(t):
        down = smooth(0.18, 0.24, t) * (1 - smooth(0.64, 0.7, t))
        for side, sx in (("R", 1), ("L", -1)):
            sh = rig.pose.bones[f"upperarm_{side}"].head.copy()
            tgt = Vector((sx * 0.19 * K, BELLY_FRONT + 0.26 * K, COUNTER + 0.02))
            hd = Vector((-sx * 0.3, 1, -0.35))
            if side == "R":
                # The pen: small loops along the line, moving right, back at the end of each line.
                ph = (t - 0.2) / 0.46
                if 0 <= ph <= 1:
                    line = (ph * 4) % 1
                    tgt = tgt + Vector(((-0.07 + 0.14 * line) * K * down, 0.04 * K * down, 0.012 * K * math.sin(ph * 90) * down))
                hd = hd.lerp(Vector((-0.2, 1, -0.8)), down)
            else:
                tgt = tgt + Vector((0.04 * K * down, 0.02 * K * down, 0))
            reach_arm(side, sh, tgt, Vector((sx * 1.0, -0.6, -0.4)), hd)

    def attend_body(t):
        p = idle_pose(t * 2)
        p["hips"] = (0, 0, 0.035 * math.sin(2 * math.pi * t))  # weight from foot to foot
        look = 0.3 * smooth(0.4, 0.47, t) * (1 - smooth(0.58, 0.66, t)) - 0.2 * smooth(0.78, 0.84, t) * (1 - smooth(0.9, 0.97, t))
        p["head"] = (0.0, 0, look)
        p["chest"] = (p["chest"][0] - 0.03, 0, 0)  # straight-backed
        return p

    def behind_back(t):
        for side, sx in (("R", 1), ("L", -1)):
            sh = rig.pose.bones[f"upperarm_{side}"].head.copy()
            tgt = Vector((sx * 0.05 * K, TORSO_Y - 0.19 * K, HIPS_Z + 0.03 * K))
            reach_arm(side, sh, tgt, Vector((sx * 0.6, -1.0, -0.2)), Vector((-sx * 1.0, -0.2, -0.3)))

    clip("desk", 300, desk_body, step=3, post=desk_arms)
    clip("attend", 240, attend_body, step=4, post=behind_back)
elif ROLE == "smoker":
    hang_r = hang(1)
    to_mouth = MOUTH + Vector((0.02 * K, 0.02 * K, -0.02 * K))

    def drag(t):
        return smooth(0.12, 0.26, t) * (1 - smooth(0.42, 0.56, t))

    def smoke_body(t):
        p = idle_pose(t * 2)  # breathes twice a loop
        e = drag(t)
        p["head"] = (0.07 * smooth(0.25, 0.4, t) * (1 - smooth(0.42, 0.6, t)), 0, 0.04 * math.sin(2 * math.pi * t))
        p["chest"] = (p["chest"][0] + 0.02 * e, 0, 0)
        return p

    def smoke_arm(t):
        e = drag(t)
        if e <= 0:
            return
        sh = rig.pose.bones["upperarm_R"].head.copy()
        tgt = hang_r.lerp(to_mouth, e)
        hd = DOWN.lerp(Vector((-0.5, 0.25, 1.0)), e)
        reach_arm("R", sh, tgt, Vector((1.0, -0.2, -0.6)), hd)

    clip("smoke", 240, smoke_body, step=4, post=smoke_arm)
    walks(0.64)
elif ROLE == "sitter":  # against a wall behind him (-Y)
    SEAT = -(HIPS_Z - 0.14 * K)

    def sit_pose(t, cower=0.0):
        p = Pose()
        br = math.sin(2 * math.pi * t * 3)
        p.hips_loc = Vector((0, -0.12 * K, SEAT))
        p["hips"] = (0.42 - 0.3 * cower, 0, 0)
        p["spine"] = (-0.12 + 0.012 * br - 0.1 * cower, 0, 0)
        p["chest"] = (-0.12 + 0.015 * br - 0.25 * cower, 0, 0)
        p["neck"] = (-0.05 - 0.2 * cower, 0, 0)
        nod = 0.1 * smooth(0.3, 0.45, t) * (1 - smooth(0.85, 1.0, t)) if not cower else 0.0
        p["head"] = (-0.12 - nod - 0.25 * cower, 0, 0.05 * math.sin(2 * math.pi * t))
        leg_ik(p, "R", (LEG_Y + 0.44 * K, ANKLE_Z + 0.02 * K), 0.2)
        leg_ik(p, "L", (LEG_Y + 0.52 * K, ANKLE_Z + 0.01 * K), 0.1)
        return p

    def on_knees(t, beg=True):
        for side, sx in (("R", 1), ("L", -1)):
            knee = rig.pose.bones[f"shin_{side}"].head.copy()
            sh = rig.pose.bones[f"upperarm_{side}"].head.copy()
            tgt = knee + Vector((-sx * 0.02 * K, 0.07 * K, 0.06 * K))
            hd = Vector((-sx * 0.3, 1, -0.6))
            if beg and side == "R":
                e = smooth(0.55, 0.65, t) * (1 - smooth(0.82, 0.92, t))
                out = sh + Vector((0.05 * K, 0.42 * K, -0.12 * K))
                tgt = tgt.lerp(out, e)
                hd = hd.lerp(Vector((0, 1, 0.25)), e)
            reach_arm(side, sh, tgt, Vector((sx * 1.0, -0.2, -0.5)), hd)

    def cover_head(t):
        shake = 0.01 * K * math.sin(2 * math.pi * t * 6)
        for side, sx in (("R", 1), ("L", -1)):
            sh = rig.pose.bones[f"upperarm_{side}"].head.copy()
            head = rig.pose.bones["head"].head.copy()
            tgt = head + Vector((sx * 0.05 * K, 0.14 * K, 0.12 * K + shake))
            reach_arm(side, sh, tgt, Vector((sx * 1.0, 0.3, -0.5)), Vector((-sx * 0.8, 0.2, 0.4)))

    clip("sit", 150, sit_pose, step=3, post=on_knees)
    clip("cower", 30, lambda t: sit_pose(t, 1.0), step=3, post=cover_head)

# Sitting on a chair at a table (spec 0025, the Last Call): the seat 0.46 m up, forearms on a 0.75 m table, and now
# and then the right hand comes up to the mouth (a drink, or a drag on the cigarette).
if ROLE in ("walker", "smoker", "staff"):
    CHAIR = -(HIPS_Z - 0.58)

    def chair_pose(t):
        p = Pose()
        br = math.sin(2 * math.pi * t * 2)
        p.hips_loc = Vector((0, 0.04 * K, CHAIR))
        p["hips"] = (-0.12, 0, 0)
        p["spine"] = (-0.08 + 0.01 * br, 0, 0)
        p["chest"] = (-0.05 + 0.012 * br, 0, 0)
        p["neck"] = (-0.04, 0, 0)
        look = 0.25 * smooth(0.12, 0.2, t) * (1 - smooth(0.32, 0.4, t))  # a glance aside
        p["head"] = (0.1 - 0.01 * br, 0, look)
        leg_ik(p, "R", (LEG_Y + 0.5 * K, ANKLE_Z), 0.0)
        leg_ik(p, "L", (LEG_Y + 0.42 * K, ANKLE_Z), 0.0)
        return p

    def on_table(t):
        for side, sx in (("R", 1), ("L", -1)):
            sh = rig.pose.bones[f"upperarm_{side}"].head.copy()
            tgt = Vector((sx * 0.17 * K, sh.y + 0.42 * K, 0.8))
            hd = Vector((-sx * 0.35, 1, -0.1))
            if side == "R":
                e = smooth(0.55, 0.63, t) * (1 - smooth(0.74, 0.82, t))
                tgt = tgt.lerp(MOUTH + Vector((0.03 * K, 0.06 * K, CHAIR - 0.02 * K)), e)
                hd = hd.lerp(Vector((-0.5, 0.25, 1.0)), e)
            reach_arm(side, sh, tgt, Vector((sx * 1.0, -0.4, -0.6)), hd)

    clip("sit_chair", 180, chair_pose, step=3, post=on_table)

for name, a, _ in ACTIONS:
    for fc in getattr(a, "fcurves", []):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
print("STRIDE", {k: round(v, 3) for k, v in STRIDE.items()}, "metres per cycle")

# =========================================================================== export
rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.rotation_quaternion = Quaternion()
    pb.location = Vector()
for k, v in STRIDE.items():
    rig[f"stride_{k}"] = round(v, 4)
rig["height"] = round(H, 3)
for name, a, _ in ACTIONS:
    tr = rig.animation_data.nla_tracks.new()
    tr.name = name
    tr.strips.new(name, 0, a)
    tr.mute = True
bpy.ops.object.select_all(action="DESELECT")
for ob in [rig, body] + attached:
    ob.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO",
                          export_extras=True, export_animations=True, export_animation_mode="NLA_TRACKS",
                          export_frame_range=False, export_anim_slide_to_zero=True, export_force_sampling=True,
                          export_attributes=True)
rebind.rebind_unposed(OUT, BIND_SHIFT)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

# =========================================================================== previews
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.3, 0.3, 0.32)
    for nm, rot, e in (("key", (55, 0, 60), 4.0), ("fill", (65, 0, -60), 1.5)):
        lt = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        lt.data.energy = e
        lt.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(lt)
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 320, 400
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.4 * K
    scene.camera = cam
    view = os.environ.get("RIG_VIEW", "q")
    d = {"side": Vector((1, 0.15, 0.1)), "front": Vector((0.15, 1, 0.1)), "q": Vector((0.8, 0.8, 0.3))}[view].normalized()
    look = Vector((0, 0.1, 0.5 * H))
    cam.location = look + d * 6
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
    for tr in rig.animation_data.nla_tracks:
        tr.mute = True
    only = os.environ.get("RIG_CLIPS")
    for name, a, frames in ACTIONS:
        if only and name not in only.split(","):
            continue
        rig.animation_data.action = a
        n = 6 if frames > 5 else 2
        for i in range(n):
            f = round(frames * i / (n - (0 if name in ("walk", "run", "idle") else 1)))
            scene.frame_set(f)
            scene.render.filepath = os.path.join(PREVIEW, f"{name}_{i}.png")
            bpy.ops.render.render(write_still=True)
