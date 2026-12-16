# 0032 · The Riverside, across from the agency

Status: plan, not built (2026-12-16).

## The ask
The user has decided that the Riverside Hotel moves to the other side of Delancey Street, where it faces Pierce & Hart.
Room 309, the Eye's watch room on the 3rd floor, must look straight across the street at the agency's office windows
on the ground floor (its front office), with the binoculars and the long-lens camera. Hart's photograph of Thomas
outside his own door was taken from there, "from high up across the street" (chapter1.ts:140, thomas-lines.ts:110, :138). Today the hotel stands on the
agency's own side, about 45 m east (x -12..10 against -56..-42), so the 309 clue cannot be true.

Coordinates: metres, x runs west to east, -z is north. The north row's fronts are at z = -11, the south row's at +11.

---

## 1. Where it goes

### The swap
**The Riverside and the Pawn Shop trade places.** The pawn shop is the building opposite the agency today
(south row, x -59..-40; the agency is -56..-42 on the north row).

| Slot | Today | After |
|---|---|---|
| South, x -59..-37 | Pawn Shop -59..-40 (19 m, 6 fl), Diner -40..-20 | **Riverside Hotel -59..-37** (22 m, 9 fl), centre x -48 |
| South, x -37..-17 | Diner -40..-20, alley -20..-17 | **Diner -37..-17** (moved 3 m east, same 20 m model). The alley -20..-17 is removed |
| North, x -12..13 | Hotel -12..10, alley 10..13 | **Pawn Shop -12..7** (19 m model), **alley 7..13** (6 m) |

Why this layout:
- **Hotel door opposite the agency door.** The hotel's revolving door is at its centre: x -48, against the agency door
  at x -49. Thomas comes out of the agency and the red marquee is right in front of him.
- **The widths need one small fix.** The hotel is 3 m wider than the pawn shop. The three metres come from the diner,
  which moves 3 m east into the narrow alley -20..-17. That alley holds no content: no door, prop, ped spot or test.
  The diner keeps its model, so nothing is re-exported. Option B, if the user wants that alley kept, is to re-export the
  diner at 17 m (`tools/blender/stores.py:33`, width=17) and leave its x where it is.
- **The pawn shop fits the hotel's old slot without changes.** It sits against the Tenement (-12..7). The 3 m left over
  joins the alley east of it (7..13). The pawn shop's blind east wall (the diner used to stand against it) now faces
  the alley, and its windowed west wall is hidden behind the Tenement.
- **Floors.** The hotel keeps its 9 floors and is still the tallest building (layout.spec.ts:46). The pawn shop has 6
  floors, against the Tenement's 7, so the Tenement's 7th floor now shows above it on the east side. Its windows are
  modelled, so this is fine. Collision boxes come from the slots (`buildingBox`), so they follow automatically.
- **Side walls after the 180° turn.** South-row models are rotated by π (arena.ts:355-356), so the hotel model's local
  east becomes world west. The hotel's windowed east wall ("faces an alley", hotel.py:4-5) then faces the alley
  -62..-59, which is right. Its HOTEL blade sign (local east corner) ends up over that alley and is visible from the
  player's start at x -65. The local west wall has no windows on floors 1–6 (hotel.py:171-172, where the Tenement
  stood). It now faces the 3-storey diner, so floors 3–6 show as a blank party wall. That is normal for a city block,
  but better is to re-export with only floors 1–2 skipped (see §2.A).

### Where 309 lands
The 3rd-floor interior (`hotel-floor.ts`) stays as built. Its street-side rooms (odd numbers, local +z) still face the
street. Because the building is turned, interior east is now world west. The 309 window is the hotel's corner bay,
`world x = -48 - 8.75 = -56.75`. 305's window is bay +1.75, `x ≈ -49.75`, right over the marquee, opposite the agency
door.

The agency's office is its ground-floor front office (2026-12-16: the room was re-laid to its facade, map/office.ts).
Its two shop windows are 4.1 m wide, sill 0.9, head 3.4, at x -55.1..-51.0 and -47.0..-42.9, the street door between
them at -49 (pierce_hart.py, centre -49). From 309:
- **The agency's west shop window (centre -53.05, 2.1 m up):** 3.7 m east over the 22 m street, about 9.5° off square
  and 17° down. That reads as "straight across"; the binoculars and the camera aim there.
