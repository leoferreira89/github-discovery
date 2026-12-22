import * as THREE from 'three';
import type { Aabb } from '../../collision';
import { tint } from '../dock/dock-kit';
import { loadProp } from '../rooms/hy-props';
import { bakeMerged } from '../static-batch';
import { HER_CEILING, HER_FLOOR, WHITLOCK_SOLIDS, WHITLOCK_SPOTS, wx, type WhitlockSolid } from './whitlock-layout';
import { Face, type FaceDir, HER_WINDOWS, P, type WKit } from './whitlock-kit';
import { PATTERN, type Rect } from './whitlock-textures';

/**
 * Dr. Graves's top floor (x 30..50, z -20..-6, floor 10.5, ceiling 13.6): the stair landing and her door, the living
 * room along the street front, the bedroom, the kitchen.
 *
 * Rebuilt 2026-12-20 (the user: "Eleanor's house is very empty and weakly designed. Use real 3D objects"): a lived-in
 * 1940s flat. A doctor's: books to the ceiling on the west wall, a leather sofa and a chintz wingback round a low table,
 * the radio cabinet between the windows, a walnut dining set, her partners' desk under the window with the police's
 * lamp still on, a walnut bed under its patchwork quilt, the round-mirrored vanity, a kitchen with its icebox and range.
 * Strip parquet with a dark border, rugs, wallpaper over a panelled dado, picture rails, coved cornices, drapes in real
 * folds, radiators, lamps with shades, framed photographs, plants, a coat rack with her coat and hat. And the story in
 * the small things: a cup gone cold, her bag by the desk, medical books in a stack, the flowers dead in their vase.
 *
 * The big pieces are Hunyuan models (models/hy/whitlock: the bed, the wingback, the vanity, the dining set; and the
 * office's, the apartment's and the bar's where they fit): each model is loaded once and all its copies baked into one
 * mesh (one draw per model, not per piece). Until they load, and in the tests, nothing stands in: the procedural
 * dressing round them and the collision (herBoxes) are there either way.
 *
 * Still as the chapter needs it: the wardrobe he hides in (hollow, built here), the frame face down on the dresser, the
 * butter knife on the drainboard, the folders on the desk, the diploma, the rug, the scrubbed patch, the loose board and
 * the notebook under it. Lit by the reading lamp only (whitlock.ts), and the street's glow on the ceiling.
 */

const X = wx;
const F = HER_FLOOR;
const C = HER_CEILING;

const TINT = {
  living: 0x7a8266,
  bedroom: 0xb09088,
  landing: 0xa89678,
  kitchen: 0xd8d0b8,
} as const;
type Room = keyof typeof TINT;

const roomAt = (lx: number, z: number): Room => (z > -13.85 ? 'living' : lx < 32.85 ? 'landing' : lx < 41.85 ? 'bedroom' : 'kitchen');

/** The loose board (local x, z: along z, one strip of the parquet), its slot under it. */
const BOARD = { x0: 40.5, x1: 40.65, z0: -10.95, z1: -10.05 } as const;
/** The parquet: strips 0.15 m wide (across x) and 0.9 m long (along z), each column set on by 0.3 m. */
const STRIP = { w: 0.15, l: 0.9, tileU: 1.35, tileV: 2.7 } as const;
/** The wainscot's height (under every sill but the bedroom's, which has none). */
const DADO = 0.85;

export interface Rooms {
  setRug(moved: boolean): void;
  setBoard(up: boolean): void;
  notebook: THREE.Object3D;
}

// ---------------------------------------------------------------- the models and where they stand

/** A model: its directory under models/hy and its name; where its copies stand (local x, z, turn, scale). */
interface Placed {
  dir: string;
  name: string;
  at: { x: number; z: number; ry: number; y?: number; s?: [number, number, number] }[];
}

const PI = Math.PI;
/** Turns: a model's front is +z; ry 0 faces south (into the living room from the back), π north, π/2 east, -π/2 west. */
export const HER_MODELS: readonly Placed[] = [
  // The living room.
  { dir: 'office', name: 'sofa', at: [{ x: 35.2, z: -8.62, ry: PI }] },
  { dir: 'whitlock', name: 'wl_wingback', at: [{ x: 32.35, z: -10.2, ry: PI / 2 + 0.35 }] },
  { dir: 'office', name: 'bookcase', at: [-11.45, -10.25, -9.05].map((z) => ({ x: 30.52, z, ry: PI / 2 })) },
  { dir: 'apartment', name: 'radio', at: [{ x: 43.5, z: -6.52, ry: PI }] },
  { dir: 'apartment', name: 'floor_lamp', at: [{ x: 37.45, z: -6.75, ry: PI }] },
  { dir: 'apartment', name: 'plant', at: [{ x: 40.0, z: -6.72, ry: PI }, { x: 49.15, z: -13.3, ry: -PI / 2 }] },
  // Her partners' desk, made shallow for the bay (0.65 deep).
  { dir: 'office', name: 'desk', at: [{ x: 47.4, z: -6.68, ry: PI, s: [1, 1.03, 0.72] }] },
  { dir: 'whitlock', name: 'wl_dining_table', at: [{ x: 44.0, z: -10.6, ry: 0 }] },
  {
    dir: 'whitlock',
    name: 'wl_dining_chair',
    at: [
      { x: 44.0, z: -11.42, ry: 0 },
      { x: 44.15, z: -9.72, ry: PI + 0.12 },
      { x: 42.92, z: -10.6, ry: PI / 2 },
      { x: 45.1, z: -10.5, ry: -PI / 2 - 0.2 },
      // Hers at the desk, pushed back a little.
      { x: 47.5, z: -7.45, ry: 0.15 },
    ],
  },
  { dir: 'office', name: 'radiator', at: [31.9, 34.3, 38.7, 41.3, 45.7].map((x) => ({ x, z: -6.42, ry: PI })) },
  // The landing: the coat rack by her door, her coat and hat on it.
  { dir: 'bar', name: 'coatrack', at: [{ x: 32.42, z: -19.22, ry: 0 }] },
  // Her hat on its peg (the model's origin is the brim's underside; it hangs by the crown).
  { dir: 'apartment', name: 'fedora', at: [{ x: 32.6, z: -19.1, ry: 0.6, y: 1.62 }] },
  // The bedroom.
  { dir: 'whitlock', name: 'wl_bed', at: [{ x: 37.6, z: -18.65, ry: 0 }] },
  { dir: 'apartment', name: 'dresser', at: [{ x: 40.8, z: -19.4, ry: 0 }] },
  { dir: 'whitlock', name: 'wl_vanity', at: [{ x: 41.6, z: -16.3, ry: -PI / 2 }] },
  { dir: 'apartment', name: 'chair_clothes', at: [{ x: 34.9, z: -17.3, ry: PI / 2 + 0.3 }] },
  // The kitchen.
  { dir: 'apartment', name: 'sink_cabinet', at: [{ x: 43.62, z: -19.38, ry: 0 }] },
  { dir: 'apartment', name: 'stove', at: [{ x: 45.62, z: -19.3, ry: 0 }] },
  { dir: 'apartment', name: 'icebox', at: [{ x: 49.34, z: -19.0, ry: -PI / 2 }] },
  { dir: 'apartment', name: 'kitchen_table', at: [{ x: 44.8, z: -16.3, ry: 0 }] },
  { dir: 'apartment', name: 'kitchen_chair', at: [{ x: 44.75, z: -16.98, ry: 0 }, { x: 44.9, z: -15.62, ry: PI - 0.2 }] },
];

/**
 * What the new pieces add to the layout's solids (local x0, x1, z0, z1, height over her floor): the wingback, the
 * low table, the dining set, the vanity, the range, the chair with her clothes, the coat rack. Clear of every spot the
 * chapter uses and of the crew's routes (whitlock-rooms.spec.ts).
 */
export const HER_SOLIDS: readonly [number, number, number, number, number][] = [
  [31.9, 32.8, -10.65, -9.75, 1.1],
  [34.7, 35.7, -10.35, -9.85, 0.45],
  [43.35, 44.65, -11.05, -10.15, 0.76],
  [43.75, 44.25, -11.7, -11.15, 0.95],
  [43.9, 44.4, -10.0, -9.45, 0.95],
  [42.65, 43.2, -10.85, -10.35, 0.95],
  [44.85, 45.4, -10.75, -10.25, 0.95],
  [41.36, 41.85, -16.85, -15.75, 1.45],
  [45.22, 46.02, -19.65, -18.95, 1.16],
  [34.62, 35.18, -17.58, -17.02, 0.9],
  [32.18, 32.68, -19.47, -18.97, 1.9],
  [43.2, 43.8, -6.74, -6.3, 0.95],
];

/** Her new pieces' collision boxes (world), for the arena to add to the layout's. */
export function herBoxes(): Aabb[] {
  return HER_SOLIDS.map(([x0, x1, z0, z1, h]) => ({ minX: X(x0), maxX: X(x1), minZ: z0, maxZ: z1, minY: F, maxY: F + h, surface: 'wood' }));
}

export function buildRooms(w: WKit): Rooms {
  const g = w.zones.rooms;
  const parquet = parquetMaterial(w);
  floorAndCeiling(w, g, parquet);
  walls(w, g);
  doors(w, g);
  windows(w, g);
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'furniture' || s.y0 !== F) continue;
    switch (s.tag) {
      case 'wardrobe':
        wardrobe(w, g, s);
        break;
      case 'bed':
        bedside(w, g, s);
        break;
      case 'dresser':
        dresserTop(w, g, s);
        break;
      case 'desk':
        deskTop(w, g, s);
        break;
      case 'sofa':
        sofaEnd(w, g, s);
        break;
      case 'bookcase':
        shelves(w, g, s);
        break;
      case 'counter':
        counter(w, g, s);
        break;
      case 'table':
        table(w, g, s);
        break;
      default:
        break;
    }
  }
  living(w, g);
  bedroom(w, g);
  kitchen(w, g);
  smallThings(w, g);
  glow(w, g);
  furnish(w, g);
  return secrets(w, g, parquet);
}

// ---------------------------------------------------------------- the models

