# 0041 · The Eye's back room: a stealth mission

Status: superseded by spec 0053 (2026-12-19: the room rebuilt bigger, with real stealth tools). Was: built (2026-12-18), E1–E4 included; `map/rooms/backroom.spec.ts` checks the beats, spots, routes and light
budget. In-game tuning still open (the QA checklist, §10). Built differently from the text: the inside walls get UVs in
metres (else the brick stretches); the packing bench's highlight is its tools, not the whole bench (fewer unmerged
meshes); E2 also checks Thomas's slide to his start; E4 checks prompt spots for reach (a clear 0.45 m spot within 0.8 m)
rather than 0.5 m clear, since the cash, ledger and crate prompts sit against their furniture by design.

## The ask
"Check The Eye's back room, make the map a bigger mission and more fun with a stealth approach."

## 1. What is there now, and what is weak

Today (`map/rooms/backroom.ts`, `story/chapter1.ts` `BACKROOM_MEN`, `backroomInteractables`) the room is one 13 × 10 m
box. It has three crate stacks with an aisle, a card table under a bulb with one man (`cards`, a post, facing west),
a second man walking the aisle (`aisle`, two points, 7.3 m). There are three bulbs, the trench gun on the rack by the door,
the cork board, the ledger, the crate, the shutter, the trapdoor and $40 on the card table.

It is weak for these reasons:
1. **There is one space and one decision.** Everything is visible from the rack in one look. There is nothing to scout,
   no "next room", and no reveal.
2. **There is only one real route.** The aisle man crosses the only lane east, so you wait for his back, walk to the
   trapdoor and leave. The card man faces the west wall and never matters. Two men is a puzzle with one answer.
3. **The goal is in a corner nobody guards.** The trapdoor, the crate and the cot corner are behind both men, so the
   mission ends the moment you pass the aisle.
4. **The clues are all in one place.** The cork board and ledger sit beside the card table. You grab them on the way
   or never, and reading them costs nothing.
5. **The dark goes to waste.** The three bulbs light the middle. The north wall, the only shadowed approach, is lit
   by the workbench bulb, so "stay out of the light" (the entry line) has nowhere to go.
6. **Nothing is at stake.** An alarm here changes nothing beyond the room. 309 has `logBurnt` and this room has no
   equivalent.
7. **The loud way is flat.** Both men are 5 m from the door, so the fight is over in seconds.

## 2. The mission in one paragraph

Behind the alley door the Eye's place is bigger than a storeroom. There is **the storeroom** (the old room, kept),
the **counting room** where the bookkeeper keeps the books and the telephone, the **tin shop** where the crates are
lined, and the **loading bay** with the shutter, the hoist and the trapdoor. Five men hold it. The goal is the trapdoor,
in the bay, under its own bulb. **Route A (the dark wall)** ghosts the north side past two timed patrols.
**Route B (the counting house)** goes south through the counting room for the clues and the cash, and uses
takedowns. **Route C (loud)** has the trench gun at the door, a choke point at the rack, and the men coming in waves. An alarm has a
cost outside the room: if the bookkeeper lives long enough, he rings the yard.

## 3. Layout

### 3.1 Shell
- `W = 21`, `D = 15`, `H = 3.4`, `BACKROOM_ORIGIN` unchanged (-60, -280). The world extent is x -70.5..-49.5,
  z -287.5..-272.5, clear of Hart's room (x -51.1..-46.9, z -261.8..-258.2).
- Local frame as today: x across (west −), z from the alley side (north, −) to the back (south, +), y up.
  `N = -7.5`, `S = 7.5`, `Wst = -10.5`, `E = 10.5`.
- **The old room is kept as the storeroom** in the north-west. Every old placement that stays moves by
  **(dx, dz) = (-4, -2.5)**, so the old west wall (-6.5) is now at -10.5 and the old north wall (-5) is now at -7.5. The tables below give the
  new numbers already shifted.

```
 x  -10.5            -4.0               2.5                         10.5
z-7.5 ┌──▓▓┬──────────────────────────────┬─────────────────────────────┐
      │door│RACK   fuse    [==bench==]   │[ D  ]               [ J   ] │
      │co  │▒gun                          DN                           │
      │at  │      [ A  ]  :  [ C  ]       │   bay ●───────────●         ║
      │    └─              :  *B2         │      west      shutter      ║ shutter
      │  *B1               :              DM       [ E  ]     jack      ║ (chained)
      │ [card]●cards [B]   :  [ G  ]      │                             │
z 2.5 ├────DC────────┬─────DT─────────────┤   [OC]━━━━rail━━━━[TD]      │
      │ counting rm. │   tin shop         │          *B3                │
      │☎       cab $ │ [lined]     [H]    │                             │
      │  ●counter    DB  ●tin →           DS               stove   cot  │
      │ [desk] cork  │  [==packing==]     │                             │
z 7.5 └──────────────┴────────────────────┴─────────────────────────────┘
   * bulb (shootable)   ● guard / patrol point   : aisle beat (north–south)   ▓ alley door
```

