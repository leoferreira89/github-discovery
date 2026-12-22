import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Far models that are the near ones with fewer triangles (spec 0056 C7, E2): a .lod file (tools/index_lods.cjs) is only a
 * second index over the model's own vertices. The far geometry shares every vertex buffer with the near one (its skin
 * weights, UVs and normals too), so it bends exactly as the near one does and costs only its index in memory.
 */
const MAGIC = 0x31444f4c; // 'LOD1'
const HEAD = 48;
/** How far apart (m) the check vertices may be: the two decoders' rounding, no more. */
const SAME = 1e-3;

interface Entry {
  vertices: number;
  count: number;
  check: number[];
  bytes: Uint8Array;
}

/** The far twin of a geometry, once `loadLods` has found one. */
export function lowOf(g: THREE.BufferGeometry): THREE.BufferGeometry | undefined {
  return g.userData['low'] as THREE.BufferGeometry | undefined;
}

/** Loads a model's .lod and gives each of its geometries its far twin. Missing or not matching: it has none. */
export async function loadLods(root: THREE.Object3D, name: string): Promise<number> {
  try {
    const res = await fetch(`models/lod/${name}.lod`);
    if (!res.ok) return 0;
    const file = await res.arrayBuffer();
    await MeshoptDecoder.ready;
    return attachLods(root, file);
  } catch {
    return 0; // the full model at every distance
  }
}

/** The .lod's name for a model's file. */
export function lodName(url: string): string {
  return url.replace(/^.*\//, '').replace(/\.glb$/, '');
}

/** `loadLods`, with the file at hand (the decoder must be ready). */
export function attachLods(root: THREE.Object3D, file: ArrayBuffer): number {
  const entries = read(file);
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || lowOf(mesh.geometry)) return;
    const at = entries.findIndex((e) => matches(e, mesh.geometry));
    if (at < 0) return;
    const [e] = entries.splice(at, 1);
    const wide = new Uint32Array(e.count);
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(wide.buffer), e.count, 4, e.bytes);
    lend(mesh.geometry, e.vertices > 65535 ? wide : Uint16Array.from(wide));
    n++;
  });
  return n;
}

/** Makes `g`'s far twin: its own vertex buffers, `index` for its triangles. */
export function lend(g: THREE.BufferGeometry, index: Uint16Array | Uint32Array): THREE.BufferGeometry {
  const low = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) low.setAttribute(k, a);
  low.setIndex(new THREE.BufferAttribute(index, 1));
  low.boundingBox = g.boundingBox;
  low.boundingSphere = g.boundingSphere;
  g.userData['low'] = low;
  // The vertices are the near one's to free; the far one's own is only its index.
  g.addEventListener('dispose', () => low.dispose());
  return low;
}

function read(file: ArrayBuffer): Entry[] {
  const v = new DataView(file);
  if (file.byteLength < 8 || v.getUint32(0, true) !== MAGIC) return [];
  const out: Entry[] = [];
  let at = 8;
  for (let i = v.getUint32(4, true); i > 0; i--) {
    const bytes = v.getUint32(at + 8, true);
    out.push({
      vertices: v.getUint32(at, true),
      count: v.getUint32(at + 4, true),
      check: Array.from({ length: 9 }, (_, k) => v.getFloat32(at + 12 + k * 4, true)),
      bytes: new Uint8Array(file, at + HEAD, bytes),
    });
    at += HEAD + bytes + ((4 - (bytes % 4)) % 4);
  }
  return out;
}

/** The same vertices in the same order (as far as three of them tell). */
function matches(e: Entry, g: THREE.BufferGeometry): boolean {
  const p = g.getAttribute('position');
  if (!p || p.count !== e.vertices) return false;
  return [0, p.count >> 1, p.count - 1].every((v, i) => [p.getX(v), p.getY(v), p.getZ(v)].every((c, k) => Math.abs(c - e.check[i * 3 + k]) < SAME * Math.max(1, Math.abs(c))));
}

/** Back to the near model at this share of its distance, so nobody standing on the line flickers. */
export const LOD_BACK = 0.92;
/** The lens the distances are for (the hip camera's half-angle); looking down a longer one, things count as nearer. */
const HIP_TAN = Math.tan(THREE.MathUtils.degToRad(35));

/** Whether a thing drawn far (or not) now is to be drawn far at `d` metres, for a switch at `at`. */
export function drawnFar(isFar: boolean, d: number, at: number): boolean {
  return isFar ? d > at * LOD_BACK : d > at;
}

interface Item {
  root: THREE.Object3D;
  mesh: THREE.Mesh;
  near: THREE.BufferGeometry;
  /** Switch distance (m), from the camera to the thing's nearest side. */
  at: number;
  radius: number;
}

/**
 * Who is drawn with his far twin this frame. It runs every frame for everyone in it whatever they are doing (a dead man
 * no longer animates, but must be whole again when Thomas walks up to him). A swap of geometry over the same buffers:
 * no new program, no upload after the first.
 */
export class FarModels {
  private items: Item[] = [];
  private readonly cam = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();

  /** Every mesh under `root`; its twin may come later (the .lod still loading). `radius`: how far it reaches round its middle. */
  add(root: THREE.Object3D, at: number, radius = 0): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) this.items.push({ root, mesh, near: mesh.geometry, at, radius });
    });
  }

  remove(root: THREE.Object3D): void {
    this.items = this.items.filter((i) => i.root !== root);
  }

  get size(): number {
    return this.items.length;
  }

  update(camera: THREE.Camera): void {
    camera.getWorldPosition(this.cam);
    const fov = (camera as THREE.PerspectiveCamera).fov;
    const zoom = fov ? Math.min(1, Math.tan(THREE.MathUtils.degToRad(fov / 2)) / HIP_TAN) : 1;
    for (const i of this.items) {
      const low = lowOf(i.near);
      if (!low) continue;
      // Where he is: his hips (a body flung by the ragdoll leaves its root behind), or the thing's own middle.
      const hips = (i.mesh as THREE.SkinnedMesh).skeleton?.bones[0];
      if (hips) this.pos.setFromMatrixPosition(hips.matrixWorld);
      else if (i.near.boundingSphere) this.pos.copy(i.near.boundingSphere.center).applyMatrix4(i.mesh.matrixWorld);
      else this.pos.setFromMatrixPosition(i.mesh.matrixWorld);
      const d = Math.max(0, this.pos.distanceTo(this.cam) - i.radius) * zoom;
      const geometry = drawnFar(i.mesh.geometry === low, d, i.at) ? low : i.near;
      if (i.mesh.geometry !== geometry) i.mesh.geometry = geometry;
    }
  }
}

/** The one list (updated with the characters' view, character-lod.ts). */
export const farModels = new FarModels();
