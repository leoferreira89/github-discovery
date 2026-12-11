import * as THREE from 'three';

/** Tracks GPU resources so a whole map can be disposed in one call. */
export class ResourceBag {
  private readonly items = new Set<{ dispose(): void }>();

  track<T extends { dispose(): void }>(item: T): T {
    this.items.add(item);
    return item;
  }

  dispose(): void {
    this.items.forEach((i) => i.dispose());
    this.items.clear();
  }
}

/**
 * Box geometry whose UVs are in world units divided by `tile` (so textures keep a constant scale on any size).
 * `uOffset` shifts the texture horizontally (used to vary window layouts between buildings).
 */
export function worldBox(w: number, h: number, d: number, tile: number, uOffset = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // Face order: +x, -x, +y, -y, +z, -z (4 vertices each). Spans are (u, v).
  const spans: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = spans[face];
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      uv.setXY(i, uv.getX(i) * (su / tile) + uOffset, uv.getY(i) * (sv / tile));
    }
  }
  uv.needsUpdate = true;
  return g;
}

/** Adds a shadow-casting mesh to a parent. */
export function place(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
  x: number,
  y: number,
  z: number,
  opts: { rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number; shadow?: boolean; receive?: boolean } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0);
  m.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  m.castShadow = opts.shadow ?? true;
  m.receiveShadow = opts.receive ?? true;
  parent.add(m);
  return m;
}
