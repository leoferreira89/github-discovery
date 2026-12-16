"""
Clips Mixamo had none of for us (2026-12-16), keyed over a Mixamo clip of the same rig by mixamo_rigged.py
(--keyed=name:base:kind,...): the base clip plays underneath, looped, and each frame gets the kind's changes on top,
the arms by IK (blended in by the constraint's influence, so they leave and come back to the base clip exactly) and
the spine and head turned about world axes. Kinds:

  drink    once, 5 s: the right hand brings the glass to the mouth, the head tips back, and down again
  talk     loop, 8 s: both hands gesture in front of the chest (sitting or standing), the head nods and turns
  nod      once, 2 s: a listener's nods
  look     once, 4 s: the head turns to one side (the door) and back
  drunk    loop, 8 s: the upper body sways, the head lolls
  hiccup   once, 1.5 s: over drunk: a jolt of the shoulders and head
  stumble  once, 3 s: over drunk: a lurch forward and to the side, caught
  wipe     once, 7 s: leaning over the counter, the right hand wipes circles, the left on the counter's edge
  hold     loop: the base clip with the right hand held in front of the belly, a glass in it

Any kind + "_hold" (drink_hold, talk_hold, nod_hold, drunk_hold, ...) keeps the right hand holding the glass: the
drink lifts it from there and back, the talk gestures with the left hand only.
"""

import math

import bpy
from mathutils import Matrix, Quaternion, Vector

FWD, RIGHT, UP = Vector((0, 1, 0)), Vector((1, 0, 0)), Vector((0, 0, 1))
LENGTH = {"hold": 120, "drink": 150, "talk": 240, "nod": 60, "look": 120, "drunk": 240, "hiccup": 45, "stumble": 90, "wipe": 210}


