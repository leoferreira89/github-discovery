import { Nav } from './nav';
import * as THREE from 'three';
import { Aabb, resolveAgainstWorld } from '../collision';
import { CONFIG } from '../config';
import { Enemy, hasLineOfSight } from '../enemy';
import { END, FRONT, SIDE_STREET, streetFloorY, YARD_X } from '../map/layout';
import type { Physics } from '../physics';
import type { Player } from '../player';
import type { ThugLibrary } from '../thug-model';
import { GuardTorches } from './torches';
import type { LootItem } from '../loot';
import { EnemyKind } from '../waves';
import {
  AMBUSH,
  ambushIntent,
  BODY_HEIGHT,
  BODY_SCAN_INTERVAL,
  BODY_SIGHT,
  DARK_SIGHT,
  torchReach,
  canSee,
  EYE_HEIGHT,
  heardIndoors,
  hears,
  inViewCone,
  KILL_SIGHT,
  shotHeardRadius,
  shoutReaches,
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
 * Guards see in a cone, less far in the dark (a shot-out lamp makes more of it, spec 0025) and less well when he crouches; they hear gunfire; they search where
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
  /**
   * A room man who notices by degrees (spec 0053) instead of being sure at once inside ROOM_SURE: a glimpse makes him
   * look, a longer one brings him over to where he saw it, and only a good look starts the shooting.
   */
  wary?: boolean;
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
  /** The way round the walls he is walking (story/nav.ts), where it leads, and how long he has made no headway on it. */
  path: { x: number; z: number }[] = [];
  pathTo: { x: number; z: number } | null = null;
  stuckOnPath = 0;
  /** A wary man's suspicion, 0..1 (spec 0053): 1 is sure. */
  notice = 0;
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
  /** Is (x, z) in a working lamp's light (spec 0025)? */
  litAt(x: number, z: number): boolean;
  /** Inside a building (spec 0045)? Only there do the men need flashlights; the street at night they see by. */
  indoors?(): boolean;
  /**
   * This man pays him no mind where he is now (spec 0055: a policeman on Linden Avenue sees a man on the pavement, not
   * a trespasser; only past the tape, in the alley or on the fire escape is he someone to stop).
   */
  ignores?(g: Guard): boolean;
}

const SIGHT_RANGE = 24;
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
/** A man in a room is sure of Thomas at once this close; further off, after staring this long (spec 0027). */
const ROOM_SURE = 6;
/**
 * How a wary man makes Thomas out (spec 0053): sure at once within `touch` m; else in `near` s at 2 m, `perMetre` s
 * more for each metre past that, never over `far`; `crouch` and `dark` times as long crouched and out of the light.
 * It drains at `fade` a second. Past `look` he says so, and goes to see when he loses sight of whatever it was.
 */
export const NOTICE = { touch: 1.6, near: 0.5, perMetre: 0.25, far: 3.2, crouch: 1.6, dark: 1.5, look: 0.45, fade: 0.25 } as const;

