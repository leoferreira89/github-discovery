# 0025 · Shootable lamps, and three rooms off Delancey Street

Status: built 2026-12-13.

## The ask
"Make the shooting lamps possible, so he can stay in the dark and make it more difficult for enemies to see. Make the
bar, the Eye's back room and the flat. Don't put everything on one side of the wall; think of each space on its own."

## Shootable lamps (`map/lights.ts`)
- Every street lamp and every room's bare bulb is a `ShootableLight` with an invisible hitbox. A bullet breaks it:
  the light goes to 0 (it stays in the scene, so no shader recompile), the glass goes dark, its light pool goes,
  sparks and glass fall, and guards within 12 m hear it.
- `LightSet.litAt(x, z)` replaces the guards' fixed lamp list. In the dark a guard sees Thomas at 18 m instead of 45 m
  when alert (×0.6 crouching), and hits him 45% less. A muzzle flash still lights him for 0.4 s.
- HUD: "IN SHADOW" on the street when no working lamp reaches him. First lamp out: Thomas's `lightOut` line.
- Restart puts every lamp back.

## The rooms (`map/rooms/`)
All built with `RoomKit` (`room-kit.ts`): a shell with openings, doors, windows with the night behind rain glass,
pieces, collision, and lights only on while he is inside. Each stands far off the street at its own origin; Thomas
is teleported in and out (`ROOM_DOORS` in `rooms/index.ts`), and the room sets its own sky light and sound
(`ROOM_SOUND`).

- **The Last Call** (`bar.ts`, origin 15, -240). Door and windows on the street side, the counter along the east with
  the back bar and mirror behind it, high-backed booths down the west wall, a column with a drink ledge in the middle,
  two round tables and a card table under a green shade, the jukebox angled out of the south-west corner, the pay
  phone and darts on the back wall. Regulars from the street's figures: the barman, a man at the bar, a cabbie
  smoking at the column, two card players and the singer alone in a booth (new `sit_chair` clip in
  `pedestrian_rigged.py`). A peaceful place: the gun is holstered on the way in, and he won't draw or punch.
  Interactions: the barman (a conversation: Hart's last night, the girl from the Riverside), the $5 jukebox (the five
  songs), Hart's stool, the pay phone, the card table, the restrooms.
- **The Eye's back room** (`backroom.ts`, origin -60, -280). Through the alley door once he has listened at it (and the
  alley lookout is gone). A rack of shelving screens the door, so he comes in behind cover. Three crate stacks with an
  aisle between them, the open tin-lined crate with frost and cold mist, the card table out west under its own bulb,
  the desk and cork board on the back wall, workbench and fuse box on the front wall, the chained shutter on the east,
  the stove and cot in the far corner. Two men (`role: 'room'`: they see him, they shoot, no warning): one at the
  card table, one walking the aisle. Three bulbs to shoot out. Clue: the cork board (Dock Seven, "midnight"). Also the
  crate, the ledger, the shutter, $40 on the card table. (Since spec 0041 the old room is the storeroom of four spaces,
  21 × 15 m: the counting room, the tin shop and the loading bay; five men.)
- **The Last Call's street windows** (2026-12-13, the user's ask): two big plate-glass windows, one each side of the
  door, and outside them a cheap slice of Delancey Street (`street-view.ts`): the sidewalk under the bar's own pink
  neon, the curb, the wet road with light streaked on it and a car going by every few seconds, a parked sedan, a lamp
  each side, and the row of shops and lit windows across the street with a fire escape, all in falling rain. It is
  lit by its own glow (basic materials), not by the scene, so it costs almost nothing.
- **The tunnel** (`tunnel.ts`, origin 40, -400; the user's ask: a secret passage from the back room to the end of the
  street, that the thugs use). A rum-runners' tunnel from 1924 that the Eye found and laid a track in. It is how
  the tin-lined crates leave Delancey without crossing the street in front of the police or the street's eyes: packed
  at the open crate in the back room, run along the hoist's rail, lowered through a trapdoor, pushed on a trolley
  under the street, and winched up through an iron hatch in the Eye's yard by the river gate, where the trucks for
  Dock Seven load. In the back room, the hoist rail ends over bare floor: the first [E] there explains it, the second
  goes down. In the tunnel: brick piers out of both walls every 6.5 m (the only cover), a drain with dripping water,
  the track, the trolley with two cold crates, rum barrels and "1924", a cave-in propped with timber, a field
  telephone chalked "1 · ROOM, 2 · YARD", tally marks with "D7 →", crates waiting under the far ladder. Five bulbs on
  a cable, all shootable. Two men (role 'room'): one at the telephone, one with a Thompson walking the track. Up the
  far ladder he comes out in the yard (a trespasser there, as through the gate). The hatch in the yard is bolted from
  below until he has come up through it; then it goes down both ways.
- **The flat** (`flat.ts`, origin -15, -320). In by the fire-escape window (the ladder outside the Tenement). The
  kitchen along the west wall (stove with a warm kettle and steam, sink, icebox), the table by the window with
  tonight's paper, the sitting end with the armchair turned to the radio and a lamp left on; the front door in the
  back wall, chained from inside. Through the partition, the bedroom: the bed against the outside wall, the
  dresser against the partition, the wardrobe in the corner with half its hangers bare and the suitcase still on top.
  Interactions: kettle, paper, radio, front door, wardrobe, dresser ($12).

## The jukebox
The Last Call's five songs (STORYLINE's: "Eleven Forty-Seven", "Delancey Street Shuffle", "Last Train to Eastfield",
"Neon and Rain", "One More Before the Tone") are made on this machine by `tools/audio/gen_jukebox.py` with ACE-Step
1.5, the local music model the menu theme came from, at the menu's settings (50-step SFT model, shift 3, guidance 7,
instrumental), from VESPER's descriptions: worn 1930s jazz and blues records. Two takes each go to
`tools/audio/takes/jukebox/` (ignored by git, for listening); take 1 is in as `public/audio/music/juke_<song>.ogg`, and
`--use song=2` swaps a take in.

[E] at the jukebox (with $5) opens its song list; a pick costs $5 and plays the song through. While it plays the
machine's tubes run through their colours, its light pulses and the record turns, and the bar's talk drops under the
music. The song is louder near the machine; out on the street it comes through the wall, low and muffled (a 650 Hz
low-pass), near the door, and is gone down the street. A new pick cuts the song before; restarting the chapter stops it.

## Voices
New THOMAS / THOMAS_READS lines voiced with `tools/audio/gen_thomas.py`; the barman with `gen_street.py` (voice
"barman").

## Not done
- The back room's card-table guard stands rather than sits.