- **The agency door (-49, the photograph):** about 20° east and 19° down. A natural long-lens angle from high up.

Exact alignment is not possible with this interior. 309 is the end room on a 24 m floor, so it has to be the corner
bay. The only centres that put the corner bay dead on an agency bay are x -45 (diner cut to 14 m) and x -53 (Sal's and
the alley lose 5 m). Both disturb far more for a 3 m gain (see Q1).

---

## 2. Everything that moves (file:line)

### A. Street and models
| # | What | Where | Change |
|---|---|---|---|
| 1 | Pawn shop into the north row | `map/layout.ts:215-216` | `bld(-12, 7, 6, 'darkBrick', ['THE PAWN SHOP', '#9dff7a'], { tower: true, model: 'pawnshop' })`, `alley(7, 13)` |
| 2 | Hotel into the south row; diner moves | `map/layout.ts:229-231` | `bld(-59, -37, 9, 'stone', ['RIVERSIDE HOTEL', '#ff5a4f'], { tower: true, model: 'hotel' })`, `bld(-37, -17, 3, 'stone', ['DINER', …], { model: 'diner' })`, delete `alley(-20, -17)` |
| 3 | Fences, colliders, facade placement | `layout.ts:318-321`, `:464-480`, `arena.ts:335-358` | Automatic (derived from the slots and the side). Nothing to edit |
| 4 | Subway comment "in front of the hotel" | `layout.ts:53` | "in front of the pawn shop" |
| 5 | News stand: it would stand in the pawn shop's doorway (-2.5) | `layout.ts:381`, `story-dressing.ts:16` | Move both to x 8.5 (the alley mouth 7..13), z -10.2 |
| 6 | Doors | `story-dressing.ts:12-13` | `hotelDoor: { x: -48, z: 10.4 }`, `pawnDoor: { x: -2.5, z: -10.4 }` |
| 7 | The diner's doorway (vagrant, his signs, both dogs) | `story-dressing.ts:20`, `pedestrians.ts:63`, `chapter1.ts:128` (fallback) | x -33.5 becomes -30.5. Dogs, bowls and signs key off `vagrantDoor` (street-dogs.ts:195-220; story-dressing.ts:211), so they follow |
| 8 | Hotel model | `tools/blender/hotel.py:3-5, 171-172` + new | Docstring (diner on its local-west side, the alley on its local-east side). Side-window skip: floors 1–2 only. **Add a front fire escape** at local x +5.25 (world -53.25) from the 3rd floor down with a drop ladder. Its 3 m width (3.75..6.75) stays clear of the marquee (±3.5). Today the hotel has none, and 305's exit just places Thomas on the sidewalk. Then `pnpm model hotel` |
| 9 | Pawn shop model (optional) | `tools/blender/pawnshop.py:4-5, 132` | Docstring. Its front fire escape (local -5.7) now lands at world -8.2, 5 m from the Tenement's climbable ladder (fire-ladder.ts:14, x -13.6) and over the subway stairs. Mirror it to +5.7 (world 3.2) so players don't try the wrong ladder |

### B. Rooms: entry and exit spots
| # | What | Where | Change |
|---|---|---|---|
| 10 | Lobby out to the street | `map/rooms/index.ts:46` | `{ x: hotelDoor.x, z: hotelDoor.z - 1.3, yaw: 0 }` (south row: step north, look north, as the bar does at :40) |
| 11 | 305 fire escape to the street | `map/rooms/index.ts:19-20, 47` | `HOTEL_FIRE_ESCAPE = { x: -53.25, z: 9.6 }`, out `yaw: 0` (facing the agency). 5 m west of the door prompt, 7 m east of the alley door, 2.3 m from the mailbox (-52, 7.7) |
| 12 | Interior spots and origins | `hotel.ts:28, 53-58`, `hotel-floor.ts:28-84` | No change: the interiors are off-map (z -470, -540) and keep their local layout. Add one comment line: "interior east = world west (the building faces north)" |

