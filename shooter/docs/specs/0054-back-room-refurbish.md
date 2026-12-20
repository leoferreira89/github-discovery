# 0054 — Refurbishing the Eye's back room (built 2026-12-19, see the end)

2026-12-19, the user: "Create a plan to refurbish the entire maps of the eyes room."

The room (spec 0053) is all boxes and cylinders built in code. This is the plan to give it proper models, the way the
office, the apartment and the Last Call were done, without changing how it plays.

## The rule that keeps it safe

**Collision, spots, patrols and the nav stay exactly as they are.** Each model replaces the *look* of a piece and is
stretched to the box it replaces (`hyProps` in `map/rooms/hy-props.ts` already works this way: a box stands in until
the model loads, and stays if it fails). So `backroom.spec.ts` keeps passing unchanged, and the stealth layout the
user has not yet play-tested is not disturbed.

## How the models get made (the two ways this project already uses)

- **Painted props** (the office's and the bar's): a ChatGPT turnaround sheet (front, side, back on grey) → Hunyuan3D
  shape → Hunyuan3D paint → `tools/blender/prop_painted.py` (cut to budget, sized, baked) → a Draco GLB of about
  200–300 KB. Best for pieces with character. About 15–20 min of GPU each, one at a time.
- **Modelled props** (the apartment's small things): written in Blender Python (`apartment_props.py`), flat materials,
  tiny files. Best for hard-edged things: a key board, a fuse box, a chute door.

## What gets a model

**Reused, no new work (7):** the card table, its chairs and the desk chair (bar: `card_table`, `pubchair`), the desk,
the filing cabinets and the telephone-era pieces (office: `desk`, `cabinet`), the icebox, the stove and the wireless
(apartment: `icebox`, `stove`, `radio`).

**New painted props (10), in the order they matter on screen:**

| # | Prop | Replaces | Size (w × d × h, m) | Used |
|---|---|---|---|---|
| 1 | Crate, "MACHINE PARTS" | every stacked box | 1.1 × 0.9 × 0.9 | ~90 copies (instanced) |
| 2 | Flatbed truck with tarp | the truck | 2.4 × 6.0 × 2.25 | 1 |
| 3 | Steel shelving rack with stock | the vestibule rack | 0.7 × 3.0 × 2.45 | 1 |
| 4 | Workbench with tool board | both benches | 3.0 × 0.8 × 1.7 | 2 |
| 5 | Steel locker | the locker | 1.0 × 0.5 × 1.95 | 1 |
| 6 | Open crate, tin-lined | both open crates | 1.2 × 0.85 × 0.8 | 2 (frost added in code) |
| 7 | Pot-belly stove | (if the apartment's cooker reads wrong) | 0.6 × 0.6 × 1.0 | 1 |
| 8 | Army cot | the cot | 1.9 × 0.75 × 0.6 | 1 |
| 9 | Chain hoist on its trolley | the hoist block | 0.3 × 0.3 × 0.9 | 1 |
| 10 | Pallet jack | the jack | 0.55 × 1.2 × 1.1 | 1 |

**New modelled props (8), small and cheap:** the fuse box with its handle, the field telephone, the key board and key,
the cash box, the coal chute door (×2), the padlock and floor plate, the big hiding crate with its lid off, the
roller shutter.

**Left in code:** walls, floor, ceiling, joists, the pipe, bulbs, sawdust, cards and cash on the table, the mist.
They are flat or tiny, and already batch into a few draw calls.

## The shell (the part that makes the room read as a place)

- Brick, concrete and the crate stencil are painted in a canvas today. Replace the brick and the concrete with real
  tiled textures (KTX2, 1024), with a normal map for the brick so the bulbs rake across it.
- Door frames: one modelled frame reused at all ten doorways instead of three pine blocks each.
- Dressing that costs nothing to collide with: cables along the joists, a few posters and a clock, stains under the
  truck, chalk marks on the floor by the hoist.

## Performance (the user's rule: as light as possible)

- The crate is the risk: ~90 of them. One `InstancedMesh`, one material, one draw call. Budget 300 triangles and a
  512 texture. Today the same crates are one merged batch, so this should cost about the same.
- Every other prop: 2–4 k triangles, one 1024 KTX2 texture, Draco. About 3–4 MB of new downloads in all, loaded only
  when he walks through the alley door (the stand-in boxes show until then).
- No new lights. No shadows from these lights (as now).
- Measure before and after: frame time standing in the warehouse's cross aisle, and draw calls.

## Order of work

1. **Wire the room to `hyProps`** with the seven reused models. No new art; proves the swap and the sizes. (Small.)
2. **The crate**, instanced. Biggest visual change for one model.
3. **The shell textures** and the door frame.
4. **The bay:** truck, hoist, pallet jack, shutter, cot, stove.
5. **The west rooms:** locker, rack, benches, open crates, and the eight small modelled props.
6. **Dressing**, then a pass in the game with the user: every prompt still highlights the right thing
   (`tagInteractable` moves onto the models), every hiding place still reads as one.

Steps 1–3 are one sitting. Steps 4–5 are GPU time: ten painted props at 15–20 min each, one at a time.

## What I need from the user

- **A go-ahead to generate the sheets** in ChatGPT and save them (already authorised for earlier rooms; ten new images).
- **Play the room first, or refurbish first?** If the layout changes after a play-test (a row moved, the truck turned),
  the models don't care, but the dressing would. Recommended: play it, then refurbish.
- **How far on the shell:** real textures only, or also the dressing pass.

## What is built (2026-12-19, "Execute that plan")

**Changed from the plan:** every new prop was modelled in Blender Python (`tools/blender/backroom_props.py`), none
through ChatGPT sheets and Hunyuan. They were done while the user was away; the Hunyuan way needs sheets made in the
browser and about 15–20 min of GPU a prop. The modelled ones are small (180 KB for all 21) and light (see below).
Painted Hunyuan versions of the pieces seen up close (the truck, the stove, the locker) are still possible later.

- **21 models** in `public/models/hy/backroom/`: crate, hide crate, locker pair (left door open, node `doorHinge`),
  angle-iron rack with stock, workbench, packing bench, open crate (lined, lid off), open crate (half lined), pot-belly
  stove, army cot, chain hoist, pallet jack, flatbed truck with tarp (node `tarp`), fuse box with knife switch, field
  telephone, key board, cash box, coal chute door, floor plate, padlock, roller shutter.
- **Reused (no new art):** the bar's card table and bentwood chairs, the office's desk and filing cabinets (three by the
  chute, two under the cash box), the apartment's icebox and console wireless.
- **Collision, spots, patrols and the nav are unchanged** (two solids grew to fit their models by 5–10 cm: the icebox
  and the filing cabinets). `backroom.spec.ts` passes unchanged; 263 tests pass.
- **Light on the GPU:**
  - every flat colour is baked into the vertices, one material (`backroom_vc`) for all the room's own props; only the
    crate's stencilled face and the glowing bits (the stove's fire, the truck's lamps) keep their own;
  - once all have loaded, the props are merged by material (`mergeProps`): the furniture costs about 5 draw calls more
    than an empty room (measured: warehouse aisle 75 → 81, bay 60 → 65; it was +40 before the vertex colours);
  - the ~100 stacked crates are one instanced model: two draw calls;
  - tagged pieces (the locker's door, the tarp's flap, the fuse box, the chutes, the phone, the cash box, the wireless,
    the hide crate) stay unmerged so the interact highlight can light them.
- **The shell:** normal maps worked out at load from the painted brick and concrete (`reliefFrom`), no new downloads.
  No KTX2 textures and no modelled door frame: the dark-pine trims stay.
- **Dressing** (`dress()`): oil under the truck, a chalk tally ("12") by the open crate, a calendar over the cot, a card
  room clock stopped at a quarter to twelve, a NO SMOKING plate, cables under the joists.
- **Metal:** capped at 45% metallic in the models; with no reflections in the room, more renders black.

**Checked in game (stepped by hand):** all models load (no 404s or warnings); the crates' stencils read the right way
up; all nine prompts still answer at their spots; the locker's highlight finds its door. Screenshots of the vestibule,
card room, counting room, warehouse and bay.

**Not checked:** a played run through the room; how it looks on the user's screen at real frame rates; the props'
shading next to the Hunyuan pieces in daylight-bright settings.
