import * as THREE from 'three';
import { Aabb } from './collision';
import { CONFIG } from './config';
import { animateLegs, buildHumanoid, Humanoid, Motion, MotionState } from './humanoid';
import type { Character, Physics } from './physics';
import type { Blow, Ragdoll } from './ragdoll';
import { attachThugModel, Prepared, RUN_FROM } from './thug-model';
import { EnemyKind } from './waves';

/** Primitive bodies tip over and fade; skeletal thugs play their death clip, lie still a moment, then fade. */
const DEATH_DURATION = 1.2;
const SKELETAL_DEATH_DURATION = 3.2;
const FADE_TIME = 0.6;
/** The fastest his body turns, radians a second (half a turn in about 0.45 s): `facing` can jump, he never does. */
const TURN_RATE = 7;
/**
 * Standing, he doesn't spin on the spot (2026-12-19): his head and chest turn to what he watches, up to `lead`; past
 * that, or held off to one side for `settle` seconds, his feet step him round at `rate` (rad/s), the sidestep clip
 * playing as he goes, and the twist unwinds as his body comes round. `ease` is how fast the twist follows (1/s).
 */
const STAND_TURN = { lead: 0.7, settle: 1.4, settleFrom: 0.3, done: 0.06, rate: 3.6, step: 0.9, maxTwist: 0.9, ease: 9 };
/** After reeling from a hit he can't be staggered again for this long (so a tommy gun can't hold him helpless). */
const REEL_REST = 1.1;
/** A gait is kept at least this long (s), and his measured velocity smoothed at this rate (1/s): no flicker between clips. */
const GAIT_HOLD = 0.22;
const VELOCITY_SMOOTH = 10;

/** A single enemy. Steering/AI is driven by `EnemyManager`; this holds state + visuals. */
export class Enemy {
  readonly model: Humanoid;
  readonly position = new THREE.Vector3();
  readonly stats: (typeof CONFIG.enemies)['grunt'] | (typeof CONFIG.enemies)['gunner'];
  health: number;
  attackCooldown: number;
  facing = 0;
  stride = 0;
  /** Detour direction (+1/-1) used when blocked, and how long to keep it. */
  detourSign: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  detourTimer = 0;
  stuckTime = 0;
  strafeSign: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  strafeTimer = 0;
  /** Seconds left reeling from a bullet: he neither steps where he meant to nor attacks. */
  stagger = 0;
  /** His gun was shot out of his hand (spec 0051): he can't shoot, and how long ago (s). */
  disarmed = false;
  disarmedFor = 0;
  /** Where that gun is now (the game moves it: flying, then `resting`); `taken` once he has picked it up again. */
  droppedGun: { object: THREE.Object3D; resting: boolean; taken: boolean } | null = null;
  /** The shove the bullet gave him (m/s, world x/z), dying away while he reels. */
  readonly push = { x: 0, z: 0 };
  private reelRest = 0;
  /** His velocity over the ground (m/s), smoothed, and the gait it makes: which way he moves against where he faces. */
  private readonly velocity = { x: 0, z: 0 };
  private readonly lastAt = new THREE.Vector3(NaN, 0, 0);
  private gait: MotionState = 'idle';
  private gaitFor = 99;
  /** Rapier capsule while alive (spec 0006); null without physics or once dead. */
  character: Character | null = null;
  private readonly floorProbe = (x: number, y: number, z: number): number | null => this.character?.floorUnder(x, y, z) ?? null;
  /** His body, limp, once he's shot or beaten dead with physics on (ragdoll.ts); else he plays his death clip. */
  ragdoll: Ragdoll | null = null;
  /** Story mode (spec 0011): the body stays where he fell, to be found and searched. */
  keepBody = false;
  private flashTimer = 0;
  /** The yaw his body shows, chasing `facing` at TURN_RATE; null until the first frame (so he spawns already facing). */
  private shown: number | null = null;
  /** Standing (STAND_TURN): stepping his feet round now; how long he has looked off to one side; the twist he shows. */
  private stepTurn = 0;
  private offFor = 0;
  private twist = 0;
  private deathTimer = 0;

