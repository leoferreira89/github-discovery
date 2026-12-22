import type { Nav, NavPoint, NavSpot } from './nav';
import * as THREE from 'three';
import { Aabb, resolveAgainstWorld } from '../collision';
import { CONFIG } from '../config';
import { Enemy } from '../enemy';
import { END, FRONT, SIDE_STREET, streetFloorY, YARD_X } from '../map/layout';
import type { Physics } from '../physics';
import type { Player } from '../player';
import type { ThugLibrary } from '../thug-model';
import { GuardTorches } from './torches';
import type { LootItem } from '../loot';
import { EnemyKind } from '../waves';
import { SightGrid } from './sight-grid';
import {
  AMBUSH,
  ambushIntent,
  AWARE,
  BODY_HEIGHT,
  BODY_SCAN_INTERVAL,
  BODY_SIGHT,
  DARK_SIGHT,
  torchReach,
  canSee,
  coneShare,
  EYE_HEIGHT,
  forwardOf,
  hears,
  KILL_SIGHT,
  noticeTime,
  pitchShare,
  shotHeardRadius,
  shoutReaches,
  soundReach,
  Viewer,
} from './perception';

/**
 * The Eye's men in Chapter 1 (spec 0011), after VESPER's guards (`scripts/enemies/enemy.gd`):
 * - **lookouts** stand on the public street, watch Thomas and say something; they fight only once the peace is broken
 *   (a loud shot on the street, or one of them hurt), and then only those who see him or are shouted to;
 * - **yard** guards hold Delancey Freight: the first to see Thomas inside gives one warning, then they fight;
 * - **ambush** men come out of the black car to take him alive (saps, fists, rounds at the legs). They don't know
 *   where he is (spec 0042): they sweep the yard with their lights like any guard, hear rocks and shots, find
 *   bodies, lose him and look again.
 * Every man makes Thomas out by degrees (spec 0057): how much of him shows, where in his eye, in what light, how he
 * moves. A glimpse makes him look, a longer one brings him over, and only a good look makes him sure. In a fight he
 * still has no eyes in the back of his head. They hear gunfire, less through walls; they search where
 * they last saw him; a guard who sees a man go down, or later comes on the body, raises the alarm. Perception is in
 * `perception.ts`: nothing alerts the whole map. Right behind one who hasn't seen him, [F] takes
 * him down without a sound.
 */
/** 'room': one of the Eye's men in a room of theirs (spec 0025): he sees Thomas, he draws. No warning. */
export type GuardRole = 'lookout' | 'yard' | 'ambush' | 'room';
export type GuardState = 'post' | 'patrol' | 'walk' | 'watch' | 'warn' | 'alert' | 'search' | 'leave';

export interface GuardSpec {
  id: string;
  role: GuardRole;
  x: number;
  z: number;
  /** Where he looks when nothing is happening (yaw, radians; see `yawTo`). */
  facing: number;
  kind: EnemyKind;
  /** VESPER's guard voice 1–5. */
  voice: number;
  gun?: 'pistol' | 'tommy';
  /** What a lookout says when Thomas walks by. */
  lines?: readonly string[];
  /** Clue in his pocket, found by searching the body. */
  carries?: string;
  /** Beat to walk, back and forth. */
  patrol?: readonly { x: number; z: number }[];
  /**
   * At his post he looks over his shoulder now and then (2026-12-18): every `every` seconds he turns to `facing` and
   * holds it `hold` seconds (the turn itself takes a second or two), then back. A post man who never moves is a wall.
   */
  glance?: { facing: number; every: number; hold: number };
  /** Feet height where he stands, if not the street (a roof, a fire escape: spec 0055). */
  y?: number;
  /** He carries his flashlight lit wherever he is, out of doors too (a policeman walking an alley: spec 0055). */
  torch?: boolean;
  /**
   * Never hunts him (a policeman, chapter 3; the user, 2026-12-20: "he should not need to have that state"): where
   * another man would go after him, the chapter is told he was seen (spotted) and he keeps his post.
   */
  noAlert?: boolean;
  /**
   * His own model by name (thug-model.ts, ThugLibrary.named: the police's patrolman), not one of the Eye's men picked
   * for his kind. A man in one keeps his hands empty (no fists up, no gun: a policeman's stays in its holster).
   */
  model?: string;
}

/** A man whose gun was shot away: how fast he runs (m/s), and when he is gone (m from Thomas, or s: cornered men too). */
const DISARMED = {
  /** How many of them go back for the gun (the rest run). */
  fetchChance: 0.5,
  run: 5.6,
  /** Going for the gun: how near he must get (m), how long he takes to pick it up (s), and how near it Thomas must
   * stand (m), nearer than he is, for him to give it up and run. */
  reach: 0.9,
  pickUp: 0.7,
  guarded: 2.2,
  /** Running: he stops once this far from Thomas (m) and runs again when Thomas is nearer than that. Cornered (no
   * ground gained in `stuck` s) he stops and faces him, until Thomas comes within `flinch` m or `wait` s pass. */
  safe: 26,
  stuck: 1.2,
  flinch: 3.5,
  wait: 4,
  /** Talk (2026-12-19): the plan said `first` s after the cry, then a running man speaks again every `again` s (plus
   * up to `spread`) while Thomas is in earshot of the chase. */
  first: 0.65,
  again: 5,
  spread: 4,
  /** On the open street he runs out of the map (the user, 2026-12-19): how far past its edge (m) before he is gone. */
  gone: 18,
};

/**
 * The ways out of Delancey Street that only Thomas is walled out of (BOUNDARY_WALLS): the avenue at its west end, and
 * the side street's mouth. `gate` is where a man leaves the street, `far` where he runs on to.
 */
const WAYS_OUT = [
  { gate: { x: -END, z: 0 }, far: { x: -END - DISARMED.gone - 4, z: 0 }, half: 7 },
  { gate: { x: SIDE_STREET.x, z: FRONT }, far: { x: SIDE_STREET.x, z: FRONT + DISARMED.gone + 4 }, half: SIDE_STREET.half },
] as const;

/**
 * What a disarmed man says (2026-12-19; each a file per voice, tools/audio/gen_guards_indextts.py): the cry as the gun
 * leaves his hand; running scared; his back to the wall; sore and going back for it; and once it is his again.
 */
export const DISARM_LINES = {
  cry: ['Oh!', 'Argh!', 'Agh!'],
  flee: [
    "I don't get paid enough for this!",
    "Forget this, I'm out of here!",
    "Shit! I'm out!",
    'Not worth it. Not worth it!',
    'Nobody said nothing about this!',
    "Okay, okay! I'm going!",
    "Don't shoot! I'm leaving!",
    'To hell with this!',
    'You can have the place!',
    'I got kids, mister!',
  ],
  cornered: ['Stay back! Stay back!', 'Easy, pal. Easy!', "Don't shoot! I'm leaving!", 'I got kids, mister!'],
  fetch: [
    "Where's my gun?",
    "Argh, you're gonna regret this!",
    'Lucky shot, that was!',
    "Just let me get my gun and you'll see!",
    'That was my good piece!',
    'You got lucky, pal!',
    'Now you made me mad!',
    'Hold that thought!',
  ],
  armed: ['Now where were we?', "Got it! Now you're dead!"],
} as const;

export class Guard {
  readonly enemy: Enemy;
  /** Disarmed (spec 0051): going back for his gun, or running from Thomas. */
  disarmPlan: 'fetch' | 'flee' = 'flee';
  /** Disarmed: seconds until he says what he means to do; until he may speak again; the last thing he said. */
  disarmLine = 0;
  disarmTalk = 0;
  lastSaid = '';
  /** Running: the way out of the map he has picked (WAYS_OUT), and whether he is through its gate. */
  wayOut: (typeof WAYS_OUT)[number] | null = null;
  throughGate = false;
  /** Seconds since a disarmed man last spoke (so two lines never land on top of each other). */
  quietFor = 99;
  /** Seconds stooped over the gun; running: the furthest he has got from Thomas, seconds since he last gained ground,
   * and seconds he has stood cornered. */
  pickingUp = 0;
  fleeBest = 0;
  fleeStuck = 0;
  cornered = 0;
  state: GuardState;
  role: GuardRole;
  post: { x: number; z: number; facing: number };
  target: { x: number; z: number } | null = null;
  lastSeen = new THREE.Vector3();
  /** Seconds since he last saw Thomas (in a fight). */
  unseen = 0;
  /** Seconds in the current state. */
  stateTime = 0;
  lineCooldown = 2 + Math.random() * 3;
  /** His flashlight is on (he stands in the dark), and when he next checks. */
  torch = false;
  torchCheck = Math.random() * 0.3;
  fireCooldown = 0.8 + Math.random() * 0.8;
  /** He heard a shot he couldn't place (spec 0045): he stands and looks that way rather than walking over. */
  listening = false;
  /** Seconds since he last heard one of Thomas's shots. */
  sinceHeard = 99;
  /** All he can see of Thomas is his head over cover. */
  headOnly = false;
  burst = 0;
  patrolIndex = 0;
  pause = 0;
  /** The way he is walking (story/nav.ts), where it was asked to lead, and seconds until he may ask again. */
  path: (NavPoint & { y?: number })[] = [];
  pathTo: NavSpot | null = null;
  pathAge = 0;
  /** The nearest he has come to the next corner, how long he has made no headway to it, and where that was (STUCK). */
  wayBest = Infinity;
  stuck = 0;
  bad: NavPoint | null = null;
  /** Seconds left of a step back (stuck, or letting another man by); of standing, having given up getting there. */
  backing = 0;
  holding = 0;
  /** He has given up on where he was going (until he is asked to go anywhere again). */
  gaveUp = false;
  /** Seconds before a man who has just seen him can do anything about it (spec 0057 P12): he turns, and draws. */
  react = 0;
  /** How sure he is that there is someone there, 0..1 (AWARE): 1 is sure. `roused`: he has been sure enough to go and see. */
  notice = 0;
  roused = false;
  /** What he made of Thomas the last time he looked (for the rules here, and the test view: ai-debug.ts). */
  readonly view = {
    seen: false,
    /** Thomas close behind him, on his feet: he feels him there. */
    felt: false,
    /** A bullet would get to him too (a wire fence stops it). */
    clear: false,
    /** Head, chest, hips: how clear the line to each is (0..1; -1: not looked at). */
    head: -1,
    chest: -1,
    hips: -1,
    range: 0,
    cone: 0,
    pitch: 1,
    light: 1,
    stance: 1,
    motion: 1,
    /** All of it together, before noticeTime. */
    rate: 0,
  };
  marker: THREE.Sprite;
  /** What is left in his pockets once he is down (spec 0016); null while he lives. */
  loot: LootItem[] | null = null;
  /** Bodies he has already seen (each is found once per man). */
  readonly noticed = new Set<Guard>();
  /** The body he is walking over to look at, if any. */
  investigating: Guard | null = null;
  /** Seconds to his next look around for bodies. */
  bodyScan = Math.random() * BODY_SCAN_INTERVAL;
  /** The car's men: seconds of fighting so far, and whether they have stopped trying to take him alive. */
  engaged = 0;
  lethal = false;

