"""
Thomas, rigged and animated (spec 0002, revision 3): the Hunyuan3D mesh baked by thomas_hy.py
(images/hunyuan/thomas_baked.glb) gets a skeleton, skin weights, a gun mount in his right hand and the game's animation
clips. The guns themselves are in guns.glb (guns.py, spec 0008); the game hangs the equipped one on `gun_mount`.

    blender -b --factory-startup -P tools/blender/thomas_rigged.py -- out.glb [preview_dir]     (pnpm model:thomas)

Blender: Z up, faces +Y (glTF/three: -Z), right hand on +X, feet at z = 0, 1.86 m. The rest pose holds the SMG, so
anything not animated still aims (long guns: the Thompson, the shotgun). Clips (30 fps, in place; the game moves the root):
  idle, walk, run, crouch, crouch_walk   loops
  jump, dive                             once (dive = forward shootdodge: launch, fly level aiming, land prone, get up)
  shoot                                  recoil, made additive in the game and played over any other clip
  pistol                                 two-handed pistol grip (arms reach forward), additive in the game like shoot
  idle_free, walk_free, run_free         bare-handed: the same captures with their arms (spec 0024)
Walk/run/crouch_walk plant their feet for the stride lengths in STRIDE (metres per cycle), which the game uses to set
playback speed from how fast Thomas actually moves.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "thomas_rigged.glb")
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None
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


# =========================================================================== mesh
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "images", "hunyuan", "thomas_baked.glb"))
body = next(o for o in scene.objects if o.type == "MESH")
for o in list(scene.objects):
    if o is not body:
        bpy.data.objects.remove(o)
body.name = "Thomas"
body.parent = None
body.matrix_world = Matrix.Rotation(math.pi, 4, "Z") @ body.matrix_world  # baked facing -Y; the game wants +Y
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# =========================================================================== skeleton (T-pose joints, measured)
SH_Z = 1.487
BONES = {  # name: (head, tail, parent)
    "hips": ((0, -0.02, 0.95), (0, -0.02, 1.12), None),
    "spine": ((0, -0.02, 1.12), (0, -0.025, 1.3), "hips"),
    "chest": ((0, -0.025, 1.3), (0, -0.02, 1.53), "spine"),
    "neck": ((0, -0.02, 1.53), (0, 0.0, 1.67), "chest"),
    "head": ((0, 0.0, 1.67), (0, 0.01, 1.86), "neck"),
}
for s, sx in (("R", 1), ("L", -1)):
    BONES.update({
        f"shoulder_{s}": ((sx * 0.05, -0.035, 1.5), (sx * 0.17, -0.04, SH_Z), "chest"),
        f"upperarm_{s}": ((sx * 0.17, -0.04, SH_Z), (sx * 0.44, -0.045, SH_Z), f"shoulder_{s}"),
        f"forearm_{s}": ((sx * 0.44, -0.045, SH_Z), (sx * 0.69, -0.045, SH_Z), f"upperarm_{s}"),
        f"hand_{s}": ((sx * 0.69, -0.045, SH_Z), (sx * 0.8, -0.04, SH_Z), f"forearm_{s}"),
        f"thigh_{s}": ((sx * 0.1, -0.03, 0.93), (sx * 0.135, -0.04, 0.5), "hips"),
        f"shin_{s}": ((sx * 0.135, -0.04, 0.5), (sx * 0.15, -0.06, 0.1), f"thigh_{s}"),
        f"foot_{s}": ((sx * 0.15, -0.06, 0.1), (sx * 0.16, 0.14, 0.03), f"shin_{s}"),
    })

arm_data = bpy.data.armatures.new("ThomasRig")
rig = bpy.data.objects.new("ThomasRig", arm_data)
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
    """Smooth inverse-distance weights over a chain of bones (soft joints)."""
    w = {b: 1.0 / max(seg_dist(p, b), 1e-3) ** power for b in bones}
    t = sum(w.values())
    return {b: v / t for b, v in w.items()}


def torso_w(p):
    if p.z < 1.1:
        return {"hips": 1.0}
    return nearest(p, ("hips", "spine", "chest", "neck", "head"), 4)


def leg_w(side, p):
    return nearest(p, ("hips", f"thigh_{side}", f"shin_{side}", f"foot_{side}"))


def coat_w(p):
    """The coat skirt hangs from the hips and is dragged part way by each thigh (more towards the hem)."""
    t = smooth(0.98, 0.45, p.z)
    right = smooth(-0.1, 0.1, p.x)
    back = 0.7 if p.y < -0.03 else 1.0
    wr, wl = 0.6 * t * right * back, 0.6 * t * (1 - right) * back
    return {"hips": 1 - wr - wl, "thigh_R": wr, "thigh_L": wl}


def weigh(p):
    side = "R" if p.x > 0 else "L"
    ax = abs(p.x)
    if p.z > 1.3 and (ax > 0.26 or (ax > 0.2 and p.z > 1.43)):
        return nearest(p, ("chest", f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}", f"hand_{side}"))
    if p.z > 1.0:
        return torso_w(p)
    if p.z < 0.43:
        return leg_w(side, p)
    if ax < 0.13 and p.y > 0.0:  # trousers showing through the open coat
        return leg_w(side, p)
    return coat_w(p)


V = len(body.data.vertices)
W = np.zeros((V, len(NAMES)))
col = {n: i for i, n in enumerate(NAMES)}
for v in body.data.vertices:
    for b, w in weigh(v.co).items():
        W[v.index, col[b]] = w
# A few passes of neighbour smoothing soften the region borders (arm/torso, coat/trousers).
edges = np.array([e.vertices[:] for e in body.data.edges])
deg = np.bincount(edges.ravel(), minlength=V).astype(float)[:, None]
for _ in range(4):
    acc = np.zeros_like(W)
    np.add.at(acc, edges[:, 0], W[edges[:, 1]])
    np.add.at(acc, edges[:, 1], W[edges[:, 0]])
    W = 0.5 * W + 0.5 * acc / np.maximum(deg, 1)
# glTF carries four influences per vertex.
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

# =========================================================================== rest pose: hands on the SMG
GUN_C = Vector((0.085, 0.3, 1.3))  # receiver centre; the gun points +Y
GRIP_R = GUN_C + Vector((0.0, -0.08, -0.09))
GRIP_L = GUN_C + Vector((-0.005, 0.13, -0.075))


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


bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
pbs = rig.pose.bones
for side, target, pole, sh_fwd in (("R", GRIP_R, Vector((1.0, -0.4, -1.0)), 0.04), ("L", GRIP_L, Vector((-1.0, 0.0, -1.2)), 0.08)):
    sx = 1 if side == "R" else -1
    sh_head = Vector(BONES[f"shoulder_{side}"][0])
    sh_tail = Vector((sx * 0.16, sh_fwd, SH_Z - 0.01))
    aim_bone(pbs[f"shoulder_{side}"], sh_head, sh_tail)
    la = (Vector(BONES[f"upperarm_{side}"][1]) - Vector(BONES[f"upperarm_{side}"][0])).length
    lb = (Vector(BONES[f"forearm_{side}"][1]) - Vector(BONES[f"forearm_{side}"][0])).length
    hand = (Vector(BONES[f"hand_{side}"][1]) - Vector(BONES[f"hand_{side}"][0])).length
    wrist_target = target - (target - sh_tail).normalized() * 0.05
    elbow, wrist = two_bone(sh_tail, wrist_target, la, lb, pole)
    aim_bone(pbs[f"upperarm_{side}"], sh_tail, elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, wrist)
    aim_bone(pbs[f"hand_{side}"], wrist, wrist + (target - wrist).normalized() * hand)
pbs["chest"].rotation_mode = "XYZ"
pbs["chest"].rotation_euler = (0, math.radians(-6), 0)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()
with bpy.context.temp_override(object=body, active_object=body):
    bpy.ops.object.modifier_apply(modifier="Armature")
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.select_all(action="SELECT")
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode="OBJECT")
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = rig

# =========================================================================== gun mount + muzzle, parented to the right hand
# gun_mount: where a gun's grip origin goes (guns.py), axes as the world (gun forward +Y). muzzle: the old SMG's muzzle,
# a fallback until the game has hung a gun.
mount = bpy.data.objects.new("gun_mount", None)
mount.location = GRIP_R
scene.collection.objects.link(mount)
muzzle = bpy.data.objects.new("muzzle", None)
muzzle.location = GUN_C + Vector((0, 0.48, 0.01))
scene.collection.objects.link(muzzle)
bpy.context.view_layer.update()
for ob in (mount, muzzle):
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = "hand_R"
    bpy.context.view_layer.update()
    ob.matrix_world = mw

# =========================================================================== animation helpers
REST = {pb.name: pb.bone.matrix_local.to_quaternion() for pb in rig.pose.bones}
HIPS_REST = rig.pose.bones["hips"].bone.matrix_local.to_3x3()
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"


def sag_angle(v):
    """Angle of a direction in the side (y, z) plane, 0 = straight down, positive = forward; +X rotation adds to it."""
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
    """bone -> (rx, ry, rz) Euler in armature axes, applied at the bone's rest orientation; plus hips offset."""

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
    """Plant the ankle at (y, z) in armature space (side plane). Hips pitch is p['hips'][0]."""
    hp = p.get("hips", (0, 0, 0))[0]
    pitch = Matrix.Rotation(hp, 3, "X")
    hip = HIPS_HEAD + p.hips_loc + pitch @ (HIP_JOINT[side] - HIPS_HEAD)
    d = Vector((0, ankle[0] - hip.y, ankle[1] - hip.z))
    dist = min(d.length, (THIGH_LEN + SHIN_LEN) * 0.999)
    cos_a = clamp((THIGH_LEN ** 2 + dist ** 2 - SHIN_LEN ** 2) / (2 * THIGH_LEN * dist), -1, 1)
    th = sag_angle(d) + math.acos(cos_a)  # knee in front of the line hip-ankle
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


