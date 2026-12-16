import * as THREE from 'three';
import { isHighlightTagged } from '../interact-highlight';
import type { ResourceBag } from './kit';

/**
 * Static batching (spec 0035 #6): the street and the rooms are built from thousands of small meshes, one draw call each
 * (and a second one in the shadow pass). Here the ones that never move, hide or change material are baked into one
 * mesh per material, per area cell, so the frustum still culls the far cells.
 *
 * What is left alone (and its whole subtree):
 * - anything in `keep`, or with `userData.noBatch`, or hidden now (it may be shown later), or named (found by name);
 * - props tagged for the interact highlight (it patches their materials);
 * - skinned, instanced and batched meshes, lines, points, sprites;
 * - meshes with children, material arrays, transparent or custom-compiled materials, a render order, morphs.
 *
 * Shadows (spec 0035 #3): a mesh whose world bounding radius is under `shadowMinRadius` stops casting, merged or not.
 */
export interface BatchOptions {
  /** Objects (with their subtrees) never merged nor touched. */
  keep?: ReadonlySet<THREE.Object3D>;
  /** Area cell size (m) on x and z: meshes are merged only with others in their cell. */
  cell?: number;
  /** Below this world bounding radius (m) a mesh casts no shadow. 0: shadows as built. */
  shadowMinRadius?: number;
  /** Named objects may be merged (a glTF's node names, which nothing looks up). */
  ignoreNames?: boolean;
  bag?: ResourceBag;
}

export interface BatchStats {
  /** Meshes merged away. */
  merged: number;
  /** Meshes they became. */
  batches: number;
  /** Meshes told to stop casting. */
  uncast: number;
}

const tmpSphere = new THREE.Sphere();
const tmpMat = new THREE.Matrix4();
const tmpNormal = new THREE.Matrix3();
const tmpV = new THREE.Vector3();

/** World bounding radius of a mesh (its geometry's sphere, scaled). */
export function worldRadius(mesh: THREE.Mesh): number {
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingSphere) return 0;
  return g.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis();
}

/** Whether a mesh, by itself, can go into a batch. */
export function batchable(o: THREE.Object3D, ignoreNames = false): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh) return false;
  if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return false;
  if ((m as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return false;
  if (m.children.length || m.renderOrder !== 0 || (!ignoreNames && m.name)) return false;
  if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  if (Array.isArray(m.material)) return false;
  const mat = m.material;
  if (!mat || mat.transparent || !mat.visible || (mat as THREE.ShaderMaterial).isShaderMaterial) return false;
  if (mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  const g = m.geometry;
  if (!g?.getAttribute('position') || Object.keys(g.morphAttributes).length) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  return true;
}

interface Part {
  mesh: THREE.Mesh;
  matrix: THREE.Matrix4;
}

/** Merges the static meshes under `root` (see above). The batches are added to `root`, in its own space. */
export function mergeStatic(root: THREE.Object3D, opts: BatchOptions = {}): BatchStats {
  const stats: BatchStats = { merged: 0, batches: 0, uncast: 0 };
  const keep = opts.keep ?? new Set<THREE.Object3D>();
  const cell = opts.cell ?? Infinity;
  const minR = opts.shadowMinRadius ?? 0;
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const groups = new Map<string, Part[]>();

  const visit = (o: THREE.Object3D, top: boolean): void => {
    if (!top) {
      if (keep.has(o) || o.userData['noBatch'] || !o.visible || isHighlightTagged(o)) return;
      if (!opts.ignoreNames && o.name && !(o as THREE.Mesh).isMesh) return; // a named group is looked up by name
    }
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && minR > 0 && mesh.castShadow && worldRadius(mesh) < minR) {
      mesh.castShadow = false;
      stats.uncast++;
    }
    if (!top && batchable(o, opts.ignoreNames)) {
      const matrix = toRoot.clone().multiply(mesh.matrixWorld);
      const key = groupKey(mesh, cell);
      const list = groups.get(key);
      if (list) list.push({ mesh, matrix });
      else groups.set(key, [{ mesh, matrix }]);
      return;
    }
    for (const c of [...o.children]) visit(c, false);
  };
  visit(root, true);

  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const first = parts[0].mesh;
    const geo = bakeMerged(parts);
    if (!geo) continue;
    opts.bag?.track(geo);
    const batch = new THREE.Mesh(geo, first.material);
    batch.name = 'static-batch';
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.userData['noBatch'] = true;
    root.add(batch);
    for (const p of parts) p.mesh.removeFromParent();
    stats.merged += parts.length;
    stats.batches++;
  }
  root.updateMatrixWorld(true);
  return stats;
}