  constructor(
    readonly spec: GuardSpec,
    enemy: Enemy,
    marker: THREE.Sprite,
  ) {
    this.enemy = enemy;
    this.role = spec.role;
    this.post = { x: spec.x, z: spec.z, facing: spec.facing };
    this.state = spec.patrol?.length ? 'patrol' : 'post';
    this.marker = marker;
    enemy.facing = spec.facing;
  }

  /**
   * Still a man to reckon with. One who has lost his gun and run is not (the user, 2026-12-19: "can be considered
   * already dead for the sake of the missions"): nothing waits on him, hears him or is told by him. `enemy.alive`
   * says whether he is a body.
   */
  get alive(): boolean {
    return this.enemy.alive && !this.fled;
  }

  /** His gun shot away, and running. */
  get fled(): boolean {
    return this.enemy.disarmed && this.disarmPlan === 'flee';
  }

  /** Hasn't noticed Thomas: a takedown works, and a silenced shot hits harder. */
  get unaware(): boolean {
    return this.state === 'post' || this.state === 'patrol' || this.state === 'walk' || this.state === 'watch';
  }

  /**
   * Can be taken down from behind: unaware, or searching for a noise (the "?": he hasn't seen Thomas, he's looking
   * for whatever it was; 2026-12-18). Not while warning Thomas off or fighting.
   */
  get takeable(): boolean {
    return this.unaware || this.state === 'search';
  }

  setState(s: GuardState): void {
    if (s !== 'search') this.listening = false;
    if (this.state === s) return;
    this.state = s;
    this.stateTime = 0;
  }
}

/** Where a guard stands and looks, for the perception rules. */
function viewerOf(g: Guard): Viewer {
  const p = g.enemy.position;
  return { x: p.x, y: p.y, z: p.z, facing: g.enemy.facing };
}

/** Yaw that turns a model (front at −z) toward (dx, dz). */
export const yawTo = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

export interface GuardHost {
  readonly scene: THREE.Scene;
  readonly player: Player;
  readonly boxes: readonly Aabb[];
  readonly thugs: ThugLibrary;
  physics(): Physics | null;
  /** A spoken line over the guard's head and as a subtitle. */
  say(guard: Guard, text: string): void;
  /** A bark with no subtitle ("There he is!"): voice only. */
  bark(guard: Guard, words: string): void;
  /** Gunshot sound / tracer / flash from a guard's muzzle toward `to`. */
  shoot(guard: Guard, from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void;
  damagePlayer(amount: number): void;
  /** A blow or leg shot meant to take him alive (the car's men): may leave him downed and taken, never killed. */
  subduePlayer(amount: number): void;
  addEnemy(e: Enemy): void;
  removeEnemy(e: Enemy): void;
  /** A guard noticed Thomas (for the chapter's "times spotted"). */
  spotted(guard: Guard): void;
  /** The street's truce ended (spec 0011: lookouts fight). */
  peaceBroken(): void;
  /** Is a man standing at (x, y, z) in a working lamp's light (spec 0025), with nothing between (spec 0057 P9)? */
  litAt(x: number, z: number, y: number): boolean;
  /** Is that spot inside a building (spec 0045)? Only there do the men need flashlights; the street at night they see by. */
  indoors?(at: { x: number; y: number; z: number }): boolean;
  /**
   * This man pays him no mind where he is now (spec 0055: a policeman on Linden Avenue sees a man on the pavement, not
   * a trespasser; only past the tape, in the alley or on the fire escape is he someone to stop).
   */
  ignores?(g: Guard): boolean;
}

const SIGHT_RANGE = 24;
/** In a fight he looks this far for him (less in the dark, STREET_DARK). */
const FIGHT_RANGE = 45;
/** How far behind Thomas (m) a lit spot makes a shape of him. */
const SILHOUETTE = [3, 6] as const;
const CROUCH_FACTOR = 0.6;
/** Crouched in a torch's beam he is a little harder to make out. */
const TORCH_CROUCH = 0.85;
/** Spec 0045: on the street away from a lamp they see this much as far (no flashlights out of doors). */
const STREET_DARK = 0.6;
/** With only his head showing over cover, a gunman's shot is this much less likely to land. */
const HEAD_ONLY_AIM = 0.45;

/** What a round that hits Thomas takes off him at `dist` metres: all of `damage` close in, less from far off (CONFIG.enemies.hurt). */
export function hurtAt(damage: number, dist: number): number {
  const H = CONFIG.enemies.hurt;
  const k = THREE.MathUtils.clamp((dist - H.near) / (H.far - H.near), 0, 1);
  return Math.round(damage * (1 - (1 - H.farShare) * k));
}
/**
 * A shot heard but not seen (spec 0045) tells a man only roughly where it was: he is out by up to `base` metres plus
 * `perMetre` for each metre away, never more than `max`. One shot turns his head for `look` seconds; another within
 * `again` seconds brings him over.
 */
const HEARD = { base: 2.5, perMetre: 0.22, max: 10, look: 4.5, again: 9 } as const;
/** Seconds between a guard's checks of whether he stands in the dark (his torch on or off). */
const TORCH_CHECK = 0.3;
const WARN_TIME = 5;
const GIVE_UP = 7;
const SEARCH_TIME = 4;
/** A search he can't get to the end of is given up after this long (s). */
const SEARCH_LONGEST = 30;
/** Coming over for a better look, he stops this far off (m). */
const COMES_TO = 3;
/** A yard man never gets surer than this of a man who is still outside the yard. */
const OUTSIDE = 0.55;
/** Shots from the street reach the yard's men only this close. */
const STREET_TO_YARD = 15;
const TAKEDOWN_RANGE = 1.7;
/** Seconds between looks at where the loose props lie; and that a man who has just lost Thomas still knows which way he went. */
const LOOSE_CHECK = 0.25;
const KEEPS_TRACK = 0.5;
/** Making no headway for so long (s): another way; a step back and another way; and that's that. (Up a kerb takes him up to 0.7.) */
const STUCK = { reroute: 0.9, back: 2, backFor: 0.45, giveUp: 4 } as const;
/** A way is worked out afresh when its end moves, no oftener than `least`, and every `most` s anyway (a door may open). */
const REPATH = { least: 0.35, most: 2.5 } as const;
/** Milliseconds a frame spent finding ways ahead of need, until they are all known. */
const WARM_MS = 0.6;
/** Men keep this far apart (m); and one letting another by steps back this long (s). */
const APART = 1.25;
const YIELD = 0.8;
/** Seconds from sure of him to doing something: at once near, a little more far off; caught out close behind. */
const REACT = { least: 0.35, more: 0.25, close: 3, startled: 0.8 } as const;

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

function markerTexture(char: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.font = 'bold 52px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(char, 32, 34);
    ctx.fillStyle = color;
    ctx.fillText(char, 32, 34);
  }
  return new THREE.CanvasTexture(c);
}

export class GuardSystem {
  /** The ways round everything on this map (spec 0057 N1), if the chapter has mapped one. */
  nav: Nav | null = null;
  readonly guards: Guard[] = [];
  /** The street's truce: lookouts only watch while it holds. */
  peace = true;
  /** The yard's one warning has been given and heeded; next time they fight. */
  yardWarned = false;
  /** Thomas is in a lamp's light, this frame. */
  private lampLit = false;
  /** Seconds since Thomas's muzzle last lit him up. */
  private sinceFlash = 99;
  private readonly markerMats: Record<'warn' | 'alert', THREE.SpriteMaterial>;
  private readonly torches: GuardTorches;
  /** Thomas's head this frame (Player.head), for what shows over cover. */
  private readonly headAt = new THREE.Vector3();
  /** What stands in the way of eyes, bullets and sound (spec 0057). */
  readonly world: SightGrid;
  private looseIn = 0;
  /** The test view is told of every sound, and who heard it (ai-debug.ts). */
  onNoise: ((x: number, y: number, z: number, radius: number, heard: readonly Guard[]) => void) | null = null;

