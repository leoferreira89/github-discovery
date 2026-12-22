import * as THREE from 'three';
import { lend, lowOf } from '../index-lod';
import { isHighlightTagged } from '../interact-highlight';
import type { ResourceBag } from './kit';
import type { PlainFold } from './plain-batch';

/**
 * Static batching (spec 0035 #6): the street and the rooms are built from thousands of small meshes, one draw call each
 * (and a second one in the shadow pass). Here the ones that never move, hide or change material are baked into one
 * mesh per material, per area cell, so the frustum still culls the far cells.
 *
 * What is left alone (and its whole subtree):
 * - anything in `keep`, or with `userData.noBatch`, or hidden now (it may be shown later), or named (found by name);
 * - props tagged for the interact highlight (it patches their materials);
 * - skinned, instanced and batched meshes, lines, points, sprites;
 * - meshes with children, transparent or custom-compiled materials, a render order, morphs.
 *
 * A mesh with a material a face (a box with a sign on its front) is first taken apart into one mesh per material
 * (spec 0056 E5): three draws each group of faces on its own, so it is never more draws, and the plain faces batch.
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
  /** Materials with no picture on them go into one draw a cell (plain-batch.ts); only where nobody changes them later. */
  fold?: PlainFold;
  /**
   * The static casters of a cell become one mesh for the shadow map alone, on this layer (the light's shadow camera has
   * it on, no other camera does); the meshes themselves stop casting (spec 0056 E5). Off: they cast as they are.
   */
  casterLayer?: number;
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
export function batchable(o: THREE.Object3D, ignoreNames = false, anyMaterial = false): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh) return false;
  if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return false;
  if ((m as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return false;
  if (m.children.length || m.renderOrder !== 0 || (!ignoreNames && m.name)) return false;
  if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  if (!anyMaterial && !plainMaterial(m)) return false;
  const g = m.geometry;
  if (!g?.getAttribute('position') || Object.keys(g.morphAttributes).length) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  return true;
}

/** Whether its material may be merged: one, opaque, on three's own shader. */
function plainMaterial(m: THREE.Mesh): boolean {
  if (Array.isArray(m.material)) return false;
  const mat = m.material;
  if (!mat || mat.transparent || !mat.visible || (mat as THREE.ShaderMaterial).isShaderMaterial) return false;
  return mat.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
}

interface Part {
  mesh: THREE.Mesh;
  matrix: THREE.Matrix4;
  /** Folded (plain-batch.ts): its row in the table. */
  slot?: number;
}

/** Merges the static meshes under `root` (see above). The batches are added to `root`, in its own space. */
export function mergeStatic(root: THREE.Object3D, opts: BatchOptions = {}): BatchStats {
  const stats: BatchStats = { merged: 0, batches: 0, uncast: 0 };
  const keep = opts.keep ?? new Set<THREE.Object3D>();
  const cell = opts.cell ?? Infinity;
  const minR = opts.shadowMinRadius ?? 0;
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const groups = new Map<string, { parts: Part[]; material: THREE.Material }>();
  /** What stands still and casts, merged or not: for `casterLayer`. */
  const still = new Set<THREE.Mesh>();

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
    if (!top && mesh.isMesh && Array.isArray(mesh.material)) {
      const split = splitByMaterial(mesh, opts);
      if (split) {
        for (const p of split) visit(p, false);
        return;
      }
    }
    if (!top && batchable(o, opts.ignoreNames)) {
      const matrix = toRoot.clone().multiply(mesh.matrixWorld);
      const folded = opts.fold?.fold(mesh.material as THREE.Material) ?? null;
      const material = folded?.material ?? (mesh.material as THREE.Material);
      const key = groupKey(mesh, cell, material, !!folded);
      const part = { mesh, matrix, slot: folded?.slot };
      const g = groups.get(key);
      if (g) g.parts.push(part);
      else groups.set(key, { parts: [part], material });
      still.add(mesh);
      return;
    }
    for (const c of [...o.children]) visit(c, false);
  };
  visit(root, true);

  for (const { parts, material } of groups.values()) {
    if (parts.length < 2) continue;
    const first = parts[0].mesh;
    const geo = bakeMerged(parts);
    if (!geo) continue;
    opts.bag?.track(geo);
    const batch = new THREE.Mesh(geo, material);
    batch.name = 'static-batch';
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.userData['noBatch'] = true;
    root.add(batch);
    for (const p of parts) {
      p.mesh.removeFromParent();
      still.delete(p.mesh);
    }
    still.add(batch);
    stats.merged += parts.length;
    stats.batches++;
  }
  root.updateMatrixWorld(true);
  if (opts.casterLayer !== undefined) castTogether(root, still, opts.casterLayer, cell, opts.bag);
  return stats;
}

