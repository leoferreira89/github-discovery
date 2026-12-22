import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Aabb } from '../../collision';
import { tint } from '../dock/dock-kit';
import { applyInteriors } from '../interiors';
import { canvas } from '../office-textures';
import { loadProp } from '../rooms/hy-props';
import { bakeMerged } from '../static-batch';
import type { WKit } from './whitlock-kit';
import { wx } from './whitlock-layout';

/**
 * The Linden Diner, open all night across the avenue from the Whitlock (the user, 2026-12-21: "make it so the player
 * can enter ... Make the bakery beautiful and use real 3d models, no simple shapes"), and the bakery's window two doors
 * down. A 1940s night diner behind the shopfront the street already had: the counter with its stools, three booths
 * along the window, the bakery case at the end of the counter where Gus sells his rolls, coffee urns, the griddle under
 * its hood, the menu boards, the pass-through to the kitchen, ceiling fans, milk-glass globes, a pressed-tin ceiling,
 * a checker floor, chrome.
 *
 * The furniture and the baking are Hunyuan models (models/hy/whitlock: ChatGPT sheets, tools/blender/diner_props.sh);
 * the room itself is modelled here (extruded profiles, turned pieces, rounded slabs). Everything is self-lit (its own
 * light baked into its materials, as a diner's strip of bulbs would light it): no light of its own.
 *
 * Performance: the room is a few draws (one per material, the models one between them all on a shared atlas) and only
 * there while the camera is on the avenue near it; from further off the window is its fake room again (one draw).
 */

// ---------------------------------------------------------------- the plan (local x, world z and y)

const F = 0.125;
const C = 3.25;
/** The room, inside its walls. */
export const DINER = { x0: 55.25, x1: 65.75, z0: 6.3, z1: 14.4, floor: F, ceiling: C } as const;
/** The entry (the shopfront's recess) and its door at the back of it. */
const VEST = { x0: 56.2, x1: 57.7, z0: 6.28, z1: 7.48 } as const;
const HINGE = 57.44;
const LEAF = 0.98;
const DOOR_H = 2.2;
/** The glazing's sill (the bulkheads' top) and head (the shopfront's opening). */
const SILL = F + 0.6;
const HEAD = 2.95;
const COUNTER = { x0: 57.0, x1: DINER.x1, z0: 10.6, z1: 11.3, h: 1.05 } as const;
const CASE = { x0: 55.3, x1: 56.95, z0: 10.5, z1: 11.3, h: 1.36 } as const;
const BACK = { z0: 13.7, h: 0.92 } as const;
const PASS = { x0: 60.2, x1: 62.8, y0: 1.3, y1: 2.1 } as const;
const KITCHEN = { x0: 59.4, x1: 63.6, z1: 16.4 } as const;
const STOOL_Z = 10.15;
const STOOLS = [57.9, 59.1, 60.3, 61.5, 62.7, 63.9, 65.1];
const BOOTHS = [59.26, 61.75, 64.24];
const BOOTH_Z = 7.06;

/** Where the chapter's things are (local x, world z). */
export const DINER_SPOTS = {
  /** Gus, behind the bakery case at the counter's end, facing his customers. */
  gus: { x: 56.4, z: 11.85 },
  /** Where Pierce talks to him (and buys). */
  counter: { x: 56.6, z: 9.95 },
  /** The corner booth by the window (the booth in his photograph), seen from the aisle. */
  booth: { x: BOOTHS[2], z: 8.0 },
  door: { x: (VEST.x0 + VEST.x1) / 2, z: VEST.z1 },
  /** The customers: an old man on a stool, a singer from the Narrows in the middle booth. */
  stool: { x: STOOLS[4], z: STOOL_Z },
  singer: { x: BOOTHS[1] + 0.52, z: BOOTH_Z },
} as const;

/** Is he (local x, feet y, world z) in the diner, past its door? */
export function inDiner(lx: number, y: number, z: number): boolean {
  return lx > DINER.x0 && lx < DINER.x1 && z > VEST.z1 + 0.1 && z < DINER.z1 && y < 2;
}

/** Whether the room is worth drawing from a camera here (local x): on the avenue, near enough to see in. */
export function dinerInView(lx: number, y: number, z: number): boolean {
  return y < 8 && z > -6.5 && z < 16 && lx > 45 && lx < 76;
}

/**
 * What can be seen from a camera in the room: it sees out only through its shopfront (the room is closed all round,
 * whitlock-diner.spec.ts), so with that out of its view nothing outside the room at all, and with it framing only the
 * avenue's east, not the street's west zone. Conservative (a box test on planes).
 */
export interface DinerSight {
  /** Nothing outside the room can be seen. */
  sealed: boolean;
  /** The street's west zone (whitlock-kit.ts's streetW: all of it is west of x 44.5) cannot be seen. */
  noWest: boolean;
}

const sightFrustum = new THREE.Frustum();
const sightM = new THREE.Matrix4();
const sightP = new THREE.Vector3();
const sightBox = new THREE.Box3();
const sightPlanes = Array.from({ length: 5 }, () => new THREE.Plane());
const sightC = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const sightMid = new THREE.Vector3();
/** All that the street's west zone holds (local x, y, z), a little over size. */
const WEST = { x0: -30, x1: 44.5, y0: -1, y1: 40, z0: -40, z1: 19 };
/** The shopfront's opening, as the eye goes out through it (world), a little over size. */
const PORTAL = { x0: 56.1, x1: 65.1, y0: F - 0.05, y1: HEAD + 0.05, z: 6.26 };

/** Whether a box is outside any of the planes (it cannot be seen); conservative. */
function outside(box: THREE.Box3, planes: readonly THREE.Plane[]): boolean {
  for (const pl of planes) {
    sightP.set(pl.normal.x > 0 ? box.max.x : box.min.x, pl.normal.y > 0 ? box.max.y : box.min.y, pl.normal.z > 0 ? box.max.z : box.min.z);
    if (pl.distanceToPoint(sightP) < 0) return true;
  }
  return false;
}

export function dinerSight(camera: THREE.Camera, at: THREE.Vector3): DinerSight {
  const lx = at.x - wx(0);
  // In the room (the over-the-shoulder camera is often just inside the glass), not in its entry.
  const inEntry = lx > VEST.x0 - 0.06 && lx < VEST.x1 + 0.06 && at.z < VEST.z1 + 0.06;
  const inRoom = lx > DINER.x0 + 0.02 && lx < DINER.x1 - 0.02 && at.z > DINER.z0 + 0.1 && at.z < DINER.z1 && at.y > F && at.y < C && !inEntry;
  if (!inRoom) return { sealed: false, noWest: false };
  sightFrustum.setFromProjectionMatrix(sightM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const cam = sightFrustum.planes;
  // The ways out for an eye: the display glass (a thin slab) and the entry (its glazed sides, its door).
  sightBox.set(new THREE.Vector3(wx(VEST.x1 - 0.1), PORTAL.y0, PORTAL.z - 0.1), new THREE.Vector3(wx(PORTAL.x1), PORTAL.y1, PORTAL.z + 0.14));
  const glassOut = outside(sightBox, cam);
  sightBox.set(new THREE.Vector3(wx(PORTAL.x0), PORTAL.y0, PORTAL.z - 0.1), new THREE.Vector3(wx(VEST.x1 + 0.1), PORTAL.y1, VEST.z1 + 0.06));
  if (glassOut && outside(sightBox, cam)) return { sealed: true, noWest: true };
  // The opening's own frustum from the eye: a plane through the eye and each of its edges, turned in, and the opening's
  // plane (what is seen through it is north of it).
  const [a, b, c, d] = sightC;
  a.set(wx(PORTAL.x0), PORTAL.y0, PORTAL.z);
  b.set(wx(PORTAL.x1), PORTAL.y0, PORTAL.z);
  c.set(wx(PORTAL.x1), PORTAL.y1, PORTAL.z);
  d.set(wx(PORTAL.x0), PORTAL.y1, PORTAL.z);
  sightMid.set((a.x + b.x) / 2, (a.y + d.y) / 2, PORTAL.z - 1);
  const edges = [
    [a, b],
    [b, c],
    [c, d],
    [d, a],
  ] as const;
  edges.forEach(([p, q], i) => {
    const pl = sightPlanes[i].setFromCoplanarPoints(at, p, q);
    if (pl.distanceToPoint(sightMid) < 0) pl.negate();
  });
  sightPlanes[4].normal.set(0, 0, -1);
  sightPlanes[4].constant = PORTAL.z + 0.3;
  sightBox.set(new THREE.Vector3(wx(WEST.x0), WEST.y0, WEST.z0), new THREE.Vector3(wx(WEST.x1), WEST.y1, WEST.z1));
  return { sealed: false, noWest: outside(sightBox, cam) || outside(sightBox, sightPlanes) };
}

/** The diner's collision (world): its walls, ceiling and floor, the glass, the counter, the booths, the stools. */
export function dinerBoxes(): Aabb[] {
  const b = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): Aabb => ({ minX: wx(x0), maxX: wx(x1), minZ: z0, maxZ: z1, minY: y0, maxY: y1 });
  const out: Aabb[] = [
    b(55, 66, 6, DINER.z1, 0, F),
    b(55, 66, 6, 14.6, C, C + 0.1),
    b(55, DINER.x0, 6, 14.6, 0, C),
    b(DINER.x1, 66, 6, 14.6, 0, C),
    b(55, 66, DINER.z1, 14.6, 0, C),
    // The front: its piers, the glazing on its bulkheads, the band over it; the entry's glazed sides, its door's frame.
    b(55, VEST.x0, 6, 6.36, 0, C),
    b(65, 66, 6, 6.36, 0, C),
    b(VEST.x1, 65, 6, 6.42, 0, C),
    b(VEST.x0, VEST.x1, 6, 6.36, HEAD, C),
    b(VEST.x0 - 0.06, VEST.x0 + 0.04, 6, VEST.z1 + 0.04, 0, C),
    b(VEST.x1 - 0.04, VEST.x1 + 0.06, 6, VEST.z1 + 0.04, 0, C),
    b(VEST.x0, HINGE - LEAF - 0.01, VEST.z1 - 0.04, VEST.z1 + 0.04, 0, C),
    b(HINGE, VEST.x1, VEST.z1 - 0.04, VEST.z1 + 0.04, 0, C),
    b(VEST.x0, VEST.x1, VEST.z1 - 0.04, VEST.z1 + 0.04, F + DOOR_H + 0.05, C),
    // The counter and the bakery case close the floor behind them.
    b(COUNTER.x0, COUNTER.x1, COUNTER.z0 - 0.05, COUNTER.z1, 0, COUNTER.h),
    b(DINER.x0, CASE.x1 + 0.06, CASE.z0, CASE.z1, 0, CASE.h),
    // The jukebox, the coat rack.
    b(DINER.x0, DINER.x0 + 0.62, 8.42, 9.38, 0, 1.6),
    b(55.45, 55.95, 6.62, 7.12, 0, 1.9),
  ];
  for (const x of BOOTHS) out.push(b(x - 0.98, x + 0.98, 6.42, BOOTH_Z + 0.63, 0, F + 1.1));
  for (const x of STOOLS) out.push(b(x - 0.19, x + 0.19, STOOL_Z - 0.19, STOOL_Z + 0.19, 0, F + 0.78));
  return out;
}

