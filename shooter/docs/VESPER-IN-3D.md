# VESPER in 3D: how the 2D game could be made here

Analysis written 2026-12-12. Sources:
- the Godot project in `Documents/game 2`: README, `docs/STORYLINE.md` (the canon) and `docs/LEVELS.md`;
- this project as it stands after specs 0001–0010.

## 1. Where the two games stand

| | VESPER (2D, Godot 4.7) | Arena Ops (3D, Angular + three.js) |
|---|---|---|
| Kind of game | Story-driven noir side-scroller: investigation, stealth, some combat, RPG layer | Wave-survival third-person shooter |
| Story | Five acts and 24 maps, with a full canon. Act I and part of Act II are built (9 maps). | None yet: just the title, the intro shot and waves |
| Thomas | 2D sprite, painted portraits | Rigged 3D model with walk, run, crouch, dive, pistol and long-gun holds |
| Enemies | Thugs, tommy gunners and knife men. AI has awareness, view cones, cover, search, alarms, lookouts, warnings and suppression. | Four painted 3D thugs with simple chase-and-shoot AI |
| Guns | .38, silenced .38, trench gun, Thompson, grenades, fists | Pistol, silenced pistol, shotgun, Thompson (same set, same sounds) |
| Delancey Street | Painted 2D street, rooms behind doors, the yard, the river end | 3D street with the same shops (Morelli & Sons, Sal's, Pierce & Hart, the Riverside, the pawn shop, the Last Call), the el train, cars and rain |
| Systems | Clues and case board, dialogue with Charisma, loot menu, shops, XP and attributes, save, taxis, cutscenes, voices | HUD, physics props, wave spawner |

**The two games already share a lot:** the city, the hero, the guns, the sounds and the mood. What the 3D game lacks is everything that makes VESPER a *story* game, not graphics.

## 2. What carries over almost unchanged

- **Story and level plan.** `STORYLINE.md` and `LEVELS.md` stay the canon. Section 10's rules all still hold in 3D.
- **Clue pictures.** The 1536×1024 painted clues are shown full screen over the paused game. That works the same in 3D, with no new art.
- **UI art.** The case board, character sheet (the case file), title menu and the intro panels with Thomas's narration are all 2D paintings shown as screens. They can be used directly as Angular overlays.
- **Audio.** All of it carries over:
  - guns, footsteps, rain, train and alarm;
  - the voiced guard lines (Chatterbox) and the map ambience beds (EzAudio);
  - the jukebox songs.
- **Game data.** `case_file.gd` (clues and which ones connect), the weapon `.tres` files, the lookout lines and the level stats can become TypeScript data files.
- **Design rules from the user**, which a 3D design must keep:
  - not every map is a gunfight;
  - innocents can't be shot;
  - clues are found in the world, never as floating pickups;
  - one warning on private ground;
  - several endings, with Charisma opening some lines;
  - the player only ever plays Thomas.

## 3. What has to be rebuilt for 3D

| 2D mechanic | 3D equivalent | Effort |
|---|---|---|
| View cone on a line, darkness probe | 3D view cone (angle plus range) with raycast line of sight against `arena.colliders`. Darkness = sum of lamp contributions at Thomas's position (the lamps are real point lights here already). | Medium |
| Crouch behind a crate, peek to fire | Cover snap: press against a box, crouch, aim to pop up. Cover = the prop collision boxes we already have. | Medium–high |
| Awareness, search, alarm, lookouts, warning, suppression, grenades | Port `enemy.gd` (about 2,000 lines) to an `EnemyBrain` state machine. The logic transfers well; only the geometry checks change. | High, the single biggest code job |
| Takedowns (paired animations) | New paired clips for Thomas and a thug in Blender (neck break, wall slam), played with both rigs aligned. | High (animation) |
| Ladders, roof routes, drop-through platforms | 3D climb volumes and walkable roofs. Rapier character controller already handles stepping up and standing on cover. | Medium |
| Rooms behind doors (stored past the street's end) | Interior scenes loaded on entering a door, with a fade, so only one is in memory at a time. | Medium |
| Parallax backdrop | Not needed: real distance, fog and the el train. | — |
| Painted facades | Blender building models (done for Delancey Street). Other maps need new ones. | High per map (content) |
| 2D NPCs (pedestrians, dock workers, bar patrons, police) | Crowd NPCs with the humanoid rig and simple paths, with no hitbox for bullets (canon rule 15). | Medium |

## 4. Systems this project needs, in build order

1. **Chapters instead of waves.** Add:
   - a `Level` definition (map, spawns, triggers, scripted events, exits);
   - a chapter state machine;
   - save and continue.

   Keep the wave mode as an "Arena" extra on the title menu.
2. **Interaction.** An [E] prompt on examinable things, plus:
   - the clue viewer and case board (reusing the paintings);
   - search-body loot;
   - the typewriter dialogue box.
3. **Stealth AI.** Port VESPER's enemy brain:
   - awareness states, view cones and darkness;
   - lookouts on public ground and the one warning on private ground;
   - search, alarm and reinforcement doors.
4. **Stealth player tools.** Crouch-walk, cover, the whistle, shooting out lamps (the lamps are already real lights), and the silenced pistol's quiet kills. Takedowns come after the paired animations exist.
5. **RPG layer.** XP, levels, the attributes (Vitality, Marksmanship, Reflexes, Luck, Charisma), cash, medkits, the gunsmith and Sal's cart, and the character sheet.
6. **Story presentation.**
   - Cutscenes: the intro panels as they are, plus in-engine camera shots like our opening shot.
   - Thomas's inner monologue as subtitles with voice.
   - The dawn tone as a scripted event.
7. **Ambient life.** Pedestrians with umbrellas who run from gunfire, moving traffic using the car models, the stray dog.

## 5. Maps: the real cost

24 maps is a lot of 3D content for one person and a slow PC. Ways to keep it down:
- **Reuse heavily, as the level plan already suggests:**
  - Delancey Street is maps 1 and 11 (night and day);
  - the apartment is maps 4, 9, 10, 14, 17 and 23;
  - Site One's corridors can be a modular kit.
- **One map loaded at a time**, Draco and KTX2 compressed as now. Interiors are small separate scenes.
- **Blender scripts and the Hunyuan paint pipeline** for characters (Thomas, Hart, Eleanor, the Enforcer, Cellar Guard, Wardens, sextons, Iris). Buildings follow the existing `tools/blender` approach.

## 6. Conflicts to settle first

- **Era.** The canon is an alternate **late 1970s**. Today the 3D street has:
  - **90s cars** (spec 0010, the user's latest request);
  - 1940s touches: the Thompson, gas-style lamps, older sedans before 0010.

  For VESPER the cars should be **late-70s** models. That means rebuilding the profiles in `cars.py`, a half-day job. Alternatively, the user may want to move the canon era.
- **Waves vs canon.** Endless waves of thugs on a public street break rule 14 (fights where the story puts them) and Delancey Street's "no shooting in public without a reason". The street map needs the yard and the river-end ambush instead, and waves become a separate mode.
- **Camera.** VESPER aims at a point on a plane. 3D over-the-shoulder aim is fine. Stealth play usually wants a wider, higher camera when not aiming, which is a small camera change.

## 7. Recommended plan: a vertical slice first

Build **Act I, Chapter 1 "Rain on Delancey Street"** completely in 3D before anything else. It exercises almost every system:

| Milestone | Contents | Rough size |
|---|---|---|
| M1 Chapter frame | Level/chapter structure, triggers, save, Arena moved to a menu option | 1–2 sessions |
| M2 Investigate | [E] interaction, clue viewer, case board, Pierce & Hart's office interior, Hart's map and answering machine | 2–3 sessions |
| M3 Stealth AI | Enemy brain port: lookouts, the yard warning, view cones, darkness, search, alarm | 3–4 sessions |
| M4 Yard and ambush | Delancey Freight yard (gates, catwalk, warehouse door), the black car ambush, loot, matchbook and manifest clues | 2–3 sessions |
| M5 Presentation | Intro panels with narration, monologue subtitles, voiced lookout lines, chapter results screen | 1–2 sessions |
| M6 Player tools | Cover and peek, whistle, shoot-out lamps, takedowns (with new paired animations) | 3–4 sessions |

After the slice:
- the Riverside (room 305) and Dock Seven, which reuse the systems with new maps;
- then the apartment, the one small map that carries the whole game.