/** Loads every model once and bakes all its copies into one mesh in the rooms' zone (one draw a model). */
function furnish(w: WKit, g: THREE.Group): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) return;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const p of HER_MODELS) {
    loadProp(p.dir, p.name)
      .then((scene) => {
        scene.updateMatrixWorld(true);
        const meshes: THREE.Mesh[] = [];
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
        });
        // Every part with one material is baked with its copies: a model of one painted mesh is one draw.
        const byMat = new Map<THREE.Material, { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]>();
        for (const at of p.at) {
          const s = at.s ?? [1, 1, 1];
          m4.compose(new THREE.Vector3(X(at.x), F + (at.y ?? 0), at.z), q.setFromAxisAngle(up, at.ry), new THREE.Vector3(...s));
          for (const mesh of meshes) {
            const mat = mesh.material as THREE.Material;
            if (Array.isArray(mesh.material)) continue;
            const list = byMat.get(mat) ?? [];
            list.push({ mesh, matrix: m4.clone().multiply(mesh.matrixWorld) });
            byMat.set(mat, list);
          }
        }
        for (const [mat, parts] of byMat) {
          const geo = bakeMerged(parts);
          if (!geo) continue;
          w.bag.track(geo);
          w.bag.track(mat);
          const merged = new THREE.Mesh(geo, mat);
          merged.name = `her-${p.name}`;
          merged.castShadow = false;
          merged.receiveShadow = true;
          merged.userData['noBatch'] = true;
          g.add(merged);
        }
        for (const mesh of meshes) mesh.geometry.dispose();
      })
      .catch(() => console.warn(`Her ${p.dir}/${p.name} did not load.`));
  }
}

// ---------------------------------------------------------------- shell

/**
 * Strip parquet: oak strips 15 cm wide, 90 cm long, each column set on from the last, every strip its own tone; drawn
 * once (1.35 m × 2.7 m, repeating). Its strips line up with the loose board.
 */
function parquetMaterial(w: WKit): THREE.Material {
  let map: THREE.Texture | null = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    const px = 64; // a strip's width
    c.width = px * 9;
    c.height = Math.round((STRIP.tileV / STRIP.w) * px);
    const k = c.getContext('2d');
    if (k) {
      const perM = px / STRIP.w;
      const len = STRIP.l * perM;
      let seed = 11;
      const rnd = (): number => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (let col = 0; col < 9; col++) {
        const off = ((col % 3) * 0.3 + 0.15) % STRIP.l;
        for (let i = -1; i < 4; i++) {
          const y0 = (off + i * STRIP.l) * perM;
          const tone = 0.82 + rnd() * 0.3;
          const r = Math.round(150 * tone);
          const gg = Math.round(104 * tone);
          const b = Math.round(62 * tone);
          k.fillStyle = `rgb(${r},${gg},${b})`;
          k.fillRect(col * px, y0, px, len);
          // Its grain: fine streaks along it, a darker figure or two.
          for (let s = 0; s < 14; s++) {
            const x = col * px + rnd() * px;
            k.fillStyle = `rgba(${Math.round(r * 0.7)},${Math.round(gg * 0.65)},${Math.round(b * 0.6)},${0.15 + rnd() * 0.25})`;
            k.fillRect(x, y0, 1 + rnd() * 2, len);
          }
          // The joints: a thin dark line round each strip.
          k.fillStyle = 'rgba(30,18,10,0.85)';
          k.fillRect(col * px, y0, px, 2);
          k.fillRect(col * px, y0, 2, len);
        }
      }
      // Wax worn off in a soft patch, a little dust in the joints.
      k.globalAlpha = 0.05;
      k.fillStyle = '#000';
      for (let i = 0; i < 40; i++) k.fillRect(rnd() * c.width, rnd() * c.height, 30 + rnd() * 80, 30 + rnd() * 80);
      k.globalAlpha = 1;
      map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.flipY = false;
      map.anisotropy = 8;
      w.bag.track(map);
    }
  }
  return w.bag.track(new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0x8a5e3a, roughness: 0.42, metalness: 0, envMap: w.k.envMap, envMapIntensity: 0.55 }));
}

/** A level plane's UVs from the world (parquet: u across the strips, v along them). */
function parquetUv(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / STRIP.tileU, pos.getZ(i) / STRIP.tileV);
  uv.needsUpdate = true;
}

function floorAndCeiling(w: WKit, g: THREE.Group, parquet: THREE.Material): void {
  // The parquet, with the loose strip's slot cut out; a border of dark strips round each room.
  const shape = new THREE.Shape([new THREE.Vector2(X(30), 20), new THREE.Vector2(X(50), 20), new THREE.Vector2(X(50), 6), new THREE.Vector2(X(30), 6)]);
  shape.holes.push(
    new THREE.Path([
      new THREE.Vector2(X(BOARD.x0), -BOARD.z1),
      new THREE.Vector2(X(BOARD.x0), -BOARD.z0),
      new THREE.Vector2(X(BOARD.x1), -BOARD.z0),
      new THREE.Vector2(X(BOARD.x1), -BOARD.z1),
    ]),
  );
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2).translate(0, F, 0);
  parquetUv(geo);
  const boards = new THREE.Mesh(w.bag.track(geo), parquet);
  boards.receiveShadow = true;
  g.add(boards);
  w.ground.push(boards);
  w.keep.push(boards);
  // The border: walnut bands a hand in from the walls of the living room and the bedroom.
  for (const [x0, x1, z0, z1] of [
    [30.3, 49.7, -13.85, -6.3],
    [33.15, 41.85, -19.7, -14.15],
  ] as const) {
    const b = 0.12;
    const i = 0.22;
    for (const [a0, a1, c0, c1] of [
      [x0 + i, x1 - i, z0 + i, z0 + i + b],
      [x0 + i, x1 - i, z1 - i - b, z1 - i],
      [x0 + i, x0 + i + b, z0 + i, z1 - i],
      [x1 - i - b, x1 - i, z0 + i, z1 - i],
    ] as const)
      w.quad(g, w.m.furniture, 0x3a2216, a1 - a0, c1 - c0, X((a0 + a1) / 2), F + 0.0015, (c0 + c1) / 2, 0, -Math.PI / 2, 2);
  }
  // The kitchen's lino over the parquet; a runner on the landing.
  linoFloor(w, g, X(42.15), X(49.7), -19.7, -14.15);
  w.pattern(g, 'rug', 0x6a5a50, 0.8, 4.2, X(31.6), F + 0.004, -16.9, 0, -Math.PI / 2);
  // The ceiling (plaster, facing down), a rose and a pendant with its glass shade in each room.
  w.quad(g, w.m.paint, 0xc8c0ae, 20, 14, X(40), C - 0.002, -13, 0, Math.PI / 2);
  for (const [x, z] of [
    [40, -10],
    [37.5, -16.9],
    [46, -16.9],
    [31.6, -16.9],
  ] as const) {
    w.k.mesh(g, latheGeo(w, 'rose', ROSE, 16, 0xd8d0c0), w.m.paint, X(x), C, z, 1, 1, 1, { shadow: false });
    w.add(g, 'metal', 'cyl6', 0x3a3020, X(x), C - 0.25, z, 0.012, 0.45, 0.012);
    w.k.mesh(g, latheGeo(w, 'pendant', PENDANT, 14, 0xd8d0b8), w.m.paint, X(x), C - 0.48, z, 1, 1, 1, { shadow: false });
  }
}

/** Checked lino laid in whole sheets of the pattern (its 16 checks are 4.8 m), cut to the room. */
function linoFloor(w: WKit, g: THREE.Group, x0: number, x1: number, z0: number, z1: number): void {
  const sheet = 4.8;
  const [rx, ry, rw, rh] = PATTERN.lino;
  for (let x = x0; x < x1 - 0.001; x += sheet) {
    for (let z = z0; z < z1 - 0.001; z += sheet) {
      const ww = Math.min(sheet, x1 - x);
      const dd = Math.min(sheet, z1 - z);
      const part: Rect = [rx, ry, (rw * ww) / sheet, (rh * dd) / sheet];
      w.pattern(g, 'lino', 0xffffff, ww, dd, x + ww / 2, F + 0.003, z + dd / 2, 0, -Math.PI / 2, part);
    }
  }
}

/**
 * A wall face from the floor to the ceiling: papered over a panelled walnut dado (the living room, the landing), papered
 * to the floor (the bedroom), painted over a tiled dado (the kitchen); skirting, picture rail, a coved cornice.
 */
function papered(w: WKit, g: THREE.Group, dir: FaceDir, a0: number, a1: number, c: number, room: Room, holes: { a: number; y: number; w: number; h: number }[] = []): Face {
  const f = new Face(w, g, dir, a0, a1, c);
  for (const h of holes) {
    const u = f.u(h.a);
    f.holes.push({ u0: u - h.w / 2, u1: u + h.w / 2, y0: h.y, y1: h.y + h.h });
  }
  const colour = TINT[room];
  const len = f.len;
  const dado = room === 'living' || room === 'landing' ? DADO : room === 'kitchen' ? 1.0 : 0;
  if (room === 'kitchen') {
    f.wall(w.m.paint, colour, F + dado, C, 1);
    // White tiles to the dado: the wall itself in the lino's checks would be wrong; a pale glaze and its joints.
    f.wall(w.m.paint, 0xe8e4dc, F, F + dado, 1);
    for (let y = F + 0.15; y < F + dado; y += 0.15) w.box(f.g, 0xb8b4ac, len / 2, y, 0.002, len, 0.006, 0.003);
    for (let u = 0.15; u < len; u += 0.15) w.box(f.g, 0xb8b4ac, u, F + dado / 2, 0.002, 0.006, dado, 0.003);
    w.box(f.g, 0x2a4a3a, len / 2, F + dado, 0.012, len, 0.05, 0.025);
  } else if (dado > 0) {
    f.wall(w.m.wallpaper, colour, F + dado, C, 0.6);
    f.wall(w.m.furniture, P.walnut, F, F + dado, 2);
    // The panels: rails top and bottom, stiles every 60 cm, the dado rail's moulding over them.
    w.tbox(f.g, w.m.furniture, 0x4a2e1e, len, 0.06, 0.02, 2, len / 2, F + dado - 0.06, 0.01);
    w.tbox(f.g, w.m.furniture, 0x4a2e1e, len, 0.06, 0.02, 2, len / 2, F + 0.22, 0.01);
    for (let u = 0.03; u < len; u += 0.6) w.tbox(f.g, w.m.furniture, 0x4a2e1e, 0.05, dado - 0.3, 0.02, 2, u, F + 0.2 + (dado - 0.3) / 2 + 0.02, 0.01);
    w.add(f.g, 'paint', 'rod', 0x3a2216, len / 2, F + dado, 0.02, 0.05, 0.05, len, { ry: Math.PI / 2 });
  } else {
    f.wall(w.m.wallpaper, colour, F, C, 0.6);
  }
  const wood = room === 'kitchen' ? 0xd8d0c0 : P.walnut;
  w.tbox(f.g, w.m.furniture, wood, len, 0.18, 0.025, 2, len / 2, F + 0.09, 0.0125);
  w.add(f.g, 'paint', 'rod', wood, len / 2, F + 0.18, 0.02, 0.03, 0.03, len, { ry: Math.PI / 2 });
  w.box(f.g, wood, len / 2, F + 2.4, 0.012, len, 0.04, 0.025);
  // The cornice: a cove (a tipped band) between two fillets.
  w.box(f.g, 0xd0c8b8, len / 2, C - 0.03, 0.04, len, 0.06, 0.08);
  w.quad(f.g, w.m.paint, 0xc8c0b0, len, 0.2, len / 2, C - 0.14, 0.07, 0, -Math.PI / 4);
  w.box(f.g, 0xd0c8b8, len / 2, C - 0.22, 0.012, len, 0.03, 0.025);
  return f;
}