/** Merge group: material, shadows, attribute layout and the area cell (a mirrored part is flipped as it is baked). */
function groupKey(mesh: THREE.Mesh, cell: number): string {
  const g = mesh.geometry;
  const attrs = Object.keys(g.attributes)
    .sort()
    .map((n) => `${n}${g.getAttribute(n).itemSize}`)
    .join(',');
  if (!g.boundingSphere) g.computeBoundingSphere();
  tmpSphere.copy(g.boundingSphere ?? new THREE.Sphere()).applyMatrix4(mesh.matrixWorld);
  const cx = Number.isFinite(cell) ? Math.floor(tmpSphere.center.x / cell) : 0;
  const cz = Number.isFinite(cell) ? Math.floor(tmpSphere.center.z / cell) : 0;
  return `${(mesh.material as THREE.Material).id}|${+mesh.castShadow}${+mesh.receiveShadow}|${attrs}|${cx},${cz}`;
}

/** One geometry from many: every attribute as plain floats, positions/normals/tangents baked into `root` space. */
export function bakeMerged(parts: readonly { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]): THREE.BufferGeometry | null {
  const names = Object.keys(parts[0].mesh.geometry.attributes);
  let vertices = 0;
  let indices = 0;
  for (const { mesh } of parts) {
    const g = mesh.geometry;
    vertices += g.getAttribute('position').count;
    indices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  if (!vertices) return null;
  const out = new THREE.BufferGeometry();
  const arrays = new Map<string, { data: Float32Array; size: number }>();
  for (const n of names) {
    const size = parts[0].mesh.geometry.getAttribute(n).itemSize;
    arrays.set(n, { data: new Float32Array(vertices * size), size });
  }
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let vBase = 0;
  let iBase = 0;
  for (const { mesh, matrix } of parts) {
    const g = mesh.geometry;
    const count = g.getAttribute('position').count;
    tmpNormal.getNormalMatrix(matrix);
    tmpMat.copy(matrix);
    for (const n of names) {
      const src = g.getAttribute(n);
      const { data, size } = arrays.get(n) as { data: Float32Array; size: number };
      for (let i = 0; i < count; i++) {
        const o = (vBase + i) * size;
        if (n === 'position') {
          tmpV.fromBufferAttribute(src, i).applyMatrix4(tmpMat);
          data[o] = tmpV.x;
          data[o + 1] = tmpV.y;
          data[o + 2] = tmpV.z;
        } else if (n === 'normal' || (n === 'tangent' && size >= 3)) {
          tmpV.set(src.getX(i), src.getY(i), src.getZ(i));
          if (n === 'normal') tmpV.applyMatrix3(tmpNormal).normalize();
          else tmpV.transformDirection(tmpMat);
          data[o] = tmpV.x;
          data[o + 1] = tmpV.y;
          data[o + 2] = tmpV.z;
          if (size === 4) data[o + 3] = src.getW(i);
        } else {
          for (let c = 0; c < size; c++) data[o + c] = src.getComponent(i, c);
        }
      }
    }
    const mirrored = matrix.determinant() < 0;
    const n = g.index ? g.index.count : count;
    for (let k = 0; k < n; k += 3) {
      const a = g.index ? g.index.getX(k) : k;
      const b = g.index ? g.index.getX(k + 1) : k + 1;
      const c = g.index ? g.index.getX(k + 2) : k + 2;
      index[iBase + k] = vBase + a;
      index[iBase + k + 1] = vBase + (mirrored ? c : b);
      index[iBase + k + 2] = vBase + (mirrored ? b : c);
    }
    vBase += count;
    iBase += n;
  }
  for (const [n, { data, size }] of arrays) out.setAttribute(n, new THREE.BufferAttribute(data, size));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** Small things stop casting (spec 0035 #3), for subtrees the batcher leaves alone (loose props). */
export function limitShadows(root: THREE.Object3D, minRadius: number): number {
  let n = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.castShadow && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh && worldRadius(m) < minRadius) {
      m.castShadow = false;
      n++;
    }
  });
  return n;
}
