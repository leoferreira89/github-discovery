# 0013 Attributes and skills (and the stuck walk)

The user, 2026-12-12: "Some times when the player is running/walking he gets stuck. Check and fix that. Implement the
attributes and skills of the other project."

## The stuck walk

Rapier's snap-to-ground could leave Thomas's capsule a centimetre or two inside the street. From there any move with a
downward part, which gravity adds every frame, was refused whole, and he froze on open ground. A walk over every lane
of the street, both ways, at a walk and a run, found about 65 of these freezes.

`Character.move` (physics.ts) now:
- lifts a sunk capsule back out first (nothing lies below the street);
- if a move is still refused, tries it once more without the downward part.

The same walk after the fix (about 44,000 frames) found none. The Eye's men use the same code, so they get the fix too.

## Attributes and skills

These are VESPER's `game_state.gd`, in `engine/progression.ts`:
- **XP** levels him up at `80 × level^1.45`. Each level gives a stat point and a skill point, and fills his health.
- **Test points:** as in VESPER, a new game starts with 10 stat points and 10 skill points to spend.

### Attributes

| Attribute | A point gives |
| --- | --- |
| Vitality | +15 max health |
| Marksmanship | +10% gun damage |
| Reflexes | Reload 12% faster, +3% move speed |
| Luck | +3% critical hits (base 5%; a critical does ×1.5 and shows a gold hit marker) |
| Charisma | The alley lookout's TALK needs Charisma 1 (LEVELS.md); without it he says "Move along." |

VESPER's Luck also adds cash; there is no cash here yet.

### Skills

The first point unlocks a skill; each point after that raises its rank, up to 20.

| Skill | What it does | Each rank |
| --- | --- | --- |
| Slow motion | [L]: the world and Thomas at a fifth; 4 s meter, 12 s to refill; the cold, dark-edged look; sounds slower and deeper | +10% longer |
| Double jump | [Space] again in mid-air: a smaller jump (VESPER's 200 against 270) | +2% higher, both jumps |
| Dive | [Q] the shootdodge: now locked until bought, as in VESPER | +10% long, +20% high |

### XP

The amounts are VESPER's:
- a man down: pistol 30, tommy gun 45, knife 35;
- a takedown: +15 on top;
- a new clue: 25;
- each chapter award: 50.

The arena gives the same for its thugs: grunts count as knife men, gunners as pistol men.

## Screens

- **Case file:** [Tab] in play, or "Case file" on the pause screen. It uses VESPER's character sheet: the folder
  painting, the ID photo that gets worse with his health, stats and attributes on the left page, skills on the right.
  [Esc] goes back to the pause screen.
- **HUD:**
  - level and XP bar under health, with "points to spend · Tab" while there are any;
  - the slow-motion meter, once the skill is bought;
  - "+30 XP" and "Level 2" notices.
