import * as THREE from 'three';
import type { Aabb } from '../collision';

/**
 * Light probes for the people (spec 0056 L5): the lamps the light pool isn't showing now (light-pool.ts has six real
 * lights at most) still light whoever stands under them, and every lamp's light comes back off the ground at them.
 *
 * Each map has a coarse grid of probes, on every floor there is to stand on. A probe doesn't hold a finished light: it
 * holds how much of each near lamp gets to it past the walls, and how much sky. The light itself is summed for each
 * person from his nearest probes, as nine spherical harmonics in world space (three's own basis, so the shader reads
 * it with `shGetIrradianceAt`). So a lamp shot out goes at once, a flickering one flickers, and a lamp the pool is
 * showing is left to the pool (by its weight: nothing is counted twice, nothing pops as it changes hands).
 *
 * Only to be seen: whether a man is in the light, for the guards, is still `LightSet.litAt`.
 *
 * To sample a map again (its lamps or walls moved, or baked light comes in: L4): `ProbeField.sample(map)`.
 */

// ---------------------------------------------------------------- the maths (pure)

/** Nine coefficients of RGB, in three's order: 1, y, z, x, xy, yz, 3z²−1, xz, x²−y². */
export type Sh = Float32Array;
export const newSh = (): Sh => new Float32Array(27);

/** Adds a light of colour (r, g, b) (its irradiance head on) from direction (x, y, z), a unit vector toward it. */
export function addLight(sh: Sh, x: number, y: number, z: number, r: number, g: number, b: number): void {
  add(sh, 0, 0.282095, r, g, b);
  add(sh, 1, 0.488603 * y, r, g, b);
  add(sh, 2, 0.488603 * z, r, g, b);
  add(sh, 3, 0.488603 * x, r, g, b);
  add(sh, 4, 1.092548 * x * y, r, g, b);
  add(sh, 5, 1.092548 * y * z, r, g, b);
  add(sh, 6, 0.315392 * (3 * z * z - 1), r, g, b);
  add(sh, 7, 1.092548 * x * z, r, g, b);
  add(sh, 8, 0.546274 * (x * x - y * y), r, g, b);
}

/** Adds what a lit floor gives back: (r, g, b) is the irradiance of a surface facing straight down at it. */
export function addFloor(sh: Sh, r: number, g: number, b: number): void {
  // An even glow over the lower half: its radiance is the irradiance over π.
  add(sh, 0, (0.886227 * 2) / Math.PI, r, g, b);
  add(sh, 1, -1.53499 / Math.PI, r, g, b);
}

function add(sh: Sh, i: number, k: number, r: number, g: number, b: number): void {
  sh[i * 3] += k * r;
  sh[i * 3 + 1] += k * g;
  sh[i * 3 + 2] += k * b;
}

/** The irradiance on a surface facing (x, y, z), one channel: what `shGetIrradianceAt` does in the shader. */
export function irradiance(sh: Sh, x: number, y: number, z: number, c: 0 | 1 | 2 = 0): number {
  const a = (i: number): number => sh[i * 3 + c];
  return (
    a(0) * 0.886227 +
    2 * 0.511664 * (a(1) * y + a(2) * z + a(3) * x) +
    2 * 0.429043 * (a(4) * x * y + a(5) * y * z + a(7) * x * z) +
    a(6) * (0.743125 * z * z - 0.247708) +
    a(8) * 0.429043 * (x * x - y * y)
  );
}

/** three's falloff of a point light at `d` metres (nearer than a metre counts as a metre: one spot stands for a body). */
export function falloff(d: number, distance: number, decay: number): number {
  const near = Math.max(1, d);
  const cut = distance > 0 ? Math.max(0, 1 - (near / distance) ** 4) ** 2 : 1;
  return cut / near ** decay;
}

/** What light goes past: the invisible walls, wire fences, gratings, posts and trunks. */
export function stopsLight(b: Aabb): boolean {
  if (b.unseen) return false;
  const x = b.maxX - b.minX;
  const y = b.maxY - b.minY;
  const z = b.maxZ - b.minZ;
  if (Math.min(x, y, z) < 0.15 || Math.max(x, z) < 0.7) return false;
  return !(b.surface === 'metal' && Math.min(x, z) <= 0.5 && y <= 3.6);
}

const CELL = 4;

/** The walls near a line, quickly: the boxes that stop light, by 4 m cells. */
export class Walls {
  private readonly cells = new Map<number, Aabb[]>();
  readonly boxes: Aabb[];

