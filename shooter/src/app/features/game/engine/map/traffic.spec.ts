import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAR_MODELS } from './cars';
import {
  type Blocker,
  HORN_CD,
  HORN_FIRST,
  hornFor,
  type HornState,
  inRoute,
  type MovingCar,
  outRoute,
  PARKING,
  Path,
  throughRoute,
  Traffic,
} from './traffic';

describe('traffic routes (spec 0018)', () => {
  const at = (p: Path, s: number) => {
    const o = { x: 0, z: 0, heading: 0 };
    p.at(s, o);
    return o;
  };

  it('samples a straight route evenly, at cruise speed', () => {
    const p = new Path([{ x: 0, z: 0 }, { x: 0, z: -100 }], 0);
    expect(p.length).toBeCloseTo(100, 0);
    expect(at(p, 50).z).toBeCloseTo(-50, 1);
    expect(p.speedLimit(50)).toBe(11);
  });

  it('slows for a corner, and ahead of it', () => {
    const p = new Path([{ x: 0, z: 0 }, { x: 0, z: -50 }, { x: 50, z: -50 }], 6);
    const corner = 50 - 6 + 4;
    expect(p.speedLimit(corner)).toBeLessThan(6);
    expect(p.speedLimit(corner - 10)).toBeLessThan(11);
    expect(p.speedLimit(5)).toBe(11);
  });

  it('the avenue runs both ways, northbound on its east side', () => {
    const n = throughRoute(true);
    const s = throughRoute(false);
    expect(at(n, 0).z).toBeGreaterThan(at(n, 10).z);
    expect(at(n, 0).x).toBeGreaterThan(at(s, 0).x);
  });

  it('a car turns in, parks along the curb, and comes back out the other way', () => {
    const spot = PARKING[0];
    const inn = inRoute(true, spot);
    const end = at(inn, inn.length);
    expect(end.z).toBeCloseTo(spot.z, 1);
    expect(Math.sin(end.heading)).toBeGreaterThan(0.95); // facing east, along the curb
    const out = outRoute(spot, true);
    expect(at(out, 0).x).toBeCloseTo(end.x, 1);
    const later = at(out, 20);
    expect(later.z).toBeLessThan(0); // across in the westbound lane after the U-turn
    expect(at(out, out.length).z).toBeLessThan(-100); // over the bridge
  });
});

describe('across town (spec 0019)', () => {
  it('runs from the avenue along Delancey into the side street, and back', async () => {
    const { crossRoute } = await import('./traffic');
    const o = { x: 0, z: 0, heading: 0 };
    const east = crossRoute(true, true);
    east.at(east.length, o);
    expect(o.x).toBeCloseTo(40.1, 1);
    expect(o.z).toBeGreaterThan(200);
    const west = crossRoute(false, false);
    west.at(0, o);
    expect(o.z).toBeGreaterThan(200);
    west.at(west.length, o);
    expect(o.z).toBeLessThan(-100);
  });
});

describe('the horn (spec 0033): only at someone in the way', () => {
  const fresh = (v = 0): HornState => ({ v, waited: 0, honked: false, leaned: false, hornCd: 0 });
  /** Runs `seconds` of frames against `blocker`, and lists what the horn did. */
  const run = (car: HornState, blocker: Blocker, seconds: number, dt = 1 / 60): string[] => {
    const out: string[] = [];
    for (let t = 0; t < seconds; t += dt) {
      const h = hornFor(car, blocker, dt);
      if (h) out.push(h);
    }
    return out;
  };

  it('never on a clear road, and never at another car', () => {
    const car = fresh();
    expect(run(car, null, 60)).toEqual([]);
    expect(run(car, 'car', 60)).toEqual([]);
  });

  it('honks once at someone who stays in front, leans on it once, then keeps quiet', () => {
    const car = fresh();
    expect(run(car, 'person', HORN_FIRST - 0.1)).toEqual([]);
    expect(run(car, 'person', 0.2)).toEqual(['horn']);
    expect(run(car, 'person', 30)).toEqual(['hornLong']);
  });

  it('honks at once if it had to brake hard for him', () => {
    expect(run(fresh(9), 'person', 0.05)).toEqual(['horn']);
  });

  it('does not spam when he steps in and out of its way', () => {
    const car = fresh();
    const heard: string[] = [];
    for (let i = 0; i < 10; i++) heard.push(...run(car, 'person', 1), ...run(car, null, 0.5));
    // 15 s of in-and-out: a honk, then one more each time the cool-down (HORN_CD) has run out.
    expect(heard.every((h) => h === 'horn')).toBe(true);
    expect(heard.length).toBeLessThanOrEqual(Math.ceil(15 / HORN_CD));
    expect(heard.length).toBeGreaterThanOrEqual(2);
  });
});

describe('the cars honk at Thomas standing in the road, not otherwise (spec 0033)', () => {
  const ctx2d = { createRadialGradient: () => ({ addColorStop: () => undefined }), fillRect: () => undefined, fillStyle: '' };
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx2d as unknown as CanvasRenderingContext2D);
  });
  afterEach(() => vi.restoreAllMocks());

  const street = async () => {
    const models = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1.4, 5));
    body.name = CAR_MODELS[0];
    models.add(body);
    const traffic = new Traffic(new THREE.Scene(), Promise.resolve(models));
    await Promise.resolve();
    await Promise.resolve();
    const events: { kind: string; x: number; z: number }[] = [];
    traffic.onEvent = (kind, x, z) => events.push({ kind, x, z });
    return { traffic, events };
  };
  const far = { x: 500, z: 500 };

  it('a clear road: cars come and go for two minutes without a honk', async () => {
    const { traffic, events } = await street();
    for (let t = 0; t < 120; t += 1 / 30) traffic.update(1 / 30, far, [far]);
    expect(events.filter((e) => e.kind !== 'brake')).toEqual([]);
  });

  it('Thomas in front of a car: it stops, honks once, then leans on it', async () => {
    const { traffic, events } = await street();
    const cars: MovingCar[] = [];
    expect(traffic.moving(cars)).toBeGreaterThan(0);
    const a = { ...cars[0] };
    traffic.update(0.1, far, [far]);
    traffic.moving(cars);
    const b = cars.find((c) => c.id === a.id);
    if (!b) throw new Error('the car went');
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    // 12 m ahead of it, in its lane.
    const thomas = { x: b.x + ((b.x - a.x) / d) * 12, z: b.z + ((b.z - a.z) / d) * 12 };
    for (let t = 0; t < 10; t += 1 / 30) traffic.update(1 / 30, thomas, [thomas]);
    const atHim = events.filter((e) => e.kind !== 'brake' && Math.hypot(e.x - thomas.x, e.z - thomas.z) < 14);
    expect(atHim.map((e) => e.kind)).toEqual(['horn', 'hornLong']);
  });
});
