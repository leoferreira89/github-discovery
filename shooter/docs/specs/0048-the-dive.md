# 0048 — The dive, remade

2026-12-19, the user's brief: the dive from scratch, his torso and arms moving with his aim. Slow motion stays a
separate thing.

- **Three parts** (`Player.divePhase`): `air` (off his feet, the way he was moving, until he lands), `prone` (flat on the
  ground, sliding to a stop; he stays down for as long as he aims or shoots, at least 0.3 s), `up` (getting to his feet,
  0.6 s). The four dive clips are no longer played through: the game sets where in the clip he is (`Motion.clipTime`),
  so the flight lasts as long as the real one (a drop off a ledge holds the flying pose) and the lying pose holds.
- **The aim** (`Motion.aim`, `thomas-model.ts`): with a gun out, the dive clip plays without its arm tracks
  (`dive:body`) and his arms are the standing aim's (`arms:idle`, `arms:idle_pistol`); then his spine (three bones) turns
  his chest onto the crosshair, up to 2 rad off the way his body flies, pitch included. The camera is free all through.
  Bare-handed the dive keeps its own arms.
- **On the ground** his body comes round after the aim once it is more than 1 rad off (3.5 rad/s), so he can cover
  every side from the floor.
- Measured in the game: chest and arm within about 10 degrees of the aim at 0.9, -0.9 and 1.6 rad off the jump, in the
  air and lying down.

## Later the same day (the user's notes after playing)

- **Aim limits.** The spine now gives 1 rad of twist (0.3 of a bend), his arms swing the rest from the shoulders (1.35 rad,
  2.5 when it is a bend: up over his head) and his head goes 0.45 rad of the way. In the air, diving forwards or
  sideways, the camera cannot turn more than 1.75 rad from the way his body faces (`airReach`); diving backwards it is
  free, and aiming behind him he leans back, tips his head back and points over it.
- **Getting up.** One Mixamo get-up per dive (`getup`, `getup_back`, `getup_left`, `getup_right`; thomas_rigged.py):
  from the stomach for the forward dive, a quick rise off his back for the backward one, and for the sideways ones a
  roll onto his stomach and up, the quarter turn unwound as he stands so he ends facing ahead. Their travel over the
  ground is in the rig's `motions` extra, not the clip: the game moves him by it (`Humanoid.rootMotion`), so his feet
  stay planted. Played at `getUpRate` (1.15): 1.3 to 1.6 s. Sources: tools/mocap/mixamo/thomas/Getting Up *.fbx.
- **Bare hands.** Nothing to aim: he does not stay down for the trigger, and a punch clicked in a dive is thrown as soon
  as he is on his feet.
- **The wind-up.** Before any dive he drops into a half squat for 0.2 s (`windUp`, phase `wind`: the crouch clip, blended
  part of the way), still drifting the way he will go, then springs off the ground.
- **Level in the air.** The sideways and backward dives tip him flat (90 degrees) by the time the forward dive has
  pitched 45 (`FLAT_FROM`, thomas_rigged.py), instead of copying its angle; on his back the spine's curl is 18 degrees,
  not 45. Measured: body 0 degrees from level on his side, 9 on his back, from 0.25 s into the clip.
- **On his back, the torso follows the aim.** Aiming down past his feet he sits up into it (the spine bends up to 0.6 rad:
  torso 28 degrees off the ground); aiming back over his head he lies straight (8 degrees) and his arms do the pointing
  (`AIM_BACK`).
- **A fix found on the way.** The mixer only writes a bone when its clip's value changes, so on a held pose each frame's
  aim turn was added to the last one and the limits did not hold. The aimed bones now go back to the clip's own value
  before each turn.
