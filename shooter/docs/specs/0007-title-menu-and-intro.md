# Spec 0007 — Title menu and opening shot

- **Status:** Done
- **Related:** [Spec 0001](0001-third-person-shooter-prototype.md), [Spec 0004](0004-delancey-street.md); VESPER's title screen (`Documents/game 2/scripts/ui/title_screen.gd`)

## Goal

A title screen like VESPER's (the 2D side-scroller), and a cinematic camera flight when a map starts.

## Title screen (`ui/title-screen.*`, `ui/menu-audio.ts`)

- **T-1** VESPER's painting of Thomas on a rooftop (`public/ui/menu_main.webp`, from `game 2/assets/ui/menu_main.png`) fills the screen and drifts in a 56 s loop: it zooms in while gliding one way, then out the other, ending where it began.
- **T-2** Rain streaks (2D canvas), film grain, the left side darkened behind the menu, a vignette.
- **T-3** "ARENA OPS" in a big serif over a red rule; under it "DELANCEY STREET · A PIERCE & HART CASE" in red capitals.
- **T-4** Options: NEW GAME, CONTROLS, FULLSCREEN. The focused one is white with a red rule sliding under it, the rest grey; arrows / W / S move, Enter or a click chooses. A dry click on focus, a pistol shot and a white flash on choosing.
- **T-5** Fades in from black, the options appearing one by one; NEW GAME fades to black (0.6 s) and the music with it, then the run starts.
- **T-6** Music: VESPER's piano theme over its rain loop (`public/audio/`). Browsers block sound until the page is touched, so a refused start plays on the first key or click. In game the theme stops and the rain stays, quieter.
- **T-7** Pause and game over use the same style, with Resume / Play again and **Main menu** (back to the title screen and its music).

## Opening shot (`engine/intro-camera.ts`, `INTRO_SHOT` in `map/layout.ts`)

- **I-1** A run started from the title screen opens with a camera flight (9 s): from high over the east end of Delancey Street, down the street through the rain, low past the crates and cars, to over Thomas's shoulder.
- **I-2** The flight ends exactly on the gameplay camera's first pose (position and rotation), so play starts with no cut. Over the last quarter the camera turns from its path targets to the gameplay camera's rotation.
- **I-3** Letterbox bars slide in; the place name ("DELANCEY STREET", "LOWER EAST SIDE · 11:40 PM") fades in and out.
- **I-4** Enter, Space or a click skips to the player's view. Esc skips it and pauses.
- **I-5** No waves, input or HUD during the flight; Thomas idles. Play again after game over goes straight in.
- **I-6** Each map gives its own `IntroShot` (path, look-at points, duration, caption).

## Checklist

- [x] Title screen, audio service, restyled pause / game over with Main menu.
- [x] Intro camera, engine `intro` status, skip, intro overlay.
- [x] Tests: title screen (options, shot + fade + start, controls panel), overlay, intro camera (start pose, exact landing, no snap, skip).
- [x] Title screen checked in the browser.
- [x] Opening shot checked in the browser.
