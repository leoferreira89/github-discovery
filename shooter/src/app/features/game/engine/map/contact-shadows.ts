import * as THREE from 'three';
import type { Aabb } from '../collision';
import { FOG_UNIFORMS } from '../height-fog';

/** The scenery's top under a point, from `y` down to `reach` below it; null if there is none (physics.ts). */
export type FloorProbe = (x: number, y: number, z: number, reach: number) => number | null;

/** Discs drawn at most (the nearest people first). */
const MAX_PEOPLE = 48;
/** A man's disc: its radius, and how dark at its heart. */
const PERSON_R = 0.5;
const PERSON_DARK = 0.62;
/** Past this height over the floor (a jump, a fall) the disc is gone. */
const PERSON_FADE = 1.6;
/** People farther than this from the eye get none (the fog has them). */
const PERSON_RANGE = 40;
/** A solid's footprint: how dark at its foot, and how far out it fades (by its size, within these). */
const SOLID_DARK = 0.55;
const SOLID_OUT = { min: 0.22, max: 0.55 };

/**
 * Contact shadows, the cheap way (spec 0056 L1): nothing stands on a flat lit plane any more.
 * - People: a soft dark disc under each man's feet, all in one instanced draw, laid on the floor found under him and
 *   fading as he leaves it (a jump, a ledge).
 * - Solids (crates, drums, trucks, containers, cars, bins, a water tank on a roof): a soft dark band round each one's
 *   foot, baked once from the collision boxes into one mesh (one draw for every map). Only boxes that stand on a floor
 *   are taken: not a map's invisible walls, not walls and buildings (too tall), not slabs and steps (too thin), not a
 *   crate stacked on a smaller one (its band would hang in the air).
 */
export class ContactShadows {
  readonly group = new THREE.Group();
  private readonly discTexture = discTexture();
  private readonly discGeo = new THREE.PlaneGeometry(PERSON_R * 2, PERSON_R * 2).rotateX(-Math.PI / 2);
  private readonly discMat: THREE.MeshBasicMaterial;
  private readonly discs: THREE.InstancedMesh;
  private readonly solidMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  private solids: THREE.Mesh | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();
  private readonly near: { x: number; y: number; z: number; d: number }[] = [];

