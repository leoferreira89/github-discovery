import * as THREE from 'three';
import type { Aabb } from '../collision';
import { addFloor, addLight, falloff, followPerson, forgetPerson, irradiance, newSh, ProbeField, ProbeGrid, SKY_FLOOR, stopsLight, Walls, type ProbeMap, type Reach } from './probes';

const box = (minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, more: Partial<Aabb> = {}): Aabb => ({ minX, maxX, minY, maxY, minZ, maxZ, ...more });
const MAP: ProbeMap = { name: 'test', x0: 0, x1: 20, z0: 0, z1: 20, step: 2, top: 16 };
const lampAt = (x: number, y: number, z: number) => ({ x, y, z, distance: 20, decay: 1.5, base: 38 });

function grid(lamps: ReturnType<typeof lampAt>[], boxes: Aabb[]): ProbeGrid {
  const g = new ProbeGrid(MAP, lamps, new Walls(boxes), new Walls(boxes, (b) => !b.unseen));
  g.bake();
  return g;
}
const reach = (n: number): Reach => ({ lamps: new Float32Array(n), sky: 0 });

describe('light probes (spec 0056 L5)', () => {
  it('nine numbers stand for a lamp: bright toward it, near nothing behind', () => {
    const sh = newSh();
    addLight(sh, 0, 1, 0, 2, 1, 0);
    expect(irradiance(sh, 0, 1, 0)).toBeGreaterThan(1.8);
    expect(irradiance(sh, 0, 1, 0)).toBeLessThan(2.3);
    expect(Math.abs(irradiance(sh, 0, -1, 0))).toBeLessThan(0.2);
    expect(irradiance(sh, 0, 1, 0, 1)).toBeCloseTo(irradiance(sh, 0, 1, 0) / 2, 4);
    // The same whichever way it hangs.
    const side = newSh();
    addLight(side, 0.6, 0, 0.8, 2, 1, 0);
    expect(irradiance(side, 0.6, 0, 0.8)).toBeCloseTo(irradiance(sh, 0, 1, 0), 2);
  });

  it('a lit floor lights from below', () => {
    const sh = newSh();
    addFloor(sh, 1, 1, 1);
    expect(irradiance(sh, 0, -1, 0)).toBeCloseTo(1, 1);
    expect(Math.abs(irradiance(sh, 0, 1, 0))).toBeLessThan(0.05);
  });

  it('falls off as three’s point lights do', () => {
    expect(falloff(4, 0, 1.5)).toBeCloseTo(1 / 8);
    expect(falloff(20, 20, 1.5)).toBe(0);
  });

  it('lets light past invisible walls, wire fences, gratings and posts, not past walls and floors', () => {
    expect(stopsLight(box(0, 10, 0, 8, 0, 1, { unseen: true }))).toBe(false);
    expect(stopsLight(box(0, 10, 0, 3, 0, 0.2, { surface: 'metal' }))).toBe(false);
    expect(stopsLight(box(0, 8, 3.42, 3.5, 0, 1.4, { surface: 'metal' }))).toBe(false);
    expect(stopsLight(box(0, 0.4, 0, 5, 0, 0.4))).toBe(false);
    expect(stopsLight(box(0, 10, 0, 3, 0, 0.3, { surface: 'plaster' }))).toBe(true);
    expect(stopsLight(box(0, 10, 13.6, 14, 0, 10))).toBe(true);
  });

  it('finds the walls between two spots, across cells and either way round', () => {
    const w = new Walls([box(9, 9.3, 0, 3, -20, 20)]);
    expect(w.between(1, 1, 1, 18, 1, 13)).toBe(true);
    expect(w.between(18, 1, 13, 1, 1, 1)).toBe(true);
    expect(w.between(1, 4, 1, 18, 4, 13)).toBe(false); // over it
    expect(w.between(1, 1, 1, 8, 1, 13)).toBe(false);
  });

  it('keeps a lamp on its own side of a wall', () => {
    const g = grid([lampAt(4, 4, 10)], [box(9.9, 10.2, 0, 8, -5, 25)]);
    const near = reach(1);
    expect(g.read(8.9, 0, 10, near)).toBe(true);
    expect(near.lamps[0]).toBeGreaterThan(0.9);
    const behind = reach(1);
    expect(g.read(10.9, 0, 10, behind)).toBe(true);
    expect(behind.lamps[0]).toBe(0);
  });

  it('keeps the floors apart: a flat, and the roof over it', () => {
    // A room at 10.5 with its walls and ceiling, a lamp in it; a roof at 14.
    const room = [
      box(0, 20, 0, 10.5, 0, 20),
      box(0, 20, 13.6, 14, 0, 20),
      box(0, 20, 10.5, 13.6, 0, 0.3),
      box(0, 20, 10.5, 13.6, 19.7, 20),
      box(0, 0.3, 10.5, 13.6, 0, 20),
      box(19.7, 20, 10.5, 13.6, 0, 20),
    ];
    const g = grid([lampAt(10, 12, 10)], room);
    const flat = reach(1);
    const roof = reach(1);
    expect(g.read(8, 10.5, 9, flat)).toBe(true);
    expect(g.read(8, 14, 9, roof)).toBe(true);
    expect(flat.lamps[0]).toBeGreaterThan(0.9);
    expect(flat.sky).toBeLessThan(0.05);
    expect(roof.lamps[0]).toBe(0);
    expect(roof.sky).toBeGreaterThan(0.95);
    expect(g.read(8, 5, 9, reach(1))).toBe(false); // inside the house
  });

  it('moves a probe out of what stands on its spot', () => {
    const g = grid([], [box(5.8, 6.4, 0, 2, 5.8, 6.4, { surface: 'wood' }), box(7.5, 8.4, 0, 9, 7.5, 8.4)]);
    expect(g.read(7, 0, 7, reach(0))).toBe(true);
    expect(g.count).toBeGreaterThan(100);
  });
});

