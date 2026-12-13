# Spec 0002 — Player character model: Thomas

- **Status:** Implemented
- **Related:** [Spec 0001](0001-third-person-shooter-prototype.md), [`ARCHITECTURE.md`](../../ARCHITECTURE.md)
- **Source:** the main character of the user's own 2D noir side-scroller (Godot project). His look is taken from that game's
  in-game sprites and HUD portrait.

## 1. Goal

Replace the placeholder blue capsule player with a stylized 3D version of **Thomas**. He must be recognizable from the
over-the-shoulder camera (mostly seen from behind and 3/4) and must stay built from code with no external assets.

## 2. Reference — what makes him recognizable

| Part | Reference | 3D treatment |
|---|---|---|
| Build | Tall, slim, upright | 1.85 m, narrow shoulders and hips |
| Coat | Knee-length **rust-brown leather trench coat** with wide lapels and a raised collar. Belted at the waist, with one belt end hanging loose. The front skirt is open. | Lathe-turned torso + flared skirt (open at the front), slightly glossy leather material, lapels, collar, belt, buckle and hanging strap |
| Shirt / tie | White shirt, dark tie | V-shaped shirt front between the lapels, dark tie |
| Trousers | Dark plum-brown, cuffed | Trouser legs with turn-up cuffs, visible below the coat hem and through the open front |
| Shoes | Polished brown leather | Rounded shoes with a slight gloss |
| Head | Dark-brown wavy hair swept back, a loose forelock. Strong jaw, moustache and goatee, warm light skin. | Hair cap tilted to the back, swept volume and a forelock. Jaw/chin, brows, moustache, goatee, ears, nose. |

## 3. Requirements

| ID | Requirement |
|----|-------------|
| T-1 | The player model is Thomas as described in §2. Enemies keep the generic primitive humanoid. |
| T-2 | Same contract as other characters (`Humanoid`): feet at y = 0, faces −Z, with `leftLeg` / `rightLeg` hip pivots and a `muzzle`. All geometries and materials are released by `dispose()`. |
| T-3 | He holds a period-appropriate **compact submachine gun** (wooden stock and grips, dark metal receiver, finned barrel) in a two-handed pose. Shots still leave from the muzzle. |
| T-4 | Walking swings the legs (existing leg animation). The coat skirt sways slightly with the stride. |
| T-5 | Gameplay values are unchanged (collision radius, height ≈ 1.8 m, camera framing). |
| T-6 | A unit test checks the contract: muzzle present, legs pivot at the hip, height within bounds, dispose is safe. |

## 4. Result

![Thomas turnaround: front, 3/4, side, back, head](../images/thomas-turnaround.png)

## 5. Acceptance checklist

- [x] Placeholder replaced by Thomas in-game; recognizable from behind (coat, belt strap, hair) and from the front (face, shirt/tie, lapels).
- [x] Muzzle flash and tracers start at the new gun's muzzle.
- [x] `pnpm lint`, `pnpm test`, `pnpm build` pass.

## 6. Blender model (revision 2)

Built from the user's turnaround sheet and face close-up (`tools/blender/images/thomas_sheet.webp`, `thomas_face.webp`).

| ID | Requirement |
|----|-------------|
| T-7 | `tools/blender/thomas.py` builds Thomas as one skinned mesh on a 26-bone skeleton: long open suede trench coat (lapels, collar, back yoke, epaulettes, cuff straps, double-breasted buttons, flap pockets, back belt with untied ends and buckle), shirt, tie, belt, trousers, shoes, sculpted head with the face photo projected on the front, hair cap with loose locks. Every material is textured (`TEXTURE CHECK: OK`). |
| T-8 | Posed holding the SMG, then that pose is applied as the rest pose; gun and `muzzle` hang from the right-hand bone. Built with `pnpm model:thomas` (KTX2 + Draco) to `public/models/thomas.glb`. |
| T-9 | The game shows the primitive Thomas at once and swaps in the GLB when it loads (`thomas-model.ts`); if it fails, the primitive stays. Walking turns the `leftLeg`/`rightLeg` swing into thigh-bone rotations and bends the back knee; the coat skirt follows the thighs. |
| T-10 | A unit test checks the swap (body hidden, muzzle replaced) and the leg-bone pose. |

![Blender Thomas: front, side, back, 3/4](../images/thomas-blender-turnaround.png)

- [x] Model loads in game, no console errors; walks with the leg bones.
- [x] `pnpm lint`, `pnpm test`, `pnpm build` pass.
- [ ] Idle/run/aim clips (later: the gun pose is fixed for now).
