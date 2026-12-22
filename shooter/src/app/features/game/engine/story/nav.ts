import type { Aabb } from '../collision';

/**
 * The way round things (spec 0057 N1, N2), for every man on every map. In a world of boxes the shortest way bends only
 * at their corners: the points of the graph are the corners of what stands in a man's way, a man's width out, and two
 * points are joined when he can walk straight from one to the other. Worked out from the maps' own boxes, one floor at
 * a time; a point's joins are found the first time they are asked for (or ahead, a little each frame: `warm`).
 */
export interface NavPoint {
  x: number;
  z: number;
}
export interface NavSpot extends NavPoint {
  y: number;
}
/** A floor men walk on: a street, a yard, a room, a roof, at `y`. */
export interface NavArea {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}
/** A way from one floor to another, one way only (a drop off a roof). */
export interface NavLink {
  from: NavSpot;
  to: NavSpot;
}

/** Nothing solid nearer than this to the middle of a man (m): the widest capsule (config's gunner, 0.55) and Rapier's gap round it. The points stand a little further out. */
const BODY = 0.575;
const OUT = 0.68;
/** What he steps over, and what he walks under (m over his feet). */
const STEP = 0.36;
const HEAD = 1.7;
/** Points further apart than this aren't joined (m). */
const REACH = 32;
/** Side of a strip of the map (m), for finding the boxes near a line. */
const STRIP = 4;
/** A place he got stuck costs this much more to go through (m), this near it. */
const BAD = { cost: 25, near: 0.9 } as const;

interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

let t0 = 0;
let t1 = 1;
function slab(o: number, d: number, lo: number, hi: number): boolean {
  if (Math.abs(d) < 1e-9) return o > lo && o < hi;
  const a = (lo - o) / d;
  const c = (hi - o) / d;
  t0 = Math.max(t0, Math.min(a, c));
  t1 = Math.min(t1, Math.max(a, c));
  return t0 < t1 - 1e-6;
}
function cuts(a: NavPoint, b: NavPoint, r: Rect): boolean {
  t0 = 0;
  t1 = 1;
  return slab(a.x, b.x - a.x, r.x0, r.x1) && slab(a.z, b.z - a.z, r.z0, r.z1);
}
const inside = (p: NavPoint, r: Rect): boolean => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1;
const wide = (b: Aabb): Rect => ({ x0: b.minX - BODY, x1: b.maxX + BODY, z0: b.minZ - BODY, z1: b.maxZ + BODY });

/** One floor's graph. */
class Floor {
  readonly points: NavPoint[] = [];
  /** Each point's joins, once found: who, and how far. */
  private readonly joins: ({ to: number; d: number }[] | null)[] = [];
  private readonly rects: Rect[] = [];
  private readonly strips: number[][] = [];
  private readonly marks: Uint32Array;
  private turn = 0;
  private warmed = 0;
  private readonly edge: Rect;

  constructor(
    readonly area: NavArea,
    boxes: readonly Aabb[],
    /** The doors' boxes: they come and go, so they are asked about each time. */
    private readonly doors: () => readonly Aabb[],
  ) {
    const a = area;
    this.edge = { x0: a.minX + BODY, x1: a.maxX - BODY, z0: a.minZ + BODY, z1: a.maxZ - BODY };
    for (const b of boxes) {
      if (b.moves || b.maxY < a.y + STEP || b.minY > a.y + HEAD) continue;
      if (b.maxX < a.minX || b.minX > a.maxX || b.maxZ < a.minZ || b.minZ > a.maxZ) continue;
      const i = this.rects.push(wide(b)) - 1;
      const r = this.rects[i];
      for (let s = this.strip(r.x0); s <= this.strip(r.x1); s++) (this.strips[s] ??= []).push(i);
      for (const x of [b.minX - OUT, b.maxX + OUT]) for (const z of [b.minZ - OUT, b.maxZ + OUT]) this.points.push({ x, z });
    }
    this.marks = new Uint32Array(this.rects.length);
    // Not the corners that are inside something else, or off the floor; and one of any two on the same spot.
    const seen = new Set<string>();
    this.points = this.points.filter((p) => {
      const k = `${Math.round(p.x * 5)},${Math.round(p.z * 5)}`;
      if (seen.has(k) || !this.stands(p)) return false;
      seen.add(k);
      return true;
    });
    this.joins = this.points.map(() => null);
  }

  private strip(x: number): number {
    return Math.max(0, Math.min(Math.ceil((this.area.maxX - this.area.minX) / STRIP), Math.floor((x - this.area.minX) / STRIP)));
  }

