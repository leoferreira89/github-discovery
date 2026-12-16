# 0029 · A new Thomas from an A-posed, open-coat sheet

Thomas's first mesh fused his neck into the coat collar and his upper arms into the coat's sides, so the torso
looked lumpy whatever the rig did (spec 0028's widening only reshaped a bad shape).

- New references from ChatGPT (`tools/blender/images/pedestrians/thomas2_open.png`, `thomas2_head.png`): front,
  side and back in an A-pose with clear armpits, the coat open and its collar down; a head close-up for later.
- Built with the pedestrians' pipeline: Hunyuan3D-2mv shape, Hunyuan3D-2.1 paint, `thug_painted.py` bake
  (`images/hunyuan/thomas2_baked.glb`, 40k faces).
- `thomas_rigged.py` takes `THOMAS_SRC` (default `thomas2`; `thomas` rebuilds the old one). For the A-posed mesh the
  arm bones are laid along the hanging arms, measured from the mesh (the arm's line from the slices below the
  armpit, where it hangs clear of the coat). An arm vertex is chosen by its angle from the shoulder joint, blended
  into the body across the shoulder. Every clip aims bones by direction, so none needed changing. The bare-handed
  hang is worked out from the measured reach. Spec 0028's widening and set-back are off for this mesh.
- Still to do: the face is soft (it's small in the full-body sheet); the head close-up can be projected onto it.

## Follow-up: face and sleeves
- Face: `tools/blender/thomas_face.py` projects `thomas2_head.png` (front onto the face and neck, the profile onto
  the sides of the head) into `thomas2_baked.glb`'s texture at 2048 px. The unpainted mesh is kept as
  `thomas2_baked_noface.glb`, so the script can be run again.
- Sleeves: Hunyuan fused the arms into the coat, so they tore when they bent. `thomas_rigged.py` now pulls each old
  sleeve in onto its arm's line and builds a round tube over it along the arm bones, from shoulder to cuff. The
  radius is measured where the arm hangs clear of the coat, and the tube wears a patch of the coat's back texture.
  Nothing is cut away, so no holes open. The hands are the mesh's own.

## Follow-up: thomas3, arms held out (now the default)
The sleeve patches never looked right on thomas2. A third sheet with the arms held about 40 degrees out, clear of
the coat (`thomas3_sheet.png`), gave a mesh with real separate arms. `THOMAS_SRC` now defaults to `thomas3`. A backup
of its files, and of the thomas2 game build, is in `images/hunyuan/backup_thomas3_20261214/`.
- The arm line is fitted through the arm's centre, slice by slice across x (a straight fit through a thick slab leans
  steep). Arm vertices are the ones near that line and outside the torso. The angle rule used for thomas2 missed the
  arm's underside by the armpit, which then stayed behind as "sails".
- The light 2-pass weight smoothing is used again (the 10 passes were only for thomas2's fused arms).
- `thomas_face.py` takes `THOMAS_SRC` too; the head is the same shape, so the same photo alignment fits.
- thomas2's sleeve tube and the arm-transplant code (`FUSED`, `THOMAS_ARMS`) are still there, for `THOMAS_SRC=thomas2` only.

## Follow-up: bind to the unposed mesh
The arms looked crushed after rigging: the script poses the mesh into the SMG hold and applies that as the rest
(the clips are authored over it). The game then skinned every pose from that already-bent mesh, so the arms were bent
twice, and linear skinning crushes them. Now the script keeps the unposed mesh (as `_APOS`/`_ANRM` attributes) and
the bone matrices it was bound in. After export, `rebind_unposed` writes those positions and normals back into the
GLB and moves each joint's inverse bind matrix to the unposed rest. Nodes and clips are unchanged.
Blender's re-import doesn't show this (it rebuilds its own bind), so check in the game: `0029-thomas3-in-game.png`.
`thomas_face.py` now starts its larger texture from the old paint, so there are no black cracks between the islands.
The rebind now lives in `tools/blender/rebind.py` (`bake_rest` and `rebind_unposed`). `thomas_rigged.py`,
`thug_rigged.py` and `pedestrian_rigged.py` all use it, so the thugs and pedestrians, which hold their own poses as
rest, no longer bend their arms twice either. All of them were rebuilt.

## Follow-up: running arms
The captured run's arms came across held up in front of the chest. `swing_arms("run_free")` rekeys them like a runner's:
each arm swings from the shoulder, opposite the legs, scaled to the legs' own swing (±0.62 rad). The elbow is bent
about 85°, the upper arm stays close to the side, and the forearm angles a little in. The arms turn with the chest.
See `0029-run-arms.png`.
The runner's arms now live in `tools/blender/armswing.py`. Thomas (`run_free`), the brawler thugs (bruiser, dockrat)
and every pedestrian use it in `run`. Only the free hands swing: the umbrella and cigarette hands keep their hold, and
the gunmen keep the gun up. See `0029-npc-run.png`. Blender can't show the KTX2 textures, hence the pink.
