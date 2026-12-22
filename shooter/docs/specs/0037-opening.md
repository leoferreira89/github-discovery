# 0037 · The opening: waking at 23:47

Status: decided by the agents, 2026-12-16, for the user's review. Amended by the user's decision of 2026-12-17: the
TV bulletin is back (§1b), and it supersedes "no bulletin at home" below. Narrative director (story), with the level
designer (the layout section).

The user asked: "I want the agents to think of a way to start the game. I want to suggest that, since the entry of
the game comes with the scene of him waking up with blood on his hands, maybe he should start in his house."

## 1. The decision

**Yes: the game opens in Thomas's apartment, at 23:47, with somebody else's blood on his hands. The name of the
dead woman is held back until the middle of the night.**

Three options were weighed:

| Option | For | Against |
|---|---|---|
| A. The old 2D chapter 4 as the opening: blood, the TV bulletin naming Eleanor, the photograph | The strongest possible first five minutes | Once he knows a woman was murdered and he has her blood on him, a detective goes to Linden Avenue, not to look for Hart. Mission 1's chain (spec 0031) falls apart. The TV naming her seven minutes after the police call is also too fast. |
| **B. The apartment opening without the bulletin (chosen)** | The hook (blood, a stranger's photograph, a cut-off message) frames the whole night. Thomas's first move is the right one for him: call the one man he trusts, and that man has been gone three nights. Mission 1 runs as built. | One new room to build, plus a late-edition beat on the street. |
| C. Keep the street opening, apartment at the end of the act (as now) | No work | The user's point stands: the blood is the game's real entry, and saving it for the end of Act I wastes it |

### 1b. The TV bulletin *(the user's decision, 2026-12-17)*
The user put the TV back. When Thomas turns it on, a news bulletin reports a murdered woman and shows her face. The
screen image is the existing 2D card `public/clues/tv_bulletin.webp` ("SPECIAL BULLETIN / ELEANOR GRAVES / LINDEN
AVENUE"); it is both the TV screen and the clue card.

**Why it still sends him to Hart, not to Linden Avenue.** The face on the TV is the woman in the frame by his bed, and
he has woken with blood on his hands that might be hers. The police are asking for anyone who knew her. A detective
with her picture by his bed, her blood on him and not one minute of the night to account for doesn't walk into a
precinct, and he doesn't walk onto a crime scene ringed with police. He goes to the one man he trusts. The call,
Hart's tape and mission 1 are unchanged. Option A's objection is answered by the bulletin itself: "anyone who knew her"
is exactly what keeps him away.

**The anchor** (THE ANCHOR, a new voice: a period TV newsreader, about 25 s):
> "We interrupt this program for a special bulletin. A woman has been found dead tonight in her apartment at the
> Whitlock, on Linden Avenue. Police have named her as Doctor Eleanor Graves, thirty-four. Detectives say she was
> attacked, and they are asking anyone who knew Doctor Graves to come forward. The Vesper Health Board reminds
> viewers to report the signs. We now return you to our program."

- **Are the police looking for anyone?** Not by name or by description on the TV: only "anyone who knew her". The
  description (a tall man in a long dark coat) comes later, in the late edition.
- **The Health Board line** is quarantine background (rule 17): a death in the city makes people think of the fever.
  Nobody in it knows of the experiment (rule 16).
- **The speed** (on air within minutes of the 23:40 call) is a fact in plain sight, never commented on.

**Thomas's lines:**

| Key | When | Text |
|---|---|---|
| `tvSawPhoto` | After the bulletin, photograph already seen | "It's her. The woman in the frame by my bed. Dead tonight, on Linden Avenue. And I woke up with somebody's blood on my hands." |
| `tvNoPhoto` | After the bulletin, photograph not seen yet | "Eleanor Graves. Linden Avenue. I don't know the name. I don't know the face. So why can't I look away?" |
| `photoAfterTv` (a read) | The photograph, seen after the bulletin (replaces `photo`) | "Me, in a diner booth, smiling at her. The woman from the bulletin. Eleanor Graves. I don't know her. I never bought this frame." |
| `tvDecide` | Once, when both the bulletin and the photograph are seen (after whichever comes second) | "Anyone who knew her, they said. Her picture by my bed, maybe her blood on my hands, and not one minute of tonight. The police wouldn't look any further. Hart will know what to do." |
| `doorTv` | The front door, before the bulletin | "Not yet. If something happened tonight, it'll be on the news." (points at the TV) |

**Is the TV required?** Yes. The front door needs the hands washed, the .38, and the bulletin seen. The phone is not
gated: `phoneHart` ("…If anybody can tell me whose blood this is, it's Hart.") still reads right, because he suspects
but doesn't know.

**What the late edition now adds** (it must not repeat the TV): the hours.
- the 23:40 call from a caller who gave no name: seven minutes before the city wakes;
- a neighbour who saw a tall man in a long dark coat on her stairs "at about ten", when nobody is supposed to be
  awake (the day identities' free evening, rule 9: Thomas doesn't know what it means).
His coat on the chair, soaked, the cuff dark, was the opening's clue. The paper sharpens it without saying so.

**Beat order now:**
1. wake;
2. wash;
3. the mirror;
4. the photograph;
5. the drawer;
6. **the TV** (in the living room, [E] TURN ON THE TV);
7. the coat, the transfer, the machine and the phone in any order;
8. the door.

**Assets added:** the TV set (a reuse or a Hunyuan3D prop, its screen showing `tv_bulletin.webp`), the anchor's voice
(new reference), and a TV switch-on hum and a station jingle sting.

Why B is coherent:
- **What the player sees.** The player sees what Thomas sees:
  - blood that isn't his;
  - three scratches on his neck;
  - a photograph of himself, smiling with a woman he has never met, in a frame he never bought;
  - a woman's voice on his own machine, "Whatever happens, don't be-";
  - a bus transfer to a street he has never been to.
- **What it doesn't say.** *(Since §1b the TV names her and says she is dead; it still never says who she is to him.)* Nothing in the apartment names her or says she is dead. Canon: the photograph is
  Eleanor with Mercer, stood on the nightstand by Mercer before the switch (STORYLINE, chapter 4 table). Thomas
  reads it as himself. The player knows what Thomas knows (rule 9).
- **Why Hart.** A man who wakes like that needs the one person who always shows up. He calls the agency, gets
  Hart's tape, and goes to find him. That is the existing objective, "Check the agency. Hart always shows up."
- **The dread arrives mid-mission.** Once Thomas has been through the Riverside (the notebook or 309), the
  newsstand has the **Herald's late edition**. A woman has been found dead on Linden Avenue: Dr. Eleanor Graves,
  her photograph on the front page. It is the woman on his nightstand, and the street on his bus transfer. The
  police were called at 23:40, seven minutes before anyone in the city wakes. The rest of the night (the alley,
  the yard, the black car) is played knowing that.
- **The ending gets darker for free.** "The Eye is somebody we know" in 305, then her face in the paper. Neither
  explains the other yet.
- **The loop.** The proposed final cutscene (Mercer at 22:30, setting the photograph out) now replays the game's
  very first scene.

## 2. What moves where

- **The prologue** stays as built (12 slides), with one slide added at the end: slide 13, his hand on the
  sheet, the blood. Thomas: *"Tonight I woke up with somebody else's blood on my hands."* Slide 12 ("Tonight, I
  find out who's watching.") stays just before it. Then the game starts in the bedroom, with no title card. The
  CHAPTER ONE / RAIN ON DELANCEY STREET card moves to the moment he first steps onto Delancey.
- **The old chapter 4 ("23:47", night 2)** is split:
  - **To the opening (night 1):**
    - the blood and the sink;
    - the mirror's scratches;
    - the photograph;
    - the gun ("not fired");
    - the answering machine;
    - the phone (Hart's tape);
    - the coat;
    - the bus transfer;
    - Mrs. Abernathy at 4D.
  - **To the Delancey mission:** the bulletin, as the Herald's late edition (above).
  - **To the start of Act II (night 2, waking at home again, later):**
    - the grey work jacket and the shirt decision (burn or keep);
    - the plate;
    - the shoes with linden leaves;
    - the list that leans the wrong way;
    - the record player and the commendation;
    - the call to the police (a decision);
    - sitting on the bed and trying to remember.

    These are Mercer's second set of traces. They land harder once she has a name.
- **Where the apartment is.** It stays canon: the Calloway Building, Garnet Street, 4C, two blocks from the agency.
  Garnet Street is off the 3D map, and it stays off. The apartment is a room like the others (RoomKit, its own
  origin). Its door leads to a fade, "Garnet Street → Delancey", and Thomas comes out on Delancey's west end, at
  the avenue corner. **No map change.**
- **Act I** now covers **one night**: the apartment, Delancey and the Riverside, then Dock Seven (mission 2) until
  the dawn tone. Act II opens on night 2 at home, then the Whitlock.

## 3. The opening, beat by beat (about one working day)

There are no enemies and no combat. Gun and fists are disabled until the drawer: he has no gun yet.

| # | Where | The player does | Thomas | Objective after |
|---|---|---|---|---|
| 0 | Prologue | Slides 1-12 (built), then slide 13 (new) | 13: "Tonight I woke up with somebody else's blood on my hands." | |
| 1 | Bedroom, by the bed | Control starts. The alarm clock shows 23:47, the lamp is on, rain is on the window. | `wake`: "Eleven forty-seven. Same as every night. Except for my hands." | **Wash it off.** |
| 2 | Bathroom sink | [E] WASH YOUR HANDS: running water, a fade, a picture card of the sink | `sink`: "It isn't mine. No cut on me anywhere. The water runs pink, then clear. Then they're just my hands again." | **Call the agency.** (the door says "Not without my .38" until the drawer) |
| 3 | The mirror (sight) | Look | `mirror`: "Three scratches on my neck. Fresh. The kind fingernails make." | |
| 4 | Nightstand, 1st [E] | THE PHOTOGRAPH (a clue: picture and text) | `photo` (read): "Me, in a diner booth, smiling at a woman I've never seen in my life. I don't smile like that. I never bought this frame." | |
| 5 | Nightstand, 2nd [E] | THE DRAWER: the .38 and a box of rounds (a pocket item: he now owns the pistol) | `gun`: "The thirty-eight. Clean, oiled, the clip full. Whatever happened tonight, it didn't happen with this." | |
| 6 | Armchair (sight) | His coat | `coat`: "My coat, thrown over the chair. Soaked through, the right cuff stiff and dark. I don't remember going out." | |
| 7 | Kitchen table | The keys (pocketed) and the transfer (a clue) | `transfer` (read): "A bus transfer. Linden Avenue. I've never set foot on that street in my life." | |
| 8 | Answering machine | Three messages play (voiced), with subtitles | after: `machine`: "I don't know her voice. She knows my number. And somebody took the phone out of her hand." (the grab added 2026-12-17; reads right before or after the TV) | |
| 9 | The phone | Call the agency: the ringing, then Hart's outgoing tape | `phone`: "Three nights, and still the tape. Hart always shows up. If anybody can tell me whose blood this is, it's Hart." | **Check the agency. Hart always shows up.** (existing) |
| 10 | Radio (optional sight) | The Health Board bulletin (the quarantine texts, STORYLINE §2, #4), then the built "The night is for living…" line | (no comment, rule 17) | |
| 11 | Front door | Gated: before washing, `doorBlood`: "Not like this." Without the .38: `doorGun`: "Not without the thirty-eight." Open, it goes to the landing. A voice comes through the door of 4D. | Mrs. Abernathy (voice only, subtitle): "Mister Pierce? You looked straight through me on the stairs the other night, like you'd never seen me before." | |
| 12 | Fade | "GARNET STREET → DELANCEY" over black, two seconds, footsteps in rain | `delancey`: "Two blocks to Delancey. Nobody looks twice at a man in a wet coat. In this city every coat is wet." Then the CHAPTER ONE card, then the built `streetHint` | Mission 1 as built (spec 0031) |

**The answering machine's three messages:**
1. The landlord, Kowalski: "Pierce. Kowalski. The rent was Friday. I'm not running a charity."
2. A woman's voice: "It's me. Please pick up... Whatever happens, don't be-" Someone takes the phone from her (a scrape, a knock, the receiver slammed down). Canon: Eleanor
   calling Mercer that evening. Thomas doesn't know the voice.
3. A caller who only breathes, then hangs up.

**The Herald's late edition (mid-mission, Delancey newsstand).** Once Thomas has the notebook or has been inside 309,
the newsstand's TAKE A PAPER becomes THE LATE EDITION, a clue with a picture:
- *Superseded 2026-12-17 (§1b): the TV now gives her name and face, so the paper gives the hours.*
- **Card:** "LATE EDITION. WOMAN FOUND DEAD ON LINDEN AVENUE: DR. ELEANOR GRAVES, 34, OF THE WHITLOCK. POLICE WERE
  CALLED AT 11:40 P.M. BY A CALLER WHO GAVE NO NAME. A NEIGHBOUR SAW A TALL MAN IN A LONG DARK COAT ON THE STAIRS
  'AT ABOUT TEN'. THE POLICE WISH TO SPEAK TO HIM."
- **Read (`lateEdition`):** "Late edition. The Whitlock. Police called at eleven forty, by somebody who wouldn't give
  a name. Seven minutes before anybody in this city wakes up. And a neighbour saw a tall man in a long dark coat on
  her stairs, at about ten. Half the city wears a coat like that. At ten, though. Nobody's awake at ten."
- The short read (`lateEditionShort`) is no longer used: the TV is required, so he always knows her name by now.
- The objective doesn't change: he still has Hart to find, and a cordon on Linden Avenue would have him in a cell
  with her blood under his nails. One more thought, `notLinden`, the first time he passes the avenue: "Linden
  Avenue is crawling with police by now. And I've still got her under my fingernails. Hart first."

**Cut from the 2D chapter (kept for Act II's opening, above):** the grey jacket and the shirt decision, the
plate, the shoes, the desk list, the record player, the whisky and the commendation, the police call, the bed.

## 4. Changes to the built game

| Change | Size |
|---|---|
| A new room `apartment` (RoomId, ROOM_DOORS, ROOM_SOUND: rain 0.16, city 0.05), built with RoomKit, a street view in the window | layout and props: see below |
| Story start: in the apartment, not on the street; objective "Wash it off." The chapter-card timing moves to the first arrival on Delancey | small |
| Arsenal: story mode starts with **no guns**. The nightstand drawer pockets the .38 and 12 rounds (`owns` exists from spec 0031) | small |
| Interactables 1-12 above, the door gates, and the fade-out to Delancey's west end | about 150 lines |
| The newsstand switches to the late edition after the notebook or 309; a `notLinden` thought by the avenue | small |
| Prologue slide 13 (cutscene.json) | tiny |
| The `objective`, `thought` and clue texts in chapter1.ts / thomas-lines.ts | text |

## Layout (level designer)

**`map/rooms/apartment.ts`**, built with RoomKit: `APARTMENT_ORIGIN = { x: -90, z: -860 }`. That spot is clear of
every other room (the hall, the farthest one out, is at z -760), and the physics ground covers ±1500 m.

**Size:** `W = 9`, `D = 7`, `H = 2.9` (the flat's height).

**Coordinates:** metres from the origin (the floor's centre). x runs west to east, -4.5..4.5. z runs north to south,
-3.5..3.5. The north wall holds the windows onto Garnet Street, 4 floors down.

**Yaw:** the camera yaw as in `ROOM_DOORS`: 0 looks north (-z), -π/2 looks east (+x), π looks south.

### Plan

```
                 living window (Garnet St)                bedroom window
   ┌──────────────▓▓▓▓▓▓▓▓───────────────────┬─────────────▓▓▓▓──────────┐ z -3.5
   │ icebox                  radio    [phone]│ wardrobe     ┌───bed────┐│
   │ sink+counter                  ☐ armchair│              │          ││
   │ stove                          (coat)   ·  doorway     └──────────┘│
   │                         rug             ·        ✕spawn   [nightst.]│ ← lamp
   │                                         ├─────────┬──▒bath door▒───┤ z 1.0
   │    kitchen table + 2 chairs             │  entry  │ toilet    sink │
   │    (keys, transfer)                     │  hall   ▒       (mirror) │ ← bulb
   │                        desk             │         │ ═══ tub ═══    │
   └─────────────────────────────────────────┴──▒door▒─┴────────────────┘ z 3.5
  x -4.5                                   x 1.4     x 2.4             x 4.5
```

**Walls** (`k.wall` for the outside, `k.partition` inside; thickness 0.12):
- **Bedroom / living room:** partition at x 1.4, from z -3.5 to 1.0. Its doorway is at z -0.3..0.7, 1.0 m wide.
  Thomas's radius is 0.45, so every gap he walks through is at least 1.0 m.
- **Bedroom / bathroom and entry hall:** partition at z 1.0, from x 1.4 to 4.5. The bathroom door in it is at
  x 2.9..3.85 (0.95 m), opening from the bedroom.
- **Entry hall / bathroom:** partition at x 2.4, from z 1.0 to 3.5, solid.
- **Front door:** `k.door('s', 1.9, …, '4C', 0.85)`, in the 1 m entry hall (x 1.4..2.4). The hall is open to the
  living room on its west side.
- **Windows:** two on the north wall. The living-room window is at x -2.8..-1.2, the bedroom window at x 2.6..3.6
  (sill 0.75, head 2.15). One `buildStreetView(k, bag, N - 0.12, -2.8, 3.6, { below: 10.6, road: 9, neon: false })`
  covers both, the way the 3rd floor does it.
  - `below` 10.6 m is a 4th floor: the ground floor at 4.2 plus two floors at 3.3.
  - `road: 9` makes a narrow street. Garnet Street is off the map, so it gets no `across` outlook and the generic row
    is right.

### Spots
| Id | x, z (room) | Radius | Yaw / facing | Notes |
|---|---|---|---|---|
| `arrive` (spawn) | 3.2, -0.5 | n/a | -1.25 (east, a touch north) | Standing beside the bed's south side. The nightstand is 1 m dead ahead |
| `nightstand` | 4.0, -0.8 | 0.9 | east | 1st [E]: THE PHOTOGRAPH. 2nd [E]: THE DRAWER (.38 and 12 rounds). The alarm clock and the frame stand on it, the lamp at its back corner |
| `sink` | 3.75, 2.25 | 0.8 | east (the sink is on the bathroom's east wall) | 1st [E]: WASH YOUR HANDS. After that the same spot reads LOOK IN THE MIRROR (the mirror hangs over the sink at y 1.5). One spot with two steps, like the nightstand, so the two prompts never fight over "nearest" |
| `coat` | 0.0, -1.2 | 0.9 | n/a | The armchair, at 0.2, -1.6, turned towards the radio. The coat is over its back |
| `machine` | 1.0, -2.55 | 0.8 | north-east | The side table in the living room's north-east corner, against the partition. 1st [E]: PLAY THE MESSAGES. 2nd [E]: CALL THE AGENCY (the phone). Same reason as above |
| `radio` | -0.7, -2.8 | 0.8 | north | The console against the north wall, east of the window. Optional |
| `table` | -3.0, 1.45 | 1.0 | south | The kitchen table at -3.0, 1.9, with two chairs. The keys and the transfer are on its north edge |
| `frontDoor` | 1.9, 3.0 | 0.9 | south | Gated: `doorBlood` / `doorGun`. Open, it fades to the landing and then to Delancey |
| `out` (ROOM_DOORS) | 1.9, 2.6, yaw 0 | n/a | n/a | Only used if he ever comes back. Story mode never returns here on night 1 |

**Spacing.** The closest pairs of prompts are 1.7 m apart: coat to machine 1.68, radio to machine 1.72, radio to coat
1.75. Their radii only touch at the edges, and the nearest one wins.

**Solids** (`k.solid`/`solidAt`, y 0..0.7 unless noted):
- **Bedroom:** bed x 2.5..4.5, z -2.7..-1.25 (head against the east wall); nightstand 4.2, -0.85 (0.45 × 0.4);
  wardrobe x 1.45..2.05, z -3.1..-2.1 (y to 2.0).
- **Bathroom:** toilet 4.15, 1.35 (0.4 × 0.55); sink 4.25, 2.25 (0.45 × 0.5, y to 0.9); clawfoot tub x 2.5..4.05,
  z 2.8..3.45. That leaves 1.5 × 1.8 m of floor to stand on.
- **Living room:**
  - the kitchenette along the west wall, x -4.5..-3.85: icebox at z -2.95, sink and counter -2.4..-1.0, stove -0.5;
  - the table and chairs;
  - the armchair, the side table and the radio;
  - a small desk 0.6 × 1.1 against the south wall at -0.2, 3.1.

**Walk** (the beat order in §3): spawn → sink (through the bathroom door, about 3 m) → nightstand (3 m) → doorway
(2.7 m) → coat (1.9 m) → machine and phone (1.7 m) → table (5 m) → door (5 m). **About 23 m, 15–20 s on foot** plus
the reads. Everything is within 6 m of something else to do. Nothing is dead space.

### Sight lines
1. **Spawn, facing east.** The nightstand fills the middle of the frame: the lamp's warm pool, the brass frame turned
   towards him, the clock's 23:47. His bloody hands are in the bottom of the frame with the first-person arms, or on
   Thomas's model in third person. Rain runs on the bedroom window at the left edge.
2. **Turning for "Wash it off".** The bathroom door is 1.6 m behind him on the right, ajar, the bare bulb behind it.
   It is the brightest opening in the room and the only cold-white light, so the objective needs no marker.
3. **Out of the bedroom doorway, facing west.** The whole living room, 5.9 m deep to the kitchenette:
   - the street's cold light through the window lies across the rug and the table (the keys catch it);
   - on the right, 1.5 m away, the answering machine's **red blinking light** is the room's beacon;
   - the armchair and the coat show as a silhouette against the window.
4. **From the doorway, looking left (south).** The entry hall and the front door with its "4C" are 3 m away. The way
   out is in view from the first step out of the bedroom, before he has the .38, so the gate line plays where the
   player expects it.
5. **From the front door, looking back north-west.** The diagonal of the room to the window: the radio dial glow, the
   chair, the red light. Whatever he hasn't touched yet is lit or blinking.

### Light
Two shootable lights, the only ones that cast shadows:
- **The bedside lamp:** `k.bulb(4.2, -0.85, …)` at y 0.95, warm 0xffd59a, intensity about 4, reach 3.5, with shade.
  It is the key light, and the only shadow caster.
- **The bathroom bulb:** bare, on its cord, at 3.4, 2.2, drop 0.5, colder 0xfff0d0, intensity about 5, reach 2.6, no
  shade.

Both go into `shootable` like the other rooms' bulbs. The apartment joins the bar and the lobby in the
holstered-rooms check in game-engine.ts, so they can't be shot out here, even after the drawer.

Fills, none shootable and none casting shadows:
- the street through the living-room window: a cold 0x6a88ff point light at -2.0, 2.2, -3.0 (intensity 2, reach 6),
  as the office does;
- the answering machine's LED and the radio dial: emissive only, no lights;
- the room's hemisphere light at 0.15, the same as the flat (arena.ts room table).

### Props
| Prop | Reuse / new | From |
|---|---|---|
| Bed, unmade | reuse | flat.ts:296-306 (the procedural bed) |
| Nightstand with a drawer | reuse + small | flat.ts:311-317 box, plus a drawer front that slides out 0.25 m on the 2nd [E] (procedural) |
| Alarm clock reading 23:47 | reuse | flat.ts alarm clock block, with a canvas face (`paint()`) showing 23:47 |
| Brass photo frame | procedural | a box with a brass border and the clue picture as its texture (§5 image 2) |
| Bedside lamp | reuse | flat.ts:316 lamp (rod and shade) plus `k.bulb` |
| Wardrobe | reuse | flat.ts:331 |
| Bathroom sink (pedestal), mirror, toilet | procedural | boxes and rods with kit materials. The mirror is a plane with `k.std` chrome, not a reflection; the scratches are the sight card |
| Clawfoot tub | **new (Hunyuan3D)** | the one prop the boxes can't fake |
| Armchair | reuse | `models/hy/office/prop_armchair.glb` |
| Wet trench coat over the chair | **new (Hunyuan3D)** | draped, the right cuff dark |
| Side table | reuse | flat.ts:289 (the side table by the chair) |
| Telephone | reuse | `models/hy/office/prop_telephone.glb` |
| Answering machine | procedural | a box, two reels under a smoked lid, a red emissive LED |
| Radio console | reuse | flat.ts:242-252 |
| Kitchen table and two chairs | reuse | flat.ts:208-223 |
| Keys and the bus transfer | procedural | flat cards on the table: the transfer with §5 image 3, the keys a small box and a ring |
| Stove, sink and counter, icebox | reuse | flat.ts:167-193 |
| Writing desk and chair | reuse | `models/hy/office/prop_chair.glb`, and a box desk |
| Rug, curtain on a wire | reuse | flat.ts (the rug; the curtain at :149) |
| Front door "4C", chain hanging off | reuse + small | `k.door` with a "4C" letters plate; the chain is three small rods hanging loose |
| Window, rain, street view | reuse | `k.window(…, { view: null })` + `buildStreetView` |

Only two props are new from the Hunyuan3D pipeline: the tub and the draped coat. Everything else is the flat's
procedural kit or the office's models, which fits the one-day build. If the tub slips, drop it: a shower curtain on
a rod along the south wall (procedural) works as well.

Narrative's brief for it:
- a one-floor walk-up, about 9 × 7 m, on the 4th floor (the window looks down on Garnet Street in the rain);
- the bedroom (bed, nightstand with the alarm clock, the frame and a drawer, the bedside lamp);
- the bathroom (sink, mirror, a bare bulb);
- the living room (armchair with the coat, side table with the phone and machine, radio, desk);
- the kitchenette (table with the keys and transfer, stove, icebox);
- the front door, with its chain off.
- The spawn faces the nightstand, so the photograph is the first thing in view.

## 5. Assets

**Images** (ChatGPT image generation, house style: the noir painted clue cards and prologue panels):
1. Prologue slide 13: his hand on a white sheet, dried blood across the knuckles, lamp light (16:9).
2. Clue picture: **the photograph**. Thomas (concept sheet: the Van Dyke, the trench coat) and Eleanor (STORYLINE look:
   auburn, green coat), in a diner booth, smiling, the window dark behind them, in a cheap brass frame.
   It must be the same picture as Act II's twin frame.
3. Clue picture: **the bus transfer**, "LINDEN AV", punched, with a red-brown smudge.
4. Clue picture: **the late edition** front page: the Herald masthead, the headline, her photograph (the same face).
5. Sight card: the sink, with pink water running clear (optional; the text alone works).

**3D props** (technical artist, Hunyuan3D pipeline in tools/blender; reuse from flat.ts/flat2.ts first):
- reuse: bed, wardrobe, armchair, table and chairs, stove, icebox, radio, sink, lamp, rain window;
- new:
  - the nightstand with drawer;
  - the alarm clock (face at 23:47);
  - the brass photo frame;
  - a 1970s phone with an answering machine (reuse the office's if it has one);
  - the wet trench coat draped over the chair;
  - the keys and the transfer on the table (flat cards);
  - a bathroom mirror, cracked-free;
  - an apartment door with a chain and the "4C" numerals.
- the Herald late-edition stack for the newsstand (a re-textured paper stack).

**Animations** (Mixamo, retargeted to Thomas):
- optional: "getting up" from sitting on the bed edge, played once at the start. Fallback: he starts standing, and
  the prologue's last slide covers it.
- optional: hand washing at a sink, or a generic "using a counter" loop. Fallback: a two-second fade with the
  water sound.
- **None is required** for the one-day build.

**Voice** (local pipelines: `gen_thomas.py`; `gen_street.py` for the others):
- **Thomas** (new keys):
  - `wake`, `sink`, `mirror`, `photo` (read), `gun`, `coat`, `transfer` (read);
  - `machine`, `phone`, `doorBlood`, `doorGun`, `delancey`;
  - `lateEdition` (read, two versions), `notLinden`;
  - the prologue's slide 13.
  That is 16 lines.
- **New voices:**
  - Kowalski, the landlord (1 line, a gruff older man);
  - **Eleanor** (1 line, "It's me. Please pick up... Whatever happens, don't be-"). Pick her reference voice now:
    Act IV's tapes use the same one, and she must not share the singer's or the lady's voice;
  - **Hart's outgoing tape** (1 line: "Pierce and Hart. We're out. Leave it after the tone."). Hart's voice is
    new, so pick a reference that suits a "big man, kind face";
  - Mrs. Abernathy (1 line, an old woman, muffled through a door);
  - the Health Board announcer (1 bulletin, a radio voice).

**Sounds** (audio director):
- the alarm clock's ring (it plays over the end of slide 13, then stops when control starts);
- a tap running and a sink draining;
- the answering machine's click, beep, tape hiss and rewind;
- the phone: dial clicks, a distant ring, a pick-up click;
- the door chain and lock;
- rain on the apartment window (the existing bed at the flat's level);
- a muffled radio;
- the footsteps over the fade.

**Comics and cutscenes:** none new. The prologue gets slide 13, and the old 2D wake comic isn't needed.

**UI:**
- the fade card "GARNET STREET → DELANCEY";
- the CHAPTER ONE card moved;
- the answering-machine playback as subtitles with the speakers named (THE MACHINE · KOWALSKI / A WOMAN / NOBODY);
- no new panels.

### Audio, as made (audio director, 2026-12-17)

Every file was made by a script in `tools/audio`, so it can be made again. Each line below was checked by a Whisper
transcript, and every word is right, including through the filters.

**Thomas.** 16 lines in his usual voice: `refs/thomas_fish.wav`, with gen_thomas.py's settings and seeds. They are
written to `public/audio/vo/thomas/<key>.ogg`:
- prologue13, wake, sink, mirror, photo, gun, coat, transfer;
- machineHeard, phoneHart (renamed from the spec's `machine` and `phone`, which were already taken);
- doorBlood, doorGun, delancey, lateEdition, lateEditionShort, notLinden.

Slide 13 also goes to `public/cutscenes/intro/13.ogg`. The script is `gen_opening.py`.

**The other voices.** Chatterbox, copying a reference voice, `gen_opening.py`. The dry takes are kept in
`tools/audio/takes/opening/`. They play as `public/audio/vo/street/<name>_<voiceSlug(text)>.ogg`, from chapter1's
APARTMENT_VOICES:

| Who | Reference (ai_audio/refs) | Processing |
|---|---|---|
| Kowalski, the landlord | `kok_am_onyx.wav` (deep, gruff) | answering-machine tape: 300 Hz-3.3 kHz, wow and flutter, saturation, hiss |
| **Eleanor** | **`aud_eleanor_sarah.wav`** (Kokoro af_sarah, from VESPER's Eleanor auditions). **Use it for her Act IV tapes.** No other character uses it: the singer is kok_af_bella and the lady kok_bf_isabella | tape; it cuts her off mid-"don't", with the stop click in the file. Re-voiced 2026-12-17 with fear: a pleading half (exaggeration 1.1, cfg 0.3) and a panicked half (1.5, 0.25), the takes picked by Whisper plus pitch measures, a gasp between them (`gen_opening.py` ELEANOR_PARTS) |
| Hart's outgoing tape | `kok_am_michael.wav` (warm, a big man's ease) | tape, then the telephone line (420 Hz-2.9 kHz) |
| Mrs. Abernathy | `kok_af_heart.wav`, lowered 1.5 semitones (older) | through 4D's door: low-passed at 650 Hz, a stairwell's reflections |
| The Health Board announcer | `kok_am_eric.wav` (measured) | a 1940s radio: 200 Hz-4.2 kHz, squashed, 60 Hz hum, crackle |
| The TV news anchor (§1b) | `kok_bm_daniel.wav` (mid-Atlantic, slow and grave; nobody else uses it) | a 1949 set's speaker: 260 Hz-5 kHz, a cabinet resonance at 900 Hz, mains hum. `vo/street/anchor_bulletin.ogg`, 23.14 s (the speech runs 0.25 s to about 22.7 s); dry take `tools/audio/takes/opening/anchor.wav` |

The bulletin's file has a fixed name, `announcer_bulletin.ogg`: its slug would make a path past Windows' limit. The
sign-off after it ("And remember, folks...") is the announcer's too: `announcer_and_remember_folks_...ogg`.
Message 3, the caller who only breathes, is `sfx/apartment/breath.ogg`: EzAudio, then the same tape, and the click
is the line going dead.

**Sounds.** In `public/audio/sfx/apartment/`, registered as `APARTMENT_SFX` (with `APARTMENT_SFX_LEVEL`) in
`sfx.ts`:
- EzAudio (`gen_bar_sfx.py --apartment`, best take by CLAP):
  - alarm (8.75 s, loops seamlessly);
  - tap (3 s), drain (3.9 s);
  - machine_click, machine_rewind (2.7 s);
  - dial (5 s), pickup (also used for the hang-up);
  - chain, lock.
- Made in code (`make_apartment_synth.py`):
  - machine_beep (1 kHz, 0.45 s);
  - ring (the ringback heard in the receiver, 2 s on and 2 s off);
  - tape_hiss (loops);
  - radio_loop (a neighbour's radio through the wall, from `juke_neon_and_rain`; loops);
  - steps_rain (2.4 s of wet steps on the street's rain, over the fade).
  - tv_on (1.6 s: the knob's clunk, the tube warming) and tv_hum (a loop). Both are 44.1 kHz, for the tube's
    15.75 kHz line whistle. tv_hum is as loud as tv_on ends, so play both at the same volume (0.35).
- coat_on (1.56 s, EzAudio): he shrugs on the wet coat.
- The rain on the window is the existing beds, at ROOM_SOUND's level.

## 6. Canon checks

- The player never plays as Mercer. The apartment is Mercer's traces, read by Thomas.
- The player knows what Thomas knows: nothing names her before the TV bulletin (§1b), and nothing says who she is to him.
  Nothing says whose hand took the phone from her on the machine either (Mercer's: Act IV).
- The night schedule: he wakes at 23:47. The police call at 23:40 is "seven minutes before anybody is awake".
- She is never "his wife" (rule 2). She is the woman in the photograph, then a name in the paper.
- Fights aren't everywhere (rule 14): the opening has no combat.
- The quarantine (rule 17): the radio bulletin is background. Thomas doesn't comment.