  constructor(private readonly host: GuardHost) {
    this.world = new SightGrid(() => host.boxes);
    this.torches = new GuardTorches(host.scene);
    const mk = (ch: string, col: string) => new THREE.SpriteMaterial({ map: markerTexture(ch, col), depthTest: false, transparent: true });
    this.markerMats = { warn: mk('?', '#e8c070'), alert: mk('!', '#d83a2a') };
  }

  spawn(spec: GuardSpec): Guard {
    const h = this.host;
    const own = spec.model ? h.thugs.named(spec.model) : undefined;
    const enemy = new Enemy(spec.kind, h.scene, spec.x, spec.z, own ?? h.thugs.pick(spec.kind, () => (spec.voice * 0.37) % 1));
    enemy.keepBody = true;
    enemy.facing = spec.facing;
    const physics = h.physics();
    if (spec.y) enemy.position.y = spec.y;
    enemy.character = physics?.addCharacter(enemy.stats.radius, enemy.stats.height, spec.x, spec.y ?? 0, spec.z) ?? null;
    const marker = new THREE.Sprite(this.markerMats.warn);
    marker.scale.set(0.45, 0.45, 0.45);
    marker.position.y = enemy.stats.height + 0.55;
    marker.visible = false;
    enemy.model.root.add(marker);
    const g = new Guard(spec, enemy, marker);
    this.guards.push(g);
    h.addEnemy(enemy);
    return g;
  }

  /** Physics arrived after the guards: give each a capsule. */
  attachPhysics(physics: Physics): void {
    for (const g of this.guards) {
      const e = g.enemy;
      const y = g.spec.y ?? streetFloorY(e.position.x, e.position.z);
      if (e.alive && !e.character) e.character = physics.addCharacter(e.stats.radius, e.stats.height, e.position.x, y, e.position.z);
    }
  }

  find(enemy: Enemy): Guard | undefined {
    return this.guards.find((g) => g.enemy === enemy);
  }

  remove(g: Guard): void {
    const i = this.guards.indexOf(g);
    if (i >= 0) this.guards.splice(i, 1);
    this.torches.forget(g.enemy);
    this.host.removeEnemy(g.enemy);
  }

  /** The engine disposes the enemies themselves. */
  dispose(): void {
    this.guards.length = 0;
    this.torches.dispose();
    for (const m of Object.values(this.markerMats)) {
      m.map?.dispose();
      m.dispose();
    }
  }

  /** The most a guard knows about Thomas, for the HUD. */
  awareness(): 'hidden' | 'watched' | 'warned' | 'combat' {
    let a: 'hidden' | 'watched' | 'warned' | 'combat' = 'hidden';
    for (const g of this.guards) {
      if (!g.alive) continue;
      if (g.state === 'alert') return 'combat';
      if (g.state === 'warn' || g.state === 'search') a = 'warned';
      else if (g.state === 'watch' && a === 'hidden') a = 'watched';
    }
    return a;
  }

  // ---------------------------------------------------------------- events from the engine

  /**
   * Thomas fired. Only guards inside the shot's hearing radius react, and they come to look where it came from: an
   * open gun carries down the block, the silenced .32 only to a man right there. A guard already watching him (the
   * yard's warning) knows who fired, and fights. An open shot on the public street ends the truce.
   */
  onPlayerShot(silenced: boolean): void {
    this.sinceFlash = 0;
    const p = this.host.player.position;
    const radius = shotHeardRadius(silenced);
    const inPublic = p.x < YARD_X;
    if (!silenced && inPublic && this.guards.some((g) => g.alive && g.role === 'lookout' && hears(g.enemy.position.x, g.enemy.position.z, p.x, p.z, radius))) {
      this.breakPeace();
    }
    for (const g of this.guards) {
      if (!g.alive) continue;
      const d = Math.hypot(g.enemy.position.x - p.x, g.enemy.position.z - p.z);
      if (d > radius || !this.hearsFrom(g, d, p.x, p.y, p.z, radius)) continue;
      // Shots from the street don't bring the yard out unless they're close.
      if (g.role === 'yard' && inPublic && d >= STREET_TO_YARD) continue;
      if (g.state === 'warn') {
        this.alert(g, true);
        continue;
      }
      // He heard it; where from, he knows only as well as his ears and eyes tell him (spec 0045).
      const again = g.sinceHeard < HEARD.again;
      g.sinceHeard = 0;
      const where = this.placeOf(g, tmpC);
      if (g.state === 'alert') {
        // Hunting him and not seeing him: the shot gives him somewhere new to look.
        if (g.unseen > 0) g.lastSeen.set(where.at.x, 0, where.at.z);
      } else if (g.state === 'search') {
        g.lastSeen.set(where.at.x, 0, where.at.z);
        if (again || where.clear) g.listening = false;
      } else if (g.unaware) {
        g.investigating = null;
        g.lastSeen.set(where.at.x, 0, where.at.z);
        g.setState('search');
        // One shot from somewhere he can't see: he turns that way and looks. More, or a clear line: he goes.
        g.listening = !where.clear && !again;
        this.host.bark(g, 'What was that?');
      }
    }
  }

  /**
   * A sound at (x, z) that carries `radius` metres (spec 0023): Thomas's whistle, a punch, running feet. A guard who
   * hasn't noticed him and hears it turns from his beat and goes to look; a lookout too, while the street's at peace
   * (he only looks). Then they go back to what they were doing. A man already looking into something hears it too
   * (spec 0057 B3), and it moves his search. `y`: how high it was made (default: on his own floor). Walls, shut doors
   * and floors take their share of it (soundReach).
   */
  hearNoise(x: number, z: number, radius: number, kind: 'whistle' | 'punch' | 'steps' | 'rock', y?: number): Guard[] {
    const heard: Guard[] = [];
    for (const g of this.guards) {
      // (One on his way to a body has something better to look at.)
      if (!g.alive || !(g.unaware || (g.state === 'search' && !g.investigating))) continue;
      const d = Math.hypot(g.enemy.position.x - x, g.enemy.position.z - z);
      if (d > radius || !this.hearsFrom(g, d, x, y ?? g.enemy.position.y, z, radius)) continue;
      if (g.role === 'lookout' && !this.peace) continue;
      g.lastSeen.set(x, y ?? g.enemy.position.y, z);
      g.setState('search');
      g.stateTime = 0;
      g.listening = false;
      heard.push(g);
      if (g.lineCooldown <= 0 || kind !== 'steps') {
        const words = kind === 'whistle' ? (Math.random() < 0.5 ? "Who's there?" : 'Hello?') : Math.random() < 0.5 ? 'Huh?' : 'What was that?';
        this.host.bark(g, words);
        g.lineCooldown = 4;
      }
    }
    this.onNoise?.(x, y ?? 0, z, radius, heard);
    return heard;
  }

  /** How much harder a shot lands: a silenced round on a man who hasn't seen it coming. */
  damageScale(enemy: Enemy, silenced: boolean): number {
    const g = this.find(enemy);
    return g && silenced && g.unaware ? 4 : 1;
  }

  /** A guard was hit (after damage); `killed` if it dropped him. */
  onGuardHit(enemy: Enemy, killed: boolean): void {
    const g = this.find(enemy);
    if (!g) return;
    // Hurt, he knows; dead, only those who saw it happen do (and the body may be found later).
    if (!killed) {
      if (g.role === 'lookout' && this.peace) this.breakPeace();
      // A bullet from a man he can see: he fights. From nowhere he can see: he hunts, toward about where it came from.
      if (g.state !== 'alert') {
        const where = this.placeOf(g, tmpC);
        this.alert(g, true, where.clear ? undefined : where.at.clone());
      }
    } else {
      this.witnesses(g);
    }
  }

  /** [F] right behind a guard who hasn't seen him (or is searching for a noise): a silent kill. Returns the guard, or null. */
  tryTakedown(): Guard | null {
    const p = this.host.player.position;
    for (const g of this.guards) {
      if (!g.enemy.alive || !g.takeable) continue;
      const e = g.enemy;
      const dx = p.x - e.position.x;
      const dz = p.z - e.position.z;
      const d = Math.hypot(dx, dz);
      if (d > TAKEDOWN_RANGE) continue;
      const fx = -Math.sin(e.facing);
      const fz = -Math.cos(e.facing);
      if ((fx * dx + fz * dz) / (d || 1) > -0.25) continue; // he must be behind him
      e.hit(e.health + 1);
      e.releaseCharacter();
      g.marker.visible = false;
      this.witnesses(g);
      return g;
    }
    return null;
  }

  /** Whether a takedown is possible now (for the prompt). */
  canTakedown(): boolean {
    const p = this.host.player.position;
    return this.guards.some((g) => {
      if (!g.enemy.alive || !g.takeable) return false;
      const e = g.enemy;
      const dx = p.x - e.position.x;
      const dz = p.z - e.position.z;
      const d = Math.hypot(dx, dz);
      return d <= TAKEDOWN_RANGE && (-Math.sin(e.facing) * dx - Math.cos(e.facing) * dz) / (d || 1) <= -0.25;
    });
  }

  /** The street's truce is over: from now on a lookout who sees Thomas fights (no one is alerted by this alone). */
  breakPeace(): void {
    if (!this.peace) return;
    this.peace = false;
    this.host.peaceBroken();
  }

  /** Sends a guard to stand somewhere else (talked off his post). */
  sendTo(g: Guard, x: number, z: number, role: GuardRole): void {
    g.role = role;
    g.post = { x, z, facing: g.post.facing };
    g.target = { x, z };
    g.setState('walk');
  }

