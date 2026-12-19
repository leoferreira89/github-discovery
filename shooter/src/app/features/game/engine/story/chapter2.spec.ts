import { describe, expect, it } from 'vitest';
import type { Aabb } from '../collision';
import { DOCK_GATES, DOCK_HALF, DOCK_ROCKS, DOCK_X, DOCK_ZONES, dockBoxes, searchlightAt, SEARCHLIGHT } from '../map/dock/dock-layout';
import { DOCK_MEN, RESTART_IN } from './chapter2';

/** A man's half width, and a little air. */
const ROOM = 0.45;
const boxes = dockBoxes();
const inside = (b: Aabb, x: number, z: number, r = 0): boolean => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r;
const blocked = (x: number, z: number, r = ROOM): boolean => boxes.some((b) => inside(b, x, z, r));

describe('Dock Seven: the men and the ground they stand on (spec 0043)', () => {
  it('has fourteen men, in six zones, each with his own name', () => {
    expect(DOCK_MEN.length).toBe(DOCK_ZONES.length);
    const all = DOCK_MEN.flat();
    expect(all.length).toBe(14);
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
  });

  it('stands every man in his own zone, clear of the scenery', () => {
    DOCK_MEN.forEach((men, k) => {
      const z = DOCK_ZONES[k];
      for (const m of men) {
        expect(m.x, m.id).toBeGreaterThan(z.x0);
        expect(m.x, m.id).toBeLessThan(z.x1);
        expect(Math.abs(m.z), m.id).toBeLessThan(DOCK_HALF);
        expect(blocked(m.x, m.z), `${m.id} stands in something`).toBe(false);
      }
    });
  });

  it('walks every beat in a clear straight line', () => {
    for (const m of DOCK_MEN.flat()) {
      const pts = m.patrol;
      if (!pts) continue;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
        for (let s = 0; s <= steps; s++) {
          const x = a.x + ((b.x - a.x) * s) / steps;
          const z = a.z + ((b.z - a.z) * s) / steps;
          expect(blocked(x, z), `${m.id}'s beat is blocked at ${(x - DOCK_X).toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
        }
      }
    }
  });

  it('leaves each gate open to walk through, and each restart and rock pile on free ground', () => {
    for (const g of DOCK_GATES) {
      const mid = (g.z0 + g.z1) / 2;
      for (const x of [g.x - 1.2, g.x, g.x + 1.2]) expect(blocked(x, mid, 0.3), `gate at ${g.x - DOCK_X}`).toBe(false);
    }
    for (const z of DOCK_ZONES) {
      expect(blocked(z.start.x, z.start.z), `start of ${z.id}`).toBe(false);
      expect(blocked(z.start.x + RESTART_IN, z.start.z), `restart of ${z.id}`).toBe(false);
    }
    for (const r of DOCK_ROCKS) expect(blocked(r.x, r.z, 0.15)).toBe(false);
  });

  it("keeps the searchlight's pool on the apron", () => {
    const apron = DOCK_ZONES[3];
    for (let t = 0; t < 40; t += 0.25) {
      const p = searchlightAt(t);
      expect(p.x - SEARCHLIGHT.radius).toBeGreaterThan(apron.x0 - 1);
      expect(p.x + SEARCHLIGHT.radius).toBeLessThan(apron.x1 + 1);
      expect(Math.abs(p.z) + SEARCHLIGHT.radius).toBeLessThan(DOCK_HALF + 0.5);
    }
  });
});
