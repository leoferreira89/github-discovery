# 0034 · Noir readability

**Problem.** The grade (`engine/noir-post.ts`) drains colour to 12%, crushes the shadows and darkens the corners by 45%. Many props that you can use are near-black (the 309 binoculars are `0x101010` on a dark sill). Interactables have no visual cue at all: `chapter1.ts nearest()` only shows a text prompt within the item's radius. So you can only find things by walking into the prompt.

**Goal.** Keep Thomas's black, grey and red 1940s print. Things you can use, enemies and the way forward must still read at a glance.

## 1. Readability rules

- **Values first.** Every interactable must differ from what is directly behind it by at least **0.2 luma after the grade**: a dark item on a light ground, or a light item on a dark ground.
- **Things you can use** get the one warm accent, sodium yellow (§3). Warm is the only hue apart from red that survives the grade.
- **Red is only for danger:** the Eye, blood, an alerted enemy, and neon. Never use red to highlight an item.
- **Enemies** read as silhouettes. Give them a cool rim from the scene's key light, and keep their hats and shoulders against lighter walls or wet reflections. In the dark, an alerted enemy may get a faint red rim (0.15).
- **The path.** Exits and doors you can use sit inside a lit frame: a lamp over the door, or light spilling under it. A dead end is never lit like an exit.

## 2. Grade changes (`noir-post.ts`, `game-engine.ts`)

| Control | Now | New |
|---|---|---|
| `renderer.toneMappingExposure` | 1.15 | **1.30** |
| Grade exposure `1 - exp(-col * k)` | k = 1.45 | **k = 1.60** |
| Contrast around mid grey | 1.12 | **1.05** |
| Black lift (`+ vec3(...)`) | 0.018 / 0.02 / 0.028 | **0.035 / 0.038 / 0.048** |
| Colour kept, base | 0.12 | **0.20** |
| Colour kept, warm | 0.3, luma 0.45-0.9 | **0.55, luma 0.25-0.85** (so a glint in the dark keeps its yellow) |
| Colour kept, red | 0.75 | 0.75 (no change) |
| Vignette floor / start | 0.55 / 0.85 | **0.72 / 0.95** |
| Grain, shadows / highlights | 0.085 / 0.035 | **0.05 / 0.025** |
| Bloom (strength, radius, threshold) | 0.55, 0.5, 0.82 | 0.5, 0.5, **0.85** (so glints don't bloom out) |

Done when: in the darkest room, the darkest surface the player must read sits at **0.08 luma or more** after the grade, and the average luma of the frame is 0.18 to 0.28.

## 3. Interactable highlight

- **Colour:** sodium yellow **`#FFC24A`**. Its hue (about 0.11) sits inside the grade's warm band.
- **Fresnel rim:** an emissive rim on the item's own meshes, `pow(1 - N·V, 3)`.
- **Within 4 m:** while the item's `prompt()` is not null, the rim pulses: emissive 0.08 up to 0.22 over a 1.2 s sine.
- **Inside its radius** (the prompt is showing): emissive holds at 0.35. No pulse.
- **Bright glint:** one small additive sprite (8 px, 0.25 s) on the item's highest point, every 3 s, only within 4 m. It reads like a lamp catching metal or paper.
- **Fill light:** within 4 m, a tiny warm fill over the item: `PointLight 0xffd8a0`, intensity 1.0, range 1.0. One at a time, the nearest item only.
- **Off when used:** when `prompt()` returns null (used, taken or not open yet), the item gets no highlight.
- **Bodies with loot:** the same rim, on the hat or hands only.
- **Code hook:** `Interactable` gets an optional `meshes: THREE.Object3D[]` that the highlight system reads.

## 4. Props that need value contrast

- **309 binoculars:** `0x101010` becomes `0x3a3632`. Add chrome eyepiece rings `0x8a8a86`. Lighten the sill under them to `0x6a5a48`.
- **309 press camera:** the body `0x141210` becomes `0x2e2a26`. Keep the chrome.
- **Trench gun on the rack:** the stock `0x5a3a22` becomes `0x8a5a32`. The blued steel `0x1e2224` becomes `0x3a4044`. Put a lighter crate behind the gun.
- **Field telephones (309, tunnel):** an olive case at least `0x5a5a3a`, and a cream chalk label.
- **Watch log and its ashes; Hart's drawer; the desk keys; the matchbook on the guard:** cream paper or brass, so they read light on dark.
- **Collection slip in the road:** cream paper, at least `0xd8ccb0`, against wet asphalt at about `0x1a1a1a`.
- **Doors you can use:** a brass knob plate, at least `0x8a6a3a`, under a lamp.

## 5. Dark rooms (309, the tunnel, the back room)

- **Key light on each objective.** Each objective gets a motivated key light: a real source (a bulb, a window, the street) that lands on the item.
- **309:** keep the bare bulb (8, range 6). Add the street as the key on the sill: `SpotLight 0xd8c8a0`, intensity 5, range 3.5, angle 0.6, from outside the window down onto the sill. Raise the window fill from `0x5a6a88` at 2.5 to **`0x7a8aa8` at 4**.
- **If the bulb is shot out:** the sill key and the window fill stay on, so the binoculars, camera and telephone still read.
- **Minimum fill:** every room keeps a hemisphere fill of at least **0.6**. The tunnel is now at 0.5 and goes up to **0.7**.
- **Path lights:** exits get a warm lamp over them, at least `PointLight` 2.5 with range 3.
