import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { O, X } from './whitlock-city-plan';
import { buildFarCity } from './whitlock-far-city';

describe('The far city (whitlock-far-city.ts)', () => {
  const build = () => buildFarCity(new ResourceBag(), { value: 0 });

  it('is one draw of few triangles, behind everything, and fewer still on Low', () => {
    const far = build();
    const geo = far.mesh.geometry;
    const mat = far.mesh.material as THREE.ShaderMaterial;
    expect(mat.depthWrite).toBe(false);
    expect(mat.fog).toBe(true);
    const full = (geo.index as THREE.BufferAttribute).count / 3;
    expect(full).toBeLessThan(1_800);
    far.setFull(false);
    expect((geo.index as THREE.BufferAttribute).count / 3).toBeLessThan(full);
    far.setFull(true);
    expect((geo.index as THREE.BufferAttribute).count / 3).toBe(full);
  });

  it('is painted from the far end in: nothing far goes over anything nearer', () => {
    const geo = build().mesh.geometry;
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('aK');
    const idx = geo.index as THREE.BufferAttribute;
    let last = Infinity;
    for (let i = 0; i < idx.count; i += 6) {
      const a = idx.getX(i);
      if (uv.getX(a) !== 0) continue; // the cards (their lamps and smoke go with them)
      const c = idx.getX(i + 1);
      const d = Math.hypot((pos.getX(a) + pos.getX(c)) / 2 - X(O.x), (pos.getZ(a) + pos.getZ(c)) / 2 - O.z);
      expect(d).toBeLessThan(last + 12); // (a long card's cuts are a little nearer at their middles)
      last = Math.min(last, d);
    }
  });

  it('is the same city every time, all of it past the real blocks', () => {
    const [a, b] = [build(), build()].map((f) => f.mesh.geometry.getAttribute('position').array as Float32Array);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i += 3) {
      expect(a[i]).toBe(b[i]);
      expect(Math.hypot(a[i] - X(O.x), a[i + 2] - O.z)).toBeGreaterThan(215);
    }
  });
});
