# 0022 — A word with passers-by

When Thomas walks up to someone in the street, the prompt reads `[E] TALK TO THE CABBIE` (or THE SINGER, THE WOMAN IN
GREEN, and so on). Pressing E, they answer with one line, shown as a subtitle under their name, and carry on with
their night: walkers keep walking, smokers keep smoking. There is no conversation and the game doesn't pause.

## Rules

- **Within reach:** 1.9 m, at Thomas's own level (nobody partway down the subway stairs). The nearest at ease is the
  one who answers; nobody running from gunfire answers.
- **The story comes first.** If any story interactable is in reach (a door, a body, the lookouts, the man in the
  doorway's conversation), E does that instead.
- **Lines:** each kind of person has four (`PED_LINES` in `map/pedestrians.ts`). Nobody says the same line twice in a
  row.
- **Who answers:** the man in the doorway has no lines here; he keeps his own conversation (spec 0020). Nobody answers
  indoors.

| Who | For example |
| --- | --- |
| The man in the trench coat | "Can't stop, pal. Shift starts at midnight." |
| The woman in green | "Those men on the corner give me the shivers." |
| The old gentleman | "At my age, every night feels like the first one." |
| The cabbie | "I drive all night and I can't tell you where I've been. Funny, huh?" |
| The singer | "Hart used to sit at the bar. Bourbon, no ice. Haven't seen him in days." |

## Voices

- **Every line is voiced:** Chatterbox (local, VESPER's pipeline), copying one reference voice per character from
  `ai_audio/refs`:

  | Who | Reference voice |
  | --- | --- |
  | Commuter | `civ_man` |
  | Woman in green | `civ_woman` |
  | Old gentleman | `old_man` |
  | Cabbie | `kok_am_fenrir` |
  | Singer | `kok_af_bella` |

- **Choosing a take:** several takes per line; Whisper keeps the one whose words match best.
- **Files:** `public/audio/vo/street/<name>_<slug>.ogg`.
- **Making them:** `tools/audio/gen_street.py`. It reads the lines from `PED_LINES` and skips lines that already have a
  file, so after changing a line, rerun it.
- **Playback:** the line plays from where the speaker stands, so it is panned and fades with distance.
