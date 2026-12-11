import * as THREE from 'three';
import { Aabb } from './collision';
import { CONFIG } from './config';
import { animateLegs, buildHumanoid, Humanoid } from './humanoid';
import { EnemyKind } from './waves';

const DEATH_DURATION = 1.2;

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
  private flashTimer = 0;
  private deathTimer = 0;

  constructor(
    readonly kind: EnemyKind,
    scene: THREE.Scene,
    x: number,
    z: number,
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
    this.position.set(x, 0, z);
    this.model.root.position.copy(this.position);
    scene.add(this.model.root);
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** True once the death animation finished and the enemy can be removed. */
  get finished(): boolean {
    return !this.alive && this.deathTimer >= DEATH_DURATION;
  }

  /** Applies damage; returns true if this hit killed it. */
  hit(damage: number): boolean {
    if (!this.alive) return false;
    this.health -= damage;
    this.flashTimer = 0.08;
    return !this.alive;
  }

  updateVisuals(dt: number, moving: boolean): void {
    const [bodyMat] = this.model.materials;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      bodyMat.emissive.setHex(0xffffff);
      bodyMat.emissiveIntensity = 0.9;
    } else {
      bodyMat.emissiveIntensity = 0;
    }

    if (!this.alive) {
      this.deathTimer += dt;
      const t = Math.min(1, this.deathTimer / 0.4);
      this.model.root.rotation.x = -t * (Math.PI / 2);
      const fade = 1 - Math.max(0, (this.deathTimer - 0.6) / (DEATH_DURATION - 0.6));
      for (const m of this.model.materials) m.opacity = fade;
      animateLegs(this.model, 0, 0);
      return;
    }
    animateLegs(this.model, this.stride, moving ? 1 : 0);
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.facing;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.model.root);
    this.model.dispose();
  }
}

/** Checks for an unobstructed straight line on XZ between two points at a given height. */
export function hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3, boxes: readonly Aabb[]): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.ceil(dist / 0.5);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = from.x + dx * t;
    const y = from.y + (to.y - from.y) * t;
    const z = from.z + dz * t;
    for (const b of boxes) {
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && y < b.maxY && y > b.minY) return false;
    }
  }
  return true;
}
