import { clamp, damp, groundHeightAt, resolveAgainstWorld, resolveCircleAabb, type Aabb } from './collision';

const box: Aabb = { minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: 0, maxY: 2 };

describe('collision', () => {
  it('clamps values', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });

  it('damp moves toward target and converges', () => {
    const v = damp(0, 10, 10, 0.1);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(10);
    expect(damp(0, 10, 10, 10)).toBeCloseTo(10);
  });

  it('leaves a non-overlapping circle untouched', () => {
    const p = resolveCircleAabb({ x: 3, z: 0 }, 0.5, box);
    expect(p).toEqual({ x: 3, z: 0 });
  });

  it('pushes an overlapping circle out to the box edge', () => {
    const p = resolveCircleAabb({ x: 1.2, z: 0 }, 0.5, box);
    expect(p.x).toBeCloseTo(1.5);
    expect(p.z).toBeCloseTo(0);
  });

  it('pushes a circle whose centre is inside along the shallowest axis', () => {
    const p = resolveCircleAabb({ x: 0.9, z: 0 }, 0.5, box);
    expect(p.x).toBeCloseTo(1.5);
  });

  it('ignores boxes the body is above', () => {
    const p = resolveCircleAabb({ x: 0.5, z: 0 }, 0.5, box, 2.1, 1.8);
    expect(p.x).toBe(0.5);
  });

  it('keeps bodies inside the arena', () => {
    const p = resolveAgainstWorld({ x: 100, z: -100 }, 0.5, [], 40);
    expect(p).toEqual({ x: 39.5, z: -39.5 });
  });

  it('reports the top of a box as ground when standing on it', () => {
    expect(groundHeightAt({ x: 0, z: 0 }, 0.5, [box], 2)).toBe(2);
    expect(groundHeightAt({ x: 0, z: 0 }, 0.5, [box], 1)).toBe(0);
    expect(groundHeightAt({ x: 5, z: 0 }, 0.5, [box], 2)).toBe(0);
  });
});
