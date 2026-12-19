# 0050 — Hit reactions on living thugs

2026-12-19, the user: "Hit reactions on living thugs. Do that."

- A hit that does not kill throws the part of him it landed on (hit-react.ts): the bone segment nearest the bullet's
  end point is turned about its joint the way a push there would turn it, its parent takes 45% of it, and a damped
  spring brings both back in about 0.3 s. On top of the clip he is playing and of the all-over `hit` flinch.
- Parts: spine (3), neck, head, shoulders, upper arms, forearms, thighs, shins; arms and head give most, the lower
  spine least. At most 0.75 rad.
- Fed by `Enemy.hit(damage, blow)`: bullets (force 1), buckshot (1.6), a punch to the jaw (1.1).
- No physics bodies: a few bone turns per struck man, and nothing at all when nobody has just been hit.
- Measured on a standing gunner (force 1, before the kick was eased from 9 to 6.5): head 15 cm at its top, back in
  0.3 s; a knee 21 cm at the foot, back in 0.3 s.
- Not done: Thomas himself; ragdoll knock-downs that get up again.
