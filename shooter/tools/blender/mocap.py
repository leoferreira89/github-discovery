"""
Motion capture onto our rigs (spec 0024): CMU Graphics Lab BVH clips (tools/mocap/cmu, mocap.cs.cmu.edu; free to use in
products, not to resell as data) retargeted by joint positions.

Our rigs (thomas_rigged.py, thug_rigged.py, ...) share one skeleton: Blender Z up, facing +Y, right hand on +X, bones
hips/spine/chest/neck/head, shoulder/upperarm/forearm/hand_{R,L}, thigh/shin/foot_{R,L}. The CMU skeleton differs in
proportions and rest pose, so nothing is copied as rotations: for every output frame each of our bones is aimed along
the matching CMU limb (head joint -> tail joint), hips and chest also turned to the CMU pelvis and shoulder lines (so
the hips sway and the chest counters them). One cycle is cut from the take, turned to face +Y, scaled by leg length,
made to loop exactly (the end eased back onto the start), and kept in place: the distance it covers is returned as the
stride (metres per cycle), which the game uses to match the feet to the ground speed.

Mixamo FBX files (tools/mocap/mixamo, mixamo.com; free to use in games, not to resell as files) load the same way:
their joints are renamed to the CMU names, and as each is already one looping cycle, kind="loop" takes it whole.

Arms are left alone by default (arms=False; or name the sides that swing): the rigs hold guns, and the game lays its arm holds (pistol, unarmed,
relaxed) over the base clips as deltas from the rest pose.

    import mocap
    stride = mocap.retarget(rig, "tools/mocap/cmu/16_15.bvh", "walk", kind="cycle", fps=30)
"""

import math
import os

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
CMU = os.path.join(HERE, "..", "mocap", "cmu")
MIXAMO = os.path.join(HERE, "..", "mocap", "mixamo")
# Mixamo joint -> CMU joint, where the names differ (the rest match once the "mixamorig:" prefix is gone).
MIXAMO_AS_CMU = {"Spine2": "Spine1", "Spine1": "_spine_mid", "Neck": "Neck1"}

# Our bone: (CMU joint at its head, CMU joint at its tail). A joint ending in "/end" is that bone's tail.
LIMBS = {
    "spine": ("Spine", "Spine1"),
    "chest": ("Spine1", "Neck1"),  # CMU's Neck joint sits right on Spine1: Neck1 is the base of the neck
    "neck": ("Neck1", "Head"),
    "head": ("Head", "Head/end"),
    "thigh_R": ("RightUpLeg", "RightLeg"),
    "shin_R": ("RightLeg", "RightFoot"),
    "foot_R": ("RightFoot", "RightToeBase"),
    "thigh_L": ("LeftUpLeg", "LeftLeg"),
    "shin_L": ("LeftLeg", "LeftFoot"),
    "foot_L": ("LeftFoot", "LeftToeBase"),
    "shoulder_R": ("RightShoulder", "RightArm"),
    "upperarm_R": ("RightArm", "RightForeArm"),
    "forearm_R": ("RightForeArm", "RightHand"),
    "hand_R": ("RightHand", "RightHand/end"),
    "shoulder_L": ("LeftShoulder", "LeftArm"),
    "upperarm_L": ("LeftArm", "LeftForeArm"),
    "forearm_L": ("LeftForeArm", "LeftHand"),
    "hand_L": ("LeftHand", "LeftHand/end"),
}
ARMS = {b for b in LIMBS if b.split("_")[0] in ("shoulder", "upperarm", "forearm", "hand")}
# Parents before children, so each bone is aimed after the one it hangs from.
ORDER = ["spine", "chest", "neck", "head", "thigh_R", "shin_R", "foot_R", "thigh_L", "shin_L", "foot_L",
         "shoulder_R", "upperarm_R", "forearm_R", "hand_R", "shoulder_L", "upperarm_L", "forearm_L", "hand_L"]


