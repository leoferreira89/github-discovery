# 0046 — Healing, the pockets page, and how thugs move

2026-12-19, from the user's notes after playing.

## Healing

- **No healing by itself.** `Player.update` no longer regenerates (the `regenDelay` / `regenPerSecond` config is gone).
  A new level still fills his health and a point of Vitality still gives 15 (spec 0013).
- **Two things heal him** (`HEALS` in `loot.ts`): a **syringe** (X, 2 s, 20% of full health) and a **medkit** (H, 5.5 s,
  45%). While he uses one (`GameEngine.tending`, `Player.tending`) he can walk but not run, dive, shoot, reload, throw
  or do a takedown; the crosshair becomes a green ring that fills, with the item's name under it. The health comes at
  the end. A hit doesn't interrupt it.
- Loot: a body has a syringe 16–20% of the time and a medkit 5–7% (it was a 12–15% instant medkit worth 40). Morelli
  sells a syringe for $6 and a medkit for $14. The dock's dev start gives 2 syringes and 1 medkit.

## The pockets page

The case file (Tab) has a second spread: POCKETS (cash, syringes, medkits, rocks, knuckles, each with its key and what it
does) on the left, GUNS (loaded and spare rounds, which is in hand) and EVIDENCE (the clues so far) on the right. The
corner button or the arrow keys turn the page; the sheets swing in from the spine. The engine sends a `pockets` event
when the file opens or the game pauses.

## Thugs

- **Shaking.** `Enemy.motion` now picks the gait from how he really moved since the last frame against where his body
  faces, with the velocity smoothed and each gait held at least 0.22 s. A gait's playback rate is kept between 0.55x and
  1.7x. (It used to switch between idle, walk and run on the raw speed of each frame.)
- **Gun to the left.** The rifle walk and the run carry the gun across the chest. A gunman who has Thomas in sight
  (`Humanoid.setAiming`) now plays the gait's legs only (`legs:<gait>`) under an `aim` layer: the idle, which is his
  aiming stance, from the spine up. In sight he steps at 2 m/s (it was 2.4, which was a run); out of sight he runs.
- **New clips**: `strafe_l`, `strafe_r`, `walk_back` on all four thugs, borrowed from Thomas's Mixamo set (pistol, big
  gun and no gun versions) by `mixamo_rigged.py`, which scales the hips keys to each man's legs (`BORROWED`). A man
  reeling from a hit now backs off with the back step.
- The models before this are in the session scratchpad (`glb_backup/`); `git checkout public/models/thug_*.glb` also
  restores them.