// ---------------------------------------------------------------- what the street builds for it

const cardsOf = new WeakMap<WKit, THREE.Group>();

/** The fake room behind the diner's glass (the shopfront puts its cards here): shown only while the real one is not. */
export function dinerCards(w: WKit): THREE.Group {
  let g = cardsOf.get(w);
  if (!g) {
    g = new THREE.Group();
    g.name = 'whitlock-diner-cards';
    cardsOf.set(w, g);
  }
  return g;
}

// ---------------------------------------------------------------- the models (one atlas for them all)

/**
 * The models (models/hy/<dir>/prop_<name>.glb) and the triangles each has: Hunyuan's 12k cut down for here, the
 * furniture, the pie and the loaves by Blender's decimate (collapse), the rest by gltf-transform simplify (decimate
 * facets their icing and crusts).
 */
const MODELS = {
  stool: { dir: 'whitlock', name: 'dn_stool', tris: 899 },
  booth: { dir: 'whitlock', name: 'dn_booth', tris: 1500 },
  table: { dir: 'whitlock', name: 'dn_table', tris: 800 },
  basket: { dir: 'whitlock', name: 'bk_basket', tris: 1871 },
  cake: { dir: 'whitlock', name: 'bk_cake', tris: 2445 },
  pie: { dir: 'whitlock', name: 'bk_pie', tris: 1100 },
  pastries: { dir: 'whitlock', name: 'bk_pastries', tris: 2546 },
  loaves: { dir: 'whitlock', name: 'bk_loaves', tris: 1300 },
  jukebox: { dir: 'whitlock', name: 'dn_jukebox', tris: 1799 },
  register: { dir: 'whitlock', name: 'dn_register', tris: 1400 },
  coatrack: { dir: 'whitlock', name: 'dn_coatrack', tris: 1200 },
} as const;
type ModelKey = keyof typeof MODELS;
interface Placed {
  model: ModelKey;
  x: number;
  y: number;
  z: number;
  ry: number;
  /** Its size (the bakery's window shows its baking a touch over life, as a window dresser would). */
  s?: number;
}

const PI = Math.PI;

/** The diner's models: where each copy goes (local x). */
function dinerModels(): Placed[] {
  const out: Placed[] = [];
  const put = (model: ModelKey, x: number, y: number, z: number, ry = 0): void => void out.push({ model, x, y, z, ry });
  for (const x of STOOLS) put('stool', x, F, STOOL_Z, 0);
  for (const x of BOOTHS) {
    put('booth', x - 0.67, F, BOOTH_Z, PI / 2);
    put('booth', x + 0.67, F, BOOTH_Z, -PI / 2);
    put('table', x, F, BOOTH_Z - 0.02, PI / 2);
  }
  // The bakery case: the crullers and a cherry pie on its floor, another pie on the glass shelf over them.
  put('pastries', 55.85, F + 0.86, 10.9, 0);
  put('pie', 56.55, F + 0.86, 10.9, 0.6);
  put('pie', 55.75, F + 1.1, 10.98, 1.9);
  // The bread shelves behind it, a cake on the back counter, the register and the pie under its dome on the counter,
  // the jukebox, the coat rack in the corner by the door.
  put('basket', 56.0, F + 1.32, 14.19, PI);
  put('loaves', 56.3, F + 1.72, 14.23, PI);
  put('cake', 59.9, F + BACK.h, 14.08, 0.4);
  put('register', 57.55, COUNTER.h + F, 10.95, 0.25);
  put('pie', 58.75, COUNTER.h + F + 0.13, 10.92, 0);
  put('jukebox', DINER.x0 + 0.31, F, 8.9, PI / 2);
  put('coatrack', 55.7, F, 6.87, 0);
  return out;
}

/** The bakery's window (local x): cakes on their stands, pies, the crullers, the bread, on two tiers of cloth. */
function bakeryModels(): Placed[] {
  const out: Placed[] = [];
  const put = (model: ModelKey, x: number, y: number, z: number, ry = 0): void => void out.push({ model, x, y, z, ry, s: 1.2 });
  const lo = F + 0.62;
  const hi = F + 0.92;
  put('cake', 2.6, hi, 6.82, 0.4);
  put('cake', 6.4, hi, 6.82, -0.3);
  put('basket', 4.5, hi, 6.85, PI);
  put('pie', 2.3, lo, 6.5, 0);
  put('pie', 3.15, lo, 6.52, 1.1);
  put('pastries', 4.5, lo, 6.52, PI);
  put('pie', 5.85, lo, 6.5, 2.0);
  put('pie', 6.75, lo, 6.52, 0.7);
  put('loaves', 7.45, lo, 6.55, PI - 0.15);
  // More on the high tier between the cakes and the bread basket.
  put('loaves', 3.55, hi, 6.85, 0.2);
  put('pastries', 5.45, hi, 6.85, 0);
  put('loaves', 7.6, hi, 6.85, PI + 0.3);
  return out;
}

/** Triangles the models add (they load in the game only), for the budget. */
export function modelTris(which: 'diner' | 'bakery'): number {
  return (which === 'diner' ? dinerModels() : bakeryModels()).reduce((n, p) => n + MODELS[p.model].tris, 0);
}

/**
 * Loads the models and bakes each list into one mesh on one shared atlas (each model's texture shrunk to a tile of
 * it): every model of the diner, and of the bakery's window, one draw each.
 */
/** Plain pieces baked in with the models (the bakery's cloth and stands, world-placed): a flat tile of the atlas each. */
type Swatch = 'cloth' | 'silver';
const SWATCHES: Record<Swatch, [string, string]> = { cloth: ['#cfc5b3', '#6e6252'], silver: ['#c8ccd2', '#5e646a'] };
interface Extra {
  geo: THREE.BufferGeometry;
  swatch: Swatch;
}

async function bakeModels(w: WKit, lists: { list: Placed[]; extra?: Extra[]; into: THREE.Object3D; name: string }[], mat: THREE.MeshStandardMaterial): Promise<void> {
  const keys = [...new Set(lists.flatMap((l) => l.list.map((p) => p.model)))];
  const loaded = await Promise.all(keys.map((k) => loadProp(MODELS[k].dir, MODELS[k].name).then((s) => [k, s] as const).catch(() => null)));
  const ok = loaded.filter((x): x is readonly [ModelKey, THREE.Object3D] => !!x);
  const T = 384;
  const PAD = 6;
  const swatches = Object.keys(SWATCHES) as Swatch[];
  const cols = Math.ceil(Math.sqrt(ok.length + swatches.length));
  const A = cols * T;
  const cg = canvas(A, A);
  if (!cg) return;
  const [cv, ctx] = cg;
  const geos = new Map<ModelKey, THREE.BufferGeometry>();
  ok.forEach(([k, scene], i) => {
    const cx = (i % cols) * T;
    const cy = Math.floor(i / cols) * T;
    scene.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    const found: { img: CanvasImageSource | null } = { img: null };
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = new THREE.BufferGeometry();
      const src = m.geometry;
      g.setAttribute('position', src.getAttribute('position').clone());
      g.setAttribute('normal', src.getAttribute('normal').clone());
      g.setAttribute('uv', src.getAttribute('uv').clone());
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      parts.push(g.index ? g.toNonIndexed() : g);
      const map = (m.material as THREE.MeshStandardMaterial).map;
      if (map?.image && !found.img) found.img = map.image as CanvasImageSource;
      src.dispose();
    });
    const img = found.img;
    if (img) {
      // The tile's border is the picture stretched (so the mips don't bleed the next one in), the picture inside it.
      ctx.drawImage(img, cx, cy, T, T);
      ctx.drawImage(img, cx + PAD, cy + PAD, T - 2 * PAD, T - 2 * PAD);
      (img as Partial<ImageBitmap>).close?.();
    }
    const one = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    if (!one) return;
    const uv = one.getAttribute('uv') as THREE.BufferAttribute;
    const s = (T - 2 * PAD) / A;
    for (let j = 0; j < uv.count; j++) {
      const u = Math.min(1, Math.max(0, uv.getX(j)));
      const v = Math.min(1, Math.max(0, uv.getY(j)));
      uv.setXY(j, (cx + PAD) / A + u * s, (cy + PAD) / A + v * s);
    }
    geos.set(k, one);
  });
  // The swatches: a soft gradient each, top to bottom (the light on cloth and silver), after the models' tiles.
  const swatchUv = new Map<Swatch, [number, number]>();
  swatches.forEach((sw, j) => {
    const i = ok.length + j;
    const cx = (i % cols) * T;
    const cy = Math.floor(i / cols) * T;
    const grad = ctx.createLinearGradient(0, cy, 0, cy + T);
    grad.addColorStop(0, SWATCHES[sw][0]);
    grad.addColorStop(1, SWATCHES[sw][1]);
    ctx.fillStyle = grad;
    ctx.fillRect(cx, cy, T, T);
    swatchUv.set(sw, [(cx + T / 2) / A, (cy + T / 2) / A]);
  });
  const map = w.bag.track(new THREE.CanvasTexture(cv));
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  mat.map = map;
  mat.needsUpdate = true;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const { list, extra, into, name } of lists) {
    const parts: THREE.BufferGeometry[] = [];
    for (const p of list) {
      const g = geos.get(p.model);
      if (!g) continue;
      const k = p.s ?? 1;
      parts.push(g.clone().applyMatrix4(m4.compose(new THREE.Vector3(wx(p.x), p.y, p.z), q.setFromAxisAngle(up, p.ry), new THREE.Vector3(k, k, k))));
    }
    for (const { geo, swatch } of extra ?? []) {
      // Its height down the swatch's gradient (a cloth lighter on top than in its folds).
      const flat = geo.index ? geo.toNonIndexed() : geo;
      const one = new THREE.BufferGeometry();
      one.setAttribute('position', flat.getAttribute('position'));
      one.setAttribute('normal', flat.getAttribute('normal'));
      const pos = flat.getAttribute('position');
      const [u, v] = swatchUv.get(swatch) as [number, number];
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const ny = flat.getAttribute('normal').getY(i);
        uv[i * 2] = u;
        uv[i * 2 + 1] = v + (Math.max(-0.45, Math.min(0.45, 0.1 - 0.5 * ny)) * T) / A;
      }
      one.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      parts.push(one);
    }
    const merged = parts.length ? mergeGeometries(parts) : null;
    for (const p of parts) p.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(w.bag.track(merged), mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.userData['noBatch'] = true;
    into.add(mesh);
  }
  for (const g of geos.values()) g.dispose();
}