def load(path):
    """Every joint's world position at every frame of a BVH take: ({joint: [Vector]}, frame time in seconds)."""
    before = set(bpy.data.objects)
    active = bpy.context.view_layer.objects.active
    mode = active.mode if active else "OBJECT"
    if active and mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    scene = bpy.context.scene
    fbx = path.lower().endswith(".fbx")
    if fbx:
        bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=False, automatic_bone_orientation=False)
        ft = scene.render.fps_base / scene.render.fps
    else:
        bpy.ops.import_anim.bvh(filepath=path, global_scale=1.0, frame_start=0, use_fps_scale=False,
                                rotate_mode="NATIVE", axis_forward="-Z", axis_up="Y")
        with open(path, encoding="utf-8") as fh:
            ft = next(float(l.split(":")[1]) for l in fh if l.startswith("Frame Time"))
    new = [o for o in bpy.data.objects if o not in before]
    src = next(o for o in new if o.type == "ARMATURE")
    act = src.animation_data.action
    f0, f1 = (int(v) for v in act.frame_range)

    def jname(n):
        n = n.split(":")[-1]
        return MIXAMO_AS_CMU.get(n, n) if fbx else n

    joints = {jname(pb.name): [] for pb in src.pose.bones}
    joints.update({f"{jname(pb.name)}/end": [] for pb in src.pose.bones})
    mw = src.matrix_world
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        for pb in src.pose.bones:
            joints[jname(pb.name)].append(mw @ pb.head)
            joints[f"{jname(pb.name)}/end"].append(mw @ pb.tail)
    if fbx:  # its end joints are bones of their own
        for end, of in (("HeadTop_End", "Head"), ("RightToe_End", "RightToeBase"), ("LeftToe_End", "LeftToeBase")):
            if end in joints:
                joints[f"{of}/end"] = joints[end]
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    # Put things back as the caller had them (the import made the take active, and in object mode).
    if active:
        bpy.context.view_layer.objects.active = active
        active.select_set(True)
        if mode != "OBJECT":
            bpy.ops.object.mode_set(mode=mode)
    return joints, ft


# Our rigs' right, in the rest pose (they face +Y).
RIGHT = Vector((1, 0, 0))


def _flat(v):
    return Vector((v.x, v.y, 0.0))


def find_cycle(j, ft, period_guess):
    """One full gait cycle (left heel strike to the next) near the middle of the take: (first, last) frame."""
    n = len(j["Hips"])
    travel = _flat(j["Hips"][-1] - j["Hips"][0]).normalized()
    fwd = [(j["LeftFoot"][i] - j["Hips"][i]).dot(travel) for i in range(n)]
    gap = int(period_guess / ft * 0.35)
    # Short takes (the runs are ~1.5 s): a peak may sit near an edge, as long as it tops what there is around it.
    peaks = [i for i in range(3, n - 3) if fwd[i] == max(fwd[max(0, i - gap):i + gap + 1])]
    pairs = [(a, b) for a, b in zip(peaks, peaks[1:]) if 0.6 < (b - a) * ft / period_guess < 1.6]
    if not pairs:
        raise RuntimeError(f"no gait cycle found (peaks {peaks})")
    return min(pairs, key=lambda p: abs((p[0] + p[1]) / 2 - n / 2))