def clip(name, frames, build, loop=True, step=1):
    """build(t in [0,1]) -> Pose, keyed every `step` frames from 0 to `frames` (the last frame repeats the first in loops)."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    for f in list(range(0, frames, step)) + [frames]:
        apply_pose(build(f / frames))
        key_pose(f)
    ACTIONS.append((name, act, frames))
    return act


def mix(a, b, t):
    return a + (b - a) * t


# =========================================================================== locomotion
STRIDE = {}


def gait(name, frames, travel, stance, lift, hips_drop, bob, lean, kick=0.0, crouch=0.0):
    """Feet planted on the ground for `stance` of the cycle, moving back by `travel` (m) relative to the hips; swing
    forward through the air. Distance covered per cycle = travel / stance."""
    STRIDE[name] = travel / stance
    front, back = travel * 0.42, -travel * 0.58

    def foot(u):
        if u < stance:  # planted, heel strike -> toe off
            s = u / stance
            y = mix(front, back, s)
            z = ANKLE_Z + 0.06 * smooth(0.6, 1.0, s) * (1 + kick)
            return y, z, -0.35 * smooth(0.6, 1.0, s) + 0.15 * (1 - smooth(0.0, 0.15, s))
        s = (u - stance) / (1 - stance)
        y = mix(back, front, smooth(0.0, 1.0, s))
        y -= kick * 0.25 * math.sin(math.pi * min(1, s * 1.4))
        z = ANKLE_Z + 0.06 * (1 - s) + lift * math.sin(math.pi * s ** 0.8)
        return y, z, mix(-0.35, 0.15, s) - kick * 0.6 * math.sin(math.pi * s)

    def build(t):
        p = Pose()
        p.hips_loc = Vector((0, 0, -hips_drop - crouch + bob * math.cos(4 * math.pi * (t - stance / 2))))
        hp = -lean - crouch * 0.6
        p["hips"] = (hp, 0, 0.05 * math.sin(2 * math.pi * t))
        p["spine"] = (crouch * 0.3, 0, -0.04 * math.sin(2 * math.pi * t))
        p["chest"] = (lean + crouch * 0.3, 0, 0)  # keeps the gun level
        p["head"] = (0.02 * math.cos(4 * math.pi * t), 0, 0)
        for side, off in (("R", 0.0), ("L", 0.5)):
            y, z, fp = foot((t + off) % 1.0)
            leg_ik(p, side, (y + (0.04 if side == "R" else -0.06) * crouch * 3, z), fp)
        return p

    return clip(name, frames, build)


def idle_pose(t, crouch=0.0):
    p = Pose()
    br = math.sin(2 * math.pi * t)
    p.hips_loc = Vector((0, 0, -0.015 - crouch))
    p["hips"] = (-crouch * 0.6, 0, 0)
    p["spine"] = (crouch * 0.3 + 0.01 * br, 0, 0)
    p["chest"] = (crouch * 0.3 + 0.012 * br, 0, 0)
    p["head"] = (-0.01 * br, 0, 0)
    leg_ik(p, "R", (0.06 + 0.12 * crouch, ANKLE_Z))
    leg_ik(p, "L", (-0.04 - 0.14 * crouch, ANKLE_Z), 0.0)
    return p


# Idle, walk and run from motion capture (spec 0024: CMU takes, tools/blender/mocap.py) unless MOCAP=0; the
# hand-keyed versions stay as the fallback.
if os.environ.get("MOCAP", "1") != "0":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import mocap  # noqa: E402

    mocap.retarget(rig, os.path.join(mocap.CMU, "40_10.bvh"), "idle", kind="still", seconds=3.0, actions=ACTIONS)
    STRIDE["walk"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_15.bvh"), "walk", period_guess=1.1, actions=ACTIONS)
    STRIDE["run"] = mocap.retarget(rig, os.path.join(mocap.CMU, "16_36.bvh"), "run", period_guess=0.7, actions=ACTIONS)
    # Bare-handed versions with the captured arms (the game plays these when no gun is out).
    mocap.retarget(rig, os.path.join(mocap.CMU, "40_10.bvh"), "idle_free", kind="still", seconds=3.0, arms=True, actions=ACTIONS)
    mocap.retarget(rig, os.path.join(mocap.CMU, "16_15.bvh"), "walk_free", period_guess=1.1, arms=True, actions=ACTIONS)
    mocap.retarget(rig, os.path.join(mocap.CMU, "16_36.bvh"), "run_free", period_guess=0.7, arms=True, actions=ACTIONS)
else:
    clip("idle", 90, lambda t: idle_pose(t), step=3)
    gait("walk", 26, travel=0.74, stance=0.58, lift=0.1, hips_drop=0.06, bob=0.015, lean=0.04)
    gait("run", 18, travel=1.0, stance=0.32, lift=0.2, hips_drop=0.1, bob=0.035, lean=0.18, kick=1.0)
clip("crouch", 60, lambda t: idle_pose(t, 0.36), step=3)
gait("crouch_walk", 30, travel=0.6, stance=0.6, lift=0.08, hips_drop=0.0, bob=0.012, lean=0.0, crouch=0.33)


# =========================================================================== jump
def keyed(points):
    """Piecewise-smooth interpolation between (t, Pose builder args) keys."""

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


def fk(hips_loc=(0, 0, 0), **bones):
    p = Pose()
    p.hips_loc = Vector(hips_loc)
    for k, v in bones.items():
        p[k] = v if isinstance(v, tuple) else (v, 0, 0)
    return p


def legs_fk(p, side, thigh, shin, foot=0.0):
    p[f"thigh_{side}"] = (thigh, 0, 0)
    p[f"shin_{side}"] = (shin, 0, 0)
    p[f"foot_{side}"] = (foot, 0, 0)
    return p


def j_pose(hz, hp, tr, sr, tl, sl, fr=0.0, fl=0.0, chest=0.0, head=0.0):
    p = fk((0, 0, hz), hips=hp, chest=chest - hp, head=head)
    legs_fk(p, "R", tr, sr, fr)
    legs_fk(p, "L", tl, sl, fl)
    return p


crouched = idle_pose(0, 0.2)
clip("jump", 24, keyed([
    (0.0, crouched),
    (0.12, j_pose(0.0, -0.1, -0.1, -0.05, -0.15, -0.1, 0.4, 0.4)),  # push off, toes pointed
    (0.45, j_pose(0.05, -0.05, 0.9, -1.3, 0.4, -0.9, 0.2, 0.2)),  # knees up
    (1.0, j_pose(0.0, -0.05, 0.4, -0.6, 0.15, -0.5, 0.1, 0.1)),  # reaching down for the landing
]), loop=False)

# =========================================================================== dive (forward shootdodge)
FLY = -1.42  # hips pitch: body level, face down


def dive_pose(hz, hp, legs, arms, chest=0.0, neck=0.0, head=0.0, hy=0.0):
    """arms: extra lift of both arms (+X) so the gun stays on target while the body pitches."""
    p = fk((0, hy, hz), hips=hp, spine=chest * 0.5, chest=chest * 0.5, neck=neck, head=head)
    (tr, sr, fr), (tl, sl, fl) = legs
    legs_fk(p, "R", tr, sr, fr)
    legs_fk(p, "L", tl, sl, fl)
    for s in "RL":
        p[f"upperarm_{s}"] = (arms, 0, 0)
    p["shoulder_R"] = (arms * 0.2, 0, 0)
    p["shoulder_L"] = (arms * 0.2, 0, 0)
    return p


STAND = ((0, 0, 0), (0, 0, 0))
clip("dive", 60, keyed([
    (0.0, idle_pose(0, 0.0)),
    (0.08, dive_pose(-0.25, -0.5, ((0.9, -1.2, 0.3), (0.5, -1.0, 0.3)), 0.3, chest=0.2)),  # crouch to launch
    (0.16, dive_pose(-0.15, -1.1, ((0.0, -0.1, 0.5), (-0.2, -0.3, 0.5)), 0.9, chest=0.15, neck=0.4, head=0.3)),
    (0.26, dive_pose(-0.3, FLY, ((0.1, -0.25, 0.6), (0.0, -0.45, 0.6)), 1.25, chest=0.15, neck=0.55, head=0.45)),
    (0.4, dive_pose(-0.42, FLY, ((0.15, -0.3, 0.6), (0.05, -0.55, 0.6)), 1.3, chest=0.18, neck=0.6, head=0.45)),
    (0.47, dive_pose(-0.76, FLY - 0.08, ((0.05, -0.2, 0.7), (0.0, -0.3, 0.7)), 1.3, chest=0.3, neck=0.65, head=0.45)),  # land
    (0.58, dive_pose(-0.78, FLY - 0.08, ((0.05, -0.2, 0.7), (0.0, -0.3, 0.7)), 1.25, chest=0.32, neck=0.65, head=0.45)),  # slide, aiming
    (0.72, dive_pose(-0.5, -0.75, ((1.5, -2.3, 0.4), (1.2, -2.1, 0.4)), 0.5, chest=0.3, neck=0.3, head=0.2, hy=-0.1)),  # to the knees
    (0.86, dive_pose(-0.25, -0.35, ((1.0, -1.4, 0.3), (0.5, -1.0, 0.3)), 0.1, chest=0.25, hy=-0.05)),  # crouch
    (1.0, idle_pose(0, 0.0)),
]), loop=False)

# =========================================================================== shoot (recoil; additive in game)
SHOOT_BONES = ("chest", "shoulder_R", "upperarm_R", "forearm_R", "hand_R", "shoulder_L", "upperarm_L", "forearm_L", "hand_L")
act = bpy.data.actions.new("shoot")
act.use_fake_user = True
rig.animation_data.action = act
for f, kick in ((0, 0.0), (1, 1.0), (4, 0.0)):
    p = Pose()
    p["chest"] = (0.025 * kick, 0, 0)
    p["upperarm_R"] = (0.05 * kick, 0, 0)
    p["hand_R"] = (0.1 * kick, 0, 0)
    p["upperarm_L"] = (0.04 * kick, 0, 0)
    p["hand_L"] = (0.06 * kick, 0, 0)
    apply_pose(p)
    for b in SHOOT_BONES:
        rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=f)
ACTIONS.append(("shoot", act, 4))

# =========================================================================== pistol grip (additive in game)
# Frame 0 is the rest pose (the reference the game makes the clip additive against), frame 1 the pistol hold: both
# arms reach forward, the right hand's grip point on PISTOL_R, the left hand cupping it from below. The hands keep
# their rest orientation, so the gun hung on gun_mount stays level and pointing forward.
PISTOL_R = Vector((0.05, 0.47, 1.36))
PISTOL_L = PISTOL_R + Vector((-0.035, -0.01, -0.035))
act = bpy.data.actions.new("pistol")
act.use_fake_user = True
rig.animation_data.action = act
apply_pose(Pose())
for b in SHOOT_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=0)
bpy.ops.object.mode_set(mode="POSE")
for side, grip_rest, target, pole in (("R", GRIP_R, PISTOL_R, Vector((1.0, -0.4, -1.0))), ("L", GRIP_L, PISTOL_L, Vector((-1.0, 0.0, -1.2)))):
    ua, fa, hb = (rig.data.bones[f"{n}_{side}"] for n in ("upperarm", "forearm", "hand"))
    wrist_target = target - (grip_rest - hb.head_local)  # the grip point sits on the hand as in the rest pose
    elbow, wrist = two_bone(ua.head_local.copy(), wrist_target, ua.length, fa.length, pole)
    aim_bone(pbs[f"upperarm_{side}"], ua.head_local.copy(), elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, wrist)
    m = hb.matrix_local.copy()
    m.translation = wrist
    pbs[f"hand_{side}"].matrix = m
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode="OBJECT")
for b in SHOOT_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=1)
reach = (rig.pose.bones["hand_R"].head - Vector(rig.data.bones["hand_R"].head_local)).length
print(f"PISTOL hand_R moved {reach:.3f} m")
ACTIONS.append(("pistol", act, 1))


# =========================================================================== bare hands (additive in game)
def arm_to(side, wrist, pole, hand_dir=None):
    """In pose mode: the arm's wrist on `wrist` (armature space, from the rest shoulder), elbow toward `pole`."""
    ua, fa, hb = (rig.data.bones[f"{n}_{side}"] for n in ("upperarm", "forearm", "hand"))
    elbow, w = two_bone(ua.head_local.copy(), wrist, ua.length, fa.length, pole)
    aim_bone(pbs[f"upperarm_{side}"], ua.head_local.copy(), elbow)
    aim_bone(pbs[f"forearm_{side}"], elbow, w)
    d = (hand_dir or (w - elbow)).normalized()
    aim_bone(pbs[f"hand_{side}"], w, w + d * hb.length)


