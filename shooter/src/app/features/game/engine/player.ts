import * as THREE from 'three';
import { Aabb, damp, groundHeightAt, resolveAgainstWorld } from './collision';
import { CONFIG } from './config';
import { animateLegs, Humanoid, Motion } from './humanoid';
import { InputController } from './input';
import { PLAYER_START } from './map/layout';
import type { Character } from './physics';
import { Progression } from './progression';
import { buildThomas } from './thomas';

const P = CONFIG.player;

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
  private velocityY = 0;
  private airTime = 0;
  private grounded = true;
  /** Double jump (spec 0013): one jump in mid-air per time off the ground. */
  private airJumps = 0;
  private facing = 0;
  private stride = 0;
  private sinceDamage = Infinity;
  /** Rapier capsule once physics is ready (spec 0006); until then the box collision below is used. */
  private character: Character | null = null;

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
    this.position.set(PLAYER_START.x, 0, PLAYER_START.z);
    this.character?.teleport(PLAYER_START.x, 0, PLAYER_START.z);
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
      // Dive the way he is moving (straight ahead when standing still), and face that way.
      const lx = len > 0 ? ix / len : 0;
      const lz = len > 0 ? iz / len : -1;
      const dx = lx * cos + lz * sin;
      const dz = -lx * sin + lz * cos;
      const speed = P.dive.speed * this.progress.diveSpeedMult;
      this.diveVel.set(dx * speed, dz * speed);
      this.facing = Math.atan2(-dx, -dz);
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
        speed = this.progress.moveMult * (this.crouching
          ? P.crouchSpeed
          : aiming && !sprint
            ? P.aimWalkSpeed
            : P.walkSpeed * (sprint && iz < 0 ? P.sprintMultiplier : 1));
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
      this.position.set(res.x, res.y, res.z);
      this.grounded = res.grounded && this.velocityY <= 0;
      if (this.grounded) this.velocityY = 0;
      else if (dy > 0 && res.y - sy < dy * 0.5) this.velocityY = 0; // head hit something
    } else {
      const flat = { x: this.position.x, z: this.position.z };
      resolveAgainstWorld(flat, P.radius, boxes, CONFIG.arenaHalfSize, this.position.y + 0.05, P.height);
      this.position.x = flat.x;
      this.position.z = flat.z;

      const ground = groundHeightAt(flat, P.radius, boxes, this.position.y);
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
      this.motion.state = this.motionState(speed);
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

  /** Pushed aside, by a car he walked into (spec 0018). */
  shove(dx: number, dz: number): void {
    this.position.x += dx;
    this.position.z += dz;
    this.character?.teleport(this.position.x, this.position.y, this.position.z);
    this.syncModel();
  }

  /** Moves him straight to a spot on the ground (through a door, spec 0015). */
  teleport(x: number, z: number): void {
    this.position.set(x, 0, z);
    this.velocityY = 0;
    this.diving = null;
    this.character?.teleport(x, 0, z);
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

  private motionState(speed: number): Motion['state'] {
    if (this.diving !== null) return 'dive';
    // A real jump, or a fall that lasts (not every kerb step).
    if (!this.grounded && (this.velocityY > 0 || this.airTime > 0.15)) return 'jump';
    if (this.crouching) return this.moving ? 'crouch_walk' : 'crouch';
    if (!this.moving) return 'idle';
    return Math.abs(speed) > 4 ? 'run' : 'walk';
  }

  private syncModel(): void {
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.facing;
  }
}
