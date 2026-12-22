import { describe, expect, it, vi } from 'vitest';
import type { Aabb } from '../collision';
import { DOCK_FLOOR, DOCK_GATES, dockBoxes, dx } from '../map/dock/dock-layout';
import { collisionBoxes, STREET_FLOOR } from '../map/layout';
import { ResourceBag } from '../map/kit';
import { BACKROOM_BOUNDS, buildBackroom } from '../map/rooms/backroom';
import { buildHotelFloor, HOTEL_FLOOR_BOUNDS } from '../map/rooms/hotel-floor';
import { buildTunnel, TUNNEL_BOUNDS } from '../map/rooms/tunnel';
import { HER_FLOOR, ROOF, ROOF2, ROOF3, WHITLOCK_DROPS, WHITLOCK_FLOORS, WHITLOCK_SPOTS, whitlockBoxes, wx } from '../map/whitlock/whitlock-layout';
import { herBoxes } from '../map/whitlock/whitlock-rooms';
import { AMBUSH, BACKROOM_MEN, HOTEL_MEN, LOOKOUTS, TUNNEL_MEN, YARD_GUARDS } from './chapter1';
import { DOCK_MEN } from './chapter2';
import { WHITLOCK_MEN } from './chapter3';
import type { GuardSpec } from './guards';
import { Nav, NavArea, NavLink, NavPoint, NavSpot } from './nav';

// The ways round everything (spec 0057 N1, N2), on the maps' own boxes and for the men who walk them.

vi.stubGlobal('ResizeObserver', class {});

interface Place {
  boxes: Aabb[];
  areas: readonly NavArea[];
  links?: readonly NavLink[];
  men: readonly GuardSpec[];
}
const PLACES: Record<string, () => Place> = {
  street: () => ({ boxes: collisionBoxes(), areas: [STREET_FLOOR], men: [...LOOKOUTS, ...YARD_GUARDS, ...AMBUSH] }),
  'back room': () => ({ boxes: buildBackroom(new ResourceBag()).boxes, areas: [BACKROOM_BOUNDS], men: BACKROOM_MEN }),
  tunnel: () => ({ boxes: buildTunnel(new ResourceBag()).boxes, areas: [TUNNEL_BOUNDS], men: TUNNEL_MEN }),
  'hotel floor': () => ({ boxes: buildHotelFloor(new ResourceBag()).boxes, areas: [HOTEL_FLOOR_BOUNDS], men: HOTEL_MEN }),
  dock: () => ({ boxes: dockBoxes(), areas: DOCK_FLOOR, men: DOCK_MEN.flat() }),
  whitlock: () => ({ boxes: [...whitlockBoxes(), ...herBoxes()], areas: WHITLOCK_FLOORS, links: WHITLOCK_DROPS, men: WHITLOCK_MEN.flat() }),
};

/** Written apart from nav.ts on purpose: does the walk a..b, `r` either side, run into a box a man can't step over? */
function runsInto(boxes: readonly Aabb[], a: NavPoint, b: NavPoint, y: number, r: number): Aabb | undefined {
  const solid = boxes.filter((k) => !k.moves && k.maxY > y + 0.4 && k.minY < y + 1.6);
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    const hit = solid.find((k) => x > k.minX - r && x < k.maxX + r && z > k.minZ - r && z < k.maxZ + r);
    if (hit) return hit;
  }
  return undefined;
}

