# 0038 · Thomas's apartment, refurnished

The user, 2026-12-17: refurnish 4C (spec 0037, `map/rooms/apartment.ts`) with better, real-looking furniture, a more real wallpaper, and a TV whose screen shows the existing "SPECIAL BULLETIN" card.

**Brief:** a bachelor detective's run-down 1940s walk-up, around 1948-49.
- Worn but not filthy: chipped enamel, scuffed varnish, cigarette burns, a sag in every cushion.
- Nothing matches: each piece was bought second-hand at a different time.

**Agreed with:**
- the level designer (a8f7e428ab85b75ed), for placement and prompt clearances;
- the technical artist (a0f9ce762257b10d9), for what Hunyuan3D can model.

## Pipeline (technical artist)

1. A ChatGPT reference sheet: one row, FRONT, RIGHT SIDE, BACK, left to right, with gaps between the views. Plain light grey, even light, orthographic-looking. Every view at the same scale and baseline, because the side and back are projected back onto the model.
2. `crop_car_sheet.py` cuts it into three squares. The side is the piece's right side, its front facing right; otherwise crop with `FACING_LEFT=1`.
3. A Hunyuan3D-2mv shape, then Hunyuan3D-2.1 paint.
4. `prop_painted.py <name> <depth> <width> <height>` stretches it to the real size.

**Output:** `public/models/hy/apartment/prop_<name>.glb`. The current RoomKit builder stays as a stand-in box until the model loads.

**Hunyuan limits:**
- Parts thinner than about 2 cm fuse or break: iron rails, spindles, thin legs, wire racks, burner grates.
- No glass, no open shelves, no mirrors.
- Handles are chunky and solid. Burners are solid black rings.
- No extra objects on or around a piece unless they are meant to be the same mesh.

**Cost:** about 5-6 min of GPU per piece, run one at a time, so about an hour for the 12 below. If the queue is tight, build the sink cabinet procedurally first; it is boxy.

## 1. The furniture

Sizes are given as **depth × width × height** in metres, the order `prop_painted.py` takes. Room coordinates run x -4.5..4.5 and z -3.5 (north)..3.5 (south).

| # | Name | Replaces | d × w × h | Spot (centre, facing) | Notes |
|---|---|---|---|---|---|
| 1 | `icebox` | the white box | 0.62 × 0.70 × 1.45 | west wall, z -3.05, faces +x (same) | oak ice chest |
| 2 | `sink_cabinet` | the counter and sink | 0.60 × 1.20 × 0.90 | west wall, z -2.6..-1.4, faces +x | drainboard sink on a cabinet; procedural is the fallback |
| 3 | `stove` | the white box | 0.65 × 0.75 × 1.10 | west wall, z -0.5 (solid z -0.88..-0.12), faces +x | 4-burner gas range |
| 4 | `kitchen_table` | the pine table | 0.75 × 0.90 × 0.76 | -3.0, 1.9 (same) | the keys and the transfer stay procedural on top |
| 5 | `kitchen_chair` | the kit chairs | 0.45 × 0.42 × 0.88 | both table chairs and the desk chair (same) | one model, used three times |
| 6 | `mattress` | the bed's box body | 1.95 × 1.34 × 0.30 | inside the bed frame (same) | **bedding only.** The iron frame is procedural (kit rods: 1.1 m head, 0.8 m foot, dark brown, brass ball finials). The rust smear stays a procedural decal |
| 7 | `wardrobe` | the box | 0.58 × 1.00 × 1.95 | same | the suitcase on top stays a box |
| 8 | `desk` | the box desk | 0.60 × 1.10 × 0.76 | south wall, -0.2 (same) | the bills and the glass stay procedural |
| 9 | `radio` | the console | 0.40 × 0.70 × 0.95 | north wall, -0.7, faces south (same) | a plain dial face; our own lit dial plane goes on top of it |
| 10 | `tv` | **new** | 0.45 × 0.55 × 1.00 (a set on its stand, one mesh) | **-3.3, -3.25, faces south**: west of the living window, 0.22 m clear to the icebox and to the window | no prompt of its own; the screen is our own plane (§1a) |
| 11 | `sofa` | **new** | 0.80 × 1.60 × 0.82 | **south wall, x -2.45..-0.85, z 2.7..3.5, faces north** | a small 1930s two-seater; 0.1 m from the desk, clear of the chairs and the route from the front door |
| 12 | `floor_lamp` | **new** | 0.40 × 0.40 × 1.55 | **-0.55, -1.85**, behind the armchair's back-west corner | **dim:** `PointLight 0xffc887` at 0.8, range 3.5, shade and bulb under the bloom threshold (0.85). A procedural cylinder replaces the stem if it wobbles |