  constructor(boxes: readonly Aabb[], keep: (b: Aabb) => boolean = stopsLight) {
    this.boxes = boxes.filter(keep);
    for (const b of this.boxes) {
      for (let i = Math.floor(b.minX / CELL); i <= Math.floor(b.maxX / CELL); i++) {
        for (let j = Math.floor(b.minZ / CELL); j <= Math.floor(b.maxZ / CELL); j++) {
          const k = key(i, j);
          const list = this.cells.get(k);
          if (list) list.push(b);
          else this.cells.set(k, [b]);
        }
      }
    }
  }

  /** The boxes in the cell over (x, z). */
  at(x: number, z: number): readonly Aabb[] {
    return this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NONE;
  }

  /** Is there a wall between a and b? */
  between(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    let i = Math.floor(ax / CELL);
    let j = Math.floor(az / CELL);
    const i1 = Math.floor(bx / CELL);
    const j1 = Math.floor(bz / CELL);
    const si = dx > 0 ? 1 : -1;
    const sj = dz > 0 ? 1 : -1;
    const ti = dx ? CELL / Math.abs(dx) : Infinity;
    const tj = dz ? CELL / Math.abs(dz) : Infinity;
    let ni = dx ? ((i + (si > 0 ? 1 : 0)) * CELL - ax) / dx : Infinity;
    let nj = dz ? ((j + (sj > 0 ? 1 : 0)) * CELL - az) / dz : Infinity;
    for (let left = Math.abs(i1 - i) + Math.abs(j1 - j); left >= 0; left--) {
      for (const b of this.cells.get(key(i, j)) ?? NONE) if (crosses(b, ax, ay, az, dx, dy, dz)) return true;
      if (ni < nj) {
        i += si;
        ni += ti;
      } else {
        j += sj;
        nj += tj;
      }
    }
    return false;
  }
}

const NONE: readonly Aabb[] = [];
const key = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768);

/** Does the line from a along d (its whole length) go through the box? */
function crosses(b: Aabb, ax: number, ay: number, az: number, dx: number, dy: number, dz: number): boolean {
  let t0 = 0;
  let t1 = 1;
  if (dx) {
    const p = (b.minX - ax) / dx;
    const q = (b.maxX - ax) / dx;
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  } else if (ax < b.minX || ax > b.maxX) return false;
  if (dy) {
    const p = (b.minY - ay) / dy;
    const q = (b.maxY - ay) / dy;
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  } else if (ay < b.minY || ay > b.maxY) return false;
  if (dz) {
    const p = (b.minZ - az) / dz;
    const q = (b.maxZ - az) / dz;
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  } else if (az < b.minZ || az > b.maxZ) return false;
  return t0 < t1;
}

// ---------------------------------------------------------------- a map's grid

/** A lamp as the probes see it: where it hangs and how far it reaches. What it gives now is read from its light. */
export interface ProbeLamp {
  x: number;
  y: number;
  z: number;
  distance: number;
  decay: number;
  /** Its working intensity (to choose the lamps that matter at a probe). */
  base: number;
}

export interface ProbeMap {
  name: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Metres between probes. */
  step: number;
  /** Floors higher than this aren't walked. */
  top: number;
  /** What keeps the light out and has no collision box (the warehouse's roof). */
  also?: readonly Aabb[];
}

interface Probe {
  x: number;
  /** The floor it stands on, and itself at CHEST over it. */
  floor: number;
  z: number;
  /** Lamps (by index) and how much of each gets here, 0..1. */
  lamps: number[];
  seen: number[];
  /** How much of the sky is open over it, 0..1. */
  sky: number;
}

/** A probe's height over its floor: a man's chest, over the crates and the car hoods. */
export const CHEST = 1.2;
/** Lamps kept at a probe. */
const LAMPS = 8;
/** Heights on a body a lamp is looked for from: half in the light is half lit. */
const BODY = [0.5, CHEST, 1.75] as const;
/** The sky is looked for straight up and eight ways round, half way up. */
const SKY: readonly (readonly [number, number, number])[] = [
  [0, 1, 0],
  ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * 0.7071, 0.7071, Math.sin((i * Math.PI) / 4) * 0.7071] as const),
];
const SKY_FAR = 30;

/** What reaches a spot: a share of each lamp, and of the sky. */
export interface Reach {
  lamps: Float32Array;
  sky: number;
}

export class ProbeGrid {
  private readonly columns: (Probe[] | undefined)[];
  private readonly nx: number;
  private readonly nz: number;
  private next = 0;
  /** Probes laid. */
  count = 0;

