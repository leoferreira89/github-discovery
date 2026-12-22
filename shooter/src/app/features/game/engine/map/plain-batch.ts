import * as THREE from 'three';

/**
 * Plain materials in one draw (spec 0056 E5): most of the street's small things are a colour, a roughness, a metalness
 * and perhaps a glow, no picture. Each was a material, so each was a draw of a box or two in every cell. Folded, they
 * share one material that looks those numbers up in a small table by the vertex's `aSlot`: exactly the same shading (it
 * is three's own standard material, with the numbers put where the uniforms were), in one draw.
 *
 * Only for what nobody changes afterwards: a folded material's numbers are copied when it is folded.
 */
const ROWS = 512;
const MAPS = ['map', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'emissiveMap', 'lightMap', 'metalnessMap', 'normalMap', 'roughnessMap', 'gradientMap'];

export class PlainFold {
  /** Row per look: (r, g, b, roughness), (glow r, g, b, metalness). */
  private readonly data = new Float32Array(ROWS * 2 * 4);
  private readonly table: THREE.DataTexture;
  private readonly rows = new Map<string, number>();
  private readonly shared = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    this.table = new THREE.DataTexture(this.data, 2, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.table.needsUpdate = true;
  }

  /** The folded material this one goes into, and its row; null if it has to stay itself. */
  fold(m: THREE.Material): { material: THREE.MeshStandardMaterial; slot: number } | null {
    if (!isPlain(m)) return null;
    const e = m.emissive;
    const k = m.emissiveIntensity;
    const look = [m.color.r, m.color.g, m.color.b, m.roughness, e.r * k, e.g * k, e.b * k, m.metalness];
    const key = look.join(',');
    let slot = this.rows.get(key);
    if (slot === undefined) {
      if (this.rows.size >= ROWS) return null;
      slot = this.rows.size;
      this.rows.set(key, slot);
      this.data.set(look, slot * 8);
      this.table.needsUpdate = true;
    }
    const kind = [m.side, m.shadowSide, m.dithering, m.toneMapped, m.envMap?.uuid ?? '', m.envMap ? m.envMapIntensity : 0].join(',');
    let material = this.shared.get(kind);
    if (!material) this.shared.set(kind, (material = this.make(m)));
    return { material, slot };
  }

  private make(like: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ side: like.side, envMap: like.envMap, envMapIntensity: like.envMapIntensity });
    mat.name = 'plain';
    mat.shadowSide = like.shadowSide;
    mat.dithering = like.dithering;
    mat.toneMapped = like.toneMapped;
    const table = { value: this.table };
    mat.onBeforeCompile = (shader, renderer) => {
      THREE.Material.prototype.onBeforeCompile.call(mat, shader, renderer); // the height fog
      shader.uniforms['plainTable'] = table;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSlot;\nuniform highp sampler2D plainTable;\nflat varying vec4 vPlainA;\nflat varying vec4 vPlainB;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nint plainRow = int(aSlot + 0.5);\nvPlainA = texelFetch(plainTable, ivec2(0, plainRow), 0);\nvPlainB = texelFetch(plainTable, ivec2(1, plainRow), 0);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nflat varying vec4 vPlainA;\nflat varying vec4 vPlainB;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vPlainA.rgb;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vPlainA.a;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vPlainB.a;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vPlainB.rgb;');
    };
    mat.customProgramCacheKey = () => 'plain-fold';
    return mat;
  }

  dispose(): void {
    this.table.dispose();
    for (const m of this.shared.values()) m.dispose();
  }
}

/** Nothing but colour, roughness, metalness and glow, and opaque, on three's own shader. */
function isPlain(m: THREE.Material): m is THREE.MeshStandardMaterial {
  if (m.type !== 'MeshStandardMaterial' || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  const s = m as THREE.MeshStandardMaterial;
  const slots = m as unknown as Record<string, unknown>;
  if (MAPS.some((k) => slots[k]) || m.userData['surface']) return false;
  return (
    m.visible && !m.transparent && m.opacity === 1 && m.alphaTest === 0 && !m.alphaHash && !m.alphaToCoverage && !m.vertexColors &&
    m.blending === THREE.NormalBlending && m.depthTest && m.depthWrite && m.colorWrite && !m.polygonOffset && !m.stencilWrite &&
    !m.clippingPlanes?.length && !s.flatShading && !s.wireframe && s.fog
  );
}
