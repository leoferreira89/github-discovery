import * as THREE from 'three';
import { AVENUE, SIDE_STREET, STREET_LANE } from './layout';
import { CAR_MODELS } from './cars';

/**
 * Traffic (spec 0018): cars on the avenue across Delancey's open west end, coming over the bridge or up from the south
 * out of the fog and going on; now and then one turns into Delancey, parks at the curb for a while, then turns round
 * and drives back out. They brake for Thomas, for the Eye's men and for the car ahead, and shove him aside if he
 * walks into one.
 */

export interface Pt {
  x: number;
  z: number;
}

/** Cruise speed (m/s, about 40 km/h), and how hard they speed up, brake and take a corner (m/s²). */
const CRUISE = 11;
const ACCEL = 2.6;
const BRAKE = 6.5;
const LATERAL = 3;
/** Car half-size, for shoving Thomas out of the way. */
const HALF_W = 1.0;
const HALF_L = 2.5;

/** A route, sampled every STEP metres, with a speed limit at each sample for its corners. */
export class Path {
  static readonly STEP = 0.5;
  readonly x: number[] = [];
  readonly z: number[] = [];
  readonly limit: number[] = [];
  readonly length: number;

  /** `points`: the route's corners, each rounded off with up to `radius`. */
  constructor(points: readonly Pt[], radius: number, cruise = CRUISE) {
    const dense: Pt[] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const p = points[i];
      const b = points[i + 1];
      if (!b) {
        dense.push(p);
        break;
      }
      const la = Math.hypot(p.x - a.x, p.z - a.z);
      const lb = Math.hypot(b.x - p.x, b.z - p.z);
      const r = Math.min(radius, la / 2, lb / 2);
      const s = { x: p.x + ((a.x - p.x) / la) * r, z: p.z + ((a.z - p.z) / la) * r };
      const e = { x: p.x + ((b.x - p.x) / lb) * r, z: p.z + ((b.z - p.z) / lb) * r };
      dense.push(s);
      // A quadratic curve through the corner, from s to e.
      for (let t = 0.1; t < 1; t += 0.1) {
        const u = 1 - t;
        dense.push({ x: u * u * s.x + 2 * u * t * p.x + t * t * e.x, z: u * u * s.z + 2 * u * t * p.z + t * t * e.z });
      }
      dense.push(e);
    }
    // Resample evenly.
    this.x.push(dense[0].x);
    this.z.push(dense[0].z);
    let carry = 0;
    for (let i = 1; i < dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      let t = Path.STEP - carry;
      while (t <= d) {
        this.x.push(a.x + ((b.x - a.x) * t) / d);
        this.z.push(a.z + ((b.z - a.z) * t) / d);
        t += Path.STEP;
      }
      carry = d - (t - Path.STEP);
    }
    const last = dense[dense.length - 1];
    if (carry > 1e-6) {
      this.x.push(last.x);
      this.z.push(last.z);
    }
    this.length = (this.x.length - 1) * Path.STEP;
    // Corners: v = sqrt(a / curvature), then slow down ahead of them.
    const n = this.x.length;
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 3);
      const i1 = Math.min(n - 1, i + 3);
      const turn = Math.abs(angleDiff(this.heading(i0), this.heading(i1)));
      const k = turn / Math.max(Path.STEP, (i1 - i0) * Path.STEP);
      this.limit.push(Math.min(cruise, Math.sqrt(LATERAL / Math.max(k, 1e-4))));
    }
    for (let i = n - 2; i >= 0; i--) this.limit[i] = Math.min(this.limit[i], Math.sqrt(this.limit[i + 1] ** 2 + 2 * BRAKE * 0.5 * Path.STEP));
  }

  private index(s: number): number {
    return Math.max(0, Math.min(this.x.length - 2, Math.floor(s / Path.STEP)));
  }

  /** Direction of travel at sample i, as an angle (atan2 of dx, dz). */
  private heading(i: number): number {
    const j = Math.min(this.x.length - 1, i + 1);
    const k = j === i ? i - 1 : i;
    return Math.atan2(this.x[j] - this.x[k], this.z[j] - this.z[k]);
  }

  at(s: number, out: { x: number; z: number; heading: number }): void {
    const i = this.index(s);
    const t = Math.min(1, Math.max(0, s / Path.STEP - i));
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    out.heading = this.heading(i);
  }

  speedLimit(s: number): number {
    return this.limit[this.index(s)];
  }
}

