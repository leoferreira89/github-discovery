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

## As built (2026-12-20)

From the user's notes of 2026-12-20.

- **Thugs shaking as they walk.** The ground was one 3 km Rapier slab. The character controller lost it under a capsule on
  alternate frames, worst far from the origin (the dock is at x 600). A walking man sank 5–9 cm and was lifted back
  out, every other frame. The ground is now 50 m tiles where the maps are, with a safety slab a metre under them. No
  static box is longer than 50 m (longer ones are cut). A sunk capsule is lifted to the controller's skin (2 cm), not
  flush. Measured on the dock: the head's frame-to-frame jumps over 3 cm went from 67 in 4 s to 0
  (`physics.spec.ts`, "keeps a walking thug level").
- **Map edges.** Boxes marked `sky` (Delancey's invisible end walls, the dock's wall, edges, fences, sheds and boat,
  the Whitlock's edges and alley ends) are 60 m tall for the capsules only. Bullets and sight still see them at their
  own height. Shut gate barriers are 60 m tall too. `map/map-bounds.ts` puts four 60 m walls round the dock and the
  Whitlock block. In game, a sprint and double jump off the quay-side truck reaches 5.5 m and still stops at the edge.
- **Blood.** Boxes marked `unseen` (the invisible walls) tag their raycast proxies. `wallToBleedOn` (effects.ts) keeps
  splats off those and off the lamps' glass hit boxes. The drops still fall to the floor.
- **The dead falling** (ragdoll.ts). There is no death clip before the ragdoll and no second physics step. The real
  causes were a fully limp body and a big shove: the kill impulse was 110 N·s, about 1.5 m/s over the whole man and
  55 N·s into one limb. Now:
  - the kill impulses are 45 / 40 / 140 / 70 (bullet, head, shotgun, punch);
  - each hinge (knees, hips, back, neck) has a motor that holds the pose he died in, gives way toward a crumple and
    fades out over 0.7–0.85 s;
  - a share of his weight is held up at the chest and hips, fading over 1 s.

  He goes down at the knees, sits, then folds over. On the dock, a real thug's head went from 1.53 m to the ground
  in about 0.85 s, and the slump went on to 2 s (it took 0.45 s before). A body taken up again to drag has no tone.
- **Dragging** (thomas-model.ts, player.ts). He faces the collar and backs away with it in the crouch walk (its
  `_back` clip). His back bows to the body, and a two-bone solve puts each hand on its side of the collar, elbows out
  and down. The fingers stay closed. It blends in and out over 0.3 s.
- **Feet on the ground.** `Character` reports and takes feet positions net of the 2 cm skin (move, teleport, spawn). Thomas and every guard now stand at y 0.000, not 0.020: toe bones at 0.011–0.012 on the street and the dock. The NPCs don't use a capsule and were already on the ground.
