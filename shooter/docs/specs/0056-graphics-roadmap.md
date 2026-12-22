# 0056 — Graphics roadmap: what the engine can do next

**Status:** plan only, no code changed. Drawn 2026-12-20 by the technical director, from a read of the renderer as it
stands. The user: "Draw a plan of what we can do, technologically speaking, to improve graphics. What techniques can
we use in light, texture, water, particles/physics, etc."

The standing rule over all of it (memory, "performance first"): **the game as light as possible; take the savings
players can't notice.** So every item below says what it costs on the weak GPU, and the roadmap (§6) starts with the
items that cost nothing or pay for themselves.

Paths are relative to `src/app/features/game/engine/`. Line numbers are from 2026-12-20; other agents were editing at
the time.

## 1. What the picture is made of now

| Part | What it does | Where |
|------|--------------|-------|
| Renderer | WebGL2, `antialias: false`, PCFSoft shadows, ACES filmic, exposure 1.3, sRGB out. Pixel ratio capped at 1.25, times 0.75 on Low | `game-engine.ts:314-321`, `graphics.ts` |
| Post | `EffectComposer`: RenderPass → UnrealBloom (half res, 0.35 / 0.4 / 0.85, toned down today) → OutputPass → the noir grade (fringing, exposure curve, hue-keyed desaturation, split tone, contrast, flicker, vignette, slow-mo, detective mode, dark adaptation, blue hour, grain, dust, scratches) | `noir-post.ts` |
| Sky light | One hemisphere light; one directional moon with a 2048² PCFSoft map ±45 m round the view, snapped to texels; small meshes (< 1.5 m radius) cast nothing | `arena.ts:174-191`, `map/moon-shadow.ts`, `map/static-batch.ts` |
| Lamps | Every street, dock and Whitlock lamp keeps its `PointLight`, but those are hidden: 8 real lights (4 on Low) are moved onto the lamps that matter, fading in and out. Glass, glow and a ground "pool" decal per lamp stay. Indoors the pool is off and each room lights itself | `map/light-pool.ts`, `arena.ts:429-441` |
| Torches | Two real spot lights shared by the nearest flashlights; a soft additive beam mesh per torch | `story/torches.ts` |
| Fog | three's FogExp2, with its shader chunks replaced at load by a height fog with drifting noise banks (on at the dock only) | `height-fog.ts` |
| Sky | One procedural value-noise dome, drawn last; still clouds on Low | `map/night-sky.ts` |
| Road | Canvas-made albedo, roughness and normal maps; a PMREM city cube for reflections; instanced puddles with an alpha mask and a stronger env map | `map/road.ts` |
| Water | Dock: a flat `MeshStandardMaterial` (metal 0.88, rough 0.1, env map, a scrolling normal map). Street river: a flat plane, no normal map | `map/dock/dock-shell.ts:137-157`, `arena.ts:209-214` |
| Rain | 2600 line segments moved on the CPU every frame and re-uploaded; they fall through roofs and awnings | `map/rain.ts` |
| Effects | Tracers, sparks (a new material each, `effects.ts:129`), an octahedron muzzle flash with one point light always in the scene, blood mist, drops, 24 splats, 12 pools, specks: one mesh each, recycled | `effects.ts`, `blood-textures.ts` |
| Batching | Static meshes merged per material per 60 m cell; the dock sorted into fog-depth slabs that hide past the fog | `map/static-batch.ts`, `map/dock/dock-cull.ts` |
| Assets | Buildings, cars, people: Blender GLBs, Draco + KTX2. Hunyuan3D props: one baked albedo, 1024² **JPEG** inside a Draco GLB (no normal or roughness map; JPEG means RGBA8 in VRAM). 29 `CanvasTexture`s are drawn at load | `arena.ts:477-534`, `tools/blender/office_props.sh:41-50` |
| Characters | Skinned Mixamo-rigged Hunyuan models, `MeshStandardMaterial`; animation throttled by distance; coat skirt chains; Rapier ragdolls; foot IK | `character-lod.ts`, `coat-sim.ts`, `ragdoll.ts`, `foot-ik.ts` |
| Budgets | Dock: ≤ 56–112 draw calls a zone (`map/dock/dock.spec.ts:97`); Whitlock: 70k triangles and ~110 calls a view (`whitlock.spec.ts:126`) | |

What is missing, in one line: **no depth texture after the main pass** (so no soft particles, foam, AO, fog depth
tricks), **no ambient occlusion or contact shadow of any kind**, **no anti-aliasing**, **one texture per prop**, and
water that is a mirror with a scrolling normal.

## 2. The machine we plan for

Spec 0035 found the user's laptop has two GPUs: an **RTX 5070 Ti Laptop** and an **AMD Radeon 610M** (2 compute
units). The browser can land on either. We plan for the 610M as the floor: everything on **Low** must hold 60 fps
there, and **High** must hold 60 fps on the RTX with room to spare.

Pixel counts used for the costs below: High at 1080p × 1.25 is about **3.2 MP**; Low (× 0.75) is about **1.8 MP**.
On the 610M one plain full-screen pass over a HalfFloat target costs roughly **0.6–1 ms** at High (it is bandwidth
bound: shared system memory). Every cost below is an **estimate** until measured with the harness in spec 0035
(`perf.run(120,{gpu:true})`, `renderer.info.autoReset = false`). Each item names its Low setting.

Effort is working days for one agent, including the spec note and tests. Risk is what can go wrong for the player.

## 3. The techniques, by area

### 3.1 Light and shadow

| # | Technique | What the player sees | Cost on the 610M | Effort | Risk | Files |
|---|-----------|----------------------|------------------|--------|------|-------|
| L1 | **Contact shadows, the cheap way**: a soft dark disc decal under every character's feet (one instanced draw for all), and a soft "footprint" AO decal under every solid (crate, truck, container, bin) baked from the Aabb list into one merged mesh per map | People stop floating; crates and trucks sit on the ground instead of hovering on a flat lit plane. Biggest single "grounding" gain for the money | ~0.1 ms (two draws, small overdraw). Low: on | 1.5 | Low: a disc can show on a step edge; fade by floor height (`floorUnder`) | new `map/contact-shadows.ts`; `arena.ts`, `game-engine.ts` (feed characters); `dock.ts`, `whitlock.ts` (feed solids) |
| L2 | **The searchlight casts shadows** (the user, today: "The big moving light on Dock seven is not casting any shadows"). **Being built today by another agent** (`map/dock/dock.ts:238-250`: a `SpotLight` from the mast head, a 512² map in a frustum round the pool, redrawn only while the camera is near, the old point light kept as the pool's bounce). Still to do after it: render only a "searchlight casters" layer (the apron's solids and characters, ~30 draws) into that map | Crates, the lone container and men throw long moving shadows as the beam sweeps. The rules already treat a crate's lee as dark (`story/chapter2.ts:545-550`, a ray from the lamp head); today the picture shows him lit there, and after this it shows the shadow the guards already go by (spec 0057 §2 B4) | +1 shadow pass of ~30 draws at 512²: ~0.3 ms GPU, ~0.1 ms CPU; only while the camera is in the apron zone. Low: on (it is the zone's centrepiece), PCF not soft | 1 | Low; a spot light is one more light in every lit shader: swap it for the point light so the count stays the same, and keep the count fixed (no recompile) | `map/dock/dock.ts`, `arena.ts` (light pool source list), `story/chapter2.ts` (`inBeam`) |
| L3 | **Shadow-map throttling**: the moon's map is re-rendered every frame. Its static part changes only when the snapped centre moves. Render it every frame only while something near moves fast or the centre snaps; otherwise every 2nd frame | Nothing (a shadow 16 ms late at walking speed is under a texel) | Saves up to half the moon pass: ~0.5–1.5 ms on the 610M High (Low has no moon shadow) | 0.5 | Low: a running man's shadow could lag a frame; keep every-frame while the player sprints | `arena.ts:177-191` (`update`) |
| L4 | **Baked AO and bounce for static maps**: export each map's merged static geometry to Blender, unwrap a second UV set (`xatlas`), bake AO (and for rooms, the lamps' indirect light) in Cycles to a 2048² lightmap per map, load as `lightMap`/`aoMap` on `uv1` | Corners and the feet of walls darken, under-awning shadow, rooms look lit by their lamps rather than evenly. The "real 3D" feel the user asks for, without any runtime cost | Zero at runtime (one texture fetch, already in MeshStandard). VRAM: one KTX2 2048² per map (~2–4 MB). Low: on | 6–8 (pipeline once, then ~1 day a map) | Medium: maps are built procedurally in TS, so any layout change needs a re-bake; shot-out lamps can't take their baked bounce away (bake ambient and AO only, keep lamp light real) | new `tools/blender/bake_lightmap.py`, `map/static-batch.ts` (keep uv1), each map builder |
| L5 | **Light probes for characters**: a coarse grid of SH probes per map (every 4 m, at 1.2 m), computed at load from a 16² cube render (or offline), and each skinned character samples its nearest four on the CPU into its own SH uniform (onBeforeCompile on character materials) | A thug under a sodium lamp gets warm fill on his dark side; one in a dark lane goes properly cold and dark. Characters stop looking pasted on | CPU: ~0.02 ms for a dozen characters; GPU: 9 vec3s in the character shader only. Load: ~0.3 s a map. Low: on | 3–4 | Medium: probes inside walls bleed dark; push probes out of boxes | new `map/probes.ts`; `thug-model.ts`, `thomas-model.ts`, `map/pedestrians.ts` |
| L6 | **Light cards instead of more real lights**: every lamp already has a ground pool decal. Add a wall "splash" card where a lamp is near a facade, and drop the real pool to 6 (High) and 3 (Low) | The far lamps still light the walls; nothing else changes | Saves ~2 real lights on High (~0.4 ms on lit-heavy views on the 610M) | 1 | Low: cards don't light moving people (the real pool still does near the view) | `map/light-pool.ts`, `map/props.ts`, `dock.ts`, `whitlock.ts` |
| L7 | **SSAO / GTAO** (screen space). three's `GTAOPass` needs a normal pass (a second full geometry pass: no). Use a depth-only AO (N8AO-style, normals rebuilt from depth) at half resolution, needs the depth texture from P1 | Every crease, the gaps between crates, faces under hat brims | 610M: ~2–3 ms at half res: **too dear**. RTX: ~0.3 ms. **High only**, and only if L1 + L4 leave a gap | 2 | Medium: halos round characters at depth edges; must be under the fog and not on the sky | `noir-post.ts` |
| L8 | **Clustered or tiled lighting** | Many more real lamps | WebGL2 three has none built in; writing one means replacing the lit shader chunks: 8–12 days, and on the 610M it pays only past ~12 lights. WebGPU has a tiled-lights example (§4). **Not now**: the pool plus L6 covers it | — | — | — |