def smooth(a, b, v):
    t = min(max((v - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def ramp(t, t_in, t_hold, t_out, t_end):
    """0 before t_in, up to 1 by t_hold, 1 until t_out, back to 0 by t_end (seconds)."""
    return smooth(t_in, t_hold, t) * (1 - smooth(t_out, t_end, t))


def hold_point(chest, s):
    """Where the right wrist holds a glass: in front of the belly, a little to the right."""
    return chest + FWD * (0.27 * s) - UP * (0.36 * s) + RIGHT * (0.13 * s)


def hold_pole(shoulder, s):
    return shoulder + RIGHT * (0.5 * s) - UP * (0.4 * s) - FWD * (0.25 * s)


def build(ctx, name, base_act, kind, height):
    rig, scene, B, use = ctx["rig"], ctx["scene"], ctx["B"], ctx["use"]
    holding = kind == "hold" or kind.endswith("_hold")
    kind = kind[: -len("_hold")] if kind.endswith("_hold") else kind
    pbs = rig.pose.bones
    mw = rig.matrix_world
    rot_w = mw.to_3x3().normalized()
    rot_a = rot_w.inverted()
    s = height / 1.8
    L = LENGTH[kind]
    fps = scene.render.fps

    def turn(bone, axis, ang):
        """Turns a bone about a world axis through its head."""
        if abs(ang) < 1e-5:
            return
        pb = pbs[bone]
        r = rot_a @ Matrix.Rotation(ang, 3, axis) @ rot_w
        m = pb.matrix.copy()
        n = (r @ m.to_3x3()).to_4x4()
        n.translation = m.translation
        pb.matrix = n
        bpy.context.view_layer.update()

    def head_w(bone):
        return mw @ pbs[bone].head

    # IK on both arms (constraints off until a kind turns them up).
    iks = {}
    for side, sx in (("Right", 1), ("Left", -1)):
        t = bpy.data.objects.new(f"ik_t_{side}", None)
        pl = bpy.data.objects.new(f"ik_pole_{side}", None)
        scene.collection.objects.link(t)
        scene.collection.objects.link(pl)
        c = pbs[B(f"{side}ForeArm")].constraints.new("IK")
        c.target, c.pole_target, c.chain_count = t, pl, 2
        c.pole_angle = math.radians(-90 if sx > 0 else -90)
        c.influence = 0
        iks[side] = (t, pl, c, sx)

    def reach(side, target, w, pole=None):
        t, pl, c, sx = iks[side]
        sh = head_w(B(f"{side}Arm"))
        t.location = target
        pl.location = pole if pole is not None else sh + RIGHT * (0.45 * s * sx) - UP * (0.55 * s) - FWD * (0.1 * s)
        c.influence = max(0.0, min(1.0, w))

    use(base_act)
    f0, f1 = (int(round(v)) for v in base_act.frame_range)
    n = max(f1 - f0, 1)
    names = [pb.name for pb in pbs]
    frames = []
    glass_up = None
    for f in range(L + 1):
        t = f / fps
        u = f / L  # 0..1 over the clip, for loops
        for _, _, c, _ in iks.values():
            c.influence = 0
        scene.frame_set(f0 + (f % n))
        bpy.context.view_layer.update()
        chest = head_w(B("Spine2"))
        hold_at = hold_point(chest, s)
        if holding:
            reach("Right", hold_at, 1.0, hold_pole(head_w(B("RightArm")), s))

        if kind == "drink":
            w = ramp(t, 0.3, 1.4, 3.2, 4.3)
            mouth = head_w(B("Head")) + FWD * (0.12 * s) + UP * (0.05 * s)
            wrist = mouth - UP * (0.13 * s) - FWD * (0.03 * s) + RIGHT * (0.05 * s)
            turn(B("Spine2"), RIGHT, math.radians(4) * w)
            turn(B("Head"), RIGHT, math.radians(14) * smooth(1.2, 2.2, t) * (1 - smooth(2.8, 3.8, t)))
            pole = head_w(B("RightArm")) + RIGHT * 0.35 * s - UP * 0.5 * s + FWD * 0.15 * s
            if holding:
                # The glass rises above the hand: the wrist stays lower and out, so its rim meets the lips.
                wrist = mouth - UP * (0.1 * s) + FWD * (0.03 * s) + RIGHT * (0.03 * s)
                reach("Right", hold_at.lerp(wrist, w), 1.0, pole)
            else:
                reach("Right", wrist, w, pole)
        elif kind in ("talk",):
            a = 2 * math.pi * u
            w = 0.75 + 0.25 * math.sin(a * 2 + 0.7)
            for side, sx, ph in (("Right", 1, 0.0), ("Left", -1, 1.9)):
                if holding and side == "Right":
                    continue
                g = math.sin(a * 3 + ph) * 0.5 + math.sin(a * 5 + ph * 1.7) * 0.3
                target = (chest + FWD * ((0.32 + 0.06 * g) * s) - UP * ((0.22 - 0.07 * math.sin(a * 4 + ph)) * s)
                          + RIGHT * (sx * (0.2 + 0.07 * g) * s))
                reach(side, target, w * (0.85 if sx < 0 else 1.0))
            turn(B("Head"), RIGHT, math.radians(4) * math.sin(a * 6))
            turn(B("Head"), UP, math.radians(7) * math.sin(a * 2 + 0.4))
            turn(B("Spine2"), UP, math.radians(4) * math.sin(a * 2))
        elif kind == "nod":
            turn(B("Head"), RIGHT, -math.radians(9) * math.sin(math.pi * 2 * smooth(0.1, 1.6, t)) * (1 - smooth(1.5, 2.0, t)))
        elif kind == "look":
            w = ramp(t, 0.2, 1.0, 2.6, 3.6)
            turn(B("Neck"), UP, math.radians(18) * w)
            turn(B("Head"), UP, math.radians(22) * w)
        elif kind in ("drunk", "hiccup", "stumble"):
            a = 2 * math.pi * ((f % LENGTH["drunk"]) / LENGTH["drunk"])
            turn(B("Spine"), FWD, math.radians(5) * math.sin(a))
            turn(B("Spine"), RIGHT, -math.radians(5) + math.radians(2) * math.sin(a * 2 + 1))
            turn(B("Spine2"), FWD, math.radians(3) * math.sin(a - 0.6))
            turn(B("Head"), FWD, math.radians(8) * math.sin(a - 1.3))
            turn(B("Head"), RIGHT, -math.radians(6) + math.radians(4) * math.sin(a * 2 - 0.4))
            if kind == "hiccup":
                j = math.exp(-((t - 0.3) ** 2) / 0.006)
                turn(B("Spine2"), RIGHT, math.radians(5) * j)
                turn(B("LeftShoulder"), FWD, math.radians(9) * j)
                turn(B("RightShoulder"), FWD, -math.radians(9) * j)
                turn(B("Head"), RIGHT, math.radians(10) * j)
            if kind == "stumble":
                lurch = math.sin(math.pi * smooth(0.2, 2.6, t))
                turn(B("Spine"), RIGHT, -math.radians(13) * lurch)
                turn(B("Spine"), FWD, math.radians(9) * lurch)
                for side, sx in (("Right", 1), ("Left", -1)):
                    if holding and side == "Right":
                        continue
                    reach(side, chest + FWD * 0.35 * s + RIGHT * sx * 0.38 * s - UP * 0.1 * s, 0.7 * lurch)
        elif kind == "wipe":
            w = ramp(t, 0.2, 1.0, 5.8, 6.8)
            turn(B("Spine"), RIGHT, -math.radians(14) * w)
            turn(B("Head"), RIGHT, math.radians(8) * w)
            spin = 2 * math.pi * t / 1.6
            base = Vector((chest.x, chest.y, 0)) + FWD * 0.45 * s + RIGHT * 0.1 * s
            wr = base + Vector((math.cos(spin) * 0.11, math.sin(spin) * 0.07, 1.13))
            reach("Right", wr, w)
            reach("Left", Vector((chest.x, chest.y, 1.14)) + FWD * 0.4 * s - RIGHT * 0.26 * s, w * 0.9)
        bpy.context.view_layer.update()

        # The arms where IK put them, as plain rotations: freeze, turn the constraints off, set them back.
        held = {}
        for side, (_, _, c, _) in iks.items():
            if c.influence > 0:
                held[side] = (pbs[B(f"{side}Arm")].matrix.copy(), pbs[B(f"{side}ForeArm")].matrix.copy())
        for _, _, c, _ in iks.values():
            c.influence = 0
        bpy.context.view_layer.update()
        for side, (mu, mf) in held.items():
            pbs[B(f"{side}Arm")].matrix = mu
            bpy.context.view_layer.update()
            pbs[B(f"{side}ForeArm")].matrix = mf
            bpy.context.view_layer.update()
        if holding:
            # The glass stays upright (it is set upright in the hand at frame 0), and tips to the lips in a drink.
            hand = pbs[B("RightHand")]
            rh = (mw @ hand.matrix).to_quaternion()
            if glass_up is None:
                glass_up = rh.inverted() @ UP
            want = UP.copy()
            if kind == "drink":
                tip = smooth(1.3, 2.0, t) * (1 - smooth(2.9, 3.7, t))
                want = UP.lerp((UP * 0.5 - FWD * 0.86).normalized(), tip).normalized()
            q = (rh @ glass_up).rotation_difference(want)
            if q.angle > 1e-4:
                turn(B("RightHand"), q.axis, q.angle)
        frames.append({nm: (pbs[nm].rotation_quaternion.copy(), pbs[nm].location.copy()) for nm in names})

    for side, (t, pl, c, _) in iks.items():
        pbs[B(f"{side}ForeArm")].constraints.remove(c)
        bpy.data.objects.remove(t, do_unlink=True)
        bpy.data.objects.remove(pl, do_unlink=True)

    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot"):
        try:
            rig.animation_data.action_slot = act.slots.new(id_type="OBJECT", name=rig.name) if not act.slots else act.slots[0]
        except Exception:  # older Blender: no slots
            pass
    hips = B("Hips")
    for f, pose in enumerate(frames):
        for nm in names:
            q, loc = pose[nm]
            pb = pbs[nm]
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=f)
            if nm == hips:
                pb.location = loc
                pb.keyframe_insert("location", frame=f)
    print(f"KEYED {name}: {kind} over {base_act.name}, {L} frames")
    return act