/** Seconds a wary man needs to be sure of Thomas at `dist` metres. */
export function noticeTime(dist: number, crouched: boolean, lit: boolean): number {
  const t = THREE.MathUtils.clamp(NOTICE.near + (dist - 2) * NOTICE.perMetre, NOTICE.near, NOTICE.far);
  return t * (crouched ? NOTICE.crouch : 1) * (lit ? 1 : NOTICE.dark);
}
const ROOM_STARE = 1.2;
/** Shots from the street reach the yard's men only this close. */
const STREET_TO_YARD = 15;
const TAKEDOWN_RANGE = 1.7;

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
  /** A way round the walls for the men in one place (spec 0053), if the chapter has mapped one. */
  nav: Nav | null = null;
  readonly guards: Guard[] = [];
  /** The street's truce: lookouts only watch while it holds. */
  peace = true;
  /** The yard's one warning has been given and heeded; next time they fight. */
  yardWarned = false;
  /** Seconds since Thomas's muzzle last lit him up. */
  private sinceFlash = 99;
  private readonly markerMats: Record<'warn' | 'alert', THREE.SpriteMaterial>;
  private readonly torches: GuardTorches;
  /** Thomas's head this frame (Player.head), for what shows over cover. */
  private readonly headAt = new THREE.Vector3();

  constructor(private readonly host: GuardHost) {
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
      if (d > radius) continue;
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
   * (he only looks). Then they go back to what they were doing. `needsSight` (indoors, spec 0041 E3): the sound was
   * made that high, and a man further than SHOUT_NEAR hears it only with a clear line to it.
   */
  hearNoise(x: number, z: number, radius: number, kind: 'whistle' | 'punch' | 'steps' | 'rock', needsSight?: { y: number }): Guard[] {
    const heard: Guard[] = [];
    for (const g of this.guards) {
      if (!g.alive || !g.unaware) continue;
      if (Math.hypot(g.enemy.position.x - x, g.enemy.position.z - z) > radius) continue;
      if (needsSight && !heardIndoors(viewerOf(g), x, needsSight.y, z, this.host.boxes)) continue;
      if (g.role === 'lookout' && !this.peace) continue;
      g.lastSeen.set(x, 0, z);
      g.setState('search');
      g.listening = false;
      heard.push(g);
      if (g.lineCooldown <= 0 || kind !== 'steps') {
        const words = kind === 'whistle' ? (Math.random() < 0.5 ? "Who's there?" : 'Hello?') : Math.random() < 0.5 ? 'Huh?' : 'What was that?';
        this.host.bark(g, words);
        g.lineCooldown = 4;
      }
    }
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
    const indoors = this.host.indoors?.() === true;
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
      if (g.notice > 0 && g.unaware) g.notice = Math.max(0, g.notice - NOTICE.fade * dt);
      const before = { x: e.position.x, z: e.position.z };
      this.scanForBodies(g, dt);
      if (e.stagger > 0) this.reel(g, dt);
      else this.think(g, dt);
      // The gun comes out only when he's threatened, or hunting (spec 0024).
      e.model.setArmed?.(!e.disarmed && !g.spec.model && (g.role === 'ambush' || g.state === 'alert' || g.state === 'search' || g.state === 'warn' || g.state === 'leave'));
      // Gun up and on him while he has him in sight (or had, a moment ago): he keeps the aim as he moves.
      e.model.setAiming?.(!e.disarmed && g.state === 'alert' && g.unseen < 1.2);
      const moved = Math.hypot(e.position.x - before.x, e.position.z - before.z);
      g.stuckOnPath = dt > 0 && moved / dt < 0.3 ? g.stuckOnPath + dt : 0;
      e.stride += moved * 1.8;
      e.updateVisuals(dt, dt > 0 ? moved / dt : 0);
      this.updateMarker(g);
      // Standing in the dark, his flashlight is on (2026-12-18).
      g.torchCheck -= dt;
      if (g.torchCheck <= 0) {
        g.torchCheck = TORCH_CHECK;
        g.torch = g.spec.torch === true || (indoors && !this.host.litAt(e.position.x, e.position.z));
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
    const sees = p.alive && this.sees(g, dist, dx, dz);
    const inYard = p.position.x > YARD_X + 0.5;

    // His gun shot out of his hand (spec 0051): he goes back for it, or he runs.
    if (e.disarmed) return this.disarmed(g, dt, dist, dx, dz);

    switch (g.state) {
      case 'post':
      case 'patrol':
      case 'watch': {
        if (g.role === 'lookout') {
          if (!this.peace && sees) return this.alert(g, true);
          if (this.peace && sees && dist < 16) {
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
        // Indoors (spec 0027): close up he fires at once; further off he stops, stares, and only then is sure.
        if (sees && g.role === 'ambush') return this.alert(g, true); // the man they came for
        if (sees && g.role === 'room') {
          if (g.spec.wary ? this.notices(g, dist, dt) : dist < ROOM_SURE || (g.state === 'watch' && g.stateTime > ROOM_STARE)) return this.alert(g, true);
          if (g.state !== 'watch') g.setState('watch');
          this.turnToward(g, yawTo(dx, dz), dt, 2);
          return;
        }
        if (sees && inYard) {
          if (this.yardWarned) return this.alert(g, true);
          this.warn(g);
          return;
        }
        if (sees && dist < 14) {
          g.setState('watch');
          this.turnToward(g, yawTo(dx, dz), dt, 3);
          return;
        }
        // A wary man who saw something and lost it goes over to where it was (spec 0053).
        if (g.spec.wary && g.state === 'watch' && g.notice >= NOTICE.look) {
          g.notice = NOTICE.look * 0.6;
          g.target = { x: g.lastSeen.x, z: g.lastSeen.z };
          g.setState('walk');
          return;
        }
        if (g.state === 'watch' && g.stateTime > 2.5) g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
        if (g.state === 'patrol') this.patrol(g, dt);
        else if (g.state === 'post') this.returnToPost(g, dt);
        return;
      }
      case 'walk': {
        if (!this.peace && g.role === 'lookout' && sees) return this.alert(g, true);
        if (sees && g.role === 'room' && g.spec.wary) {
          if (this.notices(g, dist, dt)) return this.alert(g, true);
          this.turnToward(g, yawTo(dx, dz), dt, 2);
          return;
        }
        if (sees && (g.role === 'room' || g.role === 'ambush')) return this.alert(g, true);
        if (sees && inYard && g.role === 'yard') {
          if (this.yardWarned) return this.alert(g, true);
          return this.warn(g);
        }
        if (g.target && this.walkTo(g, g.target.x, g.target.z, 1.6, dt)) {
          g.target = null;
          // Back on his beat, if he walks one.
          g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
        }
        return;
      }
      case 'warn': {
        if (sees) this.turnToward(g, yawTo(dx, dz), dt, 4);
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
        if (sees) return this.alert(g, true);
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
        if (this.walkTo(g, g.lastSeen.x, g.lastSeen.z, 2.4, dt)) {
          // Look both ways, then give up.
          this.turnToward(g, g.enemy.facing + dt * 1.4 * (Math.floor(g.stateTime) % 2 ? 1 : -1), dt, 8);
          if (g.stateTime > SEARCH_TIME + 3) {
            if (g.role !== 'ambush') this.host.bark(g, Math.random() < 0.5 ? "Must've been the rain." : 'Nothing.');
            g.target = { x: g.post.x, z: g.post.z };
            g.setState('walk');
          }
        }
        return;
      }
      case 'leave': {
        if (g.target && this.walkTo(g, g.target.x, g.target.z, 3.2, dt)) g.target = null;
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
          if (far > DISARMED.reach) this.move(g, gx / far, gz / far, DISARMED.run, dt);
          this.turnToward(g, yawTo(gx, gz), dt, 7);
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
        e.detourSign = e.detourSign === 1 ? -1 : 1;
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
    this.move(g, -dx * away, -dz * away, DISARMED.run, dt);
    this.turnToward(g, yawTo(-dx, -dz), dt, 7);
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

  /** A wary man sees Thomas this frame: his suspicion climbs. True once he is sure. */
  private notices(g: Guard, dist: number, dt: number): boolean {
    const p = this.host.player;
    g.lastSeen.copy(p.position);
    if (dist < NOTICE.touch) return true;
    const was = g.notice;
    g.notice = Math.min(1, g.notice + dt / noticeTime(dist, p.crouching, this.host.litAt(p.position.x, p.position.z)) + NOTICE.fade * dt);
    if (was < NOTICE.look && g.notice >= NOTICE.look && g.lineCooldown <= 0) {
      this.host.bark(g, 'What was that?');
      g.lineCooldown = 6;
    }
    return g.notice >= 1;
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
    g.fireCooldown = Math.max(g.fireCooldown, 0.7 + Math.random() * 0.6);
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
      if (shoutReaches(from, viewerOf(o), this.host.boxes)) this.alert(o, false, told);
    }
  }

  /**
   * A man dropped: only the guards who saw it (in their view cone and range, with a clear line) know. They have seen
   * who did it, too. Everyone else finds out from the body, a shout, or not at all.
   */
  private witnesses(victim: Guard): void {
    const at = victim.enemy.position.clone().setY(1);
    const range = this.host.litAt(at.x, at.z) ? KILL_SIGHT.lit : KILL_SIGHT.dark;
    for (const o of this.guards) {
      if (o === victim || !o.alive) continue;
      if (!canSee(viewerOf(o), at, range, this.host.boxes)) continue;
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
      const at = tmpB.set(b.enemy.position.x, BODY_HEIGHT, b.enemy.position.z);
      const range = this.host.litAt(at.x, at.z) ? BODY_SIGHT.lit : BODY_SIGHT.dark;
      if (!canSee(me, at, range, this.host.boxes)) continue;
      g.noticed.add(b);
      g.investigating = b;
      g.lastSeen.copy(b.enemy.position);
      g.setState('search');
      this.host.bark(g, 'Huh?');
      return;
    }
  }

  private sees(g: Guard, dist: number, dx: number, dz: number): boolean {
    const p = this.host.player;
    const e = g.enemy;
    let range: number;
    if (this.lit()) {
      range = SIGHT_RANGE * (p.crouching ? CROUCH_FACTOR : 1);
      // In a fight they look harder.
      if (g.state === 'alert' || g.state === 'search') range = 45;
    } else if (this.host.indoors?.() !== true) {
      // The street at night (spec 0045): no flashlights, they see by what light there is, only not as far.
      range = (g.state === 'alert' || g.state === 'search' ? 45 : SIGHT_RANGE * (p.crouching ? CROUCH_FACTOR : 1)) * STREET_DARK;
    } else {
      // A dark room hides him (2026-12-18): a man right there, or what his flashlight falls on.
      range = DARK_SIGHT;
      if (g.torch) range = Math.max(range, torchReach(e.facing, dx, dz) * (p.crouching ? TORCH_CROUCH : 1));
    }
    // A policeman's flashlight outside reaches further than the dark lets him see (spec 0055).
    if (g.spec.torch && g.torch) range = Math.max(range, torchReach(e.facing, dx, dz) * (p.crouching ? TORCH_CROUCH : 1));
    if (p.hidden) return false; // shut in a locker, a crate, under a tarp (spec 0053)
    if (this.host.ignores?.(g)) return false;
    if (dist > range) return false;
    // Right behind him he feels a man standing there, but not one creeping up crouched (spec 0027).
    if (g.state !== 'alert' && g.state !== 'warn' && !inViewCone(e.facing, dx, dz) && (dist > 2 || p.crouching)) return false;
    return this.lineTo(g);
  }

  /**
   * A clear line from his eyes to Thomas's body, or failing that to his head (spec 0045): crouched behind a crate with
   * his hat showing over it, he is seen. Notes which on the guard (`headOnly`).
   */
  private lineTo(g: Guard): boolean {
    const e = g.enemy;
    const eye = tmpA.set(e.position.x, e.position.y + EYE_HEIGHT, e.position.z);
    g.headOnly = false;
    if (hasLineOfSight(eye, this.host.player.chest(tmpB), this.host.boxes)) return true;
    g.headOnly = hasLineOfSight(eye, this.headAt, this.host.boxes);
    return g.headOnly;
  }

  /**
   * Where he takes Thomas to be when something tells him Thomas is about (a shot, a bullet in him, a man dropping):
   * where Thomas stands if he has a clear line to him, else a guess that is worse the further off he is (HEARD).
   */
  private placeOf(g: Guard, out: THREE.Vector3): { at: THREE.Vector3; clear: boolean } {
    const p = this.host.player.position;
    out.copy(p);
    if (this.lineTo(g)) return { at: out, clear: true };
    const d = Math.hypot(p.x - g.enemy.position.x, p.z - g.enemy.position.z);
    const r = Math.min(HEARD.max, HEARD.base + d * HEARD.perMetre) * Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    out.x += Math.cos(a) * r;
    out.z += Math.sin(a) * r;
    return { at: out, clear: false };
  }

  /** Near a lamp that still works, or his own muzzle flash just lit him up. */
  private lit(): boolean {
    if (this.sinceFlash < 0.4) return true;
    const p = this.host.player.position;
    return this.host.litAt(p.x, p.z);
  }

  private fight(g: Guard, dt: number, sees: boolean, dist: number, dx: number, dz: number): void {
    const p = this.host.player;
    const e = g.enemy;
    if (sees) {
      g.unseen = 0;
      g.lastSeen.copy(p.position);
    } else {
      g.unseen += dt;
      if (g.unseen > GIVE_UP) {
        this.host.bark(g, "Where'd he go?");
        g.setState('search');
        return;
      }
    }
    // To Thomas while he sees him; else to where he last did, round the walls if the place has a way mapped.
    const goal = sees ? p.position : this.via(g, g.lastSeen.x, g.lastSeen.z);
    const tx = goal.x;
    const tz = goal.z;
    const nx = (tx - e.position.x) / (Math.hypot(tx - e.position.x, tz - e.position.z) || 1);
    const nz = (tz - e.position.z) / (Math.hypot(tx - e.position.x, tz - e.position.z) || 1);

    if (g.role === 'ambush') {
      g.engaged += dt;
      if (!g.lethal && ambushIntent(g.engaged, e.health / e.stats.health, this.sinceFlash) === 'kill') g.lethal = true;
      if (!g.lethal) return this.subdue(g, dt, sees, dist, dx, dz, nx, nz);
    }

    if (e.kind === 'grunt') {
      // The knife man: straight at him, and slash up close.
      if (dist > 1.4 || !sees) this.move(g, nx, nz, 5.2, dt);
      this.turnToward(g, yawTo(dx, dz), dt, 7);
      g.fireCooldown -= dt;
      if (sees && dist < 1.6 && g.fireCooldown <= 0 && Math.abs(p.position.y - e.position.y) < 1.5) {
        g.fireCooldown = 1.2;
        e.attack();
        this.host.damagePlayer(CONFIG.enemies.hurt.knife);
      }
      return;
    }

    // Gunmen keep their distance, side-step, and fire when they have a line.
    const pref = 11;
    let mx = nx;
    let mz = nz;
    g.pause -= dt;
    if (g.pause <= 0) {
      e.strafeSign = Math.random() < 0.5 ? 1 : -1;
      g.pause = 1.4 + Math.random() * 1.6;
    }
    if (sees && dist < pref - 3) {
      mx = -nx;
      mz = -nz;
    } else if (sees && dist < pref + 3) {
      mx = -nz * e.strafeSign;
      mz = nx * e.strafeSign;
    }
    this.move(g, mx, mz, sees ? 2 : 3.4, dt); // in sight he steps (gun up); out of it he runs to where he saw him
    this.turnToward(g, yawTo(sees ? dx : nx, sees ? dz : nz), dt, 7);

    g.fireCooldown -= dt;
    if (!sees || g.fireCooldown > 0 || dist > 38) return;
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
  private subdue(g: Guard, dt: number, sees: boolean, dist: number, dx: number, dz: number, nx: number, nz: number): void {
    const p = this.host.player;
    const e = g.enemy;
    if (dist > AMBUSH.sap.reach - 0.3 || !sees) this.move(g, nx, nz, AMBUSH.closeSpeed, dt);
    this.turnToward(g, yawTo(sees ? dx : nx, sees ? dz : nz), dt, 7);
    g.fireCooldown -= dt;
    if (!sees || g.fireCooldown > 0 || !p.alive) return;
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

  /** Walks toward (x, z); true once there. */
  private walkTo(g: Guard, x: number, z: number, speed: number, dt: number): boolean {
    const e = g.enemy;
    if (Math.hypot(x - e.position.x, z - e.position.z) < 0.5) return true;
    // Round the walls, where the place has a way mapped (spec 0053).
    const via = this.via(g, x, z);
    const dx = via.x - e.position.x;
    const dz = via.z - e.position.z;
    const d = Math.hypot(dx, dz) || 1;
    this.move(g, dx / d, dz / d, speed, dt);
    this.turnToward(g, yawTo(dx, dz), dt, 6);
    return false;
  }

  /** Where to step next to get to (x, z): the spot itself, or the next corner of the way round to it. */
  private via(g: Guard, x: number, z: number): { x: number; z: number } {
    const nav = this.nav;
    const e = g.enemy.position;
    if (!nav || !nav.inside(e.x, e.z) || !nav.inside(x, z)) return { x, z };
    if (!g.pathTo || Math.hypot(g.pathTo.x - x, g.pathTo.z - z) > 0.75 || g.stuckOnPath > 1.5) {
      g.path = nav.route({ x: e.x, z: e.z }, { x, z });
      g.pathTo = { x, z };
      g.stuckOnPath = 0;
    }
    while (g.path.length > 1 && Math.hypot(g.path[0].x - e.x, g.path[0].z - e.z) < 0.45) g.path.shift();
    return g.path[0] ?? { x, z };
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

  /** Steps along (mx, mz) at `speed`, sliding round cover (as the arena's enemies do). */
  private move(g: Guard, mx: number, mz: number, speed: number, dt: number): void {
    const e = g.enemy;
    if (e.detourTimer > 0) {
      e.detourTimer -= dt;
      const px = -mz * e.detourSign;
      const pz = mx * e.detourSign;
      mx = mx * 0.3 + px;
      mz = mz * 0.3 + pz;
      const l = Math.hypot(mx, mz) || 1;
      mx /= l;
      mz /= l;
    }
    const step = speed * dt;
    const before = { x: e.position.x, z: e.position.z };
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
    const moved = Math.hypot(pos.x - before.x, pos.z - before.z);
    if (step > 0 && moved < step * 0.35) {
      e.stuckTime += dt;
      if (e.stuckTime > 0.3) {
        e.detourTimer = 1.2;
        e.stuckTime = 0;
        if (Math.random() < 0.3) e.detourSign = e.detourSign === 1 ? -1 : 1;
      }
    } else {
      e.stuckTime = 0;
    }
  }

  private updateMarker(g: Guard): void {
    const m = g.marker;
    if (g.state === 'warn' || g.state === 'search' || (g.spec.wary && g.unaware && g.notice > 0.12)) {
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
