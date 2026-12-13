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

/**
 * A level plane over x0..x1 × z0..z1 with rectangular holes cut in it (the subway's stairwell, spec 0021), in world
 * coordinates (place it at the origin). UVs repeat every `tile` metres, as the arena's plain ground planes do.
 */
export function holedPlane(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  tile: number,
  holes: readonly { x0: number; x1: number; z0: number; z1: number }[],
): THREE.BufferGeometry {
  // Shape space is (x, -z): rotating it -90° about x lays it on the ground with +y up.
  const shape = new THREE.Shape([
    new THREE.Vector2(x0, -z1),
    new THREE.Vector2(x1, -z1),
    new THREE.Vector2(x1, -z0),
    new THREE.Vector2(x0, -z0),
  ]);
  for (const h of holes) {
    shape.holes.push(
      new THREE.Path([new THREE.Vector2(h.x0, -h.z1), new THREE.Vector2(h.x0, -h.z0), new THREE.Vector2(h.x1, -h.z0), new THREE.Vector2(h.x1, -h.z1)]),
    );
  }
  const g = new THREE.ShapeGeometry(shape);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - x0) / tile, (pos.getY(i) + z1) / tile);
  uv.needsUpdate = true;
  g.rotateX(-Math.PI / 2);
  return g;
}