| Space | Extent (local) | Size | Light (stealth) |
|---|---|---|---|
| Storeroom | x -10.5..2.5, z -7.5..2.5 | 13 × 10 | B1 card table, B2 aisle. North wall dark |
| Counting room | x -10.5..-4.0, z 2.5..7.5 | 6.5 × 5 | Desk lamp only (not a stealth light: dark) |
| Tin shop | x -4.0..2.5, z 2.5..7.5 | 6.5 × 5 | None (dark; hemisphere fill) |
| Loading bay | x 2.5..10.5, z -7.5..7.5 | 8 × 15 | B3 over the hoist; yard leak and stove (not stealth lights) |

### 3.2 Walls and doorways (`k.wall`, `k.partition`, all in the existing `brick` material)
| Piece | Call | Openings (`from..to`, `y1`) |
|---|---|---|
| North, south, west | `k.wall('n'|'s'|'w', brick)` | none (the alley door is a `k.door`, an interaction) |
| East | `k.wall('e', brick, [SHUTTER])` | `SHUTTER = { from: -4.0, to: -1.2, y0: 0, y1: 2.9 }` (unchanged numbers) |
| P-S, storeroom / south rooms | `k.partition(Wst, 2.5, 2.5, 2.5, 0.2, brick, …)` | **DC** x -7.1..-6.1, 2.2 (counting room door). **DT** x -3.3..-1.9, 2.2 (the aisle runs on into the tin shop) |
| P-CT, counting / tin | `k.partition(-4.0, 2.5, -4.0, S, 0.2, brick, …)` | **DB** z 5.9..6.9, 2.2 (the back door) |
| P-E, west wing / bay | `k.partition(2.5, N, 2.5, S, 0.2, brick, …)` | **DN** z -5.0..-3.8, 2.2 (north, dark). **DM** z -1.2..0.8, 2.6 (main opening for the pallet jack). **DS** z 5.3..6.5, 2.2 (south) |

- Doorway trim (optional): per doorway a lintel `k.block(g, darkPine, w + 0.2, 0.12, 0.26, …)` at `y1` and two jambs
  0.08 wide. These are merged into the `darkPine` batch.
- At DC, the open door leaf lies flat against P-S's south face: `k.block(g, darkPine, 0.9, 2.1, 0.05, -7.65, 0, 2.66)`, with no solid.
- The joists (`for x = Wst + 1; x < E; x += 1.6`, length `D`) and the pipe along the south wall (`z = S - 0.6`) stay as
  coded. They now span the bigger shell and run through the partitions above the door heads, which is fine.
- Every doorway is at least 1.0 m wide and every space at least 4.5 m deep, for the 4.2 m camera (its proxies pull it in).

### 3.3 Props: storeroom (kept, shifted by (-4, -2.5) unless noted)
| # | Prop | Where (local) | Build with | Solid |
|---|---|---|---|---|
| 1 | Alley door, bar and brackets | `k.door('n', -9.3, …, 1.0)` | existing code | (shell) |
| 2 | Coats on hooks | `k.onWall('w', -6.9)` | existing blocks | none |
| 3 | Rack + trench gun (`trenchGunProp`, `tagInteractable('gunRack')`, pale crate) | `k.piece(-7.9, -6.0)` | existing code, unchanged inside | `solid(-8.25, -7.55, N, N + 3.0, 0, 2.45)` |
| 4 | Fuse box | `k.onWall('n', -6.6)` | existing | none |
| 5 | Workbench | `bench(-2.0, -7.1, 0)` | the existing bench code made into a local `bench(x, z, rotY)` | `solid(-3.5, -0.5, N, N + 0.8, 0, 0.95)` |
| 6 | Crates A | `stack(-5.6, -3.4, -5.2, -3.4, 2)` | existing `stack` | (in `stack`) |
| 7 | Crates B (**moved 0.7 m east** to open the lane behind the card man) | `stack(-4.9, -3.8, -1.5, 0.3, 1)` | `stack` | |
| 8 | Crates C | `stack(-2.0, 0.2, -4.1, -2.3, 2)` | `stack` | |
| 9 | **Crates G (new)**, low cover by DM | `stack(-0.8, 1.4, 0.4, 1.8, 1)` | `stack` | |
| 10 | Card table, chairs, cards, `cashPile` (`tagInteractable('cash')`), bottle, glasses, ashtray | `CARD = { x: -7.6, z: -0.7 }` | existing code relative to `CARD` | existing |
| — | **Removed:** the workbench bulb (old `k.bulb(2.1, N + 1.3, …)`), so the north wall goes dark | | | |

