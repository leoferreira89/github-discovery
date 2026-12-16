# 0027 · Room 309: the pass key

Status: built 2026-12-13.

## The ask
"Create some stealth mission where he needs to get keys or something to enter a room."

## The job
- 309 at the east end of the Riverside's third floor (the interior's east; since spec 0032 that is the hotel's west corner, over the alley, across from the agency) is locked: "Mr. Smith"'s room, the Eye's watch post. The maid
  says the man in the hall took her pass key ("Nobody goes in three-oh-nine"). Trying the door or hearing her sets
  the objective: *Lift the pass key off the man in the hall. Unseen.*
- The man in the hall now walks a beat (x 1.6 to 10.6 on the corridor) with a Thompson, the pass key in his pocket.
- Get it: crouch up behind him while he is unaware and [E] LIFT THE PASS KEY (clue THE PASS KEY), or take him down
  and search the body (`carries: 'passKey'`).
- [E] UNLOCK 309 takes him in; BACK TO THE CORRIDOR takes him out.
- The stakes: if any of the three Eye's men on the floor raises the alarm before Thomas is inside 309, whoever keeps
  the log burns it and goes out the window (`logBurnt`). Clean: clue THE WATCH LOG (Hart's four nights, "2:10 told
  them", and "PIERCE. LET HIM LOOK. HE GOES TO THE DOCK LIKE HART DID."). Burnt: only the smoking waste bin.
- Inside: the photographs (Vale, Hart, Pierce with a red eye over his face), binoculars on the agency's window (its ground-floor front office, across the street since spec 0032), the
  field telephone ("3 · HOTEL"), a cot nobody slept in, $30 in the coat on the hook.

## Stealth changes (`story/guards.ts`)
- Men in rooms no longer fire the instant they see him: beyond 6 m they stop, turn and stare for 1.2 s first (the
  "watched" state), so he can duck back out of sight. Within 6 m, at once, as before.
- A guard no longer senses a man right behind him (inside 2 m) if he is crouching: creeping up works, standing
  doesn't.
