# 0031 · The starting mission: "Rain on Delancey Street", made coherent

Status: proposal, 2026-12-16. Narrative direction only; no code changed.

The ask: "look at the story and structure a coherent starting mission. If we have to change the map or add things
we'll do it, no problem."

The short version: almost everything the first mission needs is already built. The problem is the order. The game
never sends the player to the Riverside, which is the case the intro sets up. It gives the same fact ("Dock Seven")
seven times. One clue gives away Act IV. This proposal makes the hotel the middle of the mission, so its watch room
becomes the turning point, and it changes about 30 lines and 6 small pieces of logic.

---

## 1. What exists now

### The beats, in the order the code allows (`engine/story/chapter1.ts`)

| # | Where | What happens | Source |
|---|---|---|---|
| 0 | Prologue | 23:47. Hart has been gone three nights; his last case was the girl in Riverside 305, who has an eye painted over her bed. The last line: "Tonight, I find out who's watching." | `public/cutscenes/intro/cutscene.json` |
| 1 | Street | Thomas starts outside, holstered, with $20. A thought tells him the Eye's men only watch in public (`streetHint`). The objective: *Check the agency.* | chapter1.ts:599, thomas-lines.ts:22 |
| 2 | Office | On first entry, a comic: one of the Eye's men is in the office. He has been at Hart's door, and he goes out by the window. Clues: the answering machine (Hart: "the girl from the Riverside… I'm going to take a look") and the city map (two pins: the Riverside and the docks). The objective: *Get Hart's spare key from the barman.* | chapter1.ts:784-796, `office_intruder/comic.json` |
| 3 | Last Call | The barman hands over the key. A "cousin" in a flat cap asked him for it tonight. He also says Hart left after a call on the pay phone. Buy a drink and he adds that the Riverside girl was in once with Hart. The objective: *Open Hart's room.* | chapter1.ts:1451-1517 |
| 4 | Hart's room | The case board (a clue: Vale, the Riverside, Dock Seven at midnight, six people who "moved away", and Thomas photographed "in broad daylight"). The drawer holds $40 and 12 rounds of .38. The objective jumps to *Follow Hart to the docks: through Delancey Freight.* | chapter1.ts:134-138, 1381-1397, 1402-1407 |
| 5 | Yard (x 50-88) | One warning, then a fight or stealth. Six guards. The gate guard carries Hart's matchbook ("305"). Reading the manifest starts the ambush. | chapter1.ts:479-551, 917-920 |
| 6 | River end | The black car brings four men, who leave after 40 s. Then the river road opens, and the chapter ends with the outro: "…Dock Seven." | chapter1.ts:1878-1966 |

**Optional, not on the objective path:**
- **The Riverside** (spec 0026, 0027). In the lobby: the clerk, the register, the bellhop, the lady and the elevator man. On the third floor: the cousins in 305, the notebook under the bed, and the maid. Room 309 is the watch room. Getting in takes a stealth lift of the pass key, and the watch log burns if an alarm goes up first.
- **The alley door** leads to the back room (cork board: Dock Seven, "midnight"). Through the trapdoor is the tunnel, which comes up through the hatch into the yard.
- **The Tenement**: flat 2A by the fire escape, the plank over the shaft, 2B, then the hall. The story there is a dock worker who "moved away".
- **The street**: Morelli's (a shop), Sal's cart (+25 health), the Herald, the pawn shop's card, the vagrant (a talk), and the passers-by (one line each, plus gun and witness reactions).

### Characters
- **Thomas Pierce.** He narrates. He starts holstered, but owns all four guns plus his fists (`START_RESERVE`, loot.ts:38).
- **Jack Hart.** Absent; we only see his traces. He watched the Riverside lobby four nights, went up the stairs, and was last seen heading for the river.
- **Iris Vale ("V.").** Absent. She went out 305's window three nights ago at 1:30.
- **The Eye's men.**
  - 4 lookouts: they know his name and only watch;
  - 6 yard guards;
  - 5 in the back room (spec 0041; it was 2);
  - 2 in the tunnel;
  - 3 at the hotel: two "cousins" and the hall man with the pass key;
  - 4 in the ambush;
  - the intruder in the flat cap;
  - "Mr. Smith", who keeps the log and is never seen.
