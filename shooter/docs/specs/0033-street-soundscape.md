# 0033 · The street soundscape: Delancey Street at night, in the rain

Status: plan, not built (2026-12-16). Audio direction, not code.

## The ask
The user: "The street has no sound, so it's like it's dead. So do something about it."

Coordinates: metres, x runs west to east, -z is north (the river side). The north row's fronts are at z = -11, the
south row's at +11. Lamps stand at z = ±7.6.

Sonic identity in one line: **the rain is the floor, the city is the room, and every lit door leaks a little life.**
The street should sound like a wet, lived-in place that does not care Thomas is in it. It stays sparse and noir. That
means a few clear sources with silence between them, not a wall of noise.

---

## 1. What is silent now, and why it feels dead

What plays on the street today (`game-engine.ts` `updateAmbience`, `updateFoley`):

| Sound | How | Level |
|---|---|---|
| `rain_loop.ogg` | bed, everywhere, not positional | 0.3 |
| `amb_city.ogg` | bed, everywhere | 0.2 |
| `traffic.ogg` | bed, louder only toward the avenue at x -107 | 0.09 (×3.2 at the corner) |
| `bar_murmur.wav` | bed, faded by distance to the Last Call's door (2 to 16 m), **not panned** | 0.45 |
| jukebox song | through the Last Call's wall, low-passed to 650 Hz, only while a song is on | 0.32 |
| `amb_warehouse` / `amb_harbor` | beds for the yard (x > 46) and the river end (x > 74) | 0.22 / 0.3 |
| el train | one `playAt` per pass, range 140 m | 0.55 |
| thunder | every 45 to 105 s, random pan | 0.3 |
| dog barks | `playAt` from the dog, range 40 m | 0.55 to 0.7 |
| passers-by lines | `playAt`, range 32 m | 1 |
| Thomas's steps | `SFX.step`, **dry** steps, not panned | 0.2 (0.3 running) |

Why it feels dead:
- **Nothing on the street has a place.** Apart from the dogs, the train and the voices, every sound is a stereo bed
  that sounds the same wherever Thomas stands and whichever way the camera faces. Walking past the jazz club, the
  diner, Sal's cart or the subway stairs changes nothing.
- **The things you see make no sound.** There are up to 10 traffic cars (`map/traffic.ts`) but no tyres, engines or
  horns. Umbrella walkers, the smokers, neon signs, Sal's griddle and the subway stairs are all silent.
- **The jazz club is mute.** It has its sign, a tower and the singer smoking at its side door, and you hear nothing.
- **Thomas walks on dry floors.** `step_*.ogg` are VESPER's indoor steps, played the same on the street, in the rain.
- **The beds are flat.** `amb_city`/`amb_harbor`/`amb_warehouse` are 22.5 s loops and `rain_loop` is 45 s, which is
  long enough. But they are quiet, at about -28 dBFS RMS, and they are the only texture there is, so the street sounds
  like a recording of a street rather than a place.
- **Nothing happens by chance.** Apart from thunder, no event comes now and then: no horn, siren, foghorn or radio.
  Without those, the street sounds frozen in time.
- CPU note: `SoundBank.bed()` keeps every bed's source running at gain 0, so yard, harbour and bar-talk loops decode
  all the time, even where nobody hears them.

---

## 2. The layers

Volume = the gain before distance (the `on` status factor and the busses below still apply). Range = silent past this
many metres. Falloff stays `playAt`'s `(1 - d/range)²`. "Slots" = how many of that kind can sound at once (the nearest
win).

### 2a. Base beds (not positional, outdoors only, `out` = 1)

| Layer | Source | Loop | Volume | Notes |
|---|---|---|---|---|
| Rain on pavement | `amb/street_rain_pavement.ogg` (new) + `amb/rain_loop.ogg` (existing) | loop | 0.24 each (about 0.34 together) | The new close rain and the existing 45 s rain, layered, so the loop never shows. Both are about -29 dBFS RMS. Keep `rain_loop` alone for the rooms' window rain. |
| City hum | `amb/street_city_hum.ogg` (new) | loop | 0.16 | A far, low city, under `amb_city` (0.12) outdoors. |
| Traffic (avenue) | `traffic.ogg` (existing) | loop | as today | Keep the avenue ramp. |
| Yard / harbour | existing | loop | as today | Keep, but stop the sources while silent (see §5). |

