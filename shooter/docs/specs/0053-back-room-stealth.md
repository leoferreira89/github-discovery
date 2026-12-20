# 0053 — The Eye's back room, rebuilt for stealth

2026-12-19, the user: "The eyes back room. Take a look at that mission. I don't like it, it's very compact and the player
is forced to play aggressive, there are no real stealth elements to it. Think really hard about that mission and change
whatever needed. Go wild."

## What was wrong (spec 0041's version)
- **Compact:** 21 × 15 m, five men: 63 m² a man, and no room wider than 6.5 m.
- **No margin:** a room man who saw Thomas inside 6 m fired at once (`ROOM_SURE`). In rooms that small, any glimpse was a
  gunfight. Nothing between "unseen" and "shot at".
- **Nothing to do but time a walk or shoot:** no place to hide, no way to pull a man off his beat except a bulb, no
  second way through a choke point, and the goal (the trapdoor) needed nothing but reaching.
- **Lures broke the men:** with no way of finding a door, a man who heard something walked into the wall between.

## What it is now
`map/rooms/backroom.ts`, `story/chapter1.ts`, `story/guards.ts`, `story/nav.ts`. The diagram is at the head of
`backroom.ts`.

- **Size:** 36 × 24 m (864 m², 2.7 times the floor), six men: 144 m² a man. Same origin; still clear of Hart's room.
- **Six spaces:** a vestibule nobody is in (the way in, the trench gun, a locker, the coal chute); the card room; the
  counting room; the warehouse (four rows of shelving two crates high, five lanes, a cross aisle); the tin shop; the
  loading bay (a truck, the hoist, the trapdoor).
- **The goal has a lock on it.** The floor plate is padlocked. The key: lifted off the foreman's belt (behind him,
  crouched, while he suspects nothing: 15 XP), taken off him once he is down, or the spare off the bookkeeper's board.
- **The men notice by degrees** (`wary`, `NOTICE`, `noticeTime`): sure at once only within 1.6 m; else 0.5 s at 2 m and
  0.25 s more a metre (3.2 s at most), 1.6 times as long crouched, 1.5 times out of the light. A "?" shows over a man
  who is filling up. Past 45% he says so, and when he loses sight of it he walks over to where it was, then goes back.
  The meter drains at 25% a second. Only these six men are wary; 309's and the tunnel's are as they were.
- **Tools:**
  - the **fuse box** (north lane, by the vestibule's door): every bulb out; after 8 s the roamer walks to the box and
    takes 4 s to mend it. If he is down, the dark stays.
  - the **wireless** (south lane): men within 11 m (through a wall: 7 m) come to turn it down; again after 25 s.
  - **three places to hide** (the locker, a crate on its side, the truck's tarp): he is not seen and cannot move or
    shoot; not offered once a fight is on.
  - the **coal chute**: vestibule to the counting room's corner and back, under the card room.
  - **rocks**: the pile inside the door, and a second in the warehouse's north lane. Five bulbs to shoot out.
- **Detective mode** (spec 0052): three traces. The chute, the foreman's round (the required read: who has the keys),
  and the sawdust dragged to the plate. Map 1 was to get none; the user asked for this mission to be rethought.
- **The men find the doors** (`story/nav.ts`): 51 points (each side of every doorway, the lanes' ends, a few a room),
  linked once; a man going somewhere he has no straight walk to takes the shortest chain of them. Used for walks,
  searches, the fuse, and running to where he last saw Thomas. Elsewhere the guards walk as before.
- **Kept:** the alarm stake (the bookkeeper rings the yard), the clues, the cash, the trench gun for the loud way.
- **Budget:** 7 point lights (5 bulbs, the desk lamp, the stove; the yard's leak is now a glow only), none casting
  shadows; six skinned men (was five); no new textures or models.

## Checked
- `backroom.spec.ts`: every beat a clear straight walk, every spot reachable, four routes walkable, the fuse walk,
  the light budget, clear of Hart's room. 263 tests pass.
- In game, by stepping it: 40 s standing in the vestibule, nobody notices; the locker hides him and he cannot move;
  the main switch puts out five bulbs and the roamer had them back in 10 s (before the timings were lengthened); the
  wireless brought the card man through the doorway and he went back to his table; the plate refuses without a key,
  the spare opens it; the foreman's keys offer only crouched behind him; the chute comes out in the counting room.
  The card man is sure of a standing man in his doorway in 0.5 s (crouched 0.8 s) and never sees one 5 m off in the dark.
- **Not checked:** a played run of any route; takedowns in the new rooms; the fight (six men, the Thompson); how the
  rows read as cover (they are 1.8 m: a standing man's hat may show). The new lines (the padlock, "Damn fuses.",
  "Fuse again. I got it.") have no recorded voice: subtitles only.
