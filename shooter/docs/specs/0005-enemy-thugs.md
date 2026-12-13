# Spec 0005 — Enemy thugs

- **Status:** Done
- **Related:** [Spec 0001](0001-third-person-shooter-prototype.md), [Spec 0002](0002-player-character-thomas.md) (same model route)

## 1. Goal

Replace the primitive enemies with four 1940s noir thugs, made the same way as Thomas: reference sheets from ChatGPT,
3D shapes from Hunyuan3D, textures projected from the sheets and baked in Blender, then rigged and animated in Blender.

| Thug | Enemy kind | Look | Weapon |
|---|---|---|---|
| The Bruiser | grunt (melee) | Huge brawler: flat cap, grey vest, rolled sleeves, suspenders, baggy brown trousers | fists |
| The Dock Rat | grunt (melee) | Stocky longshoreman: red beard, knit cap, navy peacoat, scarf, boots | fists |
| The Torpedo | gunner | Lean hitman: fedora, charcoal pinstripe double-breasted suit, silver tie | drum-fed SMG |
| The Undertaker | gunner | Tall gaunt enforcer: bowler hat, long black belted overcoat, white scarf | pistol |

![ChatGPT turnaround sheets](../images/thugs-chatgpt-sheets.png)

## 2. Requirements

| ID | Requirement |
|----|-------------|
| E-1 | Reference sheets (front, right side, back, T-pose, plain grey backdrop) live in `tools/blender/images/thugs/<name>_sheet.png`; `crop_sheet.py` cuts them into the three square views Hunyuan3D-2mv takes (`images/hunyuan/<name>_front/left/back.png`). |
| E-2 | `thug_hy.py` cuts the Hunyuan shape to 40k faces, unwraps it and bakes one 2048 texture from the three views (as `thomas_hy.py`, without the separate head bust). |
| E-3 | `thug_rigged.py` measures the skeleton from the mesh (shoulder height, arm span, chest, legs), skins it, and poses the rest pose with the weapon (or a boxer's guard). Clips: `idle`, `walk`, `run` (feet planted; strides stored on the rig as glTF extras), `punch` or `shoot`, `hit`, `death`. |
| E-4 | `pnpm model:thugs` builds `public/models/thug_<name>.glb` (KTX2 + Draco). |
| E-5 | In game every enemy picks a random loaded thug of its kind; until the files load (or if one fails) it keeps the primitive body. The primitives stay as invisible hit volumes. Each enemy has its own skeleton, mixer and materials (hit flash, death fade). |
| E-6 | Animation: walk/run by ground speed (playback speed from the stride), punch on a melee hit, recoil on a shot (from the muzzle), flinch when hit, death clip then fade. Punch, shoot and hit are layered additively over the gait. |
| E-7 | Unit tests cover the library pick, per-enemy clones, gait speed, additive overlays and the death fade. |

## 3. Acceptance checklist

- [x] Four reference sheets from ChatGPT, cropped to views.
- [x] Rig, clips and game integration, checked in game with a stand-in mesh (thugs run in with their guard up and punch).
- [x] `pnpm lint`, `pnpm test` pass.
- [x] Hunyuan3D-2mv shapes for the four thugs, generated locally (`../hunyuan3d/gen_thugs.py`, RTX 5070 Ti, ~3.5 min each) after the free online GPU quota ran out.
- [x] Baked, rigged models built (`pnpm model:thugs`, ~530 KB each) and checked in game: thugs ran in and punched. Clip renders: `docs/images/thugs-animations.png`.
