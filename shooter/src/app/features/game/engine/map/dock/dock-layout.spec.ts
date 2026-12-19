import type { Vec2 } from '../../collision';
import { DOCK_GATES, DOCK_HALF, DOCK_LAMPS, DOCK_LEN, DOCK_ROCKS, DOCK_SPOTS, DOCK_ZONES, dockBoxes, dx, searchlightAt, SEARCHLIGHT } from './dock-layout';

const boxes = dockBoxes();
/** Is (x, z) within `r` of a collision box (or inside one)? */
const blocked = (p: Vec2, r = 0): boolean => boxes.some((b) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r);
/** On the dock's walkable ground: the strip, and past the warehouse only the pier. */
const onDock = (p: Vec2): boolean => {
  if (p.x < dx(-0.8) || p.x > dx(DOCK_LEN) || p.z < -DOCK_HALF || p.z > DOCK_HALF) return false;
  return p.x <= dx(180.6) || (p.z >= -5 && p.z <= 7);
};
/** Free ground a man (radius 0.3) can stand on within `reach` of p. */
const freeNear = (p: Vec2, reach: number): boolean => {
  for (let i = -8; i <= 8; i++) {
    for (let j = -8; j <= 8; j++) {
      const q = { x: p.x + (i / 8) * reach, z: p.z + (j / 8) * reach };
      if (Math.hypot(q.x - p.x, q.z - p.z) <= reach && onDock(q) && !blocked(q, 0.3)) return true;
    }
  }
  return false;
};

describe('Dock Seven layout (spec 0043)', () => {
  it('starts every zone on free ground, inside the zone', () => {
    for (const z of DOCK_ZONES) {
      expect(onDock(z.start), z.id).toBe(true);
      expect(blocked(z.start, 0.3), z.id).toBe(false);
      expect(z.start.x >= z.x0 && z.start.x <= z.x1, z.id).toBe(true);
    }
  });

  it('puts every rock pile on free ground', () => {
    for (const r of DOCK_ROCKS) {
      expect(onDock(r), `${r.x},${r.z}`).toBe(true);
      expect(blocked(r, 0.3), `${r.x},${r.z}`).toBe(false);
    }
  });

  it('keeps every spot out of the boxes, and those on a solid within 1.6 m of free ground', () => {
    // The boat's spot is where she lies, on the water: not a place to stand.
    const spots = Object.entries(DOCK_SPOTS).filter(([id]) => id !== 'boat');
    for (const [id, p] of spots) {
      expect(blocked(p), id).toBe(false);
      expect(freeNear(p, 1.6), id).toBe(true);
    }
  });

  it('leaves each gate opening clear of every box', () => {
    for (const g of DOCK_GATES) {
      for (let x = g.x - 1; x <= g.x + 1; x += 0.25) {
        for (let z = g.z0 + 0.35; z <= g.z1 - 0.35; z += 0.25) expect(blocked({ x, z }), `${g.zone} at ${x},${z}`).toBe(false);
      }
      expect(g.past).toBeGreaterThan(g.x);
    }
  });

  it('keeps the lamps inside the strip and their glass out of the boxes', () => {
    for (const l of DOCK_LAMPS) {
      expect(l.x >= dx(0) && l.x <= dx(DOCK_LEN), `${l.x}`).toBe(true);
      expect(Math.abs(l.z) <= DOCK_HALF, `${l.z}`).toBe(true);
      expect(blocked(l), `${l.x},${l.z}`).toBe(false);
      expect(l.y).toBeGreaterThan(2.5);
    }
  });

  it('sweeps the searchlight over the apron, writing into the vector it is given', () => {
    const out = { x: 0, z: 0 };
    for (let t = 0; t < 40; t += 0.5) {
      const p = searchlightAt(t, out);
      expect(p).toBe(out);
      expect(p.x).toBeGreaterThanOrEqual(dx(110));
      expect(p.x).toBeLessThanOrEqual(dx(150));
      expect(Math.abs(p.z)).toBeLessThanOrEqual(DOCK_HALF);
    }
    expect(searchlightAt(3)).toEqual(searchlightAt(3, { x: 0, z: 0 }));
    expect(SEARCHLIGHT.radius).toBeGreaterThan(0);
  });
});
