# Arena Ops — 3D Third-Person Shooter Prototype

A browser-based third-person shooter prototype built with **Angular 22** (standalone, zoneless, signals) and **three.js**.
Survive endless waves of enemies at a rainy night-time city intersection: brick buildings, lit windows, neon shop signs, street lamps, parked vintage cars and street clutter for cover. All art is made from primitives, with no external assets.

You play as **Thomas**, the trench-coated detective from the 2D noir side-scroller, rebuilt in 3D.

- Specs: [`0001` game prototype](docs/specs/0001-third-person-shooter-prototype.md), [`0002` player character Thomas](docs/specs/0002-player-character-thomas.md), [`0003` noir city map](docs/specs/0003-noir-city-map.md), [`0004` Delancey Street](docs/specs/0004-delancey-street.md)
- Architecture: [`ARCHITECTURE.md`](ARCHITECTURE.md)

## Controls

| Input | Action |
|---|---|
| `W A S D` | Move |
| `Shift` | Sprint (forward) |
| `Space` | Jump (you can stand on cover) |
| Mouse | Look |
| Left click (hold) | Shoot (automatic) |
| Right click (hold) | Aim (zoom in, tighter spread) |
| `R` | Reload |
| `Esc` | Pause |

## Gameplay

- **Grunts** (red) rush you and hit you in melee.
- **Gunners** (purple, from wave 2) keep their distance and fire slow pink orbs. Dodge them or use cover.
- Wave *n* has `3 + 2n` enemies. Health regenerates after 4 s without taking damage.

## Run with Docker (recommended)

You only need Docker. Node, pnpm and dependencies all live inside the container.

```bash
# Dev server with live reload → http://localhost:4200
docker compose up --build

# Lint / test / build inside the container
docker compose run --rm tools pnpm lint
docker compose run --rm tools pnpm test --watch=false
docker compose run --rm tools pnpm build

# Production build served by nginx → http://localhost:8080
docker compose --profile prod up --build shooter-prod

# Clean up everything
docker compose down --rmi local -v
```

## Run locally (optional)

Requires Node 22+ and pnpm 10.

```bash
pnpm install
pnpm start        # http://localhost:4200
pnpm lint
pnpm test --watch=false
pnpm build
```

## Project layout

```
src/app/
  app.ts                         Root component → <app-game>
  features/game/
    game.ts                      Canvas host; creates/disposes the engine
    state/game-store.ts          Signal store (engine → UI bridge)
    ui/hud.*                     HUD: crosshair, health, ammo, score, wave banner
    ui/game-overlay.*            Start / pause / game-over screens
    engine/                      Framework-agnostic game code (three.js only)
      game-engine.ts             Renderer, loop, shooting, AI, waves, projectiles
      player.ts / enemy.ts       Entities
      third-person-camera.ts     Over-the-shoulder camera with aim + collision
      arena.ts                   Assembles the map: sky, lights, ground, colliders, spawn points, rain
      map/layout.ts              Pure map data: buildings, lamps, props, spawn points (tested)
      map/buildings.ts           Facades, shopfronts, signs, fire escapes, water towers
      map/props.ts               Street lamps (real lights), cars, bins, dumpsters, crates…
      map/textures.ts            Procedural canvas textures (brick, asphalt, signs…)
      map/rain.ts                Rain streaks following the player
      thomas.ts                  Player character model (Thomas) built from primitives
      humanoid.ts                Generic enemy character builder + leg/coat animation
      collision.ts               Pure AABB/circle collision helpers (tested)
      waves.ts / weapon.ts       Pure wave composition and weapon state (tested)
      effects.ts                 Tracers, sparks, muzzle flash
      input.ts                   Keyboard / mouse / pointer lock
      config.ts                  All tunable gameplay numbers
docs/specs/                      Spec-driven development documents
```

## Tuning

Every gameplay number (speeds, damage, fire rate, wave sizes, camera offsets) is in
[`src/app/features/game/engine/config.ts`](src/app/features/game/engine/config.ts).
