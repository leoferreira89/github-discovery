# 0057 — Enemy AI roadmap: what they see, what they hear, where they walk

**Status:** Phase 1 built 2026-12-22 (P1-P8, B3, the straight-line half of P11, P13 v1; scenarios 1, 2, 4-8 in
`story/ai-scenarios.spec.ts`). Phase 2 built 2026-12-22 (N1-N7, P9-P12; scenarios 3 and 9, and every man's beat on every
map in `story/nav.spec.ts`). Phase 3 is not started.

Where phase 1 differs from the plan below:
- A wire fence or a shut wire gate is seen through, but stops the guards' bullets: a man who only sees Thomas through
  wire doesn't fire, he walks along it.
- The meter's distance comes from `noticeTime` alone (0.5 s at 2 m, 2.4 at 10, 3.5 far off); a second falloff on top
  made 20 m take 14 s. Head and chest in view count as plainly seen (`AWARE.points.enough`).
- Searching men fill the meter twice as fast, the black car's men three times. The yard's man gives his warning when he
  is sure; outside the yard he only watches. Policemen use the same meter, and still never fight.
- Sounds: a thin partition x0.5, a wall x0.35; what carries 30 m or more loses less (the square root).
- Bodies and kills on a roof are looked for at the roof's height (they were looked for at the street's).
- Still open from phase 1: the box/model audit (A7). The numbers are in `AWARE` (perception.ts).

Where phase 2 differs:
- The floors are listed in each map's layout (`STREET_FLOOR`, `DOCK_FLOOR`, `WHITLOCK_FLOORS`); a dock's gate or a door is a
  box with `moves`, asked about each time, so one graph serves all the dock. A man's width there is the widest capsule's.
- The only way between floors is the drop from the Whitlock's roof to the Linden Arms (`WHITLOCK_DROPS`). No man climbs the
  fire escape or a ladder; a man with no way to Thomas goes as near as his own floor lets him.
- Another way after 0.9 s without headway, not 0.6: a kerb takes up to 0.7. Loose props aren't in the graph: he pushes them.
- Light (P9) is still yes or no, not a level: in a lamp's reach with nothing solid between it and his chest, for the men and
  for the HUD's IN SHADOW alike. Rooms go by the summed lamps as before, without shadows.
- The rain hides up to 30% of his footsteps outdoors (every outdoor map); landings and steps on a roof's gravel carry 30% further.
- The overlay draws each man's way (blue; red while he is stuck), not the whole graph.

The plan was drawn 2026-12-20 by the technical director from a read of the guard code. The
user: "The enemies are too stupid. Some times they see/hear you when they shouldn't, some times they don't see/hear you
when they should. They are not good at going around walls/objects, etc... Draw a plan of what we can do about that."

Paths are relative to `src/app/features/game/engine/`. Line numbers are from 2026-12-20; other agents were editing at
the time (`story/chapter2.ts` moved while this was read).

## 1. How it works now, in short

- **One brain for every map.** `story/guards.ts` (`GuardSystem`) runs all the Eye's men and the police: states `post`,
  `patrol`, `walk`, `watch`, `warn`, `alert`, `search`, `leave`, by role (`lookout`, `yard`, `ambush`, `room`). The
  dock's and the Whitlock's men are all `room` men (`chapter2.ts:135-137`, `chapter3.ts:211-213`).
- **Sight** (`GuardSystem.sees`, `guards.ts:1079-1103`): a range (24 m in light, ×0.6 crouched, 45 m once he is
  hunting or searching, ×0.6 in the dark outdoors, 0.5 m in a dark room unless the torch is on him), then a 124° cone
  (`perception.ts:13`), then `lineTo` (`guards.ts:1109-1116`): one ray from his eyes (feet + 1.6 m) to Thomas's chest,
  failing that one to his head.
- **Noticing:** only the six men in the back room and two at the dock are `wary` (they fill a meter, `NOTICE`,
  `guards.ts:336`). Every other `room` man is sure **at once inside 6 m**, else after **1.2 s** of looking at any range
  (`ROOM_SURE`, `ROOM_STARE`, `guards.ts:330, 343, 687`).