// ---------------------------------------------------------------- materials and textures

/** Its own light, baked into a material (a fraction of its colour, as if lit by the room's strip of bulbs). */
function selfLit<T extends THREE.MeshStandardMaterial>(m: T, k: number): T {
  m.onBeforeCompile = (s) => {
    s.uniforms['uSelf'] = { value: k };
    s.fragmentShader = `uniform float uSelf;\n${s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uSelf;')}`;
  };
  m.customProgramCacheKey = () => 'diner-self';
  return m;
}

/**
 * The room's surfaces, one material (and one draw) for them all: the floor's checker, the wall tile, the pressed tin,
 * the menu boards, each a cell of one atlas, repeated inside its cell by the shader (each piece's cell, and its own
 * light, in its vertices: aCell, aSelf).
 */
type Cell = 'floor' | 'tile' | 'tin' | 'menu';
const ATLAS = { w: 1024, h: 1536, gutter: 8 } as const;
/** Each cell's place in the atlas (px, from its top left), its size, whether it repeats, its own light. */
const CELLS: Record<Cell, { x: number; y: number; w: number; h: number; self: number }> = {
  floor: { x: 0, y: 0, w: 512, h: 512, self: 0.2 },
  tile: { x: 512, y: 0, w: 512, h: 512, self: 0.26 },
  tin: { x: 0, y: 512, w: 512, h: 512, self: 0.26 },
  menu: { x: 0, y: 1024, w: 1024, h: 512, self: 0.45 },
};

/** A piece's geometry put on its cell of the surfaces' atlas. */
function cell(which: Cell, geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = CELLS[which];
  const g = ATLAS.gutter;
  // The cell inside its gutter, in uv (the canvas is flipped: v runs up from its bottom).
  const ox = (c.x + g) / ATLAS.w;
  const sx = (c.w - 2 * g) / ATLAS.w;
  const sy = (c.h - 2 * g) / ATLAS.h;
  const oy = 1 - (c.y + c.h - g) / ATLAS.h;
  const n = geo.getAttribute('position').count;
  const cells = new Float32Array(n * 4);
  const self = new Float32Array(n).fill(c.self);
  for (let i = 0; i < n; i++) cells.set([ox, oy, sx, sy], i * 4);
  geo.setAttribute('aCell', new THREE.BufferAttribute(cells, 4));
  geo.setAttribute('aSelf', new THREE.BufferAttribute(self, 1));
  if (which === 'menu') {
    // Not repeated: kept off the cell's edges (fract(1) is 0).
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.001 + uv.getX(i) * 0.998, 0.001 + uv.getY(i) * 0.998);
  }
  return geo;
}

function surfacesMaterial(w: WKit): THREE.MeshStandardMaterial {
  const cg = canvas(ATLAS.w, ATLAS.h);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.1, envMap: w.k.envMap, envMapIntensity: 0.6 });
  if (cg) {
    const [cv, ctx] = cg;
    const painted: [Cell, HTMLCanvasElement | OffscreenCanvas | null][] = [
      ['floor', checkerCanvas()],
      ['tile', tileCanvas()],
      ['tin', tinCanvas()],
      ['menu', menuCanvas()],
    ];
    for (const [which, img] of painted) {
      if (!img) continue;
      const c = CELLS[which];
      const g = ATLAS.gutter;
      const iw = c.w - 2 * g;
      const ih = c.h - 2 * g;
      // The gutter is the picture's own next repeat (so the mips blend across a seam as a repeat would).
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.clip();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) ctx.drawImage(img as CanvasImageSource, c.x + g + i * iw, c.y + g + j * ih, iw, ih);
      ctx.restore();
    }
    const t = w.bag.track(new THREE.CanvasTexture(cv));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    mat.map = t;
  }
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = `attribute vec4 aCell;\nattribute float aSelf;\nvarying vec4 vCell;\nvarying float vSelf;\n${sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCell = aCell;\n\tvSelf = aSelf;')}`;
    sh.fragmentShader = `varying vec4 vCell;\nvarying float vSelf;\n${sh.fragmentShader
      .replace(
        '#include <map_fragment>',
        '#ifdef USE_MAP\n\tvec2 cellUv = vCell.xy + fract(vMapUv) * vCell.zw;\n\tdiffuseColor *= textureGrad(map, cellUv, dFdx(vMapUv) * vCell.zw, dFdy(vMapUv) * vCell.zw);\n#endif',
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vSelf;')}`;
  };
  mat.customProgramCacheKey = () => 'diner-surfaces';
  return w.bag.track(mat);
}

/** A canvas painted (null without one: the tests). */
function painted(px: number, py: number, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement | OffscreenCanvas | null {
  const cg = canvas(px, py);
  if (!cg) return null;
  paint(cg[1]);
  return cg[0];
}

/** A seeded random, for the textures' wear (the same every run). */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Black-and-white checker, 30 cm squares (two by two: 0.6 m a repeat), worn along the grout. */
function checkerCanvas(): HTMLCanvasElement | OffscreenCanvas | null {
  return painted(256, 256, (g) => {
    const rnd = seeded(55);
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        const dark = (i + j) % 2 === 1;
        g.fillStyle = dark ? '#1c1a19' : '#e6e0d2';
        g.fillRect(i * 128, j * 128, 128, 128);
        for (let k = 0; k < 160; k++) {
          const v = dark ? 60 + rnd() * 40 : 150 + rnd() * 60;
          g.fillStyle = `rgba(${v},${v * 0.96},${v * 0.9},${0.08 + rnd() * 0.12})`;
          g.fillRect(i * 128 + rnd() * 128, j * 128 + rnd() * 128, 1 + rnd() * 3, 1 + rnd() * 3);
        }
      }
    g.strokeStyle = 'rgba(90,82,70,0.8)';
    g.lineWidth = 2;
    for (const p of [0, 128, 256]) {
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, 256);
      g.moveTo(0, p);
      g.lineTo(256, p);
      g.stroke();
    }
  });
}

/** Subway tile, 15 × 7.5 cm (a repeat 30 cm square): white glaze in grey grout, each tile a touch its own. */
function tileCanvas(): HTMLCanvasElement | OffscreenCanvas | null {
  return painted(256, 256, (g) => {
    const rnd = seeded(77);
    g.fillStyle = '#9a9488';
    g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 4; r++) {
      const off = r % 2 ? 64 : 0;
      for (let c = -1; c < 2; c++) {
        const x = c * 128 + off;
        const v = 232 + rnd() * 18;
        const grad = g.createLinearGradient(0, r * 64, 0, r * 64 + 64);
        grad.addColorStop(0, `rgb(${v},${v},${v - 6})`);
        grad.addColorStop(1, `rgb(${v - 22},${v - 22},${v - 28})`);
        g.fillStyle = grad;
        g.fillRect(x + 3, r * 64 + 3, 122, 58);
      }
    }
  });
}

/** Pressed tin, a 60 cm panel: a raised border, a sunk field, a rosette (lit from one side, as tin catches it). */
function tinCanvas(): HTMLCanvasElement | OffscreenCanvas | null {
  return painted(256, 256, (g) => {
    g.fillStyle = '#c8c2b4';
    g.fillRect(0, 0, 256, 256);
    const bevel = (x: number, y: number, s: number, d: number, up: boolean): void => {
      g.fillStyle = up ? '#ece6d8' : '#8e887c';
      g.fillRect(x, y, s, d);
      g.fillRect(x, y, d, s);
      g.fillStyle = up ? '#8e887c' : '#ece6d8';
      g.fillRect(x, y + s - d, s, d);
      g.fillRect(x + s - d, y, d, s);
    };
    bevel(6, 6, 244, 8, true);
    bevel(30, 30, 196, 6, false);
    for (let r = 60; r > 8; r -= 12) {
      g.beginPath();
      g.arc(128, 128, r, 0, PI * 2);
      g.strokeStyle = r % 24 ? '#eee8da' : '#8e887c';
      g.lineWidth = 4;
      g.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2;
      g.beginPath();
      g.ellipse(128 + Math.cos(a) * 80, 128 + Math.sin(a) * 80, 14, 6, a, 0, PI * 2);
      g.fillStyle = '#e4dece';
      g.fill();
    }
  });
}