const angleDiff = (a: number, b: number): number => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

// ---------------------------------------------------------------- the routes

const A = AVENUE;
const NB = A.x + A.lane; // northbound lane (−z), the avenue's east side
const SB = A.x - A.lane;
const EB = STREET_LANE; // Delancey eastbound (+x), its south side
const WB = -STREET_LANE;
const SIDE_SB = SIDE_STREET.x - SIDE_STREET.lane; // the side street's southbound lane (+z), its west side
const SIDE_NB = SIDE_STREET.x + SIDE_STREET.lane;
/** Spots at Delancey's south curb a car pulls into. */
export const PARKING: readonly Pt[] = [
  { x: -84, z: 5.6 },
  { x: -71, z: 5.6 },
];

export type RouteKind = 'through' | 'cross' | 'in' | 'out';

/**
 * Across town along Delancey (spec 0019): off the avenue (from the south or the bridge), the length of the street and
 * right into the side street before the yard; or back, out of the side street, left along Delancey, and onto the
 * avenue, north or south.
 */
export function crossRoute(east: boolean, avenueSouth: boolean): Path {
  if (east) {
    const start = avenueSouth ? [{ x: NB, z: A.southZ }, { x: NB, z: EB }] : [{ x: SB, z: A.northZ }, { x: SB, z: EB }];
    return new Path([...start, { x: SIDE_SB, z: EB }, { x: SIDE_SB, z: SIDE_STREET.southZ }], 6);
  }
  const end = avenueSouth ? [{ x: SB, z: WB }, { x: SB, z: A.southZ }] : [{ x: NB, z: WB }, { x: NB, z: A.northZ }];
  return new Path([{ x: SIDE_NB, z: SIDE_STREET.southZ }, { x: SIDE_NB, z: WB }, ...end], 6);
}

/** Straight along the avenue, either way. */
export function throughRoute(north: boolean): Path {
  return north
    ? new Path([{ x: NB, z: A.southZ }, { x: NB, z: A.northZ }], 0)
    : new Path([{ x: SB, z: A.northZ }, { x: SB, z: A.southZ }], 0);
}

/** Off the avenue (from the south, a right turn; from the bridge, a left), along Delancey and into a parking spot. */
export function inRoute(fromSouth: boolean, spot: Pt): Path {
  const start = fromSouth ? [{ x: NB, z: A.southZ }, { x: NB, z: EB }] : [{ x: SB, z: A.northZ }, { x: SB, z: EB }];
  return new Path([...start, { x: spot.x - 6, z: EB }, { x: spot.x - 1.5, z: spot.z }, { x: spot.x + 1.5, z: spot.z }], 6);
}

/** Out of the spot and on east along Delancey, into the side street (spec 0019). */
export function outEastRoute(spot: Pt): Path {
  return new Path(
    [{ x: spot.x + 1.5, z: spot.z }, { x: spot.x + 5, z: spot.z }, { x: spot.x + 10, z: EB }, { x: SIDE_SB, z: EB }, { x: SIDE_SB, z: SIDE_STREET.southZ }],
    4,
  );
}

/** Out of the spot, a U-turn across the street, back along Delancey and out onto the avenue, north or south. */
export function outRoute(spot: Pt, north: boolean): Path {
  const u = spot.x + 9;
  const exit = north ? [{ x: NB, z: WB }, { x: NB, z: A.northZ }] : [{ x: SB, z: WB }, { x: SB, z: A.southZ }];
  return new Path([{ x: spot.x + 1.5, z: spot.z }, { x: u, z: spot.z }, { x: u, z: WB }, ...exit], 4);
}

// ---------------------------------------------------------------- the cars

