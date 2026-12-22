import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ResourceBag } from '../kit';
import {
  cityLamps,
  EL,
  FOG_K,
  groundAt,
  LAMP_H,
  LAMP_REACH,
  laneOf,
  lin,
  NEAR_ROUNDS,
  O,
  OWN_GROUND,
  PARKED,
  RIVER,
  rng,
  streetAt,
  STREETS_EW,
  streetPieces,
  subtract,
  TRAM,
  trafficRounds,
  walkRounds,
  X,
  type CityLamp,
  type Rect,
  type Round,
} from './whitlock-city-plan';
import { WX } from './whitlock-layout';

/**
 * The city's street level round the Whitlock (2026-12-21; the user, from the roofs: "some streets can still be seen
 * without any roads or sidewalks or cars, people"). Every street of the skyline's plan gets its wet asphalt, its granite
 * kerbs and flagged pavements, the crossings' white lines, a streetcar's tracks down the wide avenue, manholes, the lamps'
 * pools and their streaks in the wet; cast-iron lamp posts, hydrants, mailboxes and newsstands on the near ones; and on
 * them the night's life: cars on their rounds with their lamps lit (the painted cars of the fleet near the map, a low
 * one further off), a bus, two streetcars up and down the avenue, the El's trains, people walking the pavements (most
 * under umbrellas: it rains on night two).
 *
 * Performance (the user's rule: as light as possible):
 * - all of it, ground, furniture and everything that moves, is ONE BatchedMesh in one shader: one draw. The ground and
 *   the furniture are one instance; every car, walker, streetcar and train car one more, the frustum culling each;
 * - the cars and walkers near the camera (45 m, 32 m) are drawn as the real models, the rest as low ones (the LOD is a
 *   geometry swap per instance, no new draw); past 180 m they are not drawn at all;
 * - the road's look (asphalt, kerbs, flags, lines, tracks, the lamps' pools and reflections) is the shader's, from the
 *   piece's own street (vertex attributes): a few thousand triangles for every street out to the horizon;
 * - the cars' lamps (flares, the beams' light on the road) are one instanced additive draw;
 * - per frame: one matrix (and a colour: the lamps' light where it is) per instance, nothing allocated.
 * No real lights, nothing casting or taking shadows.
 */

const Z4: readonly number[] = [0, 0, 0, 0];
/** Shading kinds (aKind): the ground's, then the solids'. */
const K = { stretch: 0, crossing: 1, yard: 2, water: 3, solid: 10, glow: 11, paint: 12, glass: 13, model: 15 } as const;

/** The lamp posts are built within this of O (further, only their glow: the skyline's). */
const NEAR_POSTS = 95;
/** Real models within these of the camera (and back out a little further: no flicker at the line). */
const CAR_NEAR = 45;
/** And no more than this many of the painted cars at once (the nearest): each is 1.1-1.6k triangles. */
const CARS_NEAR_MAX = 3;
const PED_NEAR = 32;
/** Not drawn past this from the camera (in the fog). */
const HIDE_FAR = 180;
/** The painted cars' far-LODs (tools/traffic_lods.cjs). */
const TRAFFIC_MODELS = ['sedan', 'coupe', 'taxi', 'wagon'] as const;
const trafficUrl = (n: string): string => `models/hy/whitlock/traffic_${n}.glb`;
/** Room kept in the batch for each painted car (the largest is under 1.7k triangles). */
const MODEL_VERTS = 2600;
const MODEL_INDEX = 6000;

// ---------------------------------------------------------------- geometry

/** Geometry in the street shader's layout: position, normal, colour, kind, two vec4s (the street; a limb's swing). */
class Geo {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly kind: number[] = [];
  readonly a: number[] = [];
  readonly b: number[] = [];
  readonly idx: number[] = [];
  /** The transform for what is added next (null: as given). */
  m: THREE.Matrix4 | null = null;
  private readonly nm = new THREE.Matrix3();
  private readonly v = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();

  private vert(p: readonly number[], n: readonly number[], c: readonly number[], kind: number, A: readonly number[], B: readonly number[]): number {
    this.v.set(p[0], p[1], p[2]);
    if (this.m) this.v.applyMatrix4(this.m);
    this.pos.push(this.v.x, this.v.y, this.v.z);
    this.v.set(n[0], n[1], n[2]);
    if (this.m) this.v.applyMatrix3(this.nm.getNormalMatrix(this.m));
    this.v.normalize();
    this.nrm.push(this.v.x, this.v.y, this.v.z);
    this.col.push(c[0], c[1], c[2]);
    this.kind.push(kind);
    this.a.push(A[0], A[1], A[2], A[3]);
    this.b.push(B[0], B[1], B[2], B[3]);
    return this.pos.length / 3 - 1;
  }

  /** A quad a-b-c-d (wound to face n, whichever way it was given). */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], n: readonly number[], col: readonly number[], kind: number, A = Z4, B = Z4): void {
    this.e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const flip = this.e1.cross(this.e2).dot(this.v.set(n[0], n[1], n[2])) < 0;
    const i = [a, b, c, d].map((p) => this.vert(p, n, col, kind, A, B));
    if (flip) this.idx.push(i[0], i[2], i[1], i[0], i[3], i[2]);
    else this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  /** A triangle a-b-c (wound to face n). */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], n: readonly number[], col: readonly number[], kind: number, A = Z4): void {
    this.e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const flip = this.e1.cross(this.e2).dot(this.v.set(n[0], n[1], n[2])) < 0;
    const i = [a, b, c].map((p) => this.vert(p, n, col, kind, A, Z4));
    if (flip) this.idx.push(i[0], i[2], i[1]);
    else this.idx.push(i[0], i[1], i[2]);
  }

  /** A box round (cx, cy, cz), size sx × sy × sz; no bottom unless asked. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: readonly number[], kind: number, A = Z4, bottom = false): void {
    const [x0, x1, y0, y1, z0, z1] = [cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, kind, A);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], col, kind, A);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], col, kind, A);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col, kind, A);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], col, kind, A);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col, kind, A);
  }

  /** An upright prism round (cx, cz), `sides` faces, radius r0 at y0 to r1 at y1 (z squashed by sz); a lid if asked. */
  prism(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, col: readonly number[], kind: number, lid = false, A = Z4, sz = 1): void {
    const at = (k: number, r: number, y: number): number[] => {
      const a = (k / sides) * Math.PI * 2 + Math.PI / sides;
      return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r * sz];
    };
    for (let k = 0; k < sides; k++) {
      const am = ((k + 0.5) / sides) * Math.PI * 2 + Math.PI / sides;
      const n = [Math.cos(am), (r0 - r1) / Math.max(0.01, y1 - y0), Math.sin(am) / sz];
      this.quad(at(k, r0, y0), at(k + 1, r0, y0), at(k + 1, r1, y1), at(k, r1, y1), n, col, kind, A);
      if (lid) this.tri(at(k, r1, y1), at(k + 1, r1, y1), [cx, y1, cz], [0, 1, 0], col, kind, A);
    }
  }

  /** A cone (a canopy, a cap): rim radius r at y0, its point at y1; `under` its underside too. */
  cone(cx: number, cz: number, y0: number, y1: number, r: number, sides: number, col: readonly number[], kind: number, under = false, underCol = col): void {
    const at = (k: number): number[] => {
      const a = (k / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r];
    };
    const top = [cx, y1, cz];
    for (let k = 0; k < sides; k++) {
      const am = ((k + 0.5) / sides) * Math.PI * 2;
      this.tri(at(k), at(k + 1), top, [Math.cos(am) * (y1 - y0), r, Math.sin(am) * (y1 - y0)], col, kind);
      if (under) this.tri(at(k), at(k + 1), [cx, y0 + (y1 - y0) * 0.6, cz], [0, -1, 0], underCol, kind);
    }
  }

  /** Another geometry's triangles (its own normals; its colours if `col` is 'vertex'). */
  mesh(g: THREE.BufferGeometry, col: readonly number[] | 'vertex', kind: number): void {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = col === 'vertex' ? g.getAttribute('color') : null;
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const cc = col === 'vertex' ? (c ? [c.getX(i), c.getY(i), c.getZ(i)] : [0.1, 0.1, 0.1]) : col;
      this.vert([p.getX(i), p.getY(i), p.getZ(i)], n ? [n.getX(i), n.getY(i), n.getZ(i)] : [0, 1, 0], cc, kind, Z4, Z4);
    }
    const idx = g.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) this.idx.push(base + idx.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.setAttribute('aA', new THREE.Float32BufferAttribute(this.a, 4));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Runs `f` with g's transform set to a turn (about y) and a place. */
function placed(g: Geo, x: number, y: number, z: number, ry: number, f: () => void): void {
  const prev = g.m;
  g.m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  f();
  g.m = prev;
}

// ---------------------------------------------------------------- the ground

/** Where the bluff falls to the river: its ground is cut every 3 m there, so the streets follow it down. */
const SLOPE = [-84, -16] as const;

function xSteps(x0: number, x1: number): number[] {
  const xs = [x0];
  if (x1 > SLOPE[0] && x0 < SLOPE[1]) {
    for (let x = Math.ceil(Math.max(x0, SLOPE[0]) / 3) * 3; x < Math.min(x1, SLOPE[1]); x += 3) if (x > x0 + 0.01) xs.push(x);
  }
  xs.push(x1);
  return xs;
}

/** A level piece of ground over a rect (local), on the hill's own height (+dy), in strips where it slopes. */
function ground(g: Geo, r: Rect, dy: number, kind: number, A: readonly number[], B: readonly number[], col: readonly number[] = [0, 0, 0]): void {
  const xs = xSteps(r[0], r[1]);
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i];
    const b = xs[i + 1];
    // Its heights from just inside it (at the river's edge the ground steps).
    const ya = groundAt(i === 0 ? a + 0.01 : a, 0) + dy;
    const yb = groundAt(i === xs.length - 2 ? b - 0.01 : b, 0) + dy;
    g.quad([X(a), ya, r[2]], [X(b), yb, r[2]], [X(b), yb, r[3]], [X(a), ya, r[3]], [0, 1, 0], col, kind, A, B);
  }
}

