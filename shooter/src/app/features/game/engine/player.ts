import * as THREE from 'three';
import { Aabb, damp, groundHeightAt, resolveAgainstWorld } from './collision';
import { CONFIG } from './config';
import { animateLegs, Humanoid, Motion, MotionState } from './humanoid';
import { InputController } from './input';
import { PLAYER_START, streetFloorY } from './map/layout';
import type { Character } from './physics';
import { Progression } from './progression';
import { buildThomas } from './thomas';

const P = CONFIG.player;

/** Seconds a scripted clip (a takedown) takes to slide him into place. */
const RISE_SLIDE = 0.25;

export class Player {
  readonly model: Humanoid;
  readonly position = new THREE.Vector3();
  health: number = P.maxHealth;
  /** His attributes and skills (spec 0013): speed, health, the jumps and the dive. */
  progress = new Progression();
  moving = false;
  crouching = false;
  /** Seconds since the dive started, or null when not diving. */
  diving: number | null = null;
  private readonly motion: Motion = { state: 'idle', speed: 0 };
  private readonly diveVel = new THREE.Vector2();
  /** Which shootdodge is playing (spec 0031). */
  private diveDir: 'dive' | 'dive_back' | 'dive_left' | 'dive_right' = 'dive';
  private velocityY = 0;
  private airTime = 0;
  private grounded = true;
  /** Double jump (spec 0013): one jump in mid-air per time off the ground. */
  private airJumps = 0;
  private facing = 0;
  /** -1 / +1 while sidestepping to his left / right (spec 0030), else 0. */
  private sidestep = 0;
  private sprinting = false;
  private stride = 0;
  private sinceDamage = Infinity;
  /** Rapier capsule once physics is ready (spec 0006); until then the box collision below is used. */
  private character: Character | null = null;
  /** On a ladder: W climbs, S goes down (off at the foot), jump lets go; `onTop` fires at the top. */
  private ladder: { x: number; z: number; facing: number; top: number; onTop: () => void } | null = null;
  /**
   * A clip played once with no input (getting up off the bed, spec 0037; a takedown, spec 0040): slid from `from` to
   * (x, z) and turned to `facing` first, he stands `wait` seconds, plays `state` for `seconds`, then is moved to `end`,
   * where the clip's travel left him. `t` counts up from 0.
   */
  private rise: {
    state: MotionState;
    from: { x: number; z: number; facing: number };
    x: number;
    y: number;
    z: number;
    facing: number;
    wait: number;
    seconds: number;
    end: { x: number; z: number };
    t: number;
    rate: number;
  } | null = null;

  constructor(scene: THREE.Scene) {
    this.model = buildThomas();
    scene.add(this.model.root);
  }

  get muzzle(): THREE.Object3D {
    return this.model.muzzle as THREE.Object3D;
  }

  get alive(): boolean {
    return this.health > 0;
  }

  get maxHealth(): number {
    return this.progress.maxHealth;
  }

  /** Hands movement to a physics capsule (or back to box collision with null). */
  setCharacter(character: Character | null): void {
    this.character = character;
    character?.teleport(this.position.x, this.position.y, this.position.z);
  }

  reset(): void {
    this.ladder = null;
    this.rise = null;
    const y0 = streetFloorY(PLAYER_START.x, PLAYER_START.z);
    this.position.set(PLAYER_START.x, y0, PLAYER_START.z);
    this.character?.teleport(PLAYER_START.x, y0, PLAYER_START.z);
    this.health = this.maxHealth;
    this.velocityY = 0;
    this.grounded = true;
    this.facing = 0;
    this.sinceDamage = Infinity;
    this.crouching = false;
    this.diving = null;
    this.syncModel();
  }