/** The menu boards (black felt, white letters pushed into the grooves): the left board's half, the right board's. */
function menuCanvas(): HTMLCanvasElement | OffscreenCanvas | null {
  return painted(
    1024,
    512,
    (g) => {
      for (const [y0, title, lines] of [
        [0, 'LINDEN DINER', ['HAM & EGGS ........ .45', 'HOTCAKES ........... .30', 'FRANKS & BEANS ... .35', 'MEAT LOAF .......... .55', 'COFFEE ................ .05']],
        [256, 'FROM OUR OVEN', ['KAISER ROLLS', 'RYE · PUMPERNICKEL', 'CRULLERS · DANISH', 'PIE BY THE SLICE ..... .15', 'BAKED TONIGHT']],
      ] as const) {
        g.fillStyle = '#141210';
        g.fillRect(0, y0, 1024, 256);
        g.fillStyle = '#1c1a17';
        for (let y = y0 + 4; y < y0 + 256; y += 8) g.fillRect(0, y, 1024, 3);
        g.fillStyle = '#ece6da';
        g.textAlign = 'center';
        g.font = 'bold 44px "Arial Narrow", Arial, sans-serif';
        g.fillText(title, 512, y0 + 52);
        g.font = 'bold 30px "Courier New", monospace';
        lines.forEach((l, i) => g.fillText(l, 512, y0 + 96 + i * 34));
        g.strokeStyle = '#8a7a5a';
        g.lineWidth = 10;
        g.strokeRect(5, y0 + 5, 1014, 246);
      }
    },
  );
}

// ---------------------------------------------------------------- geometry

/** A rounded rectangle from (x0, y0) to (x1, y1), `r` at its corners. */
function rrectAt(x0: number, y0: number, x1: number, y1: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0);
  s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r);
  s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r);
  s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

/** A rounded rectangle, centred. */
const rrect = (wd: number, ht: number, r: number): THREE.Shape => rrectAt(-wd / 2, -ht / 2, wd / 2, ht / 2, r);

/** A slab `wd` × `dp` (x, z) and `ht` tall (y 0..ht), its corners rounded by r and every edge eased by b. */
function slabGeo(wd: number, dp: number, ht: number, r: number, b: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(rrect(wd - 2 * b, dp - 2 * b, r), { depth: Math.max(0.001, ht - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 2 });
  return g.rotateX(-PI / 2).translate(0, b, 0);
}

/** A cross-section (its points (z, y), in order round it) run along x from 0 to `len`. */
function runGeo(pts: readonly (readonly [number, number])[], len: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: 3 }).rotateY(PI / 2);
}

/** A half-round moulding (radius r) along x, its flat side at z 0. */
function beadGeo(r: number, len: number): THREE.BufferGeometry {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 4; i++) {
    const a = -PI / 2 + (i / 4) * PI;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return runGeo(pts, len);
}

/** A turned piece: its profile (radius, height) from the bottom up, `seg` round. */
function latheGeo(profile: readonly (readonly [number, number])[], seg: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
  );
}

/** A flat panel `wd` × `ht` facing +z, UVs in metres over `tile`. */
function panelGeo(wd: number, ht: number, tile: number, u0 = 0, v0 = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(wd, ht);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (u0 + uv.getX(i) * wd) / tile, (v0 + uv.getY(i) * ht) / tile);
  return g;
}

// ---------------------------------------------------------------- building

export interface Diner {
  /** The whole of it (kept: its parts are baked inside it). */
  group: THREE.Group;
  /** Whether the room is being drawn (its people show with it). */
  readonly open: boolean;
  /** Where he is (world), for the door to swing for him. */
  visitor(x: number, z: number): void;
  /** True the frame the door starts to open (its bell). */
  readonly opened: boolean;
  /** The camera's place (local x), or null: the whole of it. */
  update(dt: number, lx: number | null, y?: number, z?: number): void;
  /** In when the models have loaded (the room is there without them). */
  ready: Promise<void>;
}

/** A colour from a hex, for the vertex tints. */
const RED = 0x8c1c18;
const CREAM = 0xd8c6a2;
const CHROME = 0xdfe3e8;
const STEEL = 0xa8acb0;
const BLACK = 0x161412;
const FORMICA = 0xcfc6b6;
const WOOD = 0x6a4428;

export function buildDiner(w: WKit): Diner {
  const bag = w.bag;
  const env = w.k.envMap;
  const std = (p: THREE.MeshStandardMaterialParameters, self: number): THREE.MeshStandardMaterial => bag.track(selfLit(new THREE.MeshStandardMaterial({ envMap: env, ...p }), self));
  const mats = {
    paint: std({ vertexColors: true, roughness: 0.5, envMapIntensity: 0.35 }, 0.26),
    chrome: std({ vertexColors: true, metalness: 0.92, roughness: 0.2, envMapIntensity: 1.5 }, 0.12),
    surf: surfacesMaterial(w),
    models: std({ roughness: 0.62, envMapIntensity: 0.25 }, 0.3),
    glass: bag.track(new THREE.MeshStandardMaterial({ color: 0x8a9aa0, transparent: true, opacity: 0.14, roughness: 0.04, metalness: 0.1, envMap: env, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide })),
    glow: w.m.glow,
  };
  const group = new THREE.Group();
  group.name = 'whitlock-diner';
  /** The room: drawn only near it. */
  const inner = new THREE.Group();
  inner.name = 'whitlock-diner-room';
  /** What shows from anywhere: the glass, the door. */
  const front = new THREE.Group();
  front.name = 'whitlock-diner-front';
  const cards = dinerCards(w);
  group.add(inner, front, cards);
  w.keep.push(group);

  const put = (parent: THREE.Object3D, mat: THREE.Material, geo: THREE.BufferGeometry, colour: number, x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1): THREE.Mesh => {
    // A colour under 0: the geometry has its own (a glow's, lifted past white).
    const m = new THREE.Mesh(colour < 0 ? geo : tint(geo, colour), mat);
    m.position.set(wx(x), y, z);
    m.rotation.y = ry;
    m.scale.set(sx, sy, sz);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const P = (mat: THREE.Material, geo: THREE.BufferGeometry, colour: number, x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1): THREE.Mesh => put(inner, mat, geo, colour, x, y, z, ry, sx, sy, sz);

  shell(P, mats);
  counter(P, mats);
  bakeryCase(P, mats, front);
  backBar(P, mats);
  kitchen(P, mats);
  booths(P, mats);
  odds(P, mats);
  const fans = ceilingFans(w, mats.paint, inner);
  const pools = lightPools(w, inner);
  glazing(front, mats.glass, put, mats);
  const door = doorLeaf(front, mats);
  // A fake room behind the door's glass too (for the street, while the room is not drawn).
  w.fakeRoom(cards, wx(56.95), F + 1.25, VEST.z1 + 0.06, 1.4, 2.3, { room: 'diner', bright: 1.0 }, PI, cards);

  /** The bakery's window two doors down: its glass and (once loaded) its baking and cloth, one draw each, near it. */
  const display = new THREE.Group();
  display.name = 'whitlock-bakery-window';
  group.add(display);
  const bakeryExtra = bakery(w, mats, display);
  // Bake: the room one mesh per material; the front's fixed parts (and the bakery's window), its door each one.
  bake(bag, inner, new Set<THREE.Object3D>([fans, pools]));
  bake(bag, front, new Set<THREE.Object3D>([door]));
  bake(bag, door, new Set());
  applyInteriors(cards, bag);

  const ready =
    typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)
      ? Promise.resolve()
      : bakeModels(
          w,
          [
            { list: dinerModels(), into: inner, name: 'diner-models' },
            { list: bakeryModels(), extra: bakeryExtra, into: display, name: 'bakery-models' },
          ],
          mats.models,
        ).catch(() => console.warn('The diner\'s furniture did not load.'));

  // ---------------------------------------------------------------- per frame
  let open = false;
  let swing = 0;
  let want = 0;
  let opened = false;
  let spin = 0;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const show = (on: boolean): void => {
    open = on;
    inner.visible = on;
    cards.visible = !on;
  };
  show(true);
  return {
    group,
    get open() {
      return open;
    },
    get opened() {
      return opened;
    },
    visitor(x: number, z: number): void {
      const d = Math.hypot(x - wx(DINER_SPOTS.door.x), z - DINER_SPOTS.door.z);
      want = d < 1.5 ? 1 : 0;
    },
    update(dt: number, lx: number | null, y = 0, z = 0): void {
      show(lx === null || dinerInView(lx, y, z));
      // The bakery's display from the avenue's west half (from above or behind the rows its window card is enough).
      display.visible = lx === null || (y < 9 && z > -8 && z < 16 && lx < 50);
      opened = want > 0.5 && swing < 0.02;
      swing += Math.sign(want - swing) * Math.min(Math.abs(want - swing), dt * (want > swing ? 3.2 : 1.6));
      door.rotation.y = swing * 1.35;
      if (!open) return;
      spin = (spin + dt * 2.6) % (PI * 2);
      for (let i = 0; i < FANS.length; i++) {
        at.set(wx(FANS[i]), C - 0.42, 8.6);
        fans.setMatrixAt(i, m4.compose(at, q.setFromAxisAngle(up, spin + i * 0.7), one));
      }
      fans.instanceMatrix.needsUpdate = true;
    },
    ready: ready.then(() => undefined),
  };
}

type Put = (mat: THREE.Material, geo: THREE.BufferGeometry, colour: number, x: number, y: number, z: number, ry?: number, sx?: number, sy?: number, sz?: number) => THREE.Mesh;
type Mats = Record<'paint' | 'chrome' | 'surf' | 'models' | 'glass', THREE.MeshStandardMaterial> & { glow: THREE.Material };