/** Our road over the map's pavements where a street meets its cross streets (their top is 0.12). */
const MAP_WALK = 0.135;

/** The extent the ground is laid over (a square round O, past the ring). */
const EXT = 218;

function buildGround(g: Geo): void {
  for (const p of streetPieces()) {
    if (p.b) ground(g, p.rect, 0, K.crossing, [1, p.a.c, p.a.road, p.a.tram ? 1 : 0], [0, p.b.c, p.b.road, p.ends]);
    else ground(g, p.rect, 0, K.stretch, [p.a.along === 'x' ? 0 : 1, p.a.c, p.a.road, p.a.w / 2], [p.s0, p.s1, p.lamps, p.a.tram ? 1 : 0]);
  }
  // Where our east-west streets meet the map's cross streets, their road carries on over the map's pavement (just
  // over it) to the map's road: no kerb across a street's mouth.
  for (const st of STREETS_EW) {
    if (Math.abs(st.c) > 46) continue;
    for (const [x0, x1] of [
      [-14, -12],
      [-3, -1],
      [89, 91],
      [100, 102],
    ] as const) {
      const r: Rect = [x0, x1, st.c - st.road, st.c + st.road];
      g.quad([X(x0), MAP_WALK, r[2]], [X(x1), MAP_WALK, r[2]], [X(x1), MAP_WALK, r[3]], [X(x0), MAP_WALK, r[3]], [0, 1, 0], [0, 0, 0], K.stretch, [0, st.c, st.road, st.w / 2], [x0 - 500, x0 - 400, 1, 0]);
    }
  }
  // Where the map's cross streets end in ours (z ±46), the step down off their pavements (12 cm) and road's crown, faced.
  const kerb = lin(0x6a6660);
  for (const z of [-46, 46]) {
    const n = [0, 0, Math.sign(z)];
    for (const [x0, x1] of [
      [-14, -12],
      [-3, -1],
      [89, 91],
      [100, 102],
    ] as const)
      g.quad([X(x0), 0, z], [X(x1), 0, z], [X(x1), 0.12, z], [X(x0), 0.12, z], n, kerb, K.solid);
    for (const c of [-7.5, 95.5]) {
      g.tri([X(c - 4.5), 0, z], [X(c), 0, z], [X(c), 0.06, z], n, kerb, K.solid);
      g.tri([X(c), 0, z], [X(c + 4.5), 0, z], [X(c), 0.06, z], n, kerb, K.solid);
    }
  }
  // Under the blocks, a yard's gravel a little down (it shows only where a lot is short of its street).
  const all: Rect = [O.x - EXT, O.x + EXT, O.z - EXT, O.z + EXT];
  const cut: Rect[] = [...OWN_GROUND, [RIVER.x0, RIVER.x1, -1000, 1000]];
  const rest = subtract(all, cut).filter((r) => r[1] - r[0] > 0.05 && r[3] - r[2] > 0.05);
  for (const r of rest) ground(g, r, -0.35, K.yard, Z4, Z4);
  // The river, and the stone of its quays from the water up to either bank.
  const z0 = O.z - EXT;
  const z1 = O.z + EXT;
  g.quad([X(RIVER.x0 - 1), RIVER.y, z0], [X(RIVER.x1 + 1), RIVER.y, z0], [X(RIVER.x1 + 1), RIVER.y, z1], [X(RIVER.x0 - 1), RIVER.y, z1], [0, 1, 0], [0, 0, 0], K.water);
  const quay = lin(0x55504a);
  for (const [x, n] of [
    [RIVER.x1, -1],
    [RIVER.x0, 1],
  ] as const) {
    const top = groundAt(x + n * 0.01, 0);
    g.quad([X(x), RIVER.y - 0.5, z0], [X(x), RIVER.y - 0.5, z1], [X(x), top, z1], [X(x), top, z0], [n, 0, 0], quay, K.solid);
    // Its coping and a rail along the edge.
    g.box(X(x + n * 0.25), top + 0.05, (z0 + z1) / 2, 0.5, 0.1, z1 - z0, lin(0x6a645c), K.solid);
    g.box(X(x + n * 0.1), top + 1.0, (z0 + z1) / 2, 0.06, 0.06, z1 - z0, lin(0x121314), K.solid);
  }
}

// ---------------------------------------------------------------- the furniture

const IRON = lin(0x141618);
const LANTERN = [1.0, 0.72, 0.42].map((v) => v * 2.4);

/** A cast-iron lamp post: its fluted foot, the post, the arm out over the kerb, the lantern and its cap. */
function lampPost(g: Geo, l: CityLamp): void {
  const y = groundAt(l.x, l.z);
  const x = X(l.x);
  const hx = X(l.hx);
  g.prism(x, l.z, y, y + 0.55, 0.17, 0.12, 6, IRON, K.solid);
  g.prism(x, l.z, y + 0.55, y + LAMP_H + 0.42, 0.085, 0.06, 6, IRON, K.solid);
  const len = Math.hypot(hx - x, l.hz - l.z);
  placed(g, (x + hx) / 2, y + LAMP_H + 0.38, (l.z + l.hz) / 2, Math.atan2(hx - x, l.hz - l.z), () => {
    g.box(0, 0, 0, 0.06, 0.06, len + 0.1, IRON, K.solid);
    // The brace under the arm.
    g.box(0, -0.2, -len * 0.2, 0.04, 0.04, len * 0.5, IRON, K.solid);
  });
  g.prism(hx, l.hz, y + LAMP_H - 0.22, y + LAMP_H + 0.16, 0.13, 0.2, 4, LANTERN, K.glow);
  g.quad([hx - 0.13, y + LAMP_H - 0.22, l.hz - 0.13], [hx + 0.13, y + LAMP_H - 0.22, l.hz - 0.13], [hx + 0.13, y + LAMP_H - 0.22, l.hz + 0.13], [hx - 0.13, y + LAMP_H - 0.22, l.hz + 0.13], [0, -1, 0], LANTERN, K.glow);
  g.cone(hx, l.hz, y + LAMP_H + 0.16, y + LAMP_H + 0.36, 0.27, 4, IRON, K.solid);
}

/** A fire hydrant at the kerb: its flange, the barrel, the bonnet, two nozzles. */
function hydrant(g: Geo, x: number, z: number): void {
  const y = groundAt(x, z);
  const red = lin(0x7a1a12);
  const wx = X(x);
  g.prism(wx, z, y, y + 0.07, 0.17, 0.16, 6, red, K.solid);
  g.prism(wx, z, y + 0.07, y + 0.58, 0.12, 0.11, 6, red, K.solid);
  g.cone(wx, z, y + 0.58, y + 0.72, 0.14, 6, red, K.solid);
  g.box(wx, y + 0.42, z, 0.38, 0.08, 0.08, lin(0x8a8478), K.solid);
}

/** A US mailbox (olive drab, 1946) on its two legs. */
function mailbox(g: Geo, x: number, z: number, ry: number): void {
  const y = groundAt(x, z);
  placed(g, X(x), y, z, ry, () => {
    const olive = lin(0x3a4430);
    g.box(0, 0.7, 0, 0.46, 0.66, 0.44, olive, K.solid);
    g.prism(0, 0, 1.03, 1.16, 0.25, 0.12, 6, olive, K.solid, true, Z4, 0.9);
    for (const sx of [-0.17, 0.17]) g.box(sx, 0.19, 0, 0.05, 0.38, 0.36, IRON, K.solid);
    g.quad([-0.12, 0.95, -0.225], [0.12, 0.95, -0.225], [0.12, 0.99, -0.225], [-0.12, 0.99, -0.225], [0, 0, -1], lin(0x0a0a0a), K.solid);
  });
}

/** A newsstand: the green box, its awning, the papers on the rack lit by its bulb. */
function newsstand(g: Geo, x: number, z: number, ry: number): void {
  const y = groundAt(x, z);
  placed(g, X(x), y, z, ry, () => {
    const green = lin(0x1f3a2a);
    g.box(0, 0.75, 0.15, 1.8, 1.5, 0.9, green, K.solid);
    g.box(0, 2.0, 0.15, 1.8, 1.0, 0.7, green, K.solid);
    g.box(0, 2.56, -0.1, 2.1, 0.08, 1.4, lin(0x5a1a16), K.solid);
    // The open front: the bulb-lit inside, the papers fanned on the counter.
    g.quad([-0.8, 1.55, -0.21], [0.8, 1.55, -0.21], [0.8, 2.45, -0.21], [-0.8, 2.45, -0.21], [0, 0, -1], [0.5, 0.32, 0.14], K.glow);
    const papers = [0xd8d0b8, 0xc8b88a, 0xe0dcd0, 0xb8a070, 0xd0c8b0];
    for (let i = 0; i < 5; i++) {
      const px = -0.7 + i * 0.35;
      g.quad([px, 1.42, -0.32], [px + 0.3, 1.42, -0.32], [px + 0.3, 1.52, -0.05], [px, 1.52, -0.05], [0, 0.94, -0.34], lin(papers[i]), K.solid);
    }
  });
}

