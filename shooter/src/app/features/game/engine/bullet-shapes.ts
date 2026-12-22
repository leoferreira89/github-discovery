import * as THREE from 'three';
import { loft } from './body-shape';
import type { Aabb } from './collision';
import { lowOf } from './index-lod';

/**
 * What a bullet hits (2026-12-22; the user: "when i shoot and theres an object in front (ex: cars), the bullet hits a
 * transparent wall"). For walking and for sight every solid thing is one upright box, and shots were traced against the
 * same boxes: over a car's bonnet they stopped in the air. Here a shot that meets the box of a car, a crate, a chair goes
 * on to the triangles drawn in it, and past it if it meets none.
 *
 * - The triangles are read off the drawn scene itself, so a new prop needs nothing. It is done near Thomas, a
 *   millisecond a frame; until a box is done, it stops a shot as it always did.
 * - Walls, fences, buildings and the maps' edges stay boxes, as does a prop that fills its box, or one with a person in it.
 * - Traffic, which had nothing a bullet could hit, is met by its own shape where it is.
 */

/** A shape reaches this far past its box (m): a mirror, a bumper. */
const PAD = 0.12;
/** Bigger than this (m), a box is a building or a run of wall. */
const MAX_SIDE = 9.5;
const MAX_TALL = 6;
/** Boxes this near Thomas (m) get their shapes. */
const REACH = 80;
/** Milliseconds a frame spent on it. */
const BUDGET = 1;
/** A box filled this much from every side is its own shape; one with less than the other in it isn't all there yet. */
const FULL = 0.97;
const EMPTY = 0.05;
/** Triangles to a bundle with bounds of its own. */
const BUNDLE = 32;
/** A place with more triangles than this is forgotten when he leaves it. */
const KEEP = 120_000;
/** Side of a cell of the boxes' lookup (m). */
const CELL = 4;

export interface ShotHit extends THREE.Intersection {
  /** On what is drawn there, not on a box round it: a hole can stay in it. */
  exact?: boolean;
}

/** Whether a box is a thing that may leave room round itself, not a wall. */
export function isProp(b: Aabb): boolean {
  if (b.unseen || b.sky) return false;
  const [x, y, z] = [b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ];
  const long = Math.max(x, z);
  if (long > MAX_SIDE || y > MAX_TALL) return false;
  return !(Math.min(x, z) <= 0.45 && y >= 1.8 && long >= 1); // a wall, a fence, a door
}

const meet = { t: 0, x: 0, y: 0, z: 0 };

/** Triangles in bundles: nine numbers each, both faces solid. */
export class Triangles {
  private at = new Float32Array(0);
  private bounds = new Float32Array(0);

  constructor(points: readonly number[] = []) {
    if (points.length) for (const _ of this.fill(points)) void _;
  }

