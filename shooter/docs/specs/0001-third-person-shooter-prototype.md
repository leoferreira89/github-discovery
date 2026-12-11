# Spec 0001 — 3D Third-Person Shooter Prototype

- **Status:** Implemented
- **Owner:** shooter app
- **Related:** [`ARCHITECTURE.md`](../../ARCHITECTURE.md)

## 1. Goal

A playable, browser-based 3D third-person shooter prototype that proves out the core
loop: **move → aim → shoot → survive waves**. It is a prototype: original, primitive-based
art (boxes, capsules, spheres), no external assets, no backend.

## 2. Non-goals

- Multiplayer, networking, persistence, accounts.
- Imported models, animations, audio files (procedural/primitive only).
- Mobile/touch controls (desktop keyboard + mouse only).
- Physics engine (simple custom AABB-vs-circle collision is enough).

## 3. Functional requirements

### 3.1 Game flow

| ID    | Requirement |
|-------|-------------|
| F-1   | On load the game shows a **start overlay** with title, controls and a "Play" button. |
| F-2   | Clicking Play requests **pointer lock** and starts the game (status `playing`). |
| F-3   | Losing pointer lock (Esc) **pauses** the game (status `paused`), showing a resume overlay. |
| F-4   | When player health reaches 0 the game ends (status `gameover`) showing score, wave reached and a "Play again" button that resets everything. |
| F-5   | The simulation does not advance while not `playing`; the scene still renders. |

### 3.2 Player & controls

| ID    | Requirement |
|-------|-------------|
| P-1   | `W A S D` move relative to camera yaw; `Shift` sprints (1.6×); `Space` jumps (gravity applies). |
| P-2   | Mouse moves the camera (yaw unlimited, pitch clamped to ±~70°). |
| P-3   | Player character faces the camera yaw while moving or aiming. |
| P-4   | Player collides with arena walls and obstacles (cannot pass through). |
| P-5   | Player has **100 HP**; taking damage shows a red screen-edge flash. |
| P-6   | HP regenerates slowly (5 HP/s) after 4 s without taking damage. |

### 3.3 Camera

| ID    | Requirement |
|-------|-------------|
| C-1   | Over-the-right-shoulder third-person camera orbiting a pivot above the player. |
| C-2   | **Right mouse button** aims: camera moves closer to the shoulder and FOV narrows (smoothly interpolated). |
| C-3   | Camera never clips through obstacles: it is pulled in toward the pivot when blocked. |

### 3.4 Weapon

| ID    | Requirement |
|-------|-------------|
| W-1   | Automatic rifle: hold **left mouse** to fire at 10 shots/s; 30-round magazine; 25 damage per hit. |
| W-2   | Bullets are hitscan: the aim point is where the screen-centre ray hits; the shot travels from the muzzle to that point; the first thing hit along that path takes the hit. |
| W-3   | Spread: small while aiming, larger while hip-firing, larger still while moving. |
| W-4   | `R` reloads (1.5 s); firing with an empty magazine auto-reloads. Ammo is infinite in reserve. |
| W-5   | Visual feedback: tracer line, muzzle flash, impact spark, crosshair hit-marker on enemy hits. |

### 3.5 Enemies & waves

| ID    | Requirement |
|-------|-------------|
| E-1   | Enemies spawn at arena edges, away from the player, in waves. |
| E-2   | Wave *n* spawns `3 + 2n` enemies; the next wave starts 3 s after the previous is cleared. |
| E-3   | **Grunt** (red): 50 HP, runs at the player, 8 melee damage per hit (1.1 s cooldown). |
| E-4   | **Gunner** (purple, from wave 2, ~30 % of spawns): 75 HP, keeps ~12 m distance, fires slow visible projectiles (8 damage) every 1.6 s that can be dodged and are blocked by obstacles. |
| E-5   | Enemies avoid overlapping each other (separation) and collide with obstacles. |
| E-6   | Hit enemies flash white; dead enemies topple and fade out, then are removed. |
| E-7   | Kills award score: grunt 100, gunner 150. |

### 3.6 HUD

| ID    | Requirement |
|-------|-------------|
| H-1   | Crosshair at screen centre; spread reflected by crosshair gap. |
| H-2   | Health bar, ammo counter (`mag / ∞`, "RELOADING" state), score, wave number, enemies remaining. |
| H-3   | Wave banner ("WAVE n") briefly shown at wave start. |
| H-4   | Overlays and HUD are accessible: semantic buttons, focus visible, sufficient contrast, live region for status changes. |

## 4. Non-functional requirements

- **N-1** Angular latest stable, standalone, **zoneless**, signals for all UI state, OnPush (default).
- **N-2** Game engine is framework-agnostic TypeScript (no Angular imports) under `features/game/engine`; Angular only hosts the canvas and renders HUD from signals.
- **N-3** Engine → UI communication only through a single `GameStore` signal service; signals are written only when values change.
- **N-4** Renderer is created/disposed with the component lifecycle (no leaks on destroy), handles resize and `devicePixelRatio` (capped at 2).
- **N-5** Pure logic (collision, waves, weapon timing, store) is unit-tested with Vitest.
- **N-6** Runs fully in Docker (`docker compose up`); lint must pass (`pnpm lint`).
- **N-7** Target 60 FPS on a mid-range laptop; frame delta clamped to 50 ms to avoid tunnelling after tab switches.

## 5. Acceptance checklist

- [x] Start → play → pause (Esc) → resume works.
- [x] Can move, sprint, jump, look, aim, shoot, reload.
- [x] Enemies spawn in waves, chase/shoot, damage the player, die when shot.
- [x] Game over and restart reset state.
- [x] `pnpm lint`, `pnpm test`, `pnpm build` succeed.