  /** Is there room for a man at `p`? */
  stands(p: NavPoint): boolean {
    if (!inside(p, this.edge)) return false;
    const s = this.strips[this.strip(p.x)];
    return !s?.some((i) => inside(p, this.rects[i]));
  }

  /** The nearest spot to `p` a man can stand on (`p` itself, if he can). */
  free(p: NavPoint): NavPoint {
    let q = { x: p.x, z: p.z };
    const E = this.edge;
    for (let n = 0; n < 6; n++) {
      q.x = Math.max(E.x0 + 0.01, Math.min(E.x1 - 0.01, q.x));
      q.z = Math.max(E.z0 + 0.01, Math.min(E.z1 - 0.01, q.z));
      const at = q;
      const i = this.strips[this.strip(q.x)]?.find((k) => inside(at, this.rects[k]));
      if (i === undefined) return q;
      // Out by the nearest side with room beyond it; with none, by the nearest side, and again from there.
      const r = this.rects[i];
      const e = 0.01;
      const outs = [{ x: r.x0 - e, z: q.z }, { x: r.x1 + e, z: q.z }, { x: q.x, z: r.z0 - e }, { x: q.x, z: r.z1 + e }].sort((u, v) => Math.hypot(u.x - at.x, u.z - at.z) - Math.hypot(v.x - at.x, v.z - at.z));
      const out = outs.find((o) => this.stands(o));
      if (out) return out;
      q = outs[n % 2];
    }
    // Deep in a heap of them: the nearest corner of the graph.
    let best = q;
    let bd = Infinity;
    for (const c of this.points) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  /** Can he walk straight from a to b? (`doors`: and are the doors on the way open?) */
  clear(a: NavPoint, b: NavPoint, doors = true): boolean {
    if (!this.still(a, b)) return false;
    return !doors || !this.shut(a, b);
  }

  /** Is there a shut door between them? */
  private shut(a: NavPoint, b: NavPoint): boolean {
    for (const d of this.doors()) if (d.maxY > this.area.y + STEP && cuts(a, b, wide(d))) return true;
    return false;
  }

  private still(a: NavPoint, b: NavPoint): boolean {
    const turn = ++this.turn;
    for (let s = this.strip(Math.min(a.x, b.x)), last = this.strip(Math.max(a.x, b.x)); s <= last; s++) {
      const strip = this.strips[s];
      if (!strip) continue;
      for (const i of strip) {
        if (this.marks[i] === turn) continue;
        this.marks[i] = turn;
        if (cuts(a, b, this.rects[i])) return false;
      }
    }
    return true;
  }

  private joinsOf(i: number): { to: number; d: number }[] {
    let j = this.joins[i];
    if (!j) {
      const p = this.points[i];
      j = [];
      for (let k = 0; k < this.points.length; k++) {
        const q = this.points[k];
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (k !== i && d < REACH && this.still(p, q)) j.push({ to: k, d });
      }
      this.joins[i] = j;
    }
    return j;
  }

  /** Finds the next point's joins; false once they are all known. */
  warm(): boolean {
    while (this.warmed < this.points.length && this.joins[this.warmed]) this.warmed++;
    if (this.warmed >= this.points.length) return false;
    this.joinsOf(this.warmed);
    return true;
  }

  /**
   * The corners to walk through, `to` (or the nearest he can get to it) last. `bad`: somewhere he got stuck just now.
   * `whole`: no way there at all gives null, not the way to somewhere near.
   */
  route(from: NavPoint, to: NavPoint, bad?: NavPoint | null, whole = false): NavPoint[] | null {
    const a = this.free(from);
    const b = this.free(to);
    if (this.clear(a, b) && !(bad && near(bad, a, b))) return [b];
    const P = this.points;
    const n = P.length;
    const cost = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const left = (i: number): number => Math.hypot(P[i].x - b.x, P[i].z - b.z);
    const extra = (i: number): number => (bad && Math.hypot(P[i].x - bad.x, P[i].z - bad.z) < BAD.near ? BAD.cost : 0);
    const open: number[] = [];
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(P[i].x - a.x, P[i].z - a.z);
      if (d < REACH && this.clear(a, P[i])) {
        cost[i] = d + extra(i);
        open.push(i);
      }
    }
    let end = -1;
    let close = -1;
    while (open.length) {
      let at = 0;
      for (let k = 1; k < open.length; k++) if (cost[open[k]] + left(open[k]) < cost[open[at]] + left(open[at])) at = k;
      const u = open[at];
      open[at] = open[open.length - 1];
      open.pop();
      if (done[u]) continue;
      done[u] = 1;
      if (close < 0 || left(u) < left(close)) close = u;
      if (left(u) < REACH && this.clear(P[u], b)) {
        end = u;
        break;
      }
      for (const { to: v, d } of this.joinsOf(u)) {
        const c = cost[u] + d + extra(v);
        if (c >= cost[v] || this.shut(P[u], P[v])) continue;
        cost[v] = c;
        prev[v] = u;
        open.push(v);
      }
    }
    if (end < 0 && whole) return null;
    const path: NavPoint[] = end >= 0 ? [b] : [];
    // No way there: as near as he can get, if that is nearer than where he stands.
    if (end < 0 && (close < 0 || left(close) > Math.hypot(a.x - b.x, a.z - b.z))) return [a];
    for (let i = end >= 0 ? end : close; i >= 0; i = prev[i]) path.unshift(P[i]);
    return path;
  }
}