  /** Takes its triangles in; it may stop on the way (a bar counter has fifty thousand). */
  *fill(points: readonly number[]): Generator<void> {
    const n = Math.floor(points.length / 9);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n * 9; i++) {
      const v = points[i];
      const k = i % 3;
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
      if (i % 36000 === 35999) yield;
    }
    // Neighbours go in the same bundle: in order of the cell each one's middle is in, along a Z curve (a counting sort).
    const keys = new Uint16Array(n);
    const starts = new Uint32Array(32769);
    for (let t = 0; t < n; t++) {
      let key = 0;
      for (let k = 0; k < 3; k++) {
        const mid = (points[t * 9 + k] + points[t * 9 + 3 + k] + points[t * 9 + 6 + k]) / 3;
        const c = Math.min(31, Math.floor(((mid - lo[k]) / Math.max(1e-6, hi[k] - lo[k])) * 32));
        for (let bit = 0; bit < 5; bit++) key |= ((c >> bit) & 1) << (bit * 3 + k);
      }
      keys[t] = key;
      starts[key + 1]++;
      if (t % 2000 === 1999) yield;
    }
    for (let k = 0; k < 32768; k++) starts[k + 1] += starts[k];
    const at = new Float32Array(n * 9);
    const bounds = new Float32Array(Math.ceil(n / BUNDLE) * 6);
    for (let i = 0; i < bounds.length; i++) bounds[i] = i % 6 < 3 ? Infinity : -Infinity;
    for (let t = 0; t < n; t++) {
      const i = starts[keys[t]]++;
      const b = Math.floor(i / BUNDLE) * 6;
      for (let k = 0; k < 9; k++) {
        const v = (at[i * 9 + k] = points[t * 9 + k]);
        const a = b + (k % 3);
        if (at[i * 9 + k] < bounds[a]) bounds[a] = v;
        if (at[i * 9 + k] > bounds[a + 3]) bounds[a + 3] = v;
      }
      if (t % 2000 === 1999) yield;
    }
    this.at = at;
    this.bounds = bounds;
  }

  get count(): number {
    return this.at.length / 9;
  }

  /** How far along the ray the last hit was (m). */
  get met(): number {
    return meet.t;
  }

  /** The first triangle between `near` and `far` along the ray: into `meet` (its distance, and its normal toward the ray). */
  cast(o: THREE.Vector3, d: THREE.Vector3, near: number, far: number): boolean {
    const { at, bounds } = this;
    let best = far;
    let found = -1;
    for (let b = 0; b < bounds.length / 6; b++) {
      if (!within(o, d, bounds, b * 6, near, best)) continue;
      const end = Math.min(at.length, (b + 1) * BUNDLE * 9);
      for (let i = b * BUNDLE * 9; i < end; i += 9) {
        // Möller and Trumbore's.
        const ax = at[i], ay = at[i + 1], az = at[i + 2];
        const ux = at[i + 3] - ax, uy = at[i + 4] - ay, uz = at[i + 5] - az;
        const vx = at[i + 6] - ax, vy = at[i + 7] - ay, vz = at[i + 8] - az;
        const px = d.y * vz - d.z * vy, py = d.z * vx - d.x * vz, pz = d.x * vy - d.y * vx;
        const det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-12) continue;
        const sx = o.x - ax, sy = o.y - ay, sz = o.z - az;
        const u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
        const v = (d.x * qx + d.y * qy + d.z * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const t = (vx * qx + vy * qy + vz * qz) / det;
        if (t < near || t >= best) continue;
        best = t;
        found = i;
      }
    }
    if (found < 0) return false;
    const i = found;
    const ux = at[i + 3] - at[i], uy = at[i + 4] - at[i + 1], uz = at[i + 5] - at[i + 2];
    const vx = at[i + 6] - at[i], vy = at[i + 7] - at[i + 1], vz = at[i + 8] - at[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const s = (nx * d.x + ny * d.y + nz * d.z > 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
    meet.t = best;
    meet.x = nx * s;
    meet.y = ny * s;
    meet.z = nz * s;
    return true;
  }
}

/** Whether the ray is inside the bounds at `b[i..i+5]` (least, then most) anywhere between `near` and `far`. */
function within(o: THREE.Vector3, d: THREE.Vector3, b: Float32Array, i: number, near: number, far: number): boolean {
  let t0 = near;
  let t1 = far;
  for (let k = 0; k < 3; k++) {
    const p = k === 0 ? o.x : k === 1 ? o.y : o.z;
    const v = k === 0 ? d.x : k === 1 ? d.y : d.z;
    if (Math.abs(v) < 1e-9) {
      if (p < b[i + k] || p > b[i + 3 + k]) return false;
      continue;
    }
    const a = (b[i + k] - p) / v;
    const c = (b[i + 3 + k] - p) / v;
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
    if (t0 > t1) return false;
  }
  return true;
}

/** Where the ray goes into a box from outside, into `meet`; false if it misses it, or starts inside. */
function enter(o: THREE.Vector3, d: THREE.Vector3, b: Aabb, near: number, far: number): boolean {
  let t0 = -Infinity;
  let t1 = Infinity;
  let axis = 0;
  for (let k = 0; k < 3; k++) {
    const p = k === 0 ? o.x : k === 1 ? o.y : o.z;
    const v = k === 0 ? d.x : k === 1 ? d.y : d.z;
    const lo = k === 0 ? b.minX : k === 1 ? b.minY : b.minZ;
    const hi = k === 0 ? b.maxX : k === 1 ? b.maxY : b.maxZ;
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const a = Math.min((lo - p) / v, (hi - p) / v);
    if (a > t0) {
      t0 = a;
      axis = k;
    }
    t1 = Math.min(t1, Math.max((lo - p) / v, (hi - p) / v));
  }
  if (t0 > t1 || t0 < near || t0 > far) return false;
  meet.t = t0;
  meet.x = axis === 0 ? -Math.sign(d.x) : 0;
  meet.y = axis === 1 ? -Math.sign(d.y) : 0;
  meet.z = axis === 2 ? -Math.sign(d.z) : 0;
  return true;
}

/** Drawn, opaque and still there: what stops a bullet. (Glass, glows, puddles and cut-out wire don't.) */
function stops(m: THREE.Material | undefined): boolean {
  return !!m && m.visible && !m.transparent && m.alphaTest === 0 && !(m as THREE.ShaderMaterial).isShaderMaterial && m.colorWrite;
}

/** Calls `each` with the corners of every triangle of `mesh` (as `matrix` puts them); it may stop between any two. */
function* corners(mesh: THREE.Mesh, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, each: (p: Float64Array) => void): Generator<void> {
  const pos = geometry.getAttribute('position');
  if (!pos) return;
  const index = geometry.index;
  const e = matrix.elements;
  const p = new Float64Array(9);
  const all = index ? index.count : pos.count;
  const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
  let done = 0;
  for (const g of groups) {
    if (!stops(Array.isArray(mesh.material) ? mesh.material[g.materialIndex ?? 0] : mesh.material)) continue;
    const from = Math.max(g.start, geometry.drawRange.start);
    const to = Math.min(all, g.start + g.count, geometry.drawRange.start + geometry.drawRange.count);
    for (let i = from; i + 2 < to; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = index ? index.getX(i + k) : i + k;
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        p[k * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        p[k * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        p[k * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
      each(p);
      if (++done % 512 === 0) yield;
    }
  }
}

/** Marks what won't stay where it is (traffic, a loose crate): no box takes it for its own shape. */
export function marksAsMoving(root: THREE.Object3D): void {
  root.userData['moves'] = true;
}

/** Something that goes about (a car in traffic): its root, moved and turned but not scaled, and what it is drawn as. */
export interface MovingThing {
  root: THREE.Object3D;
  /** How far it reaches from its root (m). */
  radius: number;
}

export class BulletShapes {
  /** A box's shape; null: the box itself. Not in here: not looked at yet. */
  private readonly shapes = new Map<Aabb, Triangles | null>();
  private readonly bodies = new WeakMap<THREE.Object3D, Triangles>();
  private readonly sorted = new WeakMap<readonly THREE.Object3D[], { boxes: { proxy: THREE.Object3D; box: Aabb; prop: boolean }[]; rest: THREE.Object3D[] }>();
  private job: Generator<void> | null = null;
  private jobFor: readonly THREE.Object3D[] | null = null;
  private unread: Aabb[] = [];
  private readonly lookedFrom = new THREE.Vector3(Infinity, 0, 0);
  private readonly raycaster = new THREE.Raycaster();

  constructor(
    /** The drawn world. */
    private readonly world: THREE.Object3D,
    private readonly moving: () => readonly MovingThing[] = () => [],
    /** Told a car's body once it is read, in convex solids (body-shape.ts): what he stands on. */
    private readonly onBody?: (box: Aabb, solids: readonly Float32Array[]) => void,
  ) {}

  /** Once a frame: a little more of the shapes near `at`. `colliders`: what is solid where he is (arena.activeColliders). */
  update(at: THREE.Vector3, colliders: readonly THREE.Object3D[], budget = BUDGET): void {
    if (this.jobFor !== colliders) {
      // Through a door: a furnished room's shapes are let go (a bar's are 15 MB); the street's, light ones, are kept.
      this.job = null;
      const left = this.jobFor ? this.sort(this.jobFor).boxes : [];
      if (left.reduce((n, { box }) => n + (this.shapes.get(box)?.count ?? 0), 0) > KEEP) for (const { box } of left) this.shapes.delete(box);
    }
    if (!this.job) {
      if (this.jobFor === colliders && this.lookedFrom.distanceTo(at) < (this.missing(at) ? 4 : REACH / 4)) return;
      this.jobFor = colliders;
      this.lookedFrom.copy(at);
      this.job = this.build(at.clone(), colliders);
    }
    const until = performance.now() + budget;
    while (performance.now() < until) {
      if (!this.job.next().done) continue;
      this.job = null;
      return;
    }
  }

  /**
   * The first thing a shot from `origin` along `dir` meets: `colliders` (the boxes by the shapes in them), then `also`
   * (men, loose props: their meshes as they are).
   */
  cast(origin: THREE.Vector3, dir: THREE.Vector3, near: number, far: number, colliders: readonly THREE.Object3D[], also: readonly THREE.Object3D[] = []): ShotHit | undefined {
    const { boxes, rest } = this.sort(colliders);
    this.raycaster.set(origin, dir);
    this.raycaster.near = near;
    this.raycaster.far = far;
    let hit: ShotHit | undefined = this.raycaster.intersectObjects(rest as THREE.Object3D[], false)[0];
    if (also.length) {
      const other = this.raycaster.intersectObjects(also as THREE.Object3D[], false)[0];
      if (other && (!hit || other.distance < hit.distance)) hit = other;
    }
    for (const { proxy, box, prop } of boxes) {
      const shape = prop ? this.shapes.get(box) : null;
      const reach = hit?.distance ?? far;
      if (shape) {
        if (!shape.cast(origin, dir, near, reach)) continue;
      } else if (!enter(origin, dir, box, near, reach)) continue;
      // The proxy is a unit box scaled to size: its normal is given so that turning it by the matrix gives the real one.
      const s = proxy.scale;
      hit = this.hitOn(proxy, origin, dir, new THREE.Vector3(meet.x / s.x, meet.y / s.y, meet.z / s.z).normalize(), !!shape);
    }
    for (const m of this.moving()) {
      if (!m.root.visible) continue;
      const c = local.setFromMatrixPosition(m.root.matrixWorld).sub(origin);
      const along = c.dot(dir);
      const reach = hit?.distance ?? far;
      if (along < near - m.radius || along > reach + m.radius || c.lengthSq() - along * along > m.radius * m.radius) continue;
      inverse.copy(m.root.matrixWorld).invert();
      if (!this.bodyOf(m.root).cast(local.copy(origin).applyMatrix4(inverse), localDir.copy(dir).transformDirection(inverse), near, reach)) continue;
      hit = this.hitOn(m.root, origin, dir, new THREE.Vector3(meet.x, meet.y, meet.z), false);
    }
    return hit;
  }

  /** How many boxes have a shape, how many stay boxes, and the shapes' triangles. */
  get stats(): { shaped: number; solid: number; triangles: number } {
    let [shaped, triangles] = [0, 0];
    for (const s of this.shapes.values()) if (s) [shaped, triangles] = [shaped + 1, triangles + s.count];
    return { shaped, solid: this.shapes.size - shaped, triangles };
  }

  /** Whether something close to him had nothing drawn in it when it was looked at (a flat upstairs, hidden from the street). */
  private missing(at: THREE.Vector3): boolean {
    return this.unread.some((b) => Math.hypot((b.minX + b.maxX) / 2 - at.x, b.minY - at.y, (b.minZ + b.maxZ) / 2 - at.z) < 12);
  }

  private hitOn(object: THREE.Object3D, o: THREE.Vector3, d: THREE.Vector3, normal: THREE.Vector3, exact: boolean): ShotHit {
    return { distance: meet.t, point: o.clone().addScaledVector(d, meet.t), object, face: { a: 0, b: 0, c: 0, normal, materialIndex: 0 }, exact };
  }

  private sort(colliders: readonly THREE.Object3D[]): { boxes: { proxy: THREE.Object3D; box: Aabb; prop: boolean }[]; rest: THREE.Object3D[] } {
    let s = this.sorted.get(colliders);
    if (!s) {
      s = { boxes: [], rest: [] };
      for (const o of colliders) {
        const box = o.userData['box'] as Aabb | undefined;
        if (box) s.boxes.push({ proxy: o, box, prop: isProp(box) });
        else s.rest.push(o);
      }
      this.sorted.set(colliders, s);
    }
    return s;
  }

  /** A moving thing's own triangles, about its root (its far twin's, if it has one). */
  private bodyOf(root: THREE.Object3D): Triangles {
    let t = this.bodies.get(root);
    if (!t) {
      const points: number[] = [];
      inverse.copy(root.matrixWorld).invert();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const _ of corners(mesh, lowOf(mesh.geometry) ?? mesh.geometry, new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld), (p) => points.push(...p))) void _;
      });
      this.bodies.set(root, (t = new Triangles(points)));
    }
    inverse.copy(root.matrixWorld).invert();
    return t;
  }

  private *build(at: THREE.Vector3, colliders: readonly THREE.Object3D[]): Generator<void> {
    const todo: { box: Aabb; points: number[]; person: boolean }[] = [];
    const near = new THREE.Box3();
    for (const { box, prop } of this.sort(colliders).boxes) {
      if (!prop || this.shapes.has(box)) continue;
      if (Math.hypot(Math.max(box.minX - at.x, 0, at.x - box.maxX), Math.max(box.minZ - at.z, 0, at.z - box.maxZ)) > REACH) continue;
      todo.push({ box, points: [], person: false });
      near.expandByPoint(local.set(box.minX - PAD, box.minY - PAD, box.minZ - PAD)).expandByPoint(local.set(box.maxX + PAD, box.maxY + PAD, box.maxZ + PAD));
    }
    this.unread = [];
    if (!todo.length) return;
    const cells = new Map<number, typeof todo>();
    const cell = (x: number, z: number): number => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
    for (const t of todo) {
      for (let x = Math.floor((t.box.minX - PAD) / CELL); x <= Math.floor((t.box.maxX + PAD) / CELL); x++) {
        for (let z = Math.floor((t.box.minZ - PAD) / CELL); z <= Math.floor((t.box.maxZ + PAD) / CELL); z++) {
          const k = x * 65536 + z;
          const c = cells.get(k);
          if (c) c.push(t);
          else cells.set(k, [t]);
        }
      }
    }
    const meshes: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (!o.visible || o.userData['moves']) return;
      if ((o as THREE.Mesh).isMesh && o.layers.isEnabled(0)) meshes.push(o as THREE.Mesh);
      for (const c of o.children) visit(c);
    };
    visit(this.world);
    yield;

    const add = (p: Float64Array): void => {
      const x0 = Math.min(p[0], p[3], p[6]), x1 = Math.max(p[0], p[3], p[6]);
      const y0 = Math.min(p[1], p[4], p[7]), y1 = Math.max(p[1], p[4], p[7]);
      const z0 = Math.min(p[2], p[5], p[8]), z1 = Math.max(p[2], p[5], p[8]);
      if (x1 < near.min.x || x0 > near.max.x || z1 < near.min.z || z0 > near.max.z || y1 < near.min.y || y0 > near.max.y) return;
      const seen = new Set<unknown>();
      for (let x = Math.floor(Math.max(x0, near.min.x) / CELL); x <= Math.floor(Math.min(x1, near.max.x) / CELL); x++) {
        for (let z = Math.floor(Math.max(z0, near.min.z) / CELL); z <= Math.floor(Math.min(z1, near.max.z) / CELL); z++) {
          for (const t of cells.get(x * 65536 + z) ?? []) {
            const b = t.box;
            if (x1 < b.minX - PAD || x0 > b.maxX + PAD || z1 < b.minZ - PAD || z0 > b.maxZ + PAD || y0 > b.maxY + PAD) continue;
            if (y1 < b.minY + 0.04) continue; // the ground it stands on
            // A wall behind it, or a floor, reaching well out of it: its own box stops the shot.
            if (x1 - x0 > b.maxX - b.minX + 1 || z1 - z0 > b.maxZ - b.minZ + 1 || y1 - y0 > b.maxY - b.minY + 1) continue;
            if (seen.has(t)) continue;
            seen.add(t);
            for (let k = 0; k < 9; k++) t.points.push(p[k]);
          }
        }
      }
    };

    const bounds = new THREE.Box3();
    const matrix = new THREE.Matrix4();
    for (const mesh of meshes) {
      if ((mesh as unknown as THREE.BatchedMesh).isBatchedMesh) continue; // the far city's
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        // Somebody sitting in it, or behind its counter: the box round them stands.
        const hips = (mesh as THREE.SkinnedMesh).skeleton.bones[0];
        if (!hips) continue;
        local.setFromMatrixPosition(hips.matrixWorld);
        for (const t of cells.get(cell(local.x, local.z)) ?? []) {
          const b = t.box;
          if (local.x > b.minX && local.x < b.maxX && local.z > b.minZ && local.z < b.maxZ && local.y > b.minY && local.y < b.maxY + 0.6) t.person = true;
        }
        continue;
      }
      if (!(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(stops)) continue;
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingBox) continue;
      const many = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
      for (let i = 0; i < (many ? many.count : 1); i++) {
        if (many) {
          many.getMatrixAt(i, matrix);
          matrix.premultiply(mesh.matrixWorld);
        } else matrix.copy(mesh.matrixWorld);
        if (!bounds.copy(g.boundingBox).applyMatrix4(matrix).intersectsBox(near)) continue;
        // Its own triangles, but a car's far twin: a centimetre or two off, a sixth of the size.
        yield* corners(mesh, lowOf(g) ?? g, matrix, add);
      }
      yield;
    }

    for (const t of todo) {
      if (t.person) {
        this.shapes.set(t.box, null);
        continue;
      }
      const shape = new Triangles();
      yield* shape.fill(t.points);
      t.points = [];
      yield;
      const filled = fill(shape, t.box);
      if (filled.most >= EMPTY) this.shapes.set(t.box, filled.least >= FULL ? null : shape);
      // Hardly anything there: hidden just now, or drawn some other way. It stays a box, and is looked at again later.
      else this.unread.push(t.box);
      yield;
      if (t.box.body && this.onBody && filled.most >= EMPTY) this.onBody(t.box, yield* loft(shape, t.box));
    }
  }
}

const local = new THREE.Vector3();
const localDir = new THREE.Vector3();
const inverse = new THREE.Matrix4();

/** How much of a box its shape stops, seen along the street and across it: the lesser and the greater of the two (0..1). */
export function fill(shape: Triangles, b: Aabb): { least: number; most: number } {
  const n = 9;
  const o = new THREE.Vector3();
  const d = new THREE.Vector3();
  const share = [0, 1].map((side) => {
    let hits = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const y = b.minY + ((j + 0.5) / n) * (b.maxY - b.minY);
        const k = (i + 0.5) / n;
        if (side) {
          o.set(b.minX - PAD, y, b.minZ + k * (b.maxZ - b.minZ));
          d.set(1, 0, 0);
        } else {
          o.set(b.minX + k * (b.maxX - b.minX), y, b.minZ - PAD);
          d.set(0, 0, 1);
        }
        if (shape.cast(o, d, 0, (side ? b.maxX - b.minX : b.maxZ - b.minZ) + PAD * 2)) hits++;
      }
    }
    return hits / (n * n);
  });
  return { least: Math.min(...share), most: Math.max(...share) };
}
