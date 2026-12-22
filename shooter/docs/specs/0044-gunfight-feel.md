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

## As built (2026-12-20): they hurt more

The user: "the enemies should take more damage… play slower and carefully". This is damage dealt to Thomas.
- `CONFIG.enemies.hurt`, about 1.6 times what it was:
  - pistol 14 (was 9), tommy 10 (was 6), knife 20 (was 12);
  - a round from far off does less: full damage to 12 m, down to 65 % at 35 m.
- Their aim (`CONFIG.enemies.aim`): base 0.5 − 0.014 a metre.
  - Walking −0.12 and crouched −0.15, so crouched and slow is the safest.
  - A sprint only −0.05.
  - Diving −0.35, and in the dark ×0.55, as before.
- The arena's waves deal 14 (was 8).
- Healing drops are up a little: syringe 0.22–0.26, medkit 0.07–0.10.
- The ambush men's sap and leg shots are unchanged: they take him alive.
- Played in game: Delancey's yard (six men), all taken from the gate with every shot aimed true.
  - At 1.8 times, crouched: he ended at 26 of 100.
  - At 1.6 times, crouched: he ended at 72.
  - At 1.6 times, standing in the open: he was at 2 of 100 after 67 s, with two men still up.
- Sparks and ricochet sounds skip the invisible walls too.
