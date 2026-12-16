# 0035 — Performance audit (static pass)

Status: static audit, no code changed. Every finding below is a **suspect** until the live measurement next to it
confirms it. Line numbers are from 2026-12-16. Other agents were editing at the time, so a line may have moved.

Paths are relative to `src/app/features/game/engine/`.

## Context

- The user's complaint: "The game is starting to get laggy." The machine was described as a slow-ish laptop.
- **Hardware.** `Win32_VideoController` lists two GPUs:
  - **NVIDIA GeForce RTX 5070 Ti Laptop GPU**, a strong discrete GPU;
  - **AMD Radeon 610M**, a 2-CU integrated GPU that is very weak.

  If the browser is running on the 610M, that alone explains the lag (suspect #1).
- **Frame budget.** 16.7 ms (60 fps). The game is fill-rate and light heavy, so GPU time is the first thing to measure.
- **Angular.** Angular 22 runs zoneless: there is no zone.js in `package.json` or `app.config.ts`. `setAnimationLoop`
  does not trigger change detection by itself. Change detection runs only when a signal that a template reads
  changes (see suspect #7).
- **three.js `renderer.info`.** With `EffectComposer`, `renderer.info.render` is reset on every `render()` call.
  `E.renderer.info.render.calls` read on its own therefore shows only the last full-screen pass (about 1). Set
  `E.renderer.info.autoReset = false` and call `E.renderer.info.reset()` once per frame. The harness does this.

## Ranked suspects

Cost estimates assume 60 fps on the current GPU.

### 1. The browser is probably on the AMD 610M iGPU, not the RTX 5070 Ti — cost: HIGH (3–10× GPU time)

- **Where:** `game-engine.ts:193`, `powerPreference: 'high-performance'`. This is only a hint. Windows hybrid graphics
  (and MSI's "Hybrid/MSHybrid" mode, or running on battery) can still give Chrome, Edge or the Claude pane the iGPU.
  Every other GPU item in this list is roughly 5× worse on the 610M.
- **Fix:**
  - Windows Settings → System → Display → Graphics: set the browser or app to "High performance".
  - Or, in MSI Center, set the GPU mode to discrete.
  - Plug the laptop in.

  There is no code risk.
- **Confirm:**
  ```js
  const gl = E.renderer.getContext(); gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  ```
  "AMD Radeon(TM) 610M" means it is the iGPU. Also check `chrome://gpu` in the same browser.

### 2. ~20+ real-time point lights, never culled, and still on indoors — cost: HIGH (fragment shading)

- **Where:**
  - 19 street lamps (`map/props.ts:91` `lamp()`, intensity 38, distance 22, from `LAMPS` and `AVENUE_LAMPS` in
    `map/layout.ts:325`), plus `hangingLamp()` lights (`props.ts:110`).
  - `map/subway.ts:263`, `:314`.
  - The muzzle `flashLight` (`effects.ts:44`, always in the scene, intensity 0 between shots).
  - The train headlight `SpotLight` (`arena.ts:243`) and the ambush car `SpotLight` (`story/chapter1.ts:2011`).
  - Every room adds 3–10 more lights (`room-kit.ts:342 addLight`), shown only while you are in it.

  three.js's forward renderer loops over **every visible light for every fragment of every MeshStandard or Lambert
  material**. It does no distance culling, and intensity 0 still costs. `arena.setRoom()` (`arena.ts:375`) turns the
  moon off but leaves the street group and all street lamps visible. Indoors you therefore pay for the street lights
  plus the room's lights.
- **Fix:**
  - (a) Hide the street lamps' `PointLight`s (`visible = false`) in `setRoom(room !== null)`. This is safe because
    nothing on the street is drawn from inside a room.
  - (b) Outdoors, keep a fixed pool of about 6–8 real lights moved onto the nearest lamps. A constant count means
    shaders don't recompile. The far lamps keep their emissive lantern and the `glowPool` decal they already have.
- **Risk:**
  - (a) none;
  - (b) medium: far facades lose their warm lamp spill. Fade the light in by distance so lights don't pop.
- **Confirm:**
  ```js
  const L=[]; E.scene.traverseVisible(o=>o.isLight&&L.push(o)); L.length
  ```
  For an A/B test, hide the far lamps, wait 2 frames for the recompile, then `perf.run(120,{gpu:true})`:
  ```js
  L.filter(l=>l.isPointLight&&l.getWorldPosition(new THREE.Vector3()).distanceTo(E.camera.position)>30).forEach(l=>l.visible=false)
  ```
  If `THREE` isn't global, use `E.camera.position.clone()` arithmetic.

### 3. Moon shadow: 4096², PCFSoft, a static 220 m frustum, re-rendered every frame even indoors — cost: HIGH

- **Where:**
  - `arena.ts:105-112`: `mapSize 4096×4096`, ortho ±110 m, so the whole street is one shadow camera.
  - `game-engine.ts:195-196`: `PCFSoftShadowMap`.
  - `kit.ts:59` `place()`: defaults to `castShadow = true`, so nearly every street mesh (curbs, trim, sign bits,
    lamps, crates) is drawn a second time into the shadow map, every frame.
  - `arena.ts:377`: indoors sets `moonLight.intensity = 0` but leaves `castShadow = true`. three.js still renders the
    shadow pass.
  - Also shadow-casting point lights: office (1024² cube = 6 passes), and the bar, flat, hotel and hotel3 (512² cubes).
    Each point shadow re-renders its room 6×.
- **Fix:**
  - (a) `moonLight.castShadow = !on` in `setRoom`. There is no visual change.
  - (b) A 2048² map with a ±40 m frustum that follows Thomas, with texel snapping. This keeps the same texel density
    or better.
  - (c) Make `place()` default to `shadow: false` for small or flat parts. The shadow then comes from buildings,
    people and cars only.
  - (d) Use `PCFShadowMap` instead of soft.
- **Risk:**
  - (a) none;
  - (b) low, but the far street gets no moon shadow;
  - (c) low to medium, art-checked;
  - (d) low (harder edges).
- **Confirm:**
  ```js
  let c=0; E.scene.traverseVisible(o=>o.isMesh&&o.castShadow&&c++); c
  ```
  Then compare `perf.run(120,{gpu:true})` before and after:
  ```js
  E.scene.traverse(o=>{if(o.isDirectionalLight)o.castShadow=false})
  ```
  Allow 1–2 frames for the recompile. Indoors, the cost shows up as `shadowMap.render` time in the harness.

### 4. Pixel ratio up to 2, full-res half-float targets, and `antialias: true` that does nothing — cost: HIGH on the iGPU, MEDIUM on the RTX

- **Where:**
  - `game-engine.ts:193-194`: `antialias: true` and `setPixelRatio(min(dpr, 2))`.
  - `noir-post.ts`: `EffectComposer` targets are HalfFloat at full drawing-buffer size.

  The scene is drawn by `RenderPass` into a **non-MSAA** composer target, so the canvas's MSAA only antialiases the
  final full-screen quad. Its cost (an MSAA backbuffer plus a resolve) buys nothing. A 16" MSI panel at 150–200%
  scaling means 2.25–4× the pixels of DPR 1, for every lit fragment from suspects #2 and #3.
- **Fix:**
  - Set `antialias: false`.
  - Cap DPR at 1 (or 1.25), or add dynamic resolution that drops the ratio when frame time exceeds 18 ms.
  - If edges need AA, set `composer.renderTarget1/2.samples = 4` (WebGL2 MSAA RT), or add FXAA in the grade pass.
- **Risk:** low to medium. The image gets softer, but the film grain hides most of it.
- **Confirm:** `[E.renderer.getPixelRatio(), E.canvas.width + 'x' + E.canvas.height]`. Then compare with
  `E.renderer.setPixelRatio(1); E.resize(); perf.run(120,{gpu:true})`.

### 5. Post chain: four passes where two would do — cost: MEDIUM

- **Where:** `noir-post.ts:120-128`. The chain is:
  1. `RenderPass` (full res);
  2. `UnrealBloomPass` (5 mips, about 10 blur passes plus a composite; already at quarter base res via
     `setSize(.../2)`, which is fine);
  3. `OutputPass` (full-res tone-map and sRGB);
  4. the grade `ShaderPass` (full res, 3 taps for chromatic offset plus an HSV conversion).

  Steps 3 and 4 are two full-screen read+write passes at DPR 2.
- **Fix:**
  - Fold the ACES tone-map and sRGB conversion into `NoirShader`, and drop `OutputPass`. That saves one full-res pass.
  - Optionally cut bloom to 3 mips (`bloom.nMips` is fixed at 5, so this needs a subclass) or 1/4 res.
- **Risk:** low. The colour must match: compare screenshots before and after.
- **Confirm:**
  - `E.post.bloom.enabled=false` and then `E.post.grade.enabled=false`, with `perf.run(120,{gpu:true})` after each.
  - `E.post.composer.passes.length`.

### 6. Draw calls: the street and the rooms are mostly unmerged meshes — cost: MEDIUM–HIGH (CPU submit, doubled by the shadow pass)

- **Where:**
  - `kit.ts:46 place()` creates one `THREE.Mesh` per box, used throughout `arena.ts`, `buildings.ts`, `props.ts`,
    `road.ts` and the rooms. Merging or instancing exists only in `road.ts`, `avenue.ts`, `subway.ts`,
    `interiors.ts`, `hotel*.ts` and `street-dogs.ts`.
  - There are 16+ building glTFs, each with many sub-meshes.
  - Pedestrians clone their skinned scene per spawn (`pedestrians.ts:680`), so each has its own skeleton upload and
    draw calls.

  three.js costs roughly 5–20 µs of CPU per draw. 1,000 draws (scene plus shadow) is 5–20 ms.
- **Fix:**
  - At build time, merge static street parts per material with `BufferGeometryUtils.mergeGeometries`. Keep separate:
    shootable lamps, loose props, signs that change, and collider proxies (proxies are invisible and don't draw).
  - Use `InstancedMesh` for repeated lamp posts, bollards and crates.
- **Risk:** medium. Each prop's identity matters for shooting (`propKinds`, `looseProps`, the light hitboxes), so merge
  only purely decorative meshes.
- **Confirm:**
  - `perf.run(60)` prints draw calls and triangles per frame, with `autoReset=false`.
  - Count visible meshes:
    ```js
    let m=0;E.scene.traverseVisible(o=>o.isMesh&&m++);m
    ```

### 7. HUD signals rewritten 60×/s, and `slowMotion` always "changes" → change detection every frame — cost: LOW–MEDIUM

- **Where:**
  - `game-engine.ts:1053 pushSnapshot()` runs every simulated frame.
  - It builds a fresh `slowMotion: {…}` object, so `game-store.ts:121` `slowMotion.set(...)` never compares equal.
    `hud.html:70` reads `store.slowMotion()` unconditionally, so the HUD is marked dirty and zoneless change
    detection runs on **every** frame.
  - The same call also does:
    - `owned` → `arsenal.ownedIds()`, a new array, compared with `a.join() === b.join()` (two strings per frame);
    - `enemies.filter()`;
    - `pedestrians.talkPrompt()`, which builds a template string every frame when someone is near;
    - `lights.litAt()`.
- **Fix:**
  - Give `slowMotion` an `equal` function that compares its fields, or set it only when a rounded field changes.
  - Throttle `pushSnapshot` to about 15 Hz, except for ammo, health and aiming.
  - Cache the prompt string per pedestrian.
- **Risk:** none.
- **Confirm:** `perf.cd(1000)` counts HUD DOM mutations per second. Values near 60/s mean change detection runs every
  frame. Also check `perf.report()` → `pushSnapshot` ms. For the real change-detection cost, use the DevTools
  Performance panel → "Angular" track (Angular DevTools profiler).

### 8. Camera collision raycast against every collider, including all hidden rooms — cost: LOW–MEDIUM (CPU)

- **Where:** `third-person-camera.ts:67-69`, called every frame from `simulate` (and from `frame` in other states).
  `Raycaster.intersectObjects(arena.colliders)`:
  - walks the ground (`holedPlane`), every collision-box proxy, the lamp hitboxes and **every room's colliders**
    (`arena.ts:278`), even though rooms are hidden. Raycasts hit invisible meshes by design;
  - allocates intersection objects and sorts them.

  `bleed()` (`game-engine.ts:591`) does the same per shot, and also allocates `normal.clone()`.
- **Fix:** Pass only the active set of colliders: street colliders, or the current room's. Better, use the existing
  AABB slab test (`enemy.ts:137 segmentBlocked` against `arena.boxes`) to get a hit distance.
- **Risk:** low. Watch the ground and sloped surfaces, which are not boxes.
- **Confirm:** `E.arena.colliders.length`, `E.arena.boxes.length`, and `perf.report()` → `tps.update` ms.

### 9. Rain: CPU-animated, a full buffer upload every frame, running while hidden, allocating on respawn — cost: LOW–MEDIUM

- **Where:**
  - `map/rain.ts:24 update()` covers 2,600 segments, uploads 62 KB per frame, and runs from `arena.update` even
    indoors when `rain.mesh.visible = false`.
  - `respawn()` calls `positions.set([x,y,z,...])`, allocating an array about 3,700 times a second (GC churn).
  - The same pattern appears in each window view: `rooms/street-view.ts:248` `reset()` (700 drops per window),
    `:567` and `:693`. Those run only while their room is shown (`room-kit.ts:406`), which is good.
  - Overdraw from 1-px lines is small.
- **Fix:**
  - Return early from `update` when `!mesh.visible`.
  - Write the 6 floats by index instead of `set([...])`.
  - Best: move the fall into the vertex shader with a `time` uniform and `mod()`. That leaves zero CPU work and no
    upload.
- **Risk:** none or low.
- **Confirm:** `perf.report()` → `arena.update` ms, indoors and outdoors. The allocation churn shows in the DevTools
  Memory → Allocation sampling.

### 10. Hitch on every door: the light count changes, so every material recompiles — cost: MEDIUM (spikes, not steady)

- **Where:** `room-kit.ts:401-404 setLit()` toggles `light.visible`. `office.setLit` and `arena.setRoom` do the same.
  three.js's program cache key includes `numPointLights` and `numSpotLights`, and the shadow counts. Each room switch
  changes them, so every visible material gets a new shader program. The first visit also uploads that room's canvas
  textures (window views up to 2048 px wide, `street-view.ts:357`).
- **Fix:**
  - Keep a constant-size light pool across street and rooms; only move lights and set their intensity. This also
    solves #2b.
  - Or pre-warm each room configuration with `renderer.compileAsync(scene, camera)` behind the loading screen.
- **Risk:** low.
- **Confirm:** Read `E.renderer.info.programs.length` before and after walking through a door. A rise, plus a long task
  in the Performance panel, confirms it. Also `perf.run(1)` right after `E.setRoom('bar')` and compare.

### 11. Skinned crowds: dogs and room people always animate, and walkers leak bone textures — cost: LOW (leak grows)

- **Where:**
  - `map/street-dogs.ts:532 update()` calls `mixer.update` and the bone tweaks for every dog every frame. This
    happens indoors too, with no frustum or distance LOD, unlike `pedestrians.ts:916 draw()`, which already has LOD.
  - `pedestrians.ts:728 remove()` does not call `skeleton.dispose()` on the `SkeletonUtils.clone` copy, so its
    `boneTexture` (a DataTexture) leaks. Cloned `UmbrellaCloth` materials also leak.
  - A walker spawns every 3–8 s (`pedestrians.ts:427`).
- **Fix:**
  - Skip the dogs indoors, and animate them every Nth frame when far away.
  - In `remove()`, traverse the root and call `skeleton.dispose()` on each `SkinnedMesh`, then dispose the cloned
    materials.
- **Risk:** none.
- **Confirm:** `E.renderer.info.memory.textures` read now and after 5 min outdoors; it should not climb steadily. For
  the dogs, `perf.report()` → `dogs.update`.

### 12. Audio graph — cost: LOW (looks healthy)

- **Where:**
  - `sound-bank.ts:365 play()` creates a source, a gain and a panner per one-shot. They are released on `onended`
    without an explicit `disconnect()`, which is fine: Web Audio frees ended sources. One-shots go through the
    `VoiceCap` (`:98`).
  - Loops are culled to `MAX_LOOPS` (`:582 updateEmitters`) and gated by a threshold before automation.
  - Two small issues:
    - `songLevel()` (`:503`) adds two `setTargetAtTime` events every frame while a song plays, with no threshold;
    - `game-engine.ts:904` builds `speakers()` arrays and a `reduce` closure every frame.
- **Fix:**
  - Add the same `|Δ| > 0.01` guard used for the emitters to `songLevel`.
  - Use a plain loop instead of `reduce`.
- **Risk:** none.
- **Confirm:**
  ```js
  E.sounds.cap.slots.size, E.sounds.loopList.filter(l=>l.nodes).length
  ```
  These should stay bounded. In `chrome://media-internals` / the WebAudio panel, the node count should stay flat over
  a minute of street.

### Also noted, not ranked

- **Window "outlook" views** (`rooms/street-view.ts`, `outlook.ts`): MeshBasic only, with alpha-tested facades, a few
  additive glow planes and one passing car. They are cheap and render only in their room. Their canvases are painted
  once at build time, not per frame. Main costs are their first-visit texture upload (#10) and their CPU rain (#9).
- **GC churn sources**, each small:
  - `pedestrians.ts:758`: `[-1,…,1].map()` when a walker is blocked;
  - `story/guards.ts:358`: `[...this.guards]`, twice per frame;
  - `before = {x, z}` per guard per frame;
  - `pedestrians.ts:880`: a `new Vector3` per smoke puff;
  - `game-engine.ts:567`: `push(...spread)`.

  None of these matters alone; together they cause periodic minor GCs. Confirm with the DevTools Performance panel
  (look for "Minor GC" every few seconds).
- **Rooms are never disposed on switch.** All ten are built up front (`arena.ts:252-266`) and kept, hidden. That
  is intentional and is not a leak; it costs memory and startup time, not frame time.
- **Input listeners** use an `AbortController` (`input.ts:33`), so they don't pile up.

## Timing harness

Paste into the console with the game playing (on the street, or in a room). It stops the real animation loop, steps
`E.frame()` manually with a fixed 16.67 ms dt, and wraps each system's update to time it. It then restores
everything. The times include nested calls: `simulate` contains `traffic`, `peds` and the rest.

`{gpu:true}` adds a 1-pixel `readPixels` after each frame. That forces the CPU to wait for the GPU, so `frame` then
reads as real GPU+CPU time, and the CPU-only systems read as before. Compare `frame` with and without it: the
difference is GPU time.

```js
window.E = ng.getComponent(document.querySelector('app-game')).engine;
window.perf = (() => {
  const T = {}; let undo = [];
  const wrap = (obj, key, label) => {
    if (!obj || typeof obj[key] !== 'function') return;
    const orig = obj[key], own = Object.prototype.hasOwnProperty.call(obj, key);
    obj[key] = function (...a) {
      const t0 = performance.now();
      try { return orig.apply(this, a); }
      finally { const s = (T[label] ??= { ms: 0, n: 0, max: 0 }); const d = performance.now() - t0; s.ms += d; s.n++; if (d > s.max) s.max = d; }
    };
    undo.push(() => { if (own) obj[key] = orig; else delete obj[key]; });
  };
  const install = () => {
    for (const k of ['simulate', 'updateTraffic', 'updatePedestrians', 'updateGun', 'updateNoise', 'updateFoley',
      'updateBoundary', 'updateProjectiles', 'separateEnemies', 'pushSnapshot', 'updateAmbience']) wrap(E, k, k);
    wrap(E.player, 'update', 'player.update');
    wrap(E.tps, 'update', 'tps.update (cam raycast)');
    wrap(E.story, 'update', 'story.update');
    wrap(E.story?.guards, 'update', 'guards.update');
    wrap(E.arena, 'update', 'arena.update (rain, rooms)');
    wrap(E.arena.dogs, 'update', 'dogs.update');
    wrap(E.pedestrians, 'update', 'peds.update');
    wrap(E.traffic, 'update', 'traffic.update');
    wrap(E.street, 'update', 'street-sound.update');
    wrap(E.effects, 'update', 'effects.update');
    wrap(E.physics, 'step', 'physics.step');
    wrap(E.sounds, 'updateEmitters', 'sounds.updateEmitters');
    wrap(E.post, 'render', 'post.render (all GPU submit)');
    wrap(E.renderer.shadowMap, 'render', 'shadowMap.render');
    wrap(E.renderer, 'render', 'renderer.render (each pass)');
  };
  const run = (N = 120, { gpu = false } = {}) => {
    for (const k in T) delete T[k];
    const r = E.renderer, gl = r.getContext(), px = new Uint8Array(4);
    r.setAnimationLoop(null);               // stop the real loop
    install();
    r.info.autoReset = false;
    let t = E.lastTime, calls = 0, tris = 0, worst = 0, sum = 0;
    for (let i = 0; i < N; i++) {
      t += 1000 / 60;
      r.info.reset();
      const t0 = performance.now();
      E.frame(t);
      if (gpu) { r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      const d = performance.now() - t0; sum += d; worst = Math.max(worst, d);
      calls += r.info.render.calls; tris += r.info.render.triangles;
    }
    undo.forEach((f) => f()); undo = [];
    r.info.autoReset = true;
    r.setAnimationLoop((tt) => E.frame(tt));  // restore the real loop
    const rows = Object.entries(T).map(([k, s]) => ({ system: k, 'ms/frame': +(s.ms / N).toFixed(3), 'max ms': +s.max.toFixed(2), calls: s.n }))
      .sort((a, b) => b['ms/frame'] - a['ms/frame']);
    rows.unshift({ system: `FRAME${gpu ? ' (gpu-synced)' : ' (cpu only)'}`, 'ms/frame': +(sum / N).toFixed(3), 'max ms': +worst.toFixed(2), calls: N });
    console.table(rows);
    const L = []; let meshes = 0, casters = 0; E.scene.traverseVisible((o) => { if (o.isLight) L.push(o); if (o.isMesh) { meshes++; if (o.castShadow) casters++; } });
    const summary = {
      status: E.currentStatus, room: E.room, dpr: r.getPixelRatio(), canvas: `${E.canvas.width}x${E.canvas.height}`,
      drawCallsPerFrame: Math.round(calls / N), trianglesPerFrame: Math.round(tris / N),
      visibleMeshes: meshes, shadowCasters: casters,
      lights: L.length, pointLights: L.filter((l) => l.isPointLight).length, shadowLights: L.filter((l) => l.castShadow).length,
      programs: r.info.programs?.length, textures: r.info.memory.textures, geometries: r.info.memory.geometries,
      colliders: E.arena.colliders.length, boxes: E.arena.boxes.length,
      gpu: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })(),
    };
    console.log(summary);
    return { rows, summary };
  };
  /** HUD DOM mutations per second (≈60 ⇒ change detection every frame). Uses the real loop. */
  const cd = (ms = 1000) => new Promise((res) => {
    let n = 0; const mo = new MutationObserver((l) => (n += l.length));
    mo.observe(document.querySelector('app-game'), { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => { mo.disconnect(); console.log(`${n} HUD mutations in ${ms} ms`); res(n); }, ms);
  });
  return { run, cd, T };
})();
```

### Usage

- `perf.run(120)` gives CPU time per system over 120 manually stepped frames, plus a summary: draw calls per frame,
  lights, shadow casters, DPR, canvas size, GPU name.
- `perf.run(120, {gpu:true})` does the same, synced to the GPU. Here `FRAME` minus the CPU-only `FRAME` ≈ GPU time.
- `await perf.cd()` counts HUD mutations per second while the real loop runs (suspect #7).
- `simulate` and its children run only when `E.currentStatus === 'playing'`. Unpause first, or the numbers show
  render only.
- To A/B a suspect: run once, apply its one-line toggle from the list above, wait two real frames (shader
  recompile), then run again. Repeat outdoors (around the Last Call) and indoors (in the bar), because the costs
  differ.
- Suggested order:
  1. Check the GPU name (#1).
  2. `gpu:true` with and without `E.renderer.setPixelRatio(1); E.resize()` (#4).
  3. Turn the moon's `castShadow` off (#3).
  4. Hide the far point lights (#2).
  5. `E.post.bloom.enabled = false` (#5).
  6. Note the draw calls per frame (#6).

## Implemented (2026-12-16, engine)

- [x] #6 Draw calls: static batching per material per 60 m cell (street, rooms, Blender buildings once all are in,
      parked cars once loaded, each loose prop within its own root). `map/static-batch.ts`.
- [x] #3 Shadows: small meshes (< 1.5 m radius street, < 0.4 m rooms) cast none; moon map 2048² ±45 m following the
      view in whole texels; indoors `shadow.autoUpdate = false` (no program change).
- [x] #2 / #10 Lights: fixed pool of 8 street point lights (4 on Low), fading between lamps; the lamps keep their
      glass and pools. `map/light-pool.ts`.
- [x] #11 Characters: thugs and dogs frustum-culled on a pose-proof sphere; mixer throttled by distance and view
      (`character-lod.ts`). Thomas and the room people unchanged.
- [x] #4 Pixel ratio capped at 1.25, `antialias: false`, render scale via the Graphics setting.
- [x] Graphics High/Low (pause screen and title Controls panel), with the GPU name and an integrated-GPU warning.
- [x] #10 Shader warm-up for the street and every room at load, on the prologue and on a Graphics change.
- [x] #7 `slowMotion` compared by value, `owned` kept as the same array, talk prompts cached.
- [x] #8 Camera, blood and bullet raycasts use only the current room's (or the street's) colliders.
- [x] #9 Rain skips its update indoors and no longer allocates on respawn.
- [ ] #5 Post chain merge (OutputPass into the grade): not done.
