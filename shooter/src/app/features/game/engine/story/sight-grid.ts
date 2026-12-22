import type * as THREE from 'three';
import type { Aabb } from '../collision';

/**
 * What stands between two points, for the guards (spec 0057 P1, P4): what they see, what they can shoot, what they
 * hear. One list of boxes, three questions, because a wire fence stops a bullet and not an eye, and a wall that stops
 * both lets some sound through. The boxes are kept in a grid on the ground, so a line only meets the ones near it.
 */

/** How much of a clear look is left past a box he can see through (wire, railings, iron grating) or partly (racks). */
export const SEE_THROUGH = { see: 0.85, part: 0.5 } as const;
/** How far a sound carries past a wall, a thin partition: times its radius. */
export const MUFFLE = { wall: 0.35, partition: 0.5 } as const;
/** Thinner than this (m) a wall is a partition. */
const PARTITION = 0.45;
/** What sound goes round or over: anything lower or shorter than this (m), and a car. */
const SOUND_WALL = { height: 1.5, overEar: 0.5, length: 4.5 } as const;

/** Side of a grid cell (m); a box over more cells than `MANY` is asked about on every line instead. */
const CELL = 4;
const MANY = 600;

/** What is left of a look past `b`: 1 all of it, 0 nothing. */
export function sightPast(b: Aabb): number {
  if (b.unseen) return 1; // nothing is drawn there
  return b.sight ? SEE_THROUGH[b.sight] : 0;
}

/** What is left of a sound past `b`, for an ear at height `ear`. */
export function soundPast(b: Aabb, ear: number): number {
  if (b.sound !== undefined) return b.sound;
  if (b.unseen || b.sight || b.body) return 1;
  if (b.maxY - b.minY < SOUND_WALL.height || b.maxY < ear + SOUND_WALL.overEar) return 1;
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  if (Math.max(w, d) < SOUND_WALL.length) return 1;
  return Math.min(w, d) < PARTITION ? MUFFLE.partition : MUFFLE.wall;
}

let t0 = 0;
let t1 = 1;
function slab(o: number, d: number, lo: number, hi: number): boolean {
  if (Math.abs(d) < 1e-9) return o > lo && o < hi;
  const a = (lo - o) / d;
  const c = (hi - o) / d;
  t0 = Math.max(t0, Math.min(a, c));
  t1 = Math.min(t1, Math.max(a, c));
  return t0 < t1;
}

/** Does the line meet `b` (its two ends, 5 cm each, don't count: enemy.ts segmentBlocked)? */
function meets(from: THREE.Vector3, to: THREE.Vector3, b: Aabb, e: number): boolean {
  t0 = e;
  t1 = 1 - e;
  return slab(from.x, to.x - from.x, b.minX, b.maxX) && slab(from.z, to.z - from.z, b.minZ, b.maxZ) && slab(from.y, to.y - from.y, b.minY, b.maxY);
}

const key = (ix: number, iz: number): number => (ix + 32768) * 65536 + iz + 32768;

export class SightGrid {
  private readonly cells = new Map<number, number[]>();
  private always: Aabb[] = [];
  private list: readonly Aabb[] = [];
  private count = -1;
  private seen = new Uint32Array(0);
  private turn = 0;
  private readonly hits: Aabb[] = [];
  /** Loose things that hide a man where they lie now (trash cans, drums, crates: Physics.looseBoxes). */
  loose: readonly Aabb[] = [];

  constructor(private readonly source: () => readonly Aabb[]) {}

  /** The boxes near the line and in its way, in `hits` (the same array every time). */
  crossed(from: THREE.Vector3, to: THREE.Vector3): readonly Aabb[] {
    const boxes = this.source();
    if (boxes !== this.list || boxes.length !== this.count) this.build(boxes);
    const hits = this.hits;
    hits.length = 0;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, to.y - from.y, dz);
    if (len < 1e-6) return hits;
    const e = Math.min(0.05 / len, 0.25);
    for (const b of this.always) if (meets(from, to, b, e)) hits.push(b);
    for (const b of this.loose) if (meets(from, to, b, e)) hits.push(b);
    const turn = ++this.turn;
    // Cell by cell along the line.
    let ix = Math.floor(from.x / CELL);
    let iz = Math.floor(from.z / CELL);
    const sx = Math.sign(dx);
    const sz = Math.sign(dz);
    const stepX = sx ? CELL / Math.abs(dx) : Infinity;
    const stepZ = sz ? CELL / Math.abs(dz) : Infinity;
    let nextX = sx ? ((ix + (sx > 0 ? 1 : 0)) * CELL - from.x) / dx : Infinity;
    let nextZ = sz ? ((iz + (sz > 0 ? 1 : 0)) * CELL - from.z) / dz : Infinity;
    for (;;) {
      const cell = this.cells.get(key(ix, iz));
      if (cell) {
        for (const i of cell) {
          if (this.seen[i] === turn) continue;
          this.seen[i] = turn;
          if (meets(from, to, boxes[i], e)) hits.push(boxes[i]);
        }
      }
      if (Math.min(nextX, nextZ) > 1) return hits;
      if (nextX < nextZ) {
        ix += sx;
        nextX += stepX;
      } else {
        iz += sz;
        nextZ += stepZ;
      }
    }
  }

  /** How well a man at `from` could make out something at `to`: 1 a clear look, less through wire, 0 hidden. */
  sight(from: THREE.Vector3, to: THREE.Vector3): number {
    let left = 1;
    for (const b of this.crossed(from, to)) {
      left *= sightPast(b);
      if (left === 0) return 0;
    }
    return left;
  }

  /** Does anything solid stand in a bullet's way? A wire fence does. */
  blocked(from: THREE.Vector3, to: THREE.Vector3): boolean {
    return this.crossed(from, to).length > 0;
  }

  /** What is left of a sound made at `from` for an ear at `to`. */
  sound(from: THREE.Vector3, to: THREE.Vector3): number {
    let left = 1;
    for (const b of this.crossed(from, to)) left *= soundPast(b, to.y);
    return left;
  }

  private build(boxes: readonly Aabb[]): void {
    this.list = boxes;
    this.count = boxes.length;
    this.seen = new Uint32Array(boxes.length);
    this.turn = 0;
    this.cells.clear();
    this.always = [];
    boxes.forEach((b, i) => {
      const x0 = Math.floor(b.minX / CELL);
      const x1 = Math.floor(b.maxX / CELL);
      const z0 = Math.floor(b.minZ / CELL);
      const z1 = Math.floor(b.maxZ / CELL);
      if (b.moves || (x1 - x0 + 1) * (z1 - z0 + 1) > MANY) {
        this.always.push(b);
        return;
      }
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const k = key(x, z);
          const cell = this.cells.get(k);
          if (cell) cell.push(i);
          else this.cells.set(k, [i]);
        }
      }
    });
  }
}
