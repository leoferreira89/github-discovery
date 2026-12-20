import * as THREE from 'three';
import type { Aabb } from '../collision';
import { hasLineOfSight } from '../enemy';

/**
 * A way round the walls for the men in a place with rooms (spec 0053: the Eye's back room). The guards walk straight at
 * what they want, which is fine in the open and leaves them leaning on a wall indoors. Given a handful of points (each
 * side of every doorway, the corners of the lanes), this finds the shortest chain of clear straight walks between two
 * spots. Light: the points' own links are worked out once, and a route only when a man is given somewhere new to go.
 */
export interface NavPoint {
  x: number;
  z: number;
}

/** Half a man's width: a walk is clear when its middle and both its edges are. */
const BODY = 0.3;
/** Rays run at shin height, so low crates count as in the way. */
const RAY_Y = 0.5;

const a3 = new THREE.Vector3();
const b3 = new THREE.Vector3();

export class Nav {
  private links: number[][] | null = null;

  constructor(
    private readonly points: readonly NavPoint[],
    private readonly boxes: () => readonly Aabb[],
    /** Only men and targets inside this are routed (world x, z). */
    private readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  ) {}

  inside(x: number, z: number): boolean {
    const b = this.bounds;
    return x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
  }

  /** Can a man walk straight from a to b? */
  clear(a: NavPoint, b: NavPoint): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return true;
    const px = (-dz / d) * BODY;
    const pz = (dx / d) * BODY;
    const boxes = this.boxes();
    for (const s of [0, 1, -1]) {
      a3.set(a.x + px * s, RAY_Y, a.z + pz * s);
      b3.set(b.x + px * s, RAY_Y, b.z + pz * s);
      if (!hasLineOfSight(a3, b3, boxes)) return false;
    }
    return true;
  }

  /**
   * The points to walk through from `from` to `to`, `to` last. Just `[to]` when the way is clear, or when there is no
   * way round (he does what he always did: walks at it).
   */
  route(from: NavPoint, to: NavPoint): NavPoint[] {
    if (this.clear(from, to)) return [to];
    const pts = this.points;
    const n = pts.length;
    this.links ??= pts.map((p, i) => pts.map((q, j) => j).filter((j) => j !== i && this.clear(p, pts[j])));
    // Dijkstra over the points, from every point `from` can reach to any point that can reach `to`.
    const dist = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(-1);
    const done = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) if (this.clear(from, pts[i])) dist[i] = Math.hypot(pts[i].x - from.x, pts[i].z - from.z);
    const ends = new Array<number>(n).fill(Infinity);
    for (let i = 0; i < n; i++) if (this.clear(pts[i], to)) ends[i] = Math.hypot(pts[i].x - to.x, pts[i].z - to.z);
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0) break;
      done[u] = true;
      for (const v of this.links[u]) {
        const d = dist[u] + Math.hypot(pts[v].x - pts[u].x, pts[v].z - pts[u].z);
        if (d < dist[v]) {
          dist[v] = d;
          prev[v] = u;
        }
      }
    }
    let best = -1;
    for (let i = 0; i < n; i++) if (dist[i] + ends[i] < Infinity && (best < 0 || dist[i] + ends[i] < dist[best] + ends[best])) best = i;
    if (best < 0) return [to];
    const path: NavPoint[] = [to];
    for (let i = best; i >= 0; i = prev[i]) path.unshift(pts[i]);
    return path;
  }
}
