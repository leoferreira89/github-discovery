# Spec 0004 — Delancey Street (first map)

- **Status:** Implemented (first pass)
- **Related:** [Spec 0003](0003-noir-city-map.md) (replaces its intersection layout; keeps its rain, lamps, props and textures)
- **Source:** the user's top-view concept of Delancey Street (river, elevated railway, one straight street, two rows of shops).

## 1. Goal

Replace the intersection with **one straight street** that takes about 30 s to walk end to end, lined on both sides with
buildings and alleys, and prove the art pipeline with **one detailed building modelled in Blender** (Morelli & Sons,
Gunsmith). Every other building stays procedural for now.

## 2. Layout (origin at the street centre, x = west→east, −z = north)

```
 z ≈ −46   river (dark water)
 z ≈ −36   elevated railway on stone piers, deck at y = 10, moving train
 z = −11…−25  north row: buildings + 3 m alleys + vacant lot
 z = −11   north building fronts
 z = −7…−11  north sidewalk
 z = −7…+7  Delancey Street, 2 lanes, parked cars at the curbs
 z = +7…+11  south sidewalk
 z = +11…+25  south row
 x = ±90   barricades close both ends
```

- Length 180 m (walk speed 6 m/s → 30 s).
- Heights up to 9 floors; **The Riverside Hotel** is the tallest (9).
- Named shops are split between both rows: north has Morelli & Sons, Pierce & Hart Investigations, The Tenement,
  The Pawn Shop; south has The Riverside Hotel (across from the agency, spec 0032), The Last Call, Sal's Hot Dogs
  and filler shops.
- Alleys and the vacant lot are **closed** to the player by fences at the building line.
- Only road and sidewalks are playable.

## 3. Requirements

| ID | Requirement |
|---|---|
| D-1 | Street is 180 m long, road 14 m wide, sidewalks 4 m. |
| D-2 | Both rows are solid collision; alleys and the lot are blocked by fences at the front line. |
| D-3 | Both ends are closed by a barricade line the player cannot jump over. |
| D-4 | Enemies spawn behind the end barricades' inner side (at the street ends). |
| D-5 | An elevated railway runs behind the north row with a train that loops continuously. |
| D-6 | Morelli & Sons is a Blender-made glTF (`public/models/gunsmith.glb`) loaded at runtime; its collision box comes from the layout. |
| D-7 | The Blender source script lives in `tools/blender/` so the model can be rebuilt. |
| D-8 | **Baked low-poly pipeline.** The script builds a detailed high-poly building, then bakes its flush facade detail (colour × AO, normals, roughness, glow, rain stains) onto one plane per wall. Only parts that shape the silhouette stay 3D (cornice, awning, entry recess, blade sign, fire escape, roof). `--hi` exports the unbaked reference instead. Game build: `pnpm model:gunsmith` (needs Blender + KTX-Software) re-bakes, converts textures to KTX2 (GPU-compressed) and geometry to Draco; meshes are merged per material. |
| D-9 | **Fake interiors.** Windows are flat quads on any wall, tagged `interior` in glTF extras (`brightness`, `depth`, `w`/`h`, `rect` = part of the room image, optional `curtain`/`silhouette` or `blinds`) and textured with a one-point-perspective room image (generated with ChatGPT, stored in `tools/blender/images/`; upper floors use low-angle images so the player sees ceilings, never floors). `map/interiors.ts` shows the room on a plane behind the glass with parallax, curtains or venetian blinds; windows sharing an image merge into one draw call. |
| D-10 | **Every building named on the street map is a Blender model**, built with the shared kit `tools/blender/kit.py` (one script per building): Morelli & Sons (gunsmith), Pierce & Hart Investigations (stone offices, gold-leaf lettering and blinds on the agency floor), The Tenement (stoop, barred windows, two fire escapes, painted ad on the lot-line wall), The Riverside Hotel (tallest, red canvas marquee, revolving door, vertical red neon HOTEL), The Pawn Shop (barred windows, green neon PAWN/LOANS, three gold balls), The Last Call (glass blocks, porthole door, red neon name + cocktail glass). Each build runs a texture check (every surface textured or deliberately flat, room images present, bakes not blank). `pnpm models` rebuilds all; `pnpm model <name>` one. |
| D-11 | **The other shop buildings are closed for the night**, all from `tools/blender/stores.py` (one entry per building, sizes from `layout.ts`): corrugated steel roll-down shutters down and padlocked under their roll boxes, painted fascia signs, unlit neon and bulbs (drugstore and Sal's blade signs, the jazz club's vertical sign, the Odeon's marquee "CLOSED FOR RENOVATION"), a barber pole, rolled-up café awnings, the clinic's red-cross box, the taxi garage. The apartments above are lived in (fake-interior windows, curtains), each street door lit. `pnpm models:stores` rebuilds them. The two end blocks past the barricades stay procedural. |

## 4. Acceptance

- [x] Street layout with both rows, alleys, lot, barricades (D-1–D-3)
- [x] Spawns at the ends (D-4)
- [x] Railway + moving train (D-5)
- [x] Gunsmith glTF loads and sits on the north row (D-6, D-7)
- [x] Gunsmith rebuilt as baked low-poly with fake-interior windows (D-8, D-9)
- [x] The five other named buildings built with the kit, texture check clean (D-10)
- [x] The 12 other shop buildings built closed with shutters down, texture check clean (D-11)
- [x] `pnpm lint`, `pnpm test --watch=false`, `pnpm build` pass