  constructor(
    readonly map: ProbeMap,
    private readonly lamps: readonly ProbeLamp[],
    private readonly walls: Walls,
    /** What there is to stand on, or to stand in the way: the walls, the gratings, the crates. */
    private readonly solids: Walls,
  ) {
    this.nx = Math.floor((map.x1 - map.x0) / map.step) + 1;
    this.nz = Math.floor((map.z1 - map.z0) / map.step) + 1;
    this.columns = new Array<Probe[] | undefined>(this.nx * this.nz);
  }

  get done(): boolean {
    return this.next >= this.columns.length;
  }

  /** Lays probes until `now()` passes `until` (or all of them). */
  bake(until = Infinity, now: () => number = () => performance.now()): boolean {
    while (!this.done) {
      this.columns[this.next] = this.column(this.next % this.nx, Math.floor(this.next / this.nx));
      this.next++;
      if (now() >= until) break;
    }
    return this.done;
  }

  holds(x: number, z: number): boolean {
    const m = this.map;
    return x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1;
  }

  /** The probes of one spot of the grid, one a floor; moved out of what stands there. */
  private column(i: number, j: number): Probe[] {
    const m = this.map;
    const cx = m.x0 + i * m.step;
    const cz = m.z0 + j * m.step;
    const out: Probe[] = [];
    const push = m.step * 0.3;
    for (const [ox, oz] of [[0, 0], [push, 0], [-push, 0], [0, push], [0, -push]]) {
      const x = cx + ox;
      const z = cz + oz;
      const here = this.solids.at(x, z).filter((b) => x > b.minX - 0.1 && x < b.maxX + 0.1 && z > b.minZ - 0.1 && z < b.maxZ + 0.1);
      for (const floor of [0, ...here.filter(isFloor).map((b) => b.maxY)]) {
        if (floor > m.top || out.some((p) => Math.abs(p.floor - floor) < 0.9)) continue;
        if (here.some((b) => b.minY < floor + 1.7 && b.maxY > floor + 0.05)) continue; // in a wall, or no headroom
        out.push(this.probe(x, floor, z));
      }
    }
    this.count += out.length;
    return out;
  }

  private probe(x: number, floor: number, z: number): Probe {
    const near: { i: number; k: number }[] = [];
    this.lamps.forEach((l, i) => {
      const d = Math.hypot(l.x - x, l.y - floor - CHEST, l.z - z);
      const k = l.base * falloff(d, l.distance, l.decay);
      if (k > 0.01) near.push({ i, k });
    });
    near.sort((a, b) => b.k - a.k);
    const p: Probe = { x, floor, z, lamps: [], seen: [], sky: 0 };
    for (const { i } of near) {
      const seen = this.seen(i, x, floor, z);
      if (seen <= 0) continue;
      p.lamps.push(i);
      p.seen.push(seen);
      if (p.lamps.length >= LAMPS) break;
    }
    const y = floor + CHEST;
    let open = 0;
    let all = 0;
    for (const [dx, dy, dz] of SKY) {
      all += dy;
      if (!this.walls.between(x, y, z, x + dx * SKY_FAR, y + dy * SKY_FAR, z + dz * SKY_FAR)) open += dy;
    }
    p.sky = open / all;
    return p;
  }

  private seen(i: number, x: number, floor: number, z: number): number {
    const l = this.lamps[i];
    let n = 0;
    for (const h of BODY) if (!this.walls.between(x, floor + h, z, l.x, l.y, l.z)) n++;
    return n / BODY.length;
  }

  /**
   * What reaches a man standing at (x, y, z), from the probes round him on his own floor that no wall parts him from.
   * False (and `out` untouched) if there are none.
   */
  read(x: number, y: number, z: number, out: Reach): boolean {
    const m = this.map;
    const gx = (x - m.x0) / m.step;
    const gz = (z - m.z0) / m.step;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const a = k & 1;
      const b = k >> 1;
      if (i + a < 0 || i + a >= this.nx || j + b < 0 || j + b >= this.nz) continue;
      const flat = (a ? fx : 1 - fx) * (b ? fz : 1 - fz) + 0.001;
      for (const p of this.columns[(j + b) * this.nx + i + a] ?? NO_PROBES) {
        const w = flat * Math.max(0, 1 - Math.abs(p.floor - y) / 1.8);
        if (w <= 0 || this.walls.between(x, y + CHEST, z, p.x, p.floor + CHEST, p.z)) continue;
        if (!sum) {
          out.lamps.fill(0);
          out.sky = 0;
        }
        sum += w;
        out.sky += w * p.sky;
        for (let n = 0; n < p.lamps.length; n++) out.lamps[p.lamps[n]] += w * p.seen[n];
      }
    }
    if (!sum) return false;
    out.sky /= sum;
    for (let n = 0; n < out.lamps.length; n++) out.lamps[n] /= sum;
    return true;
  }
}

