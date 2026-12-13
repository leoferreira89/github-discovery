# 0024 · Motion capture, key bindings, holstered guns, fixes

## Motion capture
- `tools/blender/mocap.py` retargets CMU Graphics Lab takes (`tools/mocap/cmu/*.bvh`, from the
  [meshula/cmu-mocap](https://github.com/meshula/cmu-mocap) mirror; CMU's terms: free to use in products, not to resell
  as data) onto our shared skeleton by joint positions: each bone is aimed along the matching CMU limb; hips and chest
  also turned to the pelvis and shoulder lines. One gait cycle is cut (left heel strike to the next), turned to face
  +Y, scaled by leg length, eased to loop exactly and kept in place; its travel is the stride.
- Takes: idle `40_10` (the stillest, most upright 3 s of "wait for bus"), walk `16_15`, run `16_36`.
- Thomas (`thomas_rigged.py`), the thugs (`thug_rigged.py`) and the pedestrians (`pedestrian_rigged.py`) use them for
  idle/walk/run. `MOCAP=0` builds the old hand-keyed clips. Arms stay in each rig's rest hold (the guns, and the
  additive holds over them), except a walker pedestrian's free hands, which swing with the capture.
- Thomas's strides (`STRIDE` in thomas-model.ts): walk 1.269, run 2.127. Thugs and pedestrians store theirs on the
  rig.
- Bare-handed, Thomas plays `idle_free`, `walk_free` and `run_free`: the same takes with their captured arms (the
  old hang overlay stays for crouching and jumping).

## Key bindings
`engine/bindings.ts`: every action rebindable (title screen and pause screen → Controls; click, then press a key or
mouse button; a key in use swaps). Saved in localStorage. Defaults: Ctrl crouch, right click slow motion, V aim, Tab
case file. Either Ctrl/Shift/Alt counts. Ctrl+W: in fullscreen the keyboard is locked to the game; otherwise the
browser asks before leaving a game.

## Panels close with Tab
Talk, loot, shop, clue, room and case file: Tab closes them straight back to play (it can re-lock the pointer). Esc
still closes them to the pause screen (a browser rule: Esc always releases the pointer).

## Guns away until threatened
Thugs have an additive `relaxed` clip (arms hanging, `thug_rigged.py`). Guards hold it while calm (post, patrol, walk,
watch) and hide the gun; on warn, search or alert (and always in an ambush or the arena) the arms come up and the gun
shows (`Humanoid.setArmed`).

## Fixes
- Case file: attributes and skills could not be clicked (the overlay let clicks through to the game).
- The Tenement's stoop (x −21) is solid.
- The crates and drum in the middle of the road at x −24…−19.6 are gone.
- Every line is voiced: Thomas's boundary and subway lines, his asides and the questions he picks in conversations
  (`say_<slug>.ogg`, found in the source by gen_thomas.py), and the man in the doorway (gen_street.py, `vagrant`).
  Thomas asks a picked question out loud before the answer plays.

## Pierce & Hart's front
- The ground-floor windows are the agency's front office: blinds shut, a bronze transom, gold leaf ("PIERCE & HART ·
  PRIVATE INVESTIGATIONS", "DISCREET INQUIRIES · DAY & NIGHT · 2ND FLOOR"). The iron grilles are gone.
- The 2nd-floor agency windows have their blinds shut too. Window state `blinds_closed` (kit.py, `blinds: 2`) is drawn
  by the game's window shader as lamp-lit slats with hairlines of light between them (`closedBlinds`, interiors.ts).
- A lit amber DETECTIVES blade sign on the west pier, the firm's name in gold on the vestibule doors, and a brass plate
  on the right pilaster.
