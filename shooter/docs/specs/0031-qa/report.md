# QA report: spec 0031, the starting mission

2026-12-16, working tree, dev server at localhost:4200. Written by the qa-tester agent (claude-code-game-studios), saved by the lead. Two NEW GAME runs, driven by hand from JS because the pane was hidden. Sounds and HUD events were logged by wrapping `E.sounds.play` and `E.sink.event`. No game code was edited.

**Result:** 17 pass, 2 fail. Both failures were the missing slip picture (BUG-01), since fixed.

| ID | Steps | Expected | Actual | Result |
|---|---|---|---|---|
| TC-01a | Story start: keys 1-4, scroll wheel both ways, `arsenal.cycle` / `arsenal.select('shotgun')` | Pistol only; keys 2-4 do nothing | Owned `[pistol]`; keys 2-4 stay on the pistol; the wheel goes pistol and fists only; `select` returns false | PASS |
| TC-01b | Story HUD slots | Slots 2-4 greyed | `.unowned` class, alpha 0.16 against 0.45 (screenshot 01) | PASS |
| TC-01c | `play('arena')` | All 4 guns, 16/12/100 rounds | All 4 owned, 16/12/100, wheel goes through every slot | PASS |
| TC-01d | `startStory()` after ARENA | Pistol only, story reserves, rack gun back | Pistol only, 8/6/0, `trenchGunProp` visible | PASS |
| TC-02 | Normal order: board, 309 (locked, then pass key), binoculars, phone309, tunnel, manifest | agency → hartsKey → hartsRoom → riverside → room → docks → ambush → river | Exactly that order; the pass key steps return to riverside on entering 309 | PASS |
| TC-03a | Walk to the gate before the ambush | Gate shut, "riverNotYet" | Stopped at x 88.8, riverNotYet line | PASS |
| TC-03b | Ambush first, no hotel | Gate shut, "riverHotel" line, objective riverside | As expected | PASS |
| TC-03c | Then enter 309 | Objective river, gate open | Objective river, `riverOpen=true` | PASS |
| TC-04 | Open Morelli's shop twice | Silenced .32 once, with Hart's line; normal hello after | Granted with the "KEY 2" note, line and voice (200); second visit is the hello, nothing granted | PASS |
| TC-05a | Back-room `gunRack` | Shotgun granted, prop hidden | Shotgun granted, "KEY 3" note, prop hidden, prompt gone | PASS |
| TC-05b | Kill and search 2 yard tommy men, then a tunnel one | One Thompson + drum; then no "HIS GUN" anywhere | Thompson taken with a 50-round drum; the other body's gun removed; later bodies have none | PASS |
| TC-06a | Ambush barks | Subtitles at about 0.5 s and 2.8 s | t=0.53 "Alive, he said!…", t=2.80 "Don't kill him…"; voices 200 | PASS |
| TC-06b | Who carries the slip | amb4 | amb4 | PASS |
| TC-06c | amb4 escapes | Slip pickup at the gate | Pickup at (86.8, 1.2); clue and voice play | PASS (no picture) |
| TC-06d | amb4 killed at x 84 | Slip on his body | On his body; not dropped in the road | PASS |
| TC-07 | New clue texts and thoughts; 24 voice files | Texts match the spec; every file 200 | Texts match; all 24 voice files 200 audio/ogg; `clues/slip.webp` 404 | FAIL |
| TC-08 | `cluesFound` | Ashes count when the log burns; nothing counted twice | 4 → 5 with ashes → still 5 with ashes + log | PASS |
| TC-09 | "Who's in 305?" choice | Needs `register` | Hidden with nothing or with matchbook only; shown with register | PASS |
| TC-10 | Console errors | None | One: the slip.webp 404 | FAIL |

## Bugs

1. **BUG-01 (Medium), fixed:** `clues/slip.webp` didn't exist (`chapter1.ts:213`): a 404 and a broken-image icon. The picture was made in ChatGPT and added.
2. **BUG-02 (Medium, story), fixed:** `hart_board.webp` still showed the old daylight photo. Repainted in ChatGPT: night, from high across the street, grey jacket, "WHO'S WATCHING TOM?".
3. **BUG-03 (Low, story):** `ambushDown` ("Four of them, for one piece of paper", `thomas-lines.ts:34`) still reads the car as a killing, not a pickup. If all four are down before the hotel, no line points back to it (`chapter1.ts:2076`). `ambushGoneHotel` doesn't name the Riverside either.
4. **BUG-04 (Low):** entering the yard sets the `yard` objective (`chapter1.ts:699`), not `docks` as spec #2 says. Only the tunnel sets `docks` (`:961`).

## Observations (not bugs)

- Morelli sells buckshot and Thompson drums before Thomas owns those guns, with no hint.
- Pistol men's loot gives .32 rounds before Morelli's visit; they're kept for later, as intended.
- The hotel's hall man is a Thompson man, so killing him gives the Thompson before the tunnel.
- Four "There he is!" / "Get him!" barks fire with or just before "Alive, he said!" and can overlap it.
- The greyed weapon slots are nearly invisible on dark scenes.

## Screenshots

`01-hud-greyed-weapons.jpg`, `02-ambush-subtitle.jpg`, `03-slip-clue-broken-picture.jpg` (before the fix).
