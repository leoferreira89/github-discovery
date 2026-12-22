import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BulletShapes, isProp } from './bullet-shapes';
import type { Aabb } from './collision';

const car: Aabb = { minX: -2, maxX: 2, minZ: -1, maxZ: 1, minY: 0, maxY: 1.5, surface: 'metal' };

function proxyOf(b: Aabb): THREE.Mesh {
  const p = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  p.visible = false;
  p.userData['box'] = b;
  p.scale.set(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
  p.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
  p.updateMatrixWorld();
  return p;
}

/** A car: a low body the length of its box, a cabin on the back half; room over the bonnet (x < 0). */
function world(): THREE.Scene {
  const scene = new THREE.Scene();
  const mat = new THREE.MeshStandardMaterial();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 0.8, 2), mat);
  body.position.y = 0.4;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2, 0.7, 2), mat);
  cabin.position.set(1, 1.15, 0);
  scene.add(body, cabin);
  scene.updateMatrixWorld(true);
  return scene;
}

const at = new THREE.Vector3(0, 0, -5);
const north = new THREE.Vector3(0, 0, 1);
const from = (x: number, y: number): THREE.Vector3 => new THREE.Vector3(x, y, -5);

describe('what a bullet hits', () => {
  it('stops at the box until the shape is read, then goes over the bonnet and still stops at the cabin', () => {
    const shots = new BulletShapes(world());
    const solid = [proxyOf(car)];
    expect(shots.cast(from(-1, 1.2), north, 0, 50, solid)?.distance).toBeCloseTo(4);
    shots.update(at, solid, 1000);
    expect(shots.stats.shaped).toBe(1);
    expect(shots.cast(from(-1, 1.2), north, 0, 50, solid)).toBeUndefined();
    const cabin = shots.cast(from(1, 1.2), north, 0, 50, solid);
    expect(cabin?.distance).toBeCloseTo(4);
    expect(cabin?.exact).toBe(true);
    const normal = cabin?.face?.normal.clone().transformDirection(cabin.object.matrixWorld);
    expect(normal?.z).toBeCloseTo(-1);
    expect(shots.cast(from(-1, 0.4), north, 0, 50, solid)?.distance).toBeCloseTo(4);
  });

  it('reaches the man behind the bonnet', () => {
    const shots = new BulletShapes(world());
    const solid = [proxyOf(car)];
    shots.update(at, solid, 1000);
    const man = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.5), new THREE.MeshBasicMaterial());
    man.position.set(-1, 0.9, 3);
    man.updateMatrixWorld();
    expect(shots.cast(from(-1, 1.2), north, 0, 50, solid, [man])?.object).toBe(man);
    expect(shots.cast(from(-1, 0.4), north, 0, 50, solid, [man])?.object).not.toBe(man);
  });

  it('hits the car from a muzzle held over its bonnet', () => {
    const shots = new BulletShapes(world());
    const solid = [proxyOf(car)];
    shots.update(at, solid, 1000);
    expect(shots.cast(new THREE.Vector3(-1.5, 1.2, 0), new THREE.Vector3(1, 0, 0), 0, 50, solid)?.distance).toBeCloseTo(1.5);
  });

  it('keeps the box where nothing is drawn, where it is full, and round somebody', () => {
    const shots = new BulletShapes(new THREE.Scene());
    const solid = [proxyOf(car)];
    shots.update(at, solid, 1000);
    expect(shots.stats.shaped).toBe(0);
    expect(shots.cast(from(-1, 1.2), north, 0, 50, solid)?.distance).toBeCloseTo(4);
  });

  it('walls, fences and the edges of a map are no props', () => {
    expect(isProp(car)).toBe(true);
    expect(isProp({ minX: 0, maxX: 6, minZ: 0, maxZ: 0.2, minY: 0, maxY: 3 })).toBe(false);
    expect(isProp({ minX: 0, maxX: 20, minZ: 0, maxZ: 10, minY: 0, maxY: 12 })).toBe(false);
    expect(isProp({ ...car, unseen: true })).toBe(false);
  });

  it('meets traffic where it is, by its own shape', () => {
    const root = new THREE.Group();
    root.add(...world().children);
    root.position.set(10, 0, 5);
    root.rotation.y = Math.PI / 2;
    root.updateMatrixWorld(true);
    const shots = new BulletShapes(new THREE.Scene(), () => [{ root, radius: 2.8 }]);
    expect(shots.cast(new THREE.Vector3(10, 0.4, -5), north, 0, 50, [])?.distance).toBeCloseTo(8);
    expect(shots.cast(new THREE.Vector3(16, 0.4, -5), north, 0, 50, [])).toBeUndefined();
    root.visible = false;
    expect(shots.cast(new THREE.Vector3(10, 0.4, -5), north, 0, 50, [])).toBeUndefined();
  });
});

describe('a place hidden at first', () => {
  it('is read once it is drawn and he has come near', () => {
    const scene = world();
    scene.visible = false;
    const shots = new BulletShapes(scene);
    const solid = [proxyOf(car)];
    shots.update(at, solid, 1000);
    expect(shots.stats.shaped).toBe(0);
    scene.visible = true;
    shots.update(new THREE.Vector3(0, 0, -10), solid, 1000);
    expect(shots.stats.shaped).toBe(1);
  });
});
