import * as THREE from 'three';

/**
 * Lights a bullet can put out (spec 0025): the street lamps, and the bare bulbs in the Eye's back room. A shot lamp
 * goes dark for good (its light at zero, its glass dead, the pool of light under it gone), and a man standing in the
 * dark is harder to see: the guards check `litAt` (story/guards.ts).
 */
export interface ShootableLight {
  x: number;
  z: number;
  /** How far round its foot it lights a man well enough to be seen at a distance. */
  reach: number;
  light: THREE.PointLight;
  /** Its working intensity (a flickering lamp dips below it now and then). */
  base: number;
  /** The glowing glass: dead once it's shot. */
  glows: THREE.Mesh[];
  /** The fake pool of light on the ground under it, if it has one. */
  pool?: THREE.Object3D;
  broken: boolean;
  /** The power to it is off (spec 0053: the back room's fuse box): dark, but not broken. */
  off?: boolean;
}

/** The hitbox a bullet can find: an invisible mesh round the glass, tagged with its light. */
export function lightHitbox(l: ShootableLight, centre: THREE.Vector3, size: THREE.Vector3, unit: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(unit, mat);
  m.visible = false; // raycasts still hit invisible meshes
  m.scale.copy(size);
  m.position.copy(centre);
  m.updateMatrixWorld();
  m.userData['light'] = l;
  return m;
}

export class LightSet {
  readonly list: ShootableLight[] = [];
  private readonly dead: THREE.Material;

  constructor(dead: THREE.Material) {
    this.dead = dead;
  }

  add(l: ShootableLight): ShootableLight {
    this.list.push(l);
    return l;
  }

  /** A bullet hit it. Returns false if it was already out. The light stays in the scene at zero (no shader rebuilds). */
  shoot(l: ShootableLight): boolean {
    if (l.broken) return false;
    l.broken = true;
    l.light.intensity = 0;
    for (const g of l.glows) {
      g.userData['litMaterial'] ??= g.material;
      g.material = this.dead;
    }
    if (l.pool) l.pool.visible = false;
    return true;
  }

  /** The power to a lamp cut, or back on (a shot-out lamp stays out). */
  power(l: ShootableLight, on: boolean): void {
    l.off = !on;
    if (l.broken) return;
    l.light.intensity = on ? l.base : 0;
    for (const g of l.glows) {
      g.userData['litMaterial'] ??= g.material;
      g.material = on ? (g.userData['litMaterial'] as THREE.Material) : this.dead;
    }
  }

  /** Is a man at (x, z) in a working light's reach? */
  litAt(x: number, z: number): boolean {
    for (const l of this.list) if (!l.broken && !l.off && Math.hypot(l.x - x, l.z - z) < l.reach) return true;
    return false;
  }

  /** Back as they were (a new game). */
  reset(): void {
    for (const l of this.list) {
      if (!l.broken) continue;
      l.broken = false;
      l.light.intensity = l.base;
      for (const g of l.glows) if (g.userData['litMaterial']) g.material = g.userData['litMaterial'] as THREE.Material;
      if (l.pool) l.pool.visible = true;
    }
  }
}