describe('the ways round things (spec 0057)', () => {
  for (const [name, make] of Object.entries(PLACES)) {
    it(`${name}: every man can walk his beat, and no way runs through anything`, () => {
      const p = make();
      const nav = new Nav(() => p.boxes, p.areas, p.links);
      const wrong: string[] = [];
      for (const m of p.men) {
        const y = m.y ?? 0;
        const stops = [{ x: m.x, y, z: m.z }, ...(m.patrol ?? []).map((q) => ({ x: q.x, y, z: q.z }))];
        expect(nav.knows(stops[0]), m.id).toBe(true);
        for (let i = 0; i < stops.length; i++) {
          const from = stops[i];
          const to = stops[(i + 1) % stops.length];
          const way = nav.route(from, to);
          const end = way[way.length - 1];
          if (Math.hypot(end.x - to.x, end.z - to.z) > 0.6) wrong.push(`${m.id} ${i}: ends ${JSON.stringify(end)}, not ${JSON.stringify(to)}`);
          for (let k = 1; k < way.length; k++) {
            const hit = runsInto(p.boxes, way[k - 1], way[k], y, 0.55);
            if (hit) wrong.push(`${m.id} ${i}: through ${JSON.stringify(hit)}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    });

    it(`${name}: every point of it is on the floor, clear of everything`, () => {
      const p = make();
      const nav = new Nav(() => p.boxes, p.areas, p.links);
      for (const a of p.areas) {
        const at = { x: (a.minX + a.maxX) / 2, y: a.y, z: (a.minZ + a.maxZ) / 2 };
        for (const q of nav.pointsAt(at)) {
          expect(q.x > a.minX && q.x < a.maxX && q.z > a.minZ && q.z < a.maxZ).toBe(true);
          expect(runsInto(p.boxes, q, q, a.y, 0.55)).toBeUndefined();
        }
      }
    });
  }

  it('between any two men of the dock there is a way with its gates open, and none with one shut', () => {
    const p = PLACES['dock']();
    const nav = new Nav(() => p.boxes, p.areas);
    const men = p.men.map((m): NavSpot => ({ x: m.x, y: 0, z: m.z }));
    for (let i = 1; i < men.length; i++) expect(nav.distance(men[i - 1], men[i]), `${p.men[i - 1].id} to ${p.men[i].id}`).toBeLessThan(120);
    const g = DOCK_GATES[2];
    const leaf: Aabb = { minX: g.x - 0.3, maxX: g.x + 0.3, minZ: g.z0, maxZ: g.z1, minY: 0, maxY: g.height, moves: true };
    const shut = new Nav(() => [...p.boxes, leaf], p.areas);
    const a = { x: g.x - 6, y: 0, z: (g.z0 + g.z1) / 2 };
    const b = { x: g.x + 6, y: 0, z: a.z };
    expect(shut.distance(a, b)).toBe(Infinity);
    const near = shut.route(a, b);
    expect(near[near.length - 1].x).toBeLessThan(g.x);
    leaf.minX = leaf.maxX = -1e5; // it opens: the same graph knows
    expect(shut.distance(a, b)).toBeLessThan(20);
  });

  it('the dock lanes: from one to the other the way is round by the crossing', () => {
    const p = PLACES['dock']();
    const nav = new Nav(() => p.boxes, p.areas);
    expect(nav.distance({ x: dx(72), y: 0, z: 8 }, { x: dx(105), y: 0, z: -8 })).toBeGreaterThan(36);
  });

  it("the Whitlock: her rooms' doorways, and the roofs kept apart but for the drop", () => {
    const p = PLACES['whitlock']();
    const nav = new Nav(() => p.boxes, p.areas, p.links);
    const S = WHITLOCK_SPOTS;
    for (const k of ['crewDoor', 'crewTalk', 'crewHall', 'crewBedDoor', 'crewSearch', 'crewWardrobe'] as const) {
      expect(nav.distance({ ...S.crewIn, y: HER_FLOOR }, { ...S[k], y: HER_FLOOR }), k).toBeLessThan(30);
    }
    const down = nav.route({ x: wx(43), y: ROOF, z: -18.4 }, { x: wx(58), y: ROOF2, z: -15 });
    expect(down[down.length - 1].x).toBeCloseTo(wx(58));
    // From the Mercantile's roof he only gets to its edge.
    const edge = nav.route({ x: wx(70.5), y: ROOF3, z: -14.4 }, { x: wx(55), y: ROOF2, z: -14.4 });
    expect(Math.min(...edge.map((q) => q.x))).toBeGreaterThan(wx(64));
  });

  it('is quick: a way across the whole dock, once the graph is warm', () => {
    const p = PLACES['dock']();
    const nav = new Nav(() => p.boxes, p.areas);
    const a = { x: dx(5), y: 0, z: 0 };
    const b = { x: dx(200), y: 0, z: 0 };
    let t = performance.now();
    nav.warm([a], 5000);
    const warm = performance.now() - t;
    t = performance.now();
    for (let i = 0; i < 20; i++) nav.route(a, b);
    const each = (performance.now() - t) / 20;
    console.log(`dock graph: ${nav.pointsAt(a).length} points, warm ${warm.toFixed(0)} ms, across ${each.toFixed(2)} ms`);
    expect(each).toBeLessThan(15);
  });
});