/** A mesh with a material per group of faces, as one mesh per material in its place; null if it can't be. */
function splitByMaterial(mesh: THREE.Mesh, opts: BatchOptions): THREE.Mesh[] | null {
  const mats = mesh.material as THREE.Material[];
  const g = mesh.geometry;
  if (!g.index || !g.groups.length || !mesh.parent) return null;
  // Everything but its materials as a batch wants it (they are looked at one by one, once apart).
  if (!batchable(mesh, opts.ignoreNames, true)) return null;
  const faces = new Map<THREE.Material, number[]>();
  for (const { start, count, materialIndex } of g.groups) {
    const m = mats[materialIndex ?? 0];
    if (!m) continue;
    const list = faces.get(m) ?? [];
    for (let i = start; i < start + count; i++) list.push(g.index.getX(i));
    faces.set(m, list);
  }
  const out: THREE.Mesh[] = [];
  for (const [mat, index] of faces) {
    const part = new THREE.Mesh(pick(g, index), mat);
    opts.bag?.track(part.geometry);
    part.position.copy(mesh.position);
    part.quaternion.copy(mesh.quaternion);
    part.scale.copy(mesh.scale);
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    mesh.parent.add(part);
    part.updateMatrixWorld(true);
    out.push(part);
  }
  mesh.removeFromParent();
  return out;
}

/** The vertices `index` names, on their own. */
function pick(g: THREE.BufferGeometry, index: readonly number[]): THREE.BufferGeometry {
  const old = [...new Set(index)];
  const now = new Map(old.map((v, i) => [v, i]));
  const out = new THREE.BufferGeometry();
  for (const n of Object.keys(g.attributes)) {
    const src = g.getAttribute(n);
    const data = new Float32Array(old.length * src.itemSize);
    old.forEach((v, i) => {
      for (let c = 0; c < src.itemSize; c++) data[i * src.itemSize + c] = src.getComponent(v, c);
    });
    out.setAttribute(n, new THREE.BufferAttribute(data, src.itemSize));
  }
  out.setIndex(index.map((v) => now.get(v) as number));
  return out;
}

/**
 * The opaque casters of `meshes` as one mesh a cell (positions only), drawn into the shadow map alone. By side, as the
 * shadow pass draws a one-sided material's back faces; a cut-out one (a fence's wire) keeps casting itself.
 */
function castTogether(root: THREE.Object3D, meshes: ReadonlySet<THREE.Mesh>, layer: number, cell: number, bag?: ResourceBag): void {
  const toRoot = root.matrixWorld.clone().invert();
  const cells = new Map<string, { parts: Part[]; side: THREE.Side }>();
  for (const mesh of meshes) {
    const m = mesh.material as THREE.Material;
    if (!mesh.castShadow || m.alphaTest > 0 || m.alphaToCoverage) continue;
    const side = m.shadowSide ?? (m.side === THREE.DoubleSide ? THREE.DoubleSide : m.side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide);
    const key = `${side}|${cellOf(mesh, cell)}`;
    const c = cells.get(key) ?? { parts: [], side };
    c.parts.push({ mesh, matrix: toRoot.clone().multiply(mesh.matrixWorld) });
    cells.set(key, c);
  }
  for (const { parts, side } of cells.values()) {
    if (parts.length < 2) continue;
    const geo = bakeMerged(parts, ['position']);
    if (!geo) continue;
    const mat = new THREE.MeshBasicMaterial();
    mat.shadowSide = side;
    bag?.track(geo);
    bag?.track(mat);
    const caster = new THREE.Mesh(geo, mat);
    caster.name = 'static-casters';
    caster.layers.set(layer);
    caster.castShadow = true;
    caster.userData['noBatch'] = true;
    root.add(caster);
    caster.updateMatrixWorld(true);
    for (const p of parts) p.mesh.castShadow = false;
  }
}

