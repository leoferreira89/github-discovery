import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { attachLods, drawnFar, FarModels, lend, lodName, lowOf } from './index-lod';
import { bakeMerged } from './map/static-batch';

/** What meshopt's index codec makes of the triangles 0 1 2, 2 1 3. */
const CODED = [225, 240, 16, 0, 118, 135, 86, 103, 120, 169, 134, 101, 137, 104, 152, 1, 105, 0, 0];

const quad = (): THREE.BufferGeometry =>
  new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3)).setIndex([0, 1, 2, 2, 1, 3, 0, 1, 2]);

/** The file tools/index_lods.cjs writes for the quad. */
function file(): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(8 + 48 + 20));
  [0x4c, 0x4f, 0x44, 0x31].forEach((c, i) => v.setUint8(i, c));
  [1, 4, 6, CODED.length].forEach((n, i) => v.setUint32(4 + i * 4, n, true));
  [0, 0, 0, 0, 1, 0, 1, 1, 0].forEach((c, i) => v.setFloat32(20 + i * 4, c, true)); // vertices 0, 2 and 3
  CODED.forEach((c, i) => v.setUint8(56 + i, c));
  return v.buffer;
}

describe("far models over the near ones' vertices (spec 0056 C7, E2)", () => {
  beforeAll(() => MeshoptDecoder.ready);

  it('reads a .lod into a far twin of the model it was made from', () => {
    const g = quad();
    expect(attachLods(new THREE.Mesh(g), file())).toBe(1);
    const index = Array.from(lowOf(g)?.index?.array ?? []);
    expect(index).toHaveLength(6);
    expect([...index].sort()).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it('is not given to a model whose vertices are not the ones it was made from, nor read from what is not a .lod', () => {
    const g = quad();
    g.getAttribute('position').setX(0, 99);
    expect(attachLods(new THREE.Mesh(g), file())).toBe(0);
    expect(lowOf(g)).toBeUndefined();
    expect(attachLods(new THREE.Mesh(quad()), new TextEncoder().encode('<!doctype html>').buffer as ArrayBuffer)).toBe(0);
  });

  it('shares every vertex buffer, skin weights and all', () => {
    const g = new THREE.BoxGeometry();
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(24 * 4), 4));
    const low = lend(g, Uint16Array.of(0, 1, 2));
    for (const [k, a] of Object.entries(g.attributes)) expect(low.getAttribute(k)).toBe(a);
  });

  it('switches at its distance, and back a little nearer: no flicker on the line', () => {
    expect(drawnFar(false, 24.9, 25)).toBe(false);
    expect(drawnFar(false, 25.1, 25)).toBe(true);
    expect(drawnFar(true, 24, 25)).toBe(true);
    expect(drawnFar(true, 22, 25)).toBe(false);
  });

  it('follows the camera, and a longer lens brings him nearer', () => {
    const g = new THREE.BoxGeometry();
    const low = lend(g, Uint16Array.of(0, 1, 2));
    const mesh = new THREE.Mesh(g);
    const far = new FarModels();
    far.add(mesh, 25);
    const cam = new THREE.PerspectiveCamera(70);
    const at = (z: number, fov = 70): THREE.BufferGeometry => {
      cam.fov = fov;
      cam.position.z = z;
      cam.updateMatrixWorld();
      far.update(cam);
      return mesh.geometry;
    };
    expect(at(10)).toBe(g);
    expect(at(30)).toBe(low);
    expect(at(30, 40)).toBe(g);
    expect(at(10)).toBe(g);
    far.remove(mesh);
    expect(far.size).toBe(0);
  });

  it('a batch of models with far twins has one too, its triangles over the right vertices', () => {
    const g = new THREE.BoxGeometry();
    lend(g, Uint16Array.of(0, 1, 2));
    const mesh = new THREE.Mesh(g);
    const out = bakeMerged([
      { mesh, matrix: new THREE.Matrix4() },
      { mesh, matrix: new THREE.Matrix4().makeTranslation(5, 0, 0) },
    ]) as THREE.BufferGeometry;
    expect(Array.from(lowOf(out)?.index?.array ?? [])).toEqual([0, 1, 2, 24, 25, 26]);
  });

  it("names a model's file", () => {
    expect(lodName('models/thug_torpedo.glb')).toBe('thug_torpedo');
  });
});