/** One mesh per material of what is under `root` (not in `keep`): the self-lit materials are the batcher's to skip. */
function bake(bag: WKit['bag'], root: THREE.Object3D, keep: ReadonlySet<THREE.Object3D>): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const byMat = new Map<THREE.Material, { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]>();
  const walk = (o: THREE.Object3D): void => {
    for (const c of [...o.children]) {
      if (keep.has(c)) continue;
      const m = c as THREE.Mesh;
      if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh && !m.userData['interior']) {
        const mat = m.material as THREE.Material;
        if (!m.geometry.getAttribute('color')) tint(m.geometry, 0xffffff);
        const list = byMat.get(mat) ?? [];
        list.push({ mesh: m, matrix: toRoot.clone().multiply(m.matrixWorld) });
        byMat.set(mat, list);
      }
      walk(c);
    }
  };
  walk(root);
  for (const [mat, parts] of byMat) {
    const geo = bakeMerged(parts);
    if (!geo) continue;
    bag.track(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'diner-batch';
    mesh.receiveShadow = true;
    // The shell keeps the moon off the floor (its walls and ceiling cast): a material that has any of them casts.
    mesh.castShadow = parts.some((p) => p.mesh.castShadow);
    mesh.userData['noBatch'] = true;
    root.add(mesh);
    for (const p of parts) {
      p.mesh.removeFromParent();
      p.mesh.geometry.dispose();
    }
  }
}

// ---------------------------------------------------------------- the shell

/** Walls (tile to the dado, a red band, cream plaster over), the pressed-tin ceiling and its cove, the checker floor. */
function shell(P: Put, m: Mats): void {
  const { x0, x1, z0, z1 } = DINER;
  // The floor (round the entry: the shopfront's mosaic is in it).
  P(m.surf, cell('floor', panelGeo(x1 - x0, z1 - (VEST.z1 + 0.01), 0.6, x0, 0).rotateX(-PI / 2)), 0xffffff, (x0 + x1) / 2, F, (VEST.z1 + 0.01 + z1) / 2);
  P(m.surf, cell('floor', panelGeo(x1 - VEST.x1, VEST.z1 + 0.01 - z0, 0.6, VEST.x1, 0).rotateX(-PI / 2)), 0xffffff, (VEST.x1 + x1) / 2, F, (z0 + VEST.z1 + 0.01) / 2);
  P(m.surf, cell('floor', panelGeo(VEST.x0 - x0, VEST.z1 + 0.01 - z0, 0.6, x0, 0).rotateX(-PI / 2)), 0xffffff, (x0 + VEST.x0) / 2, F, (z0 + VEST.z1 + 0.01) / 2);
  // The ceiling.
  const ceil = P(m.surf, cell('tin', panelGeo(x1 - x0, z1 - z0, 0.6).rotateX(PI / 2)), 0xf2ecdc, (x0 + x1) / 2, C, (z0 + z1) / 2);
  ceil.castShadow = true;
  // The walls. Each from a start (local x, z), facing `t` (a panel turned t faces (sin t, cos t), its u running along
  // (cos t, −sin t)), `len` long; its openings (u0, u1, y0, y1) cut out of every band they cross.
  const wall = (sx: number, sz: number, t: number, len: number, gaps: readonly (readonly [number, number, number, number])[]): void => {
    const pt = (u: number): [number, number] => [sx + Math.cos(t) * u, sz - Math.sin(t) * u];
    const minus = (spans: [number, number][], g0: number, g1: number): [number, number][] =>
      spans.flatMap(([a, b]): [number, number][] => (g1 <= a || g0 >= b ? [[a, b]] : [...(g0 > a ? [[a, g0] as [number, number]] : []), ...(g1 < b ? [[g1, b] as [number, number]] : [])]));
    const bands: [THREE.MeshStandardMaterial, number, number, number, number][] = [
      [m.surf, BLACK, F, F + 0.14, 0.3],
      [m.surf, 0xf4efe4, F + 0.14, 1.2, 0.3],
      [m.surf, RED, 1.2, 1.38, 0.3],
      [m.paint, CREAM, 1.38, C, 1],
    ];
    const piece = (mat: THREE.Material, colour: number, a: number, b: number, y0: number, y1: number, tile: number): void => {
      if (b - a < 0.005 || y1 - y0 < 0.005) return;
      const [cx, cz] = pt((a + b) / 2);
      const geo = panelGeo(b - a, y1 - y0, tile, a, y0);
      P(mat, mat === m.surf ? cell('tile', geo) : geo, colour, cx, (y0 + y1) / 2, cz, t).castShadow = true;
    };
    for (const [mat, colour, y0, y1, tile] of bands) {
      let spans: [number, number][] = [[0, len]];
      const cut = gaps.filter(([, , gy0, gy1]) => gy1 > y0 && gy0 < y1);
      for (const [g0, g1] of cut) spans = minus(spans, g0, g1);
      for (const [a, b] of spans) piece(mat, colour, a, b, y0, y1, tile);
      // Over and under an opening, where the band runs past it.
      for (const [g0, g1, gy0, gy1] of cut) {
        piece(mat, colour, g0, g1, y0, Math.max(y0, gy0), tile);
        piece(mat, colour, g0, g1, Math.min(y1, gy1), y1, tile);
      }
    }
    // Chrome beads over the dado and the band (broken by the openings), the cove under the ceiling.
    for (const y of [1.2, 1.38]) {
      let spans: [number, number][] = [[0, len]];
      for (const [g0, g1, gy0, gy1] of gaps) if (gy0 < y && gy1 > y) spans = minus(spans, g0, g1);
      for (const [a, b] of spans) {
        const [bx, bz] = pt(a);
        P(m.chrome, beadGeo(0.012, b - a), CHROME, bx, y, bz, t);
      }
    }
    const [cx, cz] = pt(0);
    P(m.paint, runGeo(COVE, len), 0xf0e8d4, cx, C, cz, t);
  };
  // The back wall from the east end, the west wall from the back, the east from the front, the front's inside.
  wall(x1, z1, PI, x1 - x0, [[x1 - PASS.x1, x1 - PASS.x0, PASS.y0, PASS.y1]]);
  wall(x0, z1, PI / 2, z1 - z0, []);
  wall(x1, z0, -PI / 2, z1 - z0, []);
  wall(x0, z0, 0, x1 - x0, [[VEST.x0 - x0, 65 - x0, 0, HEAD]]);
  // Over the entry: its soffit's sides and front, plaster.
  P(m.paint, panelGeo(VEST.z1 - z0, C - HEAD, 1), CREAM, VEST.x1 + 0.001, (HEAD + C) / 2, (z0 + VEST.z1) / 2, PI / 2);
  P(m.paint, panelGeo(VEST.z1 - z0, C - HEAD, 1), CREAM, VEST.x0 - 0.001, (HEAD + C) / 2, (z0 + VEST.z1) / 2, -PI / 2);
  P(m.paint, panelGeo(VEST.x1 - VEST.x0, C - HEAD, 1), CREAM, (VEST.x0 + VEST.x1) / 2, (HEAD + C) / 2, VEST.z1 + 0.035, 0);
  // The bulkheads inside the glass: red enamel under a chrome cap, the booths' ends against them.
  const bulk = (x: number, z: number, len: number, ry: number): void => {
    P(m.paint, slabGeo(len, 0.08, SILL - F, 0.01, 0.008), RED, x, F, z, ry);
    P(m.chrome, slabGeo(len + 0.02, 0.11, 0.03, 0.012, 0.01), CHROME, x, SILL - 0.015, z, ry);
    P(m.chrome, slabGeo(len, 0.085, 0.06, 0.005, 0.004), STEEL, x, F, z + (ry === 0 ? 0.003 : 0), ry);
  };
  bulk((VEST.x1 + 65) / 2 + 0.02, 6.38, 65 - VEST.x1 - 0.04, 0);
  bulk(VEST.x1 + 0.06, (z0 + VEST.z1) / 2, VEST.z1 - z0, PI / 2);
  bulk(VEST.x0 - 0.06, (z0 + VEST.z1) / 2, VEST.z1 - z0, PI / 2);
}

/** The cove under the ceiling (z out from the wall, y down from the ceiling). */
const COVE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, -0.11],
  [0.02, -0.1],
  [0.05, -0.075],
  [0.075, -0.05],
  [0.1, -0.02],
  [0.11, 0],
];

// ---------------------------------------------------------------- the counter

/** The counter: red enamel between stainless bands, a kick plate, a Formica top on a chrome nosing; its back shelves. */
function counter(P: Put, m: Mats): void {
  const { x0, x1, z0, z1, h } = COUNTER;
  const len = x1 - x0;
  // Its body, in section (z from its front, y up): the kick recessed, the body, under the top.
  P(
    m.paint,
    runGeo(
      [
        [0.09, 0],
        [z1 - z0 - 0.04, 0],
        [z1 - z0 - 0.04, h - 0.05],
        [0.02, h - 0.05],
        [0.02, 0.14],
        [0.09, 0.14],
      ],
      len,
    ),
    RED,
    x0,
    F,
    z0,
  );
  P(m.chrome, slabGeo(len, 0.012, 0.13, 0.002, 0.002), STEEL, x0 + len / 2, F, z0 + 0.085);
  for (const y of [0.16, 0.5, 0.84]) P(m.chrome, beadGeo(0.016, len), CHROME, x1, F + y, z0 + 0.02, PI);
  // The top and its nosing.
  P(m.paint, slabGeo(len, z1 - z0 + 0.06, 0.05, 0.02, 0.008), FORMICA, x0 + len / 2, F + h - 0.05, (z0 + z1) / 2 - 0.02);
  P(m.chrome, runGeo(NOSING, len), CHROME, x0, F + h - 0.05, z0 - 0.05);
  // Its west end, a chrome cap.
  P(m.chrome, slabGeo(0.03, z1 - z0, h - 0.06, 0.01, 0.006), CHROME, x0 - 0.01, F, (z0 + z1) / 2, 0);
  // On top: napkin dispensers, sugar pourers, salt and pepper, a bottle of ketchup, by every other stool.
  STOOLS.forEach((x, i) => {
    if (i % 2) return;
    caddy(P, m, x + 0.45, F + h, z0 + 0.22);
  });
  // A cup and saucer for the old man; one left by the register.
  P(m.paint, latheGeo(SAUCER, 8), 0xf0ece0, STOOLS[4], F + h, z0 + 0.24);
  P(m.paint, latheGeo(CUP, 8), 0xf0ece0, STOOLS[4], F + h + 0.008, z0 + 0.24);
  // The pie under its dome, on a chrome stand.
  P(m.chrome, latheGeo(CAKE_STAND, 12), CHROME, 58.75, F + h, z0 + 0.32);
  P(m.glass, latheGeo(DOME, 12), 0xffffff, 58.75, F + h + 0.13, z0 + 0.32);
}