const NO_PROBES: readonly Probe[] = [];
const isFloor = (b: Aabb): boolean => Math.min(b.maxX - b.minX, b.maxZ - b.minZ) >= 0.5;

// ---------------------------------------------------------------- the people

/** What falls on one person: the uniforms his materials share. */
export interface PersonLight {
  sh: { value: THREE.Vector3[] };
  /** Of the sky light: less with walls and roofs round him. */
  sky: { value: number };
}

/** Nobody in particular (or indoors): no lamp's light, all of the sky's. Never written to. */
export const NO_LIGHT: PersonLight = { sh: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, sky: { value: 1 } };

interface Person {
  root: THREE.Object3D;
  /** His hips, once his model is on: a body the ragdoll threw leaves its root behind. */
  hips: THREE.Object3D | null | undefined;
  light: PersonLight;
  /** What reaches him, eased as he walks. */
  reach: Reach;
  /** Which grid `reach` counts its lamps by. */
  grid: ProbeGrid | null;
  lit: boolean;
  last: THREE.Vector3;
}

const people = new Set<Person>();
const byLight = new WeakMap<PersonLight, Person>();

/** A light of his own for whoever `root` is: the probes keep it up from then on. */
export function followPerson(root: THREE.Object3D): PersonLight {
  const light: PersonLight = { sh: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, sky: { value: 1 } };
  const p: Person = { root, hips: undefined, light, reach: { lamps: new Float32Array(0), sky: 1 }, grid: null, lit: false, last: new THREE.Vector3(NaN, 0, 0) };
  people.add(p);
  byLight.set(light, p);
  return light;
}

export function forgetPerson(light: PersonLight): void {
  const p = byLight.get(light);
  if (p) people.delete(p);
}

/** How fast what reaches him follows him (per second), and how far a step is a jump (m: a door, a checkpoint). */
const EASE = 5;
const JUMP = 4;
/** Farther than this the fog has him. */
const FAR = 80;
/** Of a lamp's light on the ground, what comes back up (wet asphalt, boards). */
const GROUND = 0.14;
/** Of a lamp's own light: a little under the real one's, as the pavement round him isn't lit by it either. */
const STRAIGHT = 0.75;
/** With no sky over him he keeps this much of the sky light: dark, and still to be read. */
export const SKY_FLOOR = 0.8;

const at = new THREE.Vector3();
const eye = new THREE.Vector3();
const sum = newSh();

interface Lamp extends ProbeLamp {
  light: THREE.PointLight;
}

/** The maps' probes, and everyone's light from them each frame. */
export class ProbeField {
  private readonly grids = new Map<string, ProbeGrid>();
  private readonly lamps = new Map<string, Lamp[]>();
  private readonly target = new Map<ProbeGrid, Reach>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Off only to compare. */
  enabled = true;
  /** Milliseconds spent laying each map's probes. */
  readonly took: Record<string, number> = {};

  /** `lights`: every lamp out of doors (they stay where they are); `real`: how much of one the light pool shows now. */
  constructor(
    private readonly maps: readonly ProbeMap[],
    private readonly lights: readonly THREE.PointLight[],
    private readonly real: (light: THREE.PointLight) => number,
    private readonly boxes: readonly Aabb[],
  ) {
    for (const m of maps) this.sample(m.name);
  }

  /** Lays a map's probes (again), a few milliseconds at a time behind the title and the loading screen. */
  sample(name: string): void {
    const map = this.maps.find((m) => m.name === name);
    if (!map) return;
    const lamps: Lamp[] = [];
    for (const light of this.lights) {
      light.getWorldPosition(at);
      const reach = light.distance;
      if (at.x < map.x0 - reach || at.x > map.x1 + reach || at.z < map.z0 - reach || at.z > map.z1 + reach) continue;
      // (A lamp out just now still has its place: its light is read as it is each frame.)
      lamps.push({ light, x: at.x, y: at.y, z: at.z, distance: reach, decay: light.decay, base: Math.max(light.intensity, 10) });
    }
    const near = (b: Aabb): boolean => b.maxX > map.x0 - SKY_FAR && b.minX < map.x1 + SKY_FAR && b.maxZ > map.z0 - SKY_FAR && b.minZ < map.z1 + SKY_FAR;
    const boxes = [...this.boxes.filter(near), ...(map.also ?? [])];
    const grid = new ProbeGrid(map, lamps, new Walls(boxes), new Walls(boxes, (b) => !b.unseen));
    this.grids.set(name, grid);
    this.lamps.set(name, lamps);
    this.target.set(grid, { lamps: new Float32Array(lamps.length), sky: 1 });
    this.took[name] = 0;
    this.soon();
  }

