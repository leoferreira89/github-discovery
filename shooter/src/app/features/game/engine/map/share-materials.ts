import * as THREE from 'three';

/**
 * One material for each look (spec 0056 E5): the Blender storefronts are seventeen files, and each brings its own copy
 * of the same brass, stone, iron and wood, with its own copy of their textures. The batcher merges by material, so two
 * neighbours' cornices were two draws of the same thing (and the same picture was in video memory seventeen times).
 * Here the materials that would draw exactly the same pixels become one, and the spare ones are let go.
 *
 * Equal means equal: every property the same, every texture the same size, settings and bytes. A texture whose bytes
 * can't be read here (an ImageBitmap) is only equal to itself. Run it before anyone holds on to one of the materials.
 */
export interface Shared {
  /** Materials and textures that were copies, disposed of. */
  materials: number;
  textures: number;
}

const SKIP = new Set(['uuid', 'id', 'name', 'version', '_listeners', 'userData', 'onBeforeCompile', 'customProgramCacheKey']);

export function shareMaterials(root: THREE.Object3D): Shared {
  const textures = new Map<string, THREE.Texture[]>();
  const first = new Map<THREE.Texture, THREE.Texture>();
  const materials = new Map<string, THREE.Material>();
  const swap = new Map<THREE.Material, THREE.Material>();
  const spare = new Set<THREE.Texture>();

  const textureOf = (t: THREE.Texture): THREE.Texture => {
    const known = first.get(t);
    if (known) return known;
    const list = textures.get(textureKey(t)) ?? [];
    const same = list.find((o) => sameBytes(o, t));
    if (!same) {
      list.push(t);
      textures.set(textureKey(t), list);
    }
    first.set(t, same ?? t);
    return same ?? t;
  };

  const share = (m: THREE.Material): THREE.Material => {
    const known = swap.get(m);
    if (known) return known;
    const key = materialKey(m, (t) => textureOf(t).uuid);
    const twin = key === null ? undefined : materials.get(key);
    if (!twin) {
      if (key !== null) materials.set(key, m);
      // His own, but on the shared pictures.
      const slots = m as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(m)) {
        if (!(v instanceof THREE.Texture)) continue;
        const t = textureOf(v);
        if (t !== v) {
          spare.add(v);
          slots[k] = t;
        }
      }
    } else {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture && textureOf(v) !== v) spare.add(v);
    }
    swap.set(m, twin ?? m);
    return twin ?? m;
  };

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(share) : share(mesh.material);
  });
  let gone = 0;
  for (const [m, to] of swap) {
    if (m === to) continue;
    m.dispose();
    gone++;
  }
  for (const t of spare) t.dispose();
  return { materials: gone, textures: spare.size };
}

/** All of a material that shows, as text; null: it can't be told (it is only itself). */
function materialKey(m: THREE.Material, texture: (t: THREE.Texture) => string): string | null {
  const custom = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  // A patched one says what its patch is by its cache key (three's own rule), or it is on its own.
  if (custom && m.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey) return null;
  const parts: string[] = [m.type, custom ? m.customProgramCacheKey() : '', JSON.stringify(m.userData['surface'] ?? null)];
  for (const k of Object.keys(m).sort()) {
    if (SKIP.has(k)) continue;
    const v = (m as unknown as Record<string, unknown>)[k];
    let s: string;
    if (v === null || v === undefined || typeof v !== 'object') {
      if (typeof v === 'function') return null;
      s = String(v);
    } else if (v instanceof THREE.Texture) s = texture(v);
    else if (typeof (v as { toArray?: unknown }).toArray === 'function') s = (v as { toArray(): unknown[] }).toArray().join(',');
    else s = JSON.stringify(v);
    parts.push(`${k}=${s}`);
  }
  return parts.join('|');
}

function bytes(t: THREE.Texture): ArrayBufferView | null {
  const mip = (t as THREE.CompressedTexture).mipmaps?.[0] as { data?: ArrayBufferView } | undefined;
  const data = mip?.data ?? (t.image as { data?: ArrayBufferView } | null)?.data;
  return data && ArrayBuffer.isView(data) ? data : null;
}

function textureKey(t: THREE.Texture): string {
  const i = t.image as { width?: number; height?: number } | null;
  const settings = [t.mapping, t.channel, t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.format, t.internalFormat, t.type, t.colorSpace];
  const place = [t.offset.x, t.offset.y, t.repeat.x, t.repeat.y, t.center.x, t.center.y, t.rotation, t.flipY, t.premultiplyAlpha, t.unpackAlignment, t.generateMipmaps];
  return [i?.width, i?.height, t.mipmaps?.length ?? 0, ...settings, ...place, bytes(t)?.byteLength ?? t.source.uuid].join(',');
}

function sameBytes(a: THREE.Texture, b: THREE.Texture): boolean {
  if (a.source === b.source) return true;
  const da = bytes(a);
  const db = bytes(b);
  if (!da || !db || da.byteLength !== db.byteLength) return false;
  const ua = new Uint8Array(da.buffer, da.byteOffset, da.byteLength);
  const ub = new Uint8Array(db.buffer, db.byteOffset, db.byteLength);
  for (let i = 0; i < ua.length; i++) if (ua[i] !== ub[i]) return false;
  return true;
}