/** The furniture: posts at every near lamp, a hydrant on most near stretches, mailboxes and newsstands at corners. */
function buildFurniture(g: Geo, lamps: readonly CityLamp[]): void {
  const r = rng(0xf1e7);
  for (const l of lamps) if (Math.hypot(l.x - O.x, l.z - O.z) < NEAR_POSTS) lampPost(g, l);
  for (const p of streetPieces()) {
    if (p.b) continue;
    const [x0, x1, z0, z1] = p.rect;
    if (Math.hypot((x0 + x1) / 2 - O.x, (z0 + z1) / 2 - O.z) > NEAR_POSTS - 10) continue;
    const len = p.s1 - p.s0;
    if (len < 14 || r() < 0.3) continue;
    // A hydrant at the kerb a third of the way along; on the longer ones a mailbox near the far end, the other side.
    const s = p.s0 + len * (0.28 + r() * 0.1);
    const t = (p.a.road + 0.26) * (r() < 0.5 ? -1 : 1);
    const [hx, hz] = p.a.along === 'x' ? [s, p.a.c + t] : [p.a.c + t, s];
    if (hx > x0 && hx < x1 && hz > z0 && hz < z1) hydrant(g, hx, hz);
    if (len > 30 && r() < 0.5) {
      const s2 = p.s1 - 3.5;
      const t2 = -Math.sign(t) * (p.a.road + 0.4);
      const [mx, mz] = p.a.along === 'x' ? [s2, p.a.c + t2] : [p.a.c + t2, s2];
      const ry = p.a.along === 'x' ? (t2 > 0 ? 0 : Math.PI) : t2 > 0 ? -Math.PI / 2 : Math.PI / 2;
      if (mx > x0 && mx < x1 && mz > z0 && mz < z1) mailbox(g, mx, mz, ry);
    }
  }
  // Newsstands on the wide avenues' pavements (2.5 m: room by the wall), facing the road.
  for (const [x, z, ry] of [
    [120.45, -52, Math.PI / 2],
    [120.45, 34, Math.PI / 2],
    [-30.45, -60, -Math.PI / 2],
    [-30.45, 30, -Math.PI / 2],
    [135.55, -8, -Math.PI / 2],
  ] as const)
    newsstand(g, x, z, ry);
}

// ---------------------------------------------------------------- what moves: the shapes

const GLASS = lin(0x0c1014);
const CHROME = lin(0x8a8c90);
const TYRE = lin(0x080808);
const HEAD = [1.0, 0.9, 0.7].map((v) => v * 3.0);
const TAIL = [1.0, 0.08, 0.04].map((v) => v * 2.2);

/** The low car: a 1940s fastback's side (fenders, hood, trunk, its arches) and greenhouse, extruded; front at −z. */
function farCar(): THREE.BufferGeometry {
  const g = new Geo();
  const L = 4.9;
  const h = L / 2;
  const wb = 2.9;
  const s = new THREE.Shape();
  const wr = 0.42;
  s.moveTo(h - 0.02, 0.34);
  s.lineTo(h + 0.02, 0.62);
  s.quadraticCurveTo(h - 0.05, 0.86, h - 0.45, 0.9);
  s.lineTo(0.75, 0.98);
  s.lineTo(-1.2, 0.98);
  s.quadraticCurveTo(-h + 0.15, 0.96, -h, 0.62);
  s.lineTo(-h + 0.02, 0.36);
  s.lineTo(-wb / 2 - wr, 0.3);
  s.absarc(-wb / 2, 0.36, wr, Math.PI, 0, true);
  s.lineTo(wb / 2 - wr, 0.3);
  s.absarc(wb / 2, 0.36, wr, Math.PI, 0, true);
  s.lineTo(h - 0.02, 0.34);
  const cab = new THREE.Shape();
  cab.moveTo(0.72, 0.97);
  cab.lineTo(0.22, 1.42);
  cab.quadraticCurveTo(-0.1, 1.5, -0.45, 1.48);
  cab.quadraticCurveTo(-0.95, 1.44, -1.25, 0.97);
  cab.lineTo(0.72, 0.97);
  const ex = (shape: THREE.Shape, depth: number): THREE.BufferGeometry => {
    const e = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 2 });
    e.translate(0, 0, -depth / 2);
    e.rotateY(Math.PI / 2);
    e.computeVertexNormals();
    return e;
  };
  const body = ex(s, 1.82);
  g.mesh(body, [1, 1, 1], K.paint);
  const glass = ex(cab, 1.5);
  g.mesh(glass, GLASS, K.glass);
  body.dispose();
  glass.dispose();
  // Tyres in the arches (their outer faces: the rest is under the body), the bumpers' faces and tops, the lamps.
  for (const z of [-wb / 2, wb / 2]) {
    for (const sx of [-0.85, 0.85]) g.quad([sx, 0, z - 0.36], [sx, 0, z + 0.36], [sx, 0.72, z + 0.36], [sx, 0.72, z - 0.36], [Math.sign(sx), 0, 0], TYRE, K.solid);
  }
  for (const sz of [-1, 1]) {
    const z = sz * (h + 0.06);
    g.quad([-0.93, 0.34, z], [0.93, 0.34, z], [0.93, 0.46, z], [-0.93, 0.46, z], [0, 0, sz], CHROME, K.solid);
    g.quad([-0.93, 0.46, z], [0.93, 0.46, z], [0.93, 0.46, z - sz * 0.12], [-0.93, 0.46, z - sz * 0.12], [0, 1, 0], CHROME, K.solid);
  }
  for (const sx of [-0.6, 0.6]) {
    g.quad([sx - 0.11, 0.62, -h - 0.03], [sx + 0.11, 0.62, -h - 0.03], [sx + 0.11, 0.8, -h - 0.03], [sx - 0.11, 0.8, -h - 0.03], [0, 0, -1], HEAD, K.glow);
    g.quad([sx - 0.08, 0.66, h + 0.03], [sx + 0.08, 0.66, h + 0.03], [sx + 0.08, 0.76, h + 0.03], [sx - 0.08, 0.76, h + 0.03], [0, 0, 1], TAIL, K.glow);
  }
  return g.geometry();
}

/** A painted car's LOD (traffic_*.glb) in the street shader's layout, its lamps added at its ends. */
function modelCar(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new Geo();
  if (!src.getAttribute('normal')) src.computeVertexNormals();
  g.mesh(src, 'vertex', K.model);
  src.computeBoundingBox();
  const b = src.boundingBox as THREE.Box3;
  const hw = (b.max.x - b.min.x) / 2;
  for (const sx of [-1, 1]) {
    const x = (b.max.x + b.min.x) / 2 + sx * (hw - 0.28);
    g.quad([x - 0.1, 0.62, b.min.z + 0.12], [x + 0.1, 0.62, b.min.z + 0.12], [x + 0.1, 0.8, b.min.z + 0.12], [x - 0.1, 0.8, b.min.z + 0.12], [0, 0, -1], HEAD, K.glow);
    g.quad([x - 0.07, 0.72, b.max.z - 0.08], [x + 0.07, 0.72, b.max.z - 0.08], [x + 0.07, 0.82, b.max.z - 0.08], [x - 0.07, 0.82, b.max.z - 0.08], [0, 0, 1], TAIL, K.glow);
  }
  return g.geometry();
}

/** The paint of a painted car (the mean of its brightest-coloured vertices), for its low LOD to wear far off. */
function paintOf(geo: THREE.BufferGeometry): THREE.Color {
  const c = geo.getAttribute('aCol');
  const k = geo.getAttribute('aKind');
  let r = 0;
  let gg = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < c.count; i++) {
    if (k.getX(i) !== K.model) continue;
    const cr = c.getX(i);
    const cg = c.getY(i);
    const cb = c.getZ(i);
    const mx = Math.max(cr, cg, cb);
    if (mx < 0.03 || mx - Math.min(cr, cg, cb) < 0.25 * mx) continue;
    r += cr;
    gg += cg;
    b += cb;
    n++;
  }
  return n > 20 ? new THREE.Color(r / n, gg / n, b / n) : new THREE.Color(0.05, 0.05, 0.06);
}

/**
 * A walker (front −z, 1.78 m in his hat): legs and arms that swing with his stride (aA: which limb, its pivot's
 * height, how far), the coat (tinted, aKind paint), the head and the hat; an umbrella up over him if `umbrella` (the
 * arm under it stays still).
 */
function walker(umbrella: boolean): THREE.BufferGeometry {
  const g = new Geo();
  const trousers = lin(0x16171a);
  const skin = lin(0x8a6a58);
  const hat = lin(0x1c1a18);
  for (const sx of [-1, 1]) {
    const A = [sx, 0.9, 0.42, 0];
    g.prism(sx * 0.09, 0, 0.07, 0.92, 0.075, 0.08, 4, trousers, K.solid, false, A);
    g.box(sx * 0.09, 0.04, -0.05, 0.11, 0.08, 0.27, lin(0x060606), K.solid, A);
  }
  g.prism(0, 0, 0.52, 1.44, 0.25, 0.2, 6, [1, 1, 1], K.paint, true, Z4, 0.72);
  for (const sx of [-1, 1]) {
    if (umbrella && sx > 0) {
      // The umbrella arm: up and forward to the handle.
      placed(g, 0.17, 1.28, -0.12, 0, () => g.box(0, 0, 0, 0.1, 0.32, 0.1, [1, 1, 1], K.paint));
      continue;
    }
    g.prism(sx * 0.25, 0, 0.8, 1.42, 0.055, 0.065, 4, [1, 1, 1], K.paint, false, [-sx * 2, 1.42, 0.32, 0]);
  }
  g.prism(0, 0, 1.44, 1.66, 0.085, 0.095, 6, skin, K.solid);
  g.prism(0, 0, 1.64, 1.665, 0.19, 0.19, 8, hat, K.solid, true);
  g.prism(0, 0, 1.665, 1.79, 0.11, 0.1, 6, hat, K.solid, true);
  if (umbrella) {
    g.box(0.12, 1.66, -0.12, 0.025, 0.8, 0.025, lin(0x2a2420), K.solid);
    g.cone(0.12, -0.12, 1.9, 2.12, 0.56, 8, [0.35, 0.35, 0.35], K.paint, true, lin(0x050505));
  }
  return g.geometry();
}

