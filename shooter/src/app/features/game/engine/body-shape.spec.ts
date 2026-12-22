import * as THREE from 'three';
import { loft } from './body-shape';
import { Triangles } from './bullet-shapes';
import type { Aabb } from './collision';
import { Physics } from './physics';

const car: Aabb = { minX: -2, maxX: 2, minZ: -1, maxZ: 1, minY: 0, maxY: 1.5, body: true };

/** A bonnet 0.8 m high (x < 0) and a cabin to 1.5 m behind it. */
function shape(): Triangles {
  const points: number[] = [];
  const add = (w: number, h: number, x: number, y: number): void => {
    const g = new THREE.BoxGeometry(w, h, 1.8).translate(x, y, 0).toNonIndexed();
    points.push(...(g.getAttribute('position').array as Float32Array));
  };
  add(3.9, 0.8, 0, 0.4);
  add(1.9, 0.7, 1, 1.15);
  return new Triangles(points);
}

function solids(): Float32Array[] {
  const it = loft(shape(), car);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

describe('a car to stand on', () => {
  it('is as high as its body, not as its box', async () => {
    const physics = await Physics.create([car]);
    const top = (x: number, z = 0): number | null => physics.floorBelow(x, 3, z, 4);
    expect(top(-1)).toBeCloseTo(1.5);
    physics.setBody(car, solids());
    physics.step(1 / 60);
    expect(top(-1)).toBeCloseTo(0.8, 1);
    expect(top(1)).toBeCloseTo(1.5, 1);
    expect(top(-1, 0.97)).toBeCloseTo(0, 1); // beside the body, inside the old box
    physics.dispose();
  });

  it('holds a man who drops on its bonnet, and stops one who walks into it', async () => {
    const physics = await Physics.create([car]);
    physics.setBody(car, solids());
    physics.step(1 / 60);
    const c = physics.addCharacter(0.28, 1.8, -1, 2, 0);
    let res = c.move({ x: 0, y: 0, z: 0 });
    for (let i = 0; i < 90; i++) {
      res = c.move({ x: 0, y: -0.05, z: 0 });
      physics.step(1 / 60);
    }
    expect(res.y).toBeCloseTo(0.8, 1);
    expect(res.grounded).toBe(true);
    c.teleport(-1, 0, -3);
    for (let i = 0; i < 90; i++) {
      res = c.move({ x: 0, y: -0.05, z: 0.05 });
      physics.step(1 / 60);
    }
    expect(res.y).toBeCloseTo(0, 1);
    expect(res.z).toBeLessThan(-1.1);
    physics.dispose();
  });

  it('keeps its box when nothing could be read', async () => {
    const physics = await Physics.create([car]);
    physics.setBody(car, []);
    physics.step(1 / 60);
    expect(physics.floorBelow(-1, 3, 0, 4)).toBeCloseTo(1.5);
    physics.dispose();
  });
});