function walls(w: WKit, g: THREE.Group): void {
  const fr = HER_WINDOWS.front;
  const [bl, bb, bk] = HER_WINDOWS.back;
  const hole = (h: { x: number; y: number; w: number; h: number }): { a: number; y: number; w: number; h: number } => ({ a: X(h.x), y: h.y, w: h.w, h: h.h });
  // The outer walls' inner faces.
  papered(w, g, '-z', X(30.3), X(49.7), -6.3, 'living', fr.bays.map((x) => hole({ x, y: fr.y, w: fr.w, h: fr.h })));
  papered(w, g, '+z', X(30.3), X(32.85), -19.7, 'landing', [hole(bl)]);
  papered(w, g, '+z', X(33.15), X(41.85), -19.7, 'bedroom', [hole(bb)]);
  papered(w, g, '+z', X(42.15), X(49.7), -19.7, 'kitchen', [hole(bk)]);
  papered(w, g, '+x', -13.85, -6.3, X(30.3), 'living');
  // (The stairwell door is a leaf on this wall, not an opening: there is no stair behind it to see.)
  papered(w, g, '+x', -19.7, -14.15, X(30.3), 'landing');
  papered(w, g, '-x', -13.85, -6.3, X(49.7), 'living');
  papered(w, g, '-x', -19.7, -14.15, X(49.7), 'kitchen');
  // The partition and the two walls behind it, each face papered for the room it is in.
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'wall' || s.tag) continue;
    if (s.z1 - s.z0 < 0.5) {
      papered(w, g, '+z', X(s.x0), X(s.x1), s.z1, 'living');
      // Its back face, split where the walls behind it meet it.
      const cuts = [32.85, 33.15, 41.85, 42.15].filter((x) => x > s.x0 && x < s.x1);
      const xs = [s.x0, ...cuts, s.x1];
      for (let i = 0; i < xs.length - 1; i++) {
        const a = xs[i];
        const b = xs[i + 1];
        if (b - a < 0.31 && cuts.includes(a) && cuts.includes(b)) continue;
        papered(w, g, '-z', X(a), X(b), s.z0, roomAt((a + b) / 2, -15));
      }
    } else {
      papered(w, g, '-x', s.z0, s.z1, X(s.x0), roomAt(s.x0 - 0.2, -16));
      papered(w, g, '+x', s.z0, s.z1, X(s.x1), roomAt(s.x1 + 0.2, -16));
    }
  }
}

/** The doorways in the partition: headers over them, architraves round them, the leaves standing open. */
function doors(w: WKit, g: THREE.Group): void {
  const zc = -14.0;
  const head = F + 2.1;
  for (const [x0, x1, hinge, into] of [
    [30.6, 32.6, 32.6, 1],
    [36.7, 38.3, 36.7, -1],
    [44.8, 46.4, 46.4, -1],
  ] as const) {
    const cx = X((x0 + x1) / 2);
    const wd = x1 - x0;
    // Header over the opening (papered both sides), the soffit, the jambs' faces.
    w.quad(g, w.m.wallpaper, TINT.living, wd, C - head, cx, (head + C) / 2, -13.85, 0, 0, 0.6);
    const behind = roomAt((x0 + x1) / 2, -15);
    w.quad(g, behind === 'kitchen' ? w.m.paint : w.m.wallpaper, TINT[behind], wd, C - head, cx, (head + C) / 2, -14.15, Math.PI, 0, 0.6);
    w.quad(g, w.m.paint, 0x5a4030, wd, 0.3, cx, head, zc, 0, Math.PI / 2);
    for (const [x, ry] of [
      [x0, Math.PI / 2],
      [x1, -Math.PI / 2],
    ] as const)
      w.quad(g, w.m.paint, 0x5a4030, 0.3, 2.1, X(x), F + 1.05, zc, ry);
    // Architraves both sides: moulded (a fillet and a bead), a plinth block at the foot, a head with its cap.
    for (const z of [-13.84, -14.16]) {
      for (const x of [x0 - 0.06, x1 + 0.06]) {
        w.box(g, P.walnut, X(x), F + 1.08, z, 0.12, 2.16, 0.03);
        w.add(g, 'paint', 'cyl6', 0x3a2216, X(x), F + 1.1, z + (z > -14 ? 0.02 : -0.02), 0.03, 2.0, 0.03);
        w.box(g, 0x3a2216, X(x), F + 0.12, z, 0.14, 0.24, 0.045);
      }
      w.box(g, P.walnut, cx, head + 0.06, z, wd + 0.24, 0.12, 0.03);
      w.box(g, 0x3a2216, cx, head + 0.135, z + (z > -14 ? 0.01 : -0.01), wd + 0.3, 0.03, 0.05);
    }
    // The leaf, swung right back flat to the wall (nothing to walk into): hinged at `hinge`, into the living room (1) or
    // the room behind (-1). Turned through nearly 180°, its faces' offsets are mirrored (-into).
    const hx = X(hinge);
    const sideSign = hinge === x0 ? 1 : -1;
    const leaf = new THREE.Group();
    leaf.position.set(hx + sideSign * 0.03, F, into > 0 ? -13.85 : -14.15);
    leaf.rotation.y = (into > 0 ? -1 : 1) * sideSign * (Math.PI - 0.08);
    g.add(leaf);
    const lw = wd - 0.06;
    w.tbox(leaf, w.m.furniture, P.walnut, lw, 2.06, 0.045, 2, (sideSign * lw) / 2, 1.03, -0.025 * into);
    // Five panels, each a raised field in its frame.
    for (const [y, h] of [
      [0.35, 0.5],
      [0.95, 0.5],
      [1.6, 0.6],
    ] as const) {
      w.tbox(leaf, w.m.furniture, 0x4a2e1e, lw - 0.24, h, 0.015, 2, (sideSign * lw) / 2, y, -0.05 * into);
      w.tbox(leaf, w.m.furniture, 0x5a3a26, lw - 0.36, h - 0.12, 0.01, 2, (sideSign * lw) / 2, y, -0.06 * into);
    }
    w.add(leaf, 'metal', 'ball', 0x9a8450, sideSign * (lw - 0.08), 1.0, -0.07 * into, 0.06, 0.06, 0.06);
    w.add(leaf, 'metal', 'box', 0x9a8450, sideSign * (lw - 0.08), 1.0, -0.05 * into, 0.05, 0.16, 0.01);
  }
  // The stairwell door on the landing (shut: the crew come through it), its frame, a mat.
  const dz = -17.2;
  const dx = X(30.3);
  w.tbox(g, w.m.furniture, P.walnut, 0.05, 2.1, 0.92, 2, dx + 0.03, F + 1.05, dz);
  for (const y of [0.55, 1.55]) {
    w.tbox(g, w.m.furniture, 0x4a2e1e, 0.012, 0.72, 0.7, 2, dx + 0.06, F + y, dz);
    w.tbox(g, w.m.furniture, 0x5a3a26, 0.01, 0.6, 0.58, 2, dx + 0.068, F + y, dz);
  }
  w.add(g, 'metal', 'ball', 0x9a8450, dx + 0.1, F + 1.0, dz + 0.36, 0.06, 0.06, 0.06);
  w.add(g, 'metal', 'box', 0x9a8450, dx + 0.07, F + 1.15, dz + 0.36, 0.02, 0.14, 0.06);
  // Its chain and the spy hole.
  w.add(g, 'metal', 'cyl6', 0x9a8450, dx + 0.075, F + 1.62, dz, 0.025, 0.012, 0.025, { rz: Math.PI / 2 });
  w.rope(g, [dx + 0.07, F + 1.4, dz + 0.3], [dx + 0.07, F + 1.42, dz + 0.42], 0.06, 0.006, 0x9a8450, 'metal');
  for (const z of [dz - 0.52, dz + 0.52]) w.box(g, P.walnut, dx + 0.02, F + 1.1, z, 0.04, 2.2, 0.12);
  w.box(g, P.walnut, dx + 0.02, F + 2.24, dz, 0.04, 0.12, 1.16);
  w.box(g, 0x3a3226, dx + 0.6, F + 0.008, dz, 0.5, 0.012, 0.8);
  // Her own door's mat; the day's post on it, not picked up.
  w.box(g, 0x4a3a2a, X(31.7), F + 0.008, -14.6, 0.75, 0.012, 0.5);
  w.sign(g, 'letters', 0.2, 0.12, X(31.5), F + 0.016, -14.55, 0.4, -Math.PI / 2);
  w.sign(g, 'newspaper', 0.36, 0.25, X(31.85), F + 0.018, -14.7, -0.3, -Math.PI / 2);
}