- **Delancey.**
  - the barman and the Last Call's regulars;
  - Morelli;
  - the vagrant;
  - the passers-by: commuter, secretary, old gent, cabbie, singer.
- **The Riverside.**
  - the clerk;
  - the bellhop;
  - the lady;
  - the elevator man (Mr. Pruitt);
  - the maid;
  - the salesman (his letter to Margaret).
- **Never seen:** the 2A docker and the 2B seamstress.

### Places
- **Delancey Street**, x -90 to 88 (`map/layout.ts`):
  - north row: the tailor, Morelli, Pierce & Hart, the lot (the poster), the Tenement, the pawn shop, the drugstore, books, the barber, the cafe;
  - south row: the laundry, Sal's, the Riverside (across from the agency, spec 0032), the diner (the vagrant), the jazz club, the Last Call, the side street, the Odeon, Saint Lucan Clinic.
- **Rooms** (`map/rooms/index.ts`): the office, Hart's room, the bar, the back room, the tunnel, the hotel lobby, the third floor with 305 and 309, flats 2A and 2B, the shaft and the hall.
- **Outside**: the yard and the river road.

---

## 2. Coherence problems

**A. Structure**
1. **The case the intro sets up is optional.** The intro, Hart's message, the city map, the barman and Hart's board all point to the Riverside. Yet the objective after the board goes straight to the docks (chapter1.ts:369, 1402-1407), and no objective ever names the hotel. A player who follows objectives skips the notebook, the watch log and the turning point.
2. **The whole mission can be skipped.** The yard is open from the first second. Walk east, read the manifest, survive 40 s, and the chapter is over (chapter1.ts:658-670). The river gate checks only `ambush === 'over'`.
3. **Too much "Dock Seven", and no escalation.**
   - The same fact comes from seven places: the map pin, the alley voices, the cork board, Hart's board, the notebook, the tally marks and the torn directory page.
   - The board, the cork board and the notebook all add "midnight".
   - Nothing after the office tells Thomas something he didn't already know about *where*. Clues should tell him *why*, *who* and *what it costs*.
4. **The matchbook pays off nothing.** It says "305", which the intro already said. In the current order it often turns up after the hotel. The hotel lookout's "Who's in 305?" line waits on it (chapter1.ts:1592), so that line is backwards too.

**B. Contradictions**

