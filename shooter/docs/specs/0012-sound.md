# 0012 Sound

The user, 2026-12-12: "Make the sounds. Monologue, npc, guns, etc. Get them from the 2d project."

## Thomas's monologue

VESPER has no recordings of Thomas's street lines, only the intro narration, so they were voiced with VESPER's own
pipeline:
- the model is Chatterbox, copying `refs/thomas_fish.wav` at the intro's settings, so it is the same voice as the
  prologue;
- several takes are made per line, and Whisper keeps the one whose words match best.

The lines are in `engine/story/thomas-lines.ts`:
- 15 thoughts (hints, comments, the ambush and the outro);
- 12 readings of the clues and the things he looks at.

Each line is saved as `public/audio/vo/thomas/<key>.ogg`. To redo the lines, run:

```
C:\Users\leo-msi-a16\ai_audio\venv_voice\Scripts\python.exe tools/audio/gen_thomas.py [--only key,key] [--redo]
```

How Thomas's voice plays:
- He reads a clue as it opens, and stops when it is put away.
- A new thought cuts the one before.
- The outro is read over the results.
- His body sounds are VESPER's takes: a grunt when hit, his death, an effort on jumps and dives.

## The Eye's men (NPCs)

All of these are VESPER's voices for each guard (1 to 5):
- lookout lines, the yard warning, "Smart.";
- "There he is!", "Get him!", "Man down!", "Where'd he go?";
- new in this spec:
  - "What was that?": a silenced shot close by makes a guard go and look;
  - "Must've been the rain." / "Nothing.": a guard giving up the search;
  - "aagh" / "I'm hit!": a guard who is hurt;
- a death cry and a body falling.

The arena's thugs use VESPER's shared pain and death takes.

## Guns and foley

- **Shots of the Eye's men** play from where they stand, quieter and panned with distance. Each one is followed by
  the bullet hitting Thomas, or the street beside him.
- **Thomas's shots** use the gun sounds from spec 0008. On top of them:
  - a spent case rings on the pavement;
  - the impact sound depends on what the bullet hits: wood for crates, metal for drums and trash cans, flesh for men,
    otherwise brick and asphalt.
- **Moving:**
  - footsteps, at the pace of walking, running or crouching;
  - jumps, landings, the dive (a whoosh, then a thud).
- **Other:** takedowns (punch, thud, body fall), doors, and paper when a clue is opened.

## Ambience

All the beds are VESPER's loops, each faded in and out with where Thomas stands:
- rain, the city and traffic under everything;
- the bar's murmur near the Last Call;
- the warehouse hum in the yard;
- the harbour toward the river gate;
- the el train rumbles once each time it passes;
- thunder now and then.

The beds drop to a third while the game is paused or a clue is open, and go silent on the menu, the prologue and the
results.

## Not done

- No pedestrians, so VESPER's passers-by voices (`vo_civ_*`, `vo_panic_*`) are not used.
- Footsteps of the Eye's men.
