# 0028 · Arms that read as arms, and a still idle

Status: built 2026-12-13.

## The ask
Compared with Max Payne, Pierce's arms "morph" into his body. And: "the idle position of Pierce, I just want him to
stand still for now, maybe just breathing in and out a little bit."

## Why
- The skin weights gave a vertex to the arm only past a fixed distance from the centre, so the shoulder cap and the
  top of the sleeve stayed on the chest: a lowered arm left half its shoulder behind and seemed to come out of the
  middle of the coat.
- Four passes of neighbour smoothing blurred the arm into the torso.
- The bare-handed hang pressed the arms flat against the coat: dark on dark, one silhouette.

## What changed
- `thomas_rigged.py` and `pedestrian_rigged.py`: the arm starts at a slanted line through the armpit (|x| + z past
  the armpit), the shoulder cap included; two smoothing passes instead of four.
- Thomas's `idle` and `idle_free` are no longer the motion capture: he stands still and breathes (a 4 s breath in the
  spine, chest and head, the shoulders rising a little). Bare-handed, his arms hang a hand's width out from the coat
  (also the `unarmed` hang and the punch's start).
- Broader shoulders on Thomas: the shoulder cap and arm move out 3.5 cm in the mesh (fading in across the shoulder),
  the arm bones with them, and the bare-handed hang is wider to match.
- Rebuilt: `thomas_rigged.glb` and all 13 pedestrian and hotel models.

## Follow-up: shoulders in line with the body

- The widening no longer moves the shoulder joints (`BONE_W = 0`): moving them swung the front of the chest forward when the arm hung down. Only the mesh widens, and the head and the chest's front are left out of it.
- The hanging wrist sits under the shoulder (y −0.01 instead of +0.05), so the arm doesn't reach forward.
- The front of each shoulder is pushed 9 cm back (`SET_BACK`), so the shoulder sits in line with the chest instead of bulging over it.