5. **Hart's case board gives away Act IV.** "ME, ON DELANCEY STREET, IN BROAD DAYLIGHT… 'WHO IS HE IN THE DAY?'" (chapter1.ts:137). This breaks the Act I rule that Thomas doesn't believe in conspiracies (STORYLINE §5) and canon rule 9. Nobody in Vesper has seen daylight. Thomas reads it out (thomas-lines.ts:105) without any reaction, and nothing follows from it.
6. **The watch log against the ambush.** The log says "PIERCE. LET HIM LOOK. HE GOES TO THE DOCK LIKE HART DID." (chapter1.ts:198). Then a car of four tries to kill him on the way to the dock ("Somebody saw me take that manifest", thomas-lines.ts:32). Either they are letting him come or they are killing him. As written, it's both.
7. **The Riverside's key.** The clerk says the hook "has been empty since the cousins went up" (chapter1.ts:1185). His Charisma line says the 305 key turned up in his day coat *last week* (chapter1.ts:1191). And the cousins kicked the door in (`h_door`), so they had no key.
8. **Hart's drink.** The singer says "Bourbon, no ice" (pedestrians.ts:249); the barman says "He drinks rye" (chapter1.ts:1496).
9. **The fire escape is not "out back".** The bellhop says she went down "the fire escape out back" (chapter1.ts:1230). 305's window lets Thomas down onto Delancey itself (`HOTEL_FIRE_ESCAPE`, rooms/index.ts:19), since spec 0032 on the south sidewalk at x -53.25, facing the agency.
10. **Frost too early.** The back room crate and the tunnel trolley have "frost" (chapter1.ts:277, 302). LEVELS.md:75 keeps frost for Dock Seven's reveal: on Delancey the crate is "cold and wet but has no frost".
11. **The phones are out of order.** 309's telephone is "the same army set as in the tunnel" (chapter1.ts:261, thomas-lines.ts:134). On the main path, 309 comes before the tunnel.
12. **Hart's door has two texts.** The sight `hartsDoor` says "HART HAS THE ONLY KEY" (chapter1.ts:266-270), while `hartsLock` says a spare is with the barman. `hartsDoor` is never shown, so it is dead text.
13. **Thomas sounds too knowing.**
    - To the clerk: "Nobody remembers the day. Nobody's supposed to." (chapter1.ts:1194).
    - To the elevator man: "Nobody remembers before the tone." (chapter1.ts:1317).

    Both lines name a conspiracy in Act I. The crack should be other people's, and Thomas should shrug it off (canon rule 3; Act I rules).
14. **The Odeon and Saint Lucan Clinic are on the wrong street.** Their fronts stand on Delancey inside the Eye's yard (layout.ts:237-239). Canon puts the clinic on Merrow Street downtown and the Odeon in the Narrows (STORYLINE §2). Thomas has to "discover" both in Act II.
15. **Thomas arrives with an arsenal.** A PI who starts with a silenced pistol, a shotgun and a Thompson with 100 rounds (loot.ts:38) leaves nothing to find. LEVELS.md:676 plans "Pistol; trench gun; the tommy gun (dropped by dead gunners)".

**C. Things with no purpose yet**

16. **The Tenement thread** (2A, the plank, 2B, the hall) has good writing and no payoff. It is never linked to Hart or the Eye. The "red sleeve half sewn" in 2B hints at armbands, but nobody picks the hint up.
17. **The pawn shop** is a closed door with a lookout. **Morelli** sells ammo, and has no tie to Hart. **Sal** is a cart.
18. **The DETECTIVE award needs every clue** (chapter1.ts:1985). A burnt watch log makes it impossible from then on.

**Small things:**
- The agency lookout says Hart "hasn't been all week", but he has been gone three nights.
- Spec 0011 still says "clues out of 6"; there are 12.

---

## 3. The proposed starting mission

**Title:** Chapter One: Rain on Delancey Street (kept).

**Premise.** Hart has been gone three nights. Tonight Thomas follows his partner's trail down one street. It leads to a hotel room, then to a room where the Eye has been watching the agency, and finally to the knowledge that Hart didn't vanish: he was *collected*, and Thomas is next.

**Hook.** The intro's last line, "Tonight, I find out who's watching.", becomes the mission's spine. It pays off in 309.

**Player's goal.** Find out where Hart went. The objectives say it plainly at every step.