/** The counter's nosing: a rounded chrome edge round the top's front (z from its front, y from under the top). */
const NOSING: readonly (readonly [number, number])[] = [
  [0.05, -0.012],
  [0.0, -0.012],
  [-0.012, 0.0],
  [-0.012, 0.04],
  [0.0, 0.052],
  [0.05, 0.052],
];
const CUP: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.025, 0.0],
  [0.03, 0.01],
  [0.042, 0.075],
  [0.039, 0.075],
  [0.027, 0.012],
  [0.0, 0.012],
];
const SAUCER: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.045, 0.0],
  [0.075, 0.012],
  [0.072, 0.015],
  [0.0, 0.006],
];
const PLATES: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.08, 0.0],
  [0.11, 0.012],
  [0.11, 0.09],
  [0.0, 0.09],
];
const CAKE_STAND: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.09, 0.0],
  [0.09, 0.012],
  [0.025, 0.03],
  [0.02, 0.1],
  [0.16, 0.115],
  [0.16, 0.13],
  [0.0, 0.13],
];
const DOME: readonly (readonly [number, number])[] = [
  [0.155, 0.0],
  [0.155, 0.08],
  [0.14, 0.16],
  [0.1, 0.21],
  [0.04, 0.23],
  [0.03, 0.26],
  [0.0, 0.265],
];

/** A counter or table's set: the napkin box, the sugar pourer, salt and pepper, the ketchup. */
function caddy(P: Put, m: Mats, x: number, y: number, z: number): void {
  P(m.chrome, slabGeo(0.09, 0.11, 0.13, 0.03, 0.008), CHROME, x, y, z);
  P(m.paint, slabGeo(0.085, 0.004, 0.06, 0.002, 0.001), 0xf4f2ec, x, y + 0.07, z - 0.057);
  P(m.glass, latheGeo(POURER, 8), 0xffffff, x + 0.11, y, z);
  P(m.chrome, latheGeo(POURER_TOP, 8), CHROME, x + 0.11, y + 0.1, z);
  P(m.paint, latheGeo(SHAKER, 6), 0xf6f4ee, x - 0.08, y, z - 0.02);
  P(m.paint, latheGeo(SHAKER, 6), 0x5a5048, x - 0.08, y, z + 0.03);
  P(m.paint, latheGeo(BOTTLE, 8), 0x8a1410, x - 0.15, y, z);
  P(m.paint, latheGeo(BOTTLE_CAP, 6), 0xe8e0d0, x - 0.15, y + 0.185, z);
}

const POURER: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.03, 0.0],
  [0.034, 0.02],
  [0.034, 0.1],
  [0.0, 0.1],
];
const POURER_TOP: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.035, 0.0],
  [0.03, 0.025],
  [0.008, 0.04],
  [0.0, 0.045],
];
const SHAKER: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.016, 0.0],
  [0.019, 0.015],
  [0.016, 0.07],
  [0.012, 0.08],
  [0.0, 0.082],
];
const BOTTLE: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.03, 0.0],
  [0.032, 0.02],
  [0.03, 0.1],
  [0.014, 0.15],
  [0.011, 0.185],
  [0.0, 0.185],
];
const BOTTLE_CAP: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.013, 0.0],
  [0.013, 0.02],
  [0.0, 0.022],
];

/** The bakery case at the counter's end: an enamelled base, curved glass over two shelves, chrome round it all. */
function bakeryCase(P: Put, m: Mats, front: THREE.Object3D): void {
  const { x0, x1, z0, z1, h } = CASE;
  const len = x1 - x0;
  const base = 0.82;
  P(m.paint, runGeo(
    [
      [0.08, 0],
      [z1 - z0, 0],
      [z1 - z0, base],
      [0.0, base],
      [0.0, 0.14],
      [0.08, 0.14],
    ],
    len,
  ), CREAM, x0, F, z0);
  P(m.chrome, slabGeo(len, 0.012, 0.13, 0.002, 0.002), STEEL, x0 + len / 2, F, z0 + 0.085);
  for (const y of [0.16, 0.8]) P(m.chrome, beadGeo(0.016, len), CHROME, x1, F + y, z0, PI);
  P(m.paint, slabGeo(len - 0.04, 0.012, 0.5, 0.004, 0.004), RED, x0 + len / 2, F + 0.24, z0 - 0.002);
  // The case: its floor (white enamel), a glass shelf, its ends (chrome frames), the curved front glass, the top glass.
  P(m.paint, slabGeo(len, z1 - z0 - 0.02, 0.02, 0.005, 0.004), 0xf2efe8, x0 + len / 2, F + base, (z0 + z1) / 2);
  P(m.paint, slabGeo(len - 0.06, z1 - z0 - 0.16, 0.012, 0.004, 0.003), 0xd8e4e0, x0 + len / 2, F + 1.08, (z0 + z1) / 2 + 0.04);
  for (const x of [x0 + 0.015, x1 - 0.015]) P(m.chrome, runGeo(CASE_END, 0.03), CHROME, x - 0.015, F + base, z0);
  P(m.chrome, beadGeo(0.012, len), CHROME, x1, F + h, z1 - 0.3, PI);
  P(m.chrome, slabGeo(len, 0.3, 0.02, 0.005, 0.004), STEEL, x0 + len / 2, F + h - 0.015, z1 - 0.15);
  const curve = runGeo(CASE_GLASS, len - 0.04);
  const glass = new THREE.Mesh(tint(curve, 0xffffff), m.glass);
  glass.position.set(wx(x0 + 0.02), F + base, z0);
  front.add(glass);
  // The back: sliding doors on the staff's side (stainless).
  P(m.chrome, slabGeo(len - 0.04, 0.015, h - base - 0.05, 0.004, 0.003), STEEL, x0 + len / 2, F + base + 0.02, z1 - 0.01);
}

/** The case's end frame and glass (z from its front, y from the base's top): a quarter curve up to the top glass. */
const CASE_END: readonly (readonly [number, number])[] = [
  [0.02, 0],
  [0.8, 0],
  [0.8, 0.54],
  [0.48, 0.54],
  [0.3, 0.5],
  [0.15, 0.4],
  [0.06, 0.25],
  [0.02, 0.08],
];
const CASE_GLASS: readonly (readonly [number, number])[] = [
  [0.03, 0.0],
  [0.03, 0.08],
  [0.07, 0.25],
  [0.16, 0.4],
  [0.31, 0.5],
  [0.49, 0.54],
  [0.49, 0.545],
  [0.31, 0.505],
  [0.155, 0.405],
  [0.065, 0.252],
  [0.025, 0.08],
  [0.025, 0.0],
];

// ---------------------------------------------------------------- the back bar

/** Behind the counter: the back counter with its cupboards, the coffee urns, the griddle under its hood, the menus. */
function backBar(P: Put, m: Mats): void {
  const z = DINER.z1;
  const d = z - BACK.z0;
  const x0 = DINER.x0 + 0.05;
  const x1 = DINER.x1 - 0.05;
  const len = x1 - x0;
  // Cupboards: stainless doors in a red carcass, a steel top.
  P(m.paint, slabGeo(len, d, BACK.h - 0.04, 0.01, 0.006), RED, (x0 + x1) / 2, F, z - d / 2);
  for (let x = x0 + 0.05; x < x1 - 0.5; x += 0.56) P(m.chrome, slabGeo(0.52, 0.02, 0.62, 0.02, 0.006), STEEL, x + 0.26, F + 0.16, BACK.z0 - 0.005);
  P(m.chrome, slabGeo(len + 0.02, d + 0.04, 0.04, 0.01, 0.008), STEEL, (x0 + x1) / 2, F + BACK.h - 0.04, z - d / 2 - 0.02);
  // Two coffee urns, tall and chrome, with their gauges and taps.
  for (const x of [57.25, 57.95]) {
    P(m.chrome, latheGeo(URN, 12), CHROME, x, F + BACK.h, z - 0.32);
    P(m.glass, latheGeo([[0.008, 0], [0.008, 0.32], [0, 0.32]], 6), 0xffffff, x + 0.17, F + BACK.h + 0.12, z - 0.32);
    P(m.paint, latheGeo([[0.007, 0], [0.007, 0.3], [0, 0.3]], 6), 0x2a1408, x + 0.17, F + BACK.h + 0.13, z - 0.32);
    P(m.chrome, slabGeo(0.05, 0.08, 0.04, 0.01, 0.006), CHROME, x, F + BACK.h + 0.12, z - 0.5);
    P(m.paint, slabGeo(0.03, 0.03, 0.05, 0.01, 0.004), BLACK, x, F + BACK.h + 0.16, z - 0.53);
  }
  // A milkshake mixer, stacks of cups and saucers, a pie stand.
  P(m.chrome, latheGeo(MIXER, 8), 0x3a7a6a, 58.6, F + BACK.h, z - 0.3);
  P(m.chrome, latheGeo([[0.04, 0], [0.05, 0.18], [0, 0.18]], 8), CHROME, 58.6, F + BACK.h + 0.03, z - 0.42);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) P(m.paint, latheGeo(CUP, 6), 0xf0ece0, 59.0 + i * 0.1, F + BACK.h + j * 0.07, z - 0.25);
  P(m.paint, latheGeo(PLATES, 8), 0xf0ece0, 59.55, F + BACK.h, z - 0.3);
  // The pass-through: its stainless ledge, a lamp over it, the order wheel.
  P(m.chrome, slabGeo(PASS.x1 - PASS.x0 + 0.1, 0.34, 0.03, 0.01, 0.006), STEEL, (PASS.x0 + PASS.x1) / 2, PASS.y0 - 0.03, z - 0.08);
  P(m.chrome, latheGeo([[0.12, 0], [0.12, 0.02], [0.01, 0.03], [0, 0.03]], 12), CHROME, 61.5, PASS.y1 - 0.02, z - 0.12);
  for (const s of [-1, 1]) P(m.chrome, slabGeo(0.04, 0.06, 0.04, 0.01, 0.005), CHROME, (PASS.x0 + PASS.x1) / 2 + s * (PASS.x1 - PASS.x0) * 0.5, PASS.y0, z - 0.03);
  for (const y of [PASS.y0, PASS.y1]) P(m.chrome, beadGeo(0.02, PASS.x1 - PASS.x0), CHROME, PASS.x1, y, z - 0.002, PI);
  // The griddle and its hood.
  P(m.paint, slabGeo(2.2, 0.56, 0.08, 0.01, 0.006), 0x1a1816, 64.35, F + BACK.h, z - 0.32);
  P(m.chrome, slabGeo(2.24, 0.04, 0.14, 0.01, 0.006), STEEL, 64.35, F + BACK.h + 0.08, z - 0.04);
  for (const x of [63.6, 64.3, 65.0]) P(m.chrome, latheGeo([[0.02, 0], [0.024, 0.02], [0, 0.03]], 6), BLACK, x, F + BACK.h - 0.08, z - d - 0.01);
  P(m.chrome, runGeo(HOOD, 2.4), STEEL, 65.55, 2.05, z, PI);
  // The menu boards over the back counter, in their oak frames; the clock over the pass-through.
  const board = (x: number, w0: number, half: number): void => {
    const g = new THREE.PlaneGeometry(w0, 0.7);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, half * 0.5 + uv.getY(i) * 0.5);
    P(m.surf, cell('menu', g), 0xffffff, x, 2.55, z - 0.025, PI);
    for (const y of [2.18, 2.92]) P(m.paint, runGeo(FRAME, w0 + 0.1), WOOD, x + (w0 + 0.1) / 2, y, z - 0.001, PI);
  };
  board(56.95, 2.6, 1);
  board(59.05, 1.5, 0);
  // The bread shelf behind the bakery case: two oak shelves on brackets.
  for (const y of [1.32, 1.72]) {
    P(m.paint, slabGeo(1.6, 0.32, 0.03, 0.01, 0.005), WOOD, 56.25, F + y - 0.03, z - 0.16);
    for (const x of [55.6, 56.9]) P(m.paint, slabGeo(0.03, 0.26, 0.16, 0.01, 0.004), WOOD, x, F + y - 0.19, z - 0.14);
  }
}