/** The area cell a mesh's middle is in. */
function cellOf(mesh: THREE.Mesh, cell: number): string {
  if (!Number.isFinite(cell)) return '0,0';
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  tmpSphere.copy(g.boundingSphere ?? new THREE.Sphere()).applyMatrix4(mesh.matrixWorld);
  return `${Math.floor(tmpSphere.center.x / cell)},${Math.floor(tmpSphere.center.z / cell)}`;
}

/** Merge group: material, shadows, attribute layout and the area cell (a mirrored part is flipped as it is baked). */
function groupKey(mesh: THREE.Mesh, cell: number, material: THREE.Material, folded: boolean): string {
  const g = mesh.geometry;
  // A folded one needs only its shape: whatever else its geometry carries is for pictures it hasn't got.
  const attrs = folded
    ? 'plain'
    : Object.keys(g.attributes)
        .sort()
        .map((n) => `${n}${g.getAttribute(n).itemSize}`)
        .join(',');
  return `${material.id}|${+mesh.castShadow}${+mesh.receiveShadow}|${attrs}|${cellOf(mesh, cell)}`;
}

/** One geometry from many: every attribute as plain floats, positions/normals/tangents baked into `root` space. */
export function bakeMerged(parts: readonly { mesh: THREE.Mesh; matrix: THREE.Matrix4; slot?: number }[], only?: readonly string[]): THREE.BufferGeometry | null {
  const folded = parts[0].slot !== undefined && !only;
  const names = only ?? (folded ? ['position', 'normal'] : Object.keys(parts[0].mesh.geometry.attributes));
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
  const slots = folded ? new Uint16Array(vertices) : null;
  let vBase = 0;
  let iBase = 0;
  for (const { mesh, matrix, slot } of parts) {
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
    slots?.fill(slot ?? 0, vBase, vBase + count);
    vBase += count;
    iBase += n;
  }
  for (const [n, { data, size }] of arrays) out.setAttribute(n, new THREE.BufferAttribute(data, size));
  if (slots) out.setAttribute('aSlot', new THREE.BufferAttribute(slots, 1));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  if (!folded && !only) lendMerged(out, parts);
  return out;
}

/** The far twins of the parts (index-lod.ts), if every one has his, as the far twin of what they were merged into. */
function lendMerged(out: THREE.BufferGeometry, parts: readonly { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]): void {
  const lows = parts.map((p) => lowOf(p.mesh.geometry)?.index);
  if (!lows.every((i) => !!i)) return;
  const vertices = out.getAttribute('position').count;
  const total = lows.reduce((n, i) => n + (i as THREE.BufferAttribute).count, 0);
  const index = vertices > 65535 ? new Uint32Array(total) : new Uint16Array(total);
  let at = 0;
  let base = 0;
  parts.forEach((p, k) => {
    const i = lows[k] as THREE.BufferAttribute;
    const flip = p.matrix.determinant() < 0;
    for (let t = 0; t < i.count; t += 3) {
      index[at++] = base + i.getX(t);
      index[at++] = base + i.getX(t + (flip ? 2 : 1));
      index[at++] = base + i.getX(t + (flip ? 1 : 2));
    }
    base += p.mesh.geometry.getAttribute('position').count;
  });
  lend(out, index);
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