/** A curtain in real folds: a pleated sheet `w` wide (gathered to it), `h` tall, its pleats `d` deep, facing +z. */
function drapeGeo(w: WKit, width: number, h: number, d: number, colour: number): THREE.BufferGeometry {
  const key = `drape|${width.toFixed(2)}|${h.toFixed(2)}|${colour}`;
  const cache = (w as unknown as { cache: Map<string, THREE.BufferGeometry> }).cache;
  const hit = cache.get(key);
  if (hit) return hit;
  const folds = Math.max(3, Math.round(width / 0.11));
  const geo = new THREE.PlaneGeometry(width, h, folds * 4, 6);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Deeper at the hem, where the fabric falls free; gathered tight at the heading.
    const k = 0.55 + 0.45 * (0.5 - y / h);
    pos.setZ(i, Math.sin((x / width) * folds * Math.PI * 2) * d * k);
  }
  geo.computeVertexNormals();
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const [rx, ry, rw, rh] = PATTERN.curtain;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (rx + uv.getX(i) * rw) / 1024, 1 - (ry + (1 - uv.getY(i)) * rh) / 1024);
  const g = w.bag.track(tint(geo, colour));
  cache.set(key, g);
  return g;
}

/** Inside her windows: window boards, architraves, drapes in folds on their rods, a valance; the radiators are models. */
function windows(w: WKit, g: THREE.Group): void {
  const fr = HER_WINDOWS.front;
  for (const bx of fr.bays) {
    const x = X(bx);
    w.tbox(g, w.m.furniture, 0xd8d0c0, fr.w + 0.24, 0.04, 0.18, 2, x, fr.y - 0.02, -6.37);
    for (const s of [-1, 1]) w.box(g, P.walnut, x + s * (fr.w / 2 + 0.05), fr.y + fr.h / 2, -6.31, 0.1, fr.h + 0.1, 0.02);
    w.box(g, P.walnut, x, fr.y + fr.h + 0.06, -6.31, fr.w + 0.3, 0.12, 0.02);
    w.add(g, 'metal', 'rod', 0x9a8450, x, fr.y + fr.h + 0.22, -6.48, 0.025, 0.025, fr.w + 0.9, { ry: Math.PI / 2 });
    const top = fr.y + fr.h + 0.2;
    const hgt = top - F - 0.03;
    for (const s of [-1, 1]) {
      w.k.mesh(g, drapeGeo(w, 0.42, hgt, 0.035, 0x4a6a4a), w.m.pattern, x + s * (fr.w / 2 + 0.22), F + 0.03 + hgt / 2, -6.5, 1, 1, 1, { ry: Math.PI, shadow: false });
      w.add(g, 'metal', 'ball', 0x9a8450, x + s * (fr.w / 2 + 0.47), fr.y + fr.h + 0.22, -6.48, 0.05, 0.05, 0.05);
      // The tie-back.
      w.add(g, 'paint', 'ring', 0xb8a060, x + s * (fr.w / 2 + 0.22), F + 1.05, -6.52, 0.24, 0.06, 0.12, { rx: Math.PI / 2 });
    }
    // A pleated valance over it.
    w.k.mesh(g, drapeGeo(w, fr.w + 0.9, 0.22, 0.02, 0x3e5a3e), w.m.pattern, x, top + 0.02, -6.56, 1, 1, 1, { ry: Math.PI, shadow: false });
  }
  // The back windows: the bedroom's drapes, the kitchen's café curtain, the landing's bare.
  const [, bb, bk] = HER_WINDOWS.back;
  const bt = bb.y + bb.h + 0.15;
  for (const s of [-1, 1]) w.k.mesh(g, drapeGeo(w, 0.36, bt - F - 0.32, 0.03, 0x9a6a64), w.m.pattern, X(bb.x) + s * (bb.w / 2 + 0.2), (F + 0.3 + bt) / 2, -19.6, 1, 1, 1, { shadow: false });
  w.add(g, 'metal', 'rod', 0x9a8450, X(bb.x), bt, -19.6, 0.02, 0.02, bb.w + 0.7, { ry: Math.PI / 2 });
  w.k.mesh(g, drapeGeo(w, bk.w + 0.06, bk.h * 0.5, 0.012, 0xd8d0b0), w.m.pattern, X(bk.x), bk.y + bk.h * 0.28, -19.62, 1, 1, 1, { shadow: false });
  w.add(g, 'metal', 'rod', 0x9a8450, X(bk.x), bk.y + bk.h * 0.53, -19.63, 0.01, 0.01, bk.w + 0.1, { ry: Math.PI / 2 });
  for (const h of [bb, bk]) w.tbox(g, w.m.furniture, 0xd8d0c0, h.w + 0.2, 0.04, 0.14, 2, X(h.x), h.y - 0.02, -19.63);
  radiator(w, g, X(35.4), -19.58);
  radiator(w, g, X(46.6), -19.58);
}

/** A cast-iron column radiator: its sections (rounded), the pipes. */
function radiator(w: WKit, g: THREE.Group, x: number, z: number): void {
  const col = 0x8a8478;
  const dz = z > -13 ? -1 : 1;
  for (let i = 0; i < 10; i++) {
    const sx = x - 0.45 + i * 0.1;
    w.add(g, 'metal', 'cyl', col, sx, F + 0.4, z + dz * 0.1, 0.07, 0.58, 0.07);
    w.add(g, 'metal', 'ball', col, sx, F + 0.69, z + dz * 0.1, 0.07, 0.05, 0.07);
    w.add(g, 'metal', 'ball', col, sx, F + 0.11, z + dz * 0.1, 0.07, 0.05, 0.07);
  }
  for (const y of [F + 0.14, F + 0.66]) w.add(g, 'metal', 'rod', col, x, y, z + dz * 0.1, 0.04, 0.04, 1.0, { ry: Math.PI / 2 });
  for (const s of [-1, 1]) w.add(g, 'metal', 'box', col, x + s * 0.42, F + 0.04, z + dz * 0.1, 0.05, 0.08, 0.12);
  w.add(g, 'metal', 'cyl6', 0x6a6458, x + 0.55, F + 0.2, z + dz * 0.1, 0.04, 0.4, 0.04);
}

// ---------------------------------------------------------------- turned things (lathe profiles: radius, height)

const ROSE: [number, number][] = [
  [0.0, -0.001],
  [0.26, -0.001],
  [0.25, -0.02],
  [0.18, -0.035],
  [0.1, -0.04],
  [0.04, -0.07],
  [0.0, -0.075],
];
const PENDANT: [number, number][] = [
  [0.02, 0.14],
  [0.05, 0.12],
  [0.16, 0.04],
  [0.2, -0.02],
  [0.17, -0.07],
  [0.08, -0.1],
  [0.0, -0.105],
];
const LAMP_BASE: [number, number][] = [
  [0.0, 0.0],
  [0.09, 0.0],
  [0.09, 0.02],
  [0.05, 0.05],
  [0.07, 0.14],
  [0.09, 0.22],
  [0.06, 0.3],
  [0.02, 0.33],
  [0.015, 0.45],
  [0.0, 0.45],
];
const SHADE: [number, number][] = [
  [0.2, 0.0],
  [0.19, 0.02],
  [0.12, 0.24],
  [0.11, 0.25],
];
const VASE: [number, number][] = [
  [0.0, 0.0],
  [0.05, 0.0],
  [0.075, 0.06],
  [0.07, 0.14],
  [0.035, 0.22],
  [0.04, 0.26],
  [0.03, 0.26],
];
const CUP: [number, number][] = [
  [0.0, 0.0],
  [0.025, 0.0],
  [0.04, 0.05],
  [0.042, 0.06],
  [0.038, 0.06],
];
const SAUCER: [number, number][] = [
  [0.0, 0.0],
  [0.05, 0.0],
  [0.075, 0.012],
  [0.072, 0.014],
];
const LEG: [number, number][] = [
  [0.0, 0.0],
  [0.016, 0.0],
  [0.022, 0.05],
  [0.018, 0.12],
  [0.026, 0.2],
  [0.02, 0.3],
  [0.028, 0.38],
  [0.0, 0.4],
];
const POT: [number, number][] = [
  [0.0, 0.0],
  [0.11, 0.0],
  [0.12, 0.02],
  [0.12, 0.13],
  [0.11, 0.15],
  [0.0, 0.15],
];

