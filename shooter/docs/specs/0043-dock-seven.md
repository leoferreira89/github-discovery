# 0043: Dock Seven (chapter two, the second map)

Decided 2026-12-19 by the user ("build it... take all the decisions"), from a plan merged from four game studio agents
(narrative director, level designer, game designer, technical director). Built the same day.

## The night

The rain has stopped (spec 0042). Thomas isn't working a case now: he wants to reach Jack Hart and ask what "Which one
are you?" meant. Twelve crates and one partner leave on the *Marigold* before the dawn tone. He gets close enough to
hear Jack through her side, and loses him.

## The map: one straight strip

Linear by the user's rule for every map after Delancey ("the first map is a bit confusing"). 205 m west to east, 22 m
wide, the harbour along the south side. Six zones; a gate slides shut behind him at the head of each, and each is a
checkpoint.

| # | Zone | What he does | Men |
|---|---|---|---|
| 1 | Gate road | Past the watchman while he looks back at his stove | 1 |
| 2 | Car park | The black car, empty, cut rope on the seat | 2 |
| 3 | Container lanes | An S between two blocks; two beats in opposite phase, one man at the crossing | 3 |
| 4 | Crane apron | Open ground under a sweeping searchlight | 3 |
| 5 | Warehouse Seven | The thirteenth crate; forcing its lid pulls the men off the east door | 3 |
| 6 | The pier | The *Marigold*; the hatch | 2 |

Fourteen men, role `room` (they see him, they draw: no warning). The next zone's men come out when he is half way
through the one before; those left behind a shut gate are removed unless they are on his heels. One rock pile a zone.

