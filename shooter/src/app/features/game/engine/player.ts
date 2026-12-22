import * as THREE from 'three';
import { Aabb, damp, groundHeightAt, resolveAgainstWorld } from './collision';
import { CONFIG } from './config';
import { animateLegs, Humanoid, Motion, MotionState } from './humanoid';
import { InputController } from './input';
import { PLAYER_START, streetFloorY } from './map/layout';
import type { Character } from './physics';
import { Progression } from './progression';
import { buildThomas } from './thomas';

/** A drop higher than this (m) is heard when he lands (a kerb or a step isn't). */
const LANDS_FROM = 0.6;

/** How fast he goes with a body in tow (m/s). */
const DRAG_SPEED = 1.15;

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
  /** A needle or a dressing in his hands (spec 0046): he can walk, not run or dive. */
  tending = false;
  private headBone: THREE.Object3D | null | undefined;
  /** Seconds since the dive started, or null when not diving. */
  diving: number | null = null;
  /** Detective mode is on (the engine sets it): he walks slowly. */
  looking = false;
  /** Dragging a body (body-drag.ts; the user, 2026-12-20): slow, no run, no jump or dive. */
  dragging = false;
  /**
   * Where the collar he drags by is (world; the game sets it while `dragging`). He faces it, bent over with both hands on
   * it, and backs away with it: "he should have an animation/position for that" (the user, 2026-12-20).
   */
  readonly dragAt = new THREE.Vector3();
  /** Shut in a locker, a crate, under a tarp (spec 0053): out of sight, and he does not move. */
  hidden = false;
  /**
   * The dive (remade 2026-12-19): in the air, then flat on the ground for as long as he aims or shoots, then up. His body
   * goes where he jumped; his chest, arms and gun follow the crosshair all the way (thomas-model.ts).
   */
  divePhase: 'wind' | 'air' | 'prone' | 'up' = 'air';
  private windFor = 0;
  /** Where he aims (the camera's forward), set by the game before update. */
  readonly aimDir = new THREE.Vector3(0, 0, -1);
  private diveClip = 0;
  private diveFlight = 0.7;
  private proneFor = 0;
  /** Getting up: the clip (getup*, one per dive; none on a model without them), how far into it, how far it has carried him. */
  private upClip: string | null = null;
  /** A gun in his hands (set by the game): only then does he stay down after a dive to aim and shoot. */
  armed = true;
  private upFor = 0;
  /** Down again from a get-up to shoot: the gun waits this long (s) for his aim to come back. */
  private settleFor = 0;
  /** The highest he has been since he left the ground (a fall is measured from it), and the last fall's drop (m). */
  private fallFrom = 0;
  private dropped = 0;
  private readonly upAt = new THREE.Vector2();
  private readonly upNow = new THREE.Vector2();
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
  private ladder: { x: number; z: number; facing: number; top: number; onTop: () => void; base: number; onBase?: () => void } | null = null;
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
    this.setHidden(false);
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
    this.fallFrom = y0;
    this.dropped = 0;
    this.syncModel();
  }

  /**
   * @param yaw camera yaw; @param faceCamera rotate body to camera yaw even when idle (aiming/firing);
   * @param aiming moving while aiming is a walk.
   */
  /** In, or out of, a hiding place. */
  setHidden(on: boolean): void {
    this.hidden = on;
    this.model.root.visible = !on;
  }

  update(dt: number, input: InputController, yaw: number, faceCamera: boolean, boxes: readonly Aabb[], aiming = false): void {
    this.settleFor = Math.max(0, this.settleFor - dt);
    if (this.hidden) {
      this.fallFrom = this.position.y;
      input.consumeDive();
      input.consumeJump();
      input.consumeCrouch();
      return;
    }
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
    const wantDive = input.consumeDive() && !this.tending && !this.dragging;
    const wantCrouch = input.consumeCrouch();
    const wantJump = input.consumeJump() && !this.dragging;
    let speed = 0;
    const sx = this.position.x;
    const sy = this.position.y;
    const sz = this.position.z;

    if (this.diving !== null) {
      this.diving += dt;
      this.moving = false;
      const D = P.dive;
      const C = D.clip;
      if (this.divePhase === 'wind') {
        // Down first, to spring from (the user's call, 2026-12-19): a quick crouch, then off the ground.
        this.windFor += dt;
        this.diving = 0;
        this.diveClip = 0;
        if (this.windFor >= D.windUp) {
          this.velocityY = D.jumpSpeed * this.progress.diveLiftMult;
          this.diveFlight = (2 * this.velocityY) / (CONFIG.gravity * D.gravityScale) - C.launch;
          this.divePhase = 'air';
          this.grounded = false;
        }
      } else if (this.divePhase === 'air') {
        // The clip's flight is stretched over the real one, and held at its end if the fall goes on (off a ledge).
        const t = this.diving;
        this.diveClip = t < C.launch ? t : C.launch + (C.land - C.launch) * Math.min(1, (t - C.launch) / this.diveFlight);
        if (this.grounded && this.velocityY <= 0 && t > 0.2) {
          this.divePhase = 'prone';
          this.proneFor = 0;
        }
      } else if (this.divePhase === 'prone') {
        this.proneFor += dt;
        this.diveVel.multiplyScalar(Math.exp(-D.slideDamp * dt)); // slide
        this.diveClip = Math.min(C.prone, Math.max(this.diveClip, C.land) + dt);
        // Lying there he keeps his aim: his body comes round only when it is too far behind him.
        const off = Math.atan2(Math.sin(yaw - this.facing), Math.cos(yaw - this.facing));
        if (Math.abs(off) > D.proneTwist) this.facing += Math.sign(off) * Math.min(Math.abs(off) - D.proneTwist, D.proneTurn * dt);
        // Up when he stops aiming and shooting (or jumps); never before he has hit the ground properly.
        if (this.proneFor >= D.proneMin && (!faceCamera || !this.armed || wantJump)) {
          this.divePhase = 'up';
          const clip = 'getup' + this.diveDir.slice(4);
          this.upClip = this.model.clipSeconds?.(clip) ? clip : null;
          this.upFor = 0;
          this.upAt.set(0, 0);
        }
      } else if (this.upClip) {
        // His own get-up for this dive. The clip stays over the root: he is moved as it travels, so his feet stay put.
        this.diveVel.set(0, 0);
        const length = this.model.clipSeconds?.(this.upClip) ?? 0;
        const shooting = faceCamera && this.armed && !wantJump;
        if (shooting && this.upFor < length * D.dropBackUntil) this.dropBack();
        else {
          this.upFor = Math.min(length, this.upFor + dt * D.getUpRate * (shooting ? D.hurryRate : 1));
          if (this.model.rootMotion?.(this.upClip, this.upFor, this.upNow)) {
            const dr = this.upNow.x - this.upAt.x;
            const da = this.upNow.y - this.upAt.y;
            this.position.x += dr * Math.cos(this.facing) - da * Math.sin(this.facing);
            this.position.z += -dr * Math.sin(this.facing) - da * Math.cos(this.facing);
            this.upAt.copy(this.upNow);
          }
          this.diveClip = this.upFor;
          if (this.upFor >= length - 0.12) this.diving = null; // the last of it blends into standing
        }
      } else {
        this.diveVel.set(0, 0);
        const shooting = faceCamera && this.armed && !wantJump;
        if (shooting && this.diveClip < C.up + (C.end - C.up) * D.dropBackUntil) this.dropBack();
        else {
          this.diveClip = Math.max(this.diveClip, C.up) + dt * D.upRate * (shooting ? D.hurryRate : 1);
          if (this.diveClip >= C.end) this.diving = null;
        }
      }
      const pace = this.divePhase === 'wind' ? D.windUpSpeed : 1;
      this.position.x += this.diveVel.x * dt * pace;
      this.position.z += this.diveVel.y * dt * pace;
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
      this.divePhase = 'wind';
      this.windFor = 0;
      this.diveClip = 0;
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
        this.sprinting = sprint && iz < 0 && !this.crouching && !aiming && !this.sidestep && !this.tending && !this.dragging;
        speed = this.progress.moveMult * (this.crouching
          ? P.crouchSpeed
          : aiming && !sprint
            ? P.aimWalkSpeed
            : this.sidestep
              ? this.model.grip === 'none' ? P.freeStrafeSpeed : P.strafeSpeed
              : this.sprinting
                ? P.walkSpeed * P.sprintMultiplier
                : this.model.grip === 'long' ? P.longGunWalkSpeed : P.walkSpeed);
        // Looking (detective mode, spec 0052): no faster than a careful walk.
        if (this.looking) speed = Math.min(speed, P.aimWalkSpeed * this.progress.moveMult);
        // A dead man is heavy: a slow pull, whichever way he goes.
        if (this.dragging) speed = Math.min(speed, DRAG_SPEED);
        // Rotate local input (x right, z back) by yaw.
        const mx = ix * cos + iz * sin;
        const mz = -ix * sin + iz * cos;
        this.position.x += mx * speed * dt;
        this.position.z += mz * speed * dt;
        this.stride += speed * dt * 1.6;
        if (this.dragging) {
          // Facing the body, he backs away with it (or steps up to it): the gait by which way he goes against his facing.
          if (-Math.sin(this.facing) * mx - Math.cos(this.facing) * mz < 0) speed = -speed;
        } else if (iz > 0.5) speed = -speed; // backing up: the gait plays in reverse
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
    this.trackFall();

    if (this.dragging && this.diving === null) {
      // Turned to the body he holds, whichever way the camera looks.
      const bx = this.dragAt.x - this.position.x;
      const bz = this.dragAt.z - this.position.z;
      if (bx * bx + bz * bz > 0.01) {
        const want = Math.atan2(-bx, -bz);
        const diff = Math.atan2(Math.sin(want - this.facing), Math.cos(want - this.facing));
        this.facing = damp(this.facing, this.facing + diff, 6, dt);
      }
    } else if (this.diving === null && (this.moving || faceCamera)) {
      // Shortest-angle damp toward camera yaw.
      let diff = yaw - this.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.facing = damp(this.facing, this.facing + diff, 14, dt);
    }

    this.airTime = this.grounded ? 0 : this.airTime + dt;
    if (this.grounded) this.airJumps = 1; // one in the air, after a jump or off a ledge
    this.sinceDamage += dt; // no healing by itself (spec 0046): a syringe or a medkit, or nothing

    if (this.model.animate) {
      this.motion.state = this.motionState();
      this.motion.speed = speed;
      const winding = this.diving !== null && this.divePhase === 'wind';
      this.motion.fade = winding ? 0.32 : undefined; // slower than the wind-up lasts: a half squat, not down on his heels
      this.motion.clipTime = this.diving !== null && !winding ? this.diveClip : undefined;
      this.motion.gunUp = faceCamera;
      this.motion.aim = this.diving !== null && !winding && this.divePhase !== 'up' ? this.aimDir : undefined;
      this.motion.drag = this.dragging && this.diving === null ? this.dragAt : undefined;
      this.model.animate(dt, this.motion);
    } else {
      animateLegs(this.model, this.stride, this.moving && this.grounded ? 1 : 0);
    }
    this.syncModel();
  }

  /**
   * The camera's yaw, held to as far round from his body's facing as he can aim right now. In a forward or sideways dive
   * he can't shoot behind himself (his chest would have to turn right round); diving backwards he can, over his head.
   */
  clampAim(yaw: number): number {
    if (this.diving === null || this.divePhase !== 'air' || this.diveDir === 'dive_back') return yaw;
    const off = Math.atan2(Math.sin(yaw - this.facing), Math.cos(yaw - this.facing));
    return Math.abs(off) > P.dive.airReach ? this.facing + Math.sign(off) * P.dive.airReach : yaw;
  }

  /** Back down flat from getting up, to shoot (config dive.dropBackUntil): his aim settles before the gun goes off. */
  private dropBack(): void {
    this.divePhase = 'prone';
    this.proneFor = P.dive.proneMin;
    this.diveClip = P.dive.clip.prone;
    this.upClip = null;
    this.settleFor = P.dive.settle;
  }

  /** His hands are his gun's (the game holds the trigger while not): not on the floor getting up, nor settling back down. */
  get handsOnGun(): boolean {
    return this.settleFor <= 0 && !(this.diving !== null && this.divePhase === 'up');
  }

  private trackFall(): void {
    if (!this.grounded) {
      this.fallFrom = Math.max(this.fallFrom, this.position.y);
      return;
    }
    const drop = this.fallFrom - this.position.y;
    if (drop > 0) this.dropped = Math.max(this.dropped, drop);
    if (drop > LANDS_FROM) this.landed = this.airJumps === 0 ? 'hard' : 'soft'; // (his air jump is given back after this)
    this.fallFrom = this.position.y;
  }

  private landed: 'soft' | 'hard' | null = null;
  /** He came down with a thump since last asked (spec 0057): 'hard' from a double jump. */
  consumeLanding(): 'soft' | 'hard' | null {
    const l = this.landed;
    this.landed = null;
    return l;
  }

  /** How far past the highest he can jump (both jumps, as he is now) his last fall took him (m; 0 for none), once. */
  consumeFall(): number {
    const v = P.jumpSpeed * this.progress.jumpMult;
    const safe = (v * v * (1 + P.airJumpRatio * P.airJumpRatio)) / (2 * CONFIG.gravity) + P.fall.margin;
    const over = this.dropped - safe;
    this.dropped = 0;
    return Math.max(0, over);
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

  /** Kept west of `maxX` (a gate that is shut in front of him). */
  holdWest(maxX: number): void {
    if (this.position.x <= maxX) return;
    this.position.x = maxX;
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
  startClimb(x: number, z: number, facing: number, top: number, onTop: () => void, fromY = 0, base = 0, onBase?: () => void): void {
    this.ladder = { x, z, facing, top, onTop, base, onBase };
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
    this.position.set(l.x, Math.max(l.base, y), l.z);
    this.fallFrom = this.position.y; // a fall off it is measured from where he lets go
    this.character?.teleport(l.x, this.position.y, l.z);
    this.facing = l.facing;
    this.motion.state = 'climb';
    this.motion.speed = v;
    this.model.animate?.(dt, this.motion);
    this.syncModel();
    if (input.consumeJump()) {
      this.ladder = null; // lets go: falls from where he is
      this.grounded = this.position.y <= l.base + 0.01;
    } else if (y >= l.top) {
      this.ladder = null;
      l.onTop();
    } else if (v < 0 && y <= l.base) {
      this.ladder = null; // off at the foot
      this.grounded = true;
      l.onBase?.();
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

  /** In a takedown (not just getting up). */
  get takingDown(): boolean {
    return !!this.rise?.state.startsWith('takedown');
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
    // On the street, its floor where he lands (a kerb between); up on a roof (Whitlock) the roof he stands on, not the
    // street far below (the user, 2026-12-21: a roof takedown dropped him through the building).
    const street = streetFloorY(x, z);
    const y = Math.abs(this.position.y - street) < 0.5 ? street : this.position.y;
    this.rise = { state, from, x, y, z, facing, wait, seconds, end, t: 0, rate };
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
    this.fallFrom = this.position.y;
    this.syncModel();
  }

  /** Moves him straight to a spot on the ground (through a door, spec 0015). */
  teleport(x: number, z: number, atY?: number): void {
    this.ladder = null;
    this.rise = null;
    const y = atY ?? streetFloorY(x, z);
    this.position.set(x, y, z);
    this.velocityY = 0;
    this.diving = null;
    this.fallFrom = y;
    this.dropped = 0;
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

  /** His hips (spec 0057 P5): the last of him to clear a low wall. */
  hips(target = new THREE.Vector3()): THREE.Vector3 {
    const h = this.diving !== null ? 0.3 : this.crouching ? 0.4 : 0.55;
    return target.set(this.position.x, this.position.y + h, this.position.z);
  }

  /**
   * Where his head is (spec 0045): the skeleton's head bone when the model has one (so a crouch, a dive or a lean is
   * whatever the animation makes it), else a height for his stance. What sticks out over a crate.
   */
  head(target = new THREE.Vector3()): THREE.Vector3 {
    if (this.headBone === undefined) {
      this.headBone = null;
      this.model.root.traverse((o) => {
        if (!this.headBone && (o as THREE.Bone).isBone && /head$/i.test(o.name)) this.headBone = o;
      });
    }
    if (this.headBone) {
      this.headBone.getWorldPosition(target);
      target.y += 0.12; // the bone sits at the base of the skull
      // A pose not yet drawn (the first frame) can leave the bone at the origin: fall back to the stance.
      if (Math.abs(target.x - this.position.x) < 1.5 && Math.abs(target.z - this.position.z) < 1.5) return target;
    }
    const h = this.diving !== null ? 0.55 : this.crouching ? 1.1 : 1.65;
    return target.set(this.position.x, this.position.y + h, this.position.z);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.model.root);
    this.model.dispose();
  }

  private motionState(): Motion['state'] {
    if (this.diving !== null && this.divePhase === 'wind') return 'crouch';
    if (this.diving !== null) return this.divePhase === 'up' && this.upClip ? (this.upClip as Motion['state']) : this.diveDir;
    // A real jump, or a fall that lasts (not every kerb step).
    if (!this.grounded && (this.velocityY > 0 || this.airTime > 0.15)) return 'jump';
    // Bent low over a body he drags: the crouch, walked forwards or back (thomas-model.ts bends him to its collar).
    if (this.dragging) return this.moving ? 'crouch_walk' : 'crouch';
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