const URN: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.15, 0.0],
  [0.16, 0.03],
  [0.13, 0.06],
  [0.14, 0.1],
  [0.14, 0.5],
  [0.15, 0.52],
  [0.13, 0.56],
  [0.08, 0.6],
  [0.03, 0.62],
  [0.03, 0.65],
  [0.0, 0.66],
];
const MIXER: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.08, 0.0],
  [0.08, 0.03],
  [0.04, 0.05],
  [0.035, 0.4],
  [0.07, 0.42],
  [0.07, 0.52],
  [0.04, 0.55],
  [0.0, 0.56],
];
/** The hood (z out from the wall, y up from its foot): a sloping steel canopy. */
const HOOD: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.0, 0.62],
  [0.2, 0.62],
  [0.66, 0.2],
  [0.66, 0.0],
  [0.62, 0.0],
  [0.62, 0.18],
  [0.2, 0.56],
  [0.04, 0.56],
  [0.04, 0.0],
];
/** A menu board's frame rail (z out from the wall, y): a rounded oak moulding. */
const FRAME: readonly (readonly [number, number])[] = [
  [0.0, -0.04],
  [0.03, -0.04],
  [0.045, -0.02],
  [0.045, 0.02],
  [0.03, 0.04],
  [0.0, 0.04],
];

/** The kitchen through the pass-through: white tile, the range with a stockpot on it, pans on a rail, a bulb. */
function kitchen(P: Put, m: Mats): void {
  const { x0, x1, z1 } = KITCHEN;
  const z0 = DINER.z1;
  P(m.surf, cell('floor', panelGeo(x1 - x0, z1 - z0, 0.6).rotateX(-PI / 2)), 0x8a3a30, (x0 + x1) / 2, F, (z0 + z1) / 2);
  P(m.paint, panelGeo(x1 - x0, z1 - z0, 1).rotateX(PI / 2), 0xd8d0c0, (x0 + x1) / 2, C, (z0 + z1) / 2);
  P(m.surf, cell('tile', panelGeo(x1 - x0, C - F, 0.3)), 0xeeeae0, (x0 + x1) / 2, (F + C) / 2, z1, PI);
  P(m.surf, cell('tile', panelGeo(z1 - z0, C - F, 0.3)), 0xeeeae0, x0, (F + C) / 2, (z0 + z1) / 2, PI / 2);
  P(m.surf, cell('tile', panelGeo(z1 - z0, C - F, 0.3)), 0xeeeae0, x1, (F + C) / 2, (z0 + z1) / 2, -PI / 2);
  // The range, its burners, the stockpot steaming on it (no steam: only a lid), a rail of pans over it.
  P(m.paint, slabGeo(2.2, 0.75, 0.9, 0.03, 0.015), 0x2a2826, 61.5, F, z1 - 0.4);
  for (const x of [60.8, 61.3, 61.8, 62.3]) P(m.chrome, latheGeo([[0.1, 0], [0.1, 0.015], [0.06, 0.02], [0, 0.02]], 8), BLACK, x, F + 0.9, z1 - 0.45);
  P(m.chrome, latheGeo(POT, 12), STEEL, 61.05, F + 0.92, z1 - 0.45);
  P(m.chrome, runGeo([[0, 0], [0.02, 0], [0.02, 0.02], [0, 0.02]], 2.4), STEEL, 62.7, 2.2, z1, PI);
  for (const x of [60.6, 61.2, 61.9, 62.4]) P(m.chrome, latheGeo([[0.0, 0.0], [0.11, 0.0], [0.12, 0.06], [0.11, 0.065], [0.0, 0.01]], 8), STEEL, x, 1.95, z1 - 0.14);
}

const POT: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.17, 0.0],
  [0.18, 0.02],
  [0.18, 0.3],
  [0.19, 0.31],
  [0.15, 0.33],
  [0.03, 0.36],
  [0.03, 0.38],
  [0.0, 0.38],
];

// ---------------------------------------------------------------- the booths, the odds and ends

/** The booths' tables' things: the set by the window, the menu card in its clip, a cup or two. */
function booths(P: Put, m: Mats): void {
  BOOTHS.forEach((x, i) => {
    caddy(P, m, x, F + 0.76, 6.68);
    P(m.chrome, slabGeo(0.06, 0.04, 0.05, 0.01, 0.005), CHROME, x + 0.12, F + 0.76, 6.62);
    P(m.paint, slabGeo(0.16, 0.004, 0.22, 0.002, 0.001), 0xe8dcb8, x + 0.12, F + 0.79, 6.62);
    if (i === 1) {
      // The singer's: her coffee and a saucer of ash.
      P(m.paint, latheGeo(SAUCER, 8), 0xf0ece0, x + 0.18, F + 0.76, BOOTH_Z + 0.1);
      P(m.paint, latheGeo(CUP, 8), 0xf0ece0, x + 0.18, F + 0.768, BOOTH_Z + 0.1);
    }
    if (i === 2) {
      // The corner booth: two cups left, a ring of coffee on the Formica (the photograph's).
      P(m.paint, latheGeo(CUP, 8), 0xf0ece0, x - 0.16, F + 0.76, BOOTH_Z + 0.12);
      P(m.paint, latheGeo(CUP, 8), 0xf0ece0, x + 0.18, F + 0.76, BOOTH_Z - 0.05);
      P(m.paint, latheGeo([[0.04, 0], [0.042, 0], [0.042, 0.001], [0.04, 0.001]], 12), 0x4a2a14, x + 0.02, F + 0.761, BOOTH_Z + 0.3);
    }
  });
}

/** The milk-glass pendants, the clock over the pass-through. */
function odds(P: Put, m: Mats): void {
  // Milk-glass globes on chrome stems: over the counter, over each booth.
  const globes: [number, number][] = [
    [58.5, 10.9],
    [61.1, 10.9],
    [63.7, 10.9],
    ...BOOTHS.map((x): [number, number] => [x, BOOTH_Z]),
  ];
  for (const [x, z] of globes) {
    P(m.chrome, latheGeo([[0.0, 0.0], [0.07, 0.0], [0.05, 0.03], [0.0, 0.04]], 8), CHROME, x, C - 0.04, z);
    P(m.chrome, latheGeo([[0.008, 0], [0.008, 0.55], [0, 0.55]], 6), CHROME, x, C - 0.58, z);
    P(m.chrome, latheGeo([[0.0, 0.0], [0.05, 0.0], [0.06, 0.04], [0.0, 0.05]], 8), CHROME, x, C - 0.62, z);
    // The globe glows (unlit, past white: the bloom takes it).
    P(m.glow, tint(latheGeo(GLOBE, 12), 0xfff0d0, 2.4), -1, x, C - 0.9, z);
  }
  // A clock over the pass-through (a chrome ring, a cream face, black hands).
  P(m.chrome, latheGeo([[0.0, 0.0], [0.2, 0.0], [0.21, 0.02], [0.2, 0.05], [0.0, 0.05]], 12).rotateX(-PI / 2), CHROME, 61.5, 2.55, DINER.z1 - 0.001);
  P(m.paint, new THREE.CircleGeometry(0.18, 20), 0xf4ecd8, 61.5, 2.55, DINER.z1 - 0.055, PI);
  P(m.paint, slabGeo(0.012, 0.004, 0.12, 0.003, 0.001), BLACK, 61.5, 2.55, DINER.z1 - 0.06, PI);
  P(m.paint, slabGeo(0.012, 0.004, 0.09, 0.003, 0.001), BLACK, 61.5, 2.55, DINER.z1 - 0.062, PI).rotation.z = -2.2;
}