/** The same far off (past 32 m: a few pixels tall): legs that still swing, the coat, head and hat in one, the umbrella. */
function farWalker(umbrella: boolean): THREE.BufferGeometry {
  const g = new Geo();
  for (const sx of [-1, 1]) g.prism(sx * 0.09, 0, 0.0, 0.92, 0.08, 0.08, 3, lin(0x16171a), K.solid, false, [sx, 0.9, 0.42, 0]);
  g.prism(0, 0, 0.52, 1.44, 0.26, 0.2, 4, [1, 1, 1], K.paint, false, Z4, 0.72);
  g.prism(0, 0, 1.44, 1.79, 0.1, 0.12, 4, lin(0x2a221e), K.solid, true);
  if (umbrella) g.cone(0.12, -0.12, 1.9, 2.12, 0.56, 5, [0.35, 0.35, 0.35], K.paint);
  return g.geometry();
}

/** A transit bus of the 1940s (green and cream, its windows lit): front −z, 10.6 m. */
function bus(): THREE.BufferGeometry {
  const g = new Geo();
  const L = 10.6;
  const green = lin(0x1e4a32);
  const cream = lin(0xc8c0a0);
  g.box(0, 0.8, 0, 2.5, 1.0, L, green, K.solid);
  g.box(0, 2.55, 0, 2.46, 0.6, L - 0.2, cream, K.solid);
  // The window band, lit; the pillars over it.
  const lit = [1.0, 0.78, 0.48].map((v) => v * 0.9);
  for (const sx of [-1, 1]) {
    const x = sx * 1.235;
    g.quad([x, 1.3, -L / 2 + 1.4], [x, 1.3, L / 2 - 0.4], [x, 2.25, L / 2 - 0.4], [x, 2.25, -L / 2 + 1.4], [sx, 0, 0], lit, K.glow);
    for (let i = 0; i <= 7; i++) {
      const z = -L / 2 + 1.4 + i * ((L - 1.8) / 7);
      g.quad([x + sx * 0.01, 1.3, z - 0.09], [x + sx * 0.01, 1.3, z + 0.09], [x + sx * 0.01, 2.25, z + 0.09], [x + sx * 0.01, 2.25, z - 0.09], [sx, 0, 0], cream, K.solid);
    }
    g.quad([x, 1.25, -L / 2], [x, 1.25, L / 2], [x, 1.32, L / 2], [x, 1.32, -L / 2], [sx, 0, 0], cream, K.solid);
  }
  g.quad([-1.2, 1.3, -L / 2 - 0.01], [1.2, 1.3, -L / 2 - 0.01], [1.2, 2.2, -L / 2 - 0.01], [-1.2, 2.2, -L / 2 - 0.01], [0, 0, -1], GLASS, K.glass);
  g.quad([-0.7, 2.3, -L / 2 - 0.02], [0.7, 2.3, -L / 2 - 0.02], [0.7, 2.6, -L / 2 - 0.02], [-0.7, 2.6, -L / 2 - 0.02], [0, 0, -1], [1.2, 1.0, 0.6], K.glow);
  g.quad([-1.2, 1.3, L / 2 + 0.01], [1.2, 1.3, L / 2 + 0.01], [1.2, 2.2, L / 2 + 0.01], [-1.2, 2.2, L / 2 + 0.01], [0, 0, 1], lit, K.glow);
  for (const z of [-L / 2 + 2.0, L / 2 - 2.4]) g.box(0, 0.45, z, 2.3, 0.9, 1.0, TYRE, K.solid);
  for (const sx of [-0.85, 0.85]) {
    g.quad([sx - 0.13, 0.7, -L / 2 - 0.02], [sx + 0.13, 0.7, -L / 2 - 0.02], [sx + 0.13, 0.92, -L / 2 - 0.02], [sx - 0.13, 0.92, -L / 2 - 0.02], [0, 0, -1], HEAD, K.glow);
    g.quad([sx - 0.1, 0.8, L / 2 + 0.02], [sx + 0.1, 0.8, L / 2 + 0.02], [sx + 0.1, 0.95, L / 2 + 0.02], [sx - 0.1, 0.95, L / 2 + 0.02], [0, 0, 1], TAIL, K.glow);
  }
  return g.geometry();
}

/** A PCC streetcar (cream over red, lit end to end), its trolley pole up to the wire: front −z, 14 m. */
function streetcar(): THREE.BufferGeometry {
  const g = new Geo();
  const L = 14;
  const red = lin(0x7a1e18);
  const cream = lin(0xd0c4a0);
  g.box(0, 0.85, 0, 2.6, 1.1, L - 1.2, red, K.solid);
  for (const sz of [-1, 1]) g.prism(0, sz * (L / 2 - 0.9), 0.3, 1.4, 1.3, 1.3, 6, red, K.solid, false, Z4, 0.7);
  g.box(0, 2.75, 0, 2.5, 0.7, L - 0.8, cream, K.solid);
  const lit = [1.0, 0.82, 0.55];
  for (const sx of [-1, 1]) {
    const x = sx * 1.305;
    g.quad([x, 1.42, -L / 2 + 1.2], [x, 1.42, L / 2 - 1.2], [x, 2.38, L / 2 - 1.2], [x, 2.38, -L / 2 + 1.2], [sx, 0, 0], lit, K.glow);
    for (let i = 0; i <= 9; i++) {
      const z = -L / 2 + 1.2 + i * ((L - 2.4) / 9);
      g.quad([x + sx * 0.01, 1.42, z - 0.08], [x + sx * 0.01, 1.42, z + 0.08], [x + sx * 0.01, 2.38, z + 0.08], [x + sx * 0.01, 2.38, z - 0.08], [sx, 0, 0], cream, K.solid);
    }
  }
  for (const sz of [-1, 1]) {
    g.quad([-1.1, 1.45, sz * (L / 2 - 0.05)], [1.1, 1.45, sz * (L / 2 - 0.05)], [1.1, 2.35, sz * (L / 2 - 0.05)], [-1.1, 2.35, sz * (L / 2 - 0.05)], [0, 0, sz], lit, K.glow);
    g.box(0, 0.25, sz * (L / 2 - 3), 2.0, 0.5, 2.2, TYRE, K.solid);
  }
  // The pole, from the roof's back up and forward to the wire (6 m up).
  placed(g, 0, 3.1, 2.2, 0, () => {
    const pole = new THREE.Matrix4().makeRotationX(-0.42);
    const prev = g.m as THREE.Matrix4;
    g.m = prev.clone().multiply(pole);
    g.box(0, 1.6, 0, 0.05, 3.2, 0.05, IRON, K.solid);
    g.m = prev;
  });
  g.quad([-0.14, 0.75, -L / 2 - 0.06], [0.14, 0.75, -L / 2 - 0.06], [0.14, 1.0, -L / 2 - 0.06], [-0.14, 1.0, -L / 2 - 0.06], [0, 0, -1], HEAD, K.glow);
  return g.geometry();
}

/** A car of the El's trains (dark green, its windows lit): front −z, EL.car long, its floor at 0. */
function elCar(): THREE.BufferGeometry {
  const g = new Geo();
  const L = EL.car;
  g.box(0, 1.45, 0, 2.7, 2.9, L, lin(0x2e3a30), K.solid);
  g.box(0, 2.95, 0, 2.5, 0.1, L - 0.4, lin(0x1c1e1e), K.solid);
  const lit = lin(0xffc070).map((v) => v * 1.4);
  for (let i = 0; i < 8; i++) {
    const z0 = -L / 2 + 1.2 + i * 1.5;
    for (const sx of [-1, 1]) g.quad([sx * 1.37, 1.35, z0], [sx * 1.37, 1.35, z0 + 0.9], [sx * 1.37, 2.2, z0 + 0.9], [sx * 1.37, 2.2, z0], [sx, 0, 0], lit, K.glow);
  }
  for (const z of [-L / 2 + 2.5, L / 2 - 2.5]) g.box(0, -0.2, z, 2.1, 0.4, 2.0, lin(0x1c1e1e), K.solid);
  return g.geometry();
}

// ---------------------------------------------------------------- the rounds

/** A closed way round (or there and back): straight runs and quarter turns, by length. */
class Path {
  /** Per piece: kind (0 straight, 1 turn), its start along the path, length; a point and two directions (or centre). */
  private readonly prims: { arc: boolean; s0: number; len: number; ax: number; az: number; ux: number; uz: number; vx: number; vz: number; r: number }[] = [];
  len = 0;

