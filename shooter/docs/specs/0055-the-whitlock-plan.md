# 0055 · Map 3 plan: The Whitlock (Linden Avenue)

**Status:** plan only, nothing built. Drawn 2026-12-19 from two agent reviews (the story so far; what the engine can
reuse) at the user's request: "draw a plan with the agents for the next map/stage of the game".

## 1. Why this map

The story bible already names it (`docs/story/STORYLINE.md` Act II, "Chapter 5 in detail"; `docs/story/LEVELS.md` §5):
after Dock Seven comes night 2 and **Eleanor Graves's apartment house, the Whitlock, on Linden Avenue**. Everything
planted so far points there:

- chapter 1: the TV bulletin naming Dr. Eleanor Graves of the Whitlock, the bus transfer "punched for LINDEN AV", the
  linden leaves on his shoes, the photograph of the two of them;
- chapter 2: the hospital wristband **No. 0417** in the thirteenth crate, and Hart's "That's what the other one said."

It pays off 0417 (circled in her notebook), gives the next two places (Saint Lucan, the Odeon), and is the first time
the player hears that there is a "day crew". It was built once as a 2D chapter; this is its 3D version.

Two other candidates were looked at and set aside: Saint Lucan Clinic (skips ahead of the bible) and following the
Marigold downriver (not in the bible; the facility is Act V).

## 2. What makes it different from maps 1 and 2

Map 1 is an open street, map 2 a long flat strip with guns. Map 3 is **small, vertical and unarmed in spirit**:

- **The police are not enemies.** Seen by one, Thomas is walked back to the corner (a checkpoint), never shot. Shooting
  a policeman is not possible (his gun stays holstered on Linden Avenue: the prompt and the fire button are off).
- **A climb.** Street → alley → fire escape (three landings) → her window on the top floor → the roof.
- **A hide.** Two of the Eye's men come in while he is inside; he must be in the wardrobe before they reach the room.
- **A getaway.** Back out over the roofs with the crew behind him: the one part where they are hostile and armed.

Target length: 8 to 12 minutes first time; a speed run cannot go under about 4 (three required beats and one timed
wait).

## 3. The mission, in order (linear: the user's rule)

Each zone shuts behind him, as at the dock.

| # | Zone | What he must do | Stealth problem | Optional finds |
|---|------|-----------------|-----------------|----------------|
| 1 | **Linden Avenue** | Find a way round the cordon | A policeman at the taped door, a patrol car with its lamp turning; lit pavement | Talk to the policeman; the patrol car's radio; the bus stop's timetable with no times; the linden leaves |
| 2 | **The alley** | Get the broom handle from the bins, hook the fire-escape ladder down | A policeman walks it with a flashlight; the ladder's clatter brings him over; [E] HIDE behind the dumpsters | A cellar door, chained (the day crew's way in) |
| 3 | **The fire escape** | Climb three landings to her window | Lit windows on two landings: a neighbour looks out if he runs or stands in the light | A neighbour's radio: the late edition |
| 4 | **Her rooms** | **Required read:** the scrubbed rug, the moved rug, the loose board; the butter knife; **her notebook** | None at first; then the crew's key in the door: reach the wardrobe in time, listen | Empty patient folders (0417); the diploma (Vesper Medical College); the twin brass frame, face-down |
| 5 | **The roofs** | Out of the window, up, across two roofs to the far stair | The crew is after him: two on the roof, one coming up the fire escape; water tanks, chimneys, skylights for cover; rock piles | The view of the river and Dock Seven's lamps |
| 6 | **The far roof** | The decision: keep the notebook whole, or tear out the pages with his name | None | — |

Rules already agreed for every mission, applied here:

- **Detective beats:** one required read (zone 4: the rug, the board, the notebook) and optional finds in every zone.
  Detective mode (hold C) shows the drag mark under the rug and the crew's footprints from the cellar door.
- **Rock piles** in zones 2, 3 and 5 (carry 5): the alley's bins, a flower box on a landing, the roof's gravel.
- **Linear:** one way on; gates are the pulled-down ladder, her window, the roof door.

## 4. The map

Built in the same world as the others, far from both (as the dock is at x 600): **x 1000**, about 70 m by 40 m, 25 m
tall. Small on purpose: the detail budget goes into one building.