function near(p: NavPoint, a: NavPoint, b: NavPoint): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z) < BAD.near * 0.5;
}

export class Nav {
  private floors: Floor[] | null = null;
  private doorList: Aabb[] = [];
  private count = -1;

  constructor(
    private readonly boxes: () => readonly Aabb[],
    private readonly areas: readonly NavArea[],
    private readonly links: readonly NavLink[] = [],
  ) {}

  private get all(): Floor[] {
    const boxes = this.boxes();
    if (boxes.length !== this.count) {
      this.count = boxes.length;
      this.doorList = boxes.filter((b) => b.moves);
    }
    return (this.floors ??= this.areas.map((a) => new Floor(a, boxes, () => this.doorList)));
  }

  /** The floor under (x, y, z): the highest one there that isn't over his feet. */
  private floorAt(x: number, y: number, z: number): Floor | null {
    let best: Floor | null = null;
    for (const f of this.all) {
      const a = f.area;
      if (x < a.minX || x > a.maxX || z < a.minZ || z > a.maxZ || a.y > y + 0.8) continue;
      if (!best || a.y > best.area.y) best = f;
    }
    return best;
  }

  /** Is he somewhere this knows the ways of? */
  knows(at: NavSpot): boolean {
    const f = this.floorAt(at.x, at.y, at.z);
    return !!f && at.y - f.area.y < 1.6;
  }

  /** The points of the floor he is on, for the test view. */
  pointsAt(at: NavSpot): readonly NavPoint[] {
    return this.floorAt(at.x, at.y, at.z)?.points ?? [];
  }

  /** Can he walk straight from a to b, on a's floor? */
  clear(a: NavSpot, b: NavPoint): boolean {
    const f = this.floorAt(a.x, a.y, a.z);
    if (!f) return true;
    return f.stands(b) && f.clear(f.free(a), b);
  }

  /** The spots to walk through, the last the nearest he can get to `to`. On another floor with no way to it: as near as his own goes. */
  route(from: NavSpot, to: NavSpot, bad?: NavPoint | null): NavPoint[] {
    const a = this.floorAt(from.x, from.y, from.z);
    if (!a) return [to];
    const b = this.floorAt(to.x, to.y, to.z);
    if (b && b !== a) {
      for (const l of this.links) {
        if (this.floorAt(l.from.x, l.from.y, l.from.z) !== a || this.floorAt(l.to.x, l.to.y, l.to.z) !== b) continue;
        const first = a.route(from, l.from, bad, true);
        if (first) return [...first, l.to, ...(b.route(l.to, to, bad) ?? [])];
      }
    }
    return a.route(from, to, bad) ?? [to];
  }

  /** How far it is to walk (m); Infinity if there is no way (another floor, a shut door). */
  distance(from: NavSpot, to: NavSpot): number {
    const f = this.floorAt(from.x, from.y, from.z);
    if (!f || f !== this.floorAt(to.x, to.y, to.z)) return Infinity;
    const way = f.route(from, to, null, true);
    if (!way) return Infinity;
    let d = 0;
    let p: NavPoint = from;
    for (const q of way) {
      d += Math.hypot(q.x - p.x, q.z - p.z);
      p = q;
    }
    return d;
  }

  /** Works out the ways ahead of need on the floors these men are on, for about `ms`. */
  warm(men: readonly NavSpot[], ms: number): void {
    const stop = performance.now() + ms;
    for (const m of men) {
      const f = this.floorAt(m.x, m.y, m.z);
      while (f?.warm()) if (performance.now() > stop) return;
    }
  }
}