def arms_frame(frame, arms):
    """Keys the arm bones at `frame` with each arm placed by arm_to (others at rest)."""
    apply_pose(Pose())
    bpy.ops.object.mode_set(mode="POSE")
    for side, (wrist, pole, hand_dir) in arms.items():
        arm_to(side, Vector(wrist), Vector(pole), Vector(hand_dir) if hand_dir else None)
    bpy.ops.object.mode_set(mode="OBJECT")
    for b in SHOOT_BONES:
        rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=frame)


# Arms hanging loose, a little bent: frame 0 is the rest pose (the reference), frame 1 the hold.
HANG = {
    "R": ((0.215, 0.03, 0.99), (0.3, -1.0, 0.0), (0.02, 0.05, -1.0)),
    "L": ((-0.215, 0.03, 0.99), (-0.3, -1.0, 0.0), (-0.02, 0.05, -1.0)),
}
GUARD = {
    "R": ((0.13, 0.24, 1.38), (1.0, -0.2, -1.0), (0.0, 0.45, 1.0)),
    "L": ((-0.14, 0.3, 1.42), (-1.0, -0.2, -1.0), (0.0, 0.45, 1.0)),
}
CROSS = {"R": ((0.03, 0.66, 1.4), (1.0, 0.0, -1.0), (0.0, 1.0, 0.0)), "L": GUARD["L"]}
act = bpy.data.actions.new("unarmed")
act.use_fake_user = True
rig.animation_data.action = act
apply_pose(Pose())
for b in SHOOT_BONES:
    rig.pose.bones[b].keyframe_insert("rotation_quaternion", frame=0)
