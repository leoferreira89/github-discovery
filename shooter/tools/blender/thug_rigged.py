"""
A thug (enemy), rigged and animated: the Hunyuan3D mesh baked by thug_hy.py (images/hunyuan/<name>_baked.glb) gets a
skeleton measured from the mesh itself, skin weights, a weapon (or fists up) and the enemy animation clips.

    blender -b --factory-startup -P tools/blender/thug_rigged.py -- <name> <fists|smg|pistol> out.glb [preview_dir] [--coat]

Same skeleton, conventions and animation helpers as thomas_rigged.py (Blender: Z up, faces +Y, right hand on +X, feet at
z = 0). The rest pose holds the weapon (or a boxer's guard). Clips (30 fps, in place):
  idle, walk, run      loops (walk/run plant their feet; metres per cycle are stored on the rig as extras stride_walk,
                       stride_run, which three.js puts in userData)
  punch                fists only: a right cross, once
  shoot                guns only: recoil, made additive in the game
  hit                  flinch, once
  death                falls backwards, once (stays down)
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

ARGS = [a for a in sys.argv[sys.argv.index("--") + 1 :] if not a.startswith("--")]
NAME, WEAPON = ARGS[0], ARGS[1]
COAT = "--coat" in sys.argv  # long coat: the skirt hangs from the hips, dragged part way by the thighs
OUT = os.path.abspath(ARGS[2])
PREVIEW = os.path.abspath(ARGS[3]) if len(ARGS) > 3 else None
assert WEAPON in ("fists", "smg", "pistol"), WEAPON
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
    if p.z > SH_Z - 0.19 * K and (a > CHEST_HW + 0.01 or (a > SH_X + 0.03 and p.z > SH_Z - 0.057 * K)):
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
for _ in range(4):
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


GUN_C = None
if WEAPON == "smg":
    GUN_C = Vector((0.085 * K, max(0.3 * K, BELLY_FRONT + 0.12 * K), SH_Z - 0.187 * K))
    GRIPS = {"R": GUN_C + Vector((0.0, -0.08, -0.09)), "L": GUN_C + Vector((-0.005, 0.13, -0.075))}
    POLES = {"R": Vector((1.0, -0.4, -1.0)), "L": Vector((-1.0, 0.0, -1.2))}
elif WEAPON == "pistol":
    GUN_C = Vector((0.03 * K, max(0.45 * K, BELLY_FRONT + 0.3 * K), SH_Z - 0.06 * K))
    GRIPS = {"R": GUN_C + Vector((0.0, -0.03, -0.045)), "L": GUN_C + Vector((-0.035, -0.035, -0.06))}
    POLES = {"R": Vector((1.0, -0.2, -1.0)), "L": Vector((-1.0, -0.2, -1.0))}
else:  # boxer's guard: left fist leads, right fist by the chin
    front = front_at(SH_Z - 0.15 * K, SH_Z + 0.05 * K)
    GRIPS = {"R": Vector((0.1 * K, front + 0.16 * K, SH_Z + 0.06 * K)), "L": Vector((-0.12 * K, front + 0.26 * K, SH_Z + 0.03 * K))}
    POLES = {"R": Vector((0.8, -0.2, -1.2)), "L": Vector((-0.8, -0.2, -1.2))}

bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
pbs = rig.pose.bones
for side in "RL":
    sx = 1 if side == "R" else -1
    sh_head = Vector(BONES[f"shoulder_{side}"][0])
    fwd = 0.04 if side == "R" or WEAPON == "fists" else 0.08
    sh_tail = Vector((sx * SH_X * 0.95, ARM_Y + fwd * K, SH_Z - 0.01 * K))
    aim_bone(pbs[f"shoulder_{side}"], sh_head, sh_tail)
    hand_dir = Vector((0, 1, 0.15)) if WEAPON == "fists" else None
    reach_arm(side, sh_tail, GRIPS[side], POLES[side], hand_dir)
pbs["chest"].rotation_mode = "XYZ"
pbs["chest"].rotation_euler = (0, math.radians(-6 if WEAPON == "smg" else 0), math.radians(8 if WEAPON == "fists" else 0))
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rebind  # noqa: E402  (spec 0029: the file is bound to the unposed mesh, so the arms bend once)

BIND_SHIFT = rebind.bake_rest(body, rig)

# =========================================================================== weapon, parented to the right hand
attached = []
if GUN_C is not None:
    gun_mat = bpy.data.materials.new("GunMetal")
    gun_mat.use_nodes = True
    bsdf = gun_mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.03, 0.032, 0.036, 1)
    bsdf.inputs["Metallic"].default_value = 0.85
    bsdf.inputs["Roughness"].default_value = 0.38
    wood_mat = bpy.data.materials.new("GunWood")
    wood_mat.use_nodes = True
    wood_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.06, 0.025, 1)
    wood_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.55
    gbm = bmesh.new()

    def gbox(c, size, mat_index=0, tilt=0.0):
        m = Matrix.Translation(GUN_C + Vector(c)) @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Diagonal((*size, 1))
        r = bmesh.ops.create_cube(gbm, size=1.0, matrix=m)
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = mat_index

    def gtube(y0, y1, r, z=0.01, seg=12):
        m = Matrix.Translation(GUN_C + Vector((0, (y0 + y1) / 2, z))) @ Matrix.Rotation(math.pi / 2, 4, "X")
        bmesh.ops.create_cone(gbm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=y1 - y0, matrix=m)

    if WEAPON == "smg":  # drum-fed "Tommy"
        gbox((0, 0.02, 0), (0.05, 0.28, 0.07))
        gtube(0.16, 0.47, 0.014)
        gtube(0.16, 0.3, 0.022)  # finned barrel
        m = Matrix.Translation(GUN_C + Vector((0, 0.07, -0.08))) @ Matrix.Rotation(math.pi / 2, 4, "Y")
        bmesh.ops.create_cone(gbm, cap_ends=True, segments=16, radius1=0.08, radius2=0.08, depth=0.05, matrix=m)  # drum
        gbox((0, -0.08, -0.075), (0.034, 0.045, 0.1), 1, 0.3)
        gbox((0, 0.15, -0.06), (0.032, 0.04, 0.08), 1, -0.15)
        gbox((0, -0.24, -0.02), (0.04, 0.2, 0.06), 1, 0.12)  # stock
        muzzle_at = GUN_C + Vector((0, 0.49, 0.01))
    else:  # pistol
        gbox((0, 0.03, 0.0), (0.028, 0.17, 0.035))  # slide
        gbox((0, -0.02, -0.06), (0.026, 0.045, 0.1), 0, 0.25)  # grip
        muzzle_at = GUN_C + Vector((0, 0.13, 0.005))
    gun_me = bpy.data.meshes.new("gun")
    gbm.to_mesh(gun_me)
    gbm.free()
    gun_me.materials.append(gun_mat)
    gun_me.materials.append(wood_mat)
    gun = bpy.data.objects.new("gun", gun_me)
    scene.collection.objects.link(gun)
    muzzle = bpy.data.objects.new("muzzle", None)
    muzzle.location = muzzle_at
    scene.collection.objects.link(muzzle)
    attached = [gun, muzzle]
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
        p["chest"] = (lean if WEAPON != "fists" else lean * 0.3, 0, 0)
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


# Idle, walk and run from motion capture (spec 0024: CMU takes, tools/blender/mocap.py) unless MOCAP=0. Arms stay in
# the rest hold (gun or guard); the game's relaxed overlay hangs them when the man is calm.
if os.environ.get("MOCAP", "1") != "0":
    sys.path.insert(0, HERE)
    import mocap  # noqa: E402

    mocap.retarget(rig, os.path.join(mocap.CMU, "40_10.bvh"), "idle", kind="still", seconds=3.0, actions=ACTIONS)
    STRIDE["walk"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_15.bvh"), "walk", period_guess=1.1, actions=ACTIONS)
    STRIDE["run"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_36.bvh"), "run", period_guess=0.7, actions=ACTIONS)
    if WEAPON == "fists":  # spec 0029: the brawlers pump their arms; gunmen keep the gun up
        import armswing  # noqa: E402

        armswing.swing(rig, ACTIONS, "run")
else:
    clip("idle", 60 if WEAPON == "fists" else 90, lambda t: idle_pose(t, 0.025 if WEAPON == "fists" else 0.0), step=3)
    gait("walk", 28, travel=0.72, stance=0.58, lift=0.1, hips_drop=0.05, bob=0.015, lean=0.04)
    gait("run", 18, travel=1.0, stance=0.33, lift=0.2, hips_drop=0.09, bob=0.035, lean=0.18, kick=1.0)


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

# =========================================================================== attack
if WEAPON == "fists":
    # Right cross: wind up (twist away), drive the hips and shoulders round, arm extends to full reach, recover.
    def punch_body(twist, lean, dip):
        p = fk(STAND, hips=(0, 0, twist * 0.4), spine=(0, 0, twist * 0.3), chest=(lean, 0, twist * 0.4))
        p.hips_loc = STAND.hips_loc + Vector((0, 0.03 * K * max(0, twist) / 0.6, -dip * K))
        return p

    body_keys = keyed([(0.0, punch_body(0, 0, 0)), (0.2, punch_body(-0.25, 0.0, 0.02)), (0.45, punch_body(0.6, -0.15, 0.04)),
                       (0.6, punch_body(0.6, -0.15, 0.04)), (1.0, punch_body(0, 0, 0))])
    chest_rest = rig.pose.bones["chest"].bone.matrix_local
    reach_tgt = Vector((0.02 * K, 0, SH_Z + 0.04 * K))

    def punch_arm(t):
        ext = smooth(0.25, 0.45, t) * (1 - smooth(0.6, 0.95, t))  # 0 = guard, 1 = full reach
        if ext <= 0:
            return
        chest_pose = rig.pose.bones["chest"].matrix
        pb_up = rig.pose.bones["upperarm_R"]
        sh = pb_up.head.copy()
        guard = chest_pose @ chest_rest.inverted() @ GRIPS["R"]
        fwd = (chest_pose.to_3x3() @ chest_rest.to_3x3().inverted() @ Vector((0, 1, 0))).normalized()
        full = sh + (fwd * 0.95 + Vector((-0.12, 0, 0.02))).normalized() * (LA + LB + LH * 0.6) * 0.97
        full.z = max(full.z, reach_tgt.z - 0.05 * K)
        tgt = guard.lerp(full, ext)
        reach_arm("R", sh, tgt, Vector((0.6, -0.3, -1.0)), fwd)

    clip("punch", 18, body_keys, loop=False, post=punch_arm)
else:
    SHOOT_BONES = ("chest", "shoulder_R", "upperarm_R", "forearm_R", "hand_R", "shoulder_L", "upperarm_L", "forearm_L", "hand_L")
    act = bpy.data.actions.new("shoot")
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    kick_scale = 1.6 if WEAPON == "pistol" else 1.0
    for f, kick in ((0, 0.0), (1, 1.0), (5, 0.0)):
        p = Pose()
        p["chest"] = (0.025 * kick, 0, 0)
        p["upperarm_R"] = (0.05 * kick * kick_scale, 0, 0)
        p["hand_R"] = (0.12 * kick * kick_scale, 0, 0)
        p["upperarm_L"] = (0.04 * kick * kick_scale, 0, 0)
        p["hand_L"] = (0.08 * kick * kick_scale, 0, 0)
        apply_pose(p)
        for b in SHOOT_BONES:
            rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=f)
    ACTIONS.append(("shoot", act, 5))


# relaxed: the gun put away (or the fists down), arms hanging at his sides (frame 1), as a delta from the rest hold
# (frame 0). The game holds it by weight while the man is calm, and lets it go when he is threatened (spec 0024).
ARM_BONES = ("shoulder_R", "upperarm_R", "forearm_R", "hand_R", "shoulder_L", "upperarm_L", "forearm_L", "hand_L")
act = bpy.data.actions.new("relaxed")
act.use_fake_user = True
rig.animation_data_create()
rig.animation_data.action = act
apply_pose(Pose())
bpy.context.view_layer.update()
for b in ARM_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=0)
# Clear of the belly and hips: the widest the torso gets between the chest and the hips (the T-pose arms are above).
_waist = (Z > SH_Z - 0.62 * K) & (Z < SH_Z - 0.18 * K)
WAIST_HW = float(np.percentile(ax[_waist], 97))
_reach = LA + LB + LH * 0.6
for side in "RL":
    sx = 1 if side == "R" else -1
    sh_head = Vector(BONES[f"shoulder_{side}"][0])
    sh_tail = Vector((sx * SH_X, ARM_Y - 0.02 * K, SH_Z - 0.01 * K))
    aim_bone(rig.pose.bones[f"shoulder_{side}"], sh_head, sh_tail)
    out = max(0.12, (WAIST_HW + 0.06 * K - SH_X) / (_reach * 0.8))
    down = Vector((sx * out, 0.04, -1.0)).normalized()
    reach_arm(side, sh_tail, sh_tail + down * _reach * 0.96, Vector((sx * 0.2, -1.0, 0.0)), Vector((sx * out * 0.5, 0.08, -1.0)))
for b in ARM_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=1)
ACTIONS.append(("relaxed", act, 1))

# =========================================================================== hit (flinch back), death (fall backwards)
clip("hit", 12, keyed([
    (0.0, STAND),
    (0.25, fk(STAND, hips=(0.08, 0, 0.05), spine=(0.12, 0, 0), chest=(0.18, 0, -0.08), neck=(0.1, 0, 0), head=(0.25, 0, 0.1))),
    (1.0, STAND),
]), loop=False)


def lying(hz, hy, hp, tr, sr, tl, sl, chest=0.0, head=0.0, arms=0.0, spread=0.0):
    p = Pose()
    p.hips_loc = Vector((0, hy * K, hz))
    p["hips"] = (hp, 0, 0)
    p["spine"] = (chest * 0.5, 0, 0)
    p["chest"] = (chest * 0.5, 0, 0)
    p["head"] = (head, 0, 0)
    p["thigh_R"], p["shin_R"] = (tr, 0, 0.05), (sr, 0, 0)
    p["thigh_L"], p["shin_L"] = (tl, 0, -0.08), (sl, 0, 0)
    for s, sx in (("R", 1), ("L", -1)):
        p[f"shoulder_{s}"] = (arms * 0.3, 0, 0)
        p[f"upperarm_{s}"] = (arms, 0, -sx * spread)
    return p


GROUND = -(HIPS_Z - 0.13 * K)  # hips on the floor, lying on his back
clip("death", 40, keyed([
    (0.0, STAND),
    (0.2, lying(-0.12 * K, -0.05, 0.25, 0.5, -0.9, 0.2, -0.5, chest=0.15, head=0.35, arms=0.3)),  # knees go
    (0.5, lying(-0.6 * HIPS_Z, -0.3, 0.9, 0.9, -1.2, 0.6, -0.8, chest=0.2, head=0.4, arms=0.9, spread=0.3)),
    (0.75, lying(GROUND, -0.55, 1.5, 0.5, -0.4, 0.3, -0.2, chest=0.15, head=0.25, arms=1.2, spread=0.6)),
    (1.0, lying(GROUND, -0.6, 1.57, 0.35, -0.2, 0.2, -0.1, chest=0.05, head=0.15, arms=1.3, spread=0.7)),
]), loop=False, step=2)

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
        for pb in rig.pose.bones:  # clips that key only some bones (relaxed) start from the rest pose
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        rig.animation_data.action = a
        n = 6 if frames > 5 else 2
        for i in range(n):
            f = round(frames * i / (n - (0 if name in ("walk", "run", "idle") else 1)))
            scene.frame_set(f)
            scene.render.filepath = os.path.join(PREVIEW, f"{name}_{i}.png")
            bpy.ops.render.render(write_still=True)