### C. What the windows show
| # | What | Where | Change |
|---|---|---|---|
| 13 | **305/309 windows: the real view across** | `hotel-floor.ts:351` | Today `road: 7`, a generic "back street". Use the default road (14; 4 + 14 + 4 = 22 m, the real front-to-front distance). Add a `faces` option to `buildStreetView` (`street-view.ts:23`, the painted row at :104-151) so this view paints **Pierce & Hart** across: 5-storey stone, the two lit shop windows with half-down blinds and gold lettering, the amber DETECTIVES blade. Put the gunsmith alley and Morelli's on the left and the vacant lot with the wanted poster on the right. Seen from 309 (x -56.75), the agency starts just right of straight ahead |
| 14 | 309 camera and binoculars aim | `hotel-floor.ts:867-878` | `cam.rotation.y = 0.08` already turns it slightly. Check that the sign turns it **east** (to the viewer's right) about 8°, and turn the binoculars the same way |
| 15 | **Corridor end window: the alley** | `hotel-floor.ts:349-350` | Today it shows a "side street" (`road: 9`). It now looks west over the 3 m alley -62..-59. Show Sal's brick side wall 3 m away and the alley floor 8.4 m below. Delancey is to the right: the fence, the steel alley door with the red eye (story-dressing.ts:180-201), a light under the back room's door. That needs a small new `buildAlleyView`, about 40 lines (see Q3) |
| 16 | Lobby windows | `hotel.ts:296` | The comment "the river street" changes to "Delancey and the agency across". Optional: the same `faces` painting, since the clerk says Hart sat "in the armchair by the window" for four nights (chapter1.ts:1233). From there he could see his own office |
| 17 | Office windows (optional, recommended) | `office.ts:117-120` | Today they use the generic `nightTexture`. A painted Riverside across instead: the red marquee, and 309's corner window dark with one glint of glass. A plant the player sees in beat 2 that pays off in beat 7 |

### D. People, guards and story spots
| # | What | Where | Change |
|---|---|---|---|
| 18 | Hotel lookout to the south row | `story/chapter1.ts:469-483` | `x: -42, z: 8.8, facing: 0`, patrol `{ -46, 8.6 } ↔ { -38, 8.6 }`. That is the pawn lookout's old beat, kept 2 m off the door prompt (radius 1.9) and stopping at the diner |
| 19 | Pawn lookout to the north row | `chapter1.ts:498-511` | `x: 2.5, z: -8.8, facing: Math.PI`, patrol `{ 0.5, -9 } ↔ { 6, -9 }`. That is the hotel lookout's old beat, east of the pawn door |
| 20 | Agency and alley lookouts | `chapter1.ts:453-497` | No change. (The alley lookout's "Bar's next door, Pierce." (:491) was already wrong. "Hotel's next door, Pierce." is optional and costs one line of VO) |
| 21 | Street interactables | `chapter1.ts:885, 893` | No change: they read `STORY_SPOTS` |
| 22 | Position triggers | `chapter1.ts:676-713` | None use the hotel's street position (in305 uses interior coordinates, the others use YARD_X and END). No change |
| 23 | Indoor people (lobby staff, maid) | `pedestrians.ts:36-41`, `hotel.ts`, `hotel-floor.ts:87` | No change (indoors) |
| 24 | Walkers, traffic, parking | `pedestrians.ts:59-100`, `traffic.ts:133-136` | No change. Routes use the sidewalks and `collisionBoxes()`. Parking is at x -84/-71 |
| 25 | Minimap and objective markers | none | The game has none. Objectives are text, and guard `?`/`!` sprites follow the guards |

### E. Text, tests and specs
| # | What | Where | Change |
|---|---|---|---|
| 26 | Hart's map clue | `chapter1.ts:152`, `thomas-lines.ts:77` | "THE RIVERSIDE, UP THE STREET" becomes "**ACROSS THE STREET**" (1 Thomas VO) |
| 27 | Barman | `chapter1.ts:1592` | "the girl from the hotel up the street" becomes "**the hotel across from your office**" (re-voice if voiced) |
| 28 | Already right after the move | `chapter1.ts:140, 273`, `thomas-lines.ts:110, 138`, bellhop :1230 ("over the street") | No change. The move is what makes them true |
| 29 | Comment | `map/rooms/bar.ts:11` | "next to the pawn shop" (already wrong): "next to the jazz club" |
| 30 | Test | `map/layout.spec.ts:36-43` | The row order changes: PAWN SHOP before RIVERSIDE HOTEL in the expected list |
| 31 | Specs | `0004-delancey-street.md:30` (row lists), `0026-riverside-hotel.md:33-35, 60` (corridor window over the alley, the windows across to the agency), `0027-room-309-stealth.md:9` ("east end" is the interior's east, the hotel's west corner over the alley), `0031-starting-mission.md:65` (south row list), `:88` (#9, where the fire escape now lands) | Text |

**Size of the change.** About 12 code files, mostly constants: about 60 changed lines plus about 120 new ones (the
`faces` painting and the alley view), one model re-export (hotel, optionally the pawn shop), one test, 2 text lines
(1–2 VO) and 5 spec edits. About a day of work, with no interior relayout.

---

## 3. Gameplay effects

### Routes (run at about 6 m/s)
| Leg | Today | After |
|---|---|---|
| Agency → hotel door | 48 m, same side | **21 m, straight across** |
| Agency → Last Call → agency (beats 2–4) | 67 m each way | unchanged |
| Hotel (305 fire escape) → alley door | about 70 m, back across and west | **about 7 m** |
| Last Call → hotel | about 26 m | about 62 m (only if the player skips the office) |
| Yard → hotel (sandbox order: yard first) | about 81 m | about 128 m |

The main path (start, agency, bar, agency, hotel, alley) shrinks from about 268 m to about 178 m of street. Beats 1,
2, 4, 5–8 and 9 now all happen within 15 m of the agency door. The west end becomes the mission's hub: agency, hotel
and back room around one crossing, all watched. **Pacing:** the bar trip is now the only long walk before the tunnel
takes the player under the street to the yard. The middle stretch (Tenement, subway, pawn shop) is seen only on that
trip. The calm "walk past the lookouts" in beat 8 ("they're letting him through") turns into a moment instead of a
stroll. Thomas lands from the fire escape facing the agency, with the hotel lookout, the agency lookout and the alley
lookout all in view and all just watching. Stage it on purpose: the `hotelWindow` thought plays as he lands.

### Sightlines
- **The Eye's men:** the hotel lookout inherits the pawn lookout's exact beat, so the street's guard layout is the same
  as today: three lookouts within about 20 m of the agency, one in the middle. The agency door is now covered from
  both sidewalks, which fits "the Eye is on the street, and it knows him".
- **309** overlooks the agency's office window, its door and the whole west crossing. **305** is opposite the agency
  door: Vale's window looked at P&H too, a free story echo.
- **Breaking the peace at the alley door (beat 9):** the hotel lookout now stands 15–23 m away, where the pawn lookout
  stood. Same witnesses, same difficulty. Noise and witness checks use world positions (guards.ts:260-290). The hotel
  floors are off-map at z -540, so nothing upstairs is heard on the street, before or after.

### What doesn't change
- **The 3rd-floor stealth (spec 0027):** interior-only.
- **The ambush and the black car:** in the yard, x 97, keyed to YARD_X and END.
- **The tunnel, the river gate and the slip.**

### The pawn shop's own content
`pawn` KNOCK sight, its lookout and its lines ("Nothing down there but the river." still works) all move with
`pawnDoor` and spec #19. The news stand must leave its doorway (#5). The Herald ("TAKE A PAPER") keeps working at x 8.5.

### A bonus to decide (Q3)
309's corner and the corridor window are right above the alley door. The field phone's wire, "out of the window and
down to the street" (chapter1.ts:279), can run round the corner into the alley to the back room. That makes "1 · ROOM"
something you can see.

---

## 4. Open questions for the user

1. **Is 309 "straight across" enough at about 8° off?** 309 is the hotel's corner bay (x -56.75), opposite the
   agency's west office window (-53.8). *Recommended: yes.* Making it exact means re-mapping the 3rd floor so 309 is a
   middle room (corridor and 305 layout redone), or moving the hotel to x -45 and cutting the diner to 14 m.
2. **The diner: move 3 m east (closing the alley -20..-17, no model work), or re-export it at 17 m and keep the alley?**
   *Recommended: move it.*
3. **Should the corridor's end window show the Eye's back room below (the alley door, a light, the phone wire running
   down to it)?** That gives "1 · ROOM" away the moment he leaves 309. The alternative is a plain wet alley, with the
   back room left for the street to reveal. *Recommended: the wire only, no light.* It is a clue you notice, not a
   signpost.
