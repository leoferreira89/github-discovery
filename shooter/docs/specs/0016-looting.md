# 0016 Looting the dead

The user, 2026-12-12: "Make looting the enemies possible."

This follows VESPER's `Enemy._roll_loot`, `take_loot` and its loot menu (`scripts/ui/loot_menu.gd`). The code is in
`engine/loot.ts` and `ui/loot-panel.ts`.

## What's on him

Loot is rolled once, when a man goes down (shot or taken down). Story mode only.

| Man | Cash | Rounds | Medkit |
| --- | --- | --- | --- |
| Tommy man | $12–30 | 75%: 20–40 Thompson | 15% |
| Pistol man | $5–20 | 60%: 6–8 silenced pistol | 12% |
| Knife man | $8–25 | 45%: 3–5 shotgun shells | 12% |

- Luck adds 15% cash per point.
- A quiet takedown always leaves rounds, and 1.5 times as many.
- A clue in his pocket (the gate guard's matchbook) is the first line.

## Searching

- A body with anything left on it shows "[E] SEARCH THE BODY".
- E opens VESPER's evidence envelope over the paused street, one item per ruled line.
- To take one item, click its line or press 1–6.
- TAKE ALL (E) takes everything. LEAVE (Esc) puts it away, and what's left stays on him.
- Cash makes a coin sound; everything else makes a pickup sound.
- An emptied envelope closes by itself.
- A clue that was taken opens to read once the envelope is put away.

## What Thomas carries

- **Cash.** Shown on the HUD. It does nothing yet.
- **Medkits.** H heals 40, only when Thomas is hurt.
- **Rounds.** Guns now have spare rounds:
  - silenced pistol: starts with 16
  - shotgun: starts with 12
  - Thompson: starts with 100
  - Thomas's own pistol never runs out.
  - The HUD shows magazine / spares. An empty gun with no spares clicks.

Cash, medkits and spare rounds go back to the start when the chapter restarts.