  /** The corners (the streets' middles), each run kept `off(i)` to its right, turns of radius `fillet`. */
  constructor(pts: Round, off: (i: number) => number, fillet: number) {
    const n = pts.length;
    const d = pts.map((p, i) => {
      const q = pts[(i + 1) % n];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [(q[0] - p[0]) / l, (q[1] - p[1]) / l] as const;
    });
    // The corners of the kept-to-the-right lines.
    const Q = pts.map((p, i) => {
      const j = (i + n - 1) % n;
      const [ax, az] = [pts[j][0] - d[j][1] * off(j), pts[j][1] + d[j][0] * off(j)];
      const [bx, bz] = [p[0] - d[i][1] * off(i), p[1] + d[i][0] * off(i)];
      const cr = d[j][0] * d[i][1] - d[j][1] * d[i][0];
      if (Math.abs(cr) < 1e-6) return [bx, bz] as const;
      const t = ((bx - ax) * d[i][1] - (bz - az) * d[i][0]) / cr;
      return [ax + d[j][0] * t, az + d[j][1] * t] as const;
    });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // From after corner i to before corner j, then the turn at j.
      const [ux, uz] = d[i];
      const [vx, vz] = d[j];
      const sx = Q[i][0] + ux * fillet;
      const sz = Q[i][1] + uz * fillet;
      const ex = Q[j][0] - ux * fillet;
      const ez = Q[j][1] - uz * fillet;
      const l = Math.hypot(ex - sx, ez - sz);
      this.prims.push({ arc: false, s0: this.len, len: l, ax: sx, az: sz, ux, uz, vx: 0, vz: 0, r: 0 });
      this.len += l;
      const al = (fillet * Math.PI) / 2;
      this.prims.push({ arc: true, s0: this.len, len: al, ax: ex + vx * fillet, az: ez + vz * fillet, ux, uz, vx, vz, r: fillet });
      this.len += al;
    }
  }

  /** Where s along it is (wrapped), and which way it heads there. */
  at(s: number, out: { x: number; z: number; hx: number; hz: number }): void {
    s = ((s % this.len) + this.len) % this.len;
    let p = this.prims[this.prims.length - 1];
    for (const q of this.prims) {
      if (s < q.s0 + q.len) {
        p = q;
        break;
      }
    }
    const k = Math.min(1, Math.max(0, (s - p.s0) / p.len));
    if (!p.arc) {
      out.x = p.ax + p.ux * p.len * k;
      out.z = p.az + p.uz * p.len * k;
      out.hx = p.ux;
      out.hz = p.uz;
      return;
    }
    const a = (k * Math.PI) / 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    // The centre is (ax, az); from it, the turn runs from −v·r round to +u·r.
    out.x = p.ax - p.vx * p.r * c + p.ux * p.r * sn;
    out.z = p.az - p.vz * p.r * c + p.uz * p.r * sn;
    out.hx = p.ux * c + p.vx * sn;
    out.hz = p.uz * c + p.vz * sn;
  }
}

