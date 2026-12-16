import * as THREE from 'three';
import { LightPool, POOL_FADE_RATE, PoolAssigner, sourceScore } from './light-pool';

describe('light pool (spec 0035 #2)', () => {
  const lit = (a: PoolAssigner) => a.slots.filter((s) => s.source >= 0).map((s) => s.source).sort((x, y) => x - y);

  it('scores by distance, out of view far behind, a dead lamp never', () => {
    const at = { x: 0, y: 0, z: 0 };
    expect(sourceScore({ x: 3, y: 4, z: 0, reach: 22, intensity: 38 }, at, true)).toBeCloseTo(5);
    expect(sourceScore({ x: 3, y: 4, z: 0, reach: 22, intensity: 38 }, at, false)).toBeGreaterThan(500);
    expect(sourceScore({ x: 1, y: 0, z: 0, reach: 22, intensity: 0 }, at, true)).toBe(Infinity);
  });

  it('gives the slots to the nearest sources, at full strength once faded in', () => {
    const a = new PoolAssigner(3);
    const scores = [50, 5, 40, 10, 2, Infinity];
    a.update(scores, 1);
    expect(lit(a)).toEqual([1, 3, 4]);
    expect(a.slots.every((s) => s.weight === 1)).toBe(true);
  });

  it('never uses more lights than its size, and fades a swap out before the new one comes in', () => {
    const a = new PoolAssigner(2);
    a.update([1, 2, 30], 1);
    expect(lit(a)).toEqual([0, 1]);
    // Source 2 comes close, source 1 goes far: 1 fades out over 1/POOL_FADE_RATE s, then 2 takes its slot.
    const step = 0.5 / POOL_FADE_RATE;
    a.update([1, 30, 2], step);
    expect(lit(a), 'still fading out').toEqual([0, 1]);
    expect(a.slots.find((s) => s.source === 1)?.weight).toBeCloseTo(0.5);
    a.update([1, 30, 2], step);
    expect(lit(a)).toEqual([0, 2]);
    expect(a.slots.length).toBe(2);
    expect(a.slots.find((s) => s.source === 2)?.weight).toBeLessThan(1); // fading in
  });

  it('lets a shot-out lamp go', () => {
    const a = new PoolAssigner(2);
    a.update([1, 2, 3], 1);
    a.update([Infinity, 2, 3], 1);
    expect(lit(a)).toEqual([1, 2]);
  });

  it('hides the lamps it stands in for, keeps its own light count, and copies the chosen lamp', () => {
    const parent = new THREE.Group();
    const lamps = [0, 10, 20, 30].map((x) => {
      const l = new THREE.PointLight(0xff8800, 38, 22, 1.5);
      l.position.set(x, 4, 0);
      parent.add(l);
      return l;
    });
    const pool = new LightPool(lamps, 2);
    parent.add(pool.group);
    expect(lamps.every((l) => !l.visible)).toBe(true);
    pool.update(0.016, new THREE.Vector3(0, 1, 0), null);
    const real = pool.group.children as THREE.PointLight[];
    expect(real.length).toBe(2);
    const xs = real.map((l) => l.position.x).sort((x, y) => x - y);
    expect(xs).toEqual([0, 10]);
    expect(real[0].intensity).toBeCloseTo(38); // the first frame snaps in
    expect(real[0].distance).toBe(22);
    lamps[0].intensity = 0; // shot out
    for (let i = 0; i < 30; i++) pool.update(0.05, new THREE.Vector3(0, 1, 0), null);
    expect(real.map((l) => l.position.x).sort((x, y) => x - y)).toEqual([10, 20]);
    pool.resize(4);
    expect(pool.group.children.length).toBe(4);
  });
});
