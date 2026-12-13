import * as THREE from 'three';
import { Aabb } from './collision';
import { CONFIG } from './config';
import { animateLegs, buildHumanoid, Humanoid } from './humanoid';
import type { Character } from './physics';
import { attachThugModel, Prepared, thugGait } from './thug-model';
import { EnemyKind } from './waves';

/** Primitive bodies tip over and fade; skeletal thugs play their death clip, lie still a moment, then fade. */
const DEATH_DURATION = 1.2;
const SKELETAL_DEATH_DURATION = 3.2;
const FADE_TIME = 0.6;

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
  /** Rapier capsule while alive (spec 0006); null without physics or once dead. */
  character: Character | null = null;
  /** Story mode (spec 0011): the body stays where he fell, to be found and searched. */
  keepBody = false;
  private flashTimer = 0;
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
  hit(damage: number): boolean {
    if (!this.alive) return false;
    this.health -= damage;
    this.flashTimer = 0.08;
    if (this.alive) this.model.flinch?.();
    return !this.alive;
  }

  /** Plays the attack animation (punch or shot), if the model has one. */
  attack(): void {
    this.model.attack?.();
  }

  /** `speed` is this frame's ground speed in m/s (picks idle, walk or run for skeletal thugs). */
  updateVisuals(dt: number, speed: number): void {
    const flash = this.flashTimer > 0;
    if (flash) this.flashTimer -= dt;
    for (const m of this.model.materials) {
      if (flash) m.emissive.setHex(0xffffff);
      m.emissiveIntensity = flash ? 0.9 : 0;
    }

    if (!this.alive) {
      this.deathTimer += dt;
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
    if (this.model.animate) this.model.animate(dt, { state: thugGait(speed), speed });
    else animateLegs(this.model, this.stride, speed > 0.15 ? 1 : 0);
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.facing;
  }

  /** Removes the capsule so the body no longer blocks anyone. */
  releaseCharacter(): void {
    this.character?.dispose();
    this.character = null;
  }

  dispose(scene: THREE.Scene): void {
    this.releaseCharacter();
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