/** A round's signed area (x, z): the sign says which way round it goes. */
const area = (r: Round): number => r.reduce((a, p, i) => a + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2;

/** How far the map's own cross streets stand up off ours here: their road's crown, their pavements (0 off them). */
function mapLift(x: number, z: number): number {
  if (Math.abs(z) > 46 || x < -14 || (x > -1 && x < 89) || x > 102) return 0;
  return (x > -12 && x < -3) || (x > 91 && x < 100) ? 0.05 : MAP_WALK;
}

// ---------------------------------------------------------------- shaders

const STREET_VERT = /* glsl */ `
uniform float uTime;
attribute vec3 aCol;
attribute float aKind;
attribute vec4 aA;
attribute vec4 aB;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vCol;
varying float vKind;
varying vec4 vA;
varying vec4 vB;
varying vec4 vInst;
#include <batching_pars_vertex>
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  mat4 bm = mat4(1.0);
  vec4 inst = vec4(1.0);
  #ifdef USE_BATCHING
    #include <batching_vertex>
    bm = batchingMatrix;
  #endif
  #ifdef USE_BATCHING_COLOR
    inst = getBatchingColor(getIndirectIndex(gl_DrawID));
  #endif
  // A walker's limbs, swung about their pivots by his stride: its phase from how far along his heading he stands.
  if (aKind > 9.5 && abs(aA.x) > 0.5) {
    vec2 fwd = normalize(-bm[2].xz);
    float ph = dot(bm[3].xz, fwd) * 4.4;
    float a = sin(ph) * aA.z * sign(aA.x);
    float dy = p.y - aA.y;
    float c = cos(a);
    float s = sin(a);
    p.y = aA.y + dy * c - p.z * s;
    p.z = dy * s + p.z * c;
  }
  vec4 wp = modelMatrix * bm * vec4(p, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(bm) * normal);
  vCol = aCol;
  vKind = aKind;
  vA = aA;
  vB = aB;
  vInst = inst;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const STREET_FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vCol;
varying float vKind;
varying vec4 vA;
varying vec4 vB;
varying vec4 vInst;
${FOG_K}
const float WXC = ${WX.toFixed(1)};
const float LAMP_H = ${LAMP_H.toFixed(2)};
const float REACH = ${LAMP_REACH.toFixed(2)};
const vec3 LAMP = vec3(1.0, 0.62, 0.3);
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
// A lantern at lamp (local x, z): its pool on the ground here, and its streak in the wet, drawn out towards the eye
// from where its mirror image is seen.
void lampAt(vec2 lamp, vec2 lp, float gy, inout vec3 pool, inout vec3 refl) {
  vec2 d = lp - lamp;
  float dd = dot(d, d);
  pool += LAMP * (exp(-dd / 13.0) + 0.2 * exp(-dd / 70.0));
  float h = max(cameraPosition.y - gy, 0.2);
  vec2 lw = vec2(lamp.x + WXC, lamp.y);
  vec2 P = mix(cameraPosition.xz, lw, h / (h + LAMP_H));
  vec2 dir = P - cameraPosition.xz;
  float dl = max(length(dir), 0.01);
  dir /= dl;
  vec2 q = vWorld.xz - P;
  float al = dot(q, dir);
  float ac = dot(q, vec2(-dir.y, dir.x));
  float wdt = 0.14 + dl * 0.006;
  refl += LAMP * 0.8 * exp(-ac * ac / (wdt * wdt) - al * al / (2.0 + dl * 0.16));
}
void main() {
  float kind = vKind;
  vec3 col;
  float fk = fogK();
  if (kind < 4.5) {
    vec2 lp = vec2(vWorld.x - WXC, vWorld.z);
    float gy = vWorld.y;
    float n1 = vnoise(lp * 0.55);
    float n2 = vnoise(lp * 2.7 + 11.0);
    float big = vnoise(lp * 0.06 + 3.0);
    float puddle = smoothstep(0.58, 0.74, vnoise(lp * vec2(0.23, 0.31) + 5.0) * 0.75 + n1 * 0.25);
    vec3 alb = vec3(0.02);
    float wet = 0.2;
    vec3 pool = vec3(0.0);
    vec3 refl = vec3(0.0);
    if (kind < 0.5) {
      // A stretch: s along it, t across; kd how far past the kerb's line (into the pavement).
      float s = vA.x < 0.5 ? lp.x : lp.y;
      float t = vA.x < 0.5 ? lp.y - vA.y : lp.x - vA.y;
      float at = abs(t);
      float kd = at - vA.z;
      if (kd < 0.0) {
        alb = vec3(0.034, 0.034, 0.037) * (0.7 + 0.5 * n1) * (0.8 + 0.4 * big);
        wet = 0.5 + 0.5 * puddle;
        // Tar seams across, patched squares.
        alb *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.05, abs(fract(s / 7.3) - 0.5) - 0.47));
        float gut = smoothstep(-0.7, -0.05, kd);
        alb *= 1.0 - 0.45 * gut;
        wet = max(wet, gut * 0.95);
        if (vB.w > 0.5) {
          // The streetcar's two tracks: granite setts between and beside the rails, the rails' steel.
          float tt = abs(at - 1.6);
          if (tt < 1.05) {
            vec2 sg = vec2(s / 0.22, t / 0.13);
            vec2 sf = abs(fract(sg) - 0.5);
            float joint = smoothstep(0.42, 0.49, max(sf.x, sf.y));
            alb = vec3(0.05, 0.048, 0.046) * (0.75 + 0.5 * h21(floor(sg))) * (1.0 - 0.5 * joint);
            wet = 0.45 + 0.4 * puddle;
          }
          float rail = 1.0 - smoothstep(0.03, 0.05, abs(tt - 0.72));
          alb = mix(alb, vec3(0.16, 0.16, 0.17), rail);
          wet = max(wet, rail);
        } else if (vA.z > 3.8) {
          // The middle line: a worn white dash.
          float dash = step(fract(s / 9.0), 0.42) * (1.0 - smoothstep(0.06, 0.09, at));
          alb = mix(alb, vec3(0.3), dash * (0.45 + 0.4 * n2));
        }
        // The crossings at the stretch's ends: two white lines over the road, the kerb to kerb.
        float e = min(s - vB.x, vB.y - s);
        float cw = max(1.0 - smoothstep(0.17, 0.2, abs(e - 0.9)), 1.0 - smoothstep(0.17, 0.2, abs(e - 3.7)));
        alb = mix(alb, vec3(0.34), cw * (0.4 + 0.45 * n2) * step(kd, -0.3));
        // A manhole every 40 m or so.
        vec2 mh = vec2(mod(s + vA.y * 3.1, 41.0) - 20.5, t - (vA.z > 3.8 ? 1.4 : 0.0));
        float mr = length(mh);
        float cover = 1.0 - smoothstep(0.36, 0.38, mr);
        alb = mix(alb, vec3(0.025, 0.024, 0.022) * (0.8 + 0.4 * step(0.5, fract((mh.x + mh.y) * 6.0))), cover);
        alb = mix(alb, vec3(0.06), (1.0 - smoothstep(0.0, 0.02, abs(mr - 0.37))) * 0.8);
        // A storm drain at the kerb now and then.
        float dr = step(abs(mod(s + vA.y, 29.0) - 14.5), 0.45) * step(-0.38, kd);
        alb = mix(alb, vec3(0.006), dr);
      } else if (kd < 0.26) {
        // The kerb: its face (a dark wet sliver), then the granite top.
        alb = kd < 0.07 ? vec3(0.018) : vec3(0.15, 0.145, 0.137) * (0.8 + 0.4 * n2);
        wet = kd < 0.07 ? 0.7 : 0.3;
      } else {
        // The pavement: flags 1.5 m square, their joints, one or two cracked; darker in the wet by the walls.
        vec2 g = vec2(s / 1.5, (kd - 0.26) / 1.48);
        vec2 cell = floor(g);
        vec2 f = abs(fract(g) - 0.5);
        float joint = smoothstep(0.47, 0.495, max(f.x, f.y));
        alb = vec3(0.115, 0.112, 0.106) * (0.78 + 0.35 * h21(cell + vA.y)) * (0.85 + 0.3 * n1);
        alb *= 1.0 - 0.55 * joint;
        wet = 0.18 + 0.45 * puddle;
        alb *= mix(1.0, 0.45, smoothstep(vA.w - 0.45, vA.w, at));
      }
      float n = vB.z;
      float sp = (vB.y - vB.x) / n;
      float k0 = floor((s - vB.x) / sp);
      for (int i = -1; i <= 1; i++) {
        float k = k0 + float(i);
        if (k < 0.0 || k > n - 0.5) continue;
        float ls = vB.x + (k + 0.5) * sp;
        float lt = (mod(k, 2.0) < 0.5 ? -1.0 : 1.0) * (vA.z + 0.45 - REACH);
        lampAt(vA.x < 0.5 ? vec2(ls, vA.y + lt) : vec2(vA.y + lt, ls), lp, gy, pool, refl);
      }
    } else if (kind < 1.5) {
      // A crossing: road but at its four corners, where the pavements turn round a kerb of 2 m radius.
      float ta = lp.x - vA.y;
      float tb = lp.y - vB.y;
      vec2 q = vec2(abs(ta) - vA.z, abs(tb) - vB.z);
      float rc = 2.0;
      float kd = q.x > 0.0 && q.y > 0.0 ? (q.x < rc && q.y < rc ? rc - length(vec2(rc) - q) : min(q.x, q.y)) : -1.0;
      // Where a street stops here, the pavement runs straight across its end.
      float m = vB.w;
      bool deadZ = q.y > 0.0 && mod(floor(m / (tb < 0.0 ? 1.0 : 2.0)), 2.0) > 0.5;
      bool deadX = q.x > 0.0 && mod(floor(m / (ta < 0.0 ? 4.0 : 8.0)), 2.0) > 0.5;
      if (deadZ && deadX) kd = length(q);
      else if (deadZ) kd = q.y;
      else if (deadX) kd = q.x;
      if (kd < 0.0) {
        alb = vec3(0.034, 0.034, 0.037) * (0.7 + 0.5 * n1) * (0.8 + 0.4 * big);
        wet = 0.55 + 0.45 * puddle;
        if (vA.w > 0.5) {
          float tt = abs(abs(ta) - 1.6);
          float rail = 1.0 - smoothstep(0.03, 0.05, abs(tt - 0.72));
          alb = mix(alb, vec3(0.16, 0.16, 0.17), rail);
          wet = max(wet, rail);
        }
      } else if (kd < 0.26) {
        alb = kd < 0.07 ? vec3(0.018) : vec3(0.15, 0.145, 0.137) * (0.8 + 0.4 * n2);
        wet = 0.4;
      } else {
        vec2 g = lp / vec2(1.5, 1.48);
        vec2 f = abs(fract(g) - 0.5);
        alb = vec3(0.115, 0.112, 0.106) * (0.78 + 0.35 * h21(floor(g))) * (1.0 - 0.55 * smoothstep(0.47, 0.495, max(f.x, f.y)));
        wet = 0.2 + 0.4 * puddle;
      }
      for (int i = 0; i < 2; i++) {
        float k = i == 0 ? -1.0 : 1.0;
        vec2 post = vec2(vA.y + k * (vA.z + 0.45), vB.y + k * (vB.z + 0.45));
        lampAt(post - k * REACH * 0.7, lp, gy, pool, refl);
      }
    } else if (kind < 2.5) {
      alb = vec3(0.016, 0.015, 0.014) * (0.7 + 0.6 * n1);
      wet = 0.15;
    } else {
      // The river: black water rippling, the far bank's lights broken up in it, the bridge's lamps.
      vec2 p = vWorld.xz;
      float rip = vnoise(p * vec2(0.35, 1.6) + vec2(0.0, uTime * 0.4)) * 0.6 + vnoise(p * vec2(0.9, 3.5) - vec2(uTime * 0.2, uTime * 0.7)) * 0.4;
      vec3 v = normalize(vWorld - cameraPosition);
      float bear = atan(v.z, v.x);
      float cl = floor(bear * 260.0);
      float light = step(0.82, h21(vec2(cl, 2.0))) * smoothstep(0.55, 0.75, rip);
      vec3 c = vec3(0.004, 0.006, 0.01) + vec3(0.02, 0.022, 0.03) * rip;
      c += mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.8, 0.5), h21(vec2(cl, 5.0))) * light * 0.35;
      c += vec3(1.0, 0.72, 0.4) * smoothstep(9.0, 0.0, abs(vWorld.z - 95.0)) * smoothstep(0.6, 0.85, rip) * 0.25;
      gl_FragColor = vec4(mix(c, fogTint(), fk), 1.0);
      return;
    }
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = 0.05 + 0.95 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
    col = alb * (vec3(0.02, 0.021, 0.027) + pool * 0.55);
    col += (fogTint() * 0.5 * fres + refl * (0.18 + 0.5 * puddle)) * wet;
    col = mix(col, fogTint(), fk);
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  // The solids: posts, hydrants, cars, walkers, the streetcars and the trains. The overcast from above, the lamps
  // round about (vInst.a: the CPU's, where the thing stands), a sheen on the paint and the glass.
  if (kind > 10.5 && kind < 11.5) {
    gl_FragColor = vec4(vCol * (1.0 - fk * 0.75), 1.0);
    return;
  }
  vec3 n = normalize(vN);
  float up = n.y;
  vec3 amb = mix(vec3(0.011, 0.012, 0.016), vec3(0.022, 0.021, 0.025), up * 0.5 + 0.5);
  float lk = vInst.a;
  vec3 lamp = LAMP * lk * (0.55 * max(up, 0.0) + 0.3 * (1.0 - abs(up)) + 0.06);
  vec3 base = vCol;
  if (kind > 11.5 && kind < 12.5) base *= vInst.rgb;
  col = base * (amb * 2.2 + lamp * 0.5);
  float gloss = kind > 11.5 ? 1.0 : 0.25;
  vec3 V = normalize(cameraPosition - vWorld);
  float fr = pow(1.0 - clamp(abs(dot(n, V)), 0.0, 1.0), 3.0);
  col += (fogTint() * 0.45 + LAMP * lk * 0.08) * fr * gloss;
  if (kind > 12.5 && kind < 13.5) col += vec3(0.01, 0.012, 0.016);
  col = mix(col, fogTint(), fk);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The cars' lamps: flares at the head and tail lamps (turned to the eye, brightest head on), their light on the road. */
const LIGHTS_VERT = /* glsl */ `
uniform vec2 uPx;
attribute vec2 aCorner;
attribute vec4 aGlow; // kind (0 head flare, 1 tail flare, 2 the beams on the road, 3 the tail's glow on it), size, strength
varying vec2 vUv;
varying float vK;
varying float vI;
#include <fog_pars_vertex>
void main() {
  mat4 im = mat4(1.0);
  #ifdef USE_INSTANCING
    im = instanceMatrix;
  #endif
  float kind = aGlow.x;
  vec4 wc = modelMatrix * im * vec4(position, 1.0);
  vec3 fwd = normalize(mat3(modelMatrix) * mat3(im) * vec3(0.0, 0.0, -1.0));
  vec3 toCam = normalize(cameraPosition - wc.xyz);
  float face = dot(fwd, toCam) * (kind > 0.5 && kind < 1.5 ? -1.0 : 1.0);
  vec4 mvPosition = viewMatrix * wc;
  vI = aGlow.z;
  if (kind < 1.5) {
    vI *= 0.12 + 0.88 * smoothstep(-0.3, 0.85, face);
    float size = max(aGlow.y * (0.5 + 0.7 * smoothstep(0.2, 1.0, face)), uPx.x * -mvPosition.z * 3.0);
    mvPosition.xy += aCorner * size;
  }
  vUv = aCorner;
  vK = kind;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const LIGHTS_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vK;
varying float vI;
${FOG_K}
void main() {
  float a;
  vec3 c;
  if (vK < 1.5) {
    float r = length(vUv) * 2.0;
    a = exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r));
    c = vK < 0.5 ? vec3(1.0, 0.9, 0.72) : vec3(1.0, 0.1, 0.04);
  } else {
    // The beams' light on the wet road: brightest near the car, spreading and fading ahead.
    float along = vUv.y;
    float across = vUv.x;
    a = (1.0 - along) * (1.0 - along) * (1.0 - smoothstep(0.4, 1.0, abs(across))) * smoothstep(0.0, 0.15, along);
    c = vK < 2.5 ? vec3(1.0, 0.85, 0.6) : vec3(1.0, 0.12, 0.05);
  }
  float fk = fogK();
  gl_FragColor = vec4(c * a * vI * (1.0 - fk * 0.75), 1.0);
}
`;

/** One car's lamps: the flares (a quad each round its lamp), the beams' and the tail's light on the road. */
function lightsGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const corner: number[] = [];
  const glow: number[] = [];
  const idx: number[] = [];
  const flare = (x: number, y: number, z: number, kind: number, size: number, k: number): void => {
    const i = pos.length / 3;
    for (const [cx, cy] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ]) {
      pos.push(x, y, z);
      corner.push(cx, cy);
      glow.push(kind, size, k, 0);
    }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const onRoad = (z0: number, z1: number, w0: number, w1: number, kind: number, k: number): void => {
    const i = pos.length / 3;
    for (const [x, z, u, v] of [
      [-w0, z0, -1, 0],
      [w0, z0, 1, 0],
      [w1, z1, 1, 1],
      [-w1, z1, -1, 1],
    ]) {
      pos.push(x, 0.05, z);
      corner.push(u, v);
      glow.push(kind, 0, k, 0);
    }
    idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  };
  for (const sx of [-0.6, 0.6]) {
    flare(sx, 0.71, -2.5, 0, 0.75, 1.4);
    flare(sx * 1.08, 0.71, 2.5, 1, 0.42, 0.9);
  }
  onRoad(-2.3, -13, 0.9, 3.2, 2, 0.32);
  onRoad(2.4, 4.6, 0.9, 1.3, 3, 0.18);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 4));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- the build

interface Mover {
  id: number;
  path: Path;
  speed: number;
  phase: number;
  /** Car or walker: their LODs (far, near) by geometry id. */
  far: number;
  near: number;
  nearR: number;
  /** Its slot in the lamps' instanced mesh (cars, the bus and streetcars), or −1. */
  light: number;
  lightScale?: THREE.Vector3;
  tint: THREE.Color;
  /** Up off the ground (the map's pavements are 12 cm up). */
  lift: number;
  /** There and back (a streetcar): how long it waits at each end. */
  dwell?: number;
  isNear: boolean;
  car: boolean;
  /** Parked (it stays put): the painted one whenever it is near, not one of the few the traffic is held to. */
  parked?: boolean;
  /** How far from the camera it was last placed. */
  dist: number;
}

export interface CityStreets {
  /** The one draw of it all, and the cars' lamps. */
  mesh: THREE.BatchedMesh;
  lights: THREE.InstancedMesh;
  /** Everything at street level that moves: per instance, where (from the clock) and which LOD (from the camera). */
  update(time: number, camera: THREE.Vector3 | null): void;
  /** The street level on or off (off from the fire escape: none of it shows from there); the El's trains stay. True if
   * it has just come on (its movers want placing). */
  setStreetLevel(on: boolean): boolean;
  /** The painted cars: in when this resolves (or failed: the low ones stay). */
  ready: Promise<void>;
  /** Triangles drawn by a view (per instance in it, as the renderer culls them): for the budgets. */
  trisIn(frustum: THREE.Frustum): number;
  /** Which of the batch's geometries are cars (the low one, the painted ones) and which walkers (for the tests). */
  geos: { cars: readonly number[]; walkers: readonly number[] };
  /** The parked cars' instances (they are cars that do not move). */
  parked: readonly number[];
}

export function buildCityStreets(bag: ResourceBag, clock: { value: number }, opts: { models: boolean }): CityStreets {
  const r = rng(0x57ee7);
  const lamps = cityLamps();
  // ------------------------------------------------ the shapes
  const stat = new Geo();
  buildGround(stat);
  buildFurniture(stat, lamps);
  const shapes = {
    static: stat.geometry(),
    farCar: farCar(),
    pedNear: walker(false),
    pedNearUmb: walker(true),
    pedFar: farWalker(false),
    pedFarUmb: farWalker(true),
    bus: bus(),
    tram: streetcar(),
    el: elCar(),
  };
  const verts = (g: THREE.BufferGeometry): number => g.getAttribute('position').count;
  const idxs = (g: THREE.BufferGeometry): number => (g.getIndex() as THREE.BufferAttribute).count;
  const all = Object.values(shapes);
  const nModels = opts.models ? TRAFFIC_MODELS.length : 0;
  const maxVerts = all.reduce((a, g) => a + verts(g), 0) + nModels * MODEL_VERTS;
  const maxIndex = all.reduce((a, g) => a + idxs(g), 0) + nModels * MODEL_INDEX;

  // ------------------------------------------------ the rounds
  const movers: Mover[] = [];
  const carSpecs: { path: Path; speed: number; phase: number; model: number; tint: THREE.Color; bus: boolean }[] = [];
  const PAINT = [0x1a1a1c, 0x2a2420, 0x1c2630, 0x3a2a22, 0x23302a, 0x4a3a2a, 0x5a1a16, 0x2e3438, 0x14161a, 0x6a6458];
  trafficRounds().forEach((round, ri) => {
    const pts = area(round) < 0 ? [...round].reverse() : [...round];
    const off = (i: number): number => {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const s = Math.abs(a[1] - b[1]) < 0.01 ? streetAt('x', a[1]) : streetAt('z', a[0]);
      return s ? laneOf(s) : 1.5;
    };
    const path = new Path(pts, off, 4);
    const nearMap = ri < NEAR_ROUNDS;
    // Round the map itself the busiest (its cross streets are under the roofs' edges).
    const n = Math.max(2, Math.round(path.len / (ri === 0 ? 34 : nearMap ? 52 : 80)));
    const speed = (nearMap ? 7 : 9) + r() * 2.5;
    for (let i = 0; i < n; i++) {
      const phase = ((i + 0.3 * r()) / n) * path.len;
      carSpecs.push({ path, speed, phase, model: Math.floor(r() * TRAFFIC_MODELS.length), tint: new THREE.Color().setRGB(...lin(PAINT[Math.floor(r() * PAINT.length)])), bus: ri === 1 && i === 1 });
    }
  });
  const walkers: { path: Path; speed: number; phase: number; umbrella: boolean; tint: THREE.Color; lift: number }[] = [];
  const COATS = [0x3a3632, 0x2a2a30, 0x4a3e30, 0x6a5a44, 0x2e3a44, 0x3e2a26, 0x58504a, 0x6a2a24, 0x2a3428, 0x8a7a60];
  for (const w of walkRounds(115)) {
    const [x0, x1, z0, z1] = w.path;
    const round: Round = [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ];
    const per = 2 * (x1 - x0 + z1 - z0);
    const n = Math.max(2, Math.min(w.near === 0 ? 26 : 16, Math.round(per / (w.near < 50 && !w.sparse ? 13 : 28))));
    for (const dir of [1, -1]) {
      const pts = area(round) * dir < 0 ? [...round].reverse() : [...round];
      const path = new Path(pts, () => 0.3, 0.8);
      for (let i = 0; i < Math.ceil(n / 2); i++) {
        walkers.push({ path, speed: 1.15 + r() * 0.45, phase: ((i + r() * 0.6) / Math.ceil(n / 2)) * path.len, umbrella: r() < 0.6, tint: new THREE.Color().setRGB(...lin(COATS[Math.floor(r() * COATS.length)])), lift: w.near === 0 ? 0.12 : 0 });
      }
    }
  }
  // The streetcars: up and down the avenue on its tracks, half a round apart, waiting at the ends (place(), below).
  const tramPath = new Path(
    [
      [TRAM.x - 1, TRAM.z0],
      [TRAM.x + 1, TRAM.z0],
      [TRAM.x + 1, TRAM.z1],
      [TRAM.x - 1, TRAM.z1],
    ],
    () => 0,
    0.5,
  );
  const trams = [0, 0.5].map((phase) => ({ path: tramPath, phase }));

  const nInst = 1 + carSpecs.length + PARKED.length + walkers.length + trams.length + EL.tracks.length * EL.cars;
  const mat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: STREET_VERT,
      fragmentShader: STREET_FRAG,
      fog: true,
    }),
  );
  mat.uniforms['uTime'] = clock;
  const mesh = new THREE.BatchedMesh(nInst, maxVerts, maxIndex, mat);
  mesh.name = 'whitlock-city-streets';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData['noBatch'] = true;
  const gid = {
    static: mesh.addGeometry(shapes.static),
    farCar: mesh.addGeometry(shapes.farCar),
    pedNear: mesh.addGeometry(shapes.pedNear),
    pedNearUmb: mesh.addGeometry(shapes.pedNearUmb),
    pedFar: mesh.addGeometry(shapes.pedFar),
    pedFarUmb: mesh.addGeometry(shapes.pedFarUmb),
    bus: mesh.addGeometry(shapes.bus),
    tram: mesh.addGeometry(shapes.tram),
    el: mesh.addGeometry(shapes.el),
  };
  // The painted cars' room: the low car stands in until they load.
  const modelIds = TRAFFIC_MODELS.slice(0, nModels).map(() => mesh.addGeometry(shapes.farCar, MODEL_VERTS, MODEL_INDEX));
  for (const g of Object.values(shapes)) g.dispose();

  const white = new THREE.Vector4(1, 1, 1, 1);
  const staticId = mesh.addInstance(gid.static);
  mesh.setColorAt(staticId, white);

  // ------------------------------------------------ the instances
  const lightsList: Mover[] = [];
  for (const c of carSpecs) {
    const id = mesh.addInstance(c.bus ? gid.bus : gid.farCar);
    const m: Mover = { id, path: c.path, speed: c.bus ? 6 : c.speed, phase: c.phase, far: c.bus ? gid.bus : gid.farCar, near: c.bus ? gid.bus : (modelIds[c.model] ?? gid.farCar), nearR: CAR_NEAR, light: -1, tint: c.tint, lift: 0, isNear: false, car: true, dist: 1e9 };
    if (c.bus) m.lightScale = new THREE.Vector3(1.35, 1.1, 2.16);
    movers.push(m);
    lightsList.push(m);
  }
  // The cars parked down the cross streets: each a mover that does not move (on a path of one stretch, its nose its way).
  const parked: number[] = [];
  PARKED.forEach(([x, z, nose], i) => {
    const id = mesh.addInstance(gid.farCar);
    const path = new Path(
      [
        [x, z],
        [x, z + nose],
      ],
      () => 0,
      0,
    );
    const tint = new THREE.Color().setRGB(...lin(PAINT[Math.floor(r() * PAINT.length)]));
    movers.push({ id, path, speed: 0, phase: 0, far: gid.farCar, near: modelIds[i % Math.max(1, nModels)] ?? gid.farCar, nearR: CAR_NEAR, light: -1, tint, lift: 0, isNear: false, car: true, parked: true, dist: 1e9 });
    parked.push(id);
  });
  for (const w of walkers) {
    const far = w.umbrella ? gid.pedFarUmb : gid.pedFar;
    const near = w.umbrella ? gid.pedNearUmb : gid.pedNear;
    movers.push({ id: mesh.addInstance(far), path: w.path, speed: w.speed, phase: w.phase, far, near, nearR: PED_NEAR, light: -1, tint: w.tint, lift: w.lift, isNear: false, car: false, dist: 1e9 });
  }
  for (const t of trams) {
    const m: Mover = { id: mesh.addInstance(gid.tram), path: t.path, speed: 7, phase: t.phase, far: gid.tram, near: gid.tram, nearR: 0, light: -1, tint: new THREE.Color(1, 1, 1), lift: 0, dwell: 12, isNear: false, car: true, dist: 1e9, lightScale: new THREE.Vector3(0.25, 1.2, 2.86) };
    movers.push(m);
    lightsList.push(m);
  }
  const elIds: number[] = [];
  for (let i = 0; i < EL.tracks.length * EL.cars; i++) elIds.push(mesh.addInstance(gid.el));
  for (const m of movers) mesh.setColorAt(m.id, new THREE.Vector4(m.tint.r, m.tint.g, m.tint.b, 0.3));
  for (const id of elIds) mesh.setColorAt(id, new THREE.Vector4(1, 1, 1, 0.15));

  // The cars' lamps: one instance each.
  const lmat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uPx: { value: new THREE.Vector2(0.0016, 0.0016) } }]),
      vertexShader: LIGHTS_VERT,
      fragmentShader: LIGHTS_FRAG,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const lights = new THREE.InstancedMesh(bag.track(lightsGeometry()), lmat, Math.max(1, lightsList.length));
  lights.name = 'whitlock-city-carlamps';
  lights.frustumCulled = false;
  lights.castShadow = false;
  lights.userData['noBatch'] = true;
  lightsList.forEach((m, i) => (m.light = i));
  lights.count = lightsList.length;
  const px = new THREE.Vector2();
  lights.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getDrawingBufferSize(px);
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 70;
    const k = (2 * Math.tan((fov * Math.PI) / 360)) / Math.max(1, px.y);
    (lmat.uniforms['uPx'].value as THREE.Vector2).set(k, k);
  };

  // ------------------------------------------------ the lamps' light where things stand (a grid of the lamps)
  const CELL = 12;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number): number => (cx + 500) * 1000 + (cz + 500);
  for (const l of lamps) {
    const k = key(Math.floor(l.hx / CELL), Math.floor(l.hz / CELL));
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(l.hx, l.hz);
  }
  const lampLight = (x: number, z: number): number => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let s = 0;
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const list = grid.get(key(cx + a, cz + b));
        if (!list) continue;
        for (let i = 0; i < list.length; i += 2) {
          const dx = list[i] - x;
          const dz = list[i + 1] - z;
          s += Math.exp(-(dx * dx + dz * dz) / 22);
        }
      }
    }
    return Math.min(1.6, 0.12 + s);
  };

  // ------------------------------------------------ the painted cars
  let ready: Promise<void> = Promise.resolve();
  if (nModels > 0) {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    ready = Promise.all(TRAFFIC_MODELS.map((n) => loader.loadAsync(trafficUrl(n)).catch(() => null)))
      .then((gltfs) => {
        gltfs.forEach((gltf, i) => {
          if (!gltf) return;
          const found: THREE.BufferGeometry[] = [];
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!found.length && m.isMesh) found.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
          });
          const src = found[0];
          if (!src) return;
          const geo = modelCar(src);
          src.dispose();
          if (verts(geo) > MODEL_VERTS || idxs(geo) > MODEL_INDEX) return;
          mesh.setGeometryAt(modelIds[i], geo);
          // Far off, the low car wears this one's paint.
          const paint = paintOf(geo);
          for (const m of movers) if (m.car && m.near === modelIds[i]) m.tint.copy(paint);
          geo.dispose();
          gltf.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.geometry.dispose();
            for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose();
          });
        });
      })
      .catch(() => undefined)
      .finally(() => draco.dispose());
  }

  // ------------------------------------------------ per frame
  const at = { x: 0, z: 0, hx: 0, hz: 0 };
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Vector4();
  const lscale = new THREE.Vector3();
  const place = (m: Mover, time: number, cam: THREE.Vector3 | null): void => {
    if (m.dwell !== undefined) {
      // A streetcar, there and back on its tracks (north on the east one), waiting at each end.
      const run = TRAM.z1 - TRAM.z0;
      const leg = run / m.speed + m.dwell;
      let tt = (((time + m.phase * 2 * leg) % (2 * leg)) + 2 * leg) % (2 * leg);
      const south = tt >= leg;
      if (south) tt -= leg;
      const s = Math.min(run, tt * m.speed);
      at.x = TRAM.x + (south ? -1.6 : 1.6);
      at.z = south ? TRAM.z0 + s : TRAM.z1 - s;
      at.hx = 0;
      at.hz = south ? 1 : -1;
    } else {
      m.path.at(m.phase + time * m.speed, at);
    }
    const y = groundAt(at.x, at.z) + Math.max(m.lift, mapLift(at.x, at.z));
    const wx = X(at.x);
    // Without a camera (the tests' build): all of it low and drawn.
    const d = cam ? Math.hypot(cam.x - wx, cam.y - y, cam.z - at.z) : HIDE_FAR - 1;
    m.dist = d;
    // A little further out to go back to the low one than to come in (no flicker at the line).
    const key = d - (m.isNear ? 4 : 0);
    const near = key < (m.car && m.near !== m.far && !m.parked ? carLimit : m.nearR);
    if (near !== m.isNear) {
      m.isNear = near;
      mesh.setGeometryIdAt(m.id, near ? m.near : m.far);
    }
    mesh.setVisibleAt(m.id, streetLevel && d < HIDE_FAR);
    const yf = groundAt(at.x + at.hx * 2, 0);
    const yb = groundAt(at.x - at.hx * 2, 0);
    e.set(m.car ? Math.atan2(yf - yb, 4) : 0, Math.atan2(-at.hx, -at.hz), 0);
    mtx.compose(p.set(wx, y, at.z), q.setFromEuler(e), one);
    mesh.setMatrixAt(m.id, mtx);
    const lk = lampLight(at.x, at.z);
    mesh.setColorAt(m.id, col.set(m.tint.r, m.tint.g, m.tint.b, lk));
    if (m.light >= 0) {
      if (d >= HIDE_FAR) mtx.makeScale(0, 0, 0);
      else if (m.lightScale) mtx.compose(p, q, lscale.copy(m.lightScale));
      lights.setMatrixAt(m.light, mtx);
    }
  };
  const elStart = EL.tracks.map((_, ti) => (ti === 0 ? EL.z0 - EL.loop / 2 : EL.z1 + EL.loop / 2));
  let streetLevel = true;
  const setStreetLevel = (on: boolean): boolean => {
    if (on === streetLevel) return false;
    streetLevel = on;
    mesh.setVisibleAt(staticId, on);
    lights.visible = on;
    if (!on) for (const m of movers) mesh.setVisibleAt(m.id, false);
    return on;
  };
  // The painted cars: the nearest few (by last frame's distances) within CAR_NEAR.
  const swappable = movers.filter((m) => m.car && m.near !== m.far && !m.parked);
  const best = new Float64Array(CARS_NEAR_MAX);
  let carLimit = CAR_NEAR;
  const update = (time: number, cam: THREE.Vector3 | null): void => {
    best.fill(1e9);
    for (const m of swappable) {
      let d = m.dist - (m.isNear ? 4 : 0);
      for (let k = 0; k < CARS_NEAR_MAX; k++) {
        if (d < best[k]) {
          const t = best[k];
          best[k] = d;
          d = t;
        }
      }
    }
    // (Half a metre over: this frame's distances are a step on from last frame's.)
    carLimit = Math.min(CAR_NEAR, best[CARS_NEAR_MAX - 1] + 0.5);
    if (streetLevel) for (const m of movers) place(m, time, cam);
    // The El's trains: as their sparks (the skyline's glows) are carried, by the same clock.
    EL.tracks.forEach((tx, ti) => {
      const dir = ti === 0 ? 1 : -1;
      const sft = (((time * EL.speed + ti * 310) % EL.loop) + EL.loop) % EL.loop;
      for (let c = 0; c < EL.cars; c++) {
        const z = elStart[ti] - dir * (c * (EL.car + 0.8) + EL.car / 2) + dir * sft;
        e.set(0, dir > 0 ? Math.PI : 0, 0);
        mtx.compose(p.set(X(tx), EL.deck + 0.4, z), q.setFromEuler(e), one);
        mesh.setMatrixAt(elIds[ti * EL.cars + c], mtx);
      }
    });
    lights.instanceMatrix.needsUpdate = true;
  };
  update(0, null);

  // ------------------------------------------------ the budget's count: what the renderer would draw of it
  const sphere = new THREE.Sphere();
  let range: ReturnType<THREE.BatchedMesh['getGeometryRangeAt']> | undefined;
  const trisIn = (frustum: THREE.Frustum): number => {
    let tris = 0;
    for (let i = 0; i < mesh.instanceCount; i++) {
      if (!mesh.getVisibleAt(i)) continue;
      const g = mesh.getGeometryIdAt(i);
      mesh.getBoundingSphereAt(g, sphere);
      mesh.getMatrixAt(i, mtx);
      sphere.applyMatrix4(mtx).applyMatrix4(mesh.matrixWorld);
      if (!frustum.intersectsSphere(sphere)) continue;
      range = mesh.getGeometryRangeAt(g, range);
      tris += range.count / 3;
    }
    return tris;
  };

  const geos = { cars: [gid.farCar, ...modelIds], walkers: [gid.pedNear, gid.pedNearUmb, gid.pedFar, gid.pedFarUmb] };
  return { mesh, lights, update, setStreetLevel, ready, trisIn, geos, parked };
}
