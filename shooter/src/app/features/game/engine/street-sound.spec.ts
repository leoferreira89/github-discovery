import { describe, expect, it } from 'vitest';
import { GUTTERS, NEON_SIGNS, nearestTwo } from './street-sound';

describe('the street soundscape (spec 0033)', () => {
  it('has a downspout in each of the six alley mouths on Delancey, and five signs', () => {
    expect(GUTTERS.map((g) => [g.x, g.z]).sort((a, b) => a[0] - b[0])).toEqual([
      [-72.5, -11],
      [-60.5, 11],
      [-57.5, -11],
      [10, -11],
      [25.5, 11],
      [47.5, -11],
    ]);
    expect(NEON_SIGNS.length).toBe(5);
  });

  it('picks the two nearest, or -1 when there are fewer', () => {
    const out: [number, number] = [0, 0];
    const pts = [
      { x: 10, z: 0 },
      { x: 1, z: 0 },
      { x: 5, z: 0 },
    ];
    nearestTwo(pts, 3, { x: 0, z: 0 }, out);
    expect(out).toEqual([1, 2]);
    nearestTwo(pts, 1, { x: 0, z: 0 }, out);
    expect(out).toEqual([0, -1]);
    nearestTwo(pts, 0, { x: 0, z: 0 }, out);
    expect(out).toEqual([-1, -1]);
  });
});
