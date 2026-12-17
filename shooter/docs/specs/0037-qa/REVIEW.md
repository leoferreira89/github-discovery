# 0037 · The new opening: what was decided and built while you were away

Nothing is committed. Full design: [../0037-opening.md](../0037-opening.md).

## Story decisions (in STORYLINE.md and LEVELS.md)
- **You decided:**
  - The "cured" fever patients are "cleared and released beyond the cordon". Families get a printed card, and nobody ever sees them again.
  - The rest of the outbreak canon.
  - The six Delancey quarantine texts.
  - Eleanor's line "If he's read the night pages".
- **The agents decided:**
  - The game opens in Thomas's apartment at 23:47, with somebody else's blood on his hands.
  - Nothing there names the woman: no TV bulletin. Her name comes mid-mission, in the Herald's late edition at the newsstand, after the Riverside notebook or room 309.
  - The rest of the old 2D chapter 4 (the jacket, the shoes, the police call, the bed) moves to the start of Act II.

## How it plays now
1. The prologue (12 slides), then a new **slide 13**: his bloody hand on the sheet, with Thomas saying "Tonight I woke up with somebody else's blood on my hands."
2. He **stands up from the bed edge** (a new Mixamo clip) in the bedroom. The alarm, then "Eleven forty-seven…", then the objective **Wash it off.**
3. **Things to do in the apartment:**
   - the sink (the water runs, then a fade);
   - the mirror (the scratches);
   - the photograph clue;
   - the drawer (the .38: he starts the game with no gun);
   - the wet coat;
   - the keys and the bus transfer clue;
   - the answering machine (Kowalski; Eleanor, cut off; a breather);
   - the phone (Hart's tape, then the objective **Check the agency**);
   - the radio (the Health Board bulletin).
4. **The door:**
   - With blood still on his hands: "Not like this."
   - Without the .38: "Not without the thirty-eight."
   - When he goes out: Mrs. Abernathy through her door, the card "GARNET STREET → DELANCEY", then a camera flight to Delancey's west end with the CHAPTER ONE card. Mission 1 then runs as before.
5. **Later:** after 309 or the notebook, the newsstand switches to the late edition, with her face and name.

## New assets
- **Images (ChatGPT):** `public/cutscenes/intro/13_hand.jpg` and `public/clues/photo_frame.webp`, `bus_transfer.webp`, `late_edition.webp`. The source PNGs are in `tools/clues/opening/`.
- **Room:** `engine/map/rooms/apartment.ts`, with props in `public/models/hy/apartment/` (nightstand, clock at 23:47, frame, phone and machine, wet coat, 4C door).
- **Animation:** `stand_up` (Mixamo "Stand Up", retargeted). The other clips are unchanged, and a backup GLB is in the scratchpad.
- **Voices:**
  - 16 new Thomas lines.
  - New voices: Kowalski, Eleanor, Hart's tape, Mrs. Abernathy and the radio announcer. Eleanor's voice reference is kept in the spec, for her Act IV tapes.
- **Sounds:** 15 in `public/audio/sfx/apartment/`.

## Checks
- tsc is clean, and all 197 tests pass.
- I played the whole opening in the preview, slide 13 to Delancey, and every beat fired.
- Screenshots are in this folder.

## Worth your eye
- **The new voices:** Eleanor and Hart especially.
- **The bedroom light:** it's moody and fairly dark. The light over the bed can be raised.
- **ChatGPT refused** the first, more graphic blood image. The softer one is used.
- **No hand-washing animation** exists on Mixamo, so the sink is a fade.