### 3.4 Props: counting room (new space, old pieces moved in)
| # | Prop | Where | Build with | Solid |
|---|---|---|---|---|
| 11 | Desk + open ledger + desk lamp shade (drop the desk's telephone blocks) | `k.piece(-8.2, 7.05, Math.PI)` | existing desk code | `solid(-9.05, -7.35, 6.7, S, 0, 0.8)` |
| 12 | Desk lamp light | `k.addLight(PointLight(0xffd090, 2.5, 3.5, 1.8), -8.8, 1.05, 6.9)` | existing | |
| 13 | Desk chair | `chair(-8.2, 6.45, Math.PI * 0.95)` | existing `chair` | (in `chair`) |
| 14 | Cork board (`boardTex`, `tagInteractable('board')`) | `k.onWall('s', -6.3)` | existing code | none |
| 15 | **Field telephone (new):** case `black` 0.28 × 0.24 × 0.14 at y 1.25, handset `steel`, crank `k.rod`. The wire is a `k.rod(black, 0.008, …)` up to `H - 0.3`, then a 0.012 m `k.block` along the top of the west wall to the north wall and over the alley door (`castShadow = false`) | `k.onWall('w', 4.4)`; `tagInteractable('brPhone', group)` | `block`, `rod` | none |
| 16 | **Steel cabinet (new)** against P-CT, cash box on top (`k.std(0x6a1a14, 0.6, 0.3)`, the toolbox red, shared) | `k.piece(-4.45, 4.0, -Math.PI / 2)`: `block(steel, 0.9, 1.3, 0.5)`; box 0.32 × 0.12 × 0.22 at y 1.3; `tagInteractable('brCashBox', box)` | `block` | `solidAt(-4.45, 4.0, 0.5, 0.9, 1.3)` |

### 3.5 Props: tin shop (new)
| # | Prop | Where | Build with | Solid |
|---|---|---|---|---|
| 17 | Packing bench, against the south wall: 3 tin sheets (`tin`, 0.8 × 0.01 × 0.6, stacked), a soldering iron (`k.rod(steel)`), a blowlamp (`k.rod(rust, 0.05, 0.22)`) with a flame block 0.03 × 0.06 × 0.03 in the **one new material**: `k.std(0x2a4aff, 0.5, 0, { emissive: 0x4a7aff, emissiveIntensity: 1.5 })`, not animated | `bench(-0.6, S - 0.4, Math.PI)`; `tagInteractable('brTinning', bench)` | `bench`, `block`, `rod` | `solid(-2.1, 0.9, S - 0.8, S, 0, 0.95)` |
| 18 | A crate half lined: box + tin lining, **no lid, frost or mist** | `openCrate(-0.6, 3.4, 0.1, { frost: false, lid: false })` | the existing open-crate code made into a local `openCrate(x, z, rotY, opts)` | `solidAt(-0.6, 3.4, 1.25, 0.85, 1.0)` |
| 19 | Crates H | `stack(1.0, 2.2, 2.8, 3.7, 1)` | `stack` | |
| 20 | Tin sheets leaning on P-CT | `k.block(g, tin, 0.04, 1.2, 1.0, -3.85, 0, 4.0)`, `rotation.z = 0.08` | `block` | none |

### 3.6 Props: loading bay
| # | Prop | Where | Build with | Solid |
|---|---|---|---|---|
| 21 | Shutter, chain, padlock, roll box; the yard's leak plane | `k.onWall('e', -2.6, -0.05)`; leak at `(E - 0.3, 0.004, -2.6)` | existing | (shell) |
| 22 | Pallet jack | `k.piece(9.2, -1.0, 0.3)` | existing | none (as now) |
| 23 | Crates D (north-west corner) | `stack(3.4, 5.2, -7.2, -5.6, 2)` | `stack` | |
| 24 | **Crates E: the hiding stack** between the bay man's beat and the hoist | `stack(5.6, 7.4, -0.6, 0.8, 2)` | `stack` | |
| 25 | Crates J (waiting by the shutter) | `stack(8.6, 10.2, -7.2, -5.6, 1)` | `stack` | |
| 26 | Open crate with frost and mist (5 sprites, as now) | `OPEN_CRATE = { x: 4.4, z: 3.4 }`, rotY 0.15 | `openCrate(…, { frost: true, lid: true })` + existing mist | `solidAt(4.4, 3.4, 1.25, 1.0, 0.85)` |
| 27 | Hoist rail, trolley, chain block, chains, floor plate, ring, hinges, sawdust | `TRAPDOOR = { x: 8.2, z: 3.4 }` (rail from OC to TD as coded) | existing code | none |
| 28 | Stove + coffee pot + grate | `k.piece(8.0, 6.7)` | existing | `solidAt(8.0, 6.7, 0.6, 0.6, 1.0)` |
| 29 | Cot | `k.piece(10.0, 6.2, Math.PI / 2)` | existing | `solid(9.6, E, 5.2, 7.2, 0, 0.6)` |

### 3.7 Lights: the same count as today
| Light | Call | Stealth `reach` | Notes |
|---|---|---|---|
| B1 card table | `k.bulb(-7.6, -0.7, 1.05, 0xffd29a, 8, 3.6)` | 3.6 | as now (shifted). Lights the west lane and the DC doorway |
| B2 aisle | `k.bulb(-2.7, -2.3, 0.9, 0xffd8a8, 7, 3.6)` | 3.6 | as now (shifted). The aisle mouth at the north wall is just outside it |
| B3 bay (**replaces the workbench bulb**) | `k.bulb(6.3, 2.9, 0.9, 0xffd8a8, 7, 3.0)` | 3.0 | Lights the crate and the trapdoor. DM and DS are dark |
| Desk lamp | `PointLight(0xffd090, 2.5, 3.5, 1.8)` at (-8.8, 1.05, 6.9) | — | Key light on the ledger and board (spec 0034 §5) |
| Stove | `PointLight(0xff6a2a, 2.2, 3.5, 1.8)` at (8.0, 0.5, 7.1) | — | Existing flicker updater |
| Yard leak | `PointLight(0x5a6a8a, 1.2, 6, 1.5)` at (E - 0.6, 0.4, -2.6) | — | as now |
| Hemisphere | `HemisphereLight(0x2a2c34, 0x0a0806, 0.6)` | — | as now (0034's 0.6 minimum) |

That is 6 point lights and 1 hemisphere (today: 6 + 1). **No light casts shadows** (as today). Only `k.bulb` lights
count for `litAt`: the counting room, the tin shop and the north wall are "dark" to the guards (crouched: seen ≤ 6 m;
standing: ≤ 10 m).

## 4. The men (5)

Rules that shape everything (`story/guards.ts`, `perception.ts`):
- The view cone is ±62°. `role: 'room'`: seen inside 6 m means shot at once; further away, he stares 1.2 s first.
- Seeing range: lit 24 m (crouched 14.4), dark 10 m (crouched 6.0). Behind a man, a standing Thomas is felt within 2 m and a
  crouched one never is.
- A patrol walks at 1.3 m/s and pauses 2–4 s at each point. It **loops** through the points (with two points it goes back and
  forth) and faces the way it walked during the pause. There is no pathfinding: every leg below is a clear straight line.
- A shout reaches men within 7 m even through walls, or in sight within 18 m. A takedown witness needs a cone and a line
  (lit 18 m, dark 10 m). A body is found at lit 16 m, dark 7 m.
- The whistle does nothing indoors (`game-engine.ts` `updateNoise`: `!this.indoors`).

`backroom.ts`:
```ts
export const BACKROOM_GUARDS = {
  table: { ...at(-6.75, -0.6), facing: Math.PI / 2 },   // looks west, his back to the crates
  aisle: [at(-2.7, -5.9), at(-2.6, 3.6)],                // the bench end ↔ just inside the tin shop
  desk: [at(-7.9, 5.6), at(-6.6, 3.3)],                  // the desk ↔ looking out of DC
  tin: { ...at(-2.4, 5.4), facing: -Math.PI / 2 },       // looks east at DS
  bay: [at(7.6, -2.6), at(4.2, -2.6)],                   // the shutter ↔ watching DN and DM
} as const;
```
`chapter1.ts` (keeps the ids `cards` and `aisle`):
```ts
const BACKROOM_MEN: GuardSpec[] = [
  { id: 'cards', role: 'room', ...BACKROOM_GUARDS.table, kind: 'grunt', voice: 2, gun: 'pistol' },
  { id: 'aisle', role: 'room', ...BACKROOM_GUARDS.aisle[0], facing: Math.PI, kind: 'gunner', voice: 4, gun: 'pistol', patrol: BACKROOM_GUARDS.aisle },
  { id: 'counter', role: 'room', ...BACKROOM_GUARDS.desk[0], facing: Math.PI, kind: 'gunner', voice: 1, gun: 'pistol', patrol: BACKROOM_GUARDS.desk },
  { id: 'tin', role: 'room', ...BACKROOM_GUARDS.tin, kind: 'grunt', voice: 5, gun: 'pistol' },
  { id: 'bay', role: 'room', ...BACKROOM_GUARDS.bay[0], facing: -Math.PI / 2, kind: 'gunner', voice: 3, gun: 'tommy', patrol: BACKROOM_GUARDS.bay },
];
```

| Man | Beat | Cycle | What he watches | What he never sees |
|---|---|---|---|---|
| `cards` (knife) | post | — | the west wall and the west lane's far end | the north strip, DC, anything east of him |
| `aisle` (.38) | 9.5 m legs, 7.3 s each | 19–23 s | the aisle; walking north, the lit lane between A and B; at the south end, the tinsmith's back and the DB door | the counting room, the bay |
| `counter` (.38) | 2.6 m legs, 2.0 s | 8–12 s | at the desk: the desk and ledger. At DC: through the door to the card table (B1, lit) | the room's east strip x -5.5..-4.7, z ≥ 4.5; the phone; the cork board |
| `tin` (knife) | post | — | east across the tin shop to DS | DB behind him, DT to his north |
| `bay` (Thompson) | 3.4 m legs, 2.6 s | 9–13 s | at the west point: **DN and DM** (both within 2.5 m, in his cone). At the shutter: the shutter | the whole south half of the bay: E blocks it, and the trapdoor is never inside ±62° of his east–west facings |

The Thompson on `bay` makes the loud way hurt. It also means the gun can be taken here (spec 0031 #20), a few minutes before the tunnel's
track man drops one. That fits "dropped by dead gunners". A lighter variant is in §8.

## 5. Routes

### Route A: The dark wall (ghost, about 2 min, 0 kills possible)
1. **The rack nook** (arrive -9.3, -6.6). It is safe. From here you can see B1's pool, the card man's back and B2 down the aisle.
2. **The north strip** (z ≈ -6.0, x -9 → -3.6): dark now that the workbench bulb is gone, and out of `cards`' cone (98°).
3. **The aisle mouth** (-2.7, -6.0) is the aisle man's north point. Cross once he has walked south past crates C:
   his back is to you, and the window lasts about 9–11 s, until he comes north past z 0 again.
4. **Between the bench and C** to the dark doorway **DN** (2.5, -4.4). Wait on the storeroom side; the partition is the cover.
5. **The bay man's beat.** Go when he starts east to the shutter (his back to you): you have 4.6–6.6 s (his walk plus his pause).
   Walking upright is silent (only running is heard, 4.5 m). Keep more than 2 m behind him. Cross his line near his west point and
   go round **stack E** to its south side (6.0, 1.2), out of his sight.
6. **The trapdoor** (spot 7.3, 3.4): lit by B3, but no cone reaches it. [E] THE FLOOR PLATE, then [E] DOWN THE TRAPDOOR.
   On the way: the crate (lit, safe). The shutter is a risky read: only while he is at his west point.

### Route B: The counting house (clues and takedowns, about 4–6 min)
1. **The rack nook → the west lane** (x ≈ -6.0, between the rack/table and A/B). The gap between A and B is lit
   (B1 + B2). Cross it while the aisle man walks south. Walking north, he sees the gap from z ≈ -2.5..1.5.
2. **Behind the card man** (-5.9, -0.6), 1.35 m between him and B. Here you may **steal the $40 from under his nose**
   (the cash prompt reaches from behind him) or take him down (**T1**, below).
3. **DC** while the bookkeeper is at or walking to his desk (his back to the door). Go straight to the **east strip**
   (x ≈ -5.0, z ≥ 4.5), which is never in his cone. From there you can reach unseen: the **cash box** (-5.2, 4.0),
   the **cork board** (-6.3, 6.8) and the **telephone** (-9.7, 4.4, behind him at both ends).
   The **ledger** (-8.5, 6.2) is in front of him at the desk. Read it while he looks out of DC (2–4 s plus 2 s), or take him
   down first (**T2**).
4. **DB** → the tin shop. The tinsmith is 1.9 m away with his back to you. Take him down (**T3**) **while the aisle man walks north**
   (he would see you at DB from his south point, and he finds the body on his next visit, within about 15 s).
5. **DS** → the bay's south half (dark at the door, then lit by B3) → the trapdoor. To leave no alarm behind, take the
   aisle man first (**T4**), then the tinsmith.

### Route C: Loud (the fallback)
- **The trench gun** (the gun rack, 1.6 m from the arrive spot) and the **rack nook** as the hold point. Men can only come at
  you down two lanes (the north strip and the west lane, about 1.9 m wide each), which suits the shotgun.
- **The men come in waves** (shout reach 7 m through walls, 18 m in sight). First `cards` (a knife charge) and `aisle`.
  Then `counter` through DC (4–6 s), `tin` through DT, and last `bay` with the Thompson through DM or DN.
- **Use the dark.** Shoot B1 and B2: a man in a fight sees 45 m lit but 18 m dark, and loses him after 7 s.
  The crates A and C (1.8 m) are full cover. B, G and the bench (0.9 m) are crouch cover.
- **Ways out:** back through the alley door, or down the trapdoor (the fight stays upstairs).
- **The cost (O1, §6):** while the bookkeeper is alive and alerted for 5 s, he rings the yard.

### Lures (existing mechanics only)
- **Pop a bulb with the silenced .32** (Morelli's). The shot is heard 5 m round Thomas, so stand more than 5 m from every man.
  The glass is heard 12 m round the bulb (`LAMP_HEARD`, kind `punch`). Men who hear it walk to the bulb at 2.4 m/s,
  look about until about 7 s after the pop, say "Must've been the rain.", and walk back at 1.6 m/s. The pool stays dark for good.
  While searching they are not "unaware": **no takedowns on them**.
  - **B1 (card table):** the west lane, the card man and DC go dark. T1 then has a 10 m witness range instead of 18, and his body is
    found at 7 m instead of 16. It draws the aisle man and the bookkeeper (if he is at DC).
  - **B2 (aisle):** the big lure. Almost everyone comes to the aisle: `cards`, `aisle`, `tin` through DT, `counter` at
    DC, and `bay` at his west point (6.9 m). For about 6 s the bay and the counting room are empty, but the aisle is full.
  - **B3 (bay):** pulls only `bay` (with E3) off his DN/DM watch. That is a way across his line. It darkens the trapdoor
    for later.
- **Running feet** (4.5 m round Thomas, `steps`): one running step behind a man pulls him to where you were. Then crouch away.
- No whistle indoors (as coded).

### Takedown spots
| | Man | Approach from | Light | Witness risk | Body risk |
|---|---|---|---|---|---|
| T1 | `cards` at (-6.75, -0.6) | east (-5.9, -0.6) | lit | `counter` at DC sees it through the door: do it while he is at his desk | `counter` sees the body from DC within 12 s: take him first (T2) or go |
| T2 | `counter` at the desk (-7.9, 5.6) | north-east, from DC | dark | none (closed room) | only someone who comes in |
| T3 | `tin` at (-2.4, 5.4) | west (-3.6, 5.6), from DB | dark | `aisle` at his south point (avoid) | `aisle` on his next visit |
| T4 | `aisle` at either end | behind him along the aisle (he faces the way he walks) | north end dark, mid-aisle lit | `cards` faces west; `bay` cannot see through P-E | north end: hidden by A from the table; south end: not seen by `tin` (96°) |
| T5 | `bay` at the shutter (7.6, -2.6) | west, behind him | dark | none | none: the bay is his |

## 6. Beats, objectives and interactables

### Kept, and still working (check each one)
1. The alley door: listen (`alley`), then TRY THE DOOR → `enterRoom('backroom')` → `BACKROOM_SPOTS.arrive`; the first
   time, the thought `backroomIn` ("…the light of a card game. Stay out of the light.").
2. `backroomExit`, BACK TO THE ALLEY, at `alleyDoor`.
3. `board`, the cork board clue (the timetable), now in the counting room.
4. Sights `crate`, `ledger`, `shutter` (texts unchanged).
5. `trapdoor`: the first [E] looks, the second goes down → `enterRoom('tunnel')`, objective → docks, thought `tunnelIn`.
6. `tunnelUp` → `enterRoom('backroom', BACKROOM_SPOTS.fromTunnel)`: you arrive by the plate, out of every cone.
7. `gunRack`, TAKE THE TRENCH GUN: `trenchGunProp` hidden, the pale crate behind it (0034 §4).
8. `cash` ($40, `cashPile`, `host.takeBackroomCash`, thought `cash`).
9. Three shootable bulbs (spec 0031 beat 9).
10. `ROOM_DOORS.backroom`, `ROOM_SOUND.backroom`, the arena's backroom hemisphere (0.12): no change to the API.

### Spots (`BACKROOM_SPOTS`, through `at(x, z)`)
```ts
arrive: { ...at(-9.3, -6.6), yaw: Math.PI },  alleyDoor: at(-9.3, -7.2),
gunRack: at(-8.75, -5.1),                      cash: at(CARD.x + 0.75, CARD.z + 0.2),   // (-6.85, -0.5)
corkBoard: at(-6.3, 6.8),  ledger: at(-8.5, 6.2),
phone: at(-9.7, 4.4),      cashBox: at(-5.2, 4.0),  tinning: at(-0.6, 6.2),             // new
crate: at(OPEN_CRATE.x, OPEN_CRATE.z - 0.9),   // (4.4, 2.5)
trapdoor: at(TRAPDOOR.x - 0.9, TRAPDOOR.z),    // (7.3, 3.4)
shutter: at(E - 0.8, -2.6),
fromTunnel: { ...at(TRAPDOOR.x - 1.0, TRAPDOOR.z - 0.2), yaw: Math.PI / 2 },
```
Every pair of prompts is at least 2 m apart (the closest is ledger to board, 2.3 m).

### New (in `backroomInteractables`, same patterns as now)
```ts
add('brPhone', B.phone, 1.0, () => 'THE FIELD TELEPHONE', () =>
  this.look(this.seen.has('roomRang') ? 'brPhoneRang' : 'brPhone', SIGHTS[this.seen.has('roomRang') ? 'brPhoneRang' : 'brPhone']));
sight('brTinning', B.tinning, 1.1, 'THE PACKING BENCH');
add('brCashBox', B.cashBox, 0.9, () => (this.seen.has('cashBoxTaken') ? null : 'OPEN THE CASH BOX'), () => {
  this.seen.add('cashBoxTaken');
  this.host.pocket({ kind: 'money', amount: 25 });
  this.host.sounds.play(pick(SFX.coins), 0.5);
  this.host.emit({ type: 'note', text: '+$25' });
  this.thought('cashBox');
});
```
The new `SIGHTS` entries (`isClue: false`, `picture: null`):
- `brPhone`, THE FIELD TELEPHONE: 'AN ARMY FIELD TELEPHONE ON THE BRICK, ITS WIRE IN OVER THE ALLEY DOOR FROM ACROSS
  THE STREET. CHALKED ON THE CASE: "1 · ROOM. 2 · YARD. 3 · HOTEL." THE ROOM IS THIS ONE.' (This pays off 309's phone and
  spec 0032's wire.)
- `brPhoneRang`, THE FIELD TELEPHONE: 'THE RECEIVER HANGS OFF ITS HOOK, STILL SWINGING. SOMEBODY GOT THROUGH TO THE
  YARD. THEY KNOW I'M COMING.'
- `brTinning`, THE PACKING BENCH: 'SHEETS OF TIN CUT TO SIZE, SOLDER, A BLOWLAMP STILL WARM. A CRATE HALF LINED,
  MACHINE PARTS STENCILLED ON IT LIKE THE REST. THEY MAKE THE ICEBOXES HERE. TWELVE A NIGHT DON'T LINE THEMSELVES.'
  (There is no frost, per spec 0031 #10.)
- The thought `cashBox`: "The night's take, before anybody counted it. Nobody's reporting it missing."
- VO: three `THOMAS_READS` lines and one `THOMAS` line through `tools/audio/gen_thomas.py`, as for every sight.

### Objective and stakes (small new code)
- **O0, objective.** Add `OBJECTIVES.backroom = "Find where the Eye's crates go from here."`. Set it on the first entry if
  the objective is `room`. The trapdoor's check becomes `room || backroom` → docks.
- **O1, the bookkeeper rings the yard.** In `Chapter1.update`: while `counter` is alive and `state === 'alert'`, add up
  `dt`. At 5 s: `seen.add('roomRang')`, `guards.yardWarned = true` (the yard's men then fire without their one
  warning, an existing rule), and `emit({ type: 'note', text: 'SOMEBODY RANG THE YARD' })`. If he is down first,
  nothing happens. This is the room's version of 309's `logBurnt`: a ghost or a quick T2 keeps the yard's warning.

## 7. Engineering notes (needed for the design to read right)
- **E1, `backroom.ts`.** Update the constants above. Make the inline workbench and open-crate code into local `bench()` and
  `openCrate()`. Add the partitions, new stacks, new props and B3; remove the workbench bulb; rewrite the header
  diagram. The `Backroom` interface is unchanged.
- **E2, takedowns into walls (required).** `choreograph` does not check walls. The drop kick puts the body 3.9 m in
  front of the man, and `cards`, `counter`, `bay` and both of `aisle`'s ends all face a wall closer than that. In `Chapter1.takedown`,
  try the four takedowns in random order. Keep the first whose body point and `thomasEnd` both have a clear line from their start
  (`hasLineOfSight` at 0.5 m height against `host.boxes`). Fall back to n 3 (it ends where it starts, and the body
  lies ≤ 1.05 m away). About 10 lines; it fixes 309's corridor too.
- **E3, the lamp pop indoors (recommended).** There is no pathfinding, so a man in another space walks straight at a
  bulb's pop and slides along the partition. Give `hearNoise` an optional `needsSight`. Pass it from `shootLight` only when
  indoors, so a room man hears a pop if he is within 7 m (`SHOUT_NEAR`) or has a clear line to the glass. The street is
  unchanged. About 6 lines. The lure lists in §5 assume E3.
- **E4, a test.** Add `backroom.spec.ts` in the style of `outlook.spec.ts`: every patrol leg in `BACKROOM_GUARDS` and every
  `BACKROOM_SPOTS` point is clear of the room's boxes (segment against the boxes, with a 0.5 m guard radius).

## 8. Performance (the owner's rule: as light as possible)
| Item | Today | After |
|---|---|---|
| Point lights while inside | 6 (+ hemi) | **6** (+ hemi): the workbench bulb becomes the bay bulb |
| Shadow-casting lights | 0 | **0** |
| New materials | — | **1** (the blowlamp flame). Everything else uses the existing `k.std` hex values or materials, so `k.std`'s cache and the static merge (`mergeStatic`) batch it |
| New textures / models / sprites | — | **none** (canvas textures reused: brick, concrete, crate, the board; the 5 mist sprites as now) |
| New updaters (`k.every`) | 1 | **1** (the flame does not flicker) |
| Collision boxes | ~20 | ~40 (partition pieces, stacks, furniture). LOS rays only run within sight range: negligible |
| Skinned men | 2 | **5**. Off-screen beyond 60 m they freeze (`character-lod.ts`), so nothing changes on the street. Inside, 5 animate at full rate (the hotel floor has 3). This is the largest real cost |

**Lighter variant (if the frame rate inside drops):** use 4 men and drop `tin`. Block **DS** with a 2-tier stack
(`stack(2.7, 3.7, 5.2, 6.6, 2)` on the bay side) so Route B goes back through DT and past the bay man. You lose T3 and
the tin shop's gatekeeper. Both routes still work.

## 9. Pacing
| Beat | Space | Intensity |
|---|---|---|
| In behind the rack: read the room (two pools, two men, the dark wall) | nook | low |
| The choice: north (dark, timing) or south (light, takedowns, clues) | storeroom | rising |
| The aisle mouth, or the lit lane behind the card man | storeroom | high |
| The counting room: clues for nerve (the ledger in front of him) | counting | high, then a release (the cash, the phone: "this is the room") |
| The bay man's beat (A), or the tinsmith (B) | bay / tin shop | peak |
| The trapdoor under the bulb, out of every cone | bay | release → down into the tunnel |

## 10. QA checklist
- A ghost run on each route with no alarm. A run through the counting room collects the board, phone, cash box and ledger unseen.
- Each takedown T1–T5 lands with the body clear of walls (E2).
- A loud run: the waves arrive in order, and the yard is warned only if `counter` is alive for 5 s while alerted.
- Each lure pulls the men listed (with E3), and they come back to their beats.
- Up from the tunnel at `fromTunnel`: nobody sees him arrive.
- Point lights while inside = 6, shadow lights = 0 (the spec 0035 console snippet).
- Specs to touch: 0025 (the back room bullet), 0031 §1 ("2 in the back room" → 5).