  /** The ambush is over: survivors walk back to (x, z) and are gone. */
  withdraw(role: GuardRole, x: number, z: number): void {
    for (const g of this.guards) {
      if (g.alive && g.role === role) {
        g.target = { x, z };
        g.setState('leave');
      }
    }
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number): void {
    this.sinceFlash += dt;
    this.host.player.head(this.headAt);
    const p = this.host.player.position;
    this.lampLit = this.host.litAt(p.x, p.z, p.y);
    this.nav?.warm(this.guards.filter((g) => g.alive).map((g) => g.enemy.position), WARM_MS);
    this.looseIn -= dt;
    if (this.looseIn <= 0) {
      this.looseIn = LOOSE_CHECK;
      this.world.loose = this.host.physics()?.looseBoxes() ?? [];
    }
    for (const g of [...this.guards]) {
      const e = g.enemy;
      g.sinceHeard += dt;
      if (!e.alive) {
        g.torch = false;
        g.marker.visible = false;
        e.updateVisuals(dt, 0);
        continue;
      }
      g.stateTime += dt;
      g.lineCooldown -= dt;
      const before = { x: e.position.x, z: e.position.z };
      this.scanForBodies(g, dt);
      if (e.stagger > 0) this.reel(g, dt);
      else this.think(g, dt);
      // The gun comes out only when he's threatened, or hunting (spec 0024).
      e.model.setArmed?.(!e.disarmed && !g.spec.model && (g.role === 'ambush' || g.state === 'alert' || g.state === 'search' || g.state === 'warn' || g.state === 'leave'));
      // Gun up and on him while he has him in sight (or had, a moment ago): he keeps the aim as he moves.
      e.model.setAiming?.(!e.disarmed && g.state === 'alert' && g.unseen < 1.2);
      const moved = Math.hypot(e.position.x - before.x, e.position.z - before.z);
      e.stride += moved * 1.8;
      e.updateVisuals(dt, dt > 0 ? moved / dt : 0);
      this.updateMarker(g);
      // Standing in the dark, his flashlight is on (2026-12-18).
      g.torchCheck -= dt;
      if (g.torchCheck <= 0) {
        g.torchCheck = TORCH_CHECK;
        g.torch = g.spec.torch === true || (this.host.indoors?.(e.position) === true && !this.host.litAt(e.position.x, e.position.z, e.position.y));
      }
    }
    this.torches.update(
      this.guards.filter((g) => g.alive && g.torch).map((g) => g.enemy),
      this.host.player.position,
    );
    // Ambush men who reached the car are gone.
    for (const g of [...this.guards]) if (g.alive && g.state === 'leave' && g.stateTime > 0 && !g.target) this.remove(g);
  }

  private think(g: Guard, dt: number): void {
    const p = this.host.player;
    const e = g.enemy;
    const dx = p.position.x - e.position.x;
    const dz = p.position.z - e.position.z;
    const dist = Math.hypot(dx, dz);
    const sees = p.alive && this.look(g, dist, dx, dz);
    const inYard = p.position.x > YARD_X + 0.5;

    // His gun shot out of his hand (spec 0051): he goes back for it, or he runs.
    if (e.disarmed) return this.disarmed(g, dt, dist, dx, dz);

    switch (g.state) {
      case 'post':
      case 'patrol':
      case 'watch': {
        if (g.role === 'lookout' && this.peace) {
          if (sees && dist < 16) {
            g.setState('watch');
            this.turnToward(g, yawTo(dx, dz), dt, 3);
            if (dist < 6.5 && g.lineCooldown <= 0 && g.spec.lines?.length) {
              this.host.say(g, g.spec.lines[Math.floor(Math.random() * g.spec.lines.length)]);
              g.lineCooldown = 11 + Math.random() * 6;
            }
          } else {
            if (g.state === 'watch' && g.stateTime > 2) g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
            if (g.state === 'patrol') this.patrol(g, dt);
            else if (g.state === 'post') this.returnToPost(g, dt);
          }
          return;
        }
        // Everyone else makes him out by degrees (spec 0057 P6).
        if (this.notices(g, dist, dt, inYard)) return this.sure(g);
        if ((sees || g.view.felt) && g.notice >= AWARE.look) {
          g.setState('watch');
          // Nearly sure: he comes over for a better look. (A policeman, or the yard's man with Thomas still outside it, only looks.)
          if (g.notice >= AWARE.go && dist > COMES_TO && !g.spec.noAlert) this.walkTo(g, p.position.x, p.position.z, 1.4, dt);
          else this.turnToward(g, yawTo(dx, dz), dt, 2.5);
          return;
        }
        if (g.state === 'watch') {
          // Lost it. Sure enough, he goes to where it was; else he looks that way a moment, and back to his beat.
          if (g.notice >= AWARE.go && !g.spec.noAlert) {
            g.notice = AWARE.look;
            g.target = { x: g.lastSeen.x, z: g.lastSeen.z };
            g.setState('walk');
            return;
          }
          this.turnToward(g, yawTo(g.lastSeen.x - e.position.x, g.lastSeen.z - e.position.z), dt, 2.5);
          if (g.unseen > 2.5) g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
          return;
        }
        if (g.state === 'patrol') this.patrol(g, dt);
        else if (g.state === 'post') this.returnToPost(g, dt);
        return;
      }
      case 'walk': {
        if (!(g.role === 'lookout' && this.peace)) {
          if (this.notices(g, dist, dt, inYard)) return this.sure(g);
          if ((sees || g.view.felt) && g.notice >= AWARE.look) {
            this.turnToward(g, yawTo(dx, dz), dt, 2.5);
            return;
          }
        }
        if (g.target && this.walkTo(g, g.target.x, g.target.z, 1.6, dt)) {
          g.target = null;
          // Back on his beat, if he walks one.
          g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
        }
        return;
      }
      case 'warn': {
        if (sees || g.view.felt) g.lastSeen.copy(p.position);
        this.turnToward(g, yawTo(g.lastSeen.x - e.position.x, g.lastSeen.z - e.position.z), dt, 4);
        if (!inYard) {
          // He backed out: the whole yard stands down.
          for (const o of this.guards) if (o.alive && o.state === 'warn') o.setState(o.spec.patrol?.length ? 'patrol' : 'post');
          this.host.say(g, 'Smart.');
          this.yardWarned = true;
          return;
        }
        if (g.stateTime > WARN_TIME) {
          for (const o of this.guards) if (o.alive && o.state === 'warn') this.alert(o, o === g);
        }
        return;
      }
      case 'alert':
        return this.fight(g, dt, sees, dist, dx, dz);
      case 'search': {
        // A lookout who came to see what the noise was, finds Thomas: on the public street, he only watches.
        if (sees && g.role === 'lookout' && this.peace) {
          g.setState('watch');
          if (g.lineCooldown <= 0) {
            this.host.say(g, Math.random() < 0.5 ? 'Jumpy tonight.' : 'Evening, detective.');
            g.lineCooldown = 8;
          }
          return;
        }
        if (!(g.role === 'lookout' && this.peace)) {
          const was = g.listening;
          if (this.notices(g, dist, dt, true)) return this.alert(g, true);
          if ((sees || g.view.felt) && g.notice >= AWARE.look) {
            // Something there: he turns to it, and goes on over.
            g.listening = was && !sees;
            this.turnToward(g, yawTo(dx, dz), dt, 3);
          }
        }
        const body = g.investigating;
        if (body) {
          // He found a body: over to it, then the shout.
          const bx = body.enemy.position.x - e.position.x;
          const bz = body.enemy.position.z - e.position.z;
          if (Math.hypot(bx, bz) > 1.6) {
            this.walkTo(g, body.enemy.position.x, body.enemy.position.z, 2.8, dt);
            return;
          }
          g.investigating = null;
          this.host.bark(g, 'Man down!');
          if (g.role === 'lookout') this.breakPeace();
          this.alert(g, true, body.enemy.position);
          return;
        }
        if (g.listening) {
          // A shot he couldn't place: he stands where he is and looks toward it a while.
          this.turnToward(g, yawTo(g.lastSeen.x - e.position.x, g.lastSeen.z - e.position.z), dt, 3);
          if (g.stateTime > HEARD.look) {
            g.target = { x: g.post.x, z: g.post.z };
            g.setState('walk');
          }
          return;
        }
        const there = this.walkTo(g, g.lastSeen.x, g.lastSeen.z, 2.4, dt);
        if (there || g.stateTime > SEARCH_LONGEST) {
          // Look both ways, then give up.
          if (there) this.turnToward(g, g.enemy.facing + dt * 1.4 * (Math.floor(g.stateTime) % 2 ? 1 : -1), dt, 8);
          if (g.stateTime > SEARCH_TIME + 3 && !sees) {
            if (g.role !== 'ambush') this.host.bark(g, Math.random() < 0.5 ? "Must've been the rain." : 'Nothing.');
            g.target = { x: g.post.x, z: g.post.z };
            g.setState('walk');
          }
        }
        return;
      }
      case 'leave': {
        // (Shut in, he waits at the door.)
        if (g.target && this.walkTo(g, g.target.x, g.target.z, 3.2, dt) && Math.hypot(g.target.x - e.position.x, g.target.z - e.position.z) < 1.5) g.target = null;
        return;
      }
    }
  }