  constructor(
    readonly kind: EnemyKind,
    scene: THREE.Scene,
    x: number,
    z: number,
    thug?: Prepared,
  ) {
    this.stats = CONFIG.enemies[kind];
    this.health = this.stats.health;
    this.attackCooldown = 0.5 + Math.random();
    this.model = buildHumanoid({
      color: this.stats.color,
      height: this.stats.height,
      visorColor: kind === 'gunner' ? 0xffd84a : 0xffb08a,
    });
    for (const m of this.model.hitMeshes) m.userData['enemy'] = this;
    if (thug) attachThugModel(this.model, thug);
    this.position.set(x, 0, z);
    this.model.root.position.copy(this.position);
    scene.add(this.model.root);
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** True once the death animation finished and the enemy can be removed. */
  get finished(): boolean {
    return !this.alive && !this.keepBody && this.deathTimer >= this.deathDuration;
  }

  private get deathDuration(): number {
    return this.model.animate ? SKELETAL_DEATH_DURATION : DEATH_DURATION;
  }

  /** Applies damage; returns true if this hit killed it. */
  hit(damage: number, blow?: { point: THREE.Vector3; dir: THREE.Vector3; force: number }): boolean {
    if (!this.alive) return false;
    this.health -= damage;
    this.flashTimer = 0.08;
    if (this.alive) this.model.flinch?.();
    // Still standing: the part that was hit is thrown by it.
    if (this.alive && blow) this.model.struck?.(blow.point, blow.dir, blow.force);
    return !this.alive;
  }

  /** The gun is shot out of his hand: gone from the model, and from him. */
  disarm(): void {
    this.disarmed = true;
    this.disarmedFor = 0;
    this.model.dropGun?.();
    this.model.setAiming?.(false);
  }

  /** He has picked his gun up off the ground: armed again. */
  rearm(): void {
    if (this.droppedGun) this.droppedGun.taken = true;
    this.droppedGun = null;
    this.disarmed = false;
    this.model.takeGun?.();
  }

  /**
   * A bullet that didn't kill him knocks him off his aim: `seconds` reeling, shoved along (dx, dz) at `speed` m/s.
   * Returns false if he has only just recovered from the last one.
   */
  reel(seconds: number, dx: number, dz: number, speed: number): boolean {
    if (!this.alive || this.reelRest > 0) return false;
    const l = Math.hypot(dx, dz) || 1;
    this.stagger = seconds;
    this.reelRest = seconds + REEL_REST;
    this.push.x = (dx / l) * speed;
    this.push.z = (dz / l) * speed;
    this.attackCooldown = Math.max(this.attackCooldown, seconds + 0.25);
    return true;
  }

  /** Plays the attack animation (punch or shot), if the model has one. */
  attack(): void {
    this.model.attack?.();
  }

  /** `speed` is this frame's ground speed in m/s (picks idle, walk or run for skeletal thugs). */
  updateVisuals(dt: number, speed: number): void {
    const flash = this.flashTimer > 0;
    this.reelRest -= dt;
    if (this.stagger > 0) {
      this.stagger -= dt;
      const keep = Math.exp(-6 * dt);
      this.push.x *= keep;
      this.push.z *= keep;
    }
    if (flash) this.flashTimer -= dt;
    for (const m of this.model.materials) {
      if (flash) m.emissive.setHex(0xffffff);
      m.emissiveIntensity = flash ? 0.9 : 0;
    }

    if (!this.alive) {
      this.deathTimer += dt;
      // Limp: the body is found where it comes to lie (the figure's root stays where he died).
      if (this.ragdoll) {
        const y = this.position.y;
        this.ragdoll.place(this.position).y = y;
        if (!this.ragdoll.falling) this.ragdoll = null;
      }
      const dur = this.deathDuration;
      if (this.model.animate) this.model.animate(dt, { state: 'death', speed: 0 });
      else {
        const t = Math.min(1, this.deathTimer / 0.4);
        this.model.root.rotation.x = -t * (Math.PI / 2);
        animateLegs(this.model, 0, 0);
      }
      if (this.keepBody) return;
      const fade = THREE.MathUtils.clamp(1 - (this.deathTimer - (dur - FADE_TIME)) / FADE_TIME, 0, 1);
      for (const m of this.model.materials) {
        if (fade < 1 && !m.transparent) {
          m.transparent = true;
          m.needsUpdate = true;
        }
        m.opacity = fade;
      }
      return;
    }
    this.model.floorAt = this.character ? this.floorProbe : undefined;
    if (this.model.animate) this.model.animate(dt, this.motion(dt));
    else animateLegs(this.model, this.stride, speed > 0.15 ? 1 : 0);
    this.model.root.position.copy(this.position);
    if (this.shown === null) this.shown = this.facing;
    else this.turnBody(dt);
    this.model.root.rotation.y = this.shown;
  }

  /**
   * Dead to a takedown (spec 0040): turned to `facing` where he stands, he plays `clip` after `wait` seconds; his body
   * ends at (bodyX, bodyZ) (the clip carries him there), which is where he'll be found.
   */
  fallTo(clip: string, facing: number, wait: number, bodyX: number, bodyZ: number, rate = 1): void {
    this.facing = facing;
    this.shown = facing;
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = facing;
    this.model.fall?.(clip, wait, rate);
    if (this.model.fall) this.position.set(bodyX, this.position.y, bodyZ);
  }

  /**
   * His body coming round to `facing` (2026-12-19). Moving, it chases at TURN_RATE as it always did. Standing, his feet
   * stay put and his head and chest do the looking (STAND_TURN), until it is too far or too long, and then he steps round.
   */
  private turnBody(dt: number): void {
    const S = STAND_TURN;
    const shown = this.shown ?? this.facing;
    const diff = Math.atan2(Math.sin(this.facing - shown), Math.cos(this.facing - shown));
    const standing = this.gait === 'idle' && this.stagger <= 0 && !!this.model.animate;
    let want = 0;
    if (!standing) {
      this.stepTurn = 0;
      this.offFor = 0;
      this.shown = shown + THREE.MathUtils.clamp(diff, -TURN_RATE * dt, TURN_RATE * dt);
    } else {
      this.offFor = Math.abs(diff) > S.settleFrom ? this.offFor + dt : 0;
      if (!this.stepTurn && (Math.abs(diff) > S.lead || this.offFor > S.settle)) this.stepTurn = Math.sign(diff);
      if (this.stepTurn) {
        this.shown = shown + THREE.MathUtils.clamp(diff, -S.rate * dt, S.rate * dt);
        if (Math.abs(diff) < S.done) {
          this.stepTurn = 0;
          this.offFor = 0;
        }
      }
      want = THREE.MathUtils.clamp(Math.atan2(Math.sin(this.facing - this.shown!), Math.cos(this.facing - this.shown!)), -S.maxTwist, S.maxTwist);
    }
    this.twist += (want - this.twist) * (1 - Math.exp(-S.ease * dt));
  }

  /**
   * What his legs should be doing (2026-12-19): from how he actually moved since last frame, against where his body
   * faces. Sideways is a sidestep, backwards a back step, forwards a walk or a run. The velocity is smoothed and a gait
   * held a moment, so a stumble against a crate or a change of mind doesn't flicker him between clips.
   */
  private motion(dt: number): Motion {
    const p = this.position;
    if (dt > 0 && !Number.isNaN(this.lastAt.x)) {
      let vx = (p.x - this.lastAt.x) / dt;
      let vz = (p.z - this.lastAt.z) / dt;
      const raw = Math.hypot(vx, vz);
      if (raw > 9) vx = vz = 0; // put somewhere else, not a step
      const k = 1 - Math.exp(-VELOCITY_SMOOTH * dt);
      this.velocity.x += (vx - this.velocity.x) * k;
      this.velocity.z += (vz - this.velocity.z) * k;
    }
    this.lastAt.copy(p);
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const yaw = this.shown ?? this.facing;
    const ahead = -Math.sin(yaw) * this.velocity.x - Math.cos(yaw) * this.velocity.z;
    const right = Math.cos(yaw) * this.velocity.x - Math.sin(yaw) * this.velocity.z;
    // Thresholds lean toward the gait he is in (hysteresis).
    let want: MotionState;
    if (speed < (this.gait === 'idle' ? 0.35 : 0.2)) want = 'idle';
    else if (Math.abs(right) > Math.abs(ahead) * (this.gait === 'strafe_l' || this.gait === 'strafe_r' ? 0.8 : 1.3)) want = right > 0 ? 'strafe_r' : 'strafe_l';
    else if (ahead < 0) want = 'walk_back';
    else want = speed > (this.gait === 'run' ? RUN_FROM - 0.3 : RUN_FROM + 0.2) ? 'run' : 'walk';
    this.gaitFor += dt;
    if (want !== this.gait && this.gaitFor >= GAIT_HOLD) {
      this.gait = want;
      this.gaitFor = 0;
    }
    // Stepping round on the spot (turnBody): a sidestep the way he turns, though he goes nowhere.
    if (this.gait === 'idle' && this.stepTurn) return { state: 'idle', speed: 0, twist: this.twist, turn: this.stepTurn };
    return { state: this.gait, speed, move: { ahead, right }, twist: this.twist };
  }

  /**
   * Dead on his feet: his capsule goes and, with physics, his body falls limp from the pose it is in, thrown by `blow`.
   * Without physics (or on a figure with no skeleton we know) he plays his death clip as before.
   */
  drop(physics: Physics | null, blow?: Blow): void {
    this.releaseCharacter();
    const figure = this.model.figure;
    if (!physics || !figure || !this.model.goLimp || this.ragdoll) return;
    const doll = physics.ragdoll(figure, this.velocity, blow);
    if (!doll) return;
    this.model.goLimp();
    this.ragdoll = doll;
  }

  /**
   * A body that lies still (its capsules gone) or fell by its death clip, made limp again so it can be dragged
   * (body-drag.ts). False when it can't be (no physics, a skeleton we don't know).
   */
  limpAgain(physics: Physics | null): boolean {
    if (this.alive || !physics) return false;
    if (this.ragdoll?.falling) return true;
    this.ragdoll = null;
    const figure = this.model.figure;
    if (!figure || !this.model.goLimp) return false;
    const doll = physics.ragdoll(figure, { x: 0, z: 0 }, undefined, false); // a dead weight: no strength left in him
    if (!doll) return false;
    this.model.goLimp();
    this.ragdoll = doll;
    return true;
  }

  /** Removes the capsule so the body no longer blocks anyone. */
  releaseCharacter(): void {
    this.character?.dispose();
    this.character = null;
  }

  dispose(scene: THREE.Scene): void {
    this.releaseCharacter();
    this.ragdoll?.dispose();
    this.ragdoll = null;
    scene.remove(this.model.root);
    this.model.dispose();
  }
}

/**
 * Whether the segment from `from` to `to` passes through any box (the ends themselves, 5 cm each, don't count).
 * An exact slab test: a thin partition can't slip between samples.
 */
export function segmentBlocked(from: THREE.Vector3, to: THREE.Vector3, boxes: readonly Aabb[]): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return false;
  const e = Math.min(0.05 / len, 0.25);
  for (const b of boxes) {
    slabT0 = e;
    slabT1 = 1 - e;
    if (slab(from.x, dx, b.minX, b.maxX) && slab(from.z, dz, b.minZ, b.maxZ) && slab(from.y, dy, b.minY, b.maxY)) return true;
  }
  return false;
}

let slabT0 = 0;
let slabT1 = 1;
/** Narrows [slabT0, slabT1] to where the segment is between lo and hi on one axis; false once it's empty. */
function slab(o: number, d: number, lo: number, hi: number): boolean {
  if (Math.abs(d) < 1e-9) return o > lo && o < hi;
  let a = (lo - o) / d;
  let c = (hi - o) / d;
  if (a > c) [a, c] = [c, a];
  if (a > slabT0) slabT0 = a;
  if (c < slabT1) slabT1 = c;
  return slabT0 < slabT1;
}

/** Checks for an unobstructed straight line between two points. */
export function hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3, boxes: readonly Aabb[]): boolean {
  return !segmentBlocked(from, to, boxes);
}