### 2b. Positional loops at real map spots

They loop for as long as they are within range. Beyond range + 4 m the source is stopped. It restarts at a random
offset when Thomas comes back.

| Layer | Source | Position (x, z) | Volume | Range | Slots | Notes |
|---|---|---|---|---|---|---|
| Jazz from the club | existing `juke_*.ogg`, low-passed 900 Hz (2.5 kHz within 3 m of the door) | jazz club door ≈ (-6, 11) | 0.38 | 24 | 1 | No new generation: the jukebox songs are period jazz already. A second, independent music slot, cycling the five songs. Use a different song than the Last Call's. |
| Bar chatter at the Last Call | `bar_murmur.wav` (existing) | Last Call door (14.5, 10.4) | 0.45 | 16 | 1 | Same bed as today, now panned. Ducks to 0.6 while the jukebox plays, as today. |
| Neon buzz | `amb/street_neon_buzz.ogg` (new) | under the signs: Last Call (14.5, 11), Diner (-27, 11), Riverside (-48, 11), Pawn Shop (-2.5, -11), Morelli (-65, -11) | 0.23 | 6 | 1 | Only the nearest sign buzzes. A close detail, never heard from across the street. |
| Sal's griddle | `street_sizzle` (new) | Sal's cart (-70, 10.4) | 0.30 | 10 | 1 | |
| Subway breath | `street_subway_rumble` (new) | stairwell (-10.2, -8.4) | 0.30 | 18 | 1 | Low-passed 1.2 kHz. Every 50 to 90 s, play a +4 dB swell on the same emitter (a train under the street). |
| Gutters and downspouts | `street_gutter` (new) | alley mouths: (-72.5, -11), (-57.5, -11), (10, -11), (47.5, -11), (-60.5, 11), (25.5, 11) | 0.32 | 7 | 2 | This is what makes the rain feel local. |
| Radio in a window | existing `juke_*.ogg`, band-passed 400 Hz to 2.8 kHz (tinny), at a lower rate 0.97 | Tenement window (-21, -11), 2nd floor | 0.16 | 14 | 1 | Plays for 30 to 60 s, then is silent 40 to 90 s (the window shuts). |
| River / harbour | `amb_harbor` (existing bed) | east end | as today | | | Kept as a bed. |
| Umbrella rain | `amb/street_umbrella_rain.ogg` (new) | follows the nearest umbrella walker | 0.40 | 5 | 1 | Pooled: the single slot moves to whichever umbrella is nearest. |
| Car tyres on wet road | `street_car_hiss` (new) | follows a traffic car | 0.38 × (v / CRUISE) | 35 | 2 | Pooled across the 10 cars: the 2 nearest moving cars get the slots. Playback rate 0.85 + 0.3 × v/CRUISE. Parked cars are silent. |

### 2c. Spot one-shots

