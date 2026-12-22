/**
 * Delancey Street at night, in the rain (spec 0033): the street's positional loops (the jazz club, the Last Call's
 * talk, a buzzing sign, Sal's griddle, the subway, the gutters, a radio in a window, umbrellas, tyres on the wet
 * road) and its now-and-then sounds (drips, far horns, a siren, the foghorn, a train under the street, tyre splashes,
 * walkers' steps). The SoundBank culls the loops to the loudest few; this decides where they are and how loud.
 * Owned by the engine; every frame's work is a few short loops over fixed tables, with no allocation.
 */
import { CRUISE, type CarEvent, type MovingCar } from './map/traffic';
import { BUILDINGS, FENCES, FRONT, SUBWAY, YARD_X } from './map/layout';
import { STORY_SPOTS } from './map/story-dressing';
import { BEDS, JUKE_SONGS, pick, STREET, STREET_LEVEL as L, STREET_LOOPS } from './sfx';
import type { Emitter, SoundBank } from './sound-bank';

interface Pt {
  x: number;
  z: number;
}

export interface StreetInput {
  /** The camera, where the street is heard from. */
  listener: Pt;
  /** Thomas, for the cars splashing past him. */
  thomas: Pt;
  indoors: boolean;
  /** A fight on, or a shot fired lately: the far sounds wait. */
  combat: boolean;
  /** The game's on-factor (1 playing, lower paused, 0 off). */
  on: number;
  /** The Last Call's jukebox is playing this song (the club plays another). */
  barSong: string | null;
}

/** Where the cars and umbrellas are: the engine's Traffic and Pedestrians. */
export interface StreetSources {
  moving(out: MovingCar[]): number;
  umbrellas(out: Pt[]): number;
}

/** The middle of the building whose sign reads `name`, at its front. */
function signAt(name: string, fallback: Pt): Pt {
  const b = BUILDINGS.find((d) => d.sign?.[0] === name);
  if (!b) return fallback;
  return { x: (b.minX + b.maxX) / 2, z: b.maxZ <= 0 ? -FRONT : FRONT };
}

/** Under the five signs that buzz (spec 0033 §2b): only the nearest one does. */
export const NEON_SIGNS: readonly Pt[] = [
  signAt('THE LAST CALL', { x: 14.5, z: FRONT }),
  signAt('DINER', { x: -27, z: FRONT }),
  signAt('RIVERSIDE HOTEL', { x: -48, z: FRONT }),
  signAt('THE PAWN SHOP', { x: -2.5, z: -FRONT }),
  signAt('MORELLI & SONS', { x: -65, z: -FRONT }),
];
/** The alley mouths on Delancey (not the lot, not inside the yard): a downspout in each. */
export const GUTTERS: readonly Pt[] = FENCES.filter((f) => f.x1 - f.x0 <= 6 && f.x1 < YARD_X).map((f) => ({ x: (f.x0 + f.x1) / 2, z: Math.sign(f.z) * FRONT }));
const JAZZ = signAt('JAZZ CLUB', { x: -6, z: FRONT });
const SUBWAY_AT: Pt = { x: (SUBWAY.x0 + SUBWAY.x1) / 2, z: (SUBWAY.z0 + SUBWAY.z1) / 2 };
/** The Tenement's second-floor window with the radio in it. */
const RADIO_AT: Pt = { x: -21, z: -FRONT };
/** A long lean on the horn: the honk laid again this many ms after it starts (the take is 0.9 s), so it holds about 1.8 s. */
const HORN_LEAN_LAYERS = [450, 900];
/** Walkers' steps: at most this many per STEP_WINDOW s, all told. */
const STEPS_PER_WINDOW = 2;
const STEP_WINDOW = 0.15;
/** The subway's swell: +4 dB, for a few seconds. */
const SWELL = 1.58;
const SWELL_SECONDS = 7;
/** Cars faster than this (m/s), within SPLASH_NEAR m of Thomas, may splash him once per pass. */
const SPLASH_SPEED = 6;
const SPLASH_NEAR = 12;
const SPLASH_CHANCE = 0.35;

const between = (a: number, b: number) => a + Math.random() * (b - a);

/** The two nearest of `pts[0..n)` to `at` (indices into `out`, -1 for none). No allocation. */
export function nearestTwo(pts: readonly Pt[], n: number, at: Pt, out: [number, number]): void {
  let a = -1;
  let b = -1;
  let da = Infinity;
  let db = Infinity;
  for (let i = 0; i < n; i++) {
    const d = (pts[i].x - at.x) ** 2 + (pts[i].z - at.z) ** 2;
    if (d < da) {
      b = a;
      db = da;
      a = i;
      da = d;
    } else if (d < db) {
      b = i;
      db = d;
    }
  }
  out[0] = a;
  out[1] = b;
}

