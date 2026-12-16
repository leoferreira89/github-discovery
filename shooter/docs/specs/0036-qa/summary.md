# Work session summary — 16 Dec 2026

All uncommitted. tsc, eslint clean; `ng test` 190/190.

## Your six problems
| # | Problem | Fix | Agent | QA |
|---|---|---|---|---|
| 1 | Podengo head spins while eating | Head bend was added every frame on top of a held clip pose; pose now restored first (`street-dogs.ts`) | technical artist | PASS |
| 2 | Mouse in conversations | Hover highlights, click picks; a stray overlay was eating clicks; click never fires a shot (`talk-panel.ts`, `ui/choice-cursor.ts`) | ui-programmer | PASS |
| 3 | A kill alerted everyone | New `story/perception.ts`: guards react only if they see the kill, find the body ("Man down!"), or hear a shot (open 45 m, silenced 5 m). Shouts no longer cross the map | ai-programmer | PASS |
| 4 | Invisible wall at 305 | The broken door's collision box sat across the doorway; moved to where the door hangs (`hotel-floor.ts`) | level designer | PASS |
| 5 | Too dark to see things | Spec 0034: lighter grade, items you can use get a warm yellow rim + glint within 4 m, lighter props (binoculars etc.), 309 stays lit | art director → technical artist | PASS (office haze found and fixed) |
| 6 | Final enemies shoot to kill | Ambush uses saps and leg shots; kills only after 30 s. Downed = fade + "Taken Alive" game over with a voiced Thomas line | ai-programmer + narrative director | PASS |

## Lag
Measured on the street (RTX 5070 Ti, 1024×768):

| | Before | After |
|---|---|---|
| Frame time | 12.3 ms | 6.6 ms |
| Draw calls | 1,470 | 459 |
| Triangles | 2.67 M | 0.93 M |
| Point lights | 23 | 10 (pool of 8 + 2) |

What the engine programmer did: merged static meshes, shadows only from big things, 2048 moon shadow that follows you, a pool of 8 street lights, far characters culled and animated less, pixel ratio capped at 1.25, shaders compiled at load (no door hitches), and a **Graphics High/Low** option in the pause menu that also shows which GPU the game is using.

**Check this:** your laptop has an RTX 5070 Ti and a weak AMD 610M. If the pause menu shows AMD, set Chrome to "High performance" in Windows Settings → System → Display → Graphics.

Godot: not needed now. The lag was rendering setup, not the browser.

## Street sound
15 new sounds (rain on pavement, city hum, gutters, neon buzz, Sal's griddle, subway, umbrellas, car hiss, wet steps ×4, splashes ×2, tyre splash, horn, brakes, drips, foghorn), placed on the map, following cars and walkers, ducked indoors, in fights and under dialogue. Combat sounds are never dropped.

## Office
Re-laid out to match the building: street door between two big shop windows, smashed window at the back.

## Possibly looks different
Far lamps no longer light the facades, no moon shadows beyond ~45 m, small props cast no shadow, and far characters animate a little choppier.