function latheGeo(w: WKit, key: string, profile: [number, number][], seg: number, colour: number): THREE.BufferGeometry {
  const cache = (w as unknown as { cache: Map<string, THREE.BufferGeometry> }).cache;
  const id = `lathe|${key}|${colour}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const g = w.bag.track(tint(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg), colour));
  cache.set(id, g);
  return g;
}

/** A table lamp: a turned brass or china base, a pleated parchment shade (unlit: only the police's lamp is on). */
function tableLamp(w: WKit, g: THREE.Group, x: number, y: number, z: number, base = 0x9a8450): void {
  w.k.mesh(g, latheGeo(w, 'lampBase', LAMP_BASE, 14, base), w.m.metal, x, y, z, 1, 1, 1, { shadow: false });
  w.k.mesh(g, latheGeo(w, 'shade', SHADE, 20, 0xd8c8a0), w.m.paint, x, y + 0.36, z, 1, 1, 1, { shadow: false });
  w.add(g, 'metal', 'cyl6', 0x9a8450, x + 0.06, y + 0.32, z, 0.004, 0.1, 0.004);
}

/** A small turned table: a round top with a moulded edge, three legs, a shelf low down. */
function sideTable(w: WKit, g: THREE.Group, x: number, z: number, r = 0.24, h = 0.62): void {
  w.add(g, 'paint', 'cyl20', P.walnut, x, F + h - 0.015, z, r * 2, 0.03, r * 2);
  w.add(g, 'paint', 'ring', 0x3a2216, x, F + h - 0.03, z, r * 2, r * 2, 0.15, { rx: Math.PI / 2 });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    w.k.mesh(g, latheGeo(w, 'leg', LEG, 8, P.walnut), w.m.paint, x + Math.cos(a) * r * 0.7, F, z + Math.sin(a) * r * 0.7, 1, (h - 0.03) / 0.4, 1, { shadow: false });
  }
  w.add(g, 'paint', 'cyl20', P.walnut, x, F + 0.18, z, r * 1.5, 0.02, r * 1.5);
}

/** A framed photograph standing on its strut (a sepia portrait from the atlas), turned ry. */
function standingFrame(w: WKit, g: THREE.Group, x: number, y: number, z: number, ry: number, key: 'print' | 'picture' = 'picture', s = 1): void {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  g.add(p);
  w.add(p, 'metal', 'box', 0x9a7a3a, 0, 0.1 * s, 0, 0.16 * s, 0.2 * s, 0.012, { rx: -0.12 });
  w.sign(p, key, 0.12 * s, 0.15 * s, 0, 0.1 * s, 0.008, 0, -0.12);
  w.add(p, 'metal', 'box', 0x3a2a1a, 0, 0.08 * s, -0.05 * s, 0.03, 0.16 * s, 0.01, { rx: 0.35 });
}

/** A picture on the wall from the rail (two cords), framed in gilt or walnut. */
function hungPicture(w: WKit, g: THREE.Group, x: number, y: number, z: number, ry: number, pw: number, ph: number, key: 'print' | 'picture', gilt = false): void {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  g.add(p);
  w.add(p, gilt ? 'metal' : 'paint', 'box', gilt ? 0x9a7a3a : 0x2a1a10, 0, 0, 0.02, pw + 0.1, ph + 0.1, 0.035);
  w.box(p, 0xd8d0bc, 0, 0, 0.038, pw + 0.02, ph + 0.02, 0.004);
  w.sign(p, key, pw - 0.06, ph - 0.06, 0, 0, 0.042, 0, 0);
  for (const s of [-1, 1]) w.strut(p, 'metal', 0x6a5a3a, [s * pw * 0.3, ph / 2 + 0.05, 0.02], [s * 0.05, ph / 2 + (F + 2.38 - y) - ph / 2, 0.01], 0.006);
}

// ---------------------------------------------------------------- her things

function foot(s: WhitlockSolid): { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; l: number; d: number; h: number } {
  const x0 = X(s.x0);
  const x1 = X(s.x1);
  return { x0, x1, z0: s.z0, z1: s.z1, cx: (x0 + x1) / 2, cz: (s.z0 + s.z1) / 2, l: x1 - x0, d: s.z1 - s.z0, h: s.y1 - s.y0 };
}

/**
 * The wardrobe: a hollow carcass of panels (seen from inside when he hides), two doors on its east face with a finger's
 * gap between them, her coats on the rail, a hatbox on the shelf. Panelled doors, a moulded cornice, bun feet.
 */
function wardrobe(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const t = 0.025;
  const wood = P.mahogany;
  const fx = f.x1 - 0.02;
  w.tbox(g, w.m.furniture, wood, t, f.h - 0.1, f.d, 2, f.x0 + t / 2, F + 0.05 + (f.h - 0.1) / 2, f.cz);
  for (const z of [f.z0 + t / 2, f.z1 - t / 2]) w.tbox(g, w.m.furniture, wood, f.l, f.h - 0.1, t, 2, f.cx, F + 0.05 + (f.h - 0.1) / 2, z);
  w.tbox(g, w.m.furniture, wood, f.l, t, f.d, 2, f.cx, F + f.h - 0.06, f.cz);
  w.tbox(g, w.m.furniture, wood, f.l, t, f.d, 2, f.cx, F + 0.1, f.cz);
  // The cornice: stepped out twice; the plinth on four bun feet.
  w.tbox(g, w.m.furniture, wood, f.l + 0.06, 0.06, f.d + 0.06, 2, f.cx, F + f.h - 0.03, f.cz);
  w.tbox(g, w.m.furniture, 0x3a1e12, f.l + 0.1, 0.03, f.d + 0.1, 2, f.cx, F + f.h + 0.005, f.cz);
  w.tbox(g, w.m.furniture, wood, f.l + 0.02, 0.06, f.d + 0.02, 2, f.cx, F + 0.08, f.cz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.add(g, 'paint', 'ball', 0x2a160e, f.cx + sx * (f.l / 2 - 0.06), F + 0.03, f.cz + sz * (f.d / 2 - 0.06), 0.08, 0.06, 0.08);
  const dh = f.h - 0.22;
  const dw = f.d / 2 - 0.02;
  for (const [i, z] of [f.z0 + dw / 2 + 0.005, f.z1 - dw / 2 - 0.005].entries()) {
    const door = new THREE.Group();
    const hingeZ = i === 0 ? f.z0 + 0.005 : f.z1 - 0.005;
    door.position.set(fx, F + 0.12, hingeZ);
    door.rotation.y = i === 0 ? -0.08 : 0.03;
    g.add(door);
    const zz = z - hingeZ;
    w.tbox(door, w.m.furniture, wood, t, dh, dw, 2, 0, dh / 2, zz);
    for (const [y, h] of [
      [0.45, 0.6],
      [1.3, 0.85],
    ] as const) {
      w.tbox(door, w.m.furniture, 0x3a2016, 0.012, h, dw - 0.14, 2, t / 2 + 0.006, y, zz);
      w.tbox(door, w.m.furniture, 0x5a3424, 0.01, h - 0.12, dw - 0.26, 2, t / 2 + 0.012, y, zz);
    }
    w.add(door, 'metal', 'ball', 0x9a8450, t / 2 + 0.03, 1.0, zz + (i === 0 ? dw / 2 - 0.06 : -dw / 2 + 0.06), 0.035, 0.035, 0.035);
  }
  // Inside: the rail, coats and dresses on their hangers, a hatbox, shoes.
  w.add(g, 'metal', 'rod', 0x8a7a50, f.cx, F + 1.75, f.cz, 0.02, 0.02, f.d - 0.06);
  const cols = [0x2a2a30, 0x5a3a30, 0x3a4a5a, 0x6a5a4a, 0x2e2622];
  for (let i = 0; i < 5; i++) {
    const z = f.z0 + 0.2 + i * 0.27;
    w.k.mesh(g, drapeGeo(w, 0.42, 1.15 - (i % 2) * 0.25, 0.02, cols[i]), w.m.pattern, f.cx - 0.02, F + 1.72 - (1.15 - (i % 2) * 0.25) / 2, z, 1, 1, 1, { ry: Math.PI / 2, shadow: false });
    w.add(g, 'metal', 'rod', 0x5a4a30, f.cx - 0.02, F + 1.72, z, 0.012, 0.012, 0.36);
  }
  w.add(g, 'paint', 'cyl20', 0x8a7a68, f.cx - 0.05, F + 1.95, f.cz - 0.3, 0.38, 0.22, 0.38);
  for (const z of [f.z0 + 0.3, f.z0 + 0.5]) w.add(g, 'paint', 'ball', 0x1a1210, f.cx + 0.1, F + 0.16, z, 0.25, 0.08, 0.1);
}

/** By the bed (the bed is a model): the nightstand with its lamp, her spectacles and a glass; a rug; a print over it. */
function bedside(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const frame = P.walnut;
  const nx = X(35.95);
  const nz = -19.35;
  // The nightstand: a cabinet with a drawer, a moulded top, short turned legs.
  w.tbox(g, w.m.furniture, frame, 0.48, 0.5, 0.42, 2, nx, F + 0.35, nz);
  w.tbox(g, w.m.furniture, 0x3a2216, 0.52, 0.025, 0.46, 2, nx, F + 0.61, nz);
  w.tbox(g, w.m.furniture, 0x5a3424, 0.42, 0.14, 0.01, 2, nx, F + 0.48, nz + 0.215);
  w.add(g, 'metal', 'ball', 0x9a8450, nx, F + 0.48, nz + 0.225, 0.03, 0.03, 0.03);
  for (const sx of [-0.2, 0.2]) for (const sz of [-0.17, 0.17]) w.k.mesh(g, latheGeo(w, 'leg', LEG, 8, frame), w.m.paint, nx + sx, F, nz + sz, 1, 0.25, 1, { shadow: false });
  tableLamp(w, g, nx - 0.1, F + 0.62, nz - 0.05, 0xe8e0d0);
  w.k.mesh(g, latheGeo(w, 'cup', CUP, 10, 0xb8c8c8), w.m.metal, nx + 0.12, F + 0.62, nz + 0.08, 0.9, 1.6, 0.9, { shadow: false });
  w.add(g, 'metal', 'ring', 0x6a5a3a, nx + 0.06, F + 0.63, nz + 0.13, 0.05, 0.05, 0.1, { rx: Math.PI / 2 });
  w.add(g, 'metal', 'ring', 0x6a5a3a, nx + 0.12, F + 0.63, nz + 0.13, 0.05, 0.05, 0.1, { rx: Math.PI / 2 });
  // A book on it, her place kept with a ribbon.
  w.signBox(g, 'books', nx - 0.02, F + 0.64, nz + 0.12, 0.16, 0.035, 0.22, { ry: 0.3 });
  // The rug beside the bed; a print over it.
  w.pattern(g, 'rug', 0xb8a8a0, 1.0, 1.9, X(35.8), F + 0.005, -17.4, 0, -Math.PI / 2);
  hungPicture(w, g, f.cx, F + 1.9, -19.68, 0, 0.6, 0.48, 'print', true);
}

/** On the dresser (a model): things lined up dead square, the brass frame face down at its spot; the mirror over it. */
function dresserTop(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + 0.865;
  const cz = -19.38;
  w.box(g, 0x3a2a1a, f.cx - 0.38, top + 0.02, cz, 0.2, 0.04, 0.06);
  w.box(g, 0x2a2420, f.cx - 0.38, top + 0.005, cz + 0.1, 0.16, 0.01, 0.03);
  w.tbox(g, w.m.furniture, 0x5a3a2a, 0.2, 0.09, 0.13, 2, f.cx - 0.12, top + 0.045, cz - 0.05);
  w.k.mesh(g, latheGeo(w, 'vase', VASE, 12, 0x8a9aa0), w.m.metal, f.cx + 0.35, top, cz - 0.08, 0.5, 0.5, 0.5, { shadow: false });
  const fr = WHITLOCK_SPOTS.frame;
  w.add(g, 'metal', 'box', 0x9a7a3a, fr.x, top + 0.008, cz + 0.06, 0.24, 0.016, 0.3);
  w.box(g, 0x3a2a1a, fr.x, top + 0.018, cz + 0.06, 0.2, 0.004, 0.26);
  // The mirror on the wall over it, in a moulded frame.
  w.box(g, 0x3a2016, f.cx, F + 1.62, -19.68, 0.8, 0.9, 0.035);
  w.add(g, 'metal', 'box', 0x6a7880, f.cx, F + 1.62, -19.66, 0.7, 0.8, 0.01);
  w.add(g, 'paint', 'rod', 0x2a140c, f.cx, F + 2.07, -19.66, 0.04, 0.04, 0.84, { ry: Math.PI / 2 });
}

/** On her desk (a model): the blotter, the folders squared, papers, letters, the telephone, the inkstand, her bag. */
function deskTop(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + f.h;
  w.pattern(g, 'leather', 0x2e4a30, 0.7, 0.42, f.cx - 0.25, top + 0.003, f.cz - 0.02, 0, -Math.PI / 2);
  const fd = WHITLOCK_SPOTS.folders;
  for (let i = 0; i < 4; i++) w.signBox(g, 'folder', fd.x - 0.15, top + 0.012 + i * 0.012, f.cz + 0.02, 0.32, 0.01, 0.24, {});
  w.sign(g, 'folder', 0.32, 0.24, fd.x + 0.25, top + 0.006, f.cz - 0.02, 0.25, -Math.PI / 2);
  w.sign(g, 'papers', 0.21, 0.29, fd.x + 0.25, top + 0.012, f.cz + 0.02, 0.1, -Math.PI / 2);
  w.sign(g, 'letters', 0.2, 0.12, f.cx - 0.6, top + 0.006, f.cz + 0.1, -0.2, -Math.PI / 2);
  // The telephone: a cradle phone, its handset on the hooks, the cord.
  const px = f.cx - 0.68;
  const pz = f.cz - 0.05;
  w.k.mesh(g, latheGeo(w, 'phone', [[0, 0], [0.07, 0], [0.065, 0.05], [0.04, 0.09], [0, 0.1]], 12, 0x0e0e0e), w.m.metal, px, top, pz, 1.2, 1, 1, { shadow: false });
  w.add(g, 'metal', 'rod', 0x0e0e0e, px, top + 0.125, pz, 0.035, 0.035, 0.2, { ry: Math.PI / 2 });
  for (const sx of [-1, 1]) w.add(g, 'metal', 'ball', 0x0e0e0e, px + sx * 0.1, top + 0.12, pz, 0.05, 0.04, 0.05);
  w.add(g, 'metal', 'cyl20', 0xd8d0c0, px, top + 0.1, pz + 0.035, 0.06, 0.01, 0.06, { rx: Math.PI / 2 - 0.5 });
  w.rope(g, [px - 0.08, top + 0.03, pz], [px - 0.2, top + 0.005, pz + 0.12], 0.04, 0.006, 0x0e0e0e);
  // The inkstand and pen; a stethoscope coiled by the papers; three medical books, one open.
  w.add(g, 'metal', 'box', 0x9a8450, f.cx + 0.05, top + 0.015, f.cz + 0.17, 0.2, 0.03, 0.08);
  w.add(g, 'metal', 'cyl', 0x1a1a2a, f.cx + 0.0, top + 0.05, f.cz + 0.17, 0.05, 0.05, 0.05);
  w.add(g, 'metal', 'rod', 0x1a1a1a, f.cx + 0.08, top + 0.045, f.cz + 0.17, 0.01, 0.01, 0.13, { ry: 0.5 });
  w.add(g, 'paint', 'ring', 0x1a1a1a, f.cx + 0.4, top + 0.008, f.cz - 0.12, 0.16, 0.16, 0.1, { rx: Math.PI / 2 });
  w.add(g, 'metal', 'cyl20', 0xb0b0b0, f.cx + 0.46, top + 0.01, f.cz - 0.12, 0.045, 0.01, 0.045);
  for (let i = 0; i < 3; i++) w.signBox(g, 'books', f.cx + 0.68, top + 0.025 + i * 0.05, f.cz + 0.12, 0.2, 0.048, 0.27, { ry: 0.1 * i - 0.1 });
  // Her doctor's bag on the floor by the desk, its clasp shut.
  const bx = f.x0 - 0.3;
  const bz = f.cz - 0.35;
  w.add(g, 'paint', 'cyl20', 0x2a1a12, bx, F + 0.16, bz, 0.42, 0.3, 0.22, { rx: 0, rz: Math.PI / 2 });
  w.box(g, 0x2a1a12, bx, F + 0.1, bz, 0.42, 0.2, 0.22);
  w.add(g, 'metal', 'box', 0x9a8450, bx, F + 0.3, bz, 0.4, 0.015, 0.02);
  w.add(g, 'paint', 'ring', 0x1a100a, bx, F + 0.34, bz, 0.16, 0.12, 0.1, { rx: 0 });
  // A waste basket, empty (they took what was in it).
  w.k.mesh(g, latheGeo(w, 'basket', [[0, 0], [0.12, 0], [0.15, 0.3], [0.145, 0.3]], 14, 0x6a5a40), w.m.paint, f.x1 + 0.2, F, f.cz - 0.2, 1, 1, 1, { shadow: false });
}

/** At the sofa's end (the sofa is a model): a turned lamp table with her lamp, an ashtray, a book face down. */
function sofaEnd(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const tx = f.x0 - 0.05;
  sideTable(w, g, tx, f.cz, 0.22, 0.6);
  tableLamp(w, g, tx, F + 0.6, f.cz - 0.02);
  w.k.mesh(g, latheGeo(w, 'saucer', SAUCER, 12, 0x6a6a60), w.m.metal, tx + 0.12, F + 0.6, f.cz + 0.1, 1, 1, 1, { shadow: false });
  // A cushion squared on the sofa (the crew); a throw folded over its back.
  w.patternBox(g, 'velvet', 0xb8a060, f.cx - 0.75, F + 0.62, f.cz + 0.12, 0.36, 0.34, 0.12, { rx: -0.2 });
  w.k.mesh(g, drapeGeo(w, 0.6, 0.5, 0.01, 0x8a5a4a), w.m.pattern, f.cx + 0.6, F + 0.62, f.cz + 0.48, 1, 1, 1, { rx: -0.3, ry: Math.PI, shadow: false });
}

/** Along the bookcases (models): a library ladder hook rail, a few books lying on top, a bust of Hippocrates. */
function shelves(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + 2.0;
  for (let i = 0; i < 3; i++) w.signBox(g, 'books', X(30.55), top + 0.03 + i * 0.05, f.cz + 0.6 - i * 0.04, 0.24, 0.05, 0.3, { ry: 0.08 * i });
  w.k.mesh(g, latheGeo(w, 'plinth', [[0, 0], [0.07, 0], [0.07, 0.04], [0.05, 0.06], [0.05, 0.1], [0, 0.1]], 10, 0xd8d4c8), w.m.paint, X(30.55), top, f.cz - 0.9, 1, 1, 1, { shadow: false });
  w.add(g, 'paint', 'ball', 0xd8d4c8, X(30.55), top + 0.2, f.cz - 0.9, 0.12, 0.16, 0.13);
  w.add(g, 'paint', 'ball', 0xd8d4c8, X(30.55), top + 0.12, f.cz - 0.9, 0.18, 0.08, 0.12);
  // Books stacked on the floor at the end, the ones that did not fit.
  for (let i = 0; i < 5; i++) w.signBox(g, 'books', X(30.62), F + 0.03 + i * 0.055, f.z1 + 0.32, 0.22, 0.05, 0.3, { ry: 0.15 * Math.sin(i * 2.1) });
}

/** The counter beside the sink (a model): its cupboards, the enamel top, a bread box, the kettle on the range. */
function counter(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + f.h;
  const cream = 0xd8d0b8;
  // The cupboard between the sink and the range (x 44.1..45.0).
  const cx0 = X(44.12);
  const cx1 = f.x1;
  const cl = cx1 - cx0;
  const ccx = (cx0 + cx1) / 2;
  w.box(g, cream, ccx, F + (f.h - 0.05) / 2, f.cz, cl, f.h - 0.05, f.d - 0.02);
  w.box(g, 0xc8c0a8, ccx, F + 0.42, f.z1 + 0.002, cl - 0.06, 0.6, 0.01);
  w.box(g, 0xc8c0a8, ccx, F + 0.8, f.z1 + 0.002, cl - 0.06, 0.12, 0.01);
  w.add(g, 'metal', 'box', 0x8a8a84, ccx + 0.25, F + 0.6, f.z1 + 0.012, 0.02, 0.08, 0.02);
  w.add(g, 'metal', 'box', 0x8a8a84, ccx, F + 0.8, f.z1 + 0.012, 0.1, 0.02, 0.02);
  w.box(g, 0x1a1a18, ccx, F + 0.04, f.z1 - 0.04, cl, 0.08, 0.02);
  w.add(g, 'metal', 'box', 0xe0e0d8, ccx, top - 0.025, f.cz, cl + 0.02, 0.05, f.d + 0.02);
  // A bread box on it, a jar of flour, the cup upside down.
  w.add(g, 'metal', 'cyl20', 0xc8c0b0, ccx, top + 0.12, f.cz - 0.08, 0.38, 0.24, 0.26, { rx: Math.PI / 2 });
  w.k.mesh(g, latheGeo(w, 'jar', POT, 12, 0xc8d0c8), w.m.metal, ccx + 0.3, top, f.cz + 0.1, 0.4, 1.0, 0.4, { shadow: false });
  // The butter knife, at its spot on the drainboard's edge.
  const k = WHITLOCK_SPOTS.knife;
  const kt = F + 0.905;
  w.add(g, 'metal', 'box', P.chrome, k.x, kt + 0.006, f.z1 - 0.12, 0.2, 0.006, 0.02, { ry: 0.3 });
  w.box(g, 0xd8c8a0, k.x + 0.1, kt + 0.008, f.z1 - 0.1, 0.07, 0.01, 0.025, { ry: 0.3 });
  w.k.mesh(g, latheGeo(w, 'cup', CUP, 10, 0xe0e0d8), w.m.paint, k.x - 0.2, kt + 0.06, f.cz, 1, -1, 1, { shadow: false });
  // The kettle on the range, a pan.
  const rx = X(45.62);
  w.k.mesh(g, latheGeo(w, 'kettle', [[0, 0], [0.1, 0], [0.11, 0.06], [0.09, 0.15], [0.04, 0.19], [0.02, 0.21], [0, 0.21]], 14, 0x9a9a94), w.m.metal, rx - 0.17, F + 0.92, -19.25, 1, 1, 1, { shadow: false });
  w.add(g, 'metal', 'rod', 0x1a1a1a, rx - 0.17, F + 1.17, -19.25, 0.02, 0.02, 0.14, { ry: Math.PI / 2 });
  w.k.mesh(g, latheGeo(w, 'pan', [[0, 0], [0.11, 0], [0.12, 0.07], [0.115, 0.07]], 14, 0x4a4a48), w.m.metal, rx + 0.17, F + 0.92, -19.12, 1, 1, 1, { shadow: false });
  w.add(g, 'metal', 'rod', 0x1a1a1a, rx + 0.17, F + 0.98, -18.92, 0.025, 0.02, 0.2);
  // A shelf on the wall over it: plates on edge, tins, a clock.
  w.tbox(g, w.m.furniture, cream, 2.8, 0.03, 0.22, 2, X(43.6), F + 1.75, -19.58);
  for (let i = 0; i < 6; i++) w.add(g, 'paint', 'cyl', 0xe8e4d8, X(42.45) + i * 0.09, F + 1.88, -19.6, 0.22, 0.015, 0.22, { rx: Math.PI / 2 - 0.15 });
  for (let i = 0; i < 4; i++) w.add(g, 'metal', 'cyl', [0x7a2a1a, 0x3a5a3a, 0x8a7a3a, 0x3a3a5a][i], X(43.4) + i * 0.3, F + 1.84, -19.58, 0.14, 0.16, 0.14);
}

/** Her kitchen table (a model): the cup and saucer, the sugar bowl, the morning paper folded. */
function table(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + 0.765;
  w.k.mesh(g, latheGeo(w, 'saucer', SAUCER, 12, 0xe8e4d8), w.m.paint, f.cx - 0.2, top, f.cz, 1, 1, 1, { shadow: false });
  w.k.mesh(g, latheGeo(w, 'cup', CUP, 10, 0xe8e4d8), w.m.paint, f.cx - 0.2, top + 0.014, f.cz, 1, 1, 1, { shadow: false });
  w.k.mesh(g, latheGeo(w, 'sugar', POT, 12, 0xe8e4d8), w.m.paint, f.cx + 0.12, top, f.cz - 0.1, 0.5, 0.6, 0.5, { shadow: false });
  w.sign(g, 'newspaper', 0.36, 0.25, f.cx + 0.25, top + 0.004, f.cz + 0.18, 0.2, -Math.PI / 2);
}

/** The living room's middle: the low table and what is on it, the dining table's vase of dead roses, the rugs. */
function living(w: WKit, g: THREE.Group): void {
  // The low table before the sofa: a bevelled top on four turned legs, a shelf.
  const tx = X(35.2);
  const tz = -10.1;
  w.tbox(g, w.m.furniture, P.walnut, 1.0, 0.035, 0.5, 2, tx, F + 0.44, tz);
  w.tbox(g, w.m.furniture, 0x3a2216, 1.04, 0.015, 0.54, 2, tx, F + 0.42, tz);
  w.tbox(g, w.m.furniture, P.walnut, 0.86, 0.02, 0.38, 2, tx, F + 0.12, tz);
  for (const sx of [-0.44, 0.44]) for (const sz of [-0.2, 0.2]) w.k.mesh(g, latheGeo(w, 'leg', LEG, 8, P.walnut), w.m.paint, tx + sx, F, tz + sz, 1, 1.03, 1, { shadow: false });
  // On it: her cup gone cold on its saucer, a magazine, the ashtray with a stub (not hers: the police's).
  w.k.mesh(g, latheGeo(w, 'saucer', SAUCER, 12, 0xe8e4d8), w.m.paint, tx - 0.25, F + 0.458, tz + 0.05, 1, 1, 1, { shadow: false });
  w.k.mesh(g, latheGeo(w, 'cup', CUP, 10, 0xe8e4d8), w.m.paint, tx - 0.25, F + 0.472, tz + 0.05, 1, 1, 1, { shadow: false });
  w.sign(g, 'newspaper', 0.3, 0.22, tx + 0.15, F + 0.46, tz, -0.15, -Math.PI / 2);
  w.k.mesh(g, latheGeo(w, 'saucer', SAUCER, 12, 0x5a5a52), w.m.metal, tx + 0.38, F + 0.458, tz - 0.12, 1, 1.4, 1, { shadow: false });
  w.add(g, 'paint', 'cyl6', 0xd8d0c0, tx + 0.4, F + 0.475, tz - 0.12, 0.012, 0.05, 0.012, { rz: Math.PI / 2 });
  // The rug under the sofa and the wingback; her knitting in its basket by the chair.
  w.pattern(g, 'rug', 0xa89080, 3.4, 2.4, X(34.4), F + 0.005, -9.8, 0, -Math.PI / 2);
  w.k.mesh(g, latheGeo(w, 'basket', [[0, 0], [0.14, 0], [0.17, 0.2], [0.165, 0.2]], 14, 0x8a6a40), w.m.paint, X(32.2), F, -11.1, 1, 1, 1, { shadow: false });
  for (const [dx, dz, c] of [
    [0.05, 0.03, 0x8a3a3a],
    [-0.06, -0.02, 0x3a4a6a],
  ] as const)
    w.add(g, 'paint', 'ball', c, X(32.2) + dx, F + 0.2, -11.1 + dz, 0.11, 0.1, 0.11);
  w.add(g, 'metal', 'cyl6', 0x9a9a94, X(32.22), F + 0.26, -11.1, 0.008, 0.3, 0.008, { rz: 0.5 });
  // The dining table (a model): a runner, the vase of roses gone brown, two candlesticks.
  const dx = X(44.0);
  const dz = -10.6;
  const dt = F + 0.765;
  w.pattern(g, 'quilt', 0xe8e0d0, 0.32, 1.0, dx, dt + 0.002, dz, Math.PI / 2, -Math.PI / 2);
  w.k.mesh(g, latheGeo(w, 'vase', VASE, 12, 0xd8d8e0), w.m.metal, dx, dt, dz, 1, 1, 1, { shadow: false });
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9;
    const top: [number, number, number] = [dx + Math.cos(a) * 0.1, dt + 0.42 + 0.04 * Math.sin(i * 3), dz + Math.sin(a) * 0.08];
    w.strut(g, 'paint', 0x3a4a2a, [dx, dt + 0.24, dz], top, 0.008);
    // The heads hang, dried.
    w.add(g, 'paint', 'ball', 0x4a2a1e, top[0] + Math.cos(a) * 0.03, top[1] - 0.02, top[2] + Math.sin(a) * 0.03, 0.05, 0.045, 0.05);
  }
  w.add(g, 'paint', 'ball', 0x4a2a1e, dx + 0.12, dt + 0.01, dz + 0.1, 0.03, 0.01, 0.025);
  w.add(g, 'paint', 'ball', 0x5a3a2a, dx - 0.14, dt + 0.008, dz - 0.04, 0.025, 0.008, 0.03);
  for (const sx of [-0.4, 0.4]) {
    w.k.mesh(g, latheGeo(w, 'candle', [[0, 0], [0.05, 0], [0.04, 0.02], [0.015, 0.04], [0.02, 0.18], [0.03, 0.2], [0, 0.2]], 10, 0x9a8450), w.m.metal, dx + sx, dt, dz, 1, 1, 1, { shadow: false });
    w.add(g, 'paint', 'cyl6', 0xe8e0d0, dx + sx, dt + 0.27, dz, 0.022, 0.14, 0.022);
  }
  w.pattern(g, 'rug', 0x9a8878, 2.4, 1.9, dx, F + 0.004, dz, Math.PI / 2, -Math.PI / 2);
  // On the radio cabinet (a model): two framed photographs, a dish for keys.
  standingFrame(w, g, X(43.3), F + 0.95, -6.52, Math.PI + 0.2, 'picture');
  standingFrame(w, g, X(43.72), F + 0.95, -6.5, Math.PI - 0.15, 'print', 0.8);
  // Pictures from the rail round the room.
  hungPicture(w, g, X(32.6), F + 1.7, -6.33, Math.PI, 0.5, 0.62, 'print', true);
  hungPicture(w, g, X(49.68), F + 1.75, -10.4, -Math.PI / 2, 0.8, 0.6, 'picture');
  hungPicture(w, g, X(30.32), F + 2.15, -7.4, Math.PI / 2, 0.4, 0.3, 'print', true);
}

/** The bedroom's own small things: a stool at the vanity, her brush and scent bottles on it, a hatbox. */
function bedroom(w: WKit, g: THREE.Group): void {
  const vx = X(41.0);
  const vz = -16.3;
  w.k.mesh(g, latheGeo(w, 'stool', [[0, 0.42], [0.2, 0.42], [0.21, 0.4], [0.2, 0.34], [0, 0.34]], 16, 0x8a5a5a), w.m.pattern, vx, F, vz, 1, 1, 1, { shadow: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    w.k.mesh(g, latheGeo(w, 'leg', LEG, 8, P.walnut), w.m.paint, vx + Math.cos(a) * 0.13, F, vz + Math.sin(a) * 0.13, 1, 0.85, 1, { shadow: false });
  }
  const top = F + 0.76;
  const fx = X(41.55);
  for (const [dz, h, c] of [
    [-0.3, 0.6, 0xc8d8e0],
    [-0.2, 0.45, 0xd8c0c8],
    [-0.1, 0.5, 0xd0d8c0],
  ] as const)
    w.k.mesh(g, latheGeo(w, 'vase', VASE, 10, c), w.m.metal, fx, top, vz + dz, 0.4, h, 0.4, { shadow: false });
  w.box(g, 0x3a2a1a, fx, top + 0.02, vz + 0.25, 0.06, 0.04, 0.2);
  w.add(g, 'metal', 'cyl20', 0x9a8450, fx, top + 0.01, vz + 0.05, 0.12, 0.02, 0.12);
  // A hatbox on the floor beside the wardrobe.
  w.add(g, 'paint', 'cyl20', 0x8a6a5a, X(34.8), F + 0.13, -14.6, 0.42, 0.26, 0.42);
  w.add(g, 'paint', 'cyl20', 0x6a4a3a, X(34.8), F + 0.27, -14.6, 0.44, 0.04, 0.44);
}

/** The kitchen's: a clock over the door, the calendar, a dish towel on the range's rail, a broom in the corner. */
function kitchen(w: WKit, g: THREE.Group): void {
  w.add(g, 'paint', 'cyl20', 0xe8e0d0, X(44.3), F + 2.0, -14.16, 0.28, 0.04, 0.28, { rx: Math.PI / 2 });
  w.add(g, 'metal', 'ring', 0x3a3020, X(44.3), F + 2.0, -14.18, 0.28, 0.28, 0.2);
  w.add(g, 'metal', 'box', 0x1a1a1a, X(44.3), F + 2.03, -14.19, 0.008, 0.08, 0.004, { rz: 0.4 });
  w.add(g, 'metal', 'box', 0x1a1a1a, X(44.32), F + 2.0, -14.19, 0.06, 0.006, 0.004, { rz: -0.2 });
  w.sign(g, 'calendar', 0.26, 0.38, X(48.2), F + 1.6, -14.14, Math.PI, 0);
  w.k.mesh(g, drapeGeo(w, 0.3, 0.42, 0.008, 0xd8d0c0), w.m.pattern, X(45.62), F + 0.72, -18.93, 1, 1, 1, { shadow: false });
  w.strut(g, 'paint', 0x8a6a40, [X(49.55), F, -14.4], [X(49.6), F + 1.3, -14.32], 0.03);
  w.add(g, 'paint', 'cone', 0x9a8a5a, X(49.55), F + 0.12, -14.4, 0.3, 0.25, 0.12);
}

/** The diploma, a picture on the partition, the landing's things: her life in small things. */
function smallThings(w: WKit, g: THREE.Group): void {
  const d = WHITLOCK_SPOTS.diploma;
  w.box(g, 0x2a1a10, d.x, F + 1.65, -6.33, 0.56, 0.44, 0.03);
  w.add(g, 'metal', 'box', 0x9a7a3a, d.x, F + 1.65, -6.345, 0.52, 0.4, 0.006);
  w.sign(g, 'diploma', 0.46, 0.34, d.x, F + 1.65, -6.352, Math.PI, 0);
  // A landscape on the partition.
  hungPicture(w, g, X(41.5), F + 1.75, -13.83, 0, 0.68, 0.56, 'picture', true);
  // A plant on the landing's sill, gone dry; an umbrella stand by her door, a mirror over a little shelf.
  w.k.mesh(g, latheGeo(w, 'pot', POT, 12, 0x7a4a2a), w.m.paint, X(31.6), HER_WINDOWS.back[0].y, -19.62, 0.8, 0.9, 0.8, { shadow: false });
  for (let i = 0; i < 5; i++) w.strut(g, 'paint', 0x5a4a2a, [X(31.6), HER_WINDOWS.back[0].y + 0.12, -19.62], [X(31.6) + Math.cos(i * 1.3) * 0.12, HER_WINDOWS.back[0].y + 0.32, -19.62 + Math.sin(i * 1.3) * 0.06], 0.008);
  w.k.mesh(g, latheGeo(w, 'umbrella', [[0, 0], [0.11, 0], [0.12, 0.55], [0.115, 0.55]], 14, 0x3a3a34), w.m.metal, X(30.68), F, -15.2, 1, 1, 1, { shadow: false });
  w.strut(g, 'paint', 0x1a1a1a, [X(30.68), F + 0.1, -15.2], [X(30.62), F + 0.85, -15.16], 0.025);
  w.add(g, 'paint', 'ring', 0x2a1a10, X(30.6), F + 0.88, -15.15, 0.1, 0.1, 0.15, { rx: Math.PI / 2 });
  w.tbox(g, w.m.furniture, P.walnut, 0.16, 0.025, 0.5, 2, X(30.38), F + 1.0, -16.0);
  w.box(g, 0x3a2016, X(30.32), F + 1.5, -16.0, 0.025, 0.6, 0.45);
  w.add(g, 'metal', 'box', 0x6a7880, X(30.335), F + 1.5, -16.0, 0.01, 0.52, 0.37);
  // Her coat on the rack by the door: a camel coat hung by its loop, the sleeves fallen in front.
  const cx = X(32.32);
  const cz = -19.05;
  w.k.mesh(g, drapeGeo(w, 0.46, 1.05, 0.03, 0x8a6a48), w.m.pattern, cx, F + 1.66 - 0.525, cz, 1, 1, 1, { ry: 0.3, shadow: false });
  w.add(g, 'paint', 'ball', 0x7a5a3a, cx, F + 1.62, cz - 0.03, 0.44, 0.12, 0.2, { ry: 0.3 });
  w.add(g, 'paint', 'cyl', 0x6a4c32, cx + 0.03, F + 1.62, cz + 0.02, 0.14, 0.08, 0.06, { ry: 0.3 });
}

/** The street's lamplight thrown up on the ceiling through the front windows; the moon on the bedroom floor. */
function glow(w: WKit, g: THREE.Group): void {
  const fr = HER_WINDOWS.front;
  for (const bx of fr.bays) {
    const k = Math.max(0.25, 1 - Math.abs(bx - 42) / 10);
    w.quad(g, w.m.pool, new THREE.Color(0x5a3c1c).multiplyScalar(k).getHex(), fr.w * 1.6, 2.4, X(bx), C - 0.01, -7.7, 0, Math.PI / 2);
  }
  const bb = HER_WINDOWS.back[1];
  w.quad(g, w.m.pool, 0x1c2430, 1.3, 1.8, X(bb.x), F + 0.008, -18.8, 0, -Math.PI / 2);
  // The reading lamp's warm pool spilling on the desk chair and the floor before the desk.
  w.quad(g, w.m.pool, 0x3a2410, 2.2, 1.8, X(47.4), F + 0.006, -8.0, 0, -Math.PI / 2);
}

// ---------------------------------------------------------------- the rug, the board, the notebook

function secrets(w: WKit, g: THREE.Group, parquet: THREE.Material): Rooms {
  const r = WHITLOCK_SPOTS.rug;
  const RW = 3.2;
  const RD = 2.3;
  // The scrubbed patch on the boards (paler, soft-edged: additive), under where the rug lies.
  w.quad(g, w.m.pool, 0x3a3226, 1.7, 1.2, r.x + 0.1, F + 0.002, r.z + 0.05, 0.2, -Math.PI / 2);
  // The rug as it lies, its fringes; and as he leaves it (slid back, its edge rolled over).
  const flat = new THREE.Group();
  flat.name = 'whitlock-rug';
  g.add(flat);
  w.pattern(flat, 'rug', 0xffffff, RW, RD, r.x, F + 0.007, r.z, 0, -Math.PI / 2);
  for (const sz of [-1, 1]) w.box(flat, 0xd8ccb0, r.x, F + 0.006, r.z + sz * (RD / 2 + 0.03), RW - 0.1, 0.004, 0.06);
  const moved = new THREE.Group();
  moved.name = 'whitlock-rug-moved';
  moved.visible = false;
  g.add(moved);
  const back = 1.35;
  w.pattern(moved, 'rug', 0xffffff, RW - back, RD, r.x - back / 2 - 0.3, F + 0.007, r.z + 0.1, 0.06, -Math.PI / 2, [PATTERN.rug[0], PATTERN.rug[1], (PATTERN.rug[2] * (RW - back)) / RW, PATTERN.rug[3]]);
  w.patternBox(moved, 'rug', 0xc8b8b0, r.x - 0.3 + (RW - back) / 2 - back / 2 + 0.02, F + 0.07, r.z + 0.1, 0.14, 0.14, RD, { ry: 0.06 }, 'cyl');
  for (const o of [flat, moved]) w.keep.push(o);
  // The slot under the board: dark inside, the notebook in it (hidden until the board is up).
  const sx0 = X(BOARD.x0);
  const sx1 = X(BOARD.x1);
  const scx = (sx0 + sx1) / 2;
  const scz = (BOARD.z0 + BOARD.z1) / 2;
  const sl = BOARD.z1 - BOARD.z0;
  const sw = sx1 - sx0;
  const depth = 0.14;
  const dark = 0x0c0806;
  w.quad(g, w.m.paint, dark, sw, sl, scx, F - depth, scz, 0, -Math.PI / 2);
  w.quad(g, w.m.paint, 0x1a120c, sl, depth, sx0, F - depth / 2, scz, Math.PI / 2);
  w.quad(g, w.m.paint, 0x1a120c, sl, depth, sx1, F - depth / 2, scz, -Math.PI / 2);
  w.quad(g, w.m.paint, 0x140e0a, sw, depth, scx, F - depth / 2, BOARD.z0, 0);
  w.quad(g, w.m.paint, 0x140e0a, sw, depth, scx, F - depth / 2, BOARD.z1, Math.PI);
  const notebook = new THREE.Group();
  notebook.name = 'whitlock-notebook';
  notebook.position.set(scx, F - depth + 0.012, scz + 0.1);
  g.add(notebook);
  w.pattern(notebook, 'leather', 0x5a2a1a, 0.11, 0.17, 0, 0.022, 0, 0.04, -Math.PI / 2);
  w.add(notebook, 'paint', 'box', 0x4a2216, 0, 0.011, 0, 0.115, 0.022, 0.175, { ry: 0.04 });
  w.add(notebook, 'paint', 'box', 0xd8d0b8, 0.004, 0.011, 0, 0.11, 0.016, 0.168, { ry: 0.04 });
  w.add(notebook, 'paint', 'box', 0x8a2a1a, -0.02, 0.023, 0.09, 0.008, 0.002, 0.04);
  notebook.visible = false;
  w.keep.push(notebook);
  // The board: one strip of the parquet, hinged at its north end, lifted by its south (its top shows its own strip).
  const board = new THREE.Group();
  board.name = 'whitlock-board';
  board.position.set(scx, F, BOARD.z1);
  g.add(board);
  const bgeo = new THREE.BoxGeometry(sw - 0.006, 0.025, sl - 0.006);
  bgeo.translate(scx, F - 0.0125, scz);
  parquetUv(bgeo);
  bgeo.translate(-scx, -F, -BOARD.z1);
  const strip = new THREE.Mesh(w.bag.track(bgeo), parquet);
  board.add(strip);
  w.keep.push(board);

  // The notebook is in the slot until the chapter hides it while the board is up (taken); putting the board down
  // remembers that, so lifting it again shows an empty slot.
  let present = true;
  let isUp = false;
  const setRug = (m: boolean): void => {
    flat.visible = !m;
    moved.visible = m;
  };
  const setBoard = (up: boolean): void => {
    if (isUp && !up) present = notebook.visible;
    isUp = up;
    board.rotation.x = up ? 1.15 : 0;
    notebook.visible = up && present;
  };
  return { setRug, setBoard, notebook };
}