- **Light:** `litAt(x, z)`: is Thomas's spot inside a working lamp's radius (`map/lights.ts:74`); the dock adds the
  searchlight's pool with a ray from the lamp head (`chapter2.ts:545-550`), the Whitlock adds the lamp's floor
  (`chapter3.ts:493`).
- **Hearing:** a circle. Shots: 45 m open, 5 m silenced (`perception.ts:47`); running feet 4.5 m
  (`game-engine.ts:83`); rocks, punches, the ladder, the winch: each its own radius. Indoors (map 1's rooms only) a
  sound past 7 m needs a clear line (`perception.ts:107`).
- **Walking:** straight at the goal. A capsule slides along what it hits; stuck 0.3 s, he side-steps for 1.2 s, left or
  right at random (`guards.ts:1329-1365`). Only the back room has a way round the walls (`story/nav.ts`, 51 hand-placed
  points; `chapter1.ts:931` is the one `new Nav`).
- **Blocking:** every line test (`segmentBlocked`, `enemy.ts:336`) loops over `host.boxes`, which is the whole world's
  Aabb list: the street's, the dock's, the Whitlock's and every room's (`arena.ts:402-403`).

## 2. What is wrong, and why

Each item has the cause, where it is, and what the player feels. The ones marked **(user)** are what was reported.

### A. Seen when he shouldn't be

| # | Cause | Where | What the player gets |
|---|-------|-------|----------------------|
| A1 **(user)** | **Shut gates and doors don't block sight, or the shots that follow it.** A dock gate's leaf is only a Rapier barrier (`physics.ts:147`; `updateBarriers`, `chapter2.ts:446-470`), never an Aabb; sight, hearing and the guards' aim use `host.boxes` only. The warehouse's west wall has its 3.2 m doorway open in the boxes (`dock-layout.ts:199-200`) | `guards.ts:1109-1116`, `guards.ts:1201` (fires when `sees`), `chapter2.ts:1268` (no wall test on the shot) | "When I'm inside the warehouse the enemies from the dock can shoot through the still closed gate." The tracer of a miss also flies through the leaf: the leaf mesh is not in `activeColliders` (`game-engine.ts:2504-2517`) |
| A2 | **Instant certainty for nearly everyone.** A non-wary `room` man inside 6 m alerts on the first frame of a line, in the dark, crouched, at the very edge of his cone; past 6 m, 1.2 s of looking alerts him whether Thomas is at 7 m or 23 m | `guards.ts:687`, `:330`, `:343`; the dock's men are non-wary but two (`chapter2.ts:163-164`) | "He saw me the moment I peeked." No warning, no "?" |
| A3 | **A man in a fight sees all round.** In `alert` and `warn` the cone is skipped | `guards.ts:1101` | Flanking him is pointless: he turns on you through the back of his head |
| A4 | **Searching means 45 m eyes.** In `search` (looking into a noise) the range is the fight's 45 m (27 m in the dark) | `guards.ts:1086`, `:1089` | A rock to pull a man away makes him see you across the yard |
| A5 | **Knowing where a shot came from by line alone.** `placeOf` gives a man Thomas's exact spot if `lineTo` is clear, with no cone, no range and no light test. A man 40 m off with his back turned hears a shot and walks straight to him; seeing a man drop does the same | `guards.ts:1122-1132`; used by `onPlayerShot` (`:479`), `onGuardHit` (`:538`), `witnesses` (`:1051`) | Silent-ish shots from the dark are punished as if they were seen |
| A6 | **No vertical limit on the cone.** The cone is a yaw test on x, z (`perception.ts:58-63`) and range is 2D (`guards.ts:657`) | `perception.ts:58`, `guards.ts:1099` | On the Whitlock's fire escape, a man on the street 8 m below, looking along the street, sees him as if level |
| A7 | **The boxes don't match the models drawn on them.** Sight tests the Aabb, the player judges by the model. The lorries are one 3.4 m box over their whole length, cab and all (`dock-layout.ts:143, 153, 156`); other solids are lower or narrower than what is drawn | `dock-layout.ts:134-228`, `whitlock-layout.ts`, `map/layout.ts:603-617` | He crouches behind what he sees as cover, the box under it is lower or narrower, and he is seen "through" the prop. Or the other way: hidden behind nothing he can see |
| A8 | **Light is a circle on the ground.** `litAt` ignores walls and floors: the warehouse door's lamp (`dock-layout.ts:271`, reach 6 m) lights the first 5 m inside the shed's wall | `map/lights.ts:74` | Seen in what looks like a dark corner |
| A9 | **Behind him, a standing man within 2 m is "felt"** even when Thomas is still | `guards.ts:1101` | Sneaking up standing (not crouched) for a takedown fails at 2 m |
| A10 | **Loose props hide nothing.** Trash cans, drums and crates that are physics bodies are left out of the boxes (`map/layout.ts:613-615`) | | He hides behind a trash can on Delancey and is seen through it |

### B. Not seen when he should be

| # | Cause | Where | What the player gets |
|---|-------|-------|----------------------|
| B1 | **Chain-link fences are solid walls to the eye.** Every `fence` is a 3 m opaque box (`dock-layout.ts:140, 149-150, 176`; `map/layout.ts` `FENCES`); the dock's lanes fence is meant to be seen through ("a fence he can see the apron through", `dock-layout.ts:175`). Warehouse racks (4 m, `:205-207`) and the Whitlock's iron railings and grated landings (`whitlock-layout.ts:219-231`) are solid too | `enemy.ts:336` (every box blocks) | Standing in plain view behind a wire fence, unseen. Crouched behind a railing, safe |
| B2 | **Invisible walls block sight**: the water `edge`s (`dock-layout.ts:138, 219-222`), Delancey's `BOUNDARY_WALLS` and `END_WALLS` (`map/layout.ts:583-601`) are 3 m opaque boxes nobody can see | same | Men can't see across the street's open ends or along the pier's edge |
| B3 | **Searching men are deaf.** `hearNoise` skips anyone not `unaware` (`guards.ts:506`): a man already looking into the first rock ignores the second, a shot apart | `guards.ts:506` | "I threw another rock and he didn't care" |
| B4 | **The dark at the dock is 14 m for everyone, all night.** Outdoors away from a lamp, range is 24 × 0.6 (`guards.ts:1089`), whatever is behind Thomas: a man stood against the lit warehouse door or the searchlight's pool is a silhouette, and still unseen at 15 m. And the searchlight's lee is dark to the rules (`chapter2.ts:549`) though until today the picture showed no shadow there (the spot shadow being added now: spec 0056 L2) | `guards.ts:1083-1094` | Inconsistent: sometimes seen in "shadow", sometimes not seen in plain view |
| B5 | **Two sample points.** Chest and head only (`guards.ts:1113-1114`): his legs and hips under a raised trailer or past a pallet's corner never count | `guards.ts:1109-1116` | Rarely matters, but makes cover by halves (a 0.9 m wall) all-or-nothing |
| B6 | **The warehouse is "outdoors" to the guards.** The dock's host has no `indoors` (`chapter2.ts:259-282`), so the shed's men carry no torch and see 14 m in its dark; map 1's rooms do the opposite (0.5 m without a torch). The engine's `indoors` (`game-engine.ts:271`) is map 1's rooms only, so the Whitlock's and the dock's interiors never get the indoor hearing rule (`game-engine.ts:2114, 2128`) | | The same dark room behaves three ways in three maps |

### C. Hearing that ignores walls

| # | Cause | Where | What the player gets |
|---|-------|-------|----------------------|
| C1 | Every sound is a circle on x, z: walls, floors and doors don't exist for it. Only map 1's rooms have the "through a wall, only 7 m" rule | `guards.ts:458-495` (shots), `:503-521` (noises), `perception.ts:96-98` | A rock in the dock's first lane is heard by a man in the second, through 7.8 m of stacked containers; then he walks straight at it into the containers (D1) |
| C2 | Height is ignored: a noise on the Whitlock's roof is heard on the street below as if beside him | same | |
| C3 | Steps make noise only when running, 4.5 m, on any floor; landing from a jump or a double jump makes none; the fire escape's iron rings only for the neighbours (`chapter3.ts` `updateNeighbours`), not for the men | `game-engine.ts:2066-2073` | Jumping about on crates next to a guard is silent |
| C4 | No masking: the rain, the train, the harbour don't cover anything | | |

### D. Walking round things

| # | Cause | Where | What the player gets |
|---|-------|-------|----------------------|
| D1 **(user)** | **No way round anything outside the back room.** `via` routes only where a chapter set `nav` (`guards.ts:1300-1311`); the street, the dock and the Whitlock have none. A man walks straight at his goal | `guards.ts:1286-1311`, `chapter1.ts:931` | Men leaning on containers, hugging a truck's side, stuck at a fence's end |
| D2 | **The unstick is a coin toss.** Stuck 0.3 s: he side-steps 1.2 s, 70% the same side as last time, 30% the other (`guards.ts:1355-1361`). His **facing doesn't follow the side-step** (`walkTo` turns him to the goal, `:1295`), so he crab-walks: the gait picks the strafe clip, then the walk again | `guards.ts:1329-1365`, `enemy.ts:254-284` | Dithering at corners. A likely part of "thugs shaking when walking" (to confirm with the overlay, §3.1 P13) |
| D3 | **In a fight he goes straight at Thomas whenever he sees him** (`guards.ts:1156`): a clear eye line over a crate is not a clear walk. The knife man runs into the crate; a man on a roof runs off it toward Thomas on a lower one | `guards.ts:1156`, `:1168-1178` | |
| D4 | **Strafing and backing off are blind.** The gunman's side-step and back-step (`guards.ts:1190-1197`) don't look where they go: into walls (he slides), off roof edges (the capsule falls) | | Men walking off the Whitlock's roofs; men stuck strafing into a wall |
| D5 | **The back room's Nav has edges too.** Rays at a fixed world height `RAY_Y = 0.5` (`nav.ts:19`), so it can't work on a roof or a landing; links worked out once (`nav.ts:64`), so a door that opens later is not known; no route means "walk at it" (`nav.ts:87`) | `story/nav.ts` | Can't be reused for the Whitlock as it is |
| D6 | **Nobody keeps out of anyone's way.** Capsules collide (`ragdoll.ts:13`), so two men in a 1.5 m lane push and slide on each other | | Two men meeting in a lane stall |
| D7 | **Search is standing and turning.** At the last known spot a hunting man spins left and right for 7 s, then goes home (`guards.ts:784-793`) | | Easy to wait out; also, he never looks behind the crate next to the spot |

### E. Cost (why only two rays today)

Every ray tests every box in the world (`enemy.ts:336-349` over `arena.ts:403`). Per guard per frame: 1–2 rays for
Thomas, plus body scans 4 times a second per body. More rays (§3.1) need a **broadphase** first: a uniform grid of the
map's own boxes, so a ray tests the dozen boxes in the cells it crosses.

## 3. The plan

### 3.1 Perception

| # | Change | What it fixes | Effort | Risk | Files |
|---|--------|---------------|--------|------|-------|
| P1 | **Sight boxes with a kind.** `Aabb` gets an optional `sight: 'block' \| 'see' \| 'part'` and `sound` (how much a wall lets through). Fences, railings, grated landings: `see` (0.85 of a clear line: the wire costs a little). Racks: `part` (0.5). Invisible walls: `see`, and they let sound through. Built from each map's solid kind (`DockSolid.kind`, `WhitlockSolid.kind`), so the layout files stay the one truth. Sight and hearing use them; movement and bullets keep using every box as now | A7, B1, B2 | 1.5 | Low: a fence that should hide (a boarded one: `whitlock-layout.ts:210`) must stay `block` | `collision.ts`, `enemy.ts`, `story/perception.ts`, `map/dock/dock-layout.ts`, `map/whitlock/whitlock-layout.ts`, `map/layout.ts` |
| P2 | **Doors and gates are occluders.** `GuardSystem.setDoor(id, box, shut)`: a shut door blocks sight, the guards' aim and most sound; the chapters call it where they set the barrier (`chapter2.ts:460`, the Whitlock's window and roof door). The leaf mesh joins `activeColliders` while shut, so a miss stops on it | A1 (the user's report) | 1 | Low | `story/guards.ts`, `story/chapter2.ts`, `story/chapter3.ts`, `map/dock/dock.ts` |
| P3 | **Loose props as dynamic occluders**: the trash cans', drums' and crates' current Rapier boxes, refreshed 4 times a second into the sight list | A10 | 0.5 | Low | `physics.ts` (an `aabbOf(root)`), `story/guards.ts` |
| P4 | **A broadphase**: each `GuardSystem` gets its own map's boxes in a 4 m uniform grid; rays walk the grid (3D DDA) | E; pays for P5 | 1 | Low: a box spanning many cells is listed in each | new `story/sight-grid.ts`, `enemy.ts` |
| P5 | **Multi-point sight.** Three points: head (the head bone, as now), chest, hips (feet + 0.55 m, crouched 0.4). Each clear point adds its weight (head 0.25, chest 0.45, hips 0.30), times the box's `sight` factor. "Head only" stays as it is for the aim | B5; makes a half wall half cover | 1 | Low | `story/guards.ts` (`lineTo`), `player.ts` (`hips()`) |
| P6 | **One awareness meter for every man** (the wary rule, spec 0053, made the default and the `ROOM_SURE` instant gone). Each frame: `seen = points × cone × light × stance × motion × distance`, and the meter fills at `seen / noticeTime(dist)`: <br>• **cone:** focus ±25° = 1; peripheral 25–62° = 0.35; vertical: above +25° or below −40° from his eye line = 0.3 (men don't look up); outside = 0 <br>• **light:** Thomas lit 1, dark 0.45; a **silhouette** bonus (+0.4) when the ray past him lands on a lit surface (one extra ray from the guard through Thomas, 6 m on) <br>• **stance:** standing 1, crouched 0.55, prone/dive 0.4 <br>• **motion:** still 0.6, walking 1, running 1.4 <br>• **distance:** 1 to 6 m, falling to 0 at the range <br>Thresholds: 0.3 "?" and a look; 0.6 he walks to the spot; 1 he is sure. Within 1.2 m in the focus cone: sure at once. The meter drains at 0.25/s, slower (0.1/s) for a man who was at 0.6 | A2, A6, A9 (felt only if moving), B4 | 2 | Medium: every mission's feel changes; tune per mission with the scenarios (§3.4). Policemen who must never fight (`noAlert`) keep their own rule | `story/guards.ts`, `story/perception.ts` |
| P7 | **Eyes in a fight and in a search.** Alert: the cone stays (focus ±40°, peripheral to 75°), he turns fast toward the last known spot and toward any shot; no 360° view. Search: daytime range (24 m), not 45 | A3, A4 | 0.5 | Low | `story/guards.ts:1083-1101` |
| P8 | **"Where was that?" by what he perceives.** `placeOf` uses the P6 test (in cone, in range, lit enough), not a bare line; a man who can't see Thomas guesses, as now (`HEARD`) | A5 | 0.5 | Low | `story/guards.ts:1122-1132` |
| P9 | **One light function, for the guards and the HUD.** `lightLevel(x, y, z)`: the nearest 2 lamps' falloff at his chest, each with a ray from the glass (a wall or a crate puts him in its shadow), the searchlight with its ray (already, `chapter2.ts:549`), the room's lamps by floor (`chapter3.ts:493` generalised), his own muzzle flash. The HUD's shadow marker (`game-engine.ts:1728`) reads the same number, so what the player is told is what the men go by | A8, B4, B6 | 1.5 | Low | `map/lights.ts`, `story/guards.ts`, `game-engine.ts`, the chapters' hosts |
| P10 | **Indoors per map.** `GuardHost.indoors` asked of the guard's spot, not Thomas's room: the dock's warehouse and the Whitlock's rooms are indoors (torches, the indoor hearing rule); map 1's rooms as now | B6 | 0.5 | Low | `story/chapter2.ts`, `story/chapter3.ts`, `game-engine.ts:2114, 2128` |
| P11 | **Sound that knows walls.** A noise reaches a man if the **path length** to him (over the nav graph of §3.2, through open doorways) is within the radius; through a wall, ×0.35 the radius (a `sound` factor on the box); a shut door ×0.5; another floor ×0.5. Steps by gait and floor: walk 0, run 4.5 m, landing 5 m, a double-jump landing 7 m; iron (fire escapes, the boat's deck) ×1.6, gravel roofs ×1.3; the rain masks ×0.7 on the street. **Searching men hear** (B3), and a second sound moves their search | C1–C4, B3 | 2 | Low (radii need tuning) | `story/perception.ts`, `story/guards.ts`, `game-engine.ts:2066-2073`, `player.ts` (landing event) |
| P12 | **Reaction time.** Sure of him, a man takes 0.35–0.6 s (by distance) to turn and draw before the first shot; surprised up close (< 3 m, from behind) 0.8 s. Bark first ("There he is!"), then fire | The "shot the moment I peeked" feel | 0.5 | Low | `story/guards.ts` (`alert`, `fight`) |
| P13 | **The debug overlay** (dev builds; a key, and `eng.ai.overlay(true)`): per guard, the focus and peripheral fans on the floor, the P5 rays (green clear, red blocked, yellow `see`), the meter as a bar over his head with the factor that dominates ("dark", "crouched", "peripheral"), his state and goal, his path. The sight boxes as wireframes coloured by kind, so a box that doesn't match its model is plain to see (A7). A noise draws its circle and marks who heard it and why not. `eng.ai.explain(id)` prints the last second of decisions; a ring buffer of decisions can be dumped after a "he saw me through that!" moment | Finds the rest; checks A7 map by map; the "shaking" check (D2) | 1.5 | None (dev only) | new `story/ai-debug.ts`, `game-engine.ts` (a dev hook) |

### 3.2 Navigation

Every map is built of axis-aligned boxes. That decides it.

| Option | For | Against | Verdict |
|--------|-----|---------|---------|
| Hand-placed points (today's `Nav`) | Works in the back room | Hand work per map; one floor; no doors | Keep its search code, drop the hand points |
| **Visibility graph built from the boxes** | In a world of boxes the shortest path bends only at box corners: nodes at every box corner pushed out by a man's radius plus 0.15 m, dropped where they fall in a box or off the floor; links where `Nav.clear` passes. Exact, pure TypeScript, deterministic, tested in vitest with the real layouts, built at load in milliseconds per zone (the dock's ~75 solids give ~300 nodes; it is built per zone, as the gates cut it) | Needs floors (layers) and hand links for stairs, ladders, roof gaps | **Phase 2** |
| Grid A* (0.4 m cells per floor, rasterised from the boxes, then string-pulled) | Handles anything; easy | Memory and query cost grow with area; paths need smoothing | The fallback for odd shapes |
| recast-navigation-js (Recast/Detour in WASM) | Real navmesh, a crowd with avoidance, off-mesh links for ladders, a tile cache for doors | ~1.5 MB of WASM, async start, heavier tests; our input would be the same boxes turned into triangles | **Phase 3, only** if the Whitlock's floors outgrow the graph |
| three-pathfinding | Small | Needs a navmesh authored in Blender, no avoidance; our maps aren't Blender scenes | No |

The plan:

| # | Change | What it fixes | Effort | Risk | Files |
|---|--------|---------------|--------|------|-------|
| N1 | **`NavGraph` from boxes**, per map and per floor (`y` layers: the street, a roof, a landing), with authored links between floors (the fire escape's flights, the ladder, the plank over the gap at `whitlock-layout.ts:192`, the trunk). Rays at the floor's height + 0.5, not world 0.5 (D5). A* over it, with a straight-line check first (as `Nav.route` does) | D1, D5 | 3 | Medium: a missed link leaves a man walking at a wall; the debug overlay draws the graph | `story/nav.ts` (rewritten, its API kept), `map/dock/dock-layout.ts`, `map/whitlock/whitlock-layout.ts`, `map/layout.ts`, the chapters |
| N2 | **Doors on links.** A link through a gate or a door is tagged with it; shut, the link is off (P2's `setDoor` sets both) | A guard planning a way through a shut gate | 0.5 | Low | `story/nav.ts`, `story/guards.ts` |
| N3 | **Path following**: steer at a point 1.2 m ahead along the path (rounded corners, no hard turns), face where he walks (D2), slow at a sharp corner, arrive at 0.5 m | D2 (and likely the shaking) | 1 | Low | `story/guards.ts` (`walkTo`, `via`, `move`) |
| N4 | **Keeping out of each other's way**: separation steering (pushed off any other man within 1.2 m, weighted by how head-on they are), and the one with the lower id yields in a lane: waits 0.5 s, steps aside | D6 | 1 | Low | `story/guards.ts` |
| N5 | **Stuck recovery**, replacing the coin toss: no progress along the path for 0.6 s → re-route from where he is, with the link he was on marked bad for 5 s; still stuck at 2 s → step back 0.5 m and re-route; at 4 s → give up the goal and go to the nearest node (the overlay says so) | D2 | 0.5 | Low | `story/guards.ts:1329-1365` |
| N6 | **Fight moves through the graph**: going for Thomas uses the path even while he sees him, unless the straight walk is clear (D3); a side-step or back-step is tried against the floor and the boxes first (`floorUnder`, a 0.5 m probe) and not taken off an edge or into a wall (D4) | D3, D4 | 1 | Low | `story/guards.ts:1141-1226` |
| N7 | **Sound over the graph**: P11's path length comes from N1 (and a sound through a shut door uses the door) | C1 | (in P11) | | |

### 3.3 Behaviour

| # | Change | What the player sees | Effort | Risk | Files |
|---|--------|----------------------|--------|------|-------|
| B-1 | **Investigating, properly.** A man going to see a noise or a glimpse: walks (not runs) to 1.5 m short of the spot, gun up, stops, looks at the spot and the two nearest cover corners (from N1's nodes), then 3 s of looking round, then back to his beat with a line | Readable and fair: the player can watch him look and slip past | 1 | Low | `story/guards.ts` (`search`) |
| B-2 | **Searching for a man he lost** (D7). From the last known spot and the way Thomas was going (his velocity at the last sight), pick 3–5 search points from the graph: the nearest corners out of the guard's own line of sight, weighted toward that way; walk them, checking each. Two men searching get different points (a shared "already searched" set, 20 s) | Hunts that sweep a zone instead of spinning on a spot | 2 | Medium: too good a search makes the dock's zones a gunfight; tune the time (≈ 25 s) | `story/guards.ts`, new `story/search.ts` |
| B-3 | **Talking to each other.** A shout carries what he knows (where, how sure, how long ago); men who hear it keep the shouter's confidence, less a little. A searching man calls "Nothing here" at the end; a man who has been down a while and doesn't answer is missed by his nearest friend, who goes to his post (once per man, 40 s; off in map 1) | The Eye's men work as a crew, and a quiet takedown is still quiet for a while | 1.5 | Medium: the "missed man" can make the dock harder; per-mission switch | `story/guards.ts` (`alert`, `witnesses`) |
| B-4 | **Cover.** Cover points built with the graph: box edges 0.9–1.6 m high, both sides. A gunman in a fight takes the nearest one within 8 m that hides him from Thomas when crouched and has a line when standing; then peeks (1–1.6 s), fires, ducks (1.5–3 s) | Firefights with rhythm: you can wait for the duck and move | 2 | Medium | `story/guards.ts`, new `story/cover.ts` |
| B-5 | **Flanking.** With two or more alert men on him, one holds and fires from cover, another takes a path to a node that sees Thomas's last spot from at least 60° to the side and isn't in his current view | They come round; standing still behind one crate stops being safe | 1.5 | Medium: unfair if it lands behind him unseen; bark when going ("Go round!") | `story/guards.ts` |
| B-6 | **Morale stays as it is** (spec 0051: disarmed men fetch or run), and joins cover: a man who lost two friends in sight goes to cover and doesn't advance | | 0.5 | Low | `story/guards.ts` |

### 3.4 The test harness

`story/guards.spec.ts` already builds a `GuardSystem` on a fake host with boxes (`guards.spec.ts:23-46`) and steps it
(`run`, `:58`). Build on that:

- A **scenario builder** (`story/ai-scenarios.spec.ts`): load a map's real boxes (`dockBoxes()`, `whitlockBoxes()`, the
  back room's), place a man (spot, facing, state) and Thomas (spot, stance, moving, lit), step N seconds, and assert:
  `sees` / never sees, `notice ≥ x` by `t`, reached the goal by `t`, never stuck over 1 s, heard / didn't, `shoot`
  called or not.
- **The user's reports as tests** (each fails today, passes after its fix):
  1. The warehouse door shut, a man on the apron facing it, Thomas inside: never sees him, never shoots (A1).
  2. The lanes fence: a man on the apron sees Thomas standing lit 10 m past the wire (B1).
  3. A rock in lane 1, a man in lane 2: he hears it only if near the cross-lane gap, and if he does, walks round
     through the gap without being stuck a second (C1, D1).
  4. A second rock moves a searching man (B3).
  5. Crouched in the dark behind 1.2 m crates at 8 m: not sure in 5 s; standing in the light: sure within 2 s (A2).
  6. At 50° off his facing, 15 m, crouched and still in the dark: no "?" in 3 s; running in the light: a "?" (P6).
  7. Thomas on the Whitlock's second landing above a man on the street looking along it: no sighting in 2 s (A6).
  8. An alert man does not see Thomas standing right behind him (A3).
  9. A roof man in a fight never leaves the roof (D4).
- **Invariants**, run over random spots: if every sample point is blocked by `block` boxes, the meter never rises; a
  path from the graph never crosses a box; every graph node is on a floor.
- **A box/model audit** (in the browser, dev hook): for every solid with a model, the model's bounding box against its
  Aabb, flagging more than 10 cm off (A7). Run once per map after any prop change.

Tests run with `physics: () => null` (the box-sliding path, as now). Rapier's capsules are checked in the browser
with the overlay on.

## 4. Phases, effort and risk

### Phase 1: the bugs the user can feel (about 9–10 days)

| Order | Items | Days | Fixes |
|-------|-------|------|-------|
| 1 | P2 doors and gates block sight, aim and the miss's tracer | 1 | the warehouse shoot-through (user) |
| 2 | P1 sight boxes with a kind; P3 loose props | 2 | fences, rails, invisible walls, trash cans |
| 3 | P4 broadphase | 1 | pays for 4 |
| 4 | P5 three points; P6 the meter for everyone; P7 fight and search eyes; P8 `placeOf` | 3 | "sees me when he shouldn't" |
| 5 | B3 and the cheap half of P11 (straight-line wall test, `sound` factor, searching men hear, landings) | 1 | "doesn't hear me when he should", "hears through walls" |
| 6 | P13 the overlay (v1: cones, rays, meter, boxes, noises) | 1.5 | finds the rest; checks D2 |
| — | Scenarios 1, 2, 4–8 written first, alongside | (in the above) | |

Risk: medium. Every mission's difficulty shifts (A2 alone makes the dock easier up close and fairer far off). Each
mission gets a play-through with the overlay before Phase 1 is called done, and the spec's numbers (§5) move as one
table.

### Phase 2: walking round things (about 10 days)

N1 graph (per map and floor, with authored floor links), N2 doors, N3 path following, N4 avoidance, N5 stuck
recovery, N6 fight moves through the graph, the full P11 (sound over the graph), P9 one light function, P10 indoors
per map, P12 reaction times. Scenarios 3 and 9 pass. Risk: medium (the Whitlock's floors are the hard part; the
overlay draws the graph).

### Phase 3: behaving like a crew (about 10 days)

B-1 investigating, B-2 searching, B-3 talking to each other, B-4 cover, B-5 flanking, B-6 morale in cover; then a
tuning pass mission by mission. Optional: a two-day recast-navigation spike if the graph strains on the Whitlock. Risk:
medium to high for difficulty: each behaviour gets a per-mission switch, and map 1's missions keep today's tuning
until each has been played through with the overlay.

## 5. The numbers, proposed (one table to tune)

| What | Now | Proposed |
|------|-----|----------|
| Sure at once | 6 m (non-wary), 1.6 m (wary) | 1.2 m, focus cone only |
| Time to sure at 2 m / 10 m / 20 m, standing, lit, moving | 0 / 1.2 / 1.2 s (non-wary) | 0.5 / 2.5 / 3.5 s |
| Crouched, dark, still | the same, range ×0.36 | ×(1/0.55)(1/0.45)(1/0.6) ≈ 6.7× as long, range as now |
| Cone | 124°, no vertical limit; 360° in a fight | focus 50°, peripheral 124°, ×0.3 above +25° / below −40°; fight 80° / 150° |
| Search range | 45 m (27 m dark) | 24 m (14 m dark) |
| Felt from behind | standing within 2 m | moving within 1.5 m |
| Running steps | 4.5 m | 4.5 m; landing 5 m, double-jump landing 7 m; iron ×1.6 |
| Through a wall | the full radius | ×0.35; shut door ×0.5; another floor ×0.5 |
| First shot after sure | ≈ 0.7–1.3 s (fire cooldown) | 0.35–0.6 s turn and draw, then the cooldown |
| Lost him | spin 7 s at the spot | 3–5 search points, ≈ 25 s |