describe('the people’s light', () => {
  const lamp = new THREE.PointLight(0xffffff, 38, 20, 1.5);
  lamp.position.set(10, 4.5, 10);
  lamp.updateMatrixWorld();
  let shown = 0;

  function man(x: number, z: number): THREE.Object3D {
    const root = new THREE.Object3D();
    root.position.set(x, 0, z);
    new THREE.Scene().add(root);
    root.updateMatrixWorld();
    return root;
  }
  const field = (): ProbeField => {
    const f = new ProbeField([MAP], [lamp], () => shown, []);
    while (!f.ready) f.work(50);
    return f;
  };
  const total = (l: { sh: { value: THREE.Vector3[] } }): number => l.sh.value[0].x;

  afterEach(() => {
    shown = 0;
    lamp.intensity = 38;
  });

  it('is the lamp’s when the pool leaves it out, only the ground’s when the pool shows it, none when it is shot out', () => {
    const light = followPerson(man(8, 10));
    const f = field();
    f.update(1 / 60, true);
    const alone = total(light);
    expect(alone).toBeGreaterThan(0.3);
    shown = 1;
    f.update(1 / 60, true);
    const back = total(light);
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(alone * 0.4);
    shown = 0;
    lamp.intensity = 0;
    f.update(1 / 60, true);
    expect(total(light)).toBe(0);
    f.dispose();
    forgetPerson(light);
  });

  it('comes on smoothly as he walks, at once after a jump, and is off in the rooms', () => {
    const wall = box(9, 9.3, 0, 8, -5, 9.5);
    const root = man(8, 2);
    const light = followPerson(root);
    const f = new ProbeField([MAP], [lamp], () => shown, [wall]);
    while (!f.ready) f.work(50);
    f.update(1 / 60, true);
    const dark = total(light);
    root.position.set(10.5, 0, 3);
    root.updateMatrixWorld();
    f.update(1 / 60, true);
    const step = total(light);
    for (let i = 0; i < 120; i++) f.update(1 / 60, true);
    const lit = total(light);
    expect(dark).toBeLessThan(0.02);
    expect(step).toBeLessThan(lit * 0.2);
    root.position.set(10.5, 0, 12);
    root.updateMatrixWorld();
    f.update(1 / 60, true);
    const there = total(light);
    f.update(10, true);
    expect(total(light)).toBeCloseTo(there, 3);
    f.update(1 / 60, false);
    expect(total(light)).toBe(0);
    expect(light.sky.value).toBe(1);
    f.dispose();
    forgetPerson(light);
  });

  it('never takes the sky’s light under its floor: a man in the dark can still be read', () => {
    const light = followPerson(man(8, 10));
    const f = new ProbeField([MAP], [], () => 0, [box(-9, 40, 3, 4, -9, 40)]);
    while (!f.ready) f.work(50);
    f.update(1 / 60, true);
    expect(light.sky.value).toBeGreaterThanOrEqual(SKY_FLOOR);
    expect(light.sky.value).toBeLessThan(0.85);
    f.dispose();
    forgetPerson(light);
  });
});
