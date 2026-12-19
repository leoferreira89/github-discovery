import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Aabb } from '../../collision';
import { taggedMeshes } from '../../interact-highlight';
import { ResourceBag } from '../kit';
import { ROOM_DOORS } from '.';
import { buildRange, FIRING_Z, RANGE_ORIGIN, RANGE_SPOTS } from './range';

interface P {
  x: number;
  z: number;
}

const range = buildRange(new ResourceBag());
const floorBoxes = range.boxes.filter((b) => b.minY < 1.0 && b.maxY > 0.1);

function inside(p: P, box: Aabb, r: number): boolean {
  return p.x > box.minX - r && p.x < box.maxX + r && p.z > box.minZ - r && p.z < box.maxZ + r;
}
const clear = (p: P, r: number) => floorBoxes.every((b) => !inside(p, b, r));

describe("Morelli's range", () => {
  it('puts him down clear of everything, by the door', () => {
    expect(clear(RANGE_SPOTS.arrive, 0.5)).toBe(true);
    expect(clear(RANGE_SPOTS.door, 0.3)).toBe(true);
    expect(ROOM_DOORS.range.arrive).toBe(RANGE_SPOTS.arrive);
    const scene = new THREE.Scene();
    scene.add(range.group);
    expect(taggedMeshes('rangeExit').length).toBeGreaterThan(0);
    scene.remove(range.group);
  });

  it('never lets him past the firing line', () => {
    // Walk the floor from where he comes in, a 0.3 m man on a 0.1 m grid (moves short enough that a box can't be skipped).
    const start = RANGE_SPOTS.arrive;
    const seen = new Set<string>(['0,0']);
    const queue: [number, number][] = [[0, 0]];
    let maxZ = -Infinity;
    let n = 0;
    while (queue.length) {
      const [i, j] = queue.shift()!;
      n++;
      maxZ = Math.max(maxZ, start.z + j * 0.1);
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const key = `${i + di},${j + dj}`;
        const p = { x: start.x + (i + di) * 0.1, z: start.z + (j + dj) * 0.1 };
        if (seen.has(key) || !clear(p, 0.3)) continue;
        seen.add(key);
        queue.push([i + di, j + dj]);
      }
    }
    expect(n).toBeGreaterThan(100);
    expect(maxZ - RANGE_ORIGIN.z).toBeLessThan(FIRING_Z - 0.5);
  });

  it('puts every target in the colliders, marked as one', () => {
    expect(range.targets.length).toBe(3 + 5 + 1);
    for (const t of range.targets) {
      expect(range.colliders).toContain(t);
      expect(t.userData['rangeTarget']).toBe(true);
    }
  });

  it("scores a paper's centre 10, holes it, and reset clears the holes", () => {
    range.group.updateMatrixWorld(true);
    const paper = range.targets[0];
    const holes = range.group.getObjectByName('rangeHoles')!;
    const centre = paper.getWorldPosition(new THREE.Vector3());
    expect(range.mark(paper, centre)).toEqual({ kind: 'paper', metres: 7, ring: 10 });
    expect(holes.visible).toBe(true);
    expect(holes.userData['used']).toBe(1);
    // Near its edge: the outer ring; off the rings: nought.
    const edge = paper.localToWorld(new THREE.Vector3(0.24, 0, 0));
    expect(range.mark(paper, edge)?.ring).toBe(1);
    expect(range.mark(paper, paper.localToWorld(new THREE.Vector3(0.245, 0.245, 0)))?.ring).toBe(0);
    range.reset();
    expect(holes.visible).toBe(false);
    expect(holes.userData['used']).toBe(0);
  });

  it('knocks a can down, swings the gong, and stands everything back up', () => {
    const can = range.targets[3];
    const gong = range.targets[8];
    const home = can.position.clone();
    expect(range.mark(can, can.getWorldPosition(new THREE.Vector3()))?.kind).toBe('can');
    expect(range.mark(gong, gong.getWorldPosition(new THREE.Vector3()))?.kind).toBe('gong');
    for (let i = 0; i < 60; i++) range.update(1 / 30);
    expect(can.position.y).toBeLessThan(0.1);
    expect(gong.parent!.rotation.x).not.toBe(0);
    range.reset();
    expect(can.position.equals(home)).toBe(true);
    expect(can.rotation.x).toBe(0);
    expect(gong.parent!.rotation.x).toBe(0);
    expect(range.mark(new THREE.Object3D(), new THREE.Vector3())).toBeNull();
  });

  it('keeps to three point lights, none casting shadows', () => {
    const lights: THREE.PointLight[] = [];
    range.group.traverse((o) => {
      if (o instanceof THREE.PointLight) lights.push(o);
    });
    expect(lights.length).toBe(3);
    expect(lights.some((l) => l.castShadow)).toBe(false);
  });
});