  /**
   * @param yaw camera yaw; @param faceCamera rotate body to camera yaw even when idle (aiming/firing);
   * @param aiming moving while aiming is a walk.
   */
  update(dt: number, input: InputController, yaw: number, faceCamera: boolean, boxes: readonly Aabb[], aiming = false): void {
    if (this.ladder) {
      this.updateClimb(dt, input);
      return;
    }
    if (this.rise) {
      this.updateRise(dt, input);
      return;
    }
    let ix = 0;
    let iz = 0;
    if (input.has('forward')) iz -= 1;
    if (input.has('back')) iz += 1;
    if (input.has('left')) ix -= 1;
    if (input.has('right')) ix += 1;
    const len = Math.hypot(ix, iz);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const wantDive = input.consumeDive();
    const wantCrouch = input.consumeCrouch();
    const wantJump = input.consumeJump();
    let speed = 0;
    const sx = this.position.x;
    const sy = this.position.y;
    const sz = this.position.z;

    if (this.diving !== null) {
      this.diving += dt;
      this.moving = false;
      if (this.grounded && this.velocityY <= 0) this.diveVel.multiplyScalar(Math.exp(-P.dive.slideDamp * dt)); // slide
      this.position.x += this.diveVel.x * dt;
      this.position.z += this.diveVel.y * dt;
      if (this.diving >= P.dive.duration) this.diving = null;
    } else if (wantDive && this.grounded && this.progress.has('dive')) {
      // Dive the way he is moving (straight ahead when standing still), still facing where he aims (spec 0031):
      // forward, back or sideways by the main direction, with its own clip.
      const lx = len > 0 ? ix / len : 0;
      const lz = len > 0 ? iz / len : -1;
      const dx = lx * cos + lz * sin;
      const dz = -lx * sin + lz * cos;
      const speed = P.dive.speed * this.progress.diveSpeedMult;
      this.diveVel.set(dx * speed, dz * speed);
      this.facing = yaw;
      this.diveDir = Math.abs(lx) > Math.abs(lz) ? (lx > 0 ? 'dive_right' : 'dive_left') : lz > 0 ? 'dive_back' : 'dive';
      this.velocityY = P.dive.jumpSpeed * this.progress.diveLiftMult;
      this.grounded = false;
      this.diving = 0;
      this.crouching = false;
      this.moving = false;
    } else {
      if (wantCrouch && this.grounded) this.crouching = !this.crouching;
      this.moving = len > 0;
      if (this.moving) {
        ix /= len;
        iz /= len;
        const sprint = input.has('sprint');
        // Mostly sideways (not a diagonal): a sidestep, with its own clips and pace (spec 0030).
        this.sidestep = Math.abs(ix) > Math.abs(iz) * 1.5 ? Math.sign(ix) : 0;
        // Sprint from a crouch, going forward: he stands up and runs (2026-12-18).
        if (sprint && this.crouching && iz < 0 && !aiming && !this.sidestep) this.crouching = false;
        // Sprinting forward is the only run: the run clip plays then and only then.
        this.sprinting = sprint && iz < 0 && !this.crouching && !aiming && !this.sidestep;
        speed = this.progress.moveMult * (this.crouching
          ? P.crouchSpeed
          : aiming && !sprint
            ? P.aimWalkSpeed
            : this.sidestep
              ? this.model.grip === 'none' ? P.freeStrafeSpeed : P.strafeSpeed
              : this.sprinting
                ? P.walkSpeed * P.sprintMultiplier
                : this.model.grip === 'long' ? P.longGunWalkSpeed : P.walkSpeed);
        // Rotate local input (x right, z back) by yaw.
        this.position.x += (ix * cos + iz * sin) * speed * dt;
        this.position.z += (-ix * sin + iz * cos) * speed * dt;
        this.stride += speed * dt * 1.6;
        if (iz > 0.5) speed = -speed; // backing up: the gait plays in reverse
      }
      if (wantJump && this.grounded) {
        if (this.crouching) {
          this.crouching = false; // jump from a crouch just stands up
        } else {
          this.velocityY = P.jumpSpeed * this.progress.jumpMult;
          this.grounded = false;
        }
      } else if (wantJump && !this.grounded && this.airJumps > 0 && this.progress.has('double_jump')) {
        // VESPER's air jump: a smaller one (200 against 270), once before he lands.
        this.airJumps = 0;
        this.velocityY = P.jumpSpeed * P.airJumpRatio * this.progress.jumpMult;
      }
    }

    this.velocityY -= CONFIG.gravity * (this.diving !== null && this.velocityY > -2 ? P.dive.gravityScale : 1) * dt;
    this.position.y += this.velocityY * dt;

    if (this.character) {
      // Rapier slides the capsule along walls, steps up kerbs and pushes loose props.
      const dy = this.position.y - sy;
      const res = this.character.move({ x: this.position.x - sx, y: dy, z: this.position.z - sz });
      this.grounded = res.grounded && this.velocityY <= 0;
      // Snap-to-ground leaves the capsule a little inside the floor on some frames (0.03 m on the street, 0.1 m in the
      // apartment), and the camera bobbed with it. Nothing he can stand on is below y 0: standing, he is on it.
      this.position.set(res.x, this.grounded ? Math.max(0, res.y) : res.y, res.z);
      if (this.grounded) this.velocityY = 0;
      else if (dy > 0 && res.y - sy < dy * 0.5) this.velocityY = 0; // head hit something
    } else {
      const flat = { x: this.position.x, z: this.position.z };
      resolveAgainstWorld(flat, P.bodyRadius, boxes, CONFIG.arenaHalfSize, this.position.y + 0.05, P.height);
      this.position.x = flat.x;
      this.position.z = flat.z;

      const ground = groundHeightAt(flat, P.bodyRadius, boxes, this.position.y);
      if (this.position.y <= ground) {
        this.position.y = ground;
        this.velocityY = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    }

    if (this.diving === null && (this.moving || faceCamera)) {
      // Shortest-angle damp toward camera yaw.
      let diff = yaw - this.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.facing = damp(this.facing, this.facing + diff, 14, dt);
    }

    this.airTime = this.grounded ? 0 : this.airTime + dt;
    if (this.grounded) this.airJumps = 1; // one in the air, after a jump or off a ledge
    this.sinceDamage += dt;
    if (this.alive && this.sinceDamage > P.regenDelay && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + P.regenPerSecond * dt);
    }

    if (this.model.animate) {
      this.motion.state = this.motionState();
      this.motion.speed = speed;
      this.model.animate(dt, this.motion);
    } else {
      animateLegs(this.model, this.stride, this.moving && this.grounded ? 1 : 0);
    }
    this.syncModel();
  }