interface Car {
  root: THREE.Group;
  brake: THREE.SpriteMaterial;
  head: THREE.SpriteMaterial;
  path: Path | null;
  kind: RouteKind;
  spot: number;
  s: number;
  v: number;
  /** Seconds left at the curb. */
  parked: number;
  /** Seconds stuck behind something (cars give way to each other only so long). */
  stuck: number;
  x: number;
  z: number;
  heading: number;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Traffic {
  private readonly group = new THREE.Group();
  private readonly cars: Car[] = [];
  private readonly glow = glowTexture();
  private throughTimer = 1;
  private crossTimer = 4;
  private inTimer = 12 + Math.random() * 15;
  private readonly spotTaken = PARKING.map(() => false);
  private readonly tmp = { x: 0, z: 0, heading: 0 };
  private disposed = false;

  constructor(scene: THREE.Scene, models: Promise<THREE.Object3D | null>) {
    scene.add(this.group);
    void models.then((scene) => {
      if (!scene || this.disposed) return;
      const bodies = CAR_MODELS.map((n) => scene.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
      if (!bodies.length) return;
      for (let i = 0; i < 10; i++) this.cars.push(this.makeCar(bodies[i % bodies.length]));
      // Some already on the avenue, so it isn't empty when the street comes up.
      for (const [north, at] of [[true, 0.3], [false, 0.55], [true, 0.8]] as const) this.start(throughRoute(north), 'through', -1, at);
    });
  }

  private makeCar(body: THREE.Object3D): Car {
    const root = new THREE.Group();
    const model = body.clone();
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    root.add(model);
    // Headlights (front is −z) and tail lights: glows only, no lights of their own, placed on this model's box.
    const box = new THREE.Box3().setFromObject(model);
    const head = new THREE.SpriteMaterial({ map: this.glow, color: 0xfff1c8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const brake = new THREE.SpriteMaterial({ map: this.glow, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 });
    for (const s of [-1, 1]) {
      const h = new THREE.Sprite(head);
      const lx = s * (box.max.x - 0.26);
      const hgt = box.max.y - box.min.y;
      h.position.set(lx, hgt * 0.5, box.min.z);
      h.scale.setScalar(0.9);
      const t = new THREE.Sprite(brake);
      t.position.set(lx, hgt * 0.58, box.max.z - 0.02);
      t.scale.setScalar(0.55);
      root.add(h, t);
    }
    root.visible = false;
    this.group.add(root);
    return { root, head, brake, path: null, kind: 'through', spot: -1, s: 0, v: 0, parked: 0, stuck: 0, x: 0, z: 0, heading: 0 };
  }

  /** Puts a free car on a route; `at` = how far along (0–1). */
  private start(path: Path, kind: RouteKind, spot: number, at = 0): boolean {
    const car = this.cars.find((c) => !c.path && !c.parked);
    if (!car) return false;
    car.path = path;
    car.kind = kind;
    car.spot = spot;
    car.s = path.length * at;
    car.v = Math.min(CRUISE, path.speedLimit(car.s));
    car.stuck = 0;
    car.root.visible = true;
    car.head.opacity = 1;
    this.place(car);
    return true;
  }

  private place(car: Car): void {
    if (!car.path) return;
    car.path.at(car.s, this.tmp);
    car.x = this.tmp.x;
    car.z = this.tmp.z;
    car.heading = this.tmp.heading;
    car.root.position.set(car.x, 0, car.z);
    car.root.rotation.y = car.heading + Math.PI; // the model's front is −z
  }

  /**
   * `people`: Thomas and every man standing (they brake for them). Returns how hard a moving car hit Thomas (m/s)
   * and which way to shove him, if he is in one's way.
   */
  update(dt: number, thomas: Pt, people: readonly Pt[]): { push: Pt; speed: number } | null {
    if (!this.cars.length) return null;
    this.spawn(dt);
    let hit: { push: Pt; speed: number } | null = null;
    for (const car of this.cars) {
      if (car.parked > 0) {
        car.parked -= dt;
        if (car.parked <= 0) this.leave(car);
        else hit = this.shove(car, thomas, 0) ?? hit;
        continue;
      }
      const path = car.path;
      if (!path) continue;
      const blocked = this.blocked(car, people);
      if (blocked) car.stuck += dt;
      else car.stuck = 0;
      const target = blocked ? 0 : path.speedLimit(car.s);
      car.v = car.v < target ? Math.min(target, car.v + ACCEL * dt) : Math.max(target, car.v - BRAKE * 1.4 * dt);
      car.brake.opacity = car.v > target + 0.2 || car.v < 0.3 ? 1 : 0.45;
      car.s += car.v * dt;
      if (car.s >= path.length) {
        car.s = path.length;
        this.place(car);
        this.arrive(car);
        continue;
      }
      this.place(car);
      hit = this.shove(car, thomas, car.v) ?? hit;
    }
    return hit;
  }

  private spawn(dt: number): void {
    this.throughTimer -= dt;
    if (this.throughTimer <= 0) {
      const busy = this.cars.filter((c) => c.path && c.kind === 'through').length;
      if (busy < 4) this.start(throughRoute(Math.random() < 0.5), 'through', -1);
      this.throughTimer = 4 + Math.random() * 7;
    }
    this.crossTimer -= dt;
    if (this.crossTimer <= 0) {
      const busy = this.cars.filter((c) => c.path && c.kind === 'cross').length;
      if (busy < 2) this.start(crossRoute(Math.random() < 0.5, Math.random() < 0.6), 'cross', -1);
      this.crossTimer = 9 + Math.random() * 12;
    }
    this.inTimer -= dt;
    if (this.inTimer <= 0) {
      this.inTimer = 30 + Math.random() * 40;
      const spot = this.spotTaken.findIndex((t) => !t);
      if (spot >= 0 && this.start(inRoute(Math.random() < 0.6, PARKING[spot]), 'in', spot)) this.spotTaken[spot] = true;
    }
  }

  /** End of a route: parked at the curb, or gone into the fog. */
  private arrive(car: Car): void {
    if (car.kind === 'in') {
      car.path = null;
      car.v = 0;
      car.parked = 15 + Math.random() * 25;
      car.head.opacity = 0.15; // lights off but for the parking lights
      car.brake.opacity = 0.3;
      return;
    }
    if (car.spot >= 0) this.spotTaken[car.spot] = false;
    car.path = null;
    car.spot = -1;
    car.root.visible = false;
  }

  private leave(car: Car): void {
    car.parked = 0;
    const spot = PARKING[car.spot];
    const r = Math.random();
    car.path = r < 0.4 ? outEastRoute(spot) : outRoute(spot, r < 0.7);
    car.kind = 'out';
    car.s = 0;
    car.v = 0;
    car.head.opacity = 1;
  }

  /** Someone, or another car, on the road just ahead. */
  private blocked(car: Car, people: readonly Pt[]): boolean {
    const path = car.path;
    if (!path) return false;
    const look = 3.5 + (car.v * car.v) / (2 * BRAKE);
    for (let d = 1.5; d <= look + HALF_L; d += 1) {
      path.at(Math.min(path.length, car.s + d), this.tmp);
      for (const p of people) if (Math.hypot(p.x - this.tmp.x, p.z - this.tmp.z) < 1.7) return true;
      // Other cars give way only so long, so two at a junction can't wait on each other for ever.
      if (car.stuck > 5) continue;
      for (const o of this.cars) {
        if (o === car || (!o.path && !o.parked) || !o.root.visible) continue;
        if (d > 2.5 && Math.hypot(o.x - this.tmp.x, o.z - this.tmp.z) < 2.2) return true;
      }
    }
    return false;
  }

  /** Thomas inside a car's outline: which way out (sideways), and how fast it was going. */
  private shove(car: Car, p: Pt, speed: number): { push: Pt; speed: number } | null {
    const fx = Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    const dx = p.x - car.x;
    const dz = p.z - car.z;
    const along = dx * fx + dz * fz;
    const side = dx * fz - dz * fx;
    const r = 0.35;
    if (Math.abs(along) > HALF_L + r || Math.abs(side) > HALF_W + r) return null;
    const out = (HALF_W + r + 0.05 - Math.abs(side)) * (side < 0 ? -1 : 1);
    return { push: { x: fz * out, z: -fx * out }, speed };
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    this.glow.dispose();
    for (const c of this.cars) {
      c.head.dispose();
      c.brake.dispose();
    }
  }
}
