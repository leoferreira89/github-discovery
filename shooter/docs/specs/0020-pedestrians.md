# 0020 The street's people

The user, 2026-12-13: "Use chatgpt, hunyuan3D and blender to create some pedestrians. Some will be walking with
umbrellas, some will be standing, just smoking, maybe a homeless guy, sitting in the sidewalk next to some entrance.
Give it some life. Vesper city comes to life at night. Keep in mind the game needs to run smoothly."

Everyone in Vesper wakes at 23:47 and works until the dawn tone, so the night is the city's working day. Delancey has
people on it.

## The cast

The models are made the same way as the thugs (spec 0005): a ChatGPT turnaround sheet
(`tools/blender/images/pedestrians/<name>_sheet.png`), then `crop_sheet.py`, a Hunyuan3D-2mv shape
(`../hunyuan3d/gen_thugs.py`), Hunyuan3D-2.1 paint (`../hunyuan3d21/paint_thugs.py --light`), and `thug_painted.py`.
Then `pedestrian_rigged.py` rigs each one for its role. Run `pnpm model:pedestrians` to build
`public/models/ped_<name>_<role>.glb`.

| Name | Look | Role |
|---|---|---|
| commuter | tan trench coat, fedora | umbrella, walker |
| secretary | bottle-green coat, small felt hat | umbrella |
| gent | herringbone overcoat, homburg, spectacles | umbrella, walker |
| cabbie | flat cap, leather jacket | smoker, by the Last Call |
| singer | fur collar, satin gown | smoker, at the jazz club's side door |
| vagrant | old army greatcoat, grey beard | sitter, in the diner's doorway |

## Rigs (`tools/blender/pedestrian_rigged.py`)

The skeleton, measuring and skinning are the thugs'. The rest pose is arms down, and the mesh is cut to 14k faces.

- **umbrella:** an open umbrella in the right hand (8 panels).
- **smoker:** a cigarette in the right hand, with a glowing tip; the left hand in the pocket. An 8 s `smoke` loop:
  the hand comes up for a drag, the head tips back, the tip glows brighter, the hand comes down.
- **sitter:** `sit` (back to the wall, knees up, hands on knees; now and then he holds a hand out) and `cower`
  (hands over his head).
- Walkers and smokers have `walk` and `run`; free arms swing.

## On the street (`map/pedestrians.ts`)

- **Walkers:** up to seven, most with umbrellas. They walk each sidewalk from the avenue corner to the side street,
  and down it into the fog. The north ones cross Delancey at the side street's mouth, and the cars stop for them.
  They come and go at the route ends, out of Thomas's sight.
  - They step around props, lamps, Thomas, the lookouts and each other.
  - If the way stays blocked for 3 s, they turn back.
- **Gunfire:** a loud shot, or a fight with the Eye's men, scatters everyone.
  - Walkers and smokers run away from Thomas and off the street.
  - The man in the doorway covers his head.
  - After 35 s of quiet, people come back. A smoker returns to their spot only while Thomas is more than 25 m away.
- **The man in the doorway:** "TALK TO THE MAN IN THE DOORWAY" (spec 0017's talk).
  - He has seen Hart: headed for the river three nights ago.
  - For a dollar, he says a truck brings the Eye's men up from the docks every night.
  - With Charisma 2, he tells what he saw at noon: the same faces as the night, who don't know him.
- **Umbrellas:** each one is a colour of its own (charcoal, oxblood, navy, bottle green or tan), so they read against
  the dark street.
- **Smoke:** after each drag, a smoker breathes out a puff that drifts up and fades.
- **Story mode only;** nobody is drawn indoors.

## Keeping it smooth

- Lighter meshes: 14k faces, against the thugs' 40k; 1024 KTX2 textures, Draco geometry.
- Culling and detail:
  - Nobody is drawn or animated outside the camera's view, or beyond 75 m (the fog hides them).
  - Beyond 32 m they animate at about 10 fps.
  - Only those within 22 m cast shadows.
- Clones share their geometry, textures and materials. Only each cigarette's tip (so it glows on its own drag) and
  each umbrella's cloth (its colour) has its own material.
- Measured in the browser pane on the RTX 5070 Ti laptop: 60 fps (the display's cap) with ten pedestrians out, the
  same as with none. Each model is about 400 KB.
- The street itself is the heavier part of a frame: about 1,600 draw calls, 1.7 million triangles and 28 lights (2 of
  them with shadows).