- **Linden Avenue:** 60 m of a quiet street on the hill, trees, a bus stop, parked cars, the Whitlock's stone front
  with its taped doors. The far side is a row of fronts (backdrop). Reuses the street's building kit and props.
- **The alley:** 4 m wide behind the Whitlock, bins, dumpsters, the fire escape, a cellar door.
- **The Whitlock's back:** brick, lit windows (the moving windows from today's work), the iron fire escape as real
  geometry with collision.
- **Her apartment:** two rooms and a kitchen corner, built with the room kit like the Eye's back room.
- **The roofs:** three flat roofs at slightly different heights joined by planks and a short ladder; tanks, chimneys,
  skylights, washing lines; the city and the river as a flat backdrop.

## 5. What can be reused, and what is new

**Reused as they are:** guards (roles, patrols, glances, wary, torches), rocks and noise, lamps that can be shot out
(off here: he will not draw on Linden Avenue), locked gates, interactables and clues, detective mode, the indoor room
kit, checkpoints, takedowns (zone 5 only), the comic panels, voices.

**New work, biggest first:**

1. **Height.** Guards see and walk in 2D today. Needed: sight and hearing that take a floor into account (a man on the
   roof does not see through it; a policeman in the alley does not see the top landing), and men who can use the fire
   escape and a ladder. The player already climbs one ladder and walks ramps up to 50°.
2. **Non-hostile watchers.** A policeman who, on seeing him, walks him back instead of fighting: a new guard role
   ("police") with its own lines and a fade to the last checkpoint.
3. **Hiding places.** [E] HIDE at a dumpster, and the wardrobe: unseen while in, with a view out.
4. **A timed entrance.** The crew's arrival, their talk (the clue), and the fail-and-retry if he is not hidden.
5. **A choice that is remembered.** The notebook kept whole or torn: saved for later chapters.
6. **Chapter plumbing.** The dock's start and saved state are dock-specific; they become per-chapter, so a third (and
   fourth) chapter slots in without special cases. The men who flee need a way out that is not Delancey's.

**New art and sound:** the Whitlock's front (one Blender building, the existing facade kit), the fire escape, her
rooms' furniture, a policeman (a re-dressed pedestrian or thug rig), six clue pictures, about 25 Thomas lines, the
policeman, the radio, the two crew men's overheard talk (real readers, as the thugs).

## 6. Performance (the machine is slow)

Held to the dock's tested budgets: no shadow-casting lights except the moon; at most 8 real point lights near the
view; under 112 draw calls and 70,000 triangles from any zone; static scenery merged by material; everything past the
fog hidden. The map's small footprint and the fact that only one zone is ever in view make this easier than the dock.
Her rooms follow the back room's rule (7 lights, none casting shadows).

## 7. Build order