  /** The engine tells us a man's gun was shot away: some go back for it, some run (the user's call, 2026-12-19). */
  onDisarmed(enemy: Enemy): void {
    const g = this.find(enemy);
    if (!g) return;
    g.disarmPlan = Math.random() < DISARMED.fetchChance ? 'fetch' : 'flee';
    // The cry as it goes (a sound, no subtitle), then, a beat later, what he makes of it.
    this.host.bark(g, this.pickLine(g, DISARM_LINES.cry));
    g.disarmLine = DISARMED.first + Math.random() * 0.3;
    g.disarmTalk = 0;
    g.quietFor = 0;
    g.pickingUp = 0;
    g.fleeBest = 0;
    g.fleeStuck = 0;
    g.cornered = 0;
    g.wayOut = null;
    g.throughGate = false;
  }

  private disarmed(g: Guard, dt: number, dist: number, dx: number, dz: number): void {
    const e = g.enemy;
    const p = this.host.player;
    e.disarmedFor += dt;
    g.quietFor += dt;
    const gun = e.droppedGun;
    if (g.disarmLine > 0) {
      g.disarmLine -= dt;
      if (g.disarmLine <= 0) this.disarmSays(g, g.disarmPlan === 'fetch' ? DISARM_LINES.fetch : DISARM_LINES.flee);
    } else g.disarmTalk -= dt;
    if (g.disarmPlan === 'fetch') {
      if (!gun || gun.taken) this.giveUpGun(g);
      else {
        const gx = gun.object.position.x - e.position.x;
        const gz = gun.object.position.z - e.position.z;
        const far = Math.hypot(gx, gz);
        // Thomas standing over it, nearer than he is: he thinks better of it.
        const thomas = Math.hypot(gun.object.position.x - p.position.x, gun.object.position.z - p.position.z);
        if (thomas < DISARMED.guarded && thomas < far) this.giveUpGun(g);
        else if (far > DISARMED.reach || !gun.resting) {
          g.pickingUp = 0;
          if (far > DISARMED.reach) this.walkTo(g, gun.object.position.x, gun.object.position.z, DISARMED.run, dt);
          else this.turnToward(g, yawTo(gx, gz), dt, 7);
          if (g.gaveUp) this.giveUpGun(g);
          return;
        } else {
          // Over it: a moment to stoop, and it is in his hand again.
          g.pickingUp += dt;
          if (g.pickingUp >= DISARMED.pickUp) {
            e.rearm();
            // Back in the fight with his own line, not the "There he is!" of a man who has just seen him.
            g.setState('search');
            this.alert(g, false);
            if (g.quietFor > 1.6) this.disarmSays(g, DISARM_LINES.armed);
          }
          return;
        }
      }
    }
    // Running. On the open street he runs out of the map and is gone; shut in, he goes as far as the place lets him.
    if (this.runOut(g, dt)) return;
    if (g.cornered > 0) {
      // His back to the wall: he watches Thomas, and bolts again if he comes close (or after a while).
      g.cornered += dt;
      this.turnToward(g, yawTo(dx, dz), dt, 5);
      if (dist < DISARMED.flinch || g.cornered > DISARMED.wait) {
        // Thomas coming at him: he shies, and begs, and bolts.
        if (dist < DISARMED.flinch) {
          e.model.flinch?.();
          if (g.disarmLine <= 0 && g.disarmTalk < DISARMED.again - 1.5) this.disarmSays(g, DISARM_LINES.cornered);
        }
        g.cornered = 0;
        g.fleeStuck = 0;
        g.fleeBest = 0;
      }
      return;
    }
    if (dist > DISARMED.safe) {
      this.turnToward(g, yawTo(dx, dz), dt, 3); // far enough: he stops and looks back
      g.fleeBest = dist;
      return;
    }
    // Now and then, over his shoulder, while Thomas is near enough to hear it.
    if (g.disarmLine <= 0 && g.disarmTalk <= 0 && dist < DISARMED.safe * 0.6) this.disarmSays(g, DISARM_LINES.flee);
    const away = dist > 0.01 ? 1 / dist : 0;
    // Away from him, bent round whatever stands there.
    const way = this.openWay(g, -dx * away, -dz * away);
    this.move(g, way.x, way.z, DISARMED.run, dt);
    this.turnToward(g, yawTo(way.x, way.z), dt, 7);
    if (dist > g.fleeBest + 0.25) {
      g.fleeBest = dist;
      g.fleeStuck = 0;
    } else {
      g.fleeStuck += dt;
      if (g.fleeStuck > DISARMED.stuck) g.cornered = 0.001;
    }
  }

  /**
   * A running man on the open street makes for the nearest way out that Thomas is not standing in, through the wall
   * that only stops Thomas, and on until he is out of sight: then he is gone for good. False when there is no way out
   * from where he is (indoors, the yard, the dock) or he carries something the case needs.
   */
  private runOut(g: Guard, dt: number): boolean {
    const e = g.enemy;
    const p = this.host.player.position;
    if (!g.wayOut) {
      const onStreet = Math.abs(e.position.z) < FRONT - 0.3 && Math.abs(e.position.x) < END && Math.abs(e.position.y - streetFloorY(e.position.x, e.position.z)) < 0.6;
      if (!onStreet || g.spec.carries || g.loot?.length) return false;
      let best = Infinity;
      for (const w of WAYS_OUT) {
        const mine = Math.hypot(w.gate.x - e.position.x, w.gate.z - e.position.z);
        const his = Math.hypot(w.gate.x - p.x, w.gate.z - p.z);
        // Thomas between him and it: only if there is nothing better.
        const cost = mine + (his < mine ? 200 : 0);
        if (cost < best) {
          best = cost;
          g.wayOut = w;
        }
      }
      if (!g.wayOut) return false;
    }
    const w = g.wayOut;
    const along = w.far.x !== w.gate.x; // the avenue's way out runs along x, the side street's along z
    if (!g.throughGate) {
      // Line up with the gate as he comes to it, then straight through.
      const off = along ? e.position.z - w.gate.z : e.position.x - w.gate.x;
      const left = along ? Math.abs(e.position.x - w.gate.x) : Math.abs(e.position.z - w.gate.z);
      if (left < 1.6 && Math.abs(off) < w.half) g.throughGate = true;
      else {
        const aim = THREE.MathUtils.clamp(off, -w.half + 0.8, w.half - 0.8);
        const tx = along ? w.gate.x : w.gate.x + aim;
        const tz = along ? w.gate.z + aim : w.gate.z;
        const dx = tx - e.position.x;
        const dz = tz - e.position.z;
        const d = Math.hypot(dx, dz) || 1;
        this.move(g, dx / d, dz / d, DISARMED.run, dt);
        this.turnToward(g, yawTo(dx, dz), dt, 7);
      }
    }
    if (g.throughGate) {
      // Past the wall nothing is solid to him (it is only there for Thomas): he just runs.
      const dx = along ? Math.sign(w.far.x - w.gate.x) : 0;
      const dz = along ? 0 : Math.sign(w.far.z - w.gate.z);
      e.position.x += dx * DISARMED.run * dt;
      e.position.z += dz * DISARMED.run * dt;
      e.position.y = streetFloorY(e.position.x, e.position.z);
      e.character?.teleport(e.position.x, e.position.y, e.position.z);
      this.turnToward(g, yawTo(dx, dz), dt, 7);
      if (Math.hypot(e.position.x - w.gate.x, e.position.z - w.gate.z) > DISARMED.gone) {
        this.remove(g);
        return true;
      }
    }
    const dist = Math.hypot(p.x - e.position.x, p.z - e.position.z);
    if (g.disarmLine <= 0 && g.disarmTalk <= 0 && dist < DISARMED.safe * 0.6) this.disarmSays(g, DISARM_LINES.flee);
    return true;
  }

  /** Going for his gun, he thinks better of it (Thomas over it, or it is gone): he runs, and says so. */
  private giveUpGun(g: Guard): void {
    g.disarmPlan = 'flee';
    if (g.disarmLine <= 0) this.disarmSays(g, DISARM_LINES.flee);
    else g.disarmLine = Math.min(g.disarmLine, 0.2); // (he hadn't spoken yet: it will be a running line)
  }

  /** A disarmed man's line, with its subtitle, never the same one twice running. */
  private disarmSays(g: Guard, lines: readonly string[]): void {
    this.host.say(g, this.pickLine(g, lines));
    g.disarmTalk = DISARMED.again + Math.random() * DISARMED.spread;
    g.quietFor = 0;
  }

  private pickLine(g: Guard, lines: readonly string[]): string {
    const fresh = lines.filter((l) => l !== g.lastSaid);
    const line = (fresh.length ? fresh : lines)[Math.floor(Math.random() * (fresh.length || lines.length))];
    g.lastSaid = line;
    return line;
  }

  /**
   * How sure he is there is someone there, this frame (spec 0057 P6): up with what he sees (`look`, just called), down
   * when he doesn't. True once he is sure. `here`: Thomas is where a yard man minds him.
   */
  private notices(g: Guard, dist: number, dt: number, here: boolean): boolean {
    const v = g.view;
    const was = g.notice;
    if (v.seen) {
      g.unseen = 0;
      g.lastSeen.copy(this.host.player.position);
      const keen = g.role === 'ambush' ? AWARE.hunting : g.state === 'search' ? AWARE.searching : 1;
      g.notice = Math.min(1, g.notice + (v.rate * keen * dt) / noticeTime(dist));
      if (dist < AWARE.touch && v.cone === 1) g.notice = 1;
    } else {
      g.unseen += dt;
      if (v.felt) {
        g.unseen = 0;
        g.lastSeen.copy(this.host.player.position);
        g.notice = Math.max(g.notice, AWARE.look);
      } else {
        g.notice = Math.max(0, g.notice - (g.roused ? AWARE.fadeSlow : AWARE.fade) * dt);
      }
    }
    if (g.role === 'yard' && !here) g.notice = Math.min(g.notice, OUTSIDE);
    if (g.notice >= AWARE.go) g.roused = true;
    else if (g.notice === 0) g.roused = false;
    if (g.unaware && was < AWARE.look && g.notice >= AWARE.look && g.lineCooldown <= 0) {
      this.host.bark(g, 'What was that?');
      g.lineCooldown = 6;
    }
    return g.notice >= 1;
  }

