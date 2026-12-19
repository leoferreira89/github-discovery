# 0044 — Gunfight feel

2026-12-19. The user: "The shooting interaction with the enemies looks sloppy. I want it to be more fun and immersive."
No new assets and no new animation clips; everything reuses what the models already have.

## His shots

- **Headshots.** The head hit volume (`humanoid.ts`, `userData.head`) multiplies damage by `HEADSHOT.bullet` (2.5; one
  pistol round kills an ordinary man) or `HEADSHOT.pellet` (1.4 a pellet). It shows the gold critical hit marker and
  more blood.
- **Reeling.** A hit he lives through knocks a man off his aim (`Enemy.reel`): he gives ground along the shot and
  neither moves as he meant nor fires (`REEL`: bullet 0.38 s, head 0.6 s, shotgun 0.7 s and a harder shove). After it he
  can't be staggered again for 1.1 s, so automatic fire can't hold him helpless. Story guards (`GuardSystem.reel`) and
  the arena's enemies both do it.

## Their shots

- **Misses land.** `GameEngine.incoming` flies a miss on past Thomas to the first collider within 60 m: the tracer ends
  there, with the spark and the impact sound. (It used to spark in mid-air beside him.)
- **Near misses are heard.** A miss that passes within 2.6 m of the camera plays `SoundBank.whizz`, panned to the side
  it passed: a synthesized band of falling noise, no file.
- **Where it came from.** `damaged` events carry a `bearing`; the HUD draws a red arc on that side of the crosshair
  (`.damage-from`) for 0.9 s. The camera also takes a small kick.

## Not done

- No wind-up before a guard fires (it needs a clip), and their hits are still a dice roll, not a flying bullet.
- No use of cover by guards.
