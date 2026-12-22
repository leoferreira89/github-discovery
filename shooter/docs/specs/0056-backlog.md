# 0056 — Graphics backlog: left for the next iteration

Set aside by the user on 2026-12-22. The numbers are those of [0056](0056-graphics-roadmap.md), which has each item's
cost, risk and files. Being built now, so not listed: A6, P2–P5, E2/E4/E5, L5, C7, X4, X5 and the WebGPU trial.

## Whole items

| Phase | # | What | Note |
|---|---|---|---|
| 2 | M2 | PBR sets and baked normals for every painted prop | GPU jobs, one at a time; props in `public/models/hy/` |
| 2 | F2 | Breakables: crates, bottles, a pane, heard by the guards | |
| 2 | F3 | Ragdolls: joint limits, real gravity on the dead, active hits | test every fall; don't break the models |
| 3 | L4 | Baked AO and bounce lightmaps | after it, the probes (L5) must be sampled again |
| 3 | C5 | Talking faces: jaw, visemes, blinks | check the rigs for face bones first; if none, shapes made in Blender |
| 3 | F4 | A cloth coat for Thomas | touches his model; never at the same time as C5 |
| 3 | A4 | Lamp light in the fog (High) | only if the RTX has room and a gap is still visible |
| 3 | L7 | Depth-only AO (High) | same condition |
| 3 | W4 | Planar reflection (High) | same condition |

## Loose ends

Phase 1:
- a like-for-like 1080p run of the four views;
- numbers from the AMD 610M (can't be picked from the browser pane);
- dynamic resolution seen dropping under a real load;
- a getter for `pedestrians`' private `peds` (the contact shadows read it);
- KTX2 format detection may land on the other GPU of a dual-GPU laptop.

Phase 2, quick items:
- the alley cop's torch beam has not been seen in game;
- drying after rain was tested in a unit test only;
- real eyes need eye meshes; today's glint is a guess from colour;
- `story-dressing.ts`'s river offset animation is unused;
- `devStart` soon after a reload can put down placeholder enemies.

Particles (P2 to P5):
- a shop window or a door in a facade is part of its brick box: a bullet there throws brick dust, not glass;
- the subway's mist, the office alley's window steam, the bar's smoke and the skyline's chimney cards are still cards;
- the torch beams' soft edge has not been seen in game (the searchlight's has);
- whether the warm-up fix ends the Whitlock's late shader stalls has not been measured there.

Noticed in the lead's check (2026-12-22):
- Delancey Street: a pale repair patch in the painted road tile lies right under the parked sedan at x −78 and reads as a
  wrong shadow. Move or darken it in `map/road.ts`, then rebake `road:*` (`tools/textures/bake-canvas.mjs`).
- The Whitlock's opening flight passes through a shop window and an awning, and the chapter's first view stands under the
  bakery's awning, so its dark frame fills the picture.
- Shop windows on brick facades throw brick dust, not glass, when shot.
- Subway mist, the office alley's steam and the bar's smoke are still the old cards (`particles.ts` could draw them).
- The probes don't light Hart in the car, people in rooms or held items.
- `STRAIGHT` in `map/probes.ts` sets the probes' strength (subtle today).