1. Chapter plumbing made per-chapter (no visible change; tests stay green).
2. Layout as pure data plus its tests (zones, gates, solids, lamps, spots, rocks, men's beats clear of scenery).
3. Grey-box map: street, alley, fire escape, rooms, roofs, with collision and the climb working.
4. Height-aware sight and movement for the men; the police role; hiding.
5. The mission script end to end with placeholder text.
6. Scenery and dressing; the Whitlock's front in Blender.
7. Clue pictures, voice lines, the crew's scene, the decision, the results sheet.
8. Play-through, budgets, a speed-run check.

## 8. Open questions for the user

1. **The setting:** the Whitlock, as the story bible has it, or one of the two alternatives?
2. **The police:** turned back with no fight at all (the bible), or may he knock one out from behind?
3. **The getaway over the roofs:** in the bible he slips out without a shot. This plan adds a short armed chase so the
   map is not without danger. Keep it, or stay with no shooting at all?
4. **Night 2's opening:** the bible has a short scene in his apartment first (new traces). Part of this map, or later?

## As built (2026-12-20)

The open questions took the defaults: the Whitlock; the police never fight (seen where he should not be, an officer
walks him back to the zone's start); the short armed chase on the roofs stays; the apartment opening is left for later.

- **Code:** `engine/map/whitlock/` (layout data, scenery, textures, its tests) at x 1200, out past the dock;
  `engine/story/chapter3.ts` (the mission) and its test; chapter 2's results lead into it; `devStart('whitlock')` and
  the title screen's dev list start it.
- **Route, played through in the browser:** the officer at the tape (talk to him), the patrol car's radio, the bus stop;
  the alley and its torch-carrying patrol; the broom from the bins, the ladder hooked down and climbed; the fire
  escape's three landings past two lit windows (keep low: a neighbour screams); her window; the rug read in detective
  mode (the required read; the loud way is to toss the room and get less time to hide), the butter knife, the board,
  the notebook; the crew's key in the door, the wardrobe, their talk overheard; out of the window, the roof ladder, the
  drop to the Linden Arms, the Mercantile's ladder, the chaser, the stairhead door; keep or tear out the pages; results.
- **Fixed on the way:** flight 1 of the escape had no foot (a pad added); her doorways were too narrow for the crew;
  the crew walk their routes leg by leg; a policeman who was already after him now walks him back too; a search
  elsewhere no longer blocks the stair door; the lamps and the stone are darker; the signs' middle dots were garbled.
- **Police look:** a peaked cap on the head bone (no change to the rig or its clips).
- **Voices:** 60 lines. The police use LibriVox reader Mark Nelson, picked by pitch only: listen before keeping.
- **Checks:** types and lint clean; 283 tests pass.

### As built: the fronts (2026-12-20)

The user found Linden Avenue "drawn with simple shapes": you could see through the slot after the officer's building
and through cracks in the stores. The fronts were rebuilt as modelled pieces, and the gaps were closed.

- **The facade kit:** `tools/blender/whitlock_kit.py` (run with `blender -b --factory-startup -P`) models 23 period
  pieces into one Draco GLB, `public/models/whitlock/kit.glb` (60 KB, about 2,300 triangles). It also writes
  `whitlock-kit-pieces.ts` (the triangles and bounds of each piece). The pieces:
  - the stone cornice, with consoles every 1.2 m, dentils and returned ends, and the pressed-metal cornice;
  - sills, and four lintels: flat, keyed, hooded on consoles, and brick arches with a keystone;
  - cast-iron shop columns (base, fluted shaft, capital), bulkheads, fascias, scalloped awnings on their rollers;
  - panelled door leaves;
  - the hydrant, mailbox, fire-alarm post, ash can, crate and newsstand.
- **How it is placed:** `WKit.piece()` records each placement while the map builds. When the GLB loads, `loadKit` bakes
  every piece into its zone's batches of the same material. That adds no draws and only a few materials. If the GLB
  fails to load, each piece stands in as a box of its size.
- **The fronts (`whitlock-facades.ts`):**
  - Windows have sills and lintels that vary by house and floor (a hood on the first floor of the stone houses, arches
    on the plain brick ones).
  - Doorways are recessed, with granite steps and a closed back, an architrave and a hood.
  - Shopfronts:
    - the glazing is set back between iron columns, over bulkheads and under transoms;
    - each has an entry 1.2 m deep, glazed on its returns, with a ceiling, a lamp and a mosaic threshold;
    - fascias and sign boards, awnings on iron arms, and gold-leaf lettering on the glass (a new atlas).
  - Brick and stone have normal maps, so the lamps pick out the courses.
- **Gaps closed:**
  - The slot between the Whitlock and the Linden Arms is bricked up above its boards, front and back, to the
    parapet.
  - Every front and far-row house has a dark lining 1.75 m in.
  - The tailor's, florist's and diner's recesses and the Whitlock's entrance are closed.
  - A new test casts rays from the pavements over every front, up to each roof line. It finds nothing seen through.
- **Budget, consciously traded:** the kit adds about 45k triangles to a street view. Each view's limit went from 70k to
  150k triangles (her rooms were already 92k before the kit, from the rooms' and the window life's own growth). Draws stay at 110 or fewer (checked with the kit's pieces in) and materials stay under 40.

### The city, the windows, her flat (2026-12-20, from the user's notes on the first build)

- **The city round about** (`whitlock-skyline.ts`; the user: "from the top of the fire escape there's no detail at all,
  missing buildings and life. Go wild"): 1940s Manhattan at night out to the far plane, no gap in any direction. Blocks
  of tenements and lofts on lots cut from the street grid, stepping down west to the river; midtown's setback towers, a
  mast and a crown on the far bank, a ring silhouette behind them all. Windows are drawn in the shader from the world
  position (thousands, lit and dark, a few going on and off, the odd one flickering, blinds and curtains). Water tanks,
  chimneys smoking, neon and painted signs (one canvas atlas), washing lines on the near roofs, pigeons wheeling and on
  the coop, steam from manholes. The El on the west avenue (two trains with lit cars and sparks), car lamps on the far
  avenues, the bridge with its string of lamps and its traffic, red warning lamps, three searchlights. 10 meshes, no
  lights, no shadows, nothing per frame but uniforms. The street's fog thins over the roofs (`fogLift`, in arena.ts) so
  it carries; the whole group hides indoors and below 6 m (the street sees walls, and it kept the views in budget).
- **Life in the windows** (`whitlock-windows.ts`, new kinds in `interiors.ts`; the user: "use maybe some gifs to give
  windows more life"): a couple having it out (in the room, or their shadows on the curtains), a man by his radio, a
  lamp on the blink, a cat on the sill, a man smoking at his window (the ember, the smoke), curtains blowing in, and
  the old walkers. All drawn in the window shader from one clock: no textures, no extra draws. Every kind is on each
  side of the avenue and in the alley (`whitlock-windows.spec.ts`); no televisions in 1946. Delancey's windows are
  unchanged (the new kinds are only given by name).
- **Her flat** (`whitlock-rooms.ts`; the user: "very empty and weakly designed, use real 3D objects"): strip parquet
  with a walnut border, lino in the kitchen, rugs; wallpaper over a panelled dado, picture rails, coved cornices,
  ceiling roses and pendants; drapes in real folds with valances and tie-backs, radiators; panelled doors standing
  open, the stair door with its chain. Models: the office's Chesterfield, bookcases, desk and radiators; the
  apartment's radio cabinet, floor lamp, plants, dresser, sink, range, icebox, kitchen table and chairs, chair with
  clothes and the fedora; the bar's coat rack; and new Hunyuan pieces in `models/hy/whitlock` (`tools/blender/
  whitlock_props.sh`): her bed under its patchwork quilt, a chintz wingback, the round-mirrored vanity, a walnut dining
  table and its chairs. Each model is loaded once and its copies baked to one mesh. The small things are turned
  (lathe) or built: lamps with shades, framed photographs, the cold cup, dead roses, her doctor's bag, a stethoscope,
  her coat and hat by the door. The new pieces' collision is `herBoxes()` (arena.ts). Every chapter-3 spot is where it
  was; the board is now one strip of the parquet. Lit as before: the reading lamp only, and glow quads.
- **The patrolman** (`public/models/police_patrolman.glb`, ~1.0 MB; the user: "the alley cop doesn't look like a cop
  ... too cartoonish"): a 1946 NYPD patrolman, about 45, in the knee-length double-breasted navy overcoat with brass
  buttons, Sam Browne belt and holstered revolver, shield on the left breast, eight-point cap with visor and cap badge,
  all in the one mesh (the primitive `policeCap` goes). ChatGPT sheet `tools/blender/images/thugs/patrolman_sheet.png`
  -> Hunyuan shape and paint -> `thug_painted.py` -> the face from a ChatGPT close-up (`patrolman_head.png`,
  `patrolman_face.py`, as `thomas_face.py`). No Mixamo upload (it wanted a sign-in): `patrolman_rig.py` moves the
  dockrat's Mixamo joints onto his body (moved, never turned, so every dockrat clip plays as it is), carries the
  dockrat's skin weights over, and gives the coat's skirt hips-and-both-thighs weights so it doesn't tear between his
  legs; it writes `tools/mocap/mixamo/final/patrolman/idle.fbx`, the other clips are the dockrat's files. Built by
  `build-mixamo.mjs` (`police_patrolman`): idle (the brawler's guard), walk, run, death, hit, punch, idle_relaxed,
  walk_relaxed, strafe_l/r, walk_back and a keyed `talk`. `POLICE` in `thug-model.ts`, loaded beside the thugs;
  `thugs.named('patrolman')`. Calm (setArmed(false)) he stands and walks relaxed.

### The officer, the ladders, the fire escape, the roofs (2026-12-20, from the user's notes on the first build)

- **The officer at the tape** (`chapter3.ts` `OFFICER`, `spawnOfficer`/`updateOfficer`; the user: "I don't want him to
  be able to be alarmed in any way for now. Just talk with Pierce"): no longer one of the guards. Nothing he sees or
  hears is weighed and nothing shows over him; he stands looking at the street, glances up the pavement now and then,
  turns to face Pierce inside 6.5 m, and plays `talk` while the talk is open. He can't be punched or shot (he is not in
  the engine's enemies). Only if Pierce steps over the tape near him does he say the walk-back line and fade him to
  the corner (no alarm). The avenue's guard list is empty. Mulligan in the alley stays a stealth patrol (a judgment
  call: the note was about the front officer); both wear the patrolman (`GuardSpec.model`, `guards.ts`: own model,
  empty hands).
- **The ladders** (`WHITLOCK_SPOTS.ladder/roofLadder/mercLadder`; the user: "Pierce is climbing every ladder from the
  wrong side"): the climb clip faces the other way from his other clips (map 1's `fire-ladder.ts`), so each spot now
  stands his feet 0.42 m out from the rungs with a yaw turned away from them; he climbs facing the ladder. Checked in
  game at the drop ladder and the Mercantile's; `whitlock-layout.spec.ts` holds all three.
- **The fire escape** (`whitlock-layout.ts` flights, `whitlock-back.ts` escape; the user: "the fire scape stairs are not
  well connected, some don't have ground"): each landing and each flight's foot pad is a deck of flat bars on an angle
  frame with bearers, on knee brackets bolted to the wall; railings are real (top and bottom rails, a mid flat,
  balusters, end posts), one for every rail solid; the flights have barred treads with nosings on channel stringers,
  handrails both sides with a baluster per tread and newels, a brace to the wall; the drop ladder has its counterweight
  chain. New colliders: inner flight rails (he could step off a flight onto the landing below), rails round the foot
  pads and across each flight's head; the landing rails' gaps at the flights' heads are now a metre wide (the top one
  was 0.5 m, under his 0.56 m body). Walked in game from the first landing to her window with the real controller, and
  the same route is a test (floor under every step, nothing in his way).
- **The roofs** (`whitlock-roofs.ts`, the roof kit `tools/blender/whitlock_roofkit.py` -> `models/whitlock/roofkit.glb`,
  61 KB, 12 pieces, 3.3k triangles; `whitlock-roofkit.ts`): tar paper in laps (a seam every roll's width), mended
  patches, drains with their gravel guards, a board walk on the Linden Arms's gravel; coping stones on every parapet
  (saddlebacks of 1.2 m, each a shade off the next) and over the open edge; water towers from the kit (braced steel
  legs, grillage and deck, staves in hoops, the cone roof, the ladder, the outlet), chimney caps (corbelled, a stone
  wash) with clay pots, hipped skylights with glazing bars, mushroom vents, goosenecks, soil stacks, roof hatches, the
  pigeon coop (plank walls, wire front, landing board), wireless aerials with guys, tin cornices round the stairheads,
  pipes on stands. The pieces are baked into the zones' batches as the facade kit's are (no new draws; boxes if the
  GLB fails); the neighbours' roofs get the same pieces, thinner (one pot, a hatch and a stack). The kit counts in the
  triangle budget: about 12k over the three zones; the worst view (the top landing along the alley) is 148k of 150k.

### As built (2026-12-21): the streets round the city

The user, from the roofs: "some streets can still be seen without any roads or sidewalks or cars, people". Every
street of the skyline's plan now has its ground and its life (`whitlock-city-plan.ts` the plan, `whitlock-city-streets.ts`
the streets, `whitlock-skyline.ts` the blocks):

- **The ground**: wet asphalt with tar seams, patches and puddles, a worn centre dash on the wide streets, the
  streetcar's two tracks in granite setts down the avenue at x 128, manholes, storm drains, two-line crosswalks at every
  stretch's end, granite kerbs, 1.5 m flags, kerbs rounded at the corners and run straight across where a street stops
  at a crossing; each lamp's pool and its streak in the wet. All drawn by one shader from the piece's street (3.6k
  triangles out to the ring). Where a street meets the map's cross streets its road carries on over the map's pavement.
  The lots that used to be dropped near the map are cut back instead (no holes by the map); the river is in the same
  draw, with its quays.
- **On it** (within 95 m): cast-iron lamp posts at every lamp (the skyline's glows are the same lamps), hydrants,
  mailboxes, five newsstands. Shops on every tenement's ground floor (plate glass, a third lit; sign boards, doors) and
  canvas awnings over a third of the near ones' bays.
- **The life**: about 85 cars on rounds that drive every street once each way (each with head and tail lamps, their
  beams on the road), a bus, two streetcars up and down the avenue waiting at the ends, the El's trains, about 100
  people walking the pavements (60% under umbrellas, legs swinging in the vertex shader). The 3 nearest cars within
  45 m are the fleet's own (`tools/traffic_lods.cjs`: 1.1-1.6k-triangle LODs of `models/hy/car_*.glb` with their paint
  baked to vertex colour, `models/hy/whitlock/traffic_*.glb`, 5-7 KB each), the rest a 124-triangle fastback in the
  far one's paint; walkers within 32 m the near model, past 180 m nothing.
- **Cost**: the street level, everything on it and the El's trains are one BatchedMesh (one draw), the cars' lamps one
  instanced draw; the old points, beams, river and trains meshes are gone into those and the cards, so the skyline is
  8 draws (was 10). Per frame one matrix and a colour per mover, nothing allocated. From the roofs it is 7-8k
  triangles of streets (counted per instance in view: `whitlock.spec.ts` now counts a BatchedMesh by its instances),
  plus up to 4.5k in game for the 3 painted cars (the tests build without the GLBs). The skyline's spec budget went
  from 12k to 24k triangles a roof view, its draws from 10 to 9. From the landings the street level is off (nothing of
  it shows from there; the El stays).
- **Open**: `whitlock.spec.ts` fails its 160k at "top landing, along the alley" (172.8k): the skyline is 11.9k of it
  (10.3k before), the rest of the scene grew from 145.7k to 160.9k with the other work in progress. The roof views are
  150-159k and the Mercantile's west view 102 calls.

## As built (2026-12-21): the cars

The user: "In Linden Av the cars are simple shapes, create more cars with chatgpt and hunyuan, add them to the fleet of
the game." The extruded box cars (`bodyShape`/`cabinShape` in `whitlock-street.ts`) are gone; Linden Avenue's cars are
four of the new 1940s fleet (spec 0010, "As built (2026-12-21): the 1940s fleet").

- **Models**: `tools/blender/cars40.sh linden` has `car_painted.py` cut each one from its painted mesh (the sheet's
  views projected onto the cut, which keeps lettering sharp where decimating the shipped GLB tore its UVs), then
  `linden_cars.py` puts the four on one 2048² atlas → `public/models/hy/linden_cars.glb` (752 KB): the sedan (by the
  Whitlock's door, x 9-14), the coupe (x 52-57) and Rossi Bakery's van (x 66-71), 1,500 triangles each, and the prowl
  car (x 35-40, by the cordon), 2,100. Preview: `tools/blender/images/cars/preview/linden_cars_front_q.png`.
- **Code**: `whitlock-cars.ts` (`LindenCars`): `park()` puts a parked car into one mesh in the east zone (static,
  one draw for all three: the sedan at x 12 cannot be seen from the alley, the one place the east zone hides);
  `own()` the prowl car, in its own kept group `whitlock-police-car`, which `Whitlock.setPolice(false)` hides whole
  (the car, and the beacon over its painted lamp: one additive mesh, the dome and both flares, `LAMP` in
  `whitlock-street.ts`). They bake in when the GLB loads (`kitReady`); `kit: 'boxes'` puts box stand-ins in, for the
  draw counts. Their triangles count into their zones' as the facade kit's do (`LINDEN_TRIS`).
- **Solids** (`whitlock-layout.ts`) are each model's footprint, as high as its roof (the prowl car's to its roof, not
  the lamp): 5.2 × 1.93 m sedan, 5.1 × 1.94 coupe, 5.3 × 1.97 van, 5.2 × 1.97 prowl car.
- **Cost**: draws neutral or better (the old dome and two flares, 3 draws, are now the car and the beacon, 2; the
  parked cars +1); +1 at the alley mouth and her window (the parked mesh's bounds reach them). Triangles: the old boxes
  were about 4.7k; these are 6.6k when all four are counted in a view. `whitlock.spec.ts` passes; the tightest view
  is "top landing, along the alley".
- **Open**: the prowl car's solid stays after `setPolice(false)` (an invisible car-sized block at the kerb).
- **Near LOD** (the lead, same day: the cut cars "look rough up close", against the real-models rule): while the camera
  is down on the avenue (y < 4, z −6.5..10) the cars are the fleet's full 12k models, on an atlas of their own
  (`public/models/hy/linden_cars_near.glb`, 1.2 MB, `cars40.sh linden` builds it too; preview
  `tools/blender/images/cars/preview/linden_cars_near_front_q.png`); from anywhere else the cut ones. Both LODs bake the
  same way (one parked mesh, the prowl car's in its group, which `setPolice` hides with both), and `setNear` swaps
  which shows, so the switch costs no draw anywhere. Triangles on the avenue +41.4k: avenue views 122-130k, the
  landings and roofs as above (the tightest, "top landing, along the alley", 159.4k).
- **Traffic** (`traffic.ts`, map 1): each car's shove box is now its model's outline (nose, tail, sides from its
  bounds) instead of 5.0 × 2.0 m for all, so he can't stand in a 5.3 m car's nose or tail.

## As built (2026-12-21): the Linden Diner and the bakery's window

The user: the red diner on Linden Avenue ("OPEN ALL NIGHT") can be gone into, its owner gossips about what he thinks
happened, the bakery is made beautiful with real models, and he can buy bread or a pastry (1% health, 3 s to eat).

- **The room** (`map/whitlock/whitlock-diner.ts`): house C's shop, x 55.25-65.75, z 6.3-14.4, in through the entry's
  glazed door (it swings in for him and shuts behind him, a bell). Checker floor, subway tile to the dado, a red band,
  cream plaster, a pressed-tin ceiling and cove; the counter with seven stools, three booths by the window, the bakery
  case and bread shelf at the counter's end, the back bar (urns, mixer, cups, griddle and hood), menu boards, the
  pass-through to a tiled kitchen, two ceiling fans turning (one instanced draw), milk-glass globes. Modelled pieces
  (extruded profiles, turned pieces, rounded slabs), no boxes; Hunyuan models (`models/hy/whitlock/prop_dn_*`,
  `prop_bk_*`, cut down to 0.8-2.5k triangles each) baked into one mesh on one atlas. Self-lit (its light in its
  materials), no lights of its own. Its walls, counter, case, booths, stools are `dinerBoxes()` (arena's outdoor boxes);
  the rain stops at its door (`rain.dry`). The fake room behind its glass (the shopfront's cards, `ShopSpec.inside`)
  shows instead from further off (`dinerInView`), and the street's lining and backdrop solid no longer fill it.
- **The bakery's window** (house A, `ShopSpec.display`): two tiers of draped cloth, cakes on doilies, pies on silver
  stands, crullers, loaves, a bread basket (all one mesh with the models), its glass, a dim back shop. Shown from the
  avenue's west half; from the roofs and the landings its window card is enough.
- **Gus** (`story/linden-diner.ts`): the cook (`ped_cook_diner`, 10k triangles), behind his case; an old man on a
  stool, the singer from the Narrows in a booth (the bar's figures, cut down: `ped_gent_diner`, `ped_singer_diner`).
  He greets him the first time; TALK TO GUS: what happened (he came down at ten past twelve and the prowl car was
  already there: who called it?), the doctor (two, three nights a week after midnight, the end of the counter, a black
  book: optional clue **whitGusBook**), the new padlock on the cellar door the super says isn't his (**whitGusLock**),
  the police (Mulligan never looks up: a tip for the alley), the street's talk (the late edition's tall man at ten,
  which nobody can have seen: the city sleeps at ten), the trade. The corner booth is the booth in Pierce's
  photograph (**whitBooth**, a card). Voiced by David Lawrence (LibriVox, "The Last of the Hackdrivers", Damon Runyon)
  through IndexTTS (`tools/audio/gen_diner.py`, `pick_diner.py`); Pierce's answers in his own voice.
- **Bread**: Kaiser rolls (3) or crullers (2) for $1; one on the house when he's short. B eats one: 3 s, hands full
  (as the syringe: walking, no shooting), +1% health. HUD and case file show the count.
- **Budget, flagged**: with the shopfront out of view nothing outside the room is drawn (`dinerSight`; at the counter,
  facing Gus, ~50k / 12 draws), and from inside facing east the street's west zone is not either. Facing the window
  from inside, and from the pavement and road into it, the street's ~115-130k plus the room ~18k and its models ~34k
  come to 149-181k (≤ 80 draws): `whitlock-diner.spec.ts` holds those views to 185k, over the map's 160k, consciously.
  The three people (30k) are characters, outside the map's count. The map's own views (`whitlock.spec.ts`) are
  unchanged and pass; the materials stay under 40 (the room's surfaces are one atlas material).

## As built (2026-12-21): the cross streets from the ground

The user, from the avenue: "the two streets on both ends in the beginning are life less and at the end of those streets
the road is block with buildings".
- **Open ends**: the four blocks that closed the cross streets at z ±46..60 are gone (`whitlock-street.ts` ends();
  `TAKEN`/`OWN_GROUND` in `whitlock-city-plan.ts`). The city's own streets carry on from z ±46 into the fog, lined by
  the skyline's blocks; the 12 cm step down off the map's pavements and road is faced (city streets' ground).
- **Seen from the ground**: the skyline (blocks, streets, traffic, people) now shows from the avenue too, but only
  near its ends (local x < 18 or > 70: from the middle the rows hide all of it), its street level on (`whitlock.ts`).
- **Life**: 13 cars parked at the kerbs of the two cross streets (`PARKED`: instances in the streets' BatchedMesh, the
  painted traffic models within 45 m, no draw); the lanes there pulled in to 1.5 m so traffic passes them clear; the
  rounds either side of the map split down the cross streets, so traffic drives both ways on past the map; walkers
  round the blocks down them (sparser); four lamp posts down each cross street (`crossStreetLamps`).
- **The stop**: police sawhorses across both ends of the avenue (layout solids, the stop he walks into, just in front of
  the invisible edges), in a batched group of their own shown only from the avenue.
- **Budget**: no new materials; the ground views down the cross streets 133-140k triangles, 32-41 draws (boxed); the
  avenue's start 157k / 82; the roofs unchanged (Mercantile west 110 draws). New views in `whitlock.spec.ts`.

## As built (2026-12-22): the avenue's two ends, up close

The user: at both ends of the street "you can see people and cars, but the detailing is really weak. I understand that
from the rooftop, but up close the detail should be good".
- **People and cars** (`whitlock-street-life.ts`): with the eye down on the avenue near an end, the nearest walkers and
  cars of the streets' batch are handed to the game's real models at the same places, the batch's instance hidden:
  Delancey's rigged people (11, nobody twice; the step comes from the distance walked, so no foot slides; umbrellas
  rebuilt as one mesh) and the 1940s fleet (12k near, low twin past 16 m). At most 10 people and 7 cars (Low: 5 and 4,
  `streetLife` in `graphics.ts`). Swaps happen some 50 m off or behind a corner. Lit by the batch's own lamps (no lights).
- **The traffic is the forties' now** in the batch too: `traffic_*40.glb` (`tools/traffic_lods.cjs`), for the nineties'
  cars (`traffic_{sedan,coupe,taxi,wagon}.glb`, no longer used).
- **Near models in the batch** (`whitlock-city-near.ts`, no draws): the cross streets' bishop's-crook lamp posts, the bus.
- **What faces the avenue** (`whitlock-ends.ts`): real fronts with rooms behind the windows, doors, cornices and three
  shops an end, before the painted blocks; zones `endW`/`endE`, shown from the avenue's near part and only in view.
- **The barriers**: stripes painted within the rail; NO PARKING reads whole (sheets `wl:371`, `wl:431` baked again).
- **Budget, flagged**: `whitlock.spec.ts` holds the avenue's views to 165k (was 160k; the rest stay at 160k) and the
  materials under 43 (was 40). The people and cars are outside that count. In game (High, whole frame, before -> after):
  west across 72 -> 87 draws, 296k -> 386k triangles; west north 94 -> 102, 308k -> 401k; west south 83 -> 97,
  322k -> 435k; east across 70 -> 84, 294k -> 338k. The pool costs 0.2-0.3 ms of CPU. None of it is drawn from the roofs.
- **Left**: the streetcar and the El stay low (behind the blocks from the avenue); past z ±32 the blocks are painted.