  /** He is sure: the yard gives its one warning, everyone else fights. */
  private sure(g: Guard): void {
    if (g.role === 'yard' && !this.yardWarned) this.warn(g);
    else this.alert(g, true);
  }

  private warn(g: Guard): void {
    const first = !this.guards.some((o) => o.alive && o.state === 'warn');
    g.setState('warn');
    if (first) {
      this.host.say(g, 'Private yard, pal. Turn around.');
      this.host.spotted(g);
    }
  }

  /**
   * Into the fight. `at`: where he believes Thomas is (by default, where Thomas stands: he has just seen him).
   * `shout` brings in the men who hear it: those he can see, or any right next to him. They don't shout on.
   */
  alert(g: Guard, shout: boolean, at?: THREE.Vector3): void {
    if (!g.alive) return;
    if (g.spec.noAlert) {
      g.notice = 0;
      if (!at) this.host.spotted(g);
      if (g.state === 'warn') g.setState(g.spec.patrol ? 'patrol' : 'post');
      return;
    }
    g.notice = 0;
    const wasCalm = g.state !== 'alert' && g.state !== 'search';
    g.setState('alert');
    g.investigating = null;
    g.unseen = at ? GIVE_UP * 0.5 : 0;
    g.lastSeen.copy(at ?? this.host.player.position);
    // Sure of him, he still has to turn and draw (spec 0057 P12): longer when he is caught out close behind.
    const far = Math.hypot(g.lastSeen.x - g.enemy.position.x, g.lastSeen.z - g.enemy.position.z);
    if (wasCalm) g.react = far < REACT.close && !g.view.seen ? REACT.startled : REACT.least + REACT.more * Math.min(1, far / 20);
    g.fireCooldown = Math.max(g.fireCooldown, g.react + 0.25 + Math.random() * 0.4);
    // Seen (not just told, or come on a body): counts for the chapter's "times spotted", with the shout. The car's
    // men come with their own lines ("Alive, he said!", spec 0031 #11): no generic shout over them.
    if (wasCalm && !at) {
      this.host.spotted(g);
      if (g.role !== 'ambush') this.host.bark(g, Math.random() < 0.5 ? 'There he is!' : 'Get him!');
    }
    if (!shout) return;
    const from = viewerOf(g);
    const told = tmpC.copy(g.lastSeen);
    for (const o of this.guards) {
      if (o === g || !o.alive || o.state === 'alert') continue;
      // A lookout keeps the street's truce until it is broken.
      if (o.role === 'lookout' && this.peace) continue;
      if (shoutReaches(from, viewerOf(o), this.world)) this.alert(o, false, told);
    }
  }

  /**
   * A man dropped: only the guards who saw it (in their view cone and range, with a clear line) know. They have seen
   * who did it, too. Everyone else finds out from the body, a shout, or not at all.
   */
  private witnesses(victim: Guard): void {
    const at = victim.enemy.position.clone();
    at.y += 1;
    const range = this.host.litAt(at.x, at.z, at.y - 1) ? KILL_SIGHT.lit : KILL_SIGHT.dark;
    for (const o of this.guards) {
      if (o === victim || !o.alive) continue;
      if (!canSee(viewerOf(o), at, range, this.world)) continue;
      o.noticed.add(victim);
      if (o.role === 'lookout') this.breakPeace();
      this.host.bark(o, 'Man down!');
      // He saw the man drop; who did it, only if he can see him too (spec 0045).
      this.alert(o, true, this.placeOf(o, new THREE.Vector3()).at);
    }
  }

  /**
   * A guard on his beat (or looking into a noise) who sees a body he hasn't seen yet: he goes over to it, then raises
   * the alarm. Bodies are checked a few times a second, not every frame.
   */
  private scanForBodies(g: Guard, dt: number): void {
    if (g.investigating || !(g.unaware || g.state === 'search')) return;
    g.bodyScan -= dt;
    if (g.bodyScan > 0) return;
    g.bodyScan = BODY_SCAN_INTERVAL;
    const me = viewerOf(g);
    for (const b of this.guards) {
      if (b.enemy.alive || b === g || g.noticed.has(b)) continue;
      const at = tmpB.set(b.enemy.position.x, b.enemy.position.y + BODY_HEIGHT, b.enemy.position.z);
      const range = this.host.litAt(at.x, at.z, b.enemy.position.y) ? BODY_SIGHT.lit : BODY_SIGHT.dark;
      if (!canSee(me, at, range, this.world)) continue;
      g.noticed.add(b);
      g.investigating = b;
      g.lastSeen.copy(b.enemy.position);
      g.setState('search');
      this.host.bark(g, 'Huh?');
      return;
    }
  }

  /**
   * He looks for Thomas (spec 0057 P5-P7): in range, in his cone, and how much of him shows past what stands between
   * them. True if he can make out any of him; `g.view` has the rest.
   */
  private look(g: Guard, dist: number, dx: number, dz: number): boolean {
    const p = this.host.player;
    const e = g.enemy;
    const v = g.view;
    v.seen = v.felt = v.clear = g.headOnly = false;
    v.head = v.chest = v.hips = -1;
    v.rate = v.cone = 0;
    if (p.hidden || this.host.ignores?.(g)) return false; // shut in a locker, a crate, under a tarp (spec 0053)
    const fighting = g.state === 'alert' || g.state === 'warn';
    v.cone = coneShare(e.facing, dx, dz, fighting ? AWARE.fight : AWARE.calm);
    const up = p.position.y - e.position.y;
    if (v.cone === 0) {
      // No eyes in the back of his head. A man walking up behind him he feels, one creeping or standing still he doesn't.
      v.felt = dist < AWARE.felt && p.moving && !p.crouching && Math.abs(up) < 1.5;
      return false;
    }
    // Hunting him he looks far, looking into a noise no further than on his beat (but a crouch hides less).
    const far = g.state === 'alert' ? FIGHT_RANGE : SIGHT_RANGE * (p.crouching && g.state !== 'search' ? CROUCH_FACTOR : 1);
    if (dist > far) return false;
    let lit = this.lit();
    const beam = g.torch ? torchReach(e.facing, dx, dz) * (p.crouching ? TORCH_CROUCH : 1) : 0;
    const indoors = this.host.indoors?.(p.position) === true;
    if (lit) v.range = far;
    // The street at night (spec 0045): they see by what light there is, only not as far. A dark room hides him
    // (2026-12-18): a man right there, or what a flashlight falls on.
    else v.range = Math.max(indoors ? DARK_SIGHT : far * STREET_DARK, beam);
    if (dist > v.range) return false;
    if (dist < beam) lit = true;

    const eye = tmpA.set(e.position.x, e.position.y + EYE_HEIGHT, e.position.z);
    v.chest = this.world.sight(eye, p.chest(tmpB));
    v.head = this.world.sight(eye, this.headAt);
    v.hips = this.world.sight(eye, p.hips(tmpB));
    const P = AWARE.points;
    const shows = Math.min(1, (v.head * P.head + v.chest * P.chest + v.hips * P.hips) / P.enough);
    if (shows <= 0) return false;
    v.seen = true;
    g.headOnly = v.chest === 0 && v.head > 0;
    // What he could hit: his chest, or the head over a crate. Not what he only sees through wire.
    if (fighting) v.clear = !this.world.blocked(eye, g.headOnly ? this.headAt : p.chest(tmpB));
    v.pitch = pitchShare(up - 0.4, dist);
    v.light = lit ? 1 : AWARE.dark + (!indoors && this.litBehind(e.position, dx, dz, dist) ? AWARE.silhouette : 0);
    v.stance = p.diving !== null ? AWARE.prone : p.crouching ? AWARE.crouched : 1;
    v.motion = p.diving !== null ? 1 : !p.moving ? AWARE.still : p.running ? AWARE.running : 1;
    v.rate = shows * v.cone * v.pitch * v.light * v.stance * v.motion;
    return true;
  }

  /** Something lit a few metres behind Thomas, from where this man stands: he is a dark shape against it. */
  private litBehind(from: THREE.Vector3, dx: number, dz: number, dist: number): boolean {
    for (const past of SILHOUETTE) {
      const k = (dist + past) / (dist || 1);
      if (this.host.litAt(from.x + dx * k, from.z + dz * k, this.host.player.position.y)) return true;
    }
    return false;
  }

  /**
   * Where he takes Thomas to be when something tells him Thomas is about (a shot, a bullet in him, a man dropping):
   * where Thomas stands if he can see him there (look: his cone, his range, the light), else a guess that is worse the further off he is (HEARD).
   */
  private placeOf(g: Guard, out: THREE.Vector3): { at: THREE.Vector3; clear: boolean } {
    const p = this.host.player.position;
    out.copy(p);
    const d = Math.hypot(p.x - g.enemy.position.x, p.z - g.enemy.position.z);
    if (this.look(g, d, p.x - g.enemy.position.x, p.z - g.enemy.position.z)) return { at: out, clear: true };
    const r = Math.min(HEARD.max, HEARD.base + d * HEARD.perMetre) * Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    out.x += Math.cos(a) * r;
    out.z += Math.sin(a) * r;
    return { at: out, clear: false };
  }

