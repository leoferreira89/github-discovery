# Spec 0003 — Noir city map

- **Status:** Implemented
- **Related:** [Spec 0001](0001-third-person-shooter-prototype.md) (replaces its arena look and spawn rule E-1), [Spec 0002](0002-player-character-thomas.md)
- **Mood source:** the user's 2D noir side-scroller (rainy night streets, brick facades, gas-style street lamps, a clinic and
  a theatre). That game's place names are reused as signage.

## 1. Goal

Replace the flat grey test arena with a **rainy night city intersection** that fits Thomas. It has textured buildings,
working street-lamp light and street props, and the props double as cover. Everything stays procedural: textures are drawn on
`<canvas>` at runtime and no image files are shipped.

## 2. Layout (80 × 80 m, origin at the centre)

```
        z = −40  ┌──────── end buildings ────────┐
   ┌───────────┐ │      street (|x| < 14)      │ ┌───────────┐
   │  corner   │ │ sidewalk │  road  │ sidewalk  │ │  corner   │
   │  block    │ │   3 m    │ 22 m  │   3 m     │ │  block    │
   └───────────┘ │                              │ └───────────┘
   ──── street (|z| < 14) ────── intersection ───── street ────
   ┌───────────┐ │                              │ ┌───────────┐
   │  corner   │ │                              │ │  corner   │
   └───────────┘ └──────── end buildings ────────┘
        z = +40
```

- Four **corner blocks** (|x| ≥ 14 and |z| ≥ 14), each made of 2 × 2 buildings with varied heights (3–6 floors) and facades.
- **Street ends** are closed by buildings just outside the playable square.
- Walkable area: `|x| < 14 or |z| < 14`, inside ±40. Sidewalks are 3 m wide along every building front. Curbs are visual only.

## 3. Requirements

| ID | Requirement |
|----|-------------|
| M-1 | **Buildings**: brick or stone facades with window bays. A random share of windows are lit and glow (emissive map). Each has a cornice, a dark roof and, on some, a water tower. |
| M-2 | **Street level**: the street-facing ground floors get shopfronts (lit or dark glass, door, striped awning, glowing sign). Some upper floors get fire escapes. Sign names include *Saint Lucan Clinic* and *Odeon* (from the 2D game) and generic shops (Diner, Hotel, Pawn, Bar…). |
| M-3 | **Ground**: wet asphalt (slightly reflective), concrete sidewalks with slab joints, curbs, centre-line dashes, zebra crossings and glossy puddles. |
| M-4 | **Street lamps**: 12 lamps, each with a real warm `PointLight`, a glowing lantern and a soft light pool on the ground. One lamp flickers. |
| M-5 | **Props (cover)**: vintage parked cars, trash cans and bags, dumpsters, oil drums, crate stacks, sawhorse barricades, a fire hydrant, a bench, a mailbox, a newspaper stand, a phone booth and a street clock. Every solid prop has a collision box. |
| M-6 | **Atmosphere**: night sky with a moon, cool moonlight casting shadows, dark blue fog, and rain streaks that follow the player. |
| M-7 | **Gameplay integration**: the map exposes collision boxes, raycast colliders and **enemy spawn points** (at the street ends). Enemies spawn at a random spawn point ≥ 18 m from the player (replaces "random arena edge" in 0001 E-1). The player starts at the intersection centre, which is kept clear. |
| M-8 | **Performance/cleanup**: shared geometries and materials, instancing for repeated flat details. Bullets and the camera raycast against invisible proxy boxes, not detailed meshes. Everything is released on dispose. |
| M-9 | The layout is pure data (`map/layout.ts`) and unit-tested: spawn points and the player start are walkable and not inside any box, and props stay inside the walkable area. |

## 4. Acceptance checklist

- [x] The map reads as a rainy night street: buildings, lit windows, lamp light pools, wet road and props are visible in-game.
- [x] Player and enemies collide with buildings and props. Bullets, the camera and line of sight respect them.
- [x] Enemies spawn only at the street-end spawn points.
- [x] `pnpm lint`, `pnpm test`, `pnpm build` pass.
