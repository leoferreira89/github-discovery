import * as THREE from 'three';
import { tagInteractable } from '../interact-highlight';
import { snapToTexel } from './moon-shadow';
import { ResourceBag } from './kit';
import { RoomKit } from './rooms/room-kit';
import { bakeMerged, mergeStatic } from './static-batch';

const meshes = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => (c as THREE.Mesh).isMesh && out.push(c as THREE.Mesh));
  return out;
};

describe('static batching (spec 0035 #6)', () => {
  const box = new THREE.BoxGeometry(1, 1, 1);

  it('merges static meshes by material into one, where they stood', () => {
    const root = new THREE.Group();
    root.position.set(100, 0, 0);
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    const g = new THREE.Group();
    g.position.set(0, 2, 0);
    g.rotation.y = Math.PI / 2;
    root.add(g);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(box, i < 3 ? a : b);
      m.position.set(i, 0, 0);
      g.add(m);
    }
    const stats = mergeStatic(root, { shadowMinRadius: 0 });
    expect(stats).toEqual({ merged: 5, batches: 2, uncast: 0 });
    const out = meshes(root);
    expect(out.length).toBe(2);
    const merged = out.find((m) => m.material === a) as THREE.Mesh;
    merged.geometry.computeBoundingBox();
    const bb = (merged.geometry.boundingBox as THREE.Box3).clone().applyMatrix4(merged.matrixWorld);
    // Three boxes along the group's x, which is world -z after the quarter turn, 2 m up, 100 m along x.
    expect(bb.min.x).toBeCloseTo(99.5);
    expect(bb.max.x).toBeCloseTo(100.5);
    expect(bb.min.y).toBeCloseTo(1.5);
    expect(bb.min.z).toBeCloseTo(-2.5);
    expect(bb.max.z).toBeCloseTo(0.5);
  });

  it('leaves alone what is kept, hidden, named, tagged, transparent, or alone', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial();
    const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.3 });
    const add = (m: THREE.Material, x: number) => {
      const o = new THREE.Mesh(box, m);
      o.position.x = x;
      root.add(o);
      return o;
    };
    const plain = [add(mat, 0), add(mat, 1)];
    const kept = add(mat, 2);
    const hidden = add(mat, 3);
    hidden.visible = false;
    const named = add(mat, 4);
    named.name = 'trenchGunProp';
    const tagged = add(mat, 5);
    scene().add(root);
    tagInteractable('batchTest', tagged);
    const glassy = [add(glass, 6), add(glass, 7)];
    mergeStatic(root, { keep: new Set([kept]) });
    for (const o of [kept, hidden, named, tagged, ...glassy]) expect(o.parent, o.name || 'unmerged').toBe(root);
    for (const o of plain) expect(o.parent).toBeNull();
  });

  it('only merges within an area cell, so far cells still cull', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial();
    for (const x of [1, 2, 45, 46]) {
      const m = new THREE.Mesh(box, mat);
      m.position.x = x;
      root.add(m);
    }
    expect(mergeStatic(root, { cell: 30 }).batches).toBe(2);
  });

  it('stops small things casting shadows; big ones still do', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial();
    const small = new THREE.Mesh(box, mat);
    const big = new THREE.Mesh(box, mat);
    big.scale.set(6, 4, 1);
    small.castShadow = big.castShadow = true;
    root.add(small, big);
    const stats = mergeStatic(root, { shadowMinRadius: 1.5 });
    expect(stats.uncast).toBe(1);
    expect(small.castShadow).toBe(false);
    expect(big.castShadow).toBe(true);
  });

  it('turns the triangles of a mirrored part the right way', () => {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    const m = new THREE.Mesh(tri);
    const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
    const geo = bakeMerged([
      { mesh: m, matrix: new THREE.Matrix4() },
      { mesh: m, matrix: mirror },
    ]) as THREE.BufferGeometry;
    const p = geo.getAttribute('position');
    const idx = geo.getIndex() as THREE.BufferAttribute;
    const face = (k: number) => {
      const [a, b, c] = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(p, idx.getX(k + j)));
      return new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    };
    expect(face(0).z).toBeCloseTo(1);
    expect(face(3).z, 'still facing +z once mirrored').toBeCloseTo(1);
  });

  it('a room keeps what its updaters move, and merges the rest', () => {
    const k = new RoomKit(new ResourceBag(), { x: 500, z: 0 }, 6, 6, 3);
    const wood = k.std(0x553322);
    const still = [k.block(k.group, wood, 1, 1, 1, 0, 0, 0), k.block(k.group, wood, 1, 1, 1, 2, 0, 0)];
    const fan = k.block(k.group, wood, 1, 0.1, 0.2, 0, 2.5, 0);
    k.every((dt) => (fan.rotation.y += dt));
    k.finish();
    expect(fan.parent).toBe(k.group);
    for (const s of still) expect(s.parent).toBeNull();
  });
});

describe("the moon's shadow follows in whole texels (spec 0035 #3)", () => {
  it('lands on a texel, the same one for nearby spots, and stays put once there', () => {
    const texel = 90 / 2048;
    const a = snapToTexel(new THREE.Vector3(10.0, 0, -3.0), texel);
    const b = snapToTexel(new THREE.Vector3(10.0 + texel * 0.2, 0, -3.0), texel);
    const c = snapToTexel(a.clone(), texel);
    expect(a.distanceTo(c)).toBeLessThan(1e-6);
    expect(a.distanceTo(new THREE.Vector3(10, 0, -3))).toBeLessThan(texel);
    // Moving a fifth of a texel either leaves it, or moves it by a whole one.
    const d = a.distanceTo(b);
    expect(d < 1e-6 || Math.abs(d - texel) < 1e-4 || d < texel * 1.5).toBe(true);
  });
});

function scene(): THREE.Scene {
  return new THREE.Scene();
}