arms_frame(1, HANG)
ACTIONS.append(("unarmed", act, 1))

# A punch, made additive against its own first frame (the hanging arms): up into a guard, a right cross, back.
act = bpy.data.actions.new("punch")
act.use_fake_user = True
rig.animation_data.action = act
for f, arms in ((0, HANG), (3, GUARD), (6, CROSS), (9, GUARD), (16, HANG)):
    arms_frame(f, arms)
ACTIONS.append(("punch", act, 16))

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
for name, a, _ in ACTIONS:
    tr = rig.animation_data.nla_tracks.new()
    tr.name = name
    tr.strips.new(name, 0, a)
    tr.mute = True
bpy.ops.object.select_all(action="DESELECT")
for ob in (rig, body, mount, muzzle):
    ob.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_image_format="AUTO",
                          export_animations=True, export_animation_mode="NLA_TRACKS", export_frame_range=False,
                          export_anim_slide_to_zero=True, export_force_sampling=True)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")

# =========================================================================== previews: side view strip per clip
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
    cam.data.ortho_scale = 2.4
    scene.camera = cam
    view = os.environ.get("RIG_VIEW", "side")
    d = {"side": Vector((1, 0.15, 0.1)), "front": Vector((0.15, 1, 0.1)), "q": Vector((0.8, 0.8, 0.3))}[view].normalized()
    look = Vector((0, 0.3, 0.95))
    cam.location = look + d * 6
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
    for tr in rig.animation_data.nla_tracks:
        tr.mute = True
    only = os.environ.get("RIG_CLIPS")
    for name, a, frames in ACTIONS:
        if only and name not in only.split(","):
            continue
        rig.animation_data.action = a
        n = 6 if frames > 4 else 2
        for i in range(n):
            f = round(frames * i / (n - (0 if name in ("walk", "run", "crouch_walk", "idle", "crouch") else 1)))
            scene.frame_set(f)
            scene.render.filepath = os.path.join(PREVIEW, f"{name}_{i}.png")
            bpy.ops.render.render(write_still=True)
