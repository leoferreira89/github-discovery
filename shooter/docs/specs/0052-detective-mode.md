# 0052 — Detective mode

2026-12-19, the user: "Read the room sounds good, we can think of a button to enter Detective mode, but the missions
would have to take that into account." Approved as drafted the same day ("Build it as drafted") and built: see
"What is built" at the end.

## The idea in one line

Thomas stops and *looks*: the colour drains, the sound drops, and the things a detective would notice stand out in
ink. It is how he reads a room before he walks into it, and how he finds what the case needs.

## How it plays

- **Button:** hold `C` (free today; rebindable like the rest). Hold, not toggle: it is a look, not a state to live in.
- **Cost:** he must be still or walking slowly, and not in a fight. Running, firing, diving or being shot at drops
  him out. No meter, no cooldown: the cost is that he is slow and half-deaf while he does it.
- **What he can't do in it:** shoot, punch, sprint. He can walk, crouch, turn, throw a rock and interact.
- **Unlock:** he has it from the start (he is a detective). The skill tree only makes it better (see Ranks).

## What it shows

Three kinds of thing, each with its own mark, so the screen stays readable:

1. **People** (amber): each guard he has a line of sight to, or has heard in the last few seconds, as an outline
   with a short line showing which way he faces. Armed men show the gun. Men he has neither seen nor heard show
   nothing: it is observation, not X-ray.
2. **Traces** (white chalk): things someone left. Footprints toward where a patrol went, a door recently used, a
   lit cigarette end, a dragged-body smear, a wire to an alarm, a loose board. These lead somewhere.
3. **Uses** (pale blue): things Thomas can use. Rock piles, fuse boxes and lamps he can put out, cover, climbable
   ledges, the quiet way round.

Clues for the case (the things that open the case file) glow only when he is within a few metres and looking at
them: the mode tells him *there is something here*, he still has to walk over and read it.

## What the missions must do (the user's point)

A rule for every mission from now on, the same way every stealth mission gets rock piles:

- **One "read" beat per mission, required.** A point where the way forward is only clear in detective mode: which
  of three doors was used tonight, which crate was moved, where the lookout's relief comes from. Missed, the
  mission is still finishable the loud way, but it costs him.
- **Two or three optional finds.** A trace that leads to a stash, a safer route, or a clue that adds a line to the
  case file and some XP. These reward the habit of looking.
- **One thing it gets wrong, sometimes.** A trace that is old, or planted. Not every mission. It keeps the mode
  from being a "show answer" button, and it suits the story.
- Missions after map 1 are linear, so each beat sits on the path, at a place where he would naturally stop: a
  doorway, a rooftop edge, the top of a stair.
- **Map 1 stays as it is.** It gets only the automatic marks (people, rock piles, lamps) and no new beats.

In data, a mission lists its traces the way it lists guards and clues today: a position, a kind, what it leads to,
and whether it is the required beat. No trace is drawn at all until the mode is on.

## Ranks (skill: "Read the room")

- Rank 0 (free): people in sight, traces within 12 m, uses within 12 m.
- Rank 1: range 20 m, and men he has only heard are marked too.
- Rank 2: a guard's patrol path is drawn for a few seconds after he has watched him walk it.
- Rank 3: shows which men are carrying something worth taking, and the weak point for a disarm shot.

## Keeping it light (performance first)

- No second render pass and no per-object outline shader. The screen filter is one full-screen colour grade the
  game already has the hooks for (the fade and slow-motion tint), and marks are flat sprites and thin lines.
- Marks are built when the mode is first used in a room and reused; nothing is updated while the mode is off.
- Line-of-sight checks reuse the guards' own sight tests, a few per frame, spread over frames.

## What it is not

Not a way to see through walls, not slow motion, not a combat tool. Slow motion and the dive stay the fighting
skills; this is the thinking one.

## What is built (2026-12-19)

- `engine/detective.ts` (the marks, the levels, the `Trace` type), the `detective` key (C), the grade's `detective`
  uniform, the sound hush, the skill `read_room`, `Chapter.traces` and `Chapter.onTraceRead`.
- As drafted, except: firing, sprinting, jumping or diving with the key held puts him out of the mode (and the
  action then happens) rather than being refused; he must let the key go and hold it again. "Carrying something
  worth taking" (level 3) marks the tommy-gun men. A read trace shows its label and gives 10 XP.
- No mission has traces yet (chapters 1 and 2 get only people, rock piles, lamps and the gold mark on things to
  examine): the first read beat goes in the next new mission.
- Checked in the dock by stepping the game: a guard in sight got his ring, facing and gun mark, a test trace its ring
  and chevrons and was read (note and XP), a rock pile its blue mark; firing broke the mode until the key was
  re-pressed; released, the marks and the grade were gone. Not checked: the skill's higher levels (heard men,
  paths, the level-3 marks), and how it feels in play.

## Open questions for the user (answered: as drafted)

1. Hold `C`, or another key?
2. Free from the start with ranks that improve it, or a skill to unlock?
3. Should the required beat be truly required, or always have a loud way round as drafted?
4. Should the occasional false trace be in or out?
5. First mission to get it: retrofit chapter 2, or start with the next new mission?