  get ready(): boolean {
    return [...this.grids.values()].every((g) => g.done);
  }

  get count(): number {
    return [...this.grids.values()].reduce((n, g) => n + g.count, 0);
  }

  /** Lays what is left, for up to `ms`. */
  work(ms: number): void {
    for (const [name, g] of this.grids) {
      if (g.done) continue;
      const from = performance.now();
      g.bake(from + ms);
      this.took[name] += performance.now() - from;
      return;
    }
  }

  private soon(): void {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.work(6);
      if (!this.ready) this.soon();
    }, 4);
  }

  /** Everyone's light where he stands. `outdoors`: false in the rooms, whose lamps are all real. */
  update(dt: number, outdoors: boolean, camera?: THREE.Camera): void {
    if (camera) eye.setFromMatrixPosition(camera.matrixWorld);
    const ease = 1 - Math.exp(-EASE * dt);
    for (const p of people) {
      if (!p.root.visible || !p.root.parent) continue;
      this.place(p);
      if (camera && at.distanceToSquared(eye) > FAR * FAR) continue;
      let grid: ProbeGrid | null = null;
      if (outdoors && this.enabled) for (const g of this.grids.values()) if (g.done && g.holds(at.x, at.z)) grid = g;
      if (!grid) {
        if (p.lit) this.dark(p);
        continue;
      }
      this.light(p, grid, ease);
    }
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const p of people) this.dark(p);
  }

  /** Where his feet are, into `at`. */
  private place(p: Person): void {
    p.root.getWorldPosition(at);
    if (!p.hips) {
      p.hips = null;
      p.root.traverse((o) => {
        const sk = (o as THREE.SkinnedMesh).skeleton as THREE.Skeleton | undefined;
        if (!p.hips && sk) p.hips = sk.bones[0];
      });
    }
    if (!p.hips) return;
    const e = p.hips.matrixWorld.elements;
    if (!e[12] && !e[14]) return; // not posed yet
    at.x = e[12];
    at.z = e[14];
    if (e[13] < at.y - 1) at.y = e[13]; // he went over the edge
  }

  private light(p: Person, grid: ProbeGrid, ease: number): void {
    const lamps = this.lamps.get(grid.map.name) ?? [];
    const target = this.target.get(grid) as Reach;
    let k = ease;
    if (p.grid !== grid) {
      p.grid = grid;
      p.reach.lamps = new Float32Array(lamps.length);
      k = 1;
    } else if (!(p.last.distanceToSquared(at) < JUMP * JUMP)) k = 1;
    p.last.copy(at);
    // (With no probe to go by he keeps what he had: a step inside something, a leap.)
    if (grid.read(at.x, at.y, at.z, target)) {
      for (let i = 0; i < lamps.length; i++) p.reach.lamps[i] += (target.lamps[i] - p.reach.lamps[i]) * k;
      p.reach.sky += (target.sky - p.reach.sky) * k;
    }
    sum.fill(0);
    const y = at.y + CHEST;
    for (let i = 0; i < lamps.length; i++) {
      const seen = p.reach.lamps[i];
      const l = lamps[i];
      const now = l.light.intensity;
      if (seen < 0.004 || now <= 0) continue;
      const c = l.light.color;
      const dx = l.x - at.x;
      const dy = l.y - y;
      const dz = l.z - at.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      const straight = STRAIGHT * now * seen * (1 - this.real(l.light)) * falloff(d, l.distance, l.decay);
      if (straight > 0) addLight(sum, dx / d, dy / d, dz / d, straight * c.r, straight * c.g, straight * c.b);
      const up = l.y - at.y;
      if (up <= 0.2) continue;
      const f = Math.hypot(dx, up, dz);
      const back = now * seen * falloff(f, l.distance, l.decay) * (up / f) * GROUND;
      addFloor(sum, back * c.r, back * c.g, back * c.b);
    }
    for (let i = 0; i < 9; i++) p.light.sh.value[i].set(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2]);
    p.light.sky.value = SKY_FLOOR + (1 - SKY_FLOOR) * p.reach.sky;
    p.lit = true;
  }

  private dark(p: Person): void {
    for (const v of p.light.sh.value) v.set(0, 0, 0);
    p.light.sky.value = 1;
    p.lit = false;
    p.grid = null;
  }
}
