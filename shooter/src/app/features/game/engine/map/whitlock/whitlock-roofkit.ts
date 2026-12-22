import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bakeKit, type KitMat, type KitSource, type WKit } from './whitlock-kit';
import { ROOF_PIECES, type RoofPiece } from './whitlock-roofkit-pieces';

/**
 * The roof kit (tools/blender/whitlock_roofkit.py: the water towers, chimney caps and pots, skylights, vents, the
 * coop, coping stones, aerials, hatches): placed as the roofs are built, then baked into each zone's batches of the
 * same material when the GLB has loaded, as the facade kit is (whitlock-kit.ts bakeKit: no new draws). If it cannot
 * load, every piece stands in as a box of its bounds.
 */

export const ROOFKIT_URL = 'models/whitlock/roofkit.glb';

const MATS: readonly KitMat[] = ['stone', 'brick', 'paint', 'metal', 'wood', 'sign'];

interface Placed {
  piece: RoofPiece;
  matrix: THREE.Matrix4;
  tint: Partial<Record<KitMat, number>>;
}

export interface RoofPlaceOpts {
  ry?: number;
  /** Tints over the piece's own vertex colours, by material. */
  tint?: Partial<Record<KitMat, number>>;
}

/** The roofs' placed pieces, by zone. */
export class RoofKit {
  readonly placed = new Map<THREE.Group, Placed[]>();

  constructor(private readonly w: WKit) {}

  /** A piece standing at (x, y, z) in `zone` (world space: the zones sit at the origin), stretched and turned. */
  place(zone: THREE.Group, piece: RoofPiece, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, o: RoofPlaceOpts = {}): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.ry ?? 0), new THREE.Vector3(sx, sy, sz));
    const list = this.placed.get(zone) ?? [];
    list.push({ piece, matrix: m, tint: o.tint ?? {} });
    this.placed.set(zone, list);
  }

  /** The triangles the kit adds to a zone (the manifest's), for the budget. */
  tris(zone: THREE.Object3D): number {
    let n = 0;
    for (const p of this.placed.get(zone as THREE.Group) ?? []) for (const t of Object.values(ROOF_PIECES[p.piece].tris)) n += t;
    return n;
  }

  /** Bakes every placed piece from `src` into its zone's batches. */
  bake(src: Map<RoofPiece, Map<KitMat, THREE.BufferGeometry>>): void {
    // bakeKit reads the kit's `placed`: hand it ours on a view of the same kit (its materials, its bag).
    const view = Object.create(this.w) as WKit & { placed: Map<THREE.Group, unknown[]> };
    Object.defineProperty(view, 'placed', { value: this.placed });
    bakeKit(view, src as unknown as KitSource);
  }
}

/** Loads the GLB and bakes the roofs' pieces; boxes if it fails. Resolves when they are in. */
export function loadRoofKit(kit: RoofKit, url = ROOFKIT_URL): Promise<void> {
  const draco = new DRACOLoader().setDecoderPath('draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  return loader
    .loadAsync(url)
    .then((gltf) => roofSource(gltf.scene))
    .catch((err: unknown) => {
      console.warn('The Whitlock roof kit did not load; its pieces stand in as boxes.', err);
      return roofBoxes();
    })
    .then((src) => {
      kit.bake(src);
      for (const m of src.values()) for (const g of m.values()) g.dispose();
    })
    .finally(() => draco.dispose());
}

/** The GLB's pieces as plain geometries (position, normal, uv in three's v-up, colour as RGB), by material. */
function roofSource(scene: THREE.Object3D): Map<RoofPiece, Map<KitMat, THREE.BufferGeometry>> {
  const out = new Map<RoofPiece, Map<KitMat, THREE.BufferGeometry>>();
  for (const name of Object.keys(ROOF_PIECES) as RoofPiece[]) {
    const root = scene.getObjectByName(name);
    if (!root) continue;
    const mats = new Map<KitMat, THREE.BufferGeometry>();
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as THREE.Material).name.replace(/\.\d+$/, '') as KitMat;
      if (!MATS.includes(mat)) return;
      mats.set(mat, plain(m.geometry, inv.clone().multiply(m.matrixWorld)));
    });
    out.set(name, mats);
  }
  return out;
}

function plain(src: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(matrix);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  // Blender writes a blank COLOR_0 beside the kit's "Col" layer (COLOR_1): the painted one is the last (as whitlock-kit).
  const col = (g.getAttribute('color_1') ?? g.getAttribute('color')) as THREE.BufferAttribute | undefined;
  const uvs = new Float32Array(n * 2);
  const cols = new Float32Array(n * 3).fill(1);
  for (let i = 0; i < n; i++) {
    if (uv) {
      uvs[i * 2] = uv.getX(i);
      uvs[i * 2 + 1] = 1 - uv.getY(i);
    }
    if (col) cols.set([col.getX(i), col.getY(i), col.getZ(i)], i * 3);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  out.setAttribute('normal', g.getAttribute('normal'));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.dispose();
  return out;
}

/** Stand-ins: each piece a box of its bounds, in its main material. */
export function roofBoxes(): Map<RoofPiece, Map<KitMat, THREE.BufferGeometry>> {
  const out = new Map<RoofPiece, Map<KitMat, THREE.BufferGeometry>>();
  for (const [name, p] of Object.entries(ROOF_PIECES) as [RoofPiece, (typeof ROOF_PIECES)[RoofPiece]][]) {
    const tris = p.tris as Partial<Record<KitMat, number>>;
    const mat = (Object.keys(tris) as KitMat[]).sort((a, b) => (tris[b] ?? 0) - (tris[a] ?? 0))[0];
    const s = [0, 1, 2].map((i) => Math.max(0.01, p.max[i] - p.min[i]));
    const g = new THREE.BoxGeometry(s[0], s[1], s[2])
      .translate((p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2)
      .toNonIndexed();
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
    out.set(name, new Map([[mat, g]]));
  }
  return out;
}
