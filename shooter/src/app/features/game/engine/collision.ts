/** What something solid is made of: what a bullet knocks off it (effects.ts). To be seen and heard, no more. */
export type Surface = 'brick' | 'stone' | 'wood' | 'metal' | 'glass' | 'plaster' | 'soft';

/** Axis-aligned box on the XZ plane with a height range (pure data, no three.js). */
export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  /** An invisible wall: nothing is drawn there, so no blood or mark sticks to it (2026-12-20). */
  unseen?: boolean;
  /** What it is made of (default: brick outdoors). */
  surface?: Surface;
  /** A map's edge: for Thomas's capsule it goes up 60 m, so no prop and no double jump gets him over it (2026-12-20). */
  sky?: boolean;
  /** A car or a lorry: Thomas stands on its body, not on the top of its box (body-shape.ts, 2026-12-22). */
  body?: boolean;
  /**
   * Not solid to the eye (spec 0057 P1): 'see' wire, railings, grating; 'part' racks with gaps. It still stops a man
   * and a bullet. Left out: it hides what is behind it (an `unseen` wall never does).
   */
  sight?: 'see' | 'part';
  /** How much of a sound gets past it (0..1), where its size doesn't say (story/sight-grid.ts soundPast). */
  sound?: number;
  /** It moves or comes and goes (a door): the guards' grid asks about it on every line. */
  moves?: boolean;
}

export interface Vec2 {
  x: number;
  z: number;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Frame-rate independent exponential smoothing factor. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Pushes a circle (on XZ) out of a box. Mutates and returns `pos`.
 * Only applies when the vertical span [y, y + height] overlaps the box.
 */
export function resolveCircleAabb(pos: Vec2, radius: number, box: Aabb, y = 0, height = Infinity): Vec2 {
  if (y >= box.maxY || y + height <= box.minY) return pos;
  const cx = clamp(pos.x, box.minX, box.maxX);
  const cz = clamp(pos.z, box.minZ, box.maxZ);
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return pos;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    pos.x += (dx / dist) * push;
    pos.z += (dz / dist) * push;
    return pos;
  }
  // Centre is inside the box: push out along the axis of least penetration.
  const left = pos.x - box.minX;
  const right = box.maxX - pos.x;
  const back = pos.z - box.minZ;
  const front = box.maxZ - pos.z;
  const min = Math.min(left, right, back, front);
  if (min === left) pos.x = box.minX - radius;
  else if (min === right) pos.x = box.maxX + radius;
  else if (min === back) pos.z = box.minZ - radius;
  else pos.z = box.maxZ + radius;
  return pos;
}

/** Resolves a circle against every box and clamps it inside the square arena. */
export function resolveAgainstWorld(
  pos: Vec2,
  radius: number,
  boxes: readonly Aabb[],
  arenaHalfSize: number,
  y = 0,
  height = Infinity,
): Vec2 {
  for (const box of boxes) resolveCircleAabb(pos, radius, box, y, height);
  const limit = arenaHalfSize - radius;
  pos.x = clamp(pos.x, -limit, limit);
  pos.z = clamp(pos.z, -limit, limit);
  return pos;
}

/** Top surface of the highest box under the point (for standing on crates), else 0. */
export function groundHeightAt(pos: Vec2, radius: number, boxes: readonly Aabb[], feetY: number): number {
  let ground = 0;
  for (const b of boxes) {
    const inside =
      pos.x > b.minX - radius * 0.5 &&
      pos.x < b.maxX + radius * 0.5 &&
      pos.z > b.minZ - radius * 0.5 &&
      pos.z < b.maxZ + radius * 0.5;
    if (inside && b.maxY <= feetY + 0.05 && b.maxY > ground) ground = b.maxY;
  }
  return ground;
}
