"""
A runner's arms (spec 0029), keyed over an existing run clip: each arm swings from the shoulder, forward as the
opposite leg goes forward, elbow bent about 85 degrees, upper arm close to the side, forearm angled a little in.
Driven frame by frame by the legs' own swing, and turned with the chest. Shared by the Thomas, thug and pedestrian
rigs.

    armswing.swing(rig, ACTIONS, "run", sides={"L"})   # only the free hand (the other holds an umbrella)
"""

import math

import bpy
from mathutils import Vector


def _sag(v):
    return math.atan2(v.y, -v.z)  # 0 = straight down, + forward


def _aim(pb, head, tail):
    rest = pb.bone.matrix_local
    rest_dir = (rest.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = rest_dir.rotation_difference((tail - head).normalized())
    m = (q.to_matrix() @ rest.to_3x3()).to_4x4()
    m.translation = head
    pb.matrix = m
    bpy.context.view_layer.update()


def swing(rig, actions, name, sides=("R", "L"), swing=0.62, lead=0.08, bend=1.5, out=0.16, inward=0.3):
    sides = [s for s in ("R", "L") if s in sides]
    if not sides:
        return
    scene = bpy.context.scene
    pbs = rig.pose.bones
    act, frames = next((a, n) for nm, a, n in actions if nm == name)
    rig.animation_data.action = act
    arm_bones = [f"{b}_{s}" for s in sides for b in ("upperarm", "forearm", "hand")]
    lens = {b: rig.data.bones[b].length for b in arm_bones}
    # The legs' swing, scaled so the arms reach +-swing radians whatever the capture's stride.
    legs = []
    for f in range(frames + 1):
        scene.frame_set(f)
        legs.append(_sag(pbs["thigh_L"].tail - pbs["thigh_L"].head) - _sag(pbs["thigh_R"].tail - pbs["thigh_R"].head))
    norm = max(abs(v) for v in legs) or 1.0
    print(f"SWING {name} {''.join(sides)}: legs +-{math.degrees(norm / 2):.0f} deg")
    for f in range(frames + 1):
        scene.frame_set(f)
        thigh = {"L": legs[f] / norm, "R": -legs[f] / norm}
        chest = pbs["chest"].matrix.to_3x3() @ pbs["chest"].bone.matrix_local.to_3x3().inverted()
        for side in sides:
            sx, opp = (1, "L") if side == "R" else (-1, "R")
            a = lead + swing * thigh[opp]  # upper arm, from straight down; + forward
            up = chest @ Vector((sx * math.sin(out), math.sin(a), -math.cos(a))).normalized()
            fa = a + bend
            fore = chest @ Vector((-sx * inward, math.sin(fa), -math.cos(fa))).normalized()
            ua = pbs[f"upperarm_{side}"]
            sh = ua.head.copy()
            _aim(ua, sh, sh + up * lens[f"upperarm_{side}"])
            el = ua.tail.copy()
            _aim(pbs[f"forearm_{side}"], el, el + fore * lens[f"forearm_{side}"])
            wr = pbs[f"forearm_{side}"].tail.copy()
            hand_dir = (fore + chest @ Vector((0, 0, -0.35))).normalized()  # wrist relaxed, a touch down
            _aim(pbs[f"hand_{side}"], wr, wr + hand_dir * lens[f"hand_{side}"])
        for b in arm_bones:
            pbs[b].keyframe_insert("rotation_quaternion", frame=f)
