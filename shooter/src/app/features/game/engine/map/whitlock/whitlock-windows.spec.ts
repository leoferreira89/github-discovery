import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { LIFE_KIND } from '../interiors';
import { buildWhitlock } from './whitlock';

/** Every window's life kind, by where it is: the avenue's north row, its south row, the alley. */
function kindsByRow(): Record<'north' | 'south' | 'alley', Set<number>> {
  const map = buildWhitlock(new ResourceBag(), { envMap: null, chainLink: new THREE.Texture(), wetMat: new THREE.MeshStandardMaterial(), kit: false });
  map.group.updateMatrixWorld(true);
  const rows = { north: new Set<number>(), south: new Set<number>(), alley: new Set<number>() };
  const p = new THREE.Vector3();
  map.group.traverse((o) => {
    const m = o as THREE.Mesh;
    const win = m.isMesh ? (m.geometry.getAttribute('aWin') as THREE.BufferAttribute | undefined) : undefined;
    if (!win) return;
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 4) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const kind = Math.floor(win.getZ(i) + 0.01);
      if (Math.abs(p.z + 6) < 2.5) rows.north.add(kind);
      else if (Math.abs(p.z - 6) < 2.5) rows.south.add(kind);
      else if (p.z < -18.5 && p.z > -26.5) rows.alley.add(kind);
    }
  });
  return rows;
}

describe('Life in the Whitlock windows (whitlock-windows.ts)', () => {
  it('puts every kind of life on each side of the avenue and in the alley, and no television', () => {
    const rows = kindsByRow();
    for (const [where, kinds] of Object.entries(rows)) {
      expect(kinds.has(LIFE_KIND.telly), `${where}: a television`).toBe(false);
      for (const kind of [LIFE_KIND.couple, LIFE_KIND.radio, LIFE_KIND.lamp, LIFE_KIND.cat, LIFE_KIND.smoker]) expect(kinds.has(kind), `${where}: kind ${kind}`).toBe(true);
    }
    expect(rows.north.has(LIFE_KIND.blowing) || rows.south.has(LIFE_KIND.blowing), 'curtains blowing on the avenue').toBe(true);
  });
});
