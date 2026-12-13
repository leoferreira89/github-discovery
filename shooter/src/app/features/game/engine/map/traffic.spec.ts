import { inRoute, outRoute, PARKING, Path, throughRoute } from './traffic';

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