**Where it is.** The dock is built in the same world as Delancey, 600 m east of it (`DOCK_X`), past the fog and the
camera's far plane. Nothing is loaded or disposed between chapters: its collision, lamps (shot out and pooled like the
street's) and ground are part of the one arena. This was chosen over a map registry with dispose/rebuild (the technical
director's proposal) because it leaves Delancey's code almost untouched. Cost: a little more build time and memory at
the first load; nothing per frame while he is on Delancey (the dock's own clock runs only when he is near it).

## What is new

- **The searchlight** (`SEARCHLIGHT`, `searchlightAt`): its pool sweeps the apron in a slow figure of eight. Half a
  second in it and its man whistles: the men within 45 m come to look where he stands (not an alarm). A crate's lee is
  dark (a sight line from the lamp's head). In the pool he is lit for the guards' eyes.
- **Crates aboard** (HUD tally under the objective): 4 of 12 when he arrives; one more each time he is seen, one more
  every 80 s. A count and an award ("AHEAD OF THE TIDE"), never a failure.
- **Checkpoints**: dying sends him back to the last gate he came through, with the guns, rounds and pockets he had
  there (`Carry`, `DockSaved`).
- **Chapter switching**: the results sheet has CONTINUE; `engine.nextChapter()` goes on to Dock Seven with what he
  carries. `Chapter` (story/chapter.ts) is what the engine needs of a chapter; `Chapter1` and `Chapter2` implement it.
- **Two ways in**: by the river road (armed, at the outer gate, under the CHAPTER TWO card), or, if the car's men took
  him (spec 0042's trunk ending), out of the black car's boot in the car park, bare-handed until he finds his gun on a
  bench by the wall.
- **The dawn**: the sky, the fog and the sky light go grey as he goes east (`arena.setAtmosphere`), and to morning
  after the tone. The rain comes back with it.

## The ending

`[E] LISTEN AT THE HATCH` (not while anyone is looking for him). He knocks: "Jack. Jack, it's me. It's Tom." Hart,
through the steel: **"Tom? ...Tom, is that you?"**, then **"That's what the other one said."** The dawn tone
(`SoundBank.dawnTone`, made on the spot). Every man walks home. The *Marigold* sails. The rain starts. The Enforcer
walks out onto the pier and says his one line: "Go home, Pierce. It's late." Results: LEFT BY THE PIER.

## Clues

The watchman's log (twelve crates, "+1. Ask nobody."), the foreman's tally (the destination rubbed out, a red eye for
a name), the thirteenth crate (frost, tubing, wristband No. 0417, no body). As STORYLINE's, with the "+1" added.

## Canon changed

STORYLINE and LEVELS called Dock Seven "a big gunfight". It is stealth first now (the guns still work, and cost
crates). Hart is heard, not seen and not freed. His second line is the second hint of the Mercer reveal.

## Performance

The fog (FogExp2 0.024) hides everything past ~110 m of view depth; the camera sees 250 m. The scenery is batched per
zone (one slab each, `map/dock/dock-cull.ts`), and a slab, the boat or a mist bank is hidden while all of it is past
120 m of view depth, shown again under 112 m. The skyline, the far shore and the gulls (no fog) are never hidden.
Main-pass draw calls looking east from each zone's start (`dock.spec.ts`), before → after: road 214 → 108, park
195 → 95, lanes 166 → 107, apron 144 → 107, warehouse 112 → 82, pier 74 → 52.

- [x] Nothing nearer than 111 m of view depth is hidden, looking any way (`dock.spec.ts`).
- [ ] Looked at in the game (walk the dock east, turn back at each gate): nothing pops at the fog line.

## Files

`map/dock/dock-layout.ts` (data), `map/dock/dock.ts` (scenery), `map/dock/dock-cull.ts` (far culling), `story/chapter.ts`, `story/chapter2.ts`,
`story/thomas-lines.ts`, `arena.ts` (`dock`, `setAtmosphere`), `map/light-pool.ts` (`move`), `map/night-sky.ts`
(`setDawn`), `game-engine.ts` (`chapter`, `startDock`, `nextChapter`, carry and checkpoints), `player.ts`
(`holdEast`), `sound-bank.ts` (`dawnTone`), `ui/chapter-results.ts` (CONTINUE, the extra row), `ui/story-hud.ts`
(the tally), `ui/title-screen.ts` (dev map "Dock Seven").

## As built (2026-12-20)

From the user's notes after playing it.

- **The lorries** ("sloppy, do better"): two 1940s long-nose trucks, a canvas tilt over a wooden bed and a stake bed
  with crates under a tarpaulin, from ChatGPT turnaround sheets (`tools/blender/images/dock/truck_*_sheet.png`)
  through Hunyuan3D shape and paint and `car_painted.py` (`tools/blender/dock_trucks.sh`), as Draco GLBs in
  `public/models/hy/dock/truck_{tilt,stake}.glb`. `map/dock/dock-trucks.ts` loads each once and puts a copy in each
  lorry's slot (its own group in its zone's slab, so the far culling still hides it); a model that cannot load leaves
  the old procedural lorry. The gate road's flatbed trailer is a stake truck now. The three collision boxes are the
  trucks' own size (7 × 2.4 m, 3.3 m high), centred where the old ones stood, so there is no invisible wall round them.
- **The searchlight's shadow**: a SpotLight from the mast's head on the pool (`searchlight.spot`), 512² shadow map,
  its frustum just round the pool. It is always in the scene (no shader change when it is switched), its 45 m cut-off
  keeps it off every other pixel; the map is drawn (`shadow.needsUpdate`) only while the light is on and the camera is
  within 60 m of the pool. The apron's props are merged into batches that cast no shadow (the moon's map stays cheap),
  so what it throws a shadow of is a stand-in: one merged mesh of the crates', pallets', drums', containers', tyres',
  spool's and forklift's solids under the sweep, 6 cm inside them, on layer 7 (`SL_CASTERS`), which only its shadow
  camera has: no eye, ray or other light sees it. Men, the crane's legs and the mast cast as before. The pool's discs
  (0.45 and 0.12) and the bounce light (6) are fainter, so the shadows read in the pool. `dock.spec.ts`: at most 24
  calls in its pass; the main pass's count skips what is on no layer of the eye's, as the renderer does.
- **The steel doors stop bullets, eyes and ears** (the pier's men shot him through the shut pier door): while a door
  gate is more than half shut, the chapter puts a box of it into the world's boxes (guards' sight, hearing, aim, the
  engine's sight lines), and the dock slides an invisible collider with each door leaf, plus one over each door, for
  the player's bullets, tracers, the camera and blood. Chain-link gates still let shots and eyes through.
- **The locked pier door says what it wants**: within 2.4 m of it before the thirteenth crate, Thomas says "Locked,
  and the key's not on this side. Twelve crates, and one that isn't with them. That one first." and the note reads
  LOCKED. NO KEY THIS SIDE: FORCE THE CRATE THAT IS NOT WITH THE TWELVE (again each time he tries it). A body to
  search no longer hides a nearer prompt (the east door's men fall by that door).
- **MARIGOLD on her plating**: the bow and stern names are strips laid on the hull's own outline (the same ten runs a
  curve the extrusion uses), 6 mm off it, so they follow the curve and sail with her.
- **The ending goes by what he did**: if at least half the men who came out are down (dead or taken down), nobody
  walks out: as she pulls off, the Enforcer's voice from her rail, "You cost me a crew tonight, Pierce. Go home, while
  you still have one." Otherwise he walks out onto the pier as before ("Go home, Pierce. It's late."). The tone line
  is "every man on the pier puts down what he is holding..." only if one of them is alive near him; else "The dawn
  tone. There's nobody left on this pier to hear it but me."
- Draw budgets (`dock.spec.ts`): lanes 112 → 114, coming back 130 → 132 (the lorries are draws of their own now).