  /** Thomas is near a lamp that still works, or his own muzzle flash just lit him up. */
  lit(): boolean {
    return this.sinceFlash < 0.4 || this.lampLit;
  }

  private fight(g: Guard, dt: number, sees: boolean, dist: number, dx: number, dz: number): void {
    const p = this.host.player;
    const e = g.enemy;
    if (sees) {
      g.unseen = 0;
      g.lastSeen.copy(p.position);
    } else {
      g.unseen += dt;
      // Gone from his eye a moment ago, he knows which way; close behind him, he feels him there.
      if (g.view.felt || (g.unseen < KEEPS_TRACK && this.world.sight(tmpA.set(e.position.x, e.position.y + EYE_HEIGHT, e.position.z), p.chest(tmpB)) > 0)) g.lastSeen.copy(p.position);
      if (g.unseen > GIVE_UP) {
        this.host.bark(g, "Where'd he go?");
        g.setState('search');
        return;
      }
    }
    if (g.role === 'ambush') {
      g.engaged += dt;
      if (!g.lethal && ambushIntent(g.engaged, e.health / e.stats.health, this.sinceFlash) === 'kill') g.lethal = true;
    }
    if (g.react > 0) {
      g.react -= dt;
      g.fireCooldown -= dt;
      this.turnToward(g, yawTo(g.lastSeen.x - e.position.x, g.lastSeen.z - e.position.z), dt, 7);
      return;
    }
    // Where he last had him, or as near as he can get, and he isn't there: he looks about.
    const end = g.path.length === 1 && g.pathTo && g.pathTo.x === g.lastSeen.x && g.pathTo.z === g.lastSeen.z ? g.path[0] : g.lastSeen;
    if (!sees && Math.min(Math.hypot(g.lastSeen.x - e.position.x, g.lastSeen.z - e.position.z), Math.hypot(end.x - e.position.x, end.z - e.position.z)) < 0.6) {
      this.turnToward(g, e.facing + 1, dt, 2.6);
      return;
    }
    // He keeps his distance with a clear shot; else he goes for him, round whatever is between (spec 0057 N6).
    const pref = 11;
    const shooter = e.kind !== 'grunt' && !(g.role === 'ambush' && !g.lethal);
    const goes = !sees || !shooter || !g.view.clear || dist >= pref + 3;
    let nx = dx / (dist || 1);
    let nz = dz / (dist || 1);
    if (goes) {
      const to = this.follow(g, sees ? p.position : g.lastSeen, dt);
      const d = Math.hypot(to.x - e.position.x, to.z - e.position.z);
      nx = d > 0.15 ? (to.x - e.position.x) / d : 0;
      nz = d > 0.15 ? (to.z - e.position.z) / d : 0;
      if (g.holding > 0) {
        g.holding -= dt;
        nx = nz = 0;
      }
    }
    // Which way he faces: Thomas if he sees him, else where he is going.
    const face = sees ? yawTo(dx, dz) : nx || nz ? yawTo(nx, nz) : e.facing;

    if (g.role === 'ambush' && !g.lethal) return this.subdue(g, dt, sees, dist, face, nx, nz);

    if (e.kind === 'grunt') {
      // The knife man: straight at him, and slash up close.
      if (dist > 1.4 || !sees) this.move(g, nx, nz, 5.2, dt);
      this.turnToward(g, face, dt, 7);
      g.fireCooldown -= dt;
      if (sees && g.view.clear && dist < 1.6 && g.fireCooldown <= 0 && Math.abs(p.position.y - e.position.y) < 1.5) {
        g.fireCooldown = 1.2;
        e.attack();
        this.host.damagePlayer(CONFIG.enemies.hurt.knife);
      }
      return;
    }

    // Gunmen keep their distance, side-step, and fire when they have a line.
    let mx = nx;
    let mz = nz;
    if (!goes) {
      g.pause -= dt;
      if (g.pause <= 0) {
        e.strafeSign = Math.random() < 0.5 ? 1 : -1;
        g.pause = 1.4 + Math.random() * 1.6;
      }
      if (dist < pref - 3) {
        mx = -nx;
        mz = -nz;
      } else {
        mx = -nz * e.strafeSign;
        mz = nx * e.strafeSign;
      }
      // Never into a wall or off an edge: the other way, or he stands his ground.
      if (!this.open(g, mx, mz)) {
        if (dist >= pref - 3) e.strafeSign = e.strafeSign === 1 ? -1 : 1;
        mx = -nz * e.strafeSign;
        mz = nx * e.strafeSign;
        if (!this.open(g, mx, mz)) mx = mz = 0;
      }
    }
    if (mx || mz) this.move(g, mx, mz, sees ? 2 : 3.4, dt); // in sight he steps (gun up); out of it he runs to where he saw him
    this.turnToward(g, face, dt, 7);

    g.fireCooldown -= dt;
    if (!sees || !g.view.clear || g.fireCooldown > 0 || dist > 38) return;
    const tommy = g.spec.gun === 'tommy';
    if (tommy) {
      g.burst = g.burst > 0 ? g.burst - 1 : 3;
      g.fireCooldown = g.burst > 1 ? 0.11 : 1.7 + Math.random() * 0.6;
    } else {
      g.fireCooldown = 1.1 + Math.random() * 0.7;
    }
    e.attack();
    // Aim settles over the first moments of a fight; walking, diving and crouching make him harder to hit (a sprint in the
    // open hardly does: careful is safer, 2026-12-20).
    const A = CONFIG.enemies.aim;
    let chance = A.base - dist * A.perMetre;
    if (p.moving) chance -= p.running ? A.sprinting : A.walking;
    if (p.diving !== null) chance -= A.diving;
    if (p.crouching) chance -= A.crouched;
    if (!this.lit()) chance *= 0.55; // shooting at a shape in the dark
    if (g.stateTime < 1.5) chance *= 0.5;
    if (tommy) chance *= 0.7;
    if (g.headOnly) chance *= HEAD_ONLY_AIM; // a hat over a crate is not much to shoot at
    const hit = Math.random() < THREE.MathUtils.clamp(chance, 0.06, 0.7);
    const eye = tmpA.set(e.position.x, e.position.y + 1.45, e.position.z);
    const from = e.model.muzzle ? e.model.muzzle.getWorldPosition(tmpC) : eye;
    const to = g.headOnly ? tmpB.copy(this.headAt) : p.chest(tmpB);
    if (!hit) to.add(new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.3) * 1.4, (Math.random() - 0.5) * 2.2));
    this.host.shoot(g, from, to, hit);
    if (hit) this.host.damagePlayer(hurtAt(tommy ? CONFIG.enemies.hurt.tommy : CONFIG.enemies.hurt.pistol, dist));
  }

  /**
   * The car's men taking him alive (spec 0031 #11): straight at him to use a sap or fists, and a gunman still out of
   * reach puts a round low, at his legs. Little damage, and none of it can kill him: it can only bring him down.
   */
  private subdue(g: Guard, dt: number, sees: boolean, dist: number, face: number, nx: number, nz: number): void {
    const p = this.host.player;
    const e = g.enemy;
    if (dist > AMBUSH.sap.reach - 0.3 || !sees) this.move(g, nx, nz, AMBUSH.closeSpeed, dt);
    this.turnToward(g, face, dt, 7);
    g.fireCooldown -= dt;
    if (!sees || !g.view.clear || g.fireCooldown > 0 || !p.alive) return;
    if (dist <= AMBUSH.sap.reach && Math.abs(p.position.y - e.position.y) < 1.5) {
      g.fireCooldown = AMBUSH.sap.cooldown;
      e.attack();
      this.host.subduePlayer(AMBUSH.sap.damage);
      return;
    }
    if (e.kind === 'grunt' || dist < AMBUSH.legShotMin || dist > 30) return;
    g.fireCooldown = AMBUSH.legShot.cooldown + Math.random() * 0.8;
    e.attack();
    let chance = 0.45 - dist * 0.012;
    if (p.moving) chance -= 0.15;
    if (p.diving !== null) chance -= 0.3;
    if (!this.lit()) chance *= 0.55;
    const hit = Math.random() < THREE.MathUtils.clamp(chance, 0.05, 0.6);
    const from = e.model.muzzle ? e.model.muzzle.getWorldPosition(tmpC) : tmpA.set(e.position.x, e.position.y + 1.45, e.position.z);
    // At the legs: just above his feet, or into the street beside them.
    const to = tmpB.set(p.position.x, p.position.y + 0.45, p.position.z);
    if (!hit) to.add(new THREE.Vector3((Math.random() - 0.5) * 1.8, -0.4, (Math.random() - 0.5) * 1.8));
    this.host.shoot(g, from, to, hit);
    if (hit) this.host.subduePlayer(AMBUSH.legShot.damage);
  }

  private patrol(g: Guard, dt: number): void {
    const pts = g.spec.patrol;
    if (!pts?.length) return;
    if (g.pause > 0) {
      g.pause -= dt;
      return;
    }
    const t = pts[g.patrolIndex % pts.length];
    if (this.walkTo(g, t.x, t.z, 1.3, dt)) {
      g.patrolIndex++;
      g.pause = 2 + Math.random() * 2;
    }
  }

  private returnToPost(g: Guard, dt: number): void {
    const e = g.enemy;
    if (Math.hypot(g.post.x - e.position.x, g.post.z - e.position.z) > 0.6) return void this.walkTo(g, g.post.x, g.post.z, 1.4, dt);
    const gl = g.spec.glance;
    const looking = gl && g.stateTime % gl.every > gl.every - gl.hold;
    this.turnToward(g, looking ? gl.facing : g.post.facing, dt, 1.5);
  }

  /** Walks to (x, z), round what is in the way; true once there, or as near as he can get, or he has given up. */
  private walkTo(g: Guard, x: number, z: number, speed: number, dt: number): boolean {
    const e = g.enemy;
    if (Math.hypot(x - e.position.x, z - e.position.z) < 0.5) return true;
    const to = this.follow(g, { x, y: this.floorOf(g, x, z), z }, dt);
    if (g.gaveUp) return true;
    const dx = to.x - e.position.x;
    const dz = to.z - e.position.z;
    const d = Math.hypot(dx, dz);
    // As near as he can get, by a way that was meant for here.
    if (g.path.length === 1 && d < 0.5 && g.pathTo && Math.hypot(g.pathTo.x - x, g.pathTo.z - z) < 0.6) return true;
    if (d < 0.01) return false;
    // He faces where he walks, and slows for a sharp corner until he has turned.
    const f = forwardOf(e.facing);
    const ahead = (f.x * dx + f.z * dz) / d;
    this.move(g, dx / d, dz / d, speed * THREE.MathUtils.clamp((ahead + 0.6) / 1.2, 0.2, 1), dt);
    this.turnToward(g, yawTo(dx, dz), dt, 6);
    return false;
  }

  /** How high the spot he is going to is: where he last saw Thomas, or his own floor. */
  private floorOf(g: Guard, x: number, z: number): number {
    return g.lastSeen.x === x && g.lastSeen.z === z ? g.lastSeen.y : g.enemy.position.y;
  }

  /**
   * Where to step next to get to `to` (spec 0057 N3, N5): the next corner of the way there. Making no headway, he tries
   * another way, then a step back and another, then gives it up.
   */
  private follow(g: Guard, to: NavSpot, dt: number): NavPoint {
    const nav = this.nav;
    const e = g.enemy.position;
    if (!nav?.knows(e)) return to;
    g.gaveUp = false;
    g.pathAge += dt;
    const was = g.pathTo;
    const elsewhere = !was || Math.hypot(was.x - to.x, was.z - to.z) > 0.6 || Math.abs(was.y - to.y) > 1;
    // Somewhere else altogether (the next leg of his beat): the old way is no use to him.
    const anew = elsewhere && (!was || Math.hypot(was.x - to.x, was.z - to.z) > 2);
    if (anew) g.stuck = 0;
    if (anew || (elsewhere && g.pathAge > REPATH.least) || g.pathAge > REPATH.most) this.repath(g, nav, to);
    while (g.path.length > 1 && (Math.hypot(g.path[0].x - e.x, g.path[0].z - e.z) < 0.35 || nav.clear(e, g.path[1]))) {
      g.path.shift();
      g.wayBest = Infinity;
    }
    const next = g.path[0] ?? to;
    const d = Math.hypot(next.x - e.x, next.z - e.z);
    if (d < g.wayBest - 0.04) {
      g.wayBest = d;
      g.stuck = 0;
      if (g.bad && g.pathAge > 1) g.bad = null;
    } else if (g.state === 'alert' && Math.hypot(to.x - e.x, to.z - e.z) < 2.5) {
      g.stuck = 0; // (upon him, or waiting behind the others who are)
    } else if (g.backing <= 0 && d > 0.5) {
      const before = g.stuck;
      g.stuck += dt;
      const past = (s: number): boolean => before < s && g.stuck >= s;
      if (past(STUCK.reroute) || past(STUCK.back)) {
        const k = Math.min(1, 0.7 / d);
        g.bad = { x: e.x + (next.x - e.x) * k, z: e.z + (next.z - e.z) * k };
        if (g.stuck >= STUCK.back) g.backing = STUCK.backFor;
        this.repath(g, nav, to);
        g.wayBest = Math.hypot((g.path[0] ?? to).x - e.x, (g.path[0] ?? to).z - e.z);
      } else if (past(STUCK.giveUp)) {
        g.stuck = 0;
        g.gaveUp = true;
        g.holding = 1.5;
        g.pathTo = null;
      }
    }
    return g.path[0] ?? to;
  }

  private repath(g: Guard, nav: Nav, to: NavSpot): void {
    g.path = nav.route(g.enemy.position, to, g.bad);
    g.pathTo = { x: to.x, y: to.y, z: to.z };
    g.pathAge = 0;
    g.wayBest = Infinity;
  }

  /** Could he take a step that way: no wall there, and a floor? */
  private open(g: Guard, mx: number, mz: number, far = 0.7): boolean {
    const e = g.enemy.position;
    if (this.nav?.knows(e) && !this.nav.clear(e, { x: e.x + mx * far, z: e.z + mz * far })) return false;
    return !this.offEdge(g, mx, mz);
  }

  /** Up on a roof or a landing: is there nothing to stand on that way? */
  private offEdge(g: Guard, mx: number, mz: number): boolean {
    const e = g.enemy;
    if (e.position.y < 1 || !e.character) return false;
    // Already over it, on his way down: nothing to keep him from.
    if (e.character.floorUnder(e.position.x, e.position.y, e.position.z) === null) return false;
    return e.character.floorUnder(e.position.x + mx * 0.5, e.position.y, e.position.z + mz * 0.5) === null;
  }

  /** The way nearest to (mx, mz) that is open for a few steps: how a man running from Thomas gets round a corner. */
  private openWay(g: Guard, mx: number, mz: number): NavPoint {
    for (const a of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6]) {
      const s = g.enemy.detourSign * a;
      const x = mx * Math.cos(s) - mz * Math.sin(s);
      const z = mx * Math.sin(s) + mz * Math.cos(s);
      if (this.open(g, x, z, 1.8)) return { x, z };
    }
    return { x: mx, z: mz };
  }

  /** Does he hear it: straight, less what the walls take, or round by the doorways (spec 0057 P11)? */
  private hearsFrom(g: Guard, d: number, x: number, y: number, z: number, radius: number): boolean {
    if (d <= soundReach(viewerOf(g), x, y, z, radius, this.world)) return true;
    return !!this.nav && Math.abs(y - g.enemy.position.y) < 2 && this.nav.distance({ x, y, z }, g.enemy.position) <= radius;
  }

  /** Knocked off his aim by a bullet: he gives ground the way it shoved him, and his next shot waits. */
  private reel(g: Guard, dt: number): void {
    const e = g.enemy;
    const speed = Math.hypot(e.push.x, e.push.z);
    if (speed > 0.05) this.move(g, e.push.x / speed, e.push.z / speed, speed, dt);
    g.fireCooldown = Math.max(g.fireCooldown, 0.3);
  }

  private turnToward(g: Guard, yaw: number, dt: number, rate: number): void {
    const e = g.enemy;
    let diff = yaw - e.facing;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    e.facing += THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
  }

  /** Steps along (mx, mz) at `speed`, sliding along what he touches, and keeping out of the others' way (spec 0057 N4). */
  private move(g: Guard, mx: number, mz: number, speed: number, dt: number): void {
    const e = g.enemy;
    if (g.backing > 0) {
      g.backing -= dt;
      if (!this.open(g, -mx, -mz)) return;
      mx = -mx;
      mz = -mz;
      speed = Math.min(speed, 1.3);
    } else {
      const ax = mx;
      const az = mz;
      for (const o of this.guards) {
        if (o === g || !o.enemy.alive) continue;
        const ox = o.enemy.position.x - e.position.x;
        const oz = o.enemy.position.z - e.position.z;
        const d = Math.hypot(ox, oz);
        if (d > APART || d < 0.01 || Math.abs(o.enemy.position.y - e.position.y) > 1) continue;
        const ahead = (ax * ox + az * oz) / d;
        const push = ((APART - d) / APART) * (ahead > 0 ? 1 : 0.35);
        mx -= (ox / d) * push;
        mz -= (oz / d) * push;
        // Coming the other way: each keeps to his right.
        if (ahead > 0.5) {
          mx -= az * 0.7;
          mz += ax * 0.7;
          // No room to pass: the later of the two steps back.
          if (g.state !== 'alert' && g.stuck > 0.4 && this.guards.indexOf(g) > this.guards.indexOf(o)) g.backing = YIELD;
        }
      }
      const l = Math.hypot(mx, mz);
      if (l > 1) {
        mx /= l;
        mz /= l;
      }
    }
    // Not off a roof, unless that is the way he means to go.
    if (g.path[0]?.y === undefined && this.offEdge(g, mx, mz)) return;
    const step = speed * dt;
    const pos = { x: e.position.x + mx * step, z: e.position.z + mz * step };
    if (e.character) {
      const res = e.character.move({ x: mx * step, y: -0.05, z: mz * step });
      pos.x = res.x;
      pos.z = res.z;
      e.position.y = res.y;
    } else {
      resolveAgainstWorld(pos, e.stats.radius, this.host.boxes, CONFIG.arenaHalfSize + 40);
    }
    e.position.x = pos.x;
    e.position.z = pos.z;
  }

  private updateMarker(g: Guard): void {
    const m = g.marker;
    if (g.state === 'warn' || g.state === 'search' || (g.unaware && g.notice >= AWARE.look)) {
      m.material = this.markerMats.warn;
      m.visible = true;
    } else if (g.state === 'alert' && g.stateTime < 2) {
      m.material = this.markerMats.alert;
      m.visible = true;
    } else {
      m.visible = false;
    }
  }
}
