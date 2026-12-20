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

describe('the back room (spec 0041, rebuilt in spec 0053)', () => {
  it('walks every patrol leg in a clear straight line, 0.5 m round the man', () => {
    for (const [name, beat] of [
      ['aisle', BACKROOM_GUARDS.aisle],
      ['desk', BACKROOM_GUARDS.desk],
      ['bay', BACKROOM_GUARDS.bay],
      ['foreman', BACKROOM_GUARDS.foreman],
    ] as const) {
      for (let i = 0; i < beat.length; i++) expect(clear(beat[i], beat[(i + 1) % beat.length], 0.5), `${name} leg ${i}`).toBe(true);
    }
  });

  it('stands the posted men on clear floor', () => {
    for (const post of [BACKROOM_GUARDS.table, BACKROOM_GUARDS.tin]) expect(clear(post, post, 0.25)).toBe(true);
  });

  it('gives the roamer a straight walk to the fuse box from his beat', () => {
    const f = BACKROOM_SPOTS.fuse;
    expect(clear(BACKROOM_GUARDS.aisle[0], { x: f.x, z: f.z + 0.6 }, 0.4)).toBe(true);
  });

  it('puts Thomas down clear of everything, and every prompt where he can reach it', () => {
    // Where he is placed: the whole capsule clear.
    for (const s of [BACKROOM_SPOTS.arrive, BACKROOM_SPOTS.fromTunnel, BACKROOM_SPOTS.chuteTop, BACKROOM_SPOTS.chuteFoot]) expect(clear(s, s, 0.5)).toBe(true);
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

  it('lets him walk each route (spec 0053)', () => {
    const routes: Record<string, [number, number][]> = {
      // The vestibule, out into the dark north lane, along it, through the north door, round the truck's nose side to the plate.
      northLane: [[-16, -11.1], [-14.5, -10.0], [-11, -10.0], [5, -10.6], [7, -10.6], [8.6, -3.6], [11.4, -3.6], [11.4, 5.6], [13.1, 7.0]],
      // Down a lane between the shelving, across the cross aisle, the south lane, the tin shop, the bay's south door.
      lanes: [[-11, -10.0], [-7, -10.4], [-7, -4.3], [-3, -4.3], [-3, 1.8], [2.3, 1.8], [2.3, 3.7], [1.4, 4.0], [1.4, 6.5], [5.2, 7.6], [7.2, 7.6], [7.6, 8.6], [12.0, 8.6], [13.1, 7.0]],
      // The card room and the counting house: the spare key, then the back door into the tin shop.
      countingHouse: [[-16, -11.1], [-15.8, -5.6], [-15.8, -4.2], [-17.0, -3.0], [-17.0, 0.6], [-16.4, 2.2], [-15.0, 2.4], [-15.0, 3.8], [-13.0, 8.0], [-10.7, 10.5], [-10.0, 9.2], [-8.0, 9.2], [-5.0, 8.0]],
      // The main opening for the pallet jack.
      main: [[1, 1.8], [4.8, 1.8], [4.8, -2.2], [7.2, -2.2]],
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

  it('keeps to the light budget: seven point lights, five of them shootable, none casting shadows', () => {
    const points: unknown[] = [];
    room.group.traverse((o) => {
      if ((o as { isPointLight?: boolean }).isPointLight) {
        points.push(o);
        expect((o as { castShadow: boolean }).castShadow).toBe(false);
      }
    });
    expect(points.length).toBe(7);
    expect(room.shootable.length).toBe(5);
  });
});
