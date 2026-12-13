# 0014 Blood

The user, 2026-12-12: "Add blood splash to gun shots."

All of this is in `Effects` (engine/effects.ts): `blood()`, `bloodPool()`, and the splat textures drawn on a canvas.

## When a bullet goes into a man

- **Mist:** a red puff at the wound.
- **Drops:** sprayed mostly out along the bullet, with a few coming back. Gravity pulls them down, and about a third
  leave a small spot where they land.
- **Wall splatter:** when there is a wall within 2.6 m behind him, a splatter lands on it, more often for a pistol
  round than for a shotgun pellet.
- **How much:** a shotgun pellet sprays less than a pistol round, and a critical hit sprays the most.

## Men going down

- A man who is shot dead leaves a pool spreading under him.
- A takedown leaves one too.

## Thomas

When the Eye's men hit Thomas, his blood sprays out along their shot.

## Limits

- At most 160 drops in flight and 90 splats.
- The oldest splat goes first.
- All of them are cleared on a new run.