export class StreetSoundscape {
  private loops: {
    jazz: Emitter;
    bar: Emitter;
    piano: Emitter;
    neon: Emitter;
    sizzle: Emitter;
    subway: Emitter;
    gutters: [Emitter, Emitter];
    radio: Emitter;
    umbrella: Emitter;
    cars: [Emitter, Emitter];
  } | null = null;
  private readonly cars: MovingCar[] = [];
  private readonly umbrellas: Pt[] = [];
  private readonly pair: [number, number] = [-1, -1];
  /** Cars that have already splashed (or not) on this pass, by id. */
  private readonly splashed: boolean[] = [];
  private siren = between(120, 240);
  private foghorn = between(70, 140);
  private swell = between(50, 90);
  private swellLeft = 0;
  private drip = between(3, 8);
  /** The radio's window: open (playing) for so long, then shut. */
  private radioOn = false;
  private radioTimer = between(5, 30);
  private stepWindow = 0;
  private stepsInWindow = 0;
  private outdoors = false;
  private listener: Pt = { x: 0, z: 0 };

  constructor(
    private readonly sounds: SoundBank,
    private readonly sources: StreetSources,
  ) {}

  /** Once a frame. */
  update(dt: number, s: StreetInput): void {
    this.listener = s.listener;
    this.outdoors = !s.indoors && s.on > 0;
    if (!this.loops) {
      if (!this.outdoors) return;
      this.loops = this.makeLoops(); // the first time the street comes up, not at boot
    }
    const l = this.loops;
    const on = this.outdoors ? s.on : 0;
    const at = s.listener;
    this.stepWindow -= dt;
    if (this.stepWindow <= 0) {
      this.stepWindow = STEP_WINDOW;
      this.stepsInWindow = 0;
    }

    // The jazz club: brighter right at the door; never the song the Last Call is playing.
    if (s.barSong && l.jazz.url === s.barSong) l.jazz.next();
    l.jazz.setLevel(on);
    l.jazz.setFilter(Math.hypot(at.x - JAZZ.x, at.z - JAZZ.z) < 3 ? 2500 : 900);
    // The Last Call's talk, under its jukebox when a song is on.
    l.bar.setLevel(on * (s.barSong ? 0.6 : 1));
    l.piano.setLevel(on);
    l.sizzle.setLevel(on);
    // The subway breathes; now and then a train goes under the street.
    if (this.outdoors) {
      this.swell -= dt;
      if (this.swell <= 0) {
        this.swell = between(50, 90);
        this.swellLeft = SWELL_SECONDS;
      }
    }
    this.swellLeft = Math.max(0, this.swellLeft - dt);
    l.subway.setLevel(on * (this.swellLeft > 0 ? SWELL : 1));
    // The nearest sign buzzes; the two nearest downspouts run.
    nearestTwo(NEON_SIGNS, NEON_SIGNS.length, at, this.pair);
    const sign = NEON_SIGNS[this.pair[0]];
    l.neon.setPos(sign.x, sign.z);
    l.neon.setLevel(on);
    nearestTwo(GUTTERS, GUTTERS.length, at, this.pair);
    for (let k = 0; k < 2; k++) {
      const g = GUTTERS[this.pair[k]];
      if (g) l.gutters[k].setPos(g.x, g.z);
      l.gutters[k].setLevel(g ? on : 0);
    }
    // The radio in the window, on and off.
    if (this.outdoors && !s.combat) {
      this.radioTimer -= dt;
      if (this.radioTimer <= 0) {
        this.radioOn = !this.radioOn;
        this.radioTimer = this.radioOn ? between(30, 60) : between(40, 90);
        if (this.radioOn) l.radio.next();
      }
    }
    l.radio.setLevel(this.radioOn ? on : 0);
    // The nearest umbrella's drumming, and the two nearest moving cars' tyres.
    const nu = this.sources.umbrellas(this.umbrellas);
    nearestTwo(this.umbrellas, nu, at, this.pair);
    const u = this.umbrellas[this.pair[0]];
    if (u && this.pair[0] >= 0) l.umbrella.setPos(u.x, u.z);
    l.umbrella.setLevel(this.pair[0] >= 0 ? on : 0);
    const nc = this.sources.moving(this.cars);
    nearestTwo(this.cars, nc, at, this.pair);
    for (let k = 0; k < 2; k++) {
      const i = this.pair[k];
      const c = i >= 0 ? this.cars[i] : null;
      const speed = c ? Math.min(1.3, c.v / CRUISE) : 0;
      if (c) {
        l.cars[k].setPos(c.x, c.z);
        l.cars[k].setRate(0.85 + 0.3 * speed);
      }
      l.cars[k].setLevel(on * speed);
    }
    if (!this.outdoors || s.on < 1) return; // paused: the loops go on, quieter; nothing new happens
    this.splashes(nc, s.thomas);
    this.oneShots(dt, s);
  }

  /** A walker's footstep (Pedestrians.onStep): a few at most at once, the men's a little deeper. */
  step(x: number, z: number, heavy: boolean): void {
    if (!this.outdoors || this.stepsInWindow >= STEPS_PER_WINDOW) return;
    this.stepsInWindow++;
    this.sounds.playAt(pick(STREET.wetStep), x, z, L.walkerStep.volume * (0.85 + Math.random() * 0.3), L.walkerStep.range, 0.08, 'amb', heavy ? 0.9 : 1);
  }

