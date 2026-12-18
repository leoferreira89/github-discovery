import { describe, expect, it } from 'vitest';
import type { Aabb } from './collision';
import { ROCK, rockArc } from './rock-throw';

const flat = () => 0;
const out = new Float32Array(ROCK.points * 3);

describe('rock throw (2026-12-18)', () => {
  it('flies forward (yaw 0 is -z) and lands on the floor', () => {
    const { landing, count } = rockArc(0, 1.6, 0, 0, 0.3, [], flat, out);
    expect(landing.wall).toBe(false);
    expect(landing.y).toBe(0);
    expect(landing.z).toBeLessThan(-8);
    expect(Math.abs(landing.x)).toBeLessThan(1e-6);
    expect(count).toBeGreaterThan(10);
    // The arc's last point is the landing.
    expect(out[(count - 1) * 3 + 2]).toBeCloseTo(landing.z, 5);
  });

  it('throws further aimed higher, up to its limit', () => {
    const low = rockArc(0, 1.6, 0, 0, 0, [], flat, out).landing.z;
    const high = rockArc(0, 1.6, 0, 0, 0.6, [], flat, out).landing.z;
    expect(high).toBeLessThan(low);
    // Past maxPitch it's clamped: no straight-up throws.
    const up = rockArc(0, 1.6, 0, 0, 3, [], flat, out).landing.z;
    expect(up).toBeCloseTo(rockArc(0, 1.6, 0, 0, ROCK.maxPitch, [], flat, out).landing.z, 5);
  });

  it('stops at a wall and drops at its foot', () => {
    const wall: Aabb = { minX: -5, maxX: 5, minZ: -4.2, maxZ: -4, minY: 0, maxY: 3 };
    const { landing } = rockArc(0, 1.6, 0, 0, 0.3, [wall], flat, out);
    expect(landing.wall).toBe(true);
    expect(landing.z).toBeGreaterThan(-4.01);
    expect(landing.z).toBeLessThan(-3.8);
    expect(landing.y).toBe(0);
  });

  it('turns with the yaw', () => {
    const { landing } = rockArc(0, 1.6, 0, Math.PI / 2, 0.3, [], flat, out);
    expect(landing.x).toBeLessThan(-8);
    expect(Math.abs(landing.z)).toBeLessThan(1e-6);
  });
});
