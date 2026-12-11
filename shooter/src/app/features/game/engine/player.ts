import * as THREE from 'three';
import { Aabb, damp, groundHeightAt, resolveAgainstWorld } from './collision';
import { CONFIG } from './config';
import { animateLegs, Humanoid } from './humanoid';
import { InputController } from './input';
import { buildThomas } from './thomas';

const P = CONFIG.player;

export class Player {
  readonly model: Humanoid;
  readonly position = new THREE.Vector3();
  health: number = P.maxHealth;
  moving = false;
  private velocityY = 0;
  private grounded = true;
  private facing = 0;
  private stride = 0;
  private sinceDamage = Infinity;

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

  reset(): void {
    this.position.set(0, 0, 0);
    this.health = P.maxHealth;
    this.velocityY = 0;
    this.grounded = true;
    this.facing = 0;
    this.sinceDamage = Infinity;
    this.syncModel();
  }

  /** @param yaw camera yaw; @param faceCamera rotate body to camera yaw even when idle (aiming/firing). */
  update(dt: number, input: InputController, yaw: number, faceCamera: boolean, boxes: readonly Aabb[]): void {
    let ix = 0;
    let iz = 0;
    if (input.isDown('KeyW')) iz -= 1;
    if (input.isDown('KeyS')) iz += 1;
    if (input.isDown('KeyA')) ix -= 1;
    if (input.isDown('KeyD')) ix += 1;
    const len = Math.hypot(ix, iz);
    this.moving = len > 0;

    if (this.moving) {
      ix /= len;
      iz /= len;
      const sprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
      const speed = P.walkSpeed * (sprint && iz < 0 ? P.sprintMultiplier : 1);
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      // Rotate local input (x right, z back) by yaw.
      this.position.x += (ix * cos + iz * sin) * speed * dt;
      this.position.z += (-ix * sin + iz * cos) * speed * dt;
      this.stride += speed * dt * 1.6;
    }

    if (input.consumeJump() && this.grounded) {
      this.velocityY = P.jumpSpeed;
      this.grounded = false;
    }
    this.velocityY -= CONFIG.gravity * dt;
    this.position.y += this.velocityY * dt;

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

    if (this.moving || faceCamera) {
      // Shortest-angle damp toward camera yaw.
      let diff = yaw - this.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.facing = damp(this.facing, this.facing + diff, 14, dt);
    }

    this.sinceDamage += dt;
    if (this.alive && this.sinceDamage > P.regenDelay && this.health < P.maxHealth) {
      this.health = Math.min(P.maxHealth, this.health + P.regenPerSecond * dt);
    }

    animateLegs(this.model, this.stride, this.moving && this.grounded ? 1 : 0);
    this.syncModel();
  }

  damage(amount: number): void {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    this.sinceDamage = 0;
  }

  /** Centre of the torso — enemy target point. */
  chest(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(this.position.x, this.position.y + 1.2, this.position.z);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.model.root);
    this.model.dispose();
  }

  private syncModel(): void {
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.facing;
  }
}