  /**
   * A car's horn or brakes (Traffic.onEvent): it honks only at someone in its way. The long lean is the honk held on:
   * a second take laid over the first as it fades, at the same pitch.
   */
  carEvent(kind: CarEvent, x: number, z: number): void {
    if (!this.outdoors) return;
    if (kind === 'brake') return this.sounds.playAt(pick(STREET.brakes), x, z, L.brakes.volume, L.brakes.range, 0.05, 'amb');
    const url = pick(STREET.horn);
    const pitch = 0.96 + Math.random() * 0.08;
    this.sounds.playAt(url, x, z, L.horn.volume, L.horn.range, 0, 'amb', pitch);
    if (kind === 'hornLong') {
      for (const ms of HORN_LEAN_LAYERS) setTimeout(() => this.outdoors && this.sounds.playAt(url, x, z, L.horn.volume, L.horn.range, 0, 'amb', pitch), ms);
    }
  }

  private makeLoops(): NonNullable<StreetSoundscape['loops']> {
    const s = this.sounds;
    const spot = (e: Emitter, p: Pt) => (e.setPos(p.x, p.z), e);
    const bar = STORY_SPOTS.lastCallDoor;
    const sal = STORY_SPOTS.salsCart;
    const songs = [...JUKE_SONGS].sort(() => Math.random() - 0.5);
    const gutter = (i: number) => s.emitter(`gutter${i}`, STREET_LOOPS.gutter, L.gutter);
    const car = (i: number) => s.emitter(`car${i}`, STREET_LOOPS.carHiss, L.carHiss);
    return {
      jazz: spot(s.emitter('jazz', songs[0], { ...L.jazz, bus: 'music', playlist: songs, filter: { type: 'lowpass', freq: 900 } }), JAZZ),
      bar: spot(s.emitter('barMurmur', BEDS.bar, L.bar), bar),
      piano: spot(s.emitter('piano', BEDS.piano, { ...L.piano, bus: 'music', filter: { type: 'lowpass', freq: 650 } }), STORY_SPOTS.hotelDoor),
      neon: s.emitter('neon', STREET_LOOPS.neon, L.neon),
      sizzle: spot(s.emitter('sizzle', STREET_LOOPS.sizzle, L.sizzle), sal),
      subway: spot(s.emitter('subway', STREET_LOOPS.subway, { ...L.subway, filter: { type: 'lowpass', freq: 1200 } }), SUBWAY_AT),
      gutters: [gutter(0), gutter(1)],
      radio: spot(
        s.emitter('radio', songs[songs.length - 1], { ...L.radio, bus: 'music', rate: 0.97, playlist: [...songs].reverse(), filter: { type: 'bandpass', freq: 1060, q: 0.75 } }),
        RADIO_AT,
      ),
      umbrella: s.emitter('umbrella', STREET_LOOPS.umbrella, L.umbrella),
      cars: [car(0), car(1)],
    };
  }

  /** A car going fast close by throws up a puddle, now and then: once per pass. */
  private splashes(n: number, thomas: Pt): void {
    for (let i = 0; i < n; i++) {
      const c = this.cars[i];
      const d = Math.hypot(c.x - thomas.x, c.z - thomas.z);
      if (d > SPLASH_NEAR + 4) this.splashed[c.id] = false;
      else if (d < SPLASH_NEAR && c.v > SPLASH_SPEED && !this.splashed[c.id]) {
        this.splashed[c.id] = true;
        if (Math.random() < SPLASH_CHANCE) this.sounds.playAt(pick(STREET.tyreSplash), c.x, c.z, L.tyreSplash.volume, L.tyreSplash.range, 0.06, 'amb');
      }
    }
  }

  /** Drips by the gutters, and far off: the siren, the foghorn. The far ones wait out a fight. */
  private oneShots(dt: number, s: StreetInput): void {
    const at = s.listener;
    const snd = this.sounds;
    this.drip -= dt;
    if (this.drip <= 0) {
      this.drip = between(3, 8);
      nearestTwo(GUTTERS, GUTTERS.length, at, this.pair);
      const g = GUTTERS[this.pair[0]];
      if (g) snd.playAt(pick(STREET.drip), g.x, g.z, L.drip.volume, L.drip.range, 0.1, 'amb');
    }
    if (s.combat) return;
    this.siren -= dt;
    if (this.siren <= 0) {
      this.siren = between(120, 240);
      snd.playAt(STREET.siren[0], at.x + between(-80, 80), 150, L.siren.volume, L.siren.range, 0.02, 'amb');
    }
    this.foghorn -= dt;
    if (this.foghorn <= 0) {
      this.foghorn = between(70, 140);
      snd.playAt(pick(STREET.foghorn), at.x, -140, at.x > 60 ? L.foghorn.east : L.foghorn.volume, L.foghorn.range, 0.02, 'amb');
    }
  }
}