const GLOBE: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.06, 0.01],
  [0.11, 0.05],
  [0.135, 0.12],
  [0.13, 0.19],
  [0.1, 0.24],
  [0.06, 0.27],
  [0.05, 0.29],
  [0.0, 0.29],
];

const FANS = [60.0, 63.6];

/** The ceiling fans: their motors baked with the room; the blades (oak, four each) one instanced draw, turning. */
function ceilingFans(w: WKit, mat: THREE.Material, room: THREE.Group): THREE.InstancedMesh {
  const parts: THREE.BufferGeometry[] = [];
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
  for (let i = 0; i < 4; i++) parts.push(tint(flat(slabGeo(0.62, 0.14, 0.012, 0.06, 0.004).translate(0.42, 0, 0).rotateY((i / 4) * PI * 2)), WOOD));
  parts.push(tint(flat(latheGeo([[0.0, -0.04], [0.11, -0.04], [0.12, 0.0], [0.1, 0.05], [0.0, 0.06]], 12)), 0x9a8460));
  const geo = w.bag.track(mergeGeometries(parts.map((p) => {
    const g = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv', 'color']) g.setAttribute(n, p.getAttribute(n));
    return g;
  })) as THREE.BufferGeometry);
  const fans = new THREE.InstancedMesh(geo, mat, FANS.length);
  fans.name = 'diner-fans';
  const m4 = new THREE.Matrix4();
  FANS.forEach((x, i) => fans.setMatrixAt(i, m4.makeTranslation(wx(x), C - 0.42, 8.6)));
  fans.computeBoundingSphere();
  room.add(fans);
  // Their downrods.
  for (const x of FANS) {
    const rod = new THREE.Mesh(tint(latheGeo([[0.012, 0], [0.012, 0.36], [0.05, 0.38], [0, 0.4]], 6), 0x9a8460), mat);
    rod.position.set(wx(x), C - 0.4, 8.6);
    room.add(rod);
  }
  return fans;
}

/** The globes' light on the floor, the counter and the tables: soft additive pools, one draw. */
function lightPools(w: WKit, room: THREE.Group): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const pool = (x: number, y: number, z: number, r: number, k: number): void => {
    parts.push(tint(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-PI / 2).translate(wx(x), y, z), 0xffd8a0, k));
  };
  for (const x of [58.5, 61.1, 63.7]) {
    pool(x, F + COUNTER.h + 0.003, 10.95, 0.9, 0.5);
    pool(x, F + 0.004, 9.4, 1.6, 0.35);
  }
  for (const x of BOOTHS) pool(x, F + 0.765, BOOTH_Z, 0.8, 0.45);
  pool(56.2, F + 0.004, 8.6, 1.6, 0.3);
  const geo = w.bag.track(mergeGeometries(parts) as THREE.BufferGeometry);
  const mesh = new THREE.Mesh(geo, w.m.pool);
  mesh.name = 'diner-pools';
  room.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------- the glass and the door

/** The real glass in the shopfront: the display glass, the entry's sides, the door's sidelights and transom. */
function glazing(front: THREE.Object3D, glass: THREE.Material, put: (p: THREE.Object3D, mat: THREE.Material, geo: THREE.BufferGeometry, colour: number, x: number, y: number, z: number, ry?: number) => THREE.Mesh, m: Mats): void {
  const g = (x: number, y: number, z: number, wd: number, ht: number, ry: number): void => void put(front, glass, panelGeo(wd, ht, 1), 0xffffff, x, y, z, ry);
  g((VEST.x1 + 65) / 2, (SILL + HEAD) / 2, 6.3, 65 - VEST.x1, HEAD - SILL, 0);
  for (const x of [VEST.x0, VEST.x1]) g(x, (SILL + HEAD) / 2, (VEST.z0 + VEST.z1) / 2, VEST.z1 - VEST.z0, HEAD - SILL, PI / 2);
  // The door's wall: the sidelights over their panels, the transom, the chrome between.
  const zb = VEST.z1;
  const top = F + DOOR_H + 0.05;
  for (const [a, b] of [
    [VEST.x0, HINGE - LEAF - 0.02],
    [HINGE + 0.01, VEST.x1],
  ] as const) {
    g((a + b) / 2, (SILL + top) / 2, zb, b - a, top - SILL, 0);
    put(front, m.paint, slabGeo(b - a, 0.06, SILL - F, 0.005, 0.004), RED, (a + b) / 2, F, zb);
    put(front, m.chrome, slabGeo(0.04, 0.07, top - F, 0.01, 0.005), CHROME, a + 0.02, F, zb);
    put(front, m.chrome, slabGeo(0.04, 0.07, top - F, 0.01, 0.005), CHROME, b - 0.02, F, zb);
  }
  put(front, m.chrome, slabGeo(VEST.x1 - VEST.x0, 0.08, 0.06, 0.01, 0.006), CHROME, (VEST.x0 + VEST.x1) / 2, top, zb);
  g((VEST.x0 + VEST.x1) / 2, (top + 0.06 + HEAD) / 2, zb, VEST.x1 - VEST.x0, HEAD - top - 0.06, 0);
  put(front, m.chrome, slabGeo(VEST.x1 - VEST.x0, 0.08, 0.04, 0.01, 0.006), CHROME, (VEST.x0 + VEST.x1) / 2, HEAD - 0.04, zb);
}

/** The door: a stainless frame round a big light of glass, a kick plate, push bars; hung on its east jamb. */
function doorLeaf(front: THREE.Object3D, m: Mats): THREE.Group {
  const door = new THREE.Group();
  door.name = 'diner-door';
  door.position.set(wx(HINGE), F, VEST.z1);
  front.add(door);
  // In the door's own space: x from the hinge (0) back to its free edge (−LEAF), y up from the floor, z its thickness.
  const at = (geo: THREE.BufferGeometry, mat: THREE.Material, colour: number, x: number, y: number, z: number): void => {
    const mesh = new THREE.Mesh(tint(geo, colour), mat);
    mesh.position.set(x, y, z);
    door.add(mesh);
  };
  const g0 = 0.44;
  const g1 = DOOR_H - 0.16;
  const frame = rrectAt(-LEAF, 0, 0, DOOR_H, 0.025);
  frame.holes.push(rrectAt(-LEAF + 0.1, g0, -0.1, g1, 0.04));
  const fg = new THREE.ExtrudeGeometry(frame, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 4 });
  at(fg.translate(0, 0, -0.018), m.chrome, STEEL, 0, 0, 0);
  at(panelGeo(LEAF - 0.2, g1 - g0, 1), m.glass, 0xffffff, -LEAF / 2, (g0 + g1) / 2, 0);
  at(slabGeo(LEAF - 0.08, 0.05, 0.3, 0.01, 0.004), m.chrome, STEEL, -LEAF / 2, 0.05, 0);
  // The push bars, one each side, on their standoffs.
  for (const s of [-1, 1]) {
    at(latheGeo([[0.014, 0], [0.014, LEAF - 0.36], [0, LEAF - 0.36]], 6).rotateZ(PI / 2), m.chrome, CHROME, -0.18, 1.05, s * 0.07);
    for (const x of [-0.2, -LEAF + 0.2]) at(latheGeo([[0.01, 0], [0.01, 0.05], [0, 0.05]], 6).rotateX((s * PI) / 2), m.chrome, CHROME, x, 1.05, s * 0.02);
  }
  return door;
}

// ---------------------------------------------------------------- the bakery's window

/**
 * The bakery two doors down (closed, lit for the night): its window a display on two tiers of white cloth, cakes on
 * their stands, pies, a tray of crullers and the bread (the models), under a strip light hidden behind the transom,
 * a lit room behind it all (its fake room, further back than the glass).
 */
function bakery(w: WKit, m: Mats, display: THREE.Object3D): Extra[] {
  const extra: Extra[] = [];
  const x0 = 1.75;
  const x1 = 8.35;
  const len = x1 - x0;
  const put = (geo: THREE.BufferGeometry, swatch: Swatch, x: number, y: number, z: number): void =>
    void extra.push({ geo: geo.translate(wx(x), y, z), swatch });
  // The tiers: a long step, its cloth falling to the floor in front (a draped profile), a higher step behind.
  put(runGeo(TIER_LO, len), 'cloth', x0, F, 6.36);
  put(runGeo(TIER_HI, len - 0.2), 'cloth', x0 + 0.1, F, 6.66);
  // Lace doilies under the cakes; stands of turned silver for the pies on the low tier.
  for (const x of [2.6, 6.4]) put(new THREE.CircleGeometry(0.22, 12).rotateX(-PI / 2), 'cloth', x, F + 0.922, 6.82);
  for (const x of [2.3, 3.15, 5.85]) put(latheGeo(CAKE_STAND, 10), 'silver', x, F + 0.62, 6.5);
  // The glass, and the shop behind the display (lit, a step back: the facades' window cards' draw).
  const glass = new THREE.Mesh(tint(panelGeo(len, HEAD - SILL, 1), 0xffffff), m.glass);
  glass.position.set(wx((x0 + x1) / 2 - 0.05), (SILL + HEAD) / 2, 6.3);
  glass.name = 'bakery-glass';
  display.add(glass);
  w.fakeRoom(display, wx((x0 + x1) / 2), (F + HEAD) / 2 + 0.1, 7.2, len, HEAD - F - 0.1, { room: 'kitchen', bright: 0.3 }, PI);
  return extra;
}

/** The low tier (z back from the glass, y up): its top at 0.62, the cloth hanging in folds to the floor in front. */
const TIER_LO: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.62, 0.0],
  [0.62, 0.62],
  [0.04, 0.62],
  [0.01, 0.6],
  [0.0, 0.55],
  [0.015, 0.3],
  [0.0, 0.05],
];
const TIER_HI: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.5, 0.0],
  [0.5, 0.92],
  [0.03, 0.92],
  [0.0, 0.88],
  [0.0, 0.0],
];
