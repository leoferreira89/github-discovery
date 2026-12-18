# 0042: The Passenger (the ending of "Rain on Delancey Street")

Decided 2026-12-18 by the user ("Which one are you, build it"), from pitches by the game studio agents.

## What changed

The old ending was a 40-second survival timer against the black car's four men, then a walk to x 115.

1. **The hunt.** Taking the manifest still brings the black car. Its four men get out with flashlights and *search*
   the yard on patrol routes; they don't know where he is. No timer. They react to sight, noise, shots and bodies like
   other guards, and lose him and search again. Seen, they still take him alive (spec 0031).
2. **The passenger.** Jack Hart sits tied in the back seat (`npc_hart.glb`, `sit_chair`). With none of the four on
   him, Thomas can `[E] OPEN THE BACK DOOR` at the car: the comic `public/cutscenes/passenger`, Hart's first line in
   the game, **"Tom? ...Which one are you?"** (`public/audio/vo/hart/`, `tools/audio/gen_hart.py`).
3. **The car flees** down the river road; the surviving men go with it. Objective: "After the car."
4. **The quay.** The river gate is open from the moment the men come through it (it no longer needs the notebook or
   room 309). Along the river road the rain thins and stops at the quay, the only time it stops in the game. Dock Seven
   stands across the water (black crane shapes, red lamps). `[E] LOOK ACROSS THE RIVER`: Thomas's last line, then the
   results.
5. **Taken alive is an ending, not a game over.** Subdued, he fades out, hears Hart's question through the seat, and
   the chapter ends with LEFT BY: THE TRUNK, its own closing line, and "TO BE CONTINUED: DOCK SEVEN, FROM THE INSIDE".
   Chapter 2 does not branch on this yet.

## Canon

STORYLINE.md kept Hart unseen until Act V. He is now seen once on night 1, before he is "corrected". His question is
the first hint of the Mercer reveal (Act IV).

## Files

`story/chapter1.ts` (ambush states `arriving | hunt | fled | over`), `story/guards.ts` (ambush role searches),
`story/thomas-lines.ts`, `map/rain.ts` + `arena.ts` + `game-engine.ts` (`setRain`, `loadModel`),
`map/story-dressing.ts` (Dock Seven), `ui/chapter-results.ts` (LEFT BY), `game-events.ts` (`exit`).

## Not done

- A car radio playing the jukebox song (pitched by the audio director).
- The typed case-file restyle of the results sheet.
- The `captured` event and its "Taken Alive" game-over text are no longer raised; left in place.
