import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Aabb } from '../../collision';
import { taggedMeshes } from '../../interact-highlight';
import { ResourceBag } from '../kit';
import { ROOM_DOORS, ROOM_SOUND } from '.';
import { buildGunsmith, GUNSMITH_ORIGIN, GUNSMITH_PEOPLE, GUNSMITH_SPOTS } from './gunsmith';

interface P {
  x: number;
  z: number;
}

const room = buildGunsmith(new ResourceBag());
/** What stands on the floor (the lid over the room is up at the ceiling). */
const floorBoxes = room.boxes.filter((b) => b.minY < 1.0 && b.maxY > 0.1);
const local = (p: P): P => ({ x: p.x - GUNSMITH_ORIGIN.x, z: p.z - GUNSMITH_ORIGIN.z });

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

/** Every floor point Thomas (0.3 m round) can walk to from where he comes in, on a 0.1 m grid. */
function reachable(): P[] {
  const step = 0.1;
  const start = GUNSMITH_SPOTS.arrive;
  const key = (i: number, j: number) => `${i},${j}`;
  const seen = new Set<string>([key(0, 0)]);
  const out: P[] = [];
  const queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, j] = queue.shift()!;
    const p = { x: start.x + i * step, z: start.z + j * step };
    out.push(p);
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const q = { x: p.x + di * step, z: p.z + dj * step };
      const k = key(i + di, j + dj);
      if (seen.has(k) || !clear(p, q, 0.3)) continue;
      seen.add(k);
      queue.push([i + di, j + dj]);
    }
  }
  return out;
}

describe('Morelli & Sons, gunsmith', () => {
  it('puts every spot inside the room, clear of everything, with floor he can reach in arm’s length', () => {
    for (const [name, s] of Object.entries(GUNSMITH_SPOTS)) {
      const l = local(s);
      expect(Math.abs(l.x), name).toBeLessThanOrEqual(3.5);
      expect(Math.abs(l.z), name).toBeLessThanOrEqual(5);
      expect(clear(s, s, 0), `${name} inside a box`).toBe(true);
    }
    expect(clear(GUNSMITH_SPOTS.arrive, GUNSMITH_SPOTS.arrive, 0.5)).toBe(true);
    const floor = reachable();
    for (const [name, s] of Object.entries(GUNSMITH_SPOTS)) {
      if (name === 'morelli') continue;
      const near = floor.some((p) => Math.hypot(p.x - s.x, p.z - s.z) <= 1.3);
      expect(near, name).toBe(true);
    }
  });

  it('keeps him on the customers’ side: the counter and its gate block the way behind', () => {
    const floor = reachable();
    expect(floor.length).toBeGreaterThan(500);
    expect(Math.max(...floor.map((p) => local(p).z))).toBeLessThan(1.6);
    // Straight at it: down the middle, past the flap, along each wall.
    for (const x of [-3.2, -2.6, -1.8, 0.3, 2.3, 3.2]) {
      const a = GUNSMITH_ORIGIN;
      expect(clear({ x: a.x + x, z: a.z + 1.0 }, { x: a.x + x, z: a.z + 3.0 }, 0.3), `x ${x}`).toBe(false);
    }
    // Morelli stands behind it, clear of the bench and the back cabinets.
    const m = GUNSMITH_SPOTS.morelli;
    expect(clear(m, m, 0.3)).toBe(true);
    expect(local(m).z).toBeGreaterThan(2.3);
  });

  it('has the old man behind his counter, facing the door', () => {
    expect(GUNSMITH_PEOPLE.length).toBe(1);
    const p = GUNSMITH_PEOPLE[0];
    expect(p.x).toBeCloseTo(GUNSMITH_SPOTS.morelli.x);
    expect(p.z).toBeCloseTo(GUNSMITH_SPOTS.morelli.z);
    expect(p.yaw).toBe(0);
  });

  it('tags everything the chapter can use', () => {
    const scene = new THREE.Scene();
    scene.add(room.group);
    for (const id of ['gunsmithExit', 'gunsmithCounter', 'gunsmithLedger', 'gunsmithRifles', 'gunsmithTarget', 'gunsmithPhoto', 'gunsmithCabinet', 'gunsmithBench'])
      expect(taggedMeshes(id).length, id).toBeGreaterThan(0);
    scene.remove(room.group);
  });

  it('keeps to the light budget: three point lights, one casting a shadow, the two pendants shootable', () => {
    const points: THREE.PointLight[] = [];
    room.group.traverse((o) => {
      if (o instanceof THREE.PointLight) points.push(o);
    });
    expect(points.length).toBe(3);
    expect(points.filter((l) => l.castShadow).length).toBe(1);
    expect(room.shootable.length).toBe(2);
  });

  it('shows and hides Hart’s parcel (hidden to begin with)', () => {
    const all: THREE.Object3D[] = [];
    room.group.traverse((o) => all.push(o));
    const before = all.map((o) => o.visible);
    room.setParcel(true);
    const changed = all.filter((o, i) => o.visible !== before[i]);
    expect(changed.length).toBe(1);
    expect(changed[0].visible).toBe(true);
    expect(changed[0].children.length).toBeGreaterThan(2);
    room.setParcel(false);
    expect(changed[0].visible).toBe(false);
  });

  it('is registered: its doors and its sound', () => {
    expect(ROOM_DOORS.gunsmith.arrive).toBe(GUNSMITH_SPOTS.arrive);
    expect(ROOM_DOORS.gunsmith.out.yaw).toBe(Math.PI);
    expect(ROOM_SOUND.gunsmith.bar).toBe(0);
  });
});
