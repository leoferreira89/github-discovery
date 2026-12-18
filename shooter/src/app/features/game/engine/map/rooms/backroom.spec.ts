import { describe, expect, it } from 'vitest';
import type { Aabb } from '../../collision';
import { ResourceBag } from '../kit';
import { BACKROOM_GUARDS, BACKROOM_ORIGIN, BACKROOM_SPOTS, buildBackroom } from './backroom';
import { buildHartsRoom } from './harts-room';

interface P {
  x: number;
  z: number;
}

const room = buildBackroom(new ResourceBag());
/** What stands on the floor (the lid over the room is up at the ceiling). */
const floorBoxes = room.boxes.filter((b) => b.minY < 1.0 && b.maxY > 0.1);

/** Does the segment a→b come within `r` of the box (the box grown by r, on the ground)? */
function hits(a: P, b: P, box: Aabb, r: number): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [o, d, lo, hi] of [
    [a.x, b.x - a.x, box.minX - r, box.maxX + r],
    [a.z, b.z - a.z, box.minZ - r, box.maxZ + r],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (o <= lo || o >= hi) return false;
      continue;
    }
    let u = (lo - o) / d;
    let v = (hi - o) / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u);
    t1 = Math.min(t1, v);
    if (t0 >= t1) return false;
  }
  return true;
}
const clear = (a: P, b: P, r: number) => floorBoxes.every((box) => !hits(a, b, box, r));
const local = (x: number, z: number): P => ({ x: BACKROOM_ORIGIN.x + x, z: BACKROOM_ORIGIN.z + z });
const path = (pts: [number, number][]) => pts.map(([x, z]) => local(x, z));

describe('the back room (spec 0041)', () => {
  it('walks every patrol leg in a clear straight line, 0.5 m round the man (E4)', () => {
    for (const [name, beat] of [
      ['aisle', BACKROOM_GUARDS.aisle],
      ['desk', BACKROOM_GUARDS.desk],
      ['bay', BACKROOM_GUARDS.bay],
    ] as const) {
      for (let i = 0; i < beat.length; i++) expect(clear(beat[i], beat[(i + 1) % beat.length], 0.5), `${name} leg ${i}`).toBe(true);
    }
  });

  it('stands the posted men on clear floor', () => {
    for (const post of [BACKROOM_GUARDS.table, BACKROOM_GUARDS.tin]) expect(clear(post, post, 0.25)).toBe(true);
  });

  it('puts Thomas down clear of everything, and every prompt where he can reach it (E4)', () => {
    // Where he is placed: the whole capsule clear.
    for (const s of [BACKROOM_SPOTS.arrive, BACKROOM_SPOTS.fromTunnel]) expect(clear(s, s, 0.5)).toBe(true);
    // A prompt's spot is never inside anything, and some floor within 0.8 m of it (inside every prompt's radius) takes him.
    for (const [name, s] of Object.entries(BACKROOM_SPOTS)) {
      expect(clear(s, s, 0), `${name} inside a box`).toBe(true);
      const reachable = Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2).some((a) => {
        const p = { x: s.x + Math.cos(a) * 0.8, z: s.z + Math.sin(a) * 0.8 };
        return clear(p, p, 0.45);
      });
      expect(reachable, name).toBe(true);
    }
  });

  it('lets him walk each route: the dark wall, the counting house, out of the nook (spec 0041 §5)', () => {
    const routes: Record<string, [number, number][]> = {
      // The nook, round the rack's end, along the dark north strip, the aisle mouth, through DN, round stack E.
      darkWall: [[-9.3, -6.6], [-9.3, -4.0], [-7.0, -4.0], [-6.6, -6.0], [-2.7, -6.0], [1.5, -4.4], [3.5, -4.4], [4.6, -1.0], [5.0, 1.4], [6.0, 1.4], [7.3, 3.4]],
      // The west lane, behind the card man, DC, the east strip, DB, the tinsmith's back, DS, the trapdoor.
      countingHouse: [[-9.3, -4.0], [-6.2, -2.8], [-5.9, -0.6], [-6.6, 2.0], [-6.6, 3.0], [-5.3, 4.5], [-5.3, 6.4], [-3.3, 6.4], [-3.0, 5.9], [2.0, 5.9], [3.5, 5.9], [7.3, 3.4]],
      // The main opening for the pallet jack, past crates G.
      main: [[-2.6, 0.0], [-1.2, -0.2], [3.5, -0.2]],
    };
    for (const [name, pts] of Object.entries(routes)) {
      const p = path(pts);
      for (let i = 1; i < p.length; i++) expect(clear(p[i - 1], p[i], 0.45), `${name} leg ${i}`).toBe(true);
    }
  });

  it("keeps the bigger shell clear of Hart's room", () => {
    const extent = (boxes: readonly Aabb[]) => ({
      minX: Math.min(...boxes.map((b) => b.minX)),
      maxX: Math.max(...boxes.map((b) => b.maxX)),
      minZ: Math.min(...boxes.map((b) => b.minZ)),
      maxZ: Math.max(...boxes.map((b) => b.maxZ)),
    });
    const a = extent(room.boxes);
    const b = extent(buildHartsRoom(new ResourceBag()).boxes);
    const overlap = a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
    expect(overlap).toBe(false);
  });

  it('keeps to the light budget: six point lights, three of them shootable, none casting shadows', () => {
    const points: unknown[] = [];
    room.group.traverse((o) => {
      if ((o as { isPointLight?: boolean }).isPointLight) {
        points.push(o);
        expect((o as { castShadow: boolean }).castShadow).toBe(false);
      }
    });
    expect(points.length).toBe(6);
    expect(room.shootable.length).toBe(3);
  });
});
