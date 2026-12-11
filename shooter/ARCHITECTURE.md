# Architecture

## Overview

```
┌───────────────────────── Angular (zoneless, signals) ─────────────────────────┐
│  Game (component)  ──creates──▶  GameEngine          GameStore (@Service)      │
│     │  <canvas>                     │  writes via GameSink ──▶ signals          │
│     ├─ Hud            ◀── reads signals ────────────────────────┘              │
│     └─ GameOverlay    ◀── reads signals; (playRequested) ──▶ engine.play()     │
└────────────────────────────────────────────────────────────────────────────────┘
                                    │
                    ┌───────────────┴──── engine/ (plain TS + three.js) ───────┐
                    │ InputController  ThirdPersonCamera  Player  Enemy[]       │
                    │ Weapon  Effects  Arena  collision/waves (pure functions)   │
                    └────────────────────────────────────────────────────────────┘
```

## Principles

1. **The engine has no Angular imports.** `features/game/engine/**` depends only on `three`. It talks to the
   outside world through the `GameSink` interface (`engine/game-events.ts`). This keeps the hot loop free of
   framework overhead and makes the engine portable and testable.
2. **One bridge: `GameStore`.** It implements `GameSink` and exposes read-only signals for the UI.
   The engine pushes a `HudSnapshot` every frame. Signals compare by value, so the UI only updates
   when a value actually changes (spread is rounded to keep it stable).
   One-shot events (hit, damaged, wave start) become incrementing ids. The templates use
   `@for (x of [signal()]; track x.id)` to re-create the element, which restarts its CSS animation.
3. **Zoneless + OnPush.** The game loop is `renderer.setAnimationLoop`. Without zone.js it never triggers
   change detection. Only signal writes schedule UI updates.
4. **Lifecycle.** `Game` creates the engine in `afterNextRender` (browser only, canvas measured) and disposes it
   on destroy. Disposal covers the renderer, geometries, materials, listeners (one `AbortController`), the
   `ResizeObserver` and pointer lock.
5. **Pure logic is separated and unit-tested.** That covers `collision.ts`, `waves.ts`, `weapon.ts` and `GameStore`.
   WebGL-dependent code is checked by running the game in a real browser.

## Game loop (per frame, while `playing`)

1. Read mouse delta → rotate camera (yaw/pitch).
2. Update the player: input-relative movement, gravity/jump, collision against AABBs, standing on cover, regen.
3. Update the camera: shoulder offset, aim blend (distance/FOV), raycast collision pull-in, recoil recovery.
4. Weapon: cooldown/reload; fire when the button is held → **two-step hitscan**:
   screen-centre ray → aim point, then muzzle → aim point (so cover in front of the gun blocks the shot).
5. Waves: staggered spawns from a queue; the next wave starts 3 s after a clear.
6. Enemies: steering (chase / keep range + strafe), stuck detection → detour, separation, attacks.
7. Projectiles: integrate, hit-test the player capsule and world boxes.
8. Push the `HudSnapshot`; on death, set `gameover` and exit pointer lock.

The frame delta is clamped to 50 ms. While not playing the scene still renders, but the simulation is frozen.

## Status machine

```
menu ──Play + lock──▶ playing ──lock lost (Esc)──▶ paused ──Resume + lock──▶ playing
                         │
                         └──health 0──▶ gameover ──Play again (reset + lock)──▶ playing
```

## Collision model

- World = list of `Aabb` (walls + cover) with a height range. Bodies are vertical circles on XZ.
- `resolveCircleAabb` pushes circles out of boxes. When the body is above a box it is ignored, which is how
  you jump onto cover. `groundHeightAt` gives the floor height under the player.
- Raycasts (bullets, camera) use the three.js `Raycaster` against arena meshes and enemy hit meshes.
- Enemy line of sight uses a cheap sampled segment-vs-AABB test.

## Map (spec 0003)

- `map/layout.ts` is the single source of truth for the city. It is pure data: buildings, lamps, props, spawn points and the
  collision boxes derived from them, all unit-tested.
- `arena.ts` turns the layout into a scene with canvas-generated textures (`map/textures.ts`), shared geometries and
  materials (`map/kit.ts` `ResourceBag` for one-call disposal), and instanced road markings and puddles.
- Bullets and the camera raycast against **invisible proxy boxes** built from the collision boxes, not against the
  detailed meshes. Line of sight and projectiles use the same boxes.
- Enemies spawn at the street-end `spawnPoints` (`pickSpawnPoint`). The arena's `update()` animates the rain and one flickering lamp.

## Character models

- All characters share the `Humanoid` contract (`engine/humanoid.ts`). Feet are at y = 0 and the model faces −Z.
  `leftLeg`/`rightLeg` are hip pivots for the walk cycle, `muzzle` is where shots start, an optional `sway` part (a coat
  skirt) moves with the stride, and `dispose()` frees everything.
- **Thomas** (`engine/thomas.ts`, spec 0002) is the player. He is built from lathe-turned coat parts, capsule limbs posed
  onto the gun with a point-to-point `segment()` helper, and a face made of small primitives. Colours live in a
  `PALETTE` constant in that file.
- Enemies use the generic `buildHumanoid()`.

## Known prototype limitations

- No navmesh: enemies use a simple stuck→detour heuristic and can occasionally get stuck behind long walls.
- No audio, no imported models or animations.
- Effects allocate per shot (no pooling). Fine at prototype scale.
