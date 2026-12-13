# Spec 0006 — Physics engine (Rapier)

- **Status:** Done
- **Related:** [Spec 0001](0001-third-person-shooter-prototype.md), [Spec 0004](0004-delancey-street.md), [Spec 0005](0005-enemy-thugs.md)

## Goal

Real physics for movement and loose objects, so characters slide along cover and props can be pushed and shot around.

## Requirements

- **PH-1** Rapier (`@dimforge/rapier3d-compat`) runs the world. It loads in its own lazy chunk, so the first page load does not grow; until it is ready the old box collision is used.
- **PH-2** Every static collision box (buildings, fences, end walls, lamps, cars, barricades, stacked crates, …) is a fixed cuboid, plus a ground slab.
- **PH-3** The player and each living enemy are kinematic capsules moved by Rapier's character controller: they slide along walls, step up ledges to `physics.stepHeight`, snap to the ground and block each other. A dead enemy's capsule is removed at once.
- **PH-4** Trash cans, oil drums and loose crates (`LOOSE_PROPS`) are dynamic bodies with mass. Characters push them by walking into them; a bullet gives `physics.bulletImpulse` at the hit point along the shot, so cans tip and roll.
- **PH-5** Loose props have no static collision box. Enemy line of sight and enemy projectiles still use the static boxes only.

## Not in scope (yet)

- Ragdolls for dead thugs (they keep their death clip).
- Cars and other heavy scenery moving.
- Enemy shots hitting loose props.

## Checklist

- [x] `physics.ts`: world, static boxes, loose props, character capsules, bullet shove, per-frame step.
- [x] Player and enemies moved by the character controller; separation pass kept only as the fallback.
- [x] Loose crates added near both crate stacks; cans, drums and crates are physics bodies.
- [x] Tests: wall stop and grounding, pushing a prop, a bullet knocking a can over, no static boxes for loose props.
- [x] In game: Thomas stopped at a barricade and pushed a crate about 0.8 m; no console errors.
- [x] `pnpm test`, `pnpm lint`, `pnpm build` pass. The physics chunk is 4.3 MB (1.2 MB gzipped), loaded after the game starts.