  constructor() {
    this.discMat = new THREE.MeshBasicMaterial({
      map: this.discTexture,
      color: 0x000000,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
    // Each disc's darkness rides in its instance colour's red: it scales the alpha, the colour stays black.
    this.discMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, FOG_UNIFORMS);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.a *= vColor.r;\n\tdiffuseColor.rgb = vec3(0.0);',
      );
    };
    this.discs = new THREE.InstancedMesh(this.discGeo, this.discMat, MAX_PEOPLE);
    this.discs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE * 3).fill(1), 3);
    this.discs.count = 0;
    this.discs.frustumCulled = false; // spread over the map; one draw either way
    this.discs.renderOrder = 1;
    this.discs.raycast = () => undefined;
    this.group.add(this.discs);
  }

  /**
   * The solids' bands, from the outdoor collision boxes and the floor under each (called once physics is in). A box
   * whose sides find no floor within a few centimetres of its foot is left out (it is stacked, or hangs).
   */
  buildSolids(boxes: readonly Aabb[], floor: FloorProbe): void {
    if (this.solids) return;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (const b of boxes) {
      const band = solidBand(b, floor);
      if (!band) continue;
      const { y, out } = band;
      const base = pos.length / 3;
      const i0 = 0.02;
      const inner = [
        [b.minX + i0, b.minZ + i0],
        [b.maxX - i0, b.minZ + i0],
        [b.maxX - i0, b.maxZ - i0],
        [b.minX + i0, b.maxZ - i0],
      ];
      const outer = [
        [b.minX - out, b.minZ - out],
        [b.maxX + out, b.minZ - out],
        [b.maxX + out, b.maxZ + out],
        [b.minX - out, b.maxZ + out],
      ];
      for (const [x, z] of inner) {
        pos.push(x, y, z);
        col.push(0, 0, 0, SOLID_DARK);
      }
      for (const [x, z] of outer) {
        pos.push(x, y, z);
        col.push(0, 0, 0, 0);
      }
      // Four quads round the foot (inner k, k+1; outer k+1, k), facing up.
      for (let k = 0; k < 4; k++) {
        const a = base + k;
        const n = base + ((k + 1) % 4);
        idx.push(a, n, base + 4 + k, n, base + 4 + ((k + 1) % 4), base + 4 + k);
      }
    }
    if (!idx.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    this.solids = new THREE.Mesh(geo, this.solidMat);
    this.solids.frustumCulled = false; // one mesh over every map: always one draw
    this.solids.renderOrder = 1;
    this.solids.raycast = () => undefined;
    this.solids.visible = this.high;
    this.group.add(this.solids);
  }

  /** Low (the Graphics setting) keeps the people's discs and drops the solids' bands. */
  setDetail(high: boolean): void {
    this.high = high;
    if (this.solids) this.solids.visible = high;
  }
  private high = true;

  /** How many bands were baked (for tests and the spec). */
  get solidCount(): number {
    return this.solids ? (this.solids.geometry.index?.count ?? 0) / 24 : 0;
  }

  /** The people's discs this frame: their feet, the eye, and the floor probe. */
  update(people: readonly { x: number; y: number; z: number }[], eye: THREE.Vector3, floor: FloorProbe | null): void {
    const near = this.near;
    near.length = 0;
    for (const p of people) {
      const d = Math.hypot(p.x - eye.x, p.z - eye.z);
      if (d < PERSON_RANGE) near.push({ x: p.x, y: p.y, z: p.z, d });
    }
    if (near.length > MAX_PEOPLE) near.sort((a, b) => a.d - b.d);
    let n = 0;
    for (const p of near) {
      if (n >= MAX_PEOPLE) break;
      const f = floor ? floor(p.x, p.y + 0.3, p.z, PERSON_FADE + 0.3) : p.y;
      if (f === null) continue;
      const lift = Math.max(0, p.y - f);
      const k = 1 - lift / PERSON_FADE;
      if (k <= 0) continue;
      // Far off it fades into the fog's distance, and it never pops at the range's edge.
      const fade = k * PERSON_DARK * Math.min(1, (PERSON_RANGE - p.d) / 6);
      const s = 0.75 + 0.25 * k + 0.4 * (1 - k); // a man off the floor: a wider, fainter shadow
      this.m.makeScale(s, 1, s).setPosition(p.x, f + 0.012, p.z);
      this.discs.setMatrixAt(n, this.m);
      this.discs.setColorAt(n, this.c.setRGB(fade, 0, 0));
      n++;
    }
    this.discs.count = n;
    this.discs.visible = n > 0;
    if (n) {
      this.discs.instanceMatrix.needsUpdate = true;
      if (this.discs.instanceColor) this.discs.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.discTexture.dispose();
    this.discGeo.dispose();
    this.discMat.dispose();
    this.discs.dispose();
    this.solids?.geometry.dispose();
    this.solidMat.dispose();
  }
}

/**
 * Where a box's band lies and how far out it fades, or null if the box takes none: an invisible wall or a map's edge,
 * a wall or building (taller than 4.2 m or longer than 14 m), a slab, step or rail (thinner than 0.3 m), or a box
 * whose floor, found just outside each of its four sides, is not at its foot.
 */
export function solidBand(b: Aabb, floor: FloorProbe): { y: number; out: number } | null {
  if (b.unseen || b.sky) return null;
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  const h = b.maxY - b.minY;
  if (h < 0.3 || h > 4.2 || Math.min(w, d) < 0.3 || Math.max(w, d) > 14) return null;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const e = 0.08;
  const sides: [number, number][] = [
    [b.minX - e, cz],
    [b.maxX + e, cz],
    [cx, b.minZ - e],
    [cx, b.maxZ + e],
  ];
  let top = -Infinity;
  let found = 0;
  for (const [x, z] of sides) {
    const f = floor(x, b.minY + 0.4, z, 0.8);
    // Nothing under that side, or a floor a step away from its foot (stacked, hung, or over an edge).
    if (f === null || Math.abs(f - b.minY) > 0.3) continue;
    top = Math.max(top, f);
    found++;
  }
  if (found < 2) return null;
  return { y: top + 0.012, out: THREE.MathUtils.clamp(0.12 + 0.18 * Math.min(w, d), SOLID_OUT.min, SOLID_OUT.max) };
}

/** A soft disc: dark at the heart, gone at the rim (alpha only). */
function discTexture(): THREE.Texture {
  const N = 64;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2);
      const a = Math.max(0, 1 - r);
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.min(1, a * 1.6) ** 1.5);
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