**Shape.** Investigation, then a stealth set piece (the Riverside's third floor), the turn, a stealth or fight descent (the alley route or the gate), and one forced fight (the ambush). The street itself stays peaceful unless Thomas breaks it.

### Beats

| # | Where | The player does | Learns (the lead to the next beat) | Uses | Play |
|---|---|---|---|---|---|
| 1 | Delancey, at the agency | Walks to the agency past the lookouts. Each one calls him "Pierce". | The Eye is on the street, and it knows him. | `streetHint`, the lookout lines | Calm |
| 2 | The office | The intruder comic. The answering machine and the map. | Hart went to the Riverside for a girl in trouble. The Eye wants something behind Hart's door. **Next:** the spare key at the Last Call. | Built as is | Calm |
| 3 | The Last Call | Talks to the barman. Can buy a drink. | The key. A "cousin" asked for it tonight. Hart left after a call **from a woman** (new half-line). He had the girl in here once. **Next:** Hart's room. | Barman talk, one line extended | Calm |
| 3a | On the way (optional) | Morelli's: **"Hart ordered this last week. Paid for. Said you'd be by."** It's a silenced .32. Plus the vagrant, Sal's and the Herald. | Hart expected trouble, and expected Thomas to follow him. | New Morelli line and item | Calm |
| 4 | Hart's room | Reads the case board. Takes the drawer's $40 and rounds. | Vale, 305, Dock Seven, six people "moved away". In the middle, a photo of Thomas on Delancey, **taken from high up across the street**. Hart's pencil: "WHO'S WATCHING TOM?" **Next (new objective):** *Find out what Hart found at the Riverside.* | Board rewritten | Calm |
| 5 | The Riverside lobby | Holstered. Talks to the clerk, the bellhop, the lady and the elevator man. Reads the register. | Hart sat here four nights and went up the stairs. Two "cousins" went up an hour ago, and one stays in the hall. **Next:** the third floor. | Built; two lines fixed | Talk |
| 6 | The third floor | **The stealth set piece.** It has two goals in either order: 305 (the notebook is under the bed while the cousins tear the room apart) and 309 (the maid tells him the hall man took her pass key; lift it from behind). | 305: "Dock Seven, midnight. The Eye is somebody we know." Hart hid it for Tom. | Built (spec 0026/0027) | Stealth, or a fight if spotted |
| 7 | **309: the turn** | Gets in before the alarm. | **The watch room.** Binoculars and a long-lens camera on the agency window: this is where the board's photograph came from. Photos of Vale, Hart and Pierce, with an eye over his face. The log: they phoned the yard about Hart, and "PIERCE. LET HIM LOOK. HE GOES TO THE DOCK LIKE HART DID." The field phone: "1 · ROOM. 2 · YARD. 3 · HOTEL." Hart never found the Eye: the Eye let him find it. The same is happening to Thomas. **Next:** *Find the Eye's "room" on Delancey* (the phone's line 1). | Built; phone text and one prop changed | Calm, after the stealth |
| 7b | (alarm raised) | The log burns. | He still gets the photos, the binoculars, the field phone and the ashes ("…DOCK 7…"). The lead holds. | Built | |
| 8 | Out the window | Goes down 305's fire escape onto Delancey, the way Vale went, and the way Hart went after her. | The street looks different now: the lookouts aren't guarding it, they're *letting him through*. | `hotelWindow` thought, extended | Calm |
| 9 | The alley door, then the back room | Moves the lookout (Charisma, the whistle, or a fight that breaks the peace). Listens at the door. Inside: two men, three bulbs to shoot. | Voices: "moved by morning. Dock Seven." The ledger: twelve crates a night, every line "COLLECTED". The cork board now gives **the timetable**: "YARD · TRUCK 1:30 · D7 BEFORE THE TONE." | Built; cork board rewritten | Stealth or fight |
| 10 | The tunnel | Under the street, from pier to pier, five bulbs. | How the crates leave without crossing the street. The tally: "D7 →". | Built | Stealth or fight (a Thompson man: his drum is the first Thompson Thomas can pick up) |
| 11 | The yard | Arrives by the hatch, behind the guards, or by the front gate with its one warning. Takes the gate guard down or searches his body. | **Hart's matchbook** on one of the Eye's men: "Hart never gave a light away in his life. Somebody took it off him." Hart came through here *as a prisoner*. Then the manifest: twelve crates, consigned to a red eye. | Built; matchbook thought new | Stealth or fight |
| 12 | **Climax: the black car** | Reading the manifest brings the car. Survive 40 s, or put all four down. | They want him **alive**: "Alive, he said! Take him alive!" On the pistol man, a **collection slip**: "D7 · BEFORE THE TONE. HART, J." (struck through) "PIERCE, T." | Built; new barks and a carried clue | Forced fight: they come with saps and shoot at his legs, and each man goes for the kill only after about 30 s. If they bring him down, he is **taken alive**: his last thought ("…So this is how Hart went."), a fade to black, then the **Taken Alive** game over ("…By the tone he'll be a crate at Dock Seven."), and Try again. Being taken is a failure, not a story branch: mission 2 needs Thomas at Dock Seven free, arriving under his own steam. |
| 13 | Resolution: the river road | Takes the river road. | The outro (kept): "…the tyre tracks… towards the docks. Dock Seven." | Built | End |

**The hook into mission 2 (Dock Seven, built in VESPER).** The slip says Hart was shipped and that Thomas is booked on the same load. Dock Seven's frost-lined crate (no body), the wristband and the Enforcer's "Go home, Pierce. It's late." then answer "the Eye is somebody we know" on its surface level, as the canon wants.

### How the clues chain (each one names the next place)

```
answering machine ─► "Riverside"            map ─► Riverside + docks
intruder at Hart's door ─► spare key ─► barman (the Last Call)
barman ─► key, "a woman called him" ─► Hart's room
case board ─► "who's watching Tom?" + Vale/305 ─► the Riverside
clerk/bellhop ─► the stairs, the man in the hall ─► third floor
maid ─► the pass key / 309          notebook (305) ─► Dock Seven
309 ─► who was watching (pays off the intro) + "let him look" + phone "1 · ROOM" ─► the alley door
back room ─► timetable, trapdoor ─► tunnel ─► yard
matchbook ─► Hart was taken here      manifest ─► the car
collection slip ─► Dock Seven, before the tone (mission 2)
```

**The gate.** The river road opens only once the ambush is over **and** Thomas has the notebook or has been inside 309. Without them, Thomas says "Not yet. Hart went to the Riverside before he ever went near the river. So do I." The yard and the alley stay open the whole time, so the sandbox survives.

**Optional threads, kept and given a purpose:**
- **The Tenement.** The 2A dresser also holds a union card, "DOCK SEVEN GANG · W. KOZAK". The docker who "moved away" walked out on his own two feet (the boot prints) and went to work at Dock Seven. Mission 2's dock workers can include him.
- **2B's red sleeve** becomes plain: "piecework: red armbands, a dozen to a bundle". It shows the Eye is a business that pays the street.

---

## 4. Changes needed

Kinds: **R** = reuse as is · **S** = small change (a line, a condition, a text) · **N** = new build. Sizes are rough. "Re-voice" means regenerating with `gen_thomas.py` or `gen_street.py`; new guard barks need a voice matched to VESPER's guard voices 1-5.

| # | Change | Kind | Size |
|---|---|---|---|
| 1 | **New objective** `riverside`: "Find out what Hart found at the Riverside." `officeLead()` sets it after the board, in place of `docks` (chapter1.ts:1402-1407). | S | 10 lines |
| 2 | **New objective** `room`: "Find the Eye's \"room\" on Delancey.", set on `phone309`, `watchLog`, `ashes` or `notebook`. Then `docks` on entering the yard or the tunnel. | S | 15 lines |
| 3 | **River gate:** also require `found.has('notebook') \|\| seen.has('in309')`. New Thomas line `riverHotel`: "Not yet. Hart went to the Riverside before he ever went near the river. So do I." | S | 5 lines + 1 VO |
| 4 | **Hart's case board** (chapter1.ts:137) rewritten: "…ONE PHOTOGRAPH IN THE MIDDLE: ME, ON DELANCEY STREET, OUTSIDE OUR DOOR, TAKEN FROM HIGH UP ACROSS THE STREET. A GREY JACKET I DON'T OWN. UNDER IT, IN HART'S HAND: \"WHO'S WATCHING TOM?\"" Thomas reads (thomas-lines.ts:105): "Hart's board. The girl, the Riverside, Dock Seven. People who moved away. And in the middle, me, outside our own door. Taken from up high, across the street. Who's watching me, Jack?" | S | text + 1 VO; the clue picture repainted |
| 5 | **309 binoculars** text and read: "ON THE SILL, FOCUSED ACROSS THE STREET ON THE WINDOW OF PIERCE & HART. NEXT TO THEM A CAMERA WITH A LONG LENS. SO THAT'S WHERE HART'S PHOTOGRAPH CAME FROM." Add a camera prop on the sill (hotel-floor.ts). | S + N prop | 1 VO, a small mesh |
| 6 | **phone309** (chapter1.ts:261, thomas-lines.ts:134): "AN ARMY FIELD TELEPHONE, ITS WIRE OUT OF THE WINDOW AND DOWN TO THE STREET. CHALKED ON THE CASE: \"1 · ROOM. 2 · YARD. 3 · HOTEL.\" THE HOTEL IS THIS. THE YARD IS DELANCEY FREIGHT. WHERE'S THE ROOM?" **tunnelPhone**: "THE SAME ARMY SET AS IN 309…" | S | 2 VO |
| 7 | **Cork board** (chapter1.ts:158) becomes the timetable: "A MAP OF THE DOCKS, DOCK SEVEN CIRCLED IN RED. PINNED UNDER IT, A ROTA IN PENCIL: \"12 · YARD · TRUCK 1:30 · D7 BEFORE THE TONE.\"" The read is reworded to match. | S | 1 VO |
| 8 | **No frost on Delancey:** `crate` and `trolley` (chapter1.ts:277, 302). "A LINING OF TIN, COLD AND WET, LIKE THE INSIDE OF AN ICEBOX." | S | 2 VO |
| 9 | **Matchbook** text (chapter1.ts:170): keep "305", and change the last sentence to "HART NEVER GAVE A LIGHT AWAY IN HIS LIFE. SOMEBODY TOOK IT OFF HIM." | S | 1 VO |
| 10 | **Hotel lookout:** the "Who's in 305?" choice waits on `register`, not `matchbook` (chapter1.ts:1592). | S | 1 line |
| 11 | **Ambush barks:** on arrival, "Alive, he said! Take him alive!" and "Don't kill him, you idiot!". The `ambush` thought becomes: "A black car, no plates, coming slow. They're not here to kill me. They're here to collect me." The ambush AI stays as it is: it is still a fight. | S + N VO | 2 guard barks + 1 VO |
| 12 | **Collection slip:** a new clue `slip` carried by `amb4` (`carries: 'slip'`): "A TYPED SLIP FROM HIS INSIDE POCKET. \"D7 · BEFORE THE TONE.\" TWO NAMES UNDER IT. \"HART, J.\", STRUCK THROUGH IN PENCIL. \"PIERCE, T.\" NOT STRUCK THROUGH. NOT YET." Thomas reads it the same way. If every ambush man got away, the slip lies in the road where the car stood. | N | ~25 lines, 1 VO, a clue picture |
| 13 | **Barman** (chapter1.ts:1463): "Then a call came on the pay phone for him. A woman. He took it, and he went." | S | re-voice 1 |
| 14 | **Singer** (pedestrians.ts:249): "Hart used to sit at the bar. Rye, no ice. Haven't seen him in days." | S | re-voice 1 |
| 15 | **Clerk key** (chapter1.ts:1185): "The hook's been empty a week, sir. Since before the cousins. They didn't need a key." The second line is kept. | S | re-voice 1 |
| 16 | **Bellhop** (chapter1.ts:1230): "…on the fire escape over the street. No shoes…" | S | re-voice 1 |
| 17 | **Thomas, less knowing:** to the clerk, "Nobody remembers the day, friend. That's what the day is for." To the elevator man, "Before the tone. Sure. And I was a choirboy." | S | 2 VO |
| 18 | **hotelWindow thought** extended: "Down the fire escape, the way she went. The way Hart went after her. Her other shoe is on the second landing." | S | 1 VO |
| 19 | **Morelli and Hart's order:** the first visit offers the silenced .32 free: "Hart ordered this last week. Paid for. Said you'd be by." The shop then sells its rounds. | N | ~30 lines (a shop flag, one item), 1 Morelli VO |
| 20 | **Starting kit:** story mode starts with the .38 (`pistol`) only. The silenced .32 comes from Morelli (#19). The shotgun is the trench gun in the back room's rack. The Thompson comes from a dead tommy man: his gun and his drum. | N | Arsenal gets owned weapons: ~60-100 lines, plus a weapon-pickup line in loot |
| 21 | **Map:** rename the Odeon and Saint Lucan Clinic fronts inside the yard (layout.ts:237-239) to `ARCTIC ICE CO.` (cold storage, to go with the cold crates) and `DELANCEY FREIGHT · OFFICE`. Keep both models, re-signed. | S | 2 lines (+ sign textures if baked into the models) |
| 22 | **Remove** the dead `hartsDoor` sight and its read (chapter1.ts:266-270, thomas-lines.ts:83). | S | delete |
| 23 | **DETECTIVE** counts every clue except `watchLog`, or takes `ashes` in its place (chapter1.ts:1985). | S | 2 lines |
| 24 | **Tenement payoff:** the 2A dresser also gives a sight, "A UNION CARD: DOCK SEVEN GANG, W. KOZAK. HE DIDN'T MOVE AWAY. HE WENT TO WORK." The `machine` sight becomes "…A RED ARMBAND HALF SEWN UNDER THE FOOT. A BUNDLE OF THEM, DONE, BY THE DOOR. PIECEWORK." | S | 2 texts, 2 VO; an armband bundle prop (optional) |
| 25 | **Agency lookout** "Hasn't been all week": keep. It is a VESPER recording, and a lie from an Eye's man works. | R | 0 |
| 26 | Everything else in §1's beat list, including the 305/309 stealth, the back room, the tunnel, the yard AI and the ambush timing | R | 0 |
| 27 | Fix spec 0011's "clues out of 6". Add one line to STORYLINE §5, ch.1, naming 309 and the collection slip. | S | docs |

**Total:** about 15 text and line edits, 6 small logic changes, 2 new systems (owned weapons; Morelli's one-off item), 1 new clue with a picture, 1 prop, and roughly 20 voice lines to regenerate. No new rooms. One evening for the narrative changes, one or two more for the weapon ownership.

---

## 5. Open choices for the user

The proposal above already uses the recommendation for each of these.

1. **Hart's photograph of Thomas (#4).**
   - (a) **Recommended:** taken from across the street, with the grey jacket he doesn't own. It sets up 309 and quietly seeds chapter 4's grey work jacket.
   - (b) Keep "in broad daylight" and "Who is he in the day?", and give Thomas a shaken line about it. Stronger, but it spends Act IV's twist in the first room.
   - (c) Drop the photograph and let 309 carry it all.
2. **How hard the hotel gate is (#3).**
   - (a) **Recommended:** a soft gate at the river road only. The yard and the alley stay open, and the ambush just won't end the chapter until the hotel is done.
   - (b) A hard gate: the yard guards don't spawn until the turn.
   - (c) No gate (as now): the objective just suggests the hotel.
3. **Starting weapons (#19-20).**
   - (a) **Recommended:** the .38 only, then earn the rest (Morelli, the rack, the dead).
   - (b) The .38 plus the silenced .32 at the start, with no Morelli beat.
   - (c) All four, as now.
4. **What the black car wants (#11-12).**
   - (a) **Recommended:** to collect him alive (the barks and the slip). The fight is the same.
   - (b) To kill him (as now), and cut "LET HIM LOOK" from the log.
   - (c) No car if 309's log was taken clean and nobody saw him in the yard: a stealth reward, with the slip found on the gate guard instead.