def find_still(j, ft, seconds):
    """The stillest, most upright stretch of `seconds`: (first, last) frame."""
    hips = j["Hips"]
    w = int(seconds / ft)
    best, at = None, 0
    for a in range(0, len(hips) - w, max(1, w // 8)):
        move = sum((_flat(hips[i + 1] - hips[i])).length for i in range(a, a + w, 4))
        drift = _flat(hips[a + w] - hips[a]).length
        # Standing up straight, not bent over (a bus-stop take has him leaning to look down the road).
        lean = sum(1 - (j["Neck1"][i] - hips[i]).normalized().z for i in range(a, a + w, 8)) / (w / 8)
        cost = move + drift * 3 + lean * 400
        if best is None or cost < best:
            best, at = cost, a
    return at, at + w


def _frame(up, lat):
    """An orthonormal basis with Y along `up` and X as near `lat` as fits (our bones: Y along the bone, X to the right)."""
    y = up.normalized()
    x = (lat - y * lat.dot(y)).normalized()
    z = x.cross(y)
    return Matrix((x, y, z)).transposed()


def mirrored(j):
    """The take mirrored left to right (x flipped, Left and Right joints swapped): a strafe right becomes a strafe left."""
    swap = lambda n: n.replace("Right", "\0").replace("Left", "Right").replace("\0", "Left")
    return {swap(n): [Vector((-p.x, p.y, p.z)) for p in ps] for n, ps in j.items()}


def retarget(rig, path, name, kind="cycle", fps=30, period_guess=1.1, seconds=3.0, arms=False, actions=None,
             crouch=0.0, mirror=False):
    """Keys action `name` on `rig` from the BVH take at `path`; returns the stride (m per cycle; 0 for 'still').
    kind 'cycle' cuts one gait cycle; 'still' the quietest `seconds` (an idle); 'loop' takes it whole (Mixamo);
    'tail' the last half second, held (where a transition ends up: stand to crouch); 'air' only the frames with both
    feet off the ground (a jump: the game does the takeoff, the rise and the landing; the hips stay at their height).
    `actions` gets (name, act, frames).
    `arms`: False (leave them), True (both), or the sides to move, e.g. {"L"} (the other hand holds something)."""
    sides = {"R", "L"} if arms is True else set(arms or ())
    j, ft = load(path)
    if mirror:
        j = mirrored(j)
    n = len(j["Hips"])
    if kind == "loop":  # already one cycle (Mixamo): the whole take
        a, b = 0, n - 1
    elif kind == "once":  # a one-off move (punch, shot): the whole take, not looped
        a, b = 0, n - 1
    elif kind == "tail":
        a, b = max(0, n - 1 - round(0.5 / ft)), n - 1
    elif kind == "air":
        feet = [min(j["LeftToeBase"][i].z, j["RightToeBase"][i].z) for i in range(n)]
        up = [i for i in range(n) if feet[i] > min(feet) + 0.08]
        a, b = max(0, up[0] - 1), min(n - 1, up[-1] + 1)
    else:
        a, b = find_cycle(j, ft, period_guess) if kind == "cycle" else find_still(j, ft, seconds)
    span = (b - a) * ft
    frames = max(2, round(span * fps))

    # Facing: the pelvis line (left hip -> right hip) is our +X; turn the take about Z so it is.
    lat = Vector()
    for i in range(a, b + 1):
        lat += _flat(j["RightUpLeg"][i] - j["LeftUpLeg"][i])
    yaw = math.atan2(lat.y, lat.x)
    turn = Matrix.Rotation(-yaw, 3, "Z")

    # Scale by leg length (hip to ankle), ours over theirs.
    bones = rig.data.bones
    ours = (bones["thigh_R"].tail_local - bones["thigh_R"].head_local).length + \
           (bones["shin_R"].tail_local - bones["shin_R"].head_local).length
    theirs = (j["RightLeg"][a] - j["RightUpLeg"][a]).length + (j["RightFoot"][a] - j["RightLeg"][a]).length
    s = ours / theirs

    def at(joint, t):
        """Joint position (ours: turned, scaled, relative to the hips' start) at time t seconds into the cut."""
        x = a + t / ft
        i = min(int(x), b - 1)
        u = x - i
        p = j[joint][i].lerp(j[joint][i + 1], u)
        return turn @ ((p - j["Hips"][a]) * s)

    looped = kind not in ("air", "once")
    root0, root1 = at("Hips", 0), at("Hips", span)
    drift = _flat(root1 - root0)
    stride = drift.length if kind in ("cycle", "loop") else 0.0
    print(f"MOCAP {name}: travels ({drift.x:+.2f}, {drift.y:+.2f}) m per cycle (+x his right, +y forward)")

    # Ground: the lowest the ankles go in the cut lands on our rest ankle height.
    ankle_rest = bones["foot_R"].head_local.z
    low = min(min(at("RightFoot", k * span / frames).z, at("LeftFoot", k * span / frames).z) for k in range(frames + 1))
    if kind == "air":  # in the air nothing touches the ground: the hips keep the take's height at its start
        low = min(at("RightFoot", 0).z, at("LeftFoot", 0).z)
    lift = ankle_rest - bones["hips"].head_local.z - low - crouch

    def pose_at(t):
        """Every joint relative to the hips, eased so the cut loops; and the hips' own place (in place, looping)."""
        k = t / span
        root = at("Hips", t)
        place = root - drift * k - Vector((root0.x, root0.y, 0))
        if looped:  # the loop seam: the hips differ at the end by (end - start); ease that out along the cut
            seam = (at("Hips", span) - drift) - at("Hips", 0)
            place -= seam * k
        if kind == "air":
            place.z = 0.0
        rel = {}
        for jn in {jj for pair in LIMBS.values() for jj in pair} | {"Hips"}:
            d0 = at(jn, 0) - at("Hips", 0)
            d1 = at(jn, span) - at("Hips", span)
            rel[jn] = at(jn, t) - root + ((d0 - d1) * k if looped else Vector())
        return place, rel

    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    pbs = rig.pose.bones
    hips_head = bones["hips"].head_local.copy()
    hips_rest = bones["hips"].matrix_local.to_3x3()

    for f in range(frames + 1):
        t = f / frames * span if f < frames or not looped else 0.0  # loops: last frame = first, exactly
        place, rel = pose_at(t)
        for pb in pbs:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        bpy.context.view_layer.update()
        # Hips: placed and turned to the pelvis (up the lower back, across the hip joints).
        hips_at = Vector((0, 0, hips_head.z)) + Vector((place.x, place.y, place.z + lift))
        hips_up = rel["Spine"] - rel["Hips"]
        hips_lat = rel["RightUpLeg"] - rel["LeftUpLeg"]
        m = _frame(hips_up, hips_lat) @ _frame(hips_rest @ Vector((0, 1, 0)), RIGHT).inverted() @ hips_rest
        pbs["hips"].matrix = Matrix.Translation(Vector((hips_head.x, hips_head.y, 0)) + hips_at) @ m.to_4x4()
        bpy.context.view_layer.update()
        for bn in ORDER:
            if bn in ARMS and bn[-1] not in sides:
                continue
            h, tl = LIMBS[bn]
            d = rel[tl] - rel[h]
            pb = pbs[bn]
            rest = bones[bn].matrix_local.to_3x3()
            if bn in ("spine", "chest"):
                lat_src = (rel["RightArm"] - rel["LeftArm"]) if bn == "chest" else \
                          (rel["RightArm"] - rel["LeftArm"] + rel["RightUpLeg"] - rel["LeftUpLeg"])
                m = _frame(d, lat_src) @ _frame(rest @ Vector((0, 1, 0)), RIGHT).inverted() @ rest
            else:
                q = (rest @ Vector((0, 1, 0))).rotation_difference(d.normalized())
                m = q.to_matrix() @ rest
            mm = m.to_4x4()
            mm.translation = pb.head  # connected bones keep their head where the parent puts it
            pb.matrix = mm
            bpy.context.view_layer.update()
        for pb in pbs:
            pb.keyframe_insert("rotation_quaternion", frame=f)
        pbs["hips"].keyframe_insert("location", frame=f)
    if actions is not None:
        actions.append((name, act, frames))
    print(f"MOCAP {name}: {os.path.basename(path)} frames {a}-{b} ({span:.2f}s -> {frames} @ {fps}fps) "
          f"stride {stride:.3f} m, scale {s:.4f}")
    return stride
