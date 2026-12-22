import * as THREE from 'three';
import { Effects } from './effects';
import { CAPS, Debris, lightParticles, particleAtlas, PARTICLE_LIGHT, PUFF, Quads, Slots, SmokeSources } from './particles';
import { softLayer } from './soft-layer';

describe('Particles (spec 0056 P3 to P5)', () => {
  it('Slots: full, it drops the new one or takes the oldest; a slot is free again when its time is up', () => {
    const drop = new Slots(3, 'drop');
    expect([drop.take(0, 1), drop.take(0, 2), drop.take(0, 3)]).toEqual([0, 1, 2]);
    expect(drop.take(0.5, 9)).toBe(-1);
    expect(drop.live(0.5)).toBe(3);
    expect(drop.take(1.5, 9)).toBe(0); // the first is over
    const old = new Slots(2, 'oldest');
    old.take(0, 5);
    old.take(1, 5);
    expect(old.take(2, 6)).toBe(0);
    expect(old.take(3, 6)).toBe(1);
  });

  it('Slots: the setting caps it below its size, and what can wait leaves room for what cannot', () => {
    const s = new Slots(10, 'drop');
    s.limit = 6;
    for (let i = 0; i < 10; i++) s.take(0, 1, 2);
    expect(s.live(0.5)).toBe(4);
    for (let i = 0; i < 10; i++) s.take(0, 1);
    expect(s.live(0.5)).toBe(6);
  });

  it('Quads: never more puffs than the cap, nothing drawn when the last is gone, nothing kept by a clear', () => {
    const q = new Quads();
    expect(softLayer.children).toContain(q.mesh);
    expect(q.mesh.visible).toBe(false);
    for (let i = 0; i < 200; i++) q.puff('manhole', 0, 0, 0);
    expect(q.puffs.live(q.now)).toBe(CAPS.puffs);
    expect(q.mesh.visible).toBe(true);
    q.update(PUFF.manhole.life * 1.3);
    expect(q.mesh.visible).toBe(false);
    q.star(0, 0, 0, 0.3, 0.05, 1);
    q.update(0.04);
    expect(q.mesh.visible).toBe(true);
    q.update(0); // a pause holds it
    expect(q.mesh.visible).toBe(true);
    q.update(0.02);
    expect(q.mesh.visible).toBe(false);
    q.spark(0, 0, 0, 1, 1, 1, 5, 0, 0xffffff, 1);
    q.clear();
    expect(q.mesh.visible).toBe(false);
    expect(q.sparks.live(q.now)).toBe(0);
    q.dispose();
    expect(softLayer.children).not.toContain(q.mesh);
  });

  it('Debris: a casing falls, rings once, lies on the floor, and is gone in the end', () => {
    const d = new Debris(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 4, true);
    let rung = 0;
    d.onLand = () => rung++;
    const b = d.throw(0, 11.2, 0, 1, 1.5, 0, 10, 3, 0xffffff, true);
    expect(d.mesh.visible).toBe(true);
    for (let i = 0; i < 120; i++) d.update(1 / 60);
    expect(rung).toBe(1);
    expect(b.state).toBe(2);
    expect(b.pos.y).toBeGreaterThanOrEqual(10);
    expect(b.pos.y).toBeLessThan(10.05);
    for (let i = 0; i < 80; i++) d.update(1 / 60);
    expect(d.live).toBe(0);
    expect(d.mesh.visible).toBe(false);
    for (let i = 0; i < 30; i++) d.throw(0, 1, 0, 0, 0, 0, 0, 3, 0xffffff);
    expect(d.live).toBe(4);
    d.clear();
    expect(d.live).toBe(0);
  });

  it('SmokeSources: only the ones near, already under way, and they leave room for a shot', () => {
    const q = new Quads();
    const s = new SmokeSources(q, Array.from({ length: 30 }, (_, i) => ({ kind: 'manhole' as const, at: { x: i < 20 ? i : 500, y: 0, z: 0 } })));
    s.update(1 / 60, { x: 0, y: 1.6, z: 0 });
    const live = q.puffs.live(q.now);
    expect(live).toBeGreaterThan(10);
    expect(live).toBeLessThan(CAPS.puffs);
    expect(q.puff('shot', 0, 1, 0)).toBe(true);
    q.clear();
    s.clear();
    s.update(0, { x: 0, y: 1.6, z: 0 }); // paused
    s.update(1, { x: 250, y: 1.6, z: 0 }); // nobody near
    expect(q.puffs.live(q.now)).toBe(0);
    q.dispose();
  });

  it('lights them by the nearest six lit lamps', () => {
    const lamps = Array.from({ length: 9 }, (_, i) => {
      const l = new THREE.PointLight(0xffffff, i === 0 ? 0 : i, 10, 2);
      l.position.set(9 - i, 0, 0);
      l.updateMatrixWorld();
      return l;
    });
    lightParticles(lamps, new THREE.Vector3(), new THREE.Color(0, 0, 0));
    expect(PARTICLE_LIGHT.litAt.value.map((v) => v.x)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(PARTICLE_LIGHT.litBy.value[0].x).toBe(8);
    lightParticles([], new THREE.Vector3(), new THREE.Color(0, 0, 0));
    expect(PARTICLE_LIGHT.litBy.value.every((v) => v.x === 0)).toBe(true);
  });

  it('draws pictures with nothing at the edge of a cell', () => {
    const t = particleAtlas();
    const { data, width } = t.image as unknown as { data: Uint8Array; width: number };
    let max = 0;
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x += 128) max = Math.max(max, data[y * width + x], data[y * width + x + 127]);
    expect(max).toBeLessThan(16);
    expect(data.reduce((a, b) => Math.max(a, b), 0)).toBeGreaterThan(240);
  });
});

describe('Effects', () => {
  it('a long firefight makes no mesh, material or light, stays inside its pools, and leaves nothing behind', () => {
    const scene = new THREE.Scene();
    const fx = new Effects(scene);
    fx.ejectPort = (at, along, right) => {
      at.set(0, 1.4, 0);
      along.set(0, 0, -1);
      right.set(1, 0, 0);
      return true;
    };
    const objects = scene.children.length;
    const soft = softLayer.children.length;
    const at = new THREE.Vector3(0, 1.4, 0);
    const wall = new THREE.Vector3(0, 1.4, -8);
    const n = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < 400; i++) {
      fx.muzzleFlash(at, 1.1, new THREE.Vector3(0, 0, -1), true);
      fx.tracer(at, wall);
      fx.impact(wall, n, (['brick', 'wood', 'metal', 'glass'] as const)[i % 4]);
      fx.eject(i % 5 === 0);
      fx.blood(wall, n, null);
      fx.update(1 / 60, at);
      expect(fx.quads.puffs.live(fx.quads.now)).toBeLessThanOrEqual(CAPS.puffs);
    }
    expect(scene.children.length).toBeLessThanOrEqual(objects + 6); // the mists' sprites, put in when used
    expect(softLayer.children.length).toBe(soft);
    fx.clear();
    expect(scene.children.filter((o) => (o as THREE.Mesh).isMesh && o.visible)).toEqual([]);
    expect(fx.quads.mesh.visible).toBe(false);
    fx.dispose();
    expect(softLayer.children.length).toBe(soft - 1);
  });
});
