# 0023 · The street reacts, bare hands, whistling, patrols, Morelli's

## What
- **Witnesses.** A loud shot, a man killed (shot or beaten) or a punch in front of people: the nearest one or two
  cry out (`witness` lines, voiced) and the street runs (`Pedestrians.witness`).
- **A gun out on the street.** Armed, within 5.5 m and in their view, a passer-by remarks on it ("Pierce has gone
  crazy…"); one remark per person every 30 s, one in the street every 5 s. Aiming at someone frightens them and they
  run on their own (`aimedAt`, `afraid` timer).
- **Bare hands.** Slot 5 / the wheel: fists. Story mode starts unarmed. LMB throws a right cross (additive `punch`
  clip over the `unarmed` hang, `tools/blender/thomas_rigged.py`); it lands 0.17 s later on the nearest enemy 1.7 m
  ahead: 30 damage, ×2 on an unaware guard, ×1.5 with brass knuckles. A punched passer-by is frightened. No aiming
  bare-handed. Guards within 8 m hear it.
- **Whistle (G).** A synthesized two-note whistle (`SoundBank.whistle`), every 3 s; unaware guards within 22 m come
  to look (`GuardDirector.hearNoise`) and go back to their patrol after. Running (not crouched) is heard at 4.5 m.
- **Patrols.** The lookouts and the river men walk beats (chapter1); a search ends back on the beat.
- **Morelli & Sons.** The gunsmith's door (−65, −10.4): a price ticket over the paused street (`ShopPanel`), goods in
  `engine/shop.ts`: rounds for the three guns, a field dressing, brass knuckles. Thomas starts the night with $20.
  Morelli's lines are voiced.

## Voices
`tools/audio/gen_street.py` voices every string of each `PED_LINES` entry (lines, gun, witness) and `MORELLI_LINES`
(shop.ts), into `public/audio/vo/street/{name}_{slug}.ogg`. The man in the doorway (`vagrant`) has gun and witness
lines only.
