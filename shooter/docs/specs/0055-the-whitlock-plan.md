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
