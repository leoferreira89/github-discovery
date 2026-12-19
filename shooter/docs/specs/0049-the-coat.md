# 0049 — The coat's skirt

2026-12-19, the user: "Can you apply clothing physics to his jacket? When he runs the legs go through."

- **Why they went through.** The coat is one shell from the waist to below the knee, skinned to the hips and thighs
  (weights copied from the body Mixamo bound), so his shins swung through it.
- **The model** (thomas_rigged.py, `coat_skirt`): 8 chains of bones round him, children of the hips: `coat_<i>_a` at the
  waist, `_b` at mid thigh, `_c` a leaf at the hem. The skirt's 7,551 vertices are weighted to them by angle and height
  instead of to the legs (arms, hands and the trouser legs under the hem left alone). No clip keys them.
- **The game** (coat-sim.ts, called last in Thomas's `animate`): each chain is two points on strings. They hang, trail a
  little behind his movement (`follow` 0.82), are pulled back to the coat's own shape, and are pushed out of his thighs
  and shins (capsules) and off the floor; then the bones are pointed along the strings. 16 points: no Rapier bodies,
  nothing a frame would notice.
- Measured running (run_free, 70 frames): the points stay outside the leg capsules (worst 3 cm in, on the first
  frames; under 2 mm after).
- Not done: the thugs' coats; wind; the coat against walls and props.
