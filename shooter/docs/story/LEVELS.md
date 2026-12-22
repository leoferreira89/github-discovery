# VESPER: the level plan (map by map)

A planning document: every map the game needs, in story order, and what happens in it. It turns the plot in
`docs/STORYLINE.md` into places to build.

- **`docs/STORYLINE.md` is the canon.** This file only adds level detail: layouts, set pieces, enemies,
  clues, mechanics. Anything here that the storyline doesn't say is a **proposal**, marked *(proposal)*
  where it matters, until the user approves it.
- Nothing here may break the storyline's Section 10 ("Canon rules"). Things that depend on its
  Section 11 ("Open decisions") are listed as questions at the end, not decided here.
- Maps are side-scrolling, built like `street_01` (outdoor, painted facades, parallax) and `motel_01`
  (indoor, rooms joined by doors and stairs).

**How the game is paced (the user, 2026-11-27):**
- **Not every map is a gunfight.** Shots are fired where the story puts armed people (the Eye at the
  docks, the facility); many maps are talking to people, investigating, or stealth with no shooting.
  The **Play** column below says which.
- **The player only ever plays as Thomas.**
- **Some maps end in a boss**; which ones is decided later.
- **Several endings**, chosen by decisions the player makes on the way. Maps where a decision could
  count are marked **Decision** *(proposal)*.
- **Abilities unlock during the game**; how is still open.