**Procedural, improved in code** (no sheet):
- the side table at 1.05, -3.1 (thicker walnut legs, an apron, one drawer);
- the bed frame;
- the skirting and trim (§3).

**Stays:** the armchair (office's) facing the radio, the coat, the nightstand, the clock, the frame, the phone and machine, the door, the rug, the pendants, the curtains and the bathroom.

**Placement notes (level designer):**
- A TV under the window would hide the opening's street view: the sill is at 0.75 m and the set on its stand is 0.97 m tall.
- The lamp can't go east of the armchair: that 0.78 m gap is where the player reaches the machine and phone prompt.
- From the bedroom doorway, the armchair and coat are in front, the table and TV beyond, and the sofa is south of the line of sight.
- Colliders are resized once the GLBs land.

### 1a. The TV screen

- The sheet shows the screen dark and blank inside a clear bezel. The technical artist cuts the screen face flat and puts our plane just in front of it, with the bulletin image.
- The screen opening is about 0.25 × 0.19 m, a 10-inch tube.
- The plane is a `MeshBasicMaterial` at about 0.8 brightness, under the bloom threshold.
- A faint blue-grey `PointLight` (0xb8c8e0, 0.6, range 2.5) sits in front of the screen, with a ±5% flicker every 0.3 s.

## 2. Reference-sheet prompts (ChatGPT)

Every prompt is the preamble followed by the piece's own text.

**Preamble:**

> Product reference sheet, wide 16:9, one row of three views of the same single object, evenly spaced with clear gaps, identical scale and baseline: FRONT view on the left, RIGHT SIDE view in the middle (the object's front facing right), BACK view on the right. Every view straight-on and orthographic-looking, no perspective, no tilt. Plain seamless light-grey backdrop, soft even studio light, no shadows, no floor line. Photorealistic real materials. A genuine late-1940s American piece, second-hand and worn: scuffed varnish, chipped enamel, faded fabric, light grime, believable not ruined. Solid, chunky parts, nothing thinner than a thumb. No glass, no mirrors, no open shelves. No people, no text, no labels, no logos, nothing on or around it, no modern items.

| Name | d × w × h (m) | Prompt (after the preamble) |
|---|---|---|
| `icebox` | 0.62 × 0.70 × 1.45 | A 1930s oak icebox: a tall closed cabinet with two stacked solid doors on the front (a small upper ice door, a larger lower door), big solid nickel latch handles and hinges, panelled oak sides, dark varnish worn pale at the handles, a water stain near the base, short square legs. Plain board back. |
| `sink_cabinet` | 0.60 × 1.20 × 0.90 | A 1940s kitchen sink unit: a one-piece white porcelain-enamel sink and drainboard top with a low backsplash, chips showing black iron at the edges, a chunky nickel two-handle faucet. Below, a closed painted wood cabinet in faded cream with two solid doors and one drawer, paint worn to bare wood round the knobs, a dented toe kick. Plain board back. |
| `stove` | 0.65 × 0.75 × 1.10 | A late-1940s gas range: white porcelain enamel with black trim, four burners shown as solid black cast-iron rings on a flat top, a row of chunky bakelite knobs, a closed oven door with a thick chrome handle, a tall solid back panel, four short thick legs. Chipped enamel at the corners, a brown burn ring by one burner, grease on the knobs. Plain grey sheet-metal back. |
| `kitchen_table` | 0.75 × 0.90 × 0.76 | A 1940s kitchen table: a white enamel top with a thin red-and-black painted border and a chrome edge band, a deep wooden apron under the top, four thick tapered legs painted cream, worn at the feet. Small chips and one cigarette burn on the enamel. No chairs. |
| `kitchen_chair` | 0.45 × 0.42 × 0.88 | A sturdy 1940s wooden kitchen chair: a solid flat seat, a back of two thick posts and three wide flat horizontal slats, thick turned legs with thick stretchers, old cream paint worn through to brown wood on the seat and top rail. No spindles, no thin parts. |
| `mattress` | 1.95 × 1.34 × 0.30 | A made-up full-size bed mattress on its own, no bed frame: a thin striped ticking mattress with a white sheet, a grey wool army blanket pulled up, slightly rumpled, and two flat white pillows at the head end. Slept in, lightly creased. Front view shows the foot end; the right side shows the long side; the back view shows the head end with the pillows. |
| `wardrobe` | 0.58 × 1.00 × 1.95 | A 1930s walnut-veneer wardrobe: two tall closed flush doors with raised panels, a single drawer at the base, a plain cornice on top, round bakelite knobs, short bun feet. Veneer lifting at one corner, crazed dull varnish, scratches round the keyhole. Plain plywood back. |
| `desk` | 0.60 × 1.10 × 0.76 | A 1940s oak pedestal writing desk: a flat top with a worn dark leather-look inset, two closed pedestals of three drawers each with chunky brass cup pulls, a kneehole between. Glass rings and a cigarette burn on the top, varnish worn pale on the front edge. Plain panel back. |
| `radio` | 0.40 × 0.70 × 0.95 | A late-1930s floor console radio: a walnut cabinet with a rounded top, a cloth speaker grille behind thick vertical wooden bars in the lower half, a plain flat cream dial face in a wood surround above, four chunky bakelite knobs, short feet. Faded veneer, a sun-bleached top, a scuff along the base. Pressed-board back with vent holes. |
| `tv` | 0.45 × 0.55 × 1.00 | A 1949 American table television standing on its own simple stand, one object: a boxy mahogany cabinet with a small rounded-corner screen on the left of the front, dark grey and blank, inside a clear raised bezel, a cloth speaker grille and two chunky bakelite knobs on the right. Under it a sturdy four-leg stand of thick square black-painted wood with a solid lower shelf. Light wear on the veneer. Pressed-board back with vent slots. |
| `sofa` | 0.80 × 1.60 × 0.82 | A small 1930s two-seat sofa: rolled arms, a low rounded back, two seat cushions, short dark wooden bun feet, in faded tobacco-brown mohair worn shiny on the arms, the left cushion sagging, a darned patch on one arm. No pillows, no throw, nothing on it. Plain upholstered back. |
| `floor_lamp` | 0.40 × 0.40 × 1.55 | A 1940s floor lamp: a heavy round cast-iron base, a thick straight pole in tarnished dark brass, a pleated parchment drum shade gone yellow-brown with a small tear in the rim. The shade is closed, no bulb visible. |

## 3. Walls

### The wallpaper

**Look:**
- A late-1930s small-repeat paper: a fine diagonal trellis with a tiny rosebud sprig in each diamond, 4 diamonds across the tile.
- **Colours** are muted and aged, since the noir grade drains them anyway:
  - ground: tobacco beige (#8a7a5c);
  - trellis: a slightly darker olive-brown (#6e6248);
  - sprigs: dusty rose (#806058) and sage (#707060).
- **Contrast** is low, the pattern only about 0.08 luma off the ground. A strong pattern shimmers at game resolution; this one should read as texture at 3 m and as a pattern at 1 m.

**Wear:**
- In the tile: even sun-fading, faint foxing and paper grain, nothing that would visibly repeat.
- As decals: stains and peeling, placed by hand.
- The yellowing toward the ceiling is kept on the material.

**Tile:** 0.53 × 0.53 m, one 21-inch roll width and one pattern drop. On the 2.9 m walls, `repeat = wallLength / 0.53` by about 5.5 (2.9 / 0.53), or by 4.3 under the picture rail.

> Seamless tileable wallpaper texture, square, flat and straight-on, evenly lit, no perspective, no shadows. A late-1930s American wallpaper: a fine diagonal trellis of thin olive-brown lines on a faded tobacco-beige ground, a tiny dusty-rose rosebud with two small sage leaves in the centre of each diamond, four diamonds across the tile. Low contrast, muted, slightly aged colours, printed-paper look with slight misregistration, evenly sun-faded, faint foxing specks, fine paper grain. All four edges must tile perfectly. No stains, tears or seams, no text, no border, no room, nothing else.

**Decals** (transparent PNGs, 3-5 in the room):

> A transparent-background decal, square, straight-on: a faded brown water stain with a darker tide-line edge, irregular, about a hand-span across, for laying over old wallpaper. Nothing else, no wallpaper pattern, no text.

> A transparent-background decal, tall and narrow, straight-on: a vertical wallpaper seam peeling away, the curled paper edge lifting off to show grey plaster and old glue, a faint shadow under the curl. Nothing else, no text.

**Where the decals go:**
- a water stain under the living window's sill;
- a water stain high in the north-west corner over the icebox;
- a peeling seam beside the stove, where the heat lifts it;
- a peeling seam by the bedroom doorway.

### Trim (procedural)

- **Skirting:** 0.18 m (now 0.12), a flat board with a quarter-round cap, dark brown gloss (#3a2a1e) worn at the corners.
- **Picture rail:** at 2.3 m, a 0.04 m moulding in the same brown. Above it, up to the ceiling, plain distempered plaster (#a89e88), yellowed by smoke.
- **Kitchenette:** beadboard wainscot on the west wall only, 1.0 m high with a cap rail, cream (#c8bea0) gone grey at hand height. It sets the kitchen apart from the parlour without a partition.
- **Door and window casings:** 0.10 m flat boards in the skirting's brown.
- **The bathroom** keeps its tile.

---

## Addendum A · The bedroom and the bathroom (2026-12-17)

The user: "Refurbish the room and bate room to be more realistic." This covers the bedroom (x 1.4..4.5, z -3.5..1.0) and the bathroom (x 2.4..4.5, z 1.0..3.5). The QA shots are `0037-qa/10-bedroom.jpg`, `12-mirror.jpg` and `2-bedroom-to-bathroom.jpg`.

**What reads as unreal now.**
- **Bedroom:** an empty floor round the bed and nothing on the walls. Nothing is personal, and nothing says a man lives here alone.
- **Bathroom:** square white tile, a box toilet, a box tub and a plain chrome mirror. It reads as a modern clinic, not a 1938 tenement bath.

### What a 1938 New York walk-up really has, for a broke detective

**Bedroom:**
- **The iron bed, kept** (the frame is code, the mattress is a model).
- **A secondhand oak dresser** with a mirror hung over it, its top his whole life: a shaving mug, loose change, a pack of Luckies, cufflinks in a saucer.
- **A chair** with yesterday's shirt and trousers thrown over it, braces hanging off.
- **A rag rug** on the boards where his feet land.
- **A cast-iron radiator** under the window, painted over many times.
- **A dark green roller blind**, half down, its pull ring hanging.
- **A cheap framed print** over the bed, a harbour scene gone brown, and a nail hole beside it where something else used to hang.
- **His fedora on a hook** by the doorway.

**Bathroom:**
- **A clawfoot tub** with a riser pipe and a ring rod over it, the curtain half drawn and mildewed at the hem.
- **A pedestal sink**, its nickel taps worn to brass.
- **A recessed medicine cabinet** with a mirror door over the sink.
- **A high-tank toilet:** a wooden tank up near the ceiling, a long flush pipe and a pull chain.
- **A towel bar** with one grey towel.
- **Small white hexagon floor tile** with a black border, the grout dirty, a few tiles cracked.
- **White subway tile** to 1.3 m with a black cap stripe, and painted plaster above it, peeling.
- **The bare bulb kept** (the story names it).
- **Exposed nickel supply pipes** under the sink.

### The 8 new Hunyuan3D models

Sizes are given as **w × d × h** in metres; `prop_painted.py` takes d, w, h. Positions are room-local x, z. "Faces" is the way the model's front points.

| # | Name | w × d × h | Where (x, z) · faces | Replaces / notes |
|---|---|---|---|---|
| 1 | `tub` | 1.55 × 0.75 × 0.62 | 3.275, 3.125 · north (the long side to the room, the taps at the east end) | `buildTub`. The solid stays at x 2.5..4.05, z 2.8..3.5. The shower ring, riser and curtain are code |
| 2 | `pedestal_sink` | 0.56 × 0.46 × 0.86 | 4.25, 2.25 (SINK, same) · west | `buildSinkAndMirror`'s basin. **The sink prompt spot (3.75, 2.25) is unchanged.** The pink water is still the code decal in the basin. Widen the solid to 0.56 |
| 3 | `medicine_cabinet` | 0.42 × 0.13 × 0.58 | on the east wall over the sink: z 2.25, its centre at y 1.5 · west | The chrome mirror block. The mirror door's glass is a flat dark panel on the sheet; we keep our own mirror plane on it (0.36 × 0.48 at y 1.52). **LOOK IN THE MIRROR** still shows `clues/mirror_face.webp`, unchanged |
| 4 | `toilet` | 0.40 × 0.62 × 0.42 | 4.15, 1.35 (same) · west | Bowl and seat only. The high tank (a 0.45 × 0.2 × 0.3 wood box at y 1.9 on the east wall), the flush pipe and the pull chain are code: thin parts break in Hunyuan |
| 5 | `towel_bar` | 0.62 × 0.12 × 0.40 | on the west wall (x 2.47), z 2.0, its top at y 1.15 · east | **New.** The bar and a grey towel hung over it, one mesh (the towel hides the thin bar) |
| 6 | `dresser` | 0.95 × 0.48 × 0.86 | 2.4, 0.70 · north (its back to the bathroom partition, west of the bath door at x 2.9) | **New.** The wall mirror over it is code: a dark plane in a wood frame, 0.6 × 0.5 at y 1.45. The things on top are code too (see below) |
| 7 | `chair_clothes` | 0.48 × 0.52 × 0.90 | 1.75, -1.5 · east (toward the bed) | **New.** A kitchen chair with a shirt, trousers and braces thrown over it, all one mesh. The same chair as `kitchen_chair`. It sits between the wardrobe (z ≤ -2.1) and the doorway (z ≥ -0.3), off the walk from the doorway to the spawn |
| 8 | `fedora` | 0.31 × 0.27 × 0.14 | on a code hook on the bedroom face of the south partition, x 1.7, z 0.93, y 1.7 · north | **New.** The hook is a code rod. If Thomas puts the hat on when he leaves, hide it with the coat in `takeCoat()`. That is a code and story call, not art |

**Story spots, checked:**
- **Sink:** spot and steps unchanged. The new basin and medicine cabinet sit in the old pieces' footprint.
- **Nightstand, lamp, clock and frame:** not touched.
- **The spawn (3.2, -0.5):** clear. The rug goes under it, and the dresser and chair are behind and to the side of the view of the nightstand.
- **The bedroom doorway:** stays clear. The dresser starts at x 1.95, 0.55 m east of the opening; the chair is north of the opening.

### Code-built (no model)

- **Bedroom rag rug:** an oval braided rug, 1.2 × 0.8 m, at 3.0, -0.6 under the spawn. A painted canvas texture of muted rings (rust, grey, oatmeal), flat on the floor.
- **Radiator:** under the bedroom window at 3.1, -3.38. About 0.8 × 0.2 × 0.6: ten rounded cast-iron columns (kit rods), painted a flaking silver-brown. A supply pipe into the floor, a valve wheel.
- **Roller blind:** replaces the bedroom window's curtain block. A dark green plane down to 60%, a wood slat at its hem, a ring pull on a cord.
- **Framed print:** on the east wall over the bed's head, z -1.975, y 1.65, 0.5 × 0.38 in a thin dark frame. Hang it slightly crooked, with a nail hole and a paler square of paper 0.3 m to its left. The picture is a ChatGPT image; its prompt is `apt3_print` in the prompts file.
- **On the dresser:** a shaving mug and brush, a saucer of coins, a cigarette pack, a comb. Small kit rods and boxes.
- **Dresser mirror:** a dark `k.std` plane, as the bathroom mirror was.
- **Bathroom floor:** a canvas-painted hex tile: white 2.5 cm hexagons on dark grout, a black hex border band 0.15 m in from the walls, a few cracked and yellowed tiles, grime in the corners.
- **Bathroom walls:**
  - subway tile, 7.5 × 15 cm white, running bond, to 1.3 m;
  - a black cap stripe of tile at the top;
  - above it, cream gloss plaster with a peeling patch over the tub.
- **Shower:** a riser pipe from the tub's taps up to an oval ring rod at y 2.0. The curtain is two planes on the ring, off-white with a grey mildew band at the hem, half drawn.
- **Toilet high tank, pipe and chain;** exposed nickel supply pipes and a P-trap under the sink.
- **The bare bulb on its flex:** unchanged.

### Prompts

The prompts are appended to `C:\Users\leo-msi-a16\AppData\Local\Temp\claude\s\473411925125\scratchpad\apt2_prompts.json`:
- `apt3_pre`: the same sheet format as `pre`, set in the 1930s. It also lets a mirror door show as a flat dark panel.
- `apt3_tub`, `apt3_pedestal_sink`, `apt3_medicine_cabinet`, `apt3_toilet`, `apt3_towel_bar`, `apt3_dresser`, `apt3_chair_clothes`, `apt3_fedora`: one per model.
- `apt3_print`: a flat picture, not a sheet.

The same texts:

**`apt3_pre`:** Product reference sheet, wide 16:9, one row of three views of the same single object, evenly spaced with clear gaps, identical scale and baseline: FRONT view on the left, RIGHT SIDE view in the middle (the object's front facing right), BACK view on the right. Every view straight-on and orthographic-looking, no perspective, no tilt. Plain seamless light-grey backdrop, soft even studio light, no shadows, no floor line. Photorealistic real materials. A genuine 1930s New York tenement piece, second-hand and worn: chipped enamel, tarnished nickel, scuffed varnish, light grime, believable not ruined. Solid, chunky parts, nothing thinner than a thumb. No reflective glass (any mirror is shown as a flat matte dark-grey panel), no open shelves. No people, no text, no labels, no logos, nothing on or around it, no modern items.

- **`apt3_tub`:** A 1930s cast-iron clawfoot bathtub: a long rolled-rim tub in white porcelain enamel, the outside painted a dull cream, on four heavy cast claw-and-ball feet in tarnished nickel, chunky two-handle nickel taps at one end. Enamel chipped black along the rim, a rust-brown stain under the taps. The front view shows the long side; the right side view shows the tap end.
- **`apt3_pedestal_sink`:** A 1930s white porcelain pedestal bathroom sink: a rectangular basin with a flat back splash and a thick rounded front edge, on a single thick fluted pedestal, two chunky cross-handle nickel taps worn to brass, a plug on a short chain shown as a solid shape. Crazed glaze, a brown drip stain under the taps.
- **`apt3_medicine_cabinet`:** A 1930s wall-hung bathroom medicine cabinet: a shallow white-enamelled steel box with a door framed in a thin nickel band, the mirror shown as a flat matte dark-grey panel filling the door, a small knob at the right edge. Enamel chipped at the corners, rust spots. Plain flat back.
- **`apt3_toilet`:** A 1930s white porcelain toilet bowl on its own, no tank: a rounded bowl on a solid base, a black wooden seat and lid with the lid raised, a short thick flush pipe stub rising from the back. Crazed glaze, a stain at the base. Plain back.
- **`apt3_towel_bar`:** A 1930s nickel towel bar with two round wall brackets, a worn grey cotton bath towel folded over it, hanging down in front, frayed at one end. Bar and towel as one solid object. The back view shows the flat wall side of the brackets.
- **`apt3_dresser`:** A 1930s oak chest of drawers (a low dresser): a flat top, two small drawers side by side over three wide drawers, chunky wooden knobs (two are mismatched, one is missing), a plain plinth base. Varnish worn pale on the top's front edge, glass rings and a cigarette burn on top, a drawer slightly ajar. Plain board back.
- **`apt3_chair_clothes`:** A sturdy 1930s wooden kitchen chair (thick turned legs, a solid seat, a back of three wide slats, old cream paint worn to brown wood) with yesterday's clothes thrown over it: a crumpled white shirt over the back, grey wool trousers folded over the seat with dark braces hanging down one side. Chair and clothes as one object.
- **`apt3_fedora`:** A 1930s man's felt fedora on its own: a charcoal grey-brown felt hat with a pinched teardrop crown, a wide snap brim, a faded black grosgrain band, the felt rain-spotted and the brim edge worn. The front view shows the front of the crown.
- **`apt3_print`** (not a sheet): A cheap 1930s framed lithograph print, the picture only, flat and straight-on, 4:3: a harbour at dusk with tugboats and a freighter, painted in a soft popular style, its colours faded to brown and dull blue, foxing spots, the paper slightly water-stained at one corner. No frame, no text, no signature, no modern items.