  /** On the ground (not jumping or falling): footsteps and landings (spec 0012). */
  get onGround(): boolean {
    return this.grounded;
  }

  /** Holds him west of `maxX` (a way that is shut for now, spec 0011). */
  limitX(maxX: number): void {
    if (this.position.x <= maxX) return;
    this.position.x = maxX;
    this.character?.teleport(this.position.x, this.position.y, this.position.z);
    this.syncModel();
  }

  /** Holds him east of `minX` (a gate shut behind him, spec 0043). */
  holdEast(minX: number): void {
    if (this.position.x >= minX) return;
    this.position.x = minX;
    this.character?.teleport(this.position.x, this.position.y, this.position.z);
    this.syncModel();
  }

  /** Pushed aside, by a car he walked into (spec 0018). */
  shove(dx: number, dz: number): void {
    this.position.x += dx;
    this.position.z += dz;
    this.character?.teleport(this.position.x, this.position.y, this.position.z);
    this.syncModel();
  }

  get climbing(): boolean {
    return this.ladder !== null;
  }

  /**
   * Onto a ladder whose foot is at (x, z), facing it (`facing`, his yaw), from `fromY` (0 at the foot, `top` coming
   * down from above). He leaves it at the top (`onTop`), at the foot going down, or by letting go.
   */
  startClimb(x: number, z: number, facing: number, top: number, onTop: () => void, fromY = 0): void {
    this.ladder = { x, z, facing, top, onTop };
    this.position.set(x, fromY, z);
    this.facing = facing;
    this.velocityY = 0;
    this.diving = null;
    this.crouching = false;
    this.moving = false;
    this.character?.teleport(x, fromY, z);
    this.syncModel();
  }

  private updateClimb(dt: number, input: InputController): void {
    const l = this.ladder!;
    input.consumeDive();
    input.consumeCrouch();
    const v = input.has('forward') ? P.climbSpeed : input.has('back') ? -P.climbSpeed : 0;
    const y = Math.min(l.top, this.position.y + v * dt);
    this.position.set(l.x, Math.max(0, y), l.z);
    this.character?.teleport(l.x, this.position.y, l.z);
    this.facing = l.facing;
    this.motion.state = 'climb';
    this.motion.speed = v;
    this.model.animate?.(dt, this.motion);
    this.syncModel();
    if (input.consumeJump()) {
      this.ladder = null; // lets go: falls from where he is
      this.grounded = this.position.y <= 0.01;
    } else if (y >= l.top) {
      this.ladder = null;
      l.onTop();
    } else if (v < 0 && y <= 0) {
      this.ladder = null; // off at the foot
      this.grounded = true;
    }
  }

  /** Puts his trench coat on or takes it off (the rigged model's two bodies; spec 0037: he wakes without it). */
  setCoat(on: boolean): void {
    this.model.coat = on;
    this.model.setCoat?.(on);
  }

  /** Turns him to face `facing` (his yaw), where he stands: at the sink, say (spec 0037). */
  face(facing: number): void {
    this.facing = facing;
    this.syncModel();
  }