**How the game is structured (decided 2026-11-27):**
- **Free navigation with taxis** (built 2026-11-29: `scenes/props/taxi.tscn`; for now Delancey Street and
  Dock Seven, both open from the start, the user's call). Chapters flow from one place to the next where the story leads, but
  the city is also open: a **taxi waits in some maps**, and from it the player can travel by choice to
  the open places he has unlocked (the agency, his apartment, the Odeon, Delancey Street...), to talk to
  people, follow side stories, or go back. Story maps (the docks, the clinic's restricted wing, Site One)
  are reached through the story, not the taxi. **Taxis only run at night**: in Act III, the daytime
  act, there are none, which makes the day feel trapped.
- **Dialogue choices and actions decide the ending.** Conversations give Thomas lines to choose from,
  and some actions count too (what he does, not only what he says). They add up to the ending.
- **Charisma** is one of Thomas's attributes (spent like the others when he levels up). In
  conversations some lines need enough Charisma: with it, Thomas can talk his way past a guard, get a
  witness to say more, or open a road to a different ending. Without it those lines are greyed out or
  missing.
- **Enemies see.** Every guard has **eyesight** (a view cone in front of him, blocked by walls and
  darkness) and a **state of awareness**: *unaware* (on his routine), *suspicious* (heard or half-saw
  something; he stops and looks, then goes to check), *alerted* (has seen Thomas; attacks). Being seen
  alerts **only the enemies on screen**; the rest of the map doesn't know. Moving on from a fight
  leaves it behind.
- **Alarms.** Some maps have an **alarm** (a bell, a switch on the wall). An alerted guard runs to it,
  and if he presses it **the whole map is alerted**. Stopping him on the way is the counterplay. *(proposal:
  alarms in the Restricted Wing (map 8), the Ministry (15) and Site One's checkpoints (18), the places
  that are guarded as institutions, not by a few thugs.)*
  **Built (2026-11-27):** `scripts/enemies/enemy.gd` (awareness, view cone, "?" / "!" marker, hunting
  after an alarm) and `scenes/props/alarm.tscn` (drop one in a level; guards on its floor within
  `alarm_range` run for it).
  **Silencing (built 2026-12-02):** Thomas can silence a ringing alarm at its box, or cut its wire before
  anyone reaches it; either way it's dead for the rest of the map. The guards already alerted stay alerted.
  **Darkness (built 2026-11-27):** `scripts/world/light_probe.gd` adds up the lamps around Thomas
  (`Player.exposure`, 0..1). In full shadow a guard sees him only from ~75 px instead of 250, and makes
  him out more slowly; lightning, car headlights and his own muzzle flash light him up. A small diamond
  next to the cash on the HUD shows it (dark = hidden, amber = lit), only while the map has guards.
  **Hiding behind cover (built 2026-11-27):** crouched right against a cover prop (crate, barrel, cart,
  barrier, armchair: the `cover` group, at least 16 px tall) with the prop between him and a guard, he
  isn't noticed by that guard, lit or not. A guard on his side of the prop, or looking down from well
  above, still sees him. Only for noticing: a guard already fighting keeps shooting.
  **Stealth props (built 2026-12-02):** some props he can [E] hide fully behind (`hiding_spot.gd`): the
  Whitlock alley's bins, and four on each fighting map (street, docks, motel, Gothic Quarter, cemetery) near
  where the guards fight, listed in `tools/spritecut/stealth_props.json`. Unseen guards walk past; a guard
  who saw him duck in comes looking and pulls him out.
- **Clues are found in the world, never as floating pickups** (the user, 2026-11-27): Thomas reads
  papers, searches drawers, looks under beds, inspects crates, searches the bodies of the men he
  brings down. Each is something drawn in the map that he examines (`interactable.tscn` with a
  `clue_id`).
- **Clues are things you can see** (the user, 2026-12-01): finding one shows the object itself, painted, full
  screen (the map of Vesper with its pins, the matchbook, the torn manifest...), then Thomas's thoughts under it.
  All of them can be looked at again on the case board ([F] or right click). Every new clue needs its picture
  (`assets/clues/<clue id>.webp`, README "Clue pictures").
  On Delancey Street **everything else he reads or looks at** has one too (the wanted poster, the alley door, the pawn
  shop's card, Hart's bottle, his keyhole, the Eye's tin-lined crate, the kettle, the Herald, the radio): not clues,
  so not on the case board. Each shows only what its text says. The Eye's face on the poster is always painted over, and
  the Eye's crate is cold and wet but has no frost or tubes (those are Dock Seven's reveal).
- **Searching bodies: the loot menu** (built 2026-11-27). Enemies drop nothing on the ground any more.
  Every body can be searched (SEARCH BODY): an evidence envelope lists what he had on him, cash,
  sometimes rounds or a medkit, and his clue if he carries one (`carried_clue_id`, `_name`, `_icon`).
  Take items one by one, TAKE ALL [E] or LEAVE [ESC]. A body stays until it has been emptied.
  In Act I: the matchbook is on the first guard in the Eye's yard, the manifest is tacked to the
  "machine parts" crates, and Hart's notebook is under the bed in 305.
- **Witnesses** (2026-12-01, the user): a guard who sees Thomas take someone out (a takedown at any point while it
  plays, or a kill) is **alerted at once**: no suspicion to fill, no warning, and on a public street it ends the
  truce. If he sees his man drop but not who did it (a silenced shot), he goes looking. Facing away, behind a wall or
  too far off, he sees nothing.
- **Stealth takedowns** (built 2026-11-27): right behind a guard who hasn't been alerted,
  **[F] TAKEDOWN** kills him silently (no shot, nobody hears it, +15 XP) and leaves a body to search.
  A **neck break** anywhere; a **wall slam** when he's facing a wall right in front of him (a real
  wall in the play plane: a level's end walls, the walls between rooms indoors). Paired animations
  painted by ChatGPT (`scripts/combat/takedown.gd`, `tools/spritecut/build_takedowns.js`).
- **Shops** (built 2026-12-01, the user asked for them): guards' cash buys things. On Delancey Street (Act I)
  the street now starts at Morelli & Sons, a gunsmith (rounds, guns, grenades), with Sal's hot-dog cart
  outside (a hot dog: +10% health). More shops in later maps are open: where, and what they sell.
- **Quiet routes and quiet tools** (built 2026-11-30, the user asked for stealthier ways through):
  - **High routes over the guards:** on Delancey Street the two dock warehouses' roofs are walkable
    (a ladder up at the first, a plank across the gap, a ladder down at the end of the second); at Dock
    Seven ladders climb the two gantry cranes over the container yard (`roof_ledge.gd` makes any
    painted roof or beam walkable). **A guard on his beat doesn't look up**: someone well above his eye
    line goes unnoticed until he's suspicious. **Death from above:** dropping onto a guard who hasn't
    seen him takes him down. The motel's corridors have no headroom for a high route; there the
    shootable ceiling lamps are the quiet tool. *(proposal: every later map with guards gets a quiet
    route like these.)*
  - **Lights can be shot out:** street lamps, wall sconces, ceiling lamps and neon signs. Up + fire
    (or aiming) hits the nearest bulb; the glass bursting draws close guards to look, into the dark.
  - **The silenced .38** (slot 2, carried from the start): a dull thup only a guard right next to him
    hears; a shot to the head of a guard who hasn't seen him drops him.
- **Innocent people can't be shot:** bullets pass through bystanders, police and other innocents
  (already true in the game: pedestrians and the dog have no hitbox). His gun stays a gun; it just
  never hurts the wrong people.

## City life: things to do between the cases (future)

**The user, 2026-11-27:** the city needs more to do, so it doesn't feel monotonous: walking from one
case to the next should pass places worth stopping at. Not built yet. Firm so far: **the pawn shop
opens to the player (buy and sell)** and **a hot dog stand**. The rest are *(proposal)* ideas to pick
from. They fit the world: everyone wakes at 23:47, so the city's shops, stands and bars are night
businesses, open from midnight to dawn and shut by day (Act III finds them shuttered), in an alternate
late-1970s city. Most also give the cash from searching bodies something to buy.

- **The pawn shop** (Delancey Street; it says "Closed until further notice" today, so it opens later
  in the story or once Thomas does the owner a favour): **buy** rounds, medkits, grenades and the odd
  gun; **sell** what he finds on bodies and in drawers (watches, rings, a cigarette case; new loot items
  worth only money). The owner hears things, and pawned objects can be clues themselves (Hart's watch
  turning up in the window).
- **A hot dog stand** (on the street, steam and a striped umbrella in the rain): a hot dog for a few
  dollars heals a little. The vendor is there every night and is a regular source of street gossip.
- *(proposal)* **A newsstand**: the night edition changes with the story; headlines are a cheap way to
  show the world reacting (the Dock Seven fire, a missing-persons notice, "Ministry reassures public").
  Buying the paper adds the article to the case file.
- *(proposal)* **Informants**: a shoeshine man, a cab driver, a working girl under the el; pay (or
  pass a Charisma check) for a tip that points to a clue, a side door or a guard's route.
- *(proposal)* **Payphones**: call the agency answering machine (Hart's last messages, then new ones),
  call contacts from the notebook, get calls back. A natural place for story beats between maps.
- *(proposal)* **A diner and a bar** (the Odeon is the big hub; these are small): rest to heal, buy a
  drink, hear rumours, overhear conversations at the next booth, meet recurring characters.
- *(proposal)* **Side cases**: small jobs from people on the street (a missing husband, a stolen
  ledger, a cheating spouse), each a short investigation in one of the enterable doors and windows,
  paying cash or XP, some touching the main mystery from the side.
- *(proposal)* **Collectibles**: matchbooks from every bar and hotel (a real noir detail), photographs,
  pages of Eleanor's notes; a page of the case file shows what he's found.
- *(proposal)* **A gun dealer in the back of somewhere** (illegal, dangerous): better guns and ammo
  for a lot of money, reached through the enterable doors.
- *(proposal)* **The apartment as a home base**: sleep to save, change into dry clothes, keep things in
  a drawer; and it changes every visit (see "Two maps carry the whole game").
- *(proposal)* **Life on the street**: a busker under an awning, a preacher, a drunk who has seen too
  much, cops on the corner (who don't like a man with a gun out), a stray dog that follows him if fed.

---

## Overview

| # | Map | Act | When | Play | Status |
|---|---|---|---|---|---|
| 0 | Prologue: 23:47 | I | Night 1 | Cutscene | Built |
| 0b | The opening: 23:47 in the apartment (spec 0037) | I | Night 1 | No combat: blood, the photograph, the machine, the call | Decided 2026-12-16 (3D) |
| 1 | Rain on Delancey Street | I | Night 1 | Examining, stealth, combat with a reason | Built |
| 2 | The Riverside, Room 305 | I | Night 1 | Investigation, some combat | Built |
| 3 | Dock Seven | I | Night 1, until dawn | **Big gunfight** | Built |
| 4 | 23:47 (the Calloway Building, 4C) | I → II | Night 2 | No combat: discovery | Built 2026-12-02 (2D). In 3D, split by spec 0037: its first half and the TV bulletin are the opening (0b), Delancey's late edition adds the hours, and the rest opens Act II on night 2 |
| 5 | Eleanor's Apartment (the Whitlock) | II | Night 2 | Stealth, no shooting | Built 2026-12-02 |
| 6 | Saint Lucan Clinic | II | Night 3 | Talking, investigating | To build |
| 7 | The Odeon (the Narrows) | II | Night 3–4 | Talking; a hub | To build |
| 7a | Old Town (the cemetery road) | II | Night 4 | Combat or the quiet way under it | Built (was the Gothic Quarter test map) |
| 7b | Saint Lucan's Cemetery | II | Night 4, 3 a.m. | Stealth; hard combat if caught | Built 2026-12-01 |
| 8 | The Restricted Wing | II | Night 4 | Stealth; combat only if caught | To build |
| 9 | The Call (apartment) | II | Night 4 | No combat | To build |
| 10 | Staying Awake (apartment) | III | Dawn | The struggle against sleep | To build |
| 11 | Delancey Street by Day | III | Day | Stealth, no shooting | Reuse of map 1 |
| 12 | The Woman in Hollander's | III | Day | Talking | To build |
| 13 | The Pursuit | III | Day | Chase: running and hiding | To build |
| 14 | Before the Switch | III | Evening → 23:47 | Stealth, against the clock | To build |
| 15 | The Ministry of Public Health | IV | Night | Exploring; a little combat | To build |
| 16 | The Collapse | IV | Night | No combat: Thomas comes apart | To build |
| 17 | The Letter and the Shaft | IV | Night | No combat | To build |
| 18 | Site One: Checkpoints | V | — | **Heavy combat** | To build |
| 19 | The Archive | V | — | No combat: the truth | To build |
| 20 | The Preservation Hall | V | — | Platforming, some combat | To build |
| 21 | The Holding Ward | V | — | No combat: Hart | To build |
| 22 | The Control Room | V | — | Keller; the ending | To build |
| 23 | Epilogue: the loop | V | 22:30 | Cutscene | Proposed |

So of the 24 playable maps, only **Dock Seven** and **Site One** are full gunfights (Old Town and Saint
Lucan's can turn into one if Thomas goes loud); about half have no shooting at all.

**Two maps carry the whole game** *(proposal)*:
- **Thomas's apartment** (maps 4, 9, 10, 14, 17, 23) is one small map that changes every time he comes
  home: more notes, moved objects, the blood under the neighbour's door, daylight through the curtains.
  It is where the player feels that someone else lives there too.
- **Delancey Street** (maps 1 and 11) is the same street by night and by day, so the player sees exactly
  how wrong the day is.

---

## Act I: The Missing Hours (a murder mystery)

### 0. Prologue: 23:47 (built)
The intro cutscene: the alarm, the city, the agency, Hart missing three nights, the girl from room 305. In 3D it gets
slide 13, his hand with the blood on it, and then the game opens playable in the apartment (spec 0037).

### 0b. The opening: the apartment (decided by the agents 2026-12-16, for the user's review; spec 0037)
**Story job:** the hook. Quiet and horrible, and it sends him out to find Hart.

**Beats:**
- he wakes at 23:47 with blood on his hands; the objective is "Wash it off.";
- the sink;
- the mirror (scratches);
- the photograph (himself and a woman he doesn't know);
- the drawer (the .38, not fired);
- the TV: the special bulletin, Eleanor Graves's face (2026-12-17);
- the wet coat;
- the bus transfer, "Linden Av";
- the answering machine (Kowalski; a woman, "Whatever happens, don't be-"; a breather);
- the phone: the agency, Hart's tape, "Check the agency.";
- Mrs. Abernathy through 4D's door;
- a fade from Garnet Street to Delancey's west end.

**The TV** *(the user's decision, 2026-12-17)*: the special bulletin, with Eleanor Graves's face. Seeing it is
needed before the door opens. Then the call to Hart: the police want "anyone who knew her", and he can't go to them.
After the Riverside, the Herald's late edition on Delancey adds the hours: the 23:40 call, and the tall man in a long
dark coat seen "at about ten". No combat. The layout is in spec 0037.

### 1. Rain on Delancey Street (built)
The agency, the wanted poster, the voices behind the alley door ("Dock Seven"), the matchbook "305",
the manifest of twelve crates of "machine parts". The trench gun (pump shotgun) lies by the pawn shop,
grenades further on. The Riverside Hotel (map 2) is entered by its
door on the street; the street's end leads to **the docks (map 3)** (the user, 2026-12-01), so map 2 can be
missed: Hart's city map, the matchbook and his message all point there.

**Three kinds of ground (2026-12-01, the user: no open shooting in the street without a reason).** The Eye
doesn't start a gunfight in front of people. Every fight on this map has a reason:
1. **The public street** (x -372 to 1780: the gunsmith, Sal's cart, the agency, the tenement, the Riverside,
   the alley, the pawn shop, the bar; `level.gd` `public_zones`). Pedestrians walk here, and the Eye's men are
   **lookouts**: they stand on their corners in red armbands, turn to watch Thomas go by and say something
   ("Hart's not in, Pierce. Hasn't been all week." / "The Riverside's no place for you." / "Pawn's closed.
   Everything's closed."). They fight only if he starts it: shoot one, or fire a shot out here, and the
   truce is over (`public_peace_broken`), the people run, and every lookout who sees him fights.
   - **The alley door** has a lookout with his back to it. Thomas can **talk to him** (with Charisma 1, "the
     boss wants you in the yard": he walks off into the yard), or move him another way: the
     whistle, or the **fuse box** by the alley, which draws the lookouts over to look. While he's alive and
     standing there the door can't be used at all, whatever he's doing. Then listen at the
     door, and go in (the back room is the Eye's: there he's a trespasser).
2. **The Eye's yard** (Delancey Freight, x 1780 to ~3310, between two chain-link gates painted by ChatGPT,
   `art_source/street/yard_gate.png`: "Private yard, no admittance", a red eye sprayed on the sign). Off the
   street Thomas is a trespasser. The first guard to see him gives **one warning** ("Private yard, pal. Turn
   around.") and a moment to back out through the gate; any guard who sees him meanwhile joins the warning.
   Back out and they let him go ("Smart."); stay, or come back, and they fight. The roofs, takedowns, the
   silenced .38, shooting out lamps and the alarm all live here. The first yard guard carries Hart's
   matchbook ("what is it doing on one of the Eye's men?"); the manifest is on the crates.
3. **The river end** (reworked 2026-12-18, spec 0042 "The Passenger": the car's men search the yard, Hart is in the back seat, the chapter ends at the quay; the text below is the older design) (past the yard's back gate): **the ambush** (`scripts/world/street_ambush.gd`). A black car
   with no plates pulls up and four of the Eye's men get out: "Somebody saw me take that manifest" (or "saw
   me in their yard"). After about 40 seconds (the police siren that grew meanwhile is off since 2026-12-10, the user
   found it annoying; `siren = true` brings it back) whoever is left goes back to the car and it drives off. The way on to the docks opens when
   they're down or gone. It always happens: the lookouts saw him go in.

**Enterable doors and windows (built 2026-11-27).** Three small rooms off the street, each one
screen wide, painted by ChatGPT at the characters' scale (a door about 66 px, like the hotel's; `art_source/interiors/`, built by `tools/spritecut/build_interiors.js`).
They sit in `street_01.tscn` itself, past the street's end (x 4400 and on, node `Rooms`), so the street
keeps its state; inside, the rain, traffic and city backdrop are switched off (`level.gd`, indoor_from_x).
- **Pierce & Hart's office** (the agency door): no enemies. Hart's answering machine (clue: his last
  message, about the girl from the Riverside), his city map (clue: two red pins with notes, "Riverside"
  on Delancey Street and "Docks"), his half-full bottle, Hart's own room (locked), and two drawers to search (filing cabinet, Hart's desk).
- **The Eye's back room** (the alley door: listen first, then go in): two guards to slip past or take
  down, crates lined with tin and cold to the touch, a card table with cash, and a cork board with a map
  of the docks, Dock Seven circled, "midnight" pencilled next to it (clue).
- **A tenement flat** (the window behind the fire-escape balcony): nobody home, the kettle still warm,
  the night's paper (a dock worker who "moved away"), the radio ("the day is for sleeping"), a dresser to search.
- **The Last Call** (2026-12-01, the user asked for a bar next to the pawn shop; `scenes/world/last_call.tscn`, 810 px
  wide, x 6800 in `street_01`): a barman polishing glasses, drinkers on stools at the counter, couples and an old
  man at tables behind Thomas, card players and a smoker at tables in front of the camera, all animated. **The
  jukebox** plays one of five songs for **$5** (all the game's own); it's heard muffled through the wall by the door
  outside. It's a peaceful place: Thomas keeps his gun put away (`level.gd` `peaceful_areas`). No story here yet.
- The **pawn shop** stays closed until the shop (buy and sell) is built.

**The quarantine on Delancey** *(proposal, 2026-12-16; STORYLINE Section 2, "The quarantine")*. Background only:
Thomas reads these traces without remarking on them (rule 17). Each is a "look at" thing, not a clue:
- a faded Vesper Health Board quarantine poster on a wall;
- the "Report the signs" health notice at the subway entrance;
- the Herald's corner box: "Quarantine: day 2,191. No new cases.";
- the radio's health bulletin after the tone;
- the avenue's bridge, barricaded at the far bank;
- the Riverside's letter stuck in the mail chute (already built).

The texts are in STORYLINE Section 2.

**Gameplay pass (2026-11-30, reworked 2026-12-01).** The tips on the tools now come in the yard, where
they're first useful (the whistle and takedowns at the gate, the silenced .38, the roofs, firing over cover,
shooting out lamps, the alarm):
- Four lookouts on the street (by the agency, outside the Riverside, at the alley door, by the pawn shop).
- In the yard: a guard inside the gate (the matchbook), a **knife man** under the first catwalk and a tommy
  gunner on it, a tommy gunner and a thug talking by the warehouse door, a thug on the second catwalk.
- An **alarm** on the warehouse wall (x 2880): if a guard reaches it, a knife man, a thug and a tommy
  gunner come out of the warehouse door (x 2740) and hunt Thomas. A tip warns of it.
- The ambush at the river end: two tommy gunners, a knife man and a thug out of the black car.

### 2. The Riverside, Room 305 (built)
The clerk, the corridors, room 305 searched and smashed, the red eye over the bed, Hart's notebook:
*"Dock Seven, midnight. The Eye is somebody we know."* The open window, wet footprints down the fire
escape. Its ending now leads to map 3 (2026-11-29).

### 3. Dock Seven (built 2026-11-29)
**As built** (`scenes/levels/docks_01.tscn`, generated by `tools/spritecut/gen_docks_level.js`; art painted
by ChatGPT in `art_source/docks/`): the plan below, simplified.
- **The river road** under the el: the taxi he arrives in, the open gate (fresh tyre tracks), the guard hut
  (clue `dock_log`: the night watchman's log, "machine parts, 12 crates, to be loaded before the tone",
  a red eye in the margin; the watchman is missing), two thugs.
- **The container yard**: the gantry crane and floodlights painted behind; containers to climb (two
  stacks with a guard on top), a forklift and crates for cover; thugs and tommy-gun men.
- **Warehouse 7**: the loading dock in front (a step up), the red eye by the side door, the cargo door
  chained from inside. **Inside** (a room through the side door): the twelve crates with red eyes, air holes
  in the lids (examine), the foreman's chalkboard (clue `shipping_board`: tonight's load, the destination
  rubbed out, a red eye where the name should be), his desk to search, and **the crate he forces open**
  (clue `frost_crate`: frost, medical tubing, a hospital wristband with a number and no name, no body).
  Two tommy-gun men and a thug: the hardest room. The loading door leads out to the pier.
- **Dock workers**: the night shift loading the boat for the Eye (six of them: lifting crates in the yard
  and on the pier, hauling the boat's line, walking about). They aren't enemies; they run when the shooting
  starts and walk home at the dawn. Two workers, painted 2026-11-30 (walk, run, work; the crate man also
  carries: he takes crates off the forklift / the pier's crates to a pile and walks back for the next).
- **The pier**: the boat at the berth, four of the Eye's men. Reaching the gangway, or downing them all,
  brings **the dawn tone**: the boat sails, every man still standing lowers his gun and walks home (they
  can't be shot now), the dock workers walk home with them, the light goes grey. **The Enforcer** walks in out of the
  crowd along the boards (Thomas stands still), lights a cigarette: *"Go home, Pierce. It's late."* Thomas half-recognises the face from his police
  days but can't place it before he's gone. The chapter ends with the walk home *(the short slowed walk is
  not built; the outro text says it)*. After it the game returns to the title screen until map 4 exists.
- Not built from the plan: crane catwalks and swinging floodlights, boss fight (the Enforcer only talks).

**The plan:**
**Story job:** the first big set piece; the crates are not machine parts; the dawn tone; the Enforcer.

**Layout (left to right):**
1. **The river road** under the elevated train: chain-link, puddles, a guard hut, the first thugs.
2. **The container yard:** stacked containers and crates to climb, two cranes with catwalks (vertical
   fighting, snipers above), forklifts as cover, floodlights that swing.
3. **Warehouse 7:** inside, the twelve crates in a row, a loading gantry, a foreman's office with the
   shipping board (a clue: the same red eye as the manifest).
4. **The pier:** the boat being loaded, ropes, a last stand around the gangway.

**Beats:**
- Fights get heavier as he goes; the warehouse is the hardest part. A possible boss map.
- Thomas forces one crate open: frost, medical tubing, a hospital bracelet, no body.
- The boat pulls away. **The dawn tone sounds**: mid-fight, every Eye man lowers his gun, and the
  dockers drop their tools and walk home. The player can't shoot them now; they just leave.
- **The Enforcer** steps out of the crowd and lets him go: *"Go home, Pierce. It's late."*
- Thomas walks home in the grey pre-dawn as the streetlights hum the tone *(proposal: a short walk,
  controls slowed, the screen fading)*.

**Enemies:** pistol thugs, tommy-gun gangsters.
**New:** cranes and stacked containers for vertical play; the dawn tone as a scripted end of combat.
**Needs:** docks facades and props (containers, cranes, boat, warehouse interior), the Enforcer's sprite, a dawn-tone sound.

### 4. 23:47 (Thomas's apartment: the Calloway Building, Garnet Street, 4C) (built 2026-12-02)
*In the 3D game this chapter is split by spec 0037. The waking, the sink, the mirror, the photograph, the gun, the
machine and the phone open the game (0b). The TV bulletin stays in the opening (the user, 2026-12-17), and the Herald's late edition on Delancey adds the hours. The jacket
and the shirt, the plate, the shoes, the list, the police call and the bed open Act II on night 2. The 2D plan
below is kept as the reference.*

**Story job:** the end of Act I. Quiet and horrible.

**Layout:** a small walk-up, one floor: bedroom (bed, nightstand, the photograph), bathroom (sink,
mirror), living room (TV, armchair, desk, whisky), kitchenette, the front door, the stairwell outside
with the neighbour's locked door.

**Beats:** he wakes at 23:47. Blood on his hands and shirt (the bathroom: wash it off, the water runs
red). The TV news: a woman murdered in her apartment, her name and photo. The nightstand: a photograph
of him with the same woman. He doesn't know her. He tries to remember the hours before he woke:
nothing. End of Act I.

**Rules:** no combat; the woman is "the woman in the photograph", never more.
**New:** the apartment as a recurring map; interactions only.

**As built** (`scenes/levels/apartment_01.tscn`, from `tools/spritecut/gen_apartment_level.js` and
`apartment_layout.json`; logic in `scripts/levels/apartment_level.gd`; what each thing means is in the storyline,
Act I, "Chapter 4 in detail"). Five painted rooms, one screen each, joined by doors: the bedroom, the living room, the
kitchenette and hall, the bathroom, the landing. Dock Seven's ending leads here. Thomas's gun stays put away (the whole
map is `peaceful_areas`) and he is drawn bigger, as in the bar. **Things to do, none of them fighting:**
- turn off the alarm (23:47), and see his hands; he wakes without his coat, which is over the armchair (put it on);
- **wash the blood off** (hold [E] at the sink: the water runs red), then look in the mirror (the scratches);
- **change his shirt**, and choose: burn the old one or keep it (a decision); the grey jacket that isn't his;
- **turn on the TV**: the bulletin is on (clue: Eleanor Graves, Linden Avenue, police called at 23:40);
- the **photograph** on the nightstand (clue); after the bulletin it is the same woman;
- **play the answering machine**, message by message (the landlord, a woman's voice cut off, a breather);
- **use the phone**: the agency (Hart's voice on the tape); after the bulletin, the police: give his name or hang up (a decision);
- **empty his pockets** on the kitchen table (clue: the bus transfer for Linden Av), then the plate under the saucer;
- the wet shoes (linden leaves), the desk drawer (a list in his hand that leans the wrong way), the gun (not fired),
  the window, the commendation, a record on the turntable, one whisky;
- knock at 4D: the neighbour who saw him "look straight through her";
- with the bulletin and the photograph both seen: **sit on the bed and try to remember**. The end of Act I.
Two new case-board deductions: the photograph + the bulletin ("the woman in the photograph"), the transfer + the
bulletin ("I was on her street").

---

## Act II: The Other City (a conspiracy mystery)

Running through the whole act (canon): notes in his own handwriting he doesn't remember writing
(*"Don't trust the morning."*), strangers who recognise him, fresh blood under the neighbour's door each
night. The apartment shows each of these as the act goes on.

### 5. Eleanor's Apartment
**Story job:** find out who she was; the hidden notebook.

**Layout:** Linden Avenue, a quiet street of apartment houses and shops at the foot of Ashgrove Heights; the Whitlock, an old
apartment house, with a police cordon at the front, the alley and fire escape at the back, the stairwell, her apartment on the top floor, the roof.

**Beats:**
- **Police at the cordon** *(proposal)*: they are not enemies. Being seen means being turned away, so
  the player goes round the back, up the fire escape, timing the patrol and the flashlights.
- Inside, the apartment has been cleaned and searched before the police came; documents are missing.
- The **hidden notebook** (behind a loose panel, under a floorboard): patient names, observations,
  **the Division Project**, and one name again and again: **Thomas Pierce**.
- *(proposal)* An Eye clean-up crew comes back for what they missed while he is inside: he hides and
  listens (a clue in what they say) and slips out over the roof. No shots.
- **Decision** *(proposal)*: take the notebook to the police, or keep it.

**New:** non-hostile watchers (police) and being seen as a fail state; the first stealth section.

**As built** (`scenes/levels/eleanor_01.tscn` from `tools/spritecut/gen_eleanor_level.js` and `eleanor_layout.json`;
logic `scripts/levels/eleanor_level.gd`; the story beats are in the storyline, Act II, "Chapter 5 in detail"). Five
painted screens: Linden Avenue, the alley (fire escape: three landings, staggered ladders), her living room, her
bedroom, the roof. Thomas is normal size outside and 2.1x in her rooms (`level.area_scales`). **Things to do:** talk to
the policeman (Charisma 2 gets more; Act I's police call changes what he says); read the bus stop, the leaves, the
patrol car's radio; get past the alley policeman (`scripts/world/watcher.gd`: crouch beside the dumpsters or hide behind them or
the trash cans (stealth props, `hiding_spot.gd`), stay out
of his light; being seen walks Thomas back to the corner); take the broom handle and hook the ladder down (the noise
brings him); climb in at the top window; search her rooms; take the knife, notice the rug, lift the board: the
notebook; hide in the wardrobe before the crew comes in (or try again) and listen; out of the window, up to the roof,
and choose what to do with the notebook. Two case-board links: the notebook + the frost crate (patient 0417), the
notebook + the photograph ("she knew me"). That link is Thomas's honest mistake: she knew his file and Mercer, never
him (decided by the user, 2026-12-16).

### 6. Saint Lucan Clinic (built 2026-12-09, painted 2026-12-10)
**Built as:** `clinic_01.tscn` (see README, "The clinic and the Odeon"); what was assumed is in STORYLINE Section 11, item 15.

**Story job:** her workplace; the cracks show.

**Layout:** Merrow Street downtown; the night clinic is open (hospitals run at night): the entrance, the waiting room, the
reception, corridors of consulting rooms, the records office, the staff lounge, a locked door marked
"Restricted".

**Beats:**
- Her records are strangely incomplete; she was "assigned", not hired.
- Staff deny knowing him. **A nurse goes white when she sees his face** (she met his other self). She
  says nothing about who.
- People in the waiting room: exhausted, bruised, one man says *"see you tomorrow"* to him.
- A contact name in the notebook leads to the Odeon.

**Mostly no combat:** an investigation level of talking and examining.

**The Ward C door** (the user, 2026-12-10): a keypad (`scripts/ui/keypad.gd`). The code, 7319, is pencilled by the
nurse inside the back cover of the night register in records. The right code opens it (stairs down, cold air), but
Thomas doesn't go down yet: the restricted wing (map 8 below) starts at this door. Once map 8 is built, the opened
door leads straight into it (the user, 2026-12-10).

### 7. The Odeon (built 2026-12-09, painted 2026-12-10)
**Built as:** `odeon_01.tscn`. The letters wall and the decision were built as proposed (three letters; give Ruth the
notebook or keep it); the NPC hub you come back to is not built yet (the members say one thing each).

**Story job:** meet the Awakened; the scar behind the ear.

**Layout:** the Narrows by the rail yards at night (the way there), the boarded-up cinema front, the foyer, the
auditorium with torn seats, the projection room, the basement where they meet.

**Beats:**
- The Awakened: paranoid, fractured, partly right. People walk the streets at noon; "closed" buildings
  are full by day; in some streets the cameras go wild.
- Letters pinned on a wall: members writing to their other halves *(proposal: side stories and
  collectible letters)*.
- **The scar behind the ear:** someone shows him theirs; he finds his own in the foyer mirror.
- **Decision** *(proposal)*: trust the Awakened and give them what he has, or keep them at arm's length.

**No combat.** **New:** an NPC hub the player can come back to between maps *(proposal)*, with side
stories from members writing to their other halves.

### 7a. Old Town (built; added 2026-12-01, assumed while the user was away)
**Story job:** the way up to Saint Lucan's; the oldest district, and the first hint of the official side.

**As built** (`gothic_01.tscn`, generated by `tools/spritecut/gen_gothic_level.js`): a street of gothic art deco
buildings with gargoyles, none repeated: 742 (an apartment tower), Hotel Raven and its nightclub, the Vesper
Trust, the cathedral of Saint Lucan and its churchyard, the Vesper Herald, Precinct 9. The Eye keeps the
cemetery road (fifteen men, an alarm by the clock). The quiet way: the nightclub's cellar into the catacombs
and up in the churchyard mausoleum. The churchyard gate is a door to Saint Lucan's Cemetery (its path climbs the
hill; the cemetery's gate leads back to it), a way round the rest of the street. Things to read: the Herald's front page ("the day is for sleeping"; more
families "moved away"), tomorrow's bundles printed at 4 p.m., a notice that people out after the dawn tone
"will be corrected", Precinct 9's closed night desk, a patrol car with cemetery mud and a wreath ribbon.
*(proposal: the Enforcer as this map's boss in a later pass, on the cemetery road.)*

### 7b. Saint Lucan's Cemetery (built 2026-12-01)
**Story job:** where the Eye's deliveries end; the Cellar Guard and the sextons; Ward C; Hart alive.

**As built** (`cemetery_01.tscn`, generated by `tools/spritecut/gen_cemetery_level.js`; art in
`art_source/cemetery/`), left to right. Each painted piece is a whole vignette that starts and ends with a
complete object (a tree, a pillar, a statue) and stands on its own against the hill, with lamp posts between:
- **The entrance and the keeper's lodge**: the map's left edge is the way in. The gate is seen side-on (a pillar
  with a gargoyle and its iron leaf swung open), he walks in through it from the road (the taxi parks outside), and
  it is the way back down to Old Town's churchyard. Then fresh tyre tracks, the lodge with its gate book (clue
  `lodge_log`: trucks at 03:00 and 03:20, and afternoon entries in a hand Thomas almost knows), the parish
  noticeboard ("Section Nine closed... night works, no admittance").
- **The mausoleums**: the Calloway tomb (1881) and a deco tomb with a new steel gate; its **flat roof is the
  quiet route** (the groundskeeper's ladder), over a Cellar Guard on his beat.
- **The black truck 4739**: racks the length of a man, frost, the same tubing as Dock Seven's crate.
- **The trench** under two floodlights (shootable), drawn side on as a cutaway: the floor dips into the pit and
  he can drop in among the bags and jump out again. Three sextons digging at the bottom, the sergeant watching (his body
  carries clue `cellar_orders`), seven black bags of the eleven in the orders, four still in the truck (clue `bag_tag`: "Saint Lucan - Ward C", "correction
  failed", the scar), lime.
- **The receiving vault**: an alarm on its wall (reinforcements come out of the vault), and inside (a room,
  painted small, like a stage seen from the back, so its doorways are a third of the room's height):
  the cold drawers, gurneys with the buckles on the outside, a dead man under a sheet on the middle gurney,
  gone blue in the cold (a Ward C toe tag, the scar, not on tonight's orders), the phone with somebody breathing on the line,
  the ledger (clue `interment_ledger`: Hart, "transfer: Cellar"), and the steel door **S-1** going down.
- **The sextons' camp**: a tarp shelter with a duty roster ("Detail Nine... collection, Ward C, 02:30. Return
  empties to the Cellar"), a brazier, empty pine coffins kept for show, a cart, lime, tools; a guard and a sexton.
- **The back wall**: a guard, and a collapsed gap with the city below; over the gap is the end.

**Enemies:** the Cellar Guard (rifle bursts, sharp-eyed), the sextons (dig until they notice him, then charge
with spades). No red eyes: not the Eye. **New:** a working idle (digging), the first enemies who aren't the Eye.
**Decision** *(proposal)*: take the ledger page with Hart's name or leave it; spare the sextons or not.
**Leads to:** the restricted wing, which is Ward C.

### 8. The Restricted Wing
**Story job:** the files on "Dual Consciousness Syndrome".

**Way in:** the red Ward C door in the clinic's consulting corridor, opened with the keypad (code 7319); its stairs
go down into this map (the user, 2026-12-10).

**Layout:** the clinic again, behind the restricted door: service corridors, a ventilation crawlway,
locked wards, an observation room, a file archive, the night director's office.

**Beats:**
- **Stealth:** clinic security and Eye men in orderlies' coats, cameras for the first time. Shooting
  starts only if he is caught, and then the whole wing comes.
- The patient files: conflicting memories, sudden personality changes, knowing strangers, different
  handwriting, complete memory loss.
- The margin note: *"They are not sleeping. They are switching."*
- A possible boss map (decided later).

**New:** cameras, crawlspaces, a quiet route and a loud one.

### 9. The Call (apartment)
**Story job:** the end of Act II.

**Beats:** home. The note *"Don't trust the morning."* in his handwriting. Fresh blood under the
neighbour's door. The phone rings, an unknown number, a woman's voice (Iris; the player isn't told):
*"If you want to know what happened to Eleanor, you need to wake up during the day."*

---

## Act III: The Forbidden Hours (the day)

The whole act looks different (canon rule 12): harsh, pale, washed-out light, empty streets. Night was
home; the day is enemy ground. Mostly stealth and movement, few gunfights.

### 10. Staying Awake (apartment)
**Story job:** the playable struggle against the switch.

**Beats:** 06:00, the dawn tone. He closes the curtains and fights it: coffee, cold water, Eleanor's
pills from the notebook. *(proposal)* The screen darkens and blurs in waves, controls go heavy and
drift, the clock jumps; each action (coffee, the sink, the pills, slapping his face) pushes the dark
back for a while. If the player fails, black, and they wake at 23:47 to try again. Then black, for real.

### 11. Delancey Street by Day
**Story job:** the first sight of the day; the city is empty and watched.

**Layout:** map 1 reused with day lighting: shutters down on the agency, the pawn shop and the bar;
a camera on every lamp post; Warden vans; loudspeakers repeating schedules.

**Beats:**
- A **work convoy** passes: silent people in grey, in step.
- **Cameras turn to follow movement** *(proposal: a view cone; staying in it fills a meter, and a full
  meter calls a Warden van)*.
- A few others hiding, night people awake at the wrong time, like him. They run when they see him.
- The way leads to an empty building.

**New:** day lighting, cameras with view cones, Warden patrols; the player is weak and hunted.

### 12. The Woman in Hollander's
**Story job:** Iris.

**Layout:** Hollander's, a downtown department store closed for years: dust sheets, mannequins, dead
escalators, stockrooms, a hiding place behind a false wall.

**Beats:** someone hiding: Iris. She knows him at once (from Eleanor's file): *"You're not supposed to
be awake yet."* People mustn't wake outside their hours; anyone who does is hunted. Then the alarms.

### 13. The Pursuit
**Story job:** the escape with Iris; the set piece of the act.

**Layout:** out over the rooftops (water towers, skylights, gaps to jump), down through a building
(offices, a laundry, a stairwell), into maintenance tunnels under the street (pipes, ladders, dark).

**Beats:**
- Cameras track them; **automatic shutters close** routes ahead (timed choices of path).
- Wardens and a day Eye crew chase them; drones overhead *(proposal: searchlights from above)*.
- Iris leads; the player follows and keeps up. Running and hiding; *(proposal)* no shooting, he has no
  ammo to spare in the day, and a shot brings every Warden in the district.
- In the tunnels she tells him: *whoever runs Vesper is hiding something beneath it.*

**New:** chase pacing, shutters, Iris as a companion who moves on her own.

### 14. Before the Switch
**Story job:** get home in time; the end of Act III.

**Beats:**
- Iris gives him the address of the abandoned **Ministry of Public Health**: *"If you really want to know
  what happens here, look beneath the city. And be careful. The people watching us aren't the only ones
  who know you're awake."* They split up.
- He makes it home through the evening free hours and the curfew *(proposal: a short sneak home against
  the clock)*.
- Black. 23:47. He wakes. **They know about him now** *(proposal: a red eye painted on his own door, the
  Eye's mark for a pickup)*.

---

## Act IV: The Other Identity (a personal tragedy)

### 15. The Ministry of Public Health
**Story job:** the truth starts to show.

**Layout:** an abandoned government building at night: the grand lobby, dead offices, a records hall,
old laboratories with equipment under sheets, a flooded basement, a sealed lift at the bottom.

**Beats:**
- Old Division Project equipment and records: Vesper is an experiment that has run for years.
- **The Outbreak Response office** (the quarantine, STORYLINE Section 2): case-count charts dated before the first
  case, the quarantine order, the press release "VESPER SEALED", a box of unsent condolence letters, rosters headed
  "FEVER WARD" with "INTAKE" pencilled over it. There was never a fever.
- **His own file:** two identities in one body, one by night and one by day.
- **Eleanor's notes:** she was project staff and his body was her case, the night subject and the day
  subject. In the margins of the day subject's pages, she was in love with **the day man, Mercer**, and they
  were having an affair. She never met Thomas awake, and she never told either man what he was.
- **The recordings** (tape players to find): her evenings with Mercer; then her fear once his sealed past
  reached her; her last tape, cut off: *"I think he knows. He's been in my notes. If he's read the night
  pages, he'll destroy everything."*
- Thomas puts it together: **his day identity killed her**, because Mercer had found out about the
  experiment from her notes. The blood at 23:47 was hers. The woman in his photograph was never his.
- **Hart's note, second meaning:** Hart had found out that Thomas's body works for the Eye by day.

**Mood:** horror more than action *(proposal)*: one short fight with the Eye men guarding the basement,
otherwise the building creaking and a flashlight in the dark.
- **Decision** *(proposal)*: destroy his file, or keep it.

### 16. The Collapse
**Story job:** the floor gives way under Thomas's sense of himself.

**Beats (canon, built into play):**
- Control is taken away for a moment, and he is somewhere else in the room.
- Lines of his inner monologue change tone mid-sentence.
- NPCs react to things he never said.
- **Thomas finds what Mercer did by day** (canon: the player never plays Mercer): *(proposal)* a door
  in the Ministry forced since last night, a crate delivered to the basement, a body moved. He
  investigates them like crime scenes, and each is in his own handwriting, his own boot prints.

**No combat.**

### 17. The Letter and the Shaft
**Story job:** the end of Act IV.

**Beats:** home. A letter on his desk in his own handwriting, signed with his own name: *"You need to
stop digging. I know what you're doing. I know what you found. And I know what happened to Eleanor."*
Back to the Ministry basement: the sealed lift shaft, forced open, the long ride down into the dark.
End of Act IV.

---

## Act V: The Division Project (a global conspiracy)

Grounded and cold (canon rule 11): concrete, steel, tiled corridors, pods and paperwork; never flashy.

### 18. Site One: Checkpoints
**Story job:** the hardest combat in the game.

**Layout:** Site One (its staff call it the Cellar): the lift bottom, security checkpoints with gates and glass booths, laboratories, medical
bays, staff corridors, freight lifts between levels.

**Enemies:** Wardens and Eye crews together; locked doors that need a keycard from a guard; cameras
and shutters from Act III.

### 19. The Archive
**Story job:** the origin (canon Section 4), told through documents and films.

**Layout:** stacks of files, a film room with a projector, a reading room. Quiet.

**Beats:** archive films and classified papers: the crisis, the impulse research, the extraction
breakthrough, the two-in-one plan, the Selection of Vesper without anyone's consent. Each film reel a
short interactable sequence *(proposal: grainy black-and-white panels like the intro)*.

### 20. The Preservation Hall
**Story job:** the scale of it; Thomas sees Mercer's face.

**Layout:** a vast vertical chamber: rows and rows of preservation units, each with a number and a
photograph; maintenance gantries, ladders and lifts to climb between the rows; cold mist.

**Beats:** two units linked to his file: **Thomas Pierce, host, in use**, and **Silas Mercer, preserved**.
Mercer's face. Another man has been forced to live in his body.
**New:** big vertical platforming; enemies on the gantries above and below.

### 21. The Holding Ward
**Story job:** Hart.

**Beats:** in a ward of "corrected" people: Hart, alive. His face looks at Thomas and doesn't know him;
a stranger lives in his body. Thomas can't take him with him. *(proposal: the hardest quiet scene in the
game; no combat)*
- **Decision** *(proposal)*: leave Hart, or try to take the stranger in Hart's body out with him.

### 22. The Control Room
**Story job:** Keller, and the ending.

**Beats:** the plan: expansion orders for other cities, the disposal schedule, **the Reset** that will
wipe every drifting identity, Thomas's included. **Keller** explains himself, calmly and sincerely, and
will not stop. Then the ending.
- **The ending is chosen by the decisions made on the way** (marked **Decision** in this plan), plus
  the last choice here. Which endings exist is still open (the storyline lists A, B and C).
- A likely boss map; Keller himself is not a fighter.

### 23. Epilogue: the loop (proposed in the storyline)
The opening from the other side: Mercer at about 22:30, washing blood off his hands, then standing the
photograph on the nightstand, for the night man to wake up to. The apartment map, at 22:30.

---

## Enemies and weapons by act *(proposal)*

| Act | Enemies | Player gets |
|---|---|---|
| I | Pistol thugs, tommy-gun gangsters; the Enforcer appears at Dock Seven | Pistol; trench gun (pump shotgun), the tommy gun (dropped by dead gunners) and grenades (on Delancey Street now) |
| II | Few: police and clinic staff to avoid; the Eye on Old Town's cemetery road; the Cellar Guard and the sextons at Saint Lucan's; the restricted wing's guards if he is caught | — |
| III | Wardens, cameras, drones, shutters to avoid, not fight | The day is about not being seen |
| IV | One fight: Eye guards at the Ministry basement | Tommy gun from them *(proposal)* |
| V | Wardens and Eye crews together, at full strength | Everything |

---

## Decided (2026-11-27)

- **Bosses:** some maps have one; which, later.
- **The player only plays as Thomas.** No Mercer sequence.
- **Several endings**, chosen by decisions during the game; the system is still to design.
- **Abilities** unlock during the game; how is still open.
- **Names** for the new places are in the storyline (Section 2): the Calloway Building, Ashgrove
  Heights and the Whitlock, Merrow Street, the Narrows, Hollander's, Civic Square, the Eastfield Works,
  Site One ("the Cellar"). All *working*.
- **Fewer fights:** see the Play column.
- **Title: VESPER.** The character names are kept.
- **Free navigation by taxi, dialogue choices, only on-screen guards react, innocents can't be shot**
  (see "How the game is structured" at the top).
- **The shotgun brute** is set aside for now.
