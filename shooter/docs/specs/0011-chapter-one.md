# 0011 Chapter One: Rain on Delancey Street

The user, 2026-12-12: "build chapter 1. Make the game nostalgic looking with the noir style. Bring the storyline to
this project." The analysis behind it: `docs/VESPER-IN-3D.md` (milestones M1 to M3). The canon:
`docs/story/STORYLINE.md` and `docs/story/LEVELS.md` (copied from VESPER).

## What was built

**Modes.** The title screen offers NEW GAME (the story) and ARENA (the old waves, unchanged).

**Prologue "23:47".** VESPER's painted intro: 12 slides with narration, music, a slow drift on each painting and the
line typed out beneath it (`ui/cutscene.ts`, `public/cutscenes/intro/cutscene.json`). Controls:
- Click, Enter or Space goes to the next slide; Esc skips the whole prologue.
- At the end, "CLICK TO BEGIN" starts the opening shot with the caption CHAPTER ONE / RAIN ON DELANCEY STREET.

**The noir look** (`engine/noir-post.ts`, every mode) is a post-processing pass over the 3D view:
- colour drained to silver, except reds (the Eye, neon, blood) and warm lamp light;
- a split tone: cool shadows, sepia highlights;
- a contrast curve, and halation (half-resolution bloom) round lamps and neon;
- grain, a vignette, a slight projector flicker, dust specks and the odd scratch.

The story UI uses Courier and Georgia on paper cards.

**The chapter** (`engine/story/chapter1.ts`, `engine/story/guards.ts`). The lines and clue texts are VESPER's own.

1. **Pierce & Hart.** [E] at the agency door opens the painted office (`public/rooms/agency.png`). It has seven
   hotspots:
   - two are clues: the answering machine (Hart's last message) and the city map;
   - four are just to look at: the cabinet, Hart's desk, the bottle, the keyhole of Hart's door;
   - one is the way out.
2. **The street.** Four lookouts stand on it: by the agency, at the Riverside, at the alley door and by the pawn shop.
   - They turn to watch Thomas and say their voiced lines (VESPER's guard voices 1 to 5).
   - They fight only if the peace is broken: a shot out loud on the street (x < 50), or one of them hurt.
   - Other things to use on the street:
     - the wanted poster on the lot fence (clue);
     - the pawn shop card and the Herald at the newsstand;
     - Sal's cart (+25 health, once);
     - the Riverside door and the Last Call door (Thomas's thoughts).
3. **The alley door.** The lookout stands in front of it. Thomas can TALK ("The boss wants you in the yard"), and the
   lookout walks off into the yard. Then Thomas can listen at the door (clue: "Dock Seven").
4. **Delancey Freight**, the Eye's yard (x 50 to 88), sits behind a chain-link fence with an open gate and a sign
   with the red eye sprayed on it.
   - **Guards:**
     - six guards: the gate guard, a knife man, a tommy-gun patrol, a pair talking, and one at the back;
     - they see in a cone that is shorter in the dark (away from lamps) and when Thomas crouches;
     - they hear shots (silenced: 5 m; loud: 45 m).
   - **The warning:** the first guard to see Thomas gives one: "Private yard, pal. Turn around." If he backs out
     within 5 s they let him go ("Smart."). If he stays, or comes back later, they fight.
   - **The fight:**
     - guards fire hitscan with tracers and VESPER's gunshot sounds;
     - they search where they last saw him;
     - a guard who sees a man drop comes running.
   - **Thomas's options:**
     - [F] from behind an unaware guard is a silent takedown;
     - a silenced shot does 4× damage to an unaware guard.
   - **Clues:**
     - bodies stay where they fall, and searching the gate guard gives Hart's matchbook "305";
     - the manifest is on the crates of "machine parts", and each crate has the eye sprayed on it.
5. **The ambush.** Reading the manifest brings a black car with no plates and its headlights on, up the river road.
   - Four men get out: two tommy guns, a knife man and a pistol.
   - After 40 s, whoever is left gets back in and the car backs away.
6. **The river road.** The east end is open past the river gate once the ambush is over (before that, Thomas won't go).
   - The chapter ends there with the outro line and the results: time, clues out of 6, men down, takedowns, times
     spotted.
   - Results bonuses: GHOST, SILENT HANDS, PEACEKEEPER, DETECTIVE.
   - Then "To be continued: Dock Seven".

**HUD in story mode:**
- the objective on a card, plus the [E] / [F] prompt;
- typed subtitles, with the speaker named;
- a "NEW CLUE" notice;
- the Eye's mark showing whether he is WATCHED, WARNED or HUNTED;
- the case notes beside the pause menu;
- a story game-over screen ("Lights Out", Try again).

**Map changes:**
- the yard fence across the street at x = 50;
- the east barricades are open at the river gate;
- the east backdrop is split by the river road, with a warehouse at its end;
- yard crates and drums added; the alley's dumpster moved off the door.

## Assets copied from VESPER

- `docs/story/`: STORYLINE.md, LEVELS.md.
- `public/cutscenes/intro/`: 8 paintings, 12 narration files, music.
- `public/clues/`: 12 clue paintings.
- `public/rooms/agency.png`.
- `public/audio/vo/`: guard voices 1 to 5, plus spotted, suspicious, pain and death.
- `public/audio/sfx/`: gunshots, tommy gun, punches, thuds, doors.

## Known compromises

- The cars are 90s models; the canon era is the late 1970s.
- No pedestrians, and no paired takedown animation: the guard just drops.
- The Riverside (chapter 2), the Eye's back room behind the alley door, the tenement flat and the Last Call are not
  enterable.
- VESPER's alarm, roofs, whistle and fuse box are not built.
- Thomas's own lines are subtitles only (VESPER has no voice files for them).
- The arena keeps its dev toggles (enemy attacks and movement off in `config.ts`).
- The initial bundle is about 85 kB over the 1 MB budget (a build warning, not an error).