| Layer | Source | Where | Volume | Range | How often |
|---|---|---|---|---|---|
| Horn | `street_horn` | the car | 0.40 | 60 | Only at someone on foot in its way (Thomas, a walker, a dog), never at another car, and never at random (changed 2026-12-16, at the user's request). One honk after 0.8 s held up (at once if it braked hard from over 5 m/s). If they are still there at 4 s, one long lean (the honk laid over itself, about 1.8 s). Then that car is quiet for 6 s. `hornFor()` in `map/traffic.ts`. |
| Brakes | `street_brakes` (new) | the car | 0.30 | 30 | When a moving car (v > 5) goes to target 0 (it brakes for Thomas or a walker). Cooldown 3 s per car. |
| Tyre splash | `street_tyre_splash` (new) | the car | 0.32 | 20 | Each car moving faster than 6 m/s within 12 m of Thomas: once per pass, 35 % chance. |
| Thomas's wet steps | `sfx/street_wet_step_1..4.ogg` (new, plus jitter ±8 % pitch, ±15 % level) | Thomas (not panned) | 0.22 walk / 0.32 run / 0.08 crouch | | Every stride, as today, but outdoors only. Indoors keep `SFX.step`. |
| Thomas's puddle | `sfx/street_splash_1..2.ogg` (new) | Thomas | 0.25 | | 1 step in 6 when running; every landing outdoors. |
| Walkers' steps | `street_wet_step` (same set), pitched down 0.9 for men | the walker | 0.12 | 10 | From the walk cycle. Only walkers within 10 m, at most 2 steps per 0.15 s overall. |
| Drips | `sfx/street_drip_1.ogg` (new) | the nearest gutter emitter | 0.25 | 6 | Every 3 to 8 s while a gutter is in range. |
| Dogs | existing | the dog | as today | 40 | As today. |
| Siren | existing `siren.wav` (convert to ogg, 4 MB wav) | a far point, south (cam.x ± 80, z 150) | 0.12 | 400 | Every 120 to 240 s, never in combat. |
| Foghorn | `street_foghorn` (new) | far north over the river (cam.x, z -140) | 0.18 | 400 | Every 70 to 140 s. Louder (0.3) east of x 60, toward the river gate. |
| El train | existing | the train | as today | 140 | As today. |
| Thunder | existing | | as today | | As today. |

Left silent on purpose: the lamps (the rain covers any hum, and silence keeps them noir) and the news stand. The
vagrant and the smokers already have their lines, so they need no extra sounds.

---

## 3. The mix

**Busses.** `SoundBank` gets 4 gain busses into `out`: **amb** (beds, emitters, street one-shots), **sfx** (foley,
impacts, dogs), **voice** (VO channels, passers-by lines), **music** (jukebox, jazz, radio). Guns keep `GunAudio`.

**Balance (outdoors, calm).** Voices > Thomas's foley and the near sources > rain > city.
- The rain at about 0.34 is the floor. No layer of the amb bus may be louder than it from more than 4 m away.
- Positional loops peak at 0.3 to 0.45 at their door. The jazz and the bar are the two warm islands, 30 m apart, and
  the dark stretch between them (diner, pawn shop) should be mostly rain, gutters and a buzzing sign.
- Rare one-shots (horn, siren, foghorn) come in quietly, at 0.12 to 0.2. They give a sense of distance, not drama.

**Indoors.** Today's `ROOM_SOUND` levels stay for the beds. Every street emitter and street one-shot is off indoors
(their sources stopped). The amb bus goes through one shared low-pass at 700 Hz while `this.room` is set, so whatever
rain and city stays is heard through the walls. That is a single filter node.

**Under dialogue.** Whenever a line plays (a `say` event, the `thomas`/`morelli` channels, a passer-by's line within
8 m), amb ×0.55 and music ×0.7. Attack 0.12 s, release 0.6 s after the line's `seconds`. SFX are not ducked.

**In combat** (`story.guards.awareness() === 'combat'`, or a shot fired in the last 6 s). amb ×0.5 and music ×0.6.
The far one-shot timers (siren, radio, foghorn) pause. The rain and the jazz go on, quieter: the club
playing on through a gunfight is the noir note. Recover over 4 s once it is quiet.

**Slow motion.** New one-shots already slow down (`rate`). The amb bus also gets a low-pass at 1.5 kHz, and the
beds' rate stays.

**How rain shapes everything.**
- Every outdoor foley sound is the wet one (steps, landing, tyres).
- Ranges are shorter than they would be in a dry street (rain masks), hence 6 to 24 m for local sources.
- Distance dulls high frequencies. `playAt` sends sounds farther than half their range through a shared "far" bus with a
  2.5 kHz low-pass (one node, not one per sound).
- The pauses between sounds are filled with rain, never with true silence.

---

## 4. The sounds (generated 2026-12-16)

Made with `tools/audio/gen_bar_sfx.py --street --keep 1 --extend 8`. The prompts are in its SOUNDS table. Four
takes were made of each sound (six for the brakes), and only the best take by CLAP score was kept, so each one-shot
was a single file. Later, more takes were added for the steps (4) and the splash (2). The engine's pitch and level jitter has to supply the variety. Ask for more takes if the steps
sound mechanical.

**Loops** go in `public/audio/amb/`, one file each. To make them, the 10 s clip was outpainted to about 18 s, cut
into a seamless loop with an equal-power cross-fade (the tail into the head, 1.5 s), and normalised to an RMS level.
The beds are at the existing beds' level (`amb_city` -28.0, `rain_loop` -29.2 dBFS). The point sources are at
-22 dBFS, so they sit over the rain at their spot. A peak ceiling of 0.95 holds some loops under that target (they
are marked *).

| File | Length | RMS dBFS | CLAP | Notes |
|---|---|---|---|---|
| `amb/street_rain_pavement.ogg` | 16.25 s | -29.0 | 0.33 | steady |
| `amb/street_city_hum.ogg` | 16.25 s | -28.0 | 0.17 | re-made with the 1940s prompt, "no car horns" (the user wants no random honks), no music |
| `amb/street_gutter.ogg` | 16.25 s | -22.8* | 0.36 | |
| `amb/street_neon_buzz.ogg` | 16.25 s | -27.7* | 0.25 | crackly (high crest), so it is about 6 dB under target: §2 volume set to 0.23 to make up for it |
| `amb/street_sizzle.ogg` | 16.25 s | -23.6* | 0.36 | |
| `amb/street_subway_rumble.ogg` | 16.25 s | -22.0 | 0.30 | |
| `amb/street_umbrella_rain.ogg` | 16.25 s | -28.9* | 0.42 | spiky drops, about 7 dB under target: §2 volume set to 0.40 to make up for it |
| `amb/street_car_hiss.ogg` | 16.25 s | -22.0 | 0.31 | swell flattened (`flatten()`, an envelope taken round the loop): range 15 → 9 dB, still seamless |

**One-shots** go in `public/audio/sfx/`, named `<name>_1.ogg`. They are trimmed and peak-normalised to 0.7, like the
bar's. Short ones with no clear hit (steady noise, which EzAudio often makes for steps) are now rejected (`impulsive()`).

| File | Length | CLAP | Notes |
|---|---|---|---|
| `sfx/street_wet_step_1..4.ogg` | 0.21 to 0.34 s | 0.27, 0.24, 0.27, 0.15 | 4 takes, matched to about -24 dB RMS. _4 is a scuffier, longer step (turned down 8.5 dB) |
| `sfx/street_splash_1..2.ogg` | 0.70 / 0.32 s | 0.24, 0.11 | _1 has two small splashes in it, _2 one |
| `sfx/street_tyre_splash_1.ogg` | 2.50 s | 0.17 | weak match: a long wet whoosh rather than a clear splash |
| `sfx/street_horn_1.ogg` | 0.89 s | 0.36 | |
| `sfx/street_brakes_1.ogg` | 1.22 s | 0.33 | second prompt ("a short squeal of car brakes, tires screeching to a stop"); the first scored 0.04 |
| `sfx/street_drip_1.ogg` | 2.00 s | 0.36 | |
| `sfx/street_foghorn_1.ogg` | 4.57 s | 0.33 | |

Reused files: the jazz and the radio use `music/juke_*.ogg`, and the siren is `sfx/siren.wav`, still a 4 MB wav
(convert it to ogg). The train, dogs and `amb/bar_murmur.wav` are also reused.

The script now writes `street_*` and `dog_*` sounds under their own names, never `bar_`. A loop that keeps more than
one take gets `_<n>`, so takes never overwrite each other. Re-runs skip files that already exist (`--redo` remakes
them).

---

## 5. Code changes

**`sound-bank.ts` (`SoundBank`)**
- `busses`: `amb`, `sfx`, `voice`, `music` GainNodes into `out`, plus a shared `far` low-pass (2.5 kHz) and an `indoor`
  low-pass on amb. `play`/`playAt` take a `bus` argument (default `sfx`). `bed()` connects to `amb`.
- `bed()`: after a bed has been at target 0 for 2 s, stop its source. Restart it at a random offset when it is raised.
  Optional `rate` argument (for the two rain takes).
- New `emitter(id, url, opts: { volume, range, filter?, rate? })` returns a handle with `setPos(x, z)` and `setLevel(v)`.
  Each emitter is one looping source, gain and panner (plus an optional biquad). New `updateEmitters()`, called once a
  frame from `setListener`, computes `(1 - d/range)²` and the pan the same way `playAt` does. It starts or stops sources
  with 4 m hysteresis and keeps only the top `MAX_LOOPS = 6` by audible level. It calls `setTargetAtTime` only when
  the level changes by more than 0.01.
- **Voice cap:** `MAX_ONESHOTS = 14`, and the amb bus's one-shots at most 5 of those. When the cap is full, a new
  quieter sound is dropped, never cutting one that is playing. Count active sources in `play()` / `onended`.
- `duck(bus, level, seconds)`: holds a bus at `level` for `seconds`, then releases. `setIndoor(on)` and
  `setCombat(on)` set the bus gains and filters.
- `musicLoop(id, urls, filter)`: a second music slot, apart from `song()`, for the jazz club and the radio. It plays a
  playlist on an emitter.

**`sfx.ts`**: `STREET` (one-shot sets: `wetStep`, `splash`, `tyreSplash`, `horn`, `brakes`, `drip`, `foghorn`,
`siren`), `STREET_LOOPS` (the loop urls), `STREET_LEVEL` (the volumes and ranges in §2). In `BEDS`, add `streetRain`
and `cityHum`.

**New `street-sound.ts` (`StreetSoundscape`)**, owned by the engine. It holds the emitter table (positions from
`STORY_SPOTS`, `SUBWAY`, and the alley slots in `layout.ts`), the pooled car, umbrella, gutter and neon slots, and
the random timers (siren, foghorn, radio window, subway swell, drips).
`update(dt, { listener, indoors, combat, cars, umbrellas })` does all the per-frame work. Assigning the pooled slots
uses a nearest-N pick over at most 10 cars and the walkers, which is cheap.

**`map/traffic.ts` (`Traffic`)**
- `moving(out: { x, z, v, id }[])`: fills a reused array, with no allocation per frame.
- `onEvent?: (kind: 'horn' | 'brake', x, z) => void`: fired in `update()` when `car.stuck` crosses 1.2 s (then every
  4 s), and when `target === 0 && car.v > 5` (brake, with a per-car cooldown).

**`map/pedestrians.ts` (`Pedestrians`)**
- `onStep?: (x, z, heavy: boolean) => void`: fired from the walk and run cycle (with stride from `stride.walk/run`),
  only when `p.pos` is within 10 m of the camera, checked before the call.
- `umbrellas(out)`: the positions of the umbrella walkers who are walking.

**`game-engine.ts`**
- `updateAmbience`: outdoors, layer `BEDS.streetRain` over `BEDS.rain` and `BEDS.cityHum` under `BEDS.city`, and keep the room levels from
  `ROOM_SOUND` indoors. Move `bar_murmur` onto an emitter at `lastCallDoor`. Call `this.street.update(...)` with
  `combat = guards.awareness() === 'combat' || sinceShot < 6`. Call `s.setIndoor(this.indoors)`.
- `updateFoley`: outdoors use `STREET.wetStep` (and a 1-in-6 `splash` when running, and on landing). Indoors keep
  `SFX.step`.
- Where a line is said (`pedestrians.onSay`, `thomasSays`, Morelli), call `sounds.duck('amb', 0.55, seconds)` and
  `duck('music', 0.7, seconds)`.
- In the constructor, wire `traffic.onEvent` and `pedestrians.onStep` to `sounds.playAt(..., 'amb')`.
- `preload` the street loops when the street first comes up, not at boot.

**CPU budget (slow machine):** at most about 4 beds + 6 positional loops + 14 one-shots ≈ 24 live sources. Nodes
are 1 biquad per filtered emitter plus 3 shared filters. No ConvolverNode, no PannerNode HRTF (only StereoPanner).
Per-frame work is O(emitters + 10 cars + walkers), with no allocations.

## Order of work
1. Generate the 15 sounds, and listen to each.
2. Busses, emitters, voice cap and bed stopping in `SoundBank`.
3. Wet steps and the new rain and city beds. This is the biggest gain for the least work.
4. Jazz, bar, neon, Sal's, subway and gutter emitters.
5. Cars (hiss, horn, brakes, splash) and walkers (steps, umbrella).
6. The rare events, ducking, and the combat and indoor mix. Tune the levels on the slow machine.