  get rising(): boolean {
    return this.rise !== null;
  }

  /**
   * Seated on a bed's edge at (x, z), facing `facing`, he gets up (spec 0037: the stand_up clip, `seconds` long, played
   * once; no input until it ends). The clip's root motion ends him `forward` metres ahead: he's moved there after it.
   */
  standUp(x: number, z: number, facing: number, seconds: number, forward: number): void {
    this.teleport(x, z);
    const end = { x: x - Math.sin(facing) * forward, z: z - Math.cos(facing) * forward };
    this.rise = { state: 'stand_up', from: { x, z, facing }, x, y: 0, z, facing, wait: 0, seconds, end, t: 0, rate: 1 };
    this.facing = facing;
    this.crouching = false;
    this.moving = false;
    this.syncModel();
  }

  /**
   * A takedown (spec 0040): from where he stands he's slid to (x, z) and turned to `facing`, waits `wait` seconds, then
   * plays `state` (`seconds` long, no input) and ends at `end`.
   */
  takedown(state: MotionState, x: number, z: number, facing: number, wait: number, seconds: number, end: { x: number; z: number }, rate = 1): void {
    this.ladder = null;
    this.diving = null;
    this.crouching = false;
    this.moving = false;
    this.velocityY = 0;
    const from = { x: this.position.x, z: this.position.z, facing: this.facing };
    this.rise = { state, from, x, y: streetFloorY(x, z), z, facing, wait, seconds, end, t: 0, rate };
  }

  private updateRise(dt: number, input: InputController): void {
    const r = this.rise!;
    input.consumeDive();
    input.consumeCrouch();
    input.consumeJump();
    r.t += dt;
    // Into place over the first moment (a takedown's line-up; the bed's edge is where he already is).
    const k = Math.min(1, r.t / RISE_SLIDE);
    const turn = Math.atan2(Math.sin(r.facing - r.from.facing), Math.cos(r.facing - r.from.facing));
    this.position.set(r.from.x + (r.x - r.from.x) * k, r.y, r.from.z + (r.z - r.from.z) * k);
    this.facing = r.from.facing + turn * k;
    const playing = r.t >= r.wait && r.t < r.wait + r.seconds;
    this.motion.state = playing ? r.state : 'idle';
    this.motion.speed = 0;
    this.motion.rate = r.rate;
    this.model.animate?.(dt, this.motion);
    this.motion.rate = undefined;
    if (r.t >= r.wait + r.seconds) {
      // Done: the root goes where the clip left him (the idle cross-fades in from there).
      this.rise = null;
      this.position.set(r.end.x, r.y, r.end.z);
    }
    this.character?.teleport(this.position.x, this.position.y, this.position.z);
    this.syncModel();
  }

  /** Moves him straight to a spot on the ground (through a door, spec 0015). */
  teleport(x: number, z: number): void {
    this.ladder = null;
    this.rise = null;
    const y = streetFloorY(x, z);
    this.position.set(x, y, z);
    this.velocityY = 0;
    this.diving = null;
    this.character?.teleport(x, y, z);
    this.syncModel();
  }

  heal(amount: number): void {
    if (this.alive) this.health = Math.min(this.maxHealth, this.health + amount);
  }

  damage(amount: number): void {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    this.sinceDamage = 0;
  }

  /** Running flat out (heard by guards close by: spec 0023). */
  get running(): boolean {
    return this.motion.state === 'run';
  }

  /** Centre of the torso — enemy target point (lower when crouched or diving). */
  chest(target = new THREE.Vector3()): THREE.Vector3 {
    const h = this.diving !== null ? 0.5 : this.crouching ? 0.85 : 1.2;
    return target.set(this.position.x, this.position.y + h, this.position.z);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.model.root);
    this.model.dispose();
  }

  private motionState(): Motion['state'] {
    if (this.diving !== null) return this.diveDir;
    // A real jump, or a fall that lasts (not every kerb step).
    if (!this.grounded && (this.velocityY > 0 || this.airTime > 0.15)) return 'jump';
    if (this.crouching) {
      if (!this.moving) return 'crouch';
      return this.sidestep ? (this.sidestep > 0 ? 'crouch_strafe_r' : 'crouch_strafe_l') : 'crouch_walk';
    }
    if (!this.moving) return 'idle';
    if (this.sidestep) return this.sidestep > 0 ? 'strafe_r' : 'strafe_l';
    return this.sprinting ? 'run' : 'walk';
  }

  private syncModel(): void {
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.facing;
  }
}
