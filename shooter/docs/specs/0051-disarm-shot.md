# 0051 — The disarm shot

2026-12-19, the user: "Implement the disarm shot."

- **The skill** (`disarm`, the fourth in the case file; 1 point to unlock): a single round (not buckshot) that passes
  within 16 cm of the gun in a man's hand, before it hits anything else, takes the gun instead of wounding him. Each
  rank adds 1 cm (`Progression.disarmRadius`).
- **What happens** (`GameEngine.disarm`): the gun spins out of his hand, falls, bounces and lies there 40 s (a copy of
  his gun's mesh, no physics body); sparks and a metal ring; his arm is thrown back (hit-react) and he reels 0.8 s; he
  loses no health; the note DISARMED and 20 XP.
- **After** (story guards; the user, later the same day: "some pick up their guns again, some run away. They don't simply
  disappear"). A coin toss when the gun leaves his hand (`DISARMED.fetchChance` 0.5):
  - **He goes back for it**: runs to where it fell, stoops 0.7 s, and has it in his hand again, alert. If Thomas is
    standing within 2.2 m of the gun and nearer it than he is, he gives it up and runs. So does he if it is gone.
  - **He runs** from Thomas at 5.6 m/s. He is never taken off the map. 26 m away he stops and looks back, and runs
    again if Thomas closes. Where the place stops him (a wall, a fence, the map's own edge) he turns and watches
    Thomas, and bolts again when Thomas comes within 3.5 m or after 4 s.
  - Either way he can be shot or taken down. In the arena (waves) a disarmed man comes on with his fists instead.
- Only a man with his gun out can be disarmed: one who has not drawn has nothing in his hand to hit.
- Checked by stepping the game by hand: the round's line finds the gun and a line 6 cm off at 7 m does not; the gun
  leaves his hand, lands and rests; one man fetched it and was armed and alert a second later (the gun gone from the
  ground); one ran 6 m -> 10.4 m to a fence, stood cornered, tried again, and was still on the map 14 s on; 400 tosses
  came out 202 / 198. Not checked: a real trigger pull with the
  crosshair on the hand.

## Changed later the same day (the user)

- **The skill is a chance, not an aim.** Any hit that leaves an armed man standing takes his gun with odds
  `Progression.disarmChance`: 15 %, +5 points a rank (to 100 %). The round no longer has to pass by the gun.
- **Lines** (`DISARM_LINES` in story/guards.ts, recorded per voice by tools/audio/gen_guards_indextts.py): a cry as the
  gun goes; scared lines running; begging when cornered; sore lines going back for it; a line when he has it again.
- **He runs out of the map.** On the open street (`runOut`, `WAYS_OUT`) a running man makes for the avenue end or the
  side street, whichever Thomas is not standing in, goes through the wall that only stops Thomas, and is removed 18 m
  past it. Indoors, in the yard and at the dock there is no way out and he does as before. A man who carries
  something the case needs (`spec.carries`) never leaves the map.
- **A man who has run counts as dead for the missions**: `Guard.alive` is false once he is disarmed and running
  (`Guard.fled`); `enemy.alive` still says whether he is a body (loot, bodies found, takedowns).
- **He runs with empty hands**: `run_unarmed`, the fist-fighters' run lent to the gunmen at load
  (`ThugLibrary.lendRuns`), and the relaxed idle and walk.
- **Turning on the spot** (thug-model.ts `turn`): the walk's legs alone step under whatever stance he holds, so his
  arms no longer change pose.
