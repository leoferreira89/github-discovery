import * as THREE from 'three';
import { MOON_CASTERS } from './moon-shadow';
import { PlainFold } from './plain-batch';
import { shareMaterials } from './share-materials';
import { mergeStatic } from './static-batch';

const box = new THREE.BoxGeometry(1, 1, 1);
const all = (o: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => (c as THREE.Mesh).isMesh && out.push(c as THREE.Mesh));
  return out;
};
const picture = (v: number): THREE.DataTexture => new THREE.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1);

describe('one material for each look (spec 0056 E5)', () => {
  it('shares equal materials and pictures, and nothing that differs', () => {
    const root = new THREE.Group();
    const mats = [
      new THREE.MeshStandardMaterial({ color: 0x112233, map: picture(1) }),
      new THREE.MeshStandardMaterial({ color: 0x112233, map: picture(1) }),
      new THREE.MeshStandardMaterial({ color: 0x112233, map: picture(2) }),
      new THREE.MeshStandardMaterial({ color: 0x112233, map: picture(1), roughness: 0.4 }),
    ];
    for (const m of mats) root.add(new THREE.Mesh(box, m));
    expect(shareMaterials(root)).toEqual({ materials: 1, textures: 2 });
    const [a, b, c, d] = all(root).map((m) => m.material as THREE.MeshStandardMaterial);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    expect(d).not.toBe(a);
    expect(d.map).toBe(a.map);
  });

  it('leaves a patched material that does not say what its patch is', () => {
    const root = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const m = new THREE.MeshStandardMaterial();
      m.onBeforeCompile = () => undefined;
      root.add(new THREE.Mesh(box, m));
    }
    expect(shareMaterials(root).materials).toBe(0);
  });
});

describe('plain materials in one draw (spec 0056 E5)', () => {
  it('folds colours into one batch, each vertex with its row, and leaves pictures and glass', () => {
    const root = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x0000ff });
    root.add(new THREE.Mesh(box, red), new THREE.Mesh(box, blue), new THREE.Mesh(box, red));
    root.add(new THREE.Mesh(box, new THREE.MeshStandardMaterial({ map: picture(1) })), new THREE.Mesh(box, new THREE.MeshStandardMaterial({ transparent: true })));
    mergeStatic(root, { fold: new PlainFold() });
    const [batch, ...rest] = all(root).sort((a, b) => b.geometry.getAttribute('position').count - a.geometry.getAttribute('position').count);
    expect(rest).toHaveLength(2);
    const slots = Array.from(batch.geometry.getAttribute('aSlot').array);
    expect([slots[0], slots[24], slots[48]]).toEqual([0, 1, 0]);
  });
});

describe('boxes with a face apart, and the casters (spec 0056 E5)', () => {
  it('takes a mesh of many materials apart, losing no triangle', () => {
    const root = new THREE.Group();
    const side = new THREE.MeshStandardMaterial();
    const front = new THREE.MeshStandardMaterial();
    const mats = [side, side, side, side, front, side];
    root.add(new THREE.Mesh(box, mats), new THREE.Mesh(box, mats));
    mergeStatic(root);
    const out = all(root);
    expect(out).toHaveLength(2);
    expect(out.reduce((n, m) => n + (m.geometry.index?.count ?? 0) / 3, 0)).toBe(24);
  });

  it('casts with one mesh on the shadow layer, and the drawn ones no longer cast', () => {
    const root = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
      m.castShadow = true;
      root.add(m);
    }
    mergeStatic(root, { casterLayer: MOON_CASTERS });
    const casters = all(root).filter((m) => m.castShadow);
    expect(casters).toHaveLength(1);
    expect(casters[0].layers.mask).toBe(1 << MOON_CASTERS);
    expect((casters[0].geometry.index?.count ?? 0) / 3).toBe(36);
  });
});