### 3.2 Materials and textures

| # | Technique | What the player sees | Cost on the 610M | Effort | Risk | Files |
|---|-----------|----------------------|------------------|--------|------|-------|
| M1 | **KTX2 everywhere**: (a) Hunyuan props: `gltf-transform etc1s` for albedo, `uastc` for normal maps, instead of `jpeg` (`office_props.sh:47`); needs KTX-Software's `toktx` on the PATH. (b) The 29 canvas textures: draw them once offline (a node script with the same code) to KTX2 files, keep the canvas path as the fallback | Nothing (that is the point). Faster loads: no canvas painting at start | **Saves** VRAM 4–6× per texture (a 1024² RGBA8 with mips is 5.3 MB; ETC1S ~0.7 MB on the GPU) and bandwidth on every textured pixel: the 610M shares system memory, so this is real fps | 2 | Low: ETC1S blocks on fine lettering (signs): keep those UASTC | `tools/blender/office_props.sh`, new `tools/textures/bake-canvas.mjs`, `map/textures.ts`, `map/dock/dock-textures.ts`, `map/whitlock/whitlock-textures.ts`, `map/office-textures.ts`, `map/road.ts` |
| M2 | **PBR sets for painted props**: Hunyuan3D 2.1's paint model gives albedo **and** metallic-roughness; today only the albedo ships. Also bake a normal map from the Hunyuan high-poly shape onto the decimated game mesh (Blender "selected to active"), and an AO map. Pack AO/rough/metal into one ORM texture | Crates get real grain, a drum's dents catch the lamp, leather and metal stop looking like the same plastic | +2 texture fetches on prop pixels only: ~0.1–0.2 ms. VRAM with KTX2: ~1.5 MB a prop | 3 (pipeline), then 0.2 a prop re-run | Low; normal bake needs the high-poly kept (it is, in `images/hunyuan/`) | `tools/blender/prop_painted.py`, `office_props.sh`, the `hunyuan3d21` paint call, `map/rooms/hy-props.ts` |
| M3 | **Detail normals**: one tiling 256² detail normal (brick pores, asphalt grit, wood grain) mixed into the base normal on big surfaces, faded out past ~12 m | Close up, walls and the road stop being blurry; far away nothing changes | One fetch on big surfaces: ~0.2 ms. Low: off | 1.5 | Low | new `map/detail-normal.ts` (an onBeforeCompile helper, merged with `height-fog.ts`'s), `map/road.ts`, `map/kit.ts` |
| M4 | **Parallax for bricks and cobbles**: one-step offset parallax on High (cheap), full parallax occlusion mapping only on small hero surfaces (Eleanor's hearth, the Whitlock's front steps) | Bricks and setts with depth at grazing angles | Offset: ~0.2 ms. POM on whole facades: 1.5–3 ms on the 610M: **no**. Low: off | 2 | Medium: swimming at silhouettes; needs height maps (bake from the canvas painters) | `map/kit.ts`, `map/whitlock/whitlock-facades.ts`, `map/road.ts` |
| M5 | **Wet surfaces**: one shared "wetness" chunk: a world-space puddle mask (the road's `puddleMask` generalised) plus a rain level uniform; where wet, albedo darker and roughness lower; inside puddles, an animated **rain-ripple normal flipbook** (a 4×4 atlas of 256² ring normals) in world XZ. Dries when the rain stops (the dock) | Rain rings in every puddle, the street darker and glossier when it pours and drying after; lamp reflections break up in the rings | ~0.3–0.6 ms on ground pixels. Low: wetness on, ripples off | 3 | Low | `map/road.ts`, new `map/wetness.ts`, `arena.ts` (`setRain`), `dock-textures.ts` |
| M6 | **Decals, properly**: one instanced mesh per decal atlas (blood, bullet holes, scorch, grime, posters, water stains) instead of a mesh per splat; and decals placed only on **visible** surfaces: the invisible proxies (water `edge`s, `BOUNDARY_WALLS`, `END_WALLS`) get `userData.invisible` and the blood raycast skips them | Bullet holes that stay; posters and grime that break the repeating textures; no more blood hanging in the air on an invisible wall (the user's report today) | Saves draws (24 splats + 12 pools + specks become ~2 draws). Low: on | 1.5 | Low | `effects.ts`, `arena.ts:407-416` (proxies), `game-engine.ts` (the blood raycast) |
| M7 | **Texture arrays and atlases** to cut materials: walls of one kind share a `DataArrayTexture` with a per-vertex layer index, so the batcher merges them into one draw | Nothing | Fewer draw calls (estimate −15–25% on the street and the Whitlock) | 3 | Medium: every builder that picks a material per wall changes | `map/static-batch.ts`, `map/kit.ts`, `map/whitlock/whitlock-kit.ts` |

### 3.3 Water

The dock's water is the second thing the player sees after the lamps. Today it is a flat mirror of the city cube with
one scrolling normal map: no lamp streaks, no foam, no depth.

| # | Technique | What the player sees | Cost on the 610M | Effort | Risk | Files |
|---|-----------|----------------------|------------------|--------|------|-------|
| W1 | **Lamp streaks**: for each lamp, the searchlight and the Marigold's lights near the water, a tall additive quad lying on the water, stretched toward the camera (an anamorphic reflection), wobbled by the same normal map. One instanced draw | The classic noir harbour: long broken yellow streaks under every lamp, the searchlight's white on the swell | ~0.1–0.2 ms (overdraw only). Low: on | 1 | Low | `map/dock/dock.ts`, `dock-shell.ts`; the street river in `arena.ts` |
| W2 | **Dual flow normals and a swell**: two normal maps scrolled at different angles and scales (kills the "sliding texture" look), plus a slow vertex swell (two Gerstner waves) on a subdivided water mesh near the quay | The water moves like water; the boat and the pier seem to sit in it | ~0.1 ms. Low: one normal map, no swell | 1 | Low | `dock-shell.ts`, `dock-kit.ts`, `dock.ts:353-354` |
| W3 | **Foam and depth fade without a depth pass**: we know where everything stands in the water (piles, hull, quay edge: `DOCK_SOLIDS`). Bake a foam/shore mask texture over the water from those positions; foam lines at the quay and the hull, darker shallow water by the shore | White lace at the piles and along the Marigold's waterline | One fetch: ~0.05 ms | 1 | Low | `dock-shell.ts`, `dock-textures.ts` |
| W4 | **Planar reflection** (three's `Reflector`), quarter resolution, rendering only a "reflects" layer (the skyline, the boat, lamp glass, crane silhouettes: ~20 draws) | True reflections of the boat and the crane | ~1.5 ms GPU + ~20 draws CPU on the 610M. **High only, Phase 3**, and only if W1–W3 still look flat | 2 | Medium: draw-call budget; the fog must be applied in the mirror too | `dock-shell.ts`, `arena.ts` |
| W5 | **Screen-space reflections** | Reflections of anything on screen | Needs depth and normals; 2–4 ms on the 610M. **No** (W1 + W4 are cheaper and look better on flat water) | — | — | — |
| W6 | **Rain on the water**: the M5 ripple flipbook on the street river and, in the rain, on the dock | Rings on the river | ~0.05 ms | 0.5 | Low | `arena.ts`, `dock-shell.ts` |

### 3.4 Atmosphere

| # | Technique | What the player sees | Cost on the 610M | Effort | Risk | Files |
|---|-----------|----------------------|------------------|--------|------|-------|
| A0 | **Fix: the height fog inverts the view matrix per vertex** (`height-fog.ts:34`, `inverse( viewMatrix ) * mvPosition` in every vertex of every material). Compute the world position from the model matrix as three's `worldpos_vertex` chunk does (with the instance and batching matrices), not by inverting the view matrix | Nothing | Saves a 4×4 inverse per vertex on every material (~0.1–0.3 ms on dense scenes) | 0.2 | Low: only `#ifdef USE_FOG` paths; check skinned and instanced meshes | `height-fog.ts` |
| A1 | **The depth texture** (an enabler, not an effect): attach a `DepthTexture` to the composer's first render target, so later passes and materials can read scene depth | Nothing by itself. It makes soft particles (P3), beam fade (A2), AO (L7), motion blur (X4) and DoF (X5) possible | ~0 (the depth is drawn anyway; WebGL2 lets us sample it) | 0.5 | Low | `noir-post.ts` |
| A2 | **Better light shafts**: the searchlight and torch beams (additive cone meshes) fade where they meet geometry (soft, from A1), carry slow 3D noise (dust and mist drifting through the beam) and brighten with the fog | The beam lands on the ground instead of cutting through it; mist rolls through it | ~0.2 ms (the beams' own pixels). Low: noise off | 1 | Low | `map/dock/dock.ts` (`beamMaterial`), `story/torches.ts` |
| A3 | **Fog halos**: one instanced draw of camera-facing halo sprites on every lamp glass, sized and brightened by fog density (bigger at the dock), so the lamps glow in the mist **without** a stronger bloom. Answers today's "the blur on the lights seems too strong": the bloom can go lower still and the glow becomes a halo, not a smear | Each lamp a soft sphere of lit mist; crisp lamp glass inside it | ~0.1–0.3 ms (overdraw near lamps). Low: on | 1 | Low | new `map/halos.ts`, `arena.ts`, `noir-post.ts` (bloom down) |
| A4 | **Lamp light in the fog** (in-scattering): in the fog chunk, add the analytic scattering of the 4 nearest pool lights along the view ray (closed form for a point light in uniform fog) | Fog brighter round lamps, cones of light with no geometry; very "Third Man" | ~0.6–1 ms (every fogged pixel, 4 lights). Low: off. **High, Phase 2**, if A3 isn't enough | 2 | Medium: banding; must match the pool's fade | `height-fog.ts`, `map/light-pool.ts` (uniforms) |
| A5 | **Froxel volumetric fog** | Full volumetric light and shadow in fog | Several ms on the 610M even at 1/8 res; WebGL2 has no compute. **No** (a WebGPU idea, §4) | — | — | — |
| A6 | **A city that goes on** (the user's ask about the view from the Whitlock's roof: "missing buildings and life"): a ring of skyline **impostor cards** (buildings rendered offline in Blender, 8 angles, with a window mask), thousands of lit windows flickering on and off in the shader, the elevated train's lights crossing, a distant bridge's lamps, searchlights over Midtown, smoke from chimneys (P3), steam from street vents | From any roof: a whole city at night, alive | 2–4 draws total (one atlas). ~0.2 ms. Low: on, fewer layers | 3 | Low; the cards must sit under the fog's horizon colour | new `map/skyline.ts`, `tools/blender/skyline_cards.py`, `whitlock.ts`, `arena.ts` |

### 3.5 Particles

All particles below are **GPU-animated** (positions computed in the vertex shader from a start, a velocity and a time:
`p = p0 + v t + ½ g t²`), so the CPU only writes a few floats when something spawns, and nothing per frame.

| # | Technique | What the player sees | Cost on the 610M | Effort | Risk | Files |
|---|-----------|----------------------|------------------|--------|------|-------|
| P1 | **GPU rain**: the 2600 streaks stay where they are in a buffer, and the vertex shader moves them (time and focus uniforms, wrapped round the camera). Streaks stretch with camera motion. Rain stops under roofs and awnings: a small top-down height texture (max box top per 0.5 m cell round the player, redrawn when he moves 10 m) is read in the vertex shader | Rain that doesn't fall inside the porch or under the El; streaks that smear when the camera turns | **Saves** ~0.3 ms CPU and a 62 KB upload a frame. Low: on, half the streaks | 1.5 | Low | `map/rain.ts`, `arena.ts` |
| P2 | **Splashes**: tiny instanced flipbook rings and bounce droplets at random spots on the ground near the camera, and on roofs, car hoods and the brim of a hat when seen close | The street boils with rain | ~0.1 ms. Low: half | 1 | Low | `map/rain.ts` |
| P3 | **Smoke and steam**: soft (A1 depth fade) camera-facing puffs with a 4×4 flipbook, lit cheaply per vertex by the nearest pool light. Cigarettes (the smoker pedestrians), the Marigold's funnel (today: `dock.ts`), manhole steam, gun smoke after a shot | Smoke that catches the lamplight and hangs in it | ~0.1–0.4 ms (overdraw is the risk: cap screen size). Low: fewer, smaller | 2 | Medium: overdraw on the 610M; cap at ~60 live puffs | new `particles.ts`, `effects.ts`, `map/pedestrians.ts`, `map/dock/dock.ts` |
| P4 | **Muzzle flash**: three hand-drawn star flashes in an atlas, random roll and scale, a side flash for the Tommy gun, a wisp of smoke (P3), the light kept | A gun that looks like it fired, not a yellow gem | ~0 | 0.5 | Low | `effects.ts:242`, `gun-models.ts` |
| P5 | **Sparks and debris**: velocity-stretched spark quads that bounce once (GPU), and an instanced pool of chips: brick dust and chips off walls, splinters off crates, glass when a lamp is shot out, sparks off iron. Also **shell casings** (instanced, CPU ballistic with one bounce, and a tink) | Every hit says what it hit | ~0.1 ms. Fixes `effects.ts:129` (a new material per spark) | 2 | Low | `effects.ts`, `game-engine.ts` (pick by surface kind) |

### 3.6 Physics

Rapier 0.21 is already in (`physics.ts`): kinematic capsules, loose props, ragdolls.

| # | Technique | What the player sees | Cost | Effort | Risk | Files |
|---|-----------|----------------------|------|--------|------|-------|
| F1 | **Debris bodies**: big chunks (P5's larger pieces, a lamp's cage) as small dynamic Rapier bodies, at most 30, asleep fast, gone after 10 s | Things knocked off stay on the floor | CPU ~0.1–0.3 ms while live | 1 | Low | `physics.ts`, `effects.ts` |
| F2 | **Breakables**: pre-fractured GLBs from Blender (Cell Fracture) for crates, bottles, a window pane, a radio; swapped for the chunks when hit hard enough. Breaking is a noise for the guards (spec 0057) | Shoot a crate and it splits; shoot a bottle on the bar and it bursts | Load: one extra small GLB a kind. CPU only while chunks move | 3 | Medium: a broken crate was cover and a collision box: remove its Aabb and the guards' sight box together | `physics.ts`, `map/props.ts`, `map/rooms/hy-props.ts`, `collision.ts`, the chapters |
| F3 | **Better ragdolls**: cone-twist joint limits per joint (no knees bending backwards), mass per part, real gravity on the dead (the user today: "bodies still drop too fast"), and an **active ragdoll** blend for big hits (the animation drives the doll with motors for 0.3 s, then goes limp) | Bodies that fold and slump like bodies | CPU: ~0.05 ms a doll | 3 | Medium: Rapier joint tuning; a doll through a wall | `ragdoll.ts`, `hit-react.ts` |
| F4 | **Cloth for coats**: `coat-sim.ts` already hangs two points a chain. A Verlet sheet of ~6 × 4 points per coat skirt with the leg capsules, for Thomas only, close up | His coat swings and wraps round his legs as he turns | CPU ~0.05 ms | 2 | Medium: the skinning of the hem has to follow a grid, not chains (a re-rig) | `coat-sim.ts`, `tools/blender/thomas_rigged.py` |
| F5 | **Swing and sway**: shot lamps swinging on their cables, hanging bulbs in the warehouse, chains, a sign on two hooks: one-point pendulums | The light moves with them (the pool light follows the bulb) | ~0 | 1 | Low | `map/lights.ts`, `map/props.ts`, `dock.ts` |

### 3.7 Characters

| # | Technique | What the player sees | Cost | Effort | Risk | Files |
|---|-----------|----------------------|------|--------|------|-------|
| C1 | **Skin**: a skin mask (from the paint, or a vertex group: face and hands) and, where it is on, wrap lighting with a red-shifted terminator (a cheap stand-in for subsurface scattering) and a fine pore detail normal | Faces stop looking like painted wood under the lamps | Character pixels only: ~0.05 ms | 2 | Low | `thomas-model.ts`, `thug-model.ts`, `map/pedestrians.ts`, `tools/blender/thug_painted.py` |
| C2 | **Cloth sheen**: `MeshPhysicalMaterial.sheen` on felt hats and wool coats | Hats and coats read as cloth at the rim | ~0.05 ms | 0.5 | Low: Physical is a different program (a shader compile at warm-up) | same |
| C3 | **Wet in the rain**: one uniform per character material: darker, glossier coats and hat brims while it rains and he is out of doors | Men come in out of the rain looking wet | ~0 | 0.5 | Low | same, `arena.ts` (`setRain`) |
| C4 | **Eyes**: a small specular glint (env-mapped cornea) | Faces with life at the dialogue distance | ~0 | 0.5 | Low | same |
| C5 | **Talking faces**: a jaw bone opened by the line's loudness (RMS, from the voice files we already make), and visemes from Rhubarb Lip Sync run offline over each WAV into a small JSON; blinks on a timer | Lips that move with the line in the talks and cutscenes | ~0 at runtime; offline batch | 4 | Medium: the Hunyuan heads have no face rig; needs a jaw bone and eyelids added in Blender (`thomas_face.py` is the place to start) | `thomas-model.ts`, `thug-model.ts`, `dialogue.ts`, `tools/audio/`, `tools/blender/thomas_face.py` |
| C6 | **Hair cards** (Eleanor, the women pedestrians) | Real hair silhouettes | Alpha-tested cards alias badly without TAA (X2). Low priority while the men wear hats | 3 | Medium | `map/pedestrians.ts`, Blender |
| C7 | **Mesh LOD**: a 30% decimated level past 25 m (`tools/blender/decimate.py` exists) | Nothing | Fewer skinned vertices: ~0.2–0.5 ms in crowds | 1.5 | Low | `character-lod.ts`, `build-thugs.mjs`, `build-pedestrians.mjs` |

### 3.8 Post-processing

| # | Technique | What the player sees | Cost on the 610M | Effort | Risk | Files |
|---|-----------|----------------------|------------------|--------|------|-------|
| X1 | **One pass fewer**: fold `OutputPass` (tone map + sRGB) into the grade shader | Nothing | **Saves** one full-resolution HalfFloat pass: ~0.6–1 ms at High | 0.5 | Low: the grade must take linear HDR in and do ACES itself (copy three's chunk) | `noir-post.ts` |
| X2 | **Anti-aliasing**: SMAA (`SMAAPass`) on High, FXAA on Low (or nothing: the grain hides a lot). Not MSAA on the composer target (4× fill on a bandwidth-starved iGPU). Not three's `TAARenderPass` (it only accumulates a still camera) | Clean fence wire, lamp poles and roof edges; no crawling specular on the wet road | SMAA ~1–1.5 ms, FXAA ~0.4 ms at High. RTX: ~0.1 ms | 1 | Low | `noir-post.ts`, `graphics.ts` (an AA setting) |
| X3 | **Film LUTs**: bake the colour part of the grade (exposure curve, hue-keyed desaturation, split tone, contrast) into a 32³ LUT per look (night, blue hour, Whitlock, detective), apply with `LUTPass`'s method inside the grade; keep grain, dust, vignette and scratches in the shader. Looks can then be authored in an image editor from a screenshot | Same picture; later, better looks per map, made by eye | **Saves** the per-pixel `rgb2hsv` and curves: ~0.2–0.4 ms. One 3D texture fetch instead | 1.5 | Low: compare frame by frame against the shader before swapping | `noir-post.ts`, new `tools/textures/bake-lut.mjs` |
| X4 | **Camera motion blur** (depth reprojection with last frame's view-projection; needs A1), only during the dive, the sprint and the takedown camera | Speed in the action beats | ~0.6 ms while on, 0 while off. Low: off | 1.5 | Low | `noir-post.ts`, `third-person-camera.ts` |
| X5 | **Depth of field in cutscenes and talks** (half-res gather DoF, needs A1): the intro camera, comics, talk close-ups, detective mode's focus | Film-like focus on faces in talks | ~1–1.5 ms, only in those moments | 1.5 | Low | `noir-post.ts`, `intro-camera.ts`, `dialogue.ts` |
| X6 | **A cheaper, tighter bloom**: replace `UnrealBloomPass` (5 mips, separable blurs) with a 13-tap downsample / tent upsample chain (the Call of Duty method), 4 mips | A tighter glow, less of the "blur" the user found too strong | **Saves** ~0.3–0.6 ms | 1.5 | Low | `noir-post.ts` |

### 3.9 Performance enablers (what pays for the rest)

| # | Technique | What it does | Gain | Effort | Risk | Files |
|---|-----------|--------------|------|--------|------|-------|
| E1 | **Dynamic resolution**: measure GPU frame time (EXT_disjoint_timer_query_webgl2 where present, else rAF deltas), and move the render scale between 0.6 and 1.0 to hold 60 fps | The grain and bloom hide a 20% resolution drop; the player never sees a stutter | Up to 40% of fill cost, exactly when needed | 1 | Low: hysteresis so it doesn't pump | `game-engine.ts`, `graphics.ts`, `noir-post.ts` |
| E2 | **LOD for props and buildings** (`THREE.LOD`, levels from `gltf-transform simplify`/meshoptimizer or `decimate.py`) | Fewer triangles past 30 m | Whitlock and street views: −20–40% triangles | 2 | Low: pops, hidden by fog | `arena.ts`, `map/rooms/hy-props.ts`, `whitlock.ts` |
| E3 | **Impostors** (A6's cards; also far trees, far cars, the far shore) | Hundreds of far things in a few draws | Big on the roof views | (in A6) | | |
| E4 | **Zone visibility** in the Whitlock and the street, as the dock's slabs (`dock-cull.ts`) and the rooms already do: from each zone, a hand-listed set of what can be seen | Nothing drawn that can't be seen (her rooms from the street, the alley from the avenue) | −20–40% draws in those views | 2 | Medium: something missing from a set pops in; test from every climbable spot | new `map/whitlock/whitlock-cull.ts`, `arena.ts` |
| E5 | **`BatchedMesh` and instancing** for repeated props with varied transforms (crates, drums, pallets, windows, bins): one draw, still culled per instance | Nothing | Fewer draws where the merge can't reach (props that are tagged, hidden or swapped) | 2 | Low | `map/static-batch.ts`, `map/rooms/hy-props.ts` |
| E6 | **Occlusion queries** | — | three exposes none in WebGL2; E4 does the job by hand. **No** | — | — | — |

## 4. WebGPURenderer and TSL: worth moving?

three r0.187 ships `WebGPURenderer` (with a WebGL2 fallback backend) and TSL node materials. What it would give us:
compute shaders (particles and rain fully on the GPU, GPU skinning tricks), the node post stack (GTAO, SSR, TRAA, SSGI,
DoF, motion blur all built in and written to share passes), and a tiled-lights example that would end the light pool.

What it would cost:

- **Every custom shader rewritten in TSL**: 6 `onBeforeCompile` patches and 5 `ShaderMaterial`s (`height-fog.ts`,
  `interact-highlight.ts`, `map/dock/dock.ts`, `map/interiors.ts`, `map/night-sky.ts`, `map/road.ts`,
  `map/rooms/street-view.ts`, `map/static-batch.ts`, `story/torches.ts`), and the height fog replaces three's shader
  chunks wholesale, which node materials don't have. The noir grade, the bloom, slow-mo and detective mode move from
  `EffectComposer` to the node `PostProcessing` stack.
- **Where it runs**: Chrome and Edge on Windows have WebGPU; the Claude desktop pane is Electron and may not, and on a
  machine without it the fallback is a WebGL2 backend that is, today, slower than `WebGLRenderer` for the same scene.
- **Effort**: 15–25 days to parity, then the gains. Risk: high (every map, every look, every warm-up).

**Decision: stay on WebGL2 now.** Do Phases 1 and 2 on WebGL2: they don't depend on WebGPU, and most of them (KTX2, the
LUT, the depth texture, decals, particles as instanced GPU-animated meshes) carry over unchanged. In Phase 3, a
**two-day spike**: the dock's apron in WebGPURenderer behind a dev flag, measured on both GPUs. Move only if it is at
least as fast on the 610M and the pane supports it.

## 5. Not doing, and why

- **Real-time global illumination, SSGI, SSR, froxel fog, ray tracing:** each costs several ms on the 610M. Baked AO
  and bounce (L4), probes (L5), halos (A3) and lamp streaks (W1) give most of the look for almost nothing.
- **More real lights or more shadow-casting lights:** against the user's rule. The searchlight (L2) is the one
  exception, at 512², because the user asked for it.
- **MSAA on the composer target:** fill-rate bound on the iGPU; SMAA does better for less.
- **Parallax occlusion over whole facades:** offset parallax and baked AO instead.

## 6. Roadmap

Every item lands with: the Low setting named, a before/after `perf.run` on the dock's apron and the Whitlock's roof,
the draw-call budgets in `dock.spec.ts` and `whitlock.spec.ts` still held, and an "As built" note here.

### Phase 1: quick wins, mostly savings (about 10 days)

The first five items pay for the rest of the phase.

| Order | Item | Days | Net cost on the 610M (High) |
|-------|------|------|-----------------------------|
| 1 | A0 fog per-vertex fix | 0.2 | saves ~0.1–0.3 ms |
| 2 | X1 fold OutputPass into the grade | 0.5 | saves ~0.6–1 ms |
| 3 | X3 grade colour into LUTs | 1.5 | saves ~0.2–0.4 ms |
| 4 | M1 KTX2 for Hunyuan props and the canvas textures | 2 | saves VRAM 4–6×, bandwidth |
| 5 | P1 GPU rain, stopped by roofs | 1.5 | saves ~0.3 ms CPU |
| 6 | E1 dynamic resolution | 1 | holds 60 fps |
| 7 | A1 depth texture (enabler) | 0.5 | ~0 |
| 8 | L1 contact shadows under people and solids | 1.5 | +0.1 ms |
| 9 | L2 the searchlight's shadow (the user's report; under way today), then its casters layer | 0.5 | +0.3 ms, apron only |
| 10 | M6 instanced decals; none on invisible walls (the user's report) | 1.5 | saves draws |
| 11 | A3 fog halos, bloom down (the user's report on the blur) | 1 | +0.1–0.3 ms |
| 12 | W1 lamp streaks on the water | 1 | +0.1–0.2 ms |
| 13 | L3 moon shadow throttle (measure first) | 0.5 | saves up to ~1 ms |

Phase 1's sum on the 610M at High is about break-even, up to a saving of ~1.5 ms: roughly 1–2.5 ms saved by items
1, 2, 3 and 13, against ~0.8 ms spent by items 8, 9, 11 and 12. In return the game gains contact shadows, a
searchlight that casts shadows, halos and harbour reflections, and uses 4–6× less texture memory.

### Phase 2: the look (about 4 weeks)

1. **M2** PBR sets and baked normals for every painted prop (re-run the pipeline over `public/models/hy/`).
2. **M5 + W6** wet surfaces and rain ripples.
3. **W2 + W3** water that moves, foam at the piles and the hull.
4. **A6** the skyline and the living city round the Whitlock's roofs (the user's "go wild" on that view).
5. **P2–P5** splashes, smoke and steam, muzzle flashes, sparks, debris, casings.
6. **F2** breakables (crates, bottles, a pane), wired to the guards' hearing.
7. **F3** ragdoll joint limits, real gravity on the dead, active-ragdoll hits.
8. **C1–C4** skin, sheen, wet coats, eyes.
9. **M3** detail normals; **X2** SMAA/FXAA; **X6** the tighter bloom.
10. **E2, E4, E5** LOD, the Whitlock's zone visibility, `BatchedMesh` for repeated props.
11. **L6** light cards: the pool down to 6 / 3.
12. **A2** beams that land and carry mist.

### Phase 3: the big ones (about 5 weeks, each its own spec)

1. **L4** baked AO and bounce lightmaps (the Blender bake pipeline; rooms first, then the dock's warehouse, the
   Whitlock's interior, the street).
2. **L5** light probes for characters.
3. **C5** talking faces (jaw, visemes, blinks); **C7** character LOD.
4. **X4, X5** motion blur in the action beats, DoF in talks and cutscenes.
5. **A4** lamp light in the fog (High), **L7** depth-only AO (High), **W4** planar reflection (High), each only if the
   High budget on the RTX has room and Phases 1–2 left a visible gap.
6. **F4** a cloth coat for Thomas.
7. The **WebGPU spike** (§4).

## 7. How each step is measured

- The harness from spec 0035: `renderer.info.autoReset = false`, `info.reset()` once a frame, `perf.run(120, {gpu:true})`
  at four fixed views (Delancey's middle, the dock's apron facing the searchlight, inside Warehouse Seven, the
  Whitlock's top roof facing the city), on both GPUs.
- Budgets stay tests: the dock's and the Whitlock's draw-call and triangle specs, plus a new one per phase for VRAM
  (`renderer.info.memory.textures` and a sum of texture sizes) once KTX2 is in.
- Every item that changes the picture gets a before/after screenshot pair in `docs/specs/0056-shots/`.

## As built (2026-12-21): Phase 1

Measured on the RTX 5070 Ti Laptop (ANGLE D3D11) with the spec 0035 harness (frames stepped by hand, a `readPixels`
sync each frame, median of 120). **The AMD 610M was not measured**: it can't be picked from the browser pane here.
"Before" was 1920×1080 at DPR 1; most "after" runs came out at 2400×1350 (DPR 1.25, the game's cap), 56% more pixels,
so the totals aren't a like-for-like pair. The per-item A/B rows below are, since each toggles one thing in the same frame.

| Item | What landed | Low | Measured |
|---|---|---|---|
| A0 | `height-fog.ts`: world position from `transpose(mat3(viewMatrix))`, no `inverse()` per vertex | n/a | fix, no cost |
| X1 | `noir-post.ts`: ACES + sRGB inside the grade; no OutputPass; `toneMapped=false`, `needsSwap=false` | n/a | −0.1 ms at 2400×1350, −0.3 ms at 4800×2700 |
| X3 | The colour grade baked to a 32³ LUT (1024×32 HalfFloat strip, rebaked on the GPU only when detective/blue hour move); the exposure curve stays live | n/a | vs the maths: max 3 levels off, mean 0.07–0.28 (normal, adapt 0.6, blue hour); detective max 6 on 54 px. Frame time: no difference above the noise |
| M1 | (fork) 53 Hunyuan GLBs to KTX2 ETC1S via `prop-loader.ts`; 31 canvas textures baked to `public/textures/baked/` | n/a | VRAM 1184 → 770 MB (−35%) |
| P1 | `map/rain.ts`: GPU rain, world-wrapped in the vertex shader; stops under a 128² top-down depth map of the scenery (redrawn after 12 m) and the `dry` rects | half the streaks (`rainFull`) | inside the noise |
| E1 | `dynamic-res.ts`: EMA + hysteresis on GPU time (EXT_disjoint_timer_query_webgl2: available here), 0.6–1× of the pixel ratio | n/a (it is the Low path) | the timer reads; **a real drop under load not yet seen** |
| A1 | A DepthTexture on both composer targets (`post.depthTexture`) | n/a | no cost seen |
| L1 | `map/contact-shadows.ts`: instanced discs under the player, enemies and pedestrians (48 max), one merged mesh of bands round 380 solids at the dock | bands off, discs stay (`groundDetail`) | ≤0.1 ms (noise) |
| L2 | **Not changed.** At the apron the searchlight's shadow pass draws 10 meshes / 75k tris, 73.6k of them the two skinned men, who must stay in it. A casters-only layer saves nothing measurable and would lose the crane's lattice shadow | — | measured, skipped |
| M6 | `effects.ts`: blood and new bullet holes on two InstancedMeshes off a 1024² atlas (2 draws, was one per decal); none on invisible walls | n/a | 2 draws fixed |
| A3 | `map/halos.ts`: one Points draw of fog halos round the lamps, fading by fog transmittance; bloom strength 0.35 → 0.3 | n/a | 1 draw |
| W1 | `map/water-streaks.ts`: one instanced draw of lamp streaks on the river/dock water, hidden past 160 m from water | off (`groundDetail`) | 1 draw |
| L3 | The moon's shadow redrawn every other frame (and on a move of its 2 m step or a run); `autoUpdate=false` | (Low has no moon shadow) | −0.1 ms at 2400×1350, −0.3 ms at 4800×2700; map on vs off cost 0.1–0.4 ms |

Totals, gpu-synced median: apron 6.1 ms / 135 calls before (1080p) → 5.5 ms / 139 after (1350p); warehouse
6.6 / 160 → 7.7 / 168 (1350p); street and roof after-numbers not taken. Phase 1 is at break-even or better on the apron
**at more pixels**; the like-for-like 1080p rerun is still to do.

Shots in `0056-shots/`: `p1-before-*` / `p1-after-*` (apron, water, warehouse, roof, street/avenue), `l1-apron-off/on`,
`w1-before/after-quay`, `p1-rain-awning`, `m1-*`.

Left over:
- Restart the dev server so it serves `public/textures/baked/` (until then the canvas painters run as before).
- The 610M numbers; the 1080p after-run at all four views; dynamic resolution seen dropping under a real load.
- The searchlight can't have "PCF, not soft" on Low: the shadow type is renderer-wide.
- The pedestrians' discs read `pedestrians`' private `peds` array (that file was another agent's): give it a getter.
- The format-detection WebGL context in M1 could land on another GPU than the game's on a dual-GPU laptop.

## As built (2026-12-21): Phase 2, quick items (characters, AA, bloom)

Shader and material work only: no rig, skinning, bone, mesh or GLB was touched. Thomas, a thug (dock watchman) and a
pedestrian were watched idle, walking and running after each change; the skinned models animate as before.

| Item | What was done | Low |
|---|---|---|
| C1 skin | `character-look.ts`: one shared `onBeforeCompile` patch on every character's MeshStandardMaterial (Thomas, thugs, police, pedestrians, room people, diner GLBs). Skin is found from the albedo's colour (warm hue, mid saturation, bright enough), no mask texture. Wrap lighting per channel (0.18/0.11/0.08, warm terminator, kept low because the grade keeps red), skin roughness eased to 0.55, fine pore bump faded out by distance. | Pores off (`characterDetail: false`); mask and wrap stay (a few ALU). |
| C2 cloth sheen | Rim-weighted sheen on the non-skin parts (hats, wool coats), coloured from the albedo, in the same patch — not MeshPhysicalMaterial. | Same (cheap). |
| C3 wet | Coats and brims darken (×0.55 at full wet) and gloss up on up-facing parts while it rains outdoors. Reads `rainLevel` and `indoors` already in the engine; soaks in 25 s, dries over 90 s. Thomas and each thug have their own wetness, sheltered under any collision box roofing them (`roofOver`, one man per frame); pedestrians, room people and story figures share the street's; diner GLBs are always dry. | Same. |
| C4 eye glint | Small dark spots surrounded by skin within 8 m get roughness 0.12 (a catch-light from the scene's lights). A colour heuristic: no eye geometry. | Off. |
| X2 AA | `FinishPass` in `noir-post.ts`: grade (with the bloom folded in) then SMAA on High, FXAA on Low, into the same buffers as Phase 1. | FXAA. |
| X6 bloom | `bloom-chain.ts` replaces UnrealBloomPass: 4 mips from half res, 13-tap downsample (first level 4 high-passed taps), 3×3 tent upsample, added in the grade. Strength 0.5 / spread 1.5 was needed to match the old glow on lamp glass; measured ring by ring it is at or under the old glow everywhere and well under it past 20 px (tighter, not stronger). | Same chain. |

Measured (RTX 5070 Ti Laptop, GPU timer queries, post passes only, median): 1280×720 bloom 0.154 ms (Unreal 0.214),
grade alone 0.024, +FXAA 0.053, +SMAA 0.156; 2400×1350 bloom 0.178 (Unreal 0.211), grade 0.086, +FXAA 0.123, +SMAA 0.24.
Whole frame at 2400×1350, Whitlock avenue, GPU-synced median: before 4.2 ms / 79–81 calls, after 4.3–4.4 ms / 76 calls
(within noise); programs +1. Not measured: the AMD 610M (can't be picked from the browser pane).

Shots (`0056-shots/`): `p2c-thomas-face-before/after`, `p2c-thomas-run`, `p2c-thug-before/after`, `p2c-thug-walk`,
`p2c-ped-before/after`, `p2c-ped-walk`, `p2c-bloom-before/after-avenue`, `p2c-aa-none/smaa/fxaa-awning`. The skin change
is subtle at play distance by design (noir look kept).

Left over:
- `devStart` soon after a reload can put primitive enemies down before the thug library loads (older race, not this work).
- The eye glint is a heuristic; real eyes need eye meshes (a model job).

## As built (2026-12-21): Phase 2, quick items (water, wet, lights)

All material work is shader chunks on existing materials (no new materials: Whitlock stays at 39/40). Materials are
*marked* when built (`markSurface`) and patched after `mergeStatic` (`applySurfaces`), since static-batch won't merge a
material with its own onBeforeCompile; each patch calls the prototype's onBeforeCompile first (height fog).

| Item | What landed | Low | Measured (1024×768, DPR 1, gpu-synced median, 5 A/B pairs) |
|---|---|---|---|
| M5 + W6 | `map/wetness.ts`: one wet chunk for road, curbs, slabs, cobbles, quay, the arena ground; a tileable 18 m puddle mask (pools grow as it gets wetter: mirror roughness, flat normal); rain rings (one 256² RGBA texture, two layers, Lagarde) in pools, puddles, the street river and the dock water; dry under roofs (rain.ts's roof depth map, now exported via `rain.roof`). Wetness eases toward clamp(rain×2.5): wets at 0.25/s, dries over ~90 s to a damp floor 0.12 | rings off (`wetHigh`, uniform: no recompile); darkening and pools stay | the High extras on vs off (rings, second flow, swell, detail): street −0.1, apron 0.0, water −0.3 ms (noise). The base chunk itself was not isolated |
| W2 + W3 | Dock water: two flow normals from world xz (the old offset scroll removed), a two-wave swell on a welded grid (2.5 m cells from the quay out to z 24, faded 8 m at the edges), foam lace from the known solids (quay edge, piles, hull: moves with `setBoat`) cut by the flow map, and a shade by the wall/under the pier | swell and second flow off | in the row above |
| M3 | `map/detail-normal.ts`: one shared 128² tileable grit/chip normal map, projected from the face's main axis, faded 6–12 m, on brick, stone, slabs, cobbles, road, curbs | off (`detailOn`) | in the row above |
| L6 | `map/light-cards.ts`: a wall splash card per lamp facing a wall within 6 m (ray against the collision boxes), multiplicative blend shaped like a point light on a wall, weighted by `1 − pool.weightOf(light)` so it hands over to the real light without a pop, fog-faded, 27 cards in one instanced draw. Light pool 8 → 6 High, 4 → 3 Low (`graphics.spec.ts` updated) | pool 3 | cards on vs off −0.3 ms, pool 6 vs 8 −0.1 ms (both noise); +1 draw |
| A2 | `map/beam-mist.ts`: slow 2-octave 3D value noise through the searchlight and the guards' torches, and a soft landing over the ground under them | mist off (`beamMist`) | mist on vs off −0.2 ms at the apron (noise) |

A2 does **not** use the scene depth: `post.depthTexture` is attached to the target the main pass draws into, and
sampling it there is a feedback loop (measured: GL_INVALID_OPERATION, 1282, every frame). The beams land on the
ground plane under them instead (y 0 for the searchlight, feet ≈ hand − 1.05 m for a torch). A beam that crosses a
wall still cuts into it; a real soft landing needs a depth copy (or the beams drawn after the scene) in noir-post.ts.

Budgets: dock.spec 70k tris a zone holds (the swell's fine region was cut from z 46 / 2 m cells to z 24 / 2.5 m to get
the lanes zone under it); whitlock and whitlock-diner unchanged. Lamp streaks lifted 0.1 m to sit over the swell.

Shots in `0056-shots/`: `p2-before/after-street`, `-water`, `-piles`, `-pier`, `-walls` (cards: subtle warm splashes
behind the far lamps; the real lights splash little too), `-beam` (mist off/on), `p2-after-hull`, `-quay`,
`-quaywall`, `p2-rings-close`, `p2-rings-puddle`.

Left over:
- The torches' beam shader compiles and links (checked in the browser) but was not seen in game (chapter 3's alley).
- A depth copy for real soft beam landings (noir-post.ts hook).
- The wet chunk's own cost was not isolated (toggling it needs a recompile); all the A/Bs above are within the noise.
- Drying was checked in the unit test, not watched in game.
- `story-dressing.ts`'s river offset animation is now unused (left in).

## As built (2026-12-22): WebGPU trial

**Verdict: not yet.** WebGPU runs in the pane, and Draco, KTX2 and skinning work there unchanged. But for the same scene
it costs about three times the CPU of `WebGLRenderer`, compiles more slowly and gives the GPU no gain worth having. The
port has also grown since §4. Nothing in the game was changed.

The trial is in `tools/webgpu-trial/` (plain JS, outside the game's build, tsc and lint; bundles built in memory). Run
`node tools/webgpu-trial/server.mjs`, then open `http://localhost:4310/?v=webgl`, `webgpu` or `fallback`.
The scene is the game's own `buildDock` (read-only) from the apron's start: 12 skinned men at about 40k triangles each, six
pool lights, the moon's 2048² map, FogExp2, then bloom, a grade and SMAA. That is **176 draws and 1.03 M triangles** in
every variant: more than the 140 draws aimed for, and far more skinned triangles than the real apron. Left out on every
side: the `onBeforeCompile` patches, the raw ShaderMaterials and the searchlight's shadow.

**What the browser has.** Pane: Electron, Chromium 156, `navigator.gpu` present, adapter NVIDIA "blackwell" (the RTX
5070 Ti), with timestamp queries and BC textures. **The AMD 610M can't be reached**: `low-power` returns the RTX for WebGPU
and for WebGL, in the pane and in the user's Chrome 158. Chromium logs that it ignores the hint for WebGPU on Windows
(crbug.com/369219127). Reaching it would take the Windows per-app graphics setting, which is the user's to change.

**Frame times** (ms, 1920×1080, DPR 1; medians of 3 to 4 page loads, each 3 sets of 120 to 150 frames):

| | WebGLRenderer | WebGPU | WebGPURenderer on WebGL2 |
|---|---|---|---|
| Script in the draw call (`performance.now`, 5 µs steps) | 0.75 | 1.8 | 1.7 |
| Frames sent back to back, wall time each (animation included) | 1.2 | 3.5 | 2.1 |
| CPU of page + GPU process, all threads (process times, 2 runs of 3 s) | 2.3–2.5 | 7.1–7.7 | 5.0–5.2 |
| GPU, timestamps | 0.81 | 0.72 | not usable |
| Back to back at 320×180 / 3840×2160 (one load) | 1.2 / 2.5 | 3.5 / 3.4 | 1.8 / 3.7 |
| GPU at 3840×2160 (one load) | 2.5 | 2.4 | not usable |

- WebGPU's back-to-back time doesn't move with the resolution, so the CPU is the limit, much of it in the GPU process.
- The GPU gap is too small to claim: WebGL is one query round the frame, WebGPU a sum of passes in 0.07 ms steps.
- The fallback's timestamps (4–6 ms) exceed its own whole frame, so they are discarded.
- Render bundles over 82 still meshes: script 1.7 → 1.6, back to back unchanged (one load, within noise).
- WebGPU at 3.5 ms still fits 60 fps here. The concern is a weaker CPU and the game's own work on top.

**First frame** (shader compile included; medians of 4 loads. Cold: a tiny constant, new each load, in every scene
material and the grade, so the shader cache misses; the bloom, SMAA and WebGL shadow shaders could still be cached):

| | WebGLRenderer | WebGPU | WebGPURenderer on WebGL2 |
|---|---|---|---|
| Cold | 1.9 s (one run 3.0) | 2.9 s | 3.7 s |
| Warm | 0.26 s | 1.5 s | 0.47 s |
| Cold, with `compileAsync` first, as the game does (3 loads) | 0.6 s | 3.5 s | not measured |
| Creating the renderer | 0.02 s | 0.3 s | 0.01 s |
| Bundle, minified | 0.95 MB | 1.21 MB | same file |

**The picture** (`0056-shots/p3g-webgl`, `-webgpu`, `-fallback`): the men, textures, shadow, fog and grade match by eye.
**One real difference: `Points` are 1 pixel on both WebGPURenderer backends**, so the lamp halos and the far shore's
lights vanish; they would have to become instanced sprites. Skinning was compared on one frame, not watched in motion.

**The port today:**
- 11 `onBeforeCompile` patches (§4 said 6): `character-look`, `effects`, `height-fog` (on the Material prototype),
  `interact-highlight`, `contact-shadows`, `interiors`, `plain-batch` (added today), `rain`, `wetness`, `whitlock-diner` ×2.
  WebGPURenderer ignores them without a word.
- 18 `ShaderMaterial`s (§4 said 5): `bloom-chain` ×2, `noir-post` ×3, `dock`, `halos`, `light-cards`, `night-sky`, `road`,
  `street-view`, `water-streaks`, `whitlock-city-streets` ×2, `whitlock-skyline` ×3, `torches`.
- About 1,600 lines of GLSL (a pattern count, so approximate), plus the EffectComposer chain, `GpuTimer`, the WebGL
  probe in `baked-textures.ts`, and the `Points`. `three/webgpu` has no `ShaderChunk`, `UniformsLib` or `UniformsUtils`,
  so `height-fog.ts` and `dock.ts` can't run as they are.
- Estimate: **25–35 days** to parity (a judgement from those counts; §4 said 15–25). It grows with each new patch.

**What would change the answer:** a three release where this page's WebGPU column comes within about 1.2× of WebGL's; or a
feature the game must have that needs compute (thousands of simulated particles, tiled lights); and, either way, a 610M
number. Until then, keep new effects in small shared GLSL helpers, and re-run this page at each three upgrade.

**Not measured:** the 610M; the fallback's `compileAsync` (it polls with `requestAnimationFrame`, which doesn't fire while
the pane is hidden); frame pacing on screen (frames were stepped by hand, pane hidden); the game's own patched shaders.

## As built (2026-12-22): speed savings and C7

The brief: fewer draws and triangles, nothing a player can see. The street (Delancey) turned out to be far the worst
map, so most of the work went there. Measured on the RTX 5070 Ti, 1024×768, the old build (311ca74, served beside the
new one) and the new at the same camera spots, one after the other. The weak machine (Radeon 610M) was **not** measured.

**E5, the street's batches.** `map/static-batch.ts` now also:
- takes boxes with a material a face apart (they were left out of every batch: 210 draws);
- folds the plain colours into one draw a cell (`map/plain-batch.ts`: three's own standard material, its numbers looked
  up in a small table by a vertex attribute). Numbers are copied when folded: a material something changes later must be
  in `keep` (the flickering lantern and the subway's bulb are, checked by watching 673 materials over 900 frames);
- casts with one positions-only mesh a cell, on a layer only the moon's shadow camera sees (`MOON_CASTERS`).

`map/share-materials.ts` makes the seventeen storefront files' copies of the same brass, stone and iron one material
(byte-equal textures only); `mergeInteriors` does the same for their lit windows. The ferry, the subway entrance and
every rock pile (5 draws each, all three maps) are batched too.

**E4, the Whitlock.** `map/whitlock/whitlock-cull.ts`: inside her flat the avenue, the alley and the neighbours' roofs
are drawn only while one of the windows on that side is in view (what goes still casts: the back wall keeps the moon
off her floors); from the fire escape the avenue only where a back window and a front one line up. The whole map is
hidden from Delancey and the dock. The diner goes from the back half of the roofs.
Checked by drawing each zone in a flat colour, everything shown, and counting the pixels of any zone the rules had
hidden, 15,888 views (flat, landings, alley, mouth, avenue, three roofs; 12 turns, two pitches). It also found
holes the old rules had, now shut: roof dressing missing from the upper landings (up to 3.6% of the picture) and the
alley missing down its mouth (1.4%). Left: at most 0.13% of a view (a tank's tip from the avenue).
The roofs otherwise need every zone at some turn: no gain there. The street got no distance cull: not needed now.

**C7 and E2, far models.** `index-lod.ts`, `tools/index_lods.cjs`: a far model is only a second list of triangles over
the near one's **own vertices** (`public/models/lod/*.lod`, 2 MB for them all, made with meshopt). Same skeleton, bind
matrices, weights, UVs, material: skinning can't differ, nothing recompiles, no GLB is touched. If a model is
exported again its .lod no longer matches (three vertices and the count are checked) and it is drawn in full: run the tool.
- Thugs, the patrolman, the pedestrians out of doors: 40k → 12k past 25 m (`BODY_FAR`), near again at 23 m; counted by
  the lens, so aiming down a long one brings the near model back. Thomas, the dogs and indoor people: untouched.
- Cars on Delancey: 24k → 4–6k past 30 m (`CAR_FAR`).
Compared side by side at 4 m, near and far (`p2s-c7-*`): idle, walk, run, death clip, a ragdoll, a sitter, a car.
Not done: her furniture (60k of radiators, 60k of chairs) is never 30 m away; the shops' ironwork.

| main draws / main triangles / all draws / CPU ms / CPU+GPU ms | before | after |
|---|---|---|
| street, west end | 1080 / 896k / 1353 / 7.3 / 9.3 | 497 / 763k / 551 / 3.8 / 5.2 |
| street, middle, east | 751 / 450k / 1076 / 5.0 / 7.0 | 334 / 593k / 406 / 2.9 / 4.8 |
| street, middle, west | 672 / 655k / 1014 / 5.2 / 7.1 | 328 / 562k / 404 / 3.2 / 4.8 |
| street, east end | 987 / 879k / 1289 / 6.4 / 7.9 | 465 / 705k / 540 / 3.7 / 5.0 |
| street, middle, north | 284 / 238k / 611 / 3.0 / 4.0 | 181 / 494k / 259 / 2.0 / 3.8 |
| dock, road | 194 / 265k / 234 / 1.8 / 2.8 | 158 / 237k / 198 / 1.7 / 2.9 |
| dock, lanes | 167 / 151k / 213 / 1.6 / 3.4 | 139 / 151k / 185 / 1.7 / 2.8 |
| dock, apron | 144 / 155k / 200 / 1.9 / 3.2 | 132 / 155k / 188 / 1.8 / 2.9 |
| dock, apron looking west | 183 / 273k / 236 / 2.1 / 3.6 | 155 / 245k / 208 / 2.0 / 3.1 |
| Whitlock, avenue east | 120 / 296k / 145 / 1.6 / 2.8 | 104 / 268k / 129 / 1.7 / 3.1 |
| Whitlock, alley east | 80 / 158k / 101 / 1.2 / 2.0 | 64 / 130k / 85 / 1.1 / 2.1 |
| Whitlock, top landing west | 103 / 402k / 131 / 1.4 / 2.4 | 87 / 341k / 110 / 1.3 / 2.5 |
| Whitlock, living room west | 118 / 524k / 147 / 1.3 / 2.4 | 110 / 524k / 139 / 1.4 / 2.6 |
| Whitlock, bedroom, turned to the back | 97 / 366k | 70 / 316k |
| Whitlock, roof south | 95 / 220k / 125 / 1.5 / 2.6 | 95 / 220k / 125 / 1.6 / 2.8 |
| Whitlock, Mercantile roof west | 153 / 268k / 183 / 1.8 / 2.8 | 133 / 240k / 163 / 1.8 / 3.0 |

In the middle of the street more triangles are drawn than before (bigger batches are culled less finely): the draws
saved are worth more, on this machine. **The Whitlock's and the dock's frame times did not improve**
(noise, ±0.3 ms): fewer draws there buy room, not speed, on this card.
Stalls: walking every Whitlock zone for the first time compiles 8 programs late, four or five of them 200–480 ms, **much
the same ones before and after**: not from this work, and worth a look in the warm-up.

Budgets: unchanged. The spec's worst Whitlock views did not get enough cheaper to tighten its limits (not tried in detail); a bigger
skyline should watch the landings and the avenue's ends first (whitlock.spec's 160k triangles, 110 draws).

## As built (2026-12-22): particles (P2 to P5)

Code: `particles.ts` (pools, atlas, light), `soft-layer.ts` (the pass), `effects.ts`, `map/rain.ts`, `map/smoke-sources.ts`.
Shots: `0056-shots/p2p-*`.

- **Soft layer**: smoke, flashes, sparks, tracers, the searchlight's and the torches' beams are drawn after the scene, into
  its colour, reading its depth (no depth bound while they draw, so no copy and no feedback loop). They fade where they
  meet a wall. Nothing shown in it: the pass does nothing.
- **P2**: 420 splash spots in 22 m round him (Low 160), all in the vertex shader, placed by the roof map: droplets on street,
  roofs and cars; a small ring only above 0.3 m, since the wet shader rings the ground. The roof map now takes meshes
  with several materials too.
- **P3**: 60 puffs at most (Low 28), lit by the six nearest pool lamps, never over two fifths of the view's height. Every other
  manhole on Delancey, two at the dock, two on the avenue, four roof vents, the Marigold's funnel (her sprites are gone),
  smokers' cigarettes and breath, the barrel after a shot.
- **P4**: three star shapes in the atlas, turned and scaled at random; a tongue ahead; two more off the Thompson (High
  only). The old light stays.
- **P5**: sparks that bounce once; chips and dust by surface (`Aabb.surface`, set by the maps' box builders: looks and the hit
  sound only); 48 casings and 56 chips at most, one bounce, the tink when a case lands (it was a timer).
- **Clock**: rain and particles follow the world's: held behind a pause or a page, a quarter speed when tested at 0.25.
- **First shot**: 215 ms before, 29 to 40 ms after. Three faults in the warm-up, all older than this work: shaders were compiled
  for the screen, not the scene's target; a part's own lights were counted twice; and `PCFSoftShadowMap` turns into
  `PCFShadowMap` at the first frame, so everything was built again. Programs 476 before, 406 after; firing builds none.

| Delancey, west end, 1024 x 768 | before | after |
|---|---|---|
| idle, draws | 152 | 148 to 157 |
| firefight, draws, median (max) | 148 to 155 (165) | 130 to 159 (162) |
| idle, ms, median of each run | 4.9 | 4.5, 5.1, 9.1, 7.8 |
| firefight, ms, median of each run | 5.6 to 5.9 | 5.0 to 8.6 |

The times moved more between runs than anything here costs (other work was on the machine). Switched on and off by turns in one
run: the particles' draw and the splashes each within 0.4 ms, which is the noise.

## As built (2026-12-22): the skyline

A6. What was there already: real blocks to 205 m, the streets and their traffic, the El, a bridge, three searchlights,
chimney smoke. What looked wrong from the roofs: past 205 m one ring of drawn boxes, nearly lost in the fog; far
blocks paler than the sky behind them; speckle inside some windows; the cross streets ending in nothing.

- **The far city**, `map/whitlock/whitlock-far-city.ts` (in the old ring's place): 36 original buildings and roof lines
  modelled and rendered in Blender (`tools/blender/skyline_cards.py`, Cycles on the CPU, two minutes for all), each at a
  slant, in one 2048² atlas of masks (wall light, windows lit all night, windows that come and go, outline):
  `public/textures/baked/whitlock_far_city.ktx2`, UASTC, 1.2 MB, about 5.5 MB on the GPU. The cards stand at 250 m to
  1 km in three rows, drawn at the far plane as the sky is, far ones first. Midtown in the west, downtown in the south,
  a landmark tower at the end of each cross street, a great bridge in the gap to the east.
- **Life**, in the shader: windows on 45–185 s clocks, masts' red lamps, the bridge's lamps and cars, two trains over it,
  smoke off the power house, the brewery and the works.
- **The haze** (`FOG_K`, every city shader): the scene's fog to 80 m, thickening ever slower past it, its colour the
  night sky's at that height. Blue hour and detective mode checked: both follow.
- Also mended: the speckle (a seed not quite whole between vertices); sills and piers on the near blocks; the
  searchlights a quarter dimmer; the city now stays up along the whole avenue (`whitlock.ts`), as its towers popped in
  and out at x 18 and 70 over the rows' ends. Tanks' lids lost their empty triangles.
- Low (`farCityFull`): two thirds of the near and middle rows' separate buildings go.

One draw and one material, as the ring was; 852 triangles for 192. With it shown and hidden in turn, 60 frames each
(RTX 5070 Ti, 1024×768): 0 to 0.1 ms once settled. Not measured on the 610M.

| all draws / triangles / ms | before | after |
|---|---|---|
| Whitlock roof, east | 119 / 219k / 3.7 | 120 / 220k / 5.6 |
| Whitlock roof, south | 109 / 227k / 4.4 | 110 / 228k / 4.7 |
| Whitlock roof, west | 113 / 230k / 4.6 | 114 / 230k / 5.0 |
| Mercantile roof, west | 147 / 222k / 4.7 | 148 / 223k / 5.4 |
| top landing, west | 99 / 233k / 4.1 | 100 / 234k / 4.4 |
| cross street, north | 68 / 126k / 4.3 | 69 / 126k / 4.3 |
| avenue, x 30, west | 81 / 263k / 4.3 | 88 / 276k / 5.3 |

The two builds were timed apart, with other agents' work landed between: the times are only roughly comparable.
Late shaders: walking 13 Whitlock views for the first time now builds next to nothing (two unnamed programs, 15 ms; the
worst first frame 41 ms). The 200–480 ms stalls went with the warm-up fix made with the particles; nothing more done.
If the atlas can't be had, a plain one is painted (`paintAtlas`, not seen in game).

## As built (2026-12-22): light probes and camera blurs

L5, X4 and X5.

**Light probes** (`map/probes.ts`; the light goes in through `character-look.ts`, for Thomas, thugs and walkers)

- A grid a map (street 4 m, dock 3 m, Whitlock 2 m), one probe on each floor there is to stand on. A probe keeps which lamps it sees
  past the walls and how open its sky is, not a finished colour. Each person's light is summed every frame from the lamps
  as they are, less whatever the light pool already gives: a lamp the pool leaves out counts, one it lights isn't
  counted twice, one shot out stops (thug under one: 1.33 to 0.05 the next frame).
- Probes in walls are pushed out or left unused. On Whitlock her lamp reaches her flat only, not the pavement, bedroom,
  kitchen, landings or roofs. Where no probe reads (inside a car, say) a person keeps their last light.
- Eased at 5 a second. Walking Delancey past three lamps, the largest step in one frame was 0.011 on a range of 0.1 to 0.5.
- Baked in 6 ms slices behind the title: street 52 ms, dock 19 ms, Whitlock 41 ms; 3422 probes. To sample again after a
  change to the lamps or walls: `probes.sample(map)`.
- CPU 2 to 24 µs a frame. The shader's own GPU cost was not measured apart. No light, draw or program added per person.
- It is a small change by design: clearest on far thugs under lamps the pool leaves out; in dark lanes almost none.
  "In shadow" for stealth is untouched.
- Not covered: Hart in the car, people in rooms (all their lamps are real), things held in the hand, the dock's searchlight.

**Camera blurs** (`camera-blur.ts`: one pass at half size, after the soft layer, before bloom; High only)

- Motion: in a dive, a takedown, the first 0.45 s of slow motion, and at 0.3 in a run. From the camera's movement and the
  depth, so walkers and cars don't smear by themselves. Thomas is kept sharp. Not across a cut, not while paused.
  "Motion blur" in the Graphics settings turns it off.
- Depth of field: in talks and on the opening flights, only behind the face (nothing near is blurred), gone about 0.3 s
  after the talk and at once if he aims. Flights get half of it, and none while Thomas is behind or right under the camera.
  A talk against a wall hardly shows it (the vagrant, the officer): there is nothing far behind them.
- Left out: near blur, detective focus. The dock has no talk to try it on.
- Tested at both ends of dynamic resolution; built in the warm-up, so a first dive makes no new blur program.

| blur pass, GPU ms (RTX 5070 Ti) | off | motion | depth of field |
|---|---|---|---|
| 1280 x 720 | 0 (skipped) | 0.03 | 0.03 |
| 2400 x 1350 | 0 (skipped) | 0.10 | 0.12 |

Not measured on the 610M (Low has no blurs, but has the probes). Shots, off | on: `p3p-*`, `p3b-*`. The stiff-armed thug in the
Whitlock ones is a stand-in put there for the picture, which no level script was moving; the takedown one has no victim.

## As built (2026-12-22): shop interiors

Morelli & Sons, Pierce & Hart, the Last Call and the Riverside: behind the street glass stands the room he walks into
(`map/shop-interiors.ts`). Other shops and the windows upstairs keep their photos, and so do these four without the atlas.

- Each room is taken once, offline, in two parts. Its **shell**: walls, floor and ceiling, each square on. Its **relief**:
  what stands free in it (counters, columns, people), with the distance in the alpha, from 3 or 4 places along the pavement (14 in all).
  The shader walks the eye's ray past the relief nearest the camera, then to the shell.
- The rooms are narrower than some fronts, and doors are off the middle, so each window has a `shift` along the room. Nothing is stretched.
- One atlas, 2048 x 3840, 1.8 MB to load (about 10 MB on the card). One material; windows still merge by street cell. No lights, no
  render to texture in play. 44 steps on High, 22 on Low.
- Cost, timed with the shop glass drawn and hidden (High, 1600 x 900, RTX 5070 Ti): 0 to 0.9 ms a frame. Not measured on the 610M.

**To take the pictures again** (after any change to one of the four rooms, or to the views): in `shooter`, with the dev server up, run
`node tools/textures/bake-shops.mjs`, then open `http://localhost:4200/?shopbake`. In a minute or two the tool says the size and ends. Reload.
All four are taken each time. If the layout changes and the pictures are not retaken, the old photos come back.

Limits: the rooms are still (the people in them don't move, and a room shows as it was when taken). Very near things seen at a slant have
slightly rough edges; halfway between two places the picture changes over in a narrow band of grain. Shots: `p4i-<store>-{front,left,right}-{before,after}`,
`p4i-<store>-room` (the real room), `p4i-hotel-other-after` (the pianist).
