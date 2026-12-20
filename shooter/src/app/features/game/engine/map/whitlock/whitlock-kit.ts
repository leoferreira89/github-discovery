import * as THREE from 'three';
import type { ResourceBag } from '../kit';
import { DockKit, type Finish, groundGeo, type PlaceOpts, type Shape, tint } from '../dock/dock-kit';
import {
  barsTexture,
  brickTexture,
  cobblesTexture,
  farFrontTextures,
  leavesTexture,
  PATTERN,
  PATTERN_SIZE,
  patternTexture,
  type Rect,
  roofTexture,
  type RoomKey,
  ROOMS,
  roomSheetTexture,
  SIGN_SIZE,
  type SignKey,
  SIGNS,
  signTexture,
  slabsTexture,
  stoneTexture,
  tapeTexture,
  wallpaperTexture,
} from './whitlock-textures';

/**
 * What the Whitlock is built from: the dock's kit (its coloured unit shapes, paint / metal / glow, the planks), the
 * map's own tintable textures and materials, and the zones the scenery is sorted into as it is built. Each zone is a
 * named group, batched by material at the end (whitlock.ts) and shown or hidden as a whole by where the camera is: the
 * map folds back on itself as it climbs, so most of it is behind a wall from wherever he stands.
 *
 * Faces: a building's wall is built as a plane with its openings cut out (not a box), so windows are real recesses:
 * reveals, a painted sash, a stone sill and lintel, and behind the glass a fake room (interiors.ts: one draw for every
 * window of the map, with its parallax and its window life).
 */

/**
 * The zones. shell: always (masses, the ground, the front parapets, chimneys); street W/E: the avenue's dressing west
 * and east of x 34 (local); alley W/E: the alley's, the backs, the escape; roofLow: on the roofs; roofHigh: what shows
 * over the parapets (tanks, stairheads, aerials); rooms: her floor inside; beyond: the blocks round the map; far: the
 * skyline (out of the fog).
 */
export type ZoneId = 'shell' | 'streetW' | 'streetE' | 'alleyW' | 'alleyE' | 'roofLow' | 'roofHigh' | 'rooms' | 'beyond' | 'far';
export const ZONE_IDS: readonly ZoneId[] = ['shell', 'streetW', 'streetE', 'alleyW', 'alleyE', 'roofLow', 'roofHigh', 'rooms', 'beyond', 'far'];

/** Colours (linear-ish hex, as the dock's). */
export const P = {
  iron: 0x16181a,
  ironWorn: 0x24221f,
  steel: 0x4a4e52,
  chrome: 0x9a9a94,
  rubber: 0x0d0d0e,
  redBrick: 0x9a5a48,
  brownBrick: 0x7a5a48,
  buffBrick: 0xa89478,
  darkBrick: 0x5e4a42,
  limestone: 0xc8c0b0,
  granite: 0x8e8c88,
  sash: 0xcfc8b8,
  sashGreen: 0x2c3a30,
  sashDark: 0x2a2420,
  reveal: 0x4a3c34,
  revealStone: 0x6e6a62,
  tar: 0x6a6866,
  wood: 0x6a4a32,
  oak: 0x7a5a3a,
  mahogany: 0x4a2a1c,
  walnut: 0x3a281c,
  paintedWood: 0x8a8678,
  glass: 0x0a0e12,
  warm: 0xffb060,
  cream: 0xd8d0bc,
} as const;

/** Her floor's windows (local x, sill, width, height): the street front's and the back's (landing, bedroom, kitchen). */
export const HER_WINDOWS = {
  front: { bays: [31.9, 34.3, 38.7, 41.3, 45.7, 48.1], y: 11.4, w: 1.1, h: 1.6 },
  back: [
    { x: 31.6, y: 11.6, w: 0.7, h: 1.1 },
    { x: 39.4, y: 11.2, w: 1.1, h: 1.6 },
    { x: 46.6, y: 11.6, w: 1.0, h: 1.2 },
  ],
} as const;

/** Low-sided unit shapes (same unit sizes and orientations as the dock's). */
type LodShape = 'ball4' | 'ball6' | 'ring10' | 'cyl6' | 'cyl' | 'rod4' | 'rod6' | 'cone6' | 'disc8';
const LOD_BASES: Record<LodShape, () => THREE.BufferGeometry> = {
  ball4: () => new THREE.SphereGeometry(0.5, 6, 4),
  ball6: () => new THREE.SphereGeometry(0.5, 8, 6),
  ring10: () => new THREE.TorusGeometry(0.5, 0.08, 4, 10),
  cyl6: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cyl: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  rod4: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 4, 1, true).rotateX(Math.PI / 2),
  rod6: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6).rotateX(Math.PI / 2),
  cone6: () => new THREE.ConeGeometry(0.5, 1, 6),
  disc8: () => new THREE.CircleGeometry(0.5, 8),
};

export interface Hole {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/** How a window is dressed. */
export interface WinOpts {
  /** Room panel behind the glass, its brightness (dark ≈ 0.08, lit ≈ 1). */
  room?: RoomKey;
  bright?: number;
  /** Closed curtains lit from behind (their colour), or venetian blinds (1 half open, 2 shut). */
  curtain?: number;
  blinds?: 1 | 2;
  /** A figure standing behind the curtains (0..1 across), -1 nobody. */
  silhouette?: number;
  sash?: number;
  /** Panes across each sash (1, 2 or 3). */
  panes?: number;
  /** Stone sill, lintel ('flat', 'key' with a keystone, or none), the reveal's depth. */
  sill?: boolean;
  lintel?: 'flat' | 'key' | 'none';
  depth?: number;
  /** Where the fake room goes: the facades' batch, her floor's own (hidden when her rooms are shown), or none (open). */
  fake?: 'facade' | 'her' | 'none';
  /** The sash's inner face too (seen from inside her rooms). */
  inner?: boolean;
  stone?: number;
  reveal?: number;
}

export class WKit {
  readonly k: DockKit;
  readonly t;
  readonly m;
  readonly zones: Record<ZoneId, THREE.Group>;
  /** Window quads waiting for interiors.ts: the facades', and her floor's back windows'. */
  readonly windows = new THREE.Group();
  readonly herWindows = new THREE.Group();
  readonly keep: THREE.Object3D[] = [];
  readonly ground: THREE.Mesh[] = [];
  /** Puddles: x, y, z, length, width, turn. */
  readonly puddles: [number, number, number, number, number, number][] = [];
  private readonly cache = new Map<string, THREE.BufferGeometry>();
  private readonly windowMat: THREE.MeshStandardMaterial;

  constructor(
    readonly bag: ResourceBag,
    envMap: THREE.Texture | null,
    chainLink: THREE.Texture,
    readonly wet: THREE.Material,
  ) {
    this.k = new DockKit(bag, envMap, chainLink);
    const tr = <T extends { dispose(): void }>(x: T): T => bag.track(x);
    const far = farFrontTextures();
    this.t = {
      brick: tr(brickTexture()),
      stone: tr(stoneTexture()),
      slabs: tr(slabsTexture()),
      cobbles: tr(cobblesTexture()),
      roof: tr(roofTexture()),
      wallpaper: tr(wallpaperTexture()),
      pattern: tr(patternTexture()),
      signs: tr(signTexture()),
      tape: tr(tapeTexture()),
      rooms: tr(roomSheetTexture()),
      leaves: tr(leavesTexture()),
      bars: tr(barsTexture()),
      farMap: tr(far.map),
      farGlow: tr(far.emissive),
    };
    const std = (p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => tr(new THREE.MeshStandardMaterial({ envMap, vertexColors: true, ...p }));
    this.m = {
      paint: this.k.m.paint,
      metal: this.k.m.metal,
      glow: this.k.m.glow,
      far: this.k.m.far,
      brick: std({ map: this.t.brick, roughness: 0.88, envMapIntensity: 0.25 }),
      stone: std({ map: this.t.stone, roughness: 0.72, envMapIntensity: 0.35 }),
      slabs: std({ map: this.t.slabs, roughness: 0.42, envMapIntensity: 0.85 }),
      cobbles: std({ map: this.t.cobbles, roughness: 0.32, envMapIntensity: 0.95 }),
      roof: std({ map: this.t.roof, roughness: 0.82, envMapIntensity: 0.35 }),
      wood: std({ map: this.k.t.planks, roughness: 0.62, envMapIntensity: 0.3 }),
      wallpaper: std({ map: this.t.wallpaper, roughness: 0.88, envMapIntensity: 0.1 }),
      pattern: std({ map: this.t.pattern, roughness: 0.9, envMapIntensity: 0.1 }),
      sign: std({ map: this.t.signs, roughness: 0.6, envMapIntensity: 0.3 }),
      signLit: tr(new THREE.MeshBasicMaterial({ map: this.t.signs, vertexColors: true })),
      leaves: std({ map: this.t.leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.15 }),
      bars: std({ map: this.t.bars, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5, envMapIntensity: 0.5 }),
      tape: tr(new THREE.MeshStandardMaterial({ map: this.t.tape, side: THREE.DoubleSide, roughness: 0.5, envMap, envMapIntensity: 0.3 })),
      farFront: std({ map: this.t.farMap, emissiveMap: this.t.farGlow, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.9, envMapIntensity: 0.1 }),
      /** Soft additive light (pools, glints on glass, the street's light on her ceiling). */
      pool: tr(
        new THREE.MeshBasicMaterial({ map: this.k.t.glow, vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      ),
    };
    this.t.leaves.wrapS = this.t.leaves.wrapT = THREE.ClampToEdgeWrapping;
    this.windowMat = tr(new THREE.MeshStandardMaterial({ map: this.t.rooms }));
    this.zones = {} as Record<ZoneId, THREE.Group>;
    for (const id of ZONE_IDS) {
      const g = new THREE.Group();
      g.name = `whitlock-${id}`;
      this.zones[id] = g;
    }
  }

  // ---------------------------------------------------------------- placing

  /**
   * A coloured unit shape (the dock's), in a zone or a parent. Small round things get fewer sides (a door knob does not
   * need the dock's 140-triangle ball): nobody sees the difference, the triangle budget does.
   */
  add(p: THREE.Object3D, finish: Finish, shape: Shape, colour: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, o: PlaceOpts = {}, k = 1): THREE.Mesh {
    const across = Math.max(sx, sz);
    const big = Math.max(sx, sy, sz);
    let lod: LodShape | null = null;
    if (shape === 'ball') lod = big < 0.6 ? 'ball4' : 'ball6';
    else if (shape === 'ring' || shape === 'hoop') lod = 'ring10';
    else if (shape === 'cyl' && across < 0.35) lod = 'cyl6';
    else if (shape === 'cyl20' && across < 0.6) lod = 'cyl';
    else if (shape === 'rod') lod = Math.min(sx, sy) < 0.06 ? 'rod4' : 'rod6';
    else if (shape === 'cone' && across < 0.5) lod = 'cone6';
    else if (shape === 'disc' && across < 0.5) lod = 'disc8';
    if (!lod) return this.k.add(p, finish, shape, colour, x, y, z, sx, sy, sz, { shadow: false, ...o }, k);
    const mat = finish === 'paint' ? this.m.paint : finish === 'metal' ? this.m.metal : this.m.glow;
    const m = this.k.mesh(p, this.lodGeo(lod, colour, k), mat, x, y, z, sx, sy, sz, { shadow: false, ...o });
    if (finish === 'glow') m.castShadow = m.receiveShadow = false;
    return m;
  }

  private lodGeo(shape: LodShape, colour: number, k: number): THREE.BufferGeometry {
    const key = `lod|${shape}|${colour}|${k}`;
    let g = this.cache.get(key);
    if (!g) {
      g = this.bag.track(tint(LOD_BASES[shape](), colour, k));
      this.cache.set(key, g);
    }
    return g;
  }

  /** A box in paint. */
  box(p: THREE.Object3D, colour: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, o: PlaceOpts = {}): THREE.Mesh {
    return this.add(p, 'paint', 'box', colour, x, y, z, sx, sy, sz, o);
  }

  /** A box in iron. */
  iron(p: THREE.Object3D, x: number, y: number, z: number, sx: number, sy: number, sz: number, o: PlaceOpts = {}, colour: number = P.iron): THREE.Mesh {
    return this.add(p, 'metal', 'box', colour, x, y, z, sx, sy, sz, o);
  }

  /** A textured box (UVs in metres over `tile`), tinted. */
  tbox(p: THREE.Object3D, mat: THREE.Material, colour: number, w: number, h: number, d: number, tile: number, x: number, y: number, z: number, o: PlaceOpts = {}): THREE.Mesh {
    return this.k.mesh(p, this.k.sizedBox(w, h, d, tile, colour), mat, x, y, z, 1, 1, 1, { shadow: false, ...o });
  }

  /** A strut between two points (in `p`'s space). */
  strut(p: THREE.Object3D, finish: Finish, colour: number, a: readonly [number, number, number], b: readonly [number, number, number], w: number, h = w, shape: 'box' | 'rod' = 'box'): THREE.Mesh {
    const m = this.k.strut(p, finish, colour, a, b, w, h, shape);
    m.castShadow = false;
    return m;
  }

  /** A tinted plane `w` × `h` facing +z (turned by ry, tipped by rx), its UVs in metres over `tile` (0: 0..1). */
  quad(p: THREE.Object3D, mat: THREE.Material, colour: number, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0, tile = 0): THREE.Mesh {
    const key = tile ? `q|${w.toFixed(3)}|${h.toFixed(3)}|${tile}|${colour}` : `q1|${colour}`;
    let g = this.cache.get(key);
    if (!g) {
      const geo = new THREE.PlaneGeometry(1, 1);
      if (tile) {
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * h) / tile);
      }
      g = this.bag.track(tint(geo, colour));
      this.cache.set(key, g);
    }
    const m = this.k.mesh(p, g, mat, x, y, z, w, h, 1, { rx, ry, shadow: false });
    m.rotation.order = 'YXZ';
    return m;
  }

  /** A sign or paper from the atlas, `w` × `h`, facing +z turned by ry (tipped by rx: −π/2 lies it face up). */
  sign(p: THREE.Object3D, key: SignKey, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0, lit = false, colour = 0xffffff): THREE.Mesh {
    const id = `s|${key}|${colour}`;
    let g = this.cache.get(id);
    if (!g) {
      g = this.bag.track(tint(rectUv(new THREE.PlaneGeometry(1, 1), SIGNS[key], SIGN_SIZE), colour));
      this.cache.set(id, g);
    }
    const m = this.k.mesh(p, g, lit ? this.m.signLit : this.m.sign, x, y, z, w, h, 1, { rx, ry, shadow: false });
    m.rotation.order = 'YXZ';
    return m;
  }

  /** A box whose every face shows one rect of the atlas (a book, a folder, a board's edge). */
  signBox(p: THREE.Object3D, key: SignKey, x: number, y: number, z: number, sx: number, sy: number, sz: number, o: PlaceOpts = {}, colour = 0xffffff): THREE.Mesh {
    const id = `sb|${key}|${colour}`;
    let g = this.cache.get(id);
    if (!g) {
      g = this.bag.track(tint(rectUv(new THREE.BoxGeometry(1, 1, 1), SIGNS[key], SIGN_SIZE), colour));
      this.cache.set(id, g);
    }
    return this.k.mesh(p, g, this.m.sign, x, y, z, sx, sy, sz, { shadow: false, ...o });
  }

  /** A plane of the pattern sheet (the rug, the quilt...), `w` × `h`, facing +z (turned, tipped). */
  pattern(p: THREE.Object3D, key: keyof typeof PATTERN, colour: number, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0, part: Rect | null = null): THREE.Mesh {
    const r = part ?? PATTERN[key];
    const id = `p|${r.join(',')}|${colour}`;
    let g = this.cache.get(id);
    if (!g) {
      g = this.bag.track(tint(rectUv(new THREE.PlaneGeometry(1, 1), r, PATTERN_SIZE), colour));
      this.cache.set(id, g);
    }
    const m = this.k.mesh(p, g, this.m.pattern, x, y, z, w, h, 1, { rx, ry, shadow: false });
    m.rotation.order = 'YXZ';
    return m;
  }

  /** A box of the pattern sheet (all faces one rect): upholstery, a lamp shade. */
  patternBox(p: THREE.Object3D, key: keyof typeof PATTERN, colour: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, o: PlaceOpts = {}, shape: 'box' | 'cyl' = 'box'): THREE.Mesh {
    const id = `pb|${key}|${colour}|${shape}`;
    let g = this.cache.get(id);
    if (!g) {
      const base = shape === 'box' ? new THREE.BoxGeometry(1, 1, 1) : new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, true);
      g = this.bag.track(tint(rectUv(base, PATTERN[key], PATTERN_SIZE), colour));
      this.cache.set(id, g);
    }
    return this.k.mesh(p, g, this.m.pattern, x, y, z, sx, sy, sz, { shadow: false, ...o });
  }

  /** A level plane over x0..x1 × z0..z1 at y (world), UVs from the world origin over `tile`; walkable ones go in `ground`. */
  floor(p: THREE.Object3D, mat: THREE.Material, colour: number, x0: number, x1: number, z0: number, z1: number, y: number, tile: number, walk = false): THREE.Mesh {
    const g = this.bag.track(tint(groundGeo(x0, x1, z0, z1, tile).translate(0, y, 0), colour));
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    p.add(m);
    if (walk) {
      this.ground.push(m);
      this.keep.push(m);
    }
    return m;
  }

  /** A rope or wire sagging from a to b. */
  rope(p: THREE.Object3D, a: readonly [number, number, number], b: readonly [number, number, number], sag: number, r: number, colour: number, finish: Finish = 'paint'): THREE.Mesh {
    const m = this.k.rope(p, [a[0], a[1], a[2]], [b[0], b[1], b[2]], sag, r, colour, finish);
    m.castShadow = false;
    return m;
  }

  puddle(x: number, y: number, z: number, len: number, wid: number, turn = 0): void {
    this.puddles.push([x, y, z, len, wid, turn]);
  }

  // ---------------------------------------------------------------- windows

  /** A painted sash `w` × `h` facing +z: frame, meeting rail, `panes` lights across each sash (cut out of one plane). */
  sashGeo(w: number, h: number, panes: number, colour: number): THREE.BufferGeometry {
    const key = `sash|${w.toFixed(2)}|${h.toFixed(2)}|${panes}|${colour}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const f = Math.min(0.06, w * 0.06);
    const rail = 0.045;
    const bar = 0.022;
    const shape = new THREE.Shape([new THREE.Vector2(-w / 2, -h / 2), new THREE.Vector2(w / 2, -h / 2), new THREE.Vector2(w / 2, h / 2), new THREE.Vector2(-w / 2, h / 2)]);
    const half = (h - 2 * f - rail) / 2;
    const paneW = (w - 2 * f - (panes - 1) * bar) / panes;
    for (const y0 of [-h / 2 + f, -h / 2 + f + half + rail]) {
      for (let c = 0; c < panes; c++) {
        const x0 = -w / 2 + f + c * (paneW + bar);
        shape.holes.push(new THREE.Path([new THREE.Vector2(x0, y0), new THREE.Vector2(x0, y0 + half), new THREE.Vector2(x0 + paneW, y0 + half), new THREE.Vector2(x0 + paneW, y0)]));
      }
    }
    const g = this.bag.track(tint(new THREE.ShapeGeometry(shape), colour));
    this.cache.set(key, g);
    return g;
  }

  /** A fake room behind a window: a quad for interiors.ts, `w` × `h`, at a point of `p` (facing its +z). */
  fakeRoom(p: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, o: WinOpts, ry = 0, into: THREE.Group = this.windows): THREE.Mesh {
    let g = this.cache.get('fake');
    if (!g) {
      g = new THREE.PlaneGeometry(1, 1);
      // interiors.ts reads its UVs top-down (glTF's way).
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      this.bag.track(g);
      this.cache.set('fake', g);
    }
    const m = new THREE.Mesh(g, this.windowMat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.scale.set(w, h, 1);
    const room = ROOMS[o.room ?? 'parlour'];
    m.userData['interior'] = 1;
    m.userData['w'] = w;
    m.userData['h'] = h;
    m.userData['brightness'] = o.bright ?? 0.08;
    m.userData['depth'] = 1.6;
    m.userData['rect'] = [...room];
    if (o.curtain !== undefined) {
      const c = new THREE.Color(o.curtain);
      m.userData['curtain'] = [c.r, c.g, c.b];
    }
    if (o.blinds) m.userData['blinds'] = o.blinds;
    if (o.silhouette !== undefined) m.userData['silhouette'] = o.silhouette;
    p.add(m);
    p.updateWorldMatrix(true, true);
    into.attach(m);
    return m;
  }
}

/** Remaps a geometry's UVs (0..1) onto a rectangle of a sheet (pixels, top-left origin, the texture flipped). */
export function rectUv<G extends THREE.BufferGeometry>(g: G, r: Rect, size: number): G {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, (r[0] + u * r[2]) / size, 1 - (r[1] + (1 - v) * r[3]) / size);
  }
  uv.needsUpdate = true;
  return g;
}

/** Which way a wall faces (its outward normal). */
export type FaceDir = '+z' | '-z' | '+x' | '-x';

/**
 * One face of a building: a group turned so its +z is the outward normal and its x runs left to right as seen from
 * outside (u, metres from its left end), its y the height. Openings are queued with their dressing, then `wall` cuts
 * them out of the face. World coordinates in, local out.
 */
export class Face {
  readonly g = new THREE.Group();
  readonly holes: Hole[] = [];
  readonly len: number;
  private readonly sign: number;
  private readonly origin: number;

  constructor(
    readonly w: WKit,
    parent: THREE.Object3D,
    readonly dir: FaceDir,
    /** The face's extent along its axis (world x for ±z faces, z for ±x faces), and the plane it lies in. */
    a0: number,
    a1: number,
    c: number,
  ) {
    this.len = a1 - a0;
    const ry = dir === '+z' ? 0 : dir === '-z' ? Math.PI : dir === '+x' ? Math.PI / 2 : -Math.PI / 2;
    // u grows with the world axis on +z and -x faces, against it on -z and +x.
    this.sign = dir === '+z' || dir === '-x' ? 1 : -1;
    this.origin = this.sign > 0 ? a0 : a1;
    if (dir === '+z' || dir === '-z') this.g.position.set(this.origin, 0, c);
    else this.g.position.set(c, 0, this.origin);
    this.g.rotation.y = ry;
    parent.add(this.g);
  }

  /** A world coordinate along the face → u. */
  u(a: number): number {
    return (a - this.origin) * this.sign;
  }

  /** Cuts the queued openings out of the face (y0..y1 over its whole length), in a textured material. */
  wall(mat: THREE.Material, colour: number, y0: number, y1: number, tile = 4, u0 = 0, u1 = this.len, d = 0): THREE.Mesh {
    const shape = new THREE.Shape([new THREE.Vector2(u0, y0), new THREE.Vector2(u1, y0), new THREE.Vector2(u1, y1), new THREE.Vector2(u0, y1)]);
    for (const h of this.holes) {
      if (h.u0 < u0 - 0.01 || h.u1 > u1 + 0.01 || h.y0 < y0 - 0.01 || h.y1 > y1 + 0.01) continue;
      shape.holes.push(new THREE.Path([new THREE.Vector2(h.u0, h.y0), new THREE.Vector2(h.u0, h.y1), new THREE.Vector2(h.u1, h.y1), new THREE.Vector2(h.u1, h.y0)]));
    }
    const geo = new THREE.ShapeGeometry(shape);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    // Texture from the building's corner up from the ground, so courses line up across faces.
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, pos.getY(i) / tile);
    const m = new THREE.Mesh(this.w.bag.track(tint(geo, colour)), mat);
    m.position.z = d;
    m.castShadow = true;
    m.receiveShadow = true;
    this.g.add(m);
    return m;
  }

  /** An opening's reveals (jambs, head, sill), `depth` deep. */
  reveals(h: Hole, depth: number, colour: number, bottom = true): void {
    const w = this.w;
    const cw = h.u1 - h.u0;
    const ch = h.y1 - h.y0;
    const cu = (h.u0 + h.u1) / 2;
    const cy = (h.y0 + h.y1) / 2;
    w.quad(this.g, w.m.paint, colour, depth, ch, h.u0, cy, -depth / 2, Math.PI / 2);
    w.quad(this.g, w.m.paint, colour, depth, ch, h.u1, cy, -depth / 2, -Math.PI / 2);
    w.quad(this.g, w.m.paint, colour, cw, depth, cu, h.y1, -depth / 2, 0, Math.PI / 2);
    if (bottom) w.quad(this.g, w.m.paint, colour, cw, depth, cu, h.y0, -depth / 2, 0, -Math.PI / 2);
  }

  /** A sash window at world `a` (its centre along the face), sill at `y`, `w` × `h`. Returns its hole. */
  window(a: number, y: number, ww: number, hh: number, o: WinOpts = {}): Hole {
    const w = this.w;
    const u = this.u(a);
    const h: Hole = { u0: u - ww / 2, u1: u + ww / 2, y0: y, y1: y + hh };
    this.holes.push(h);
    const depth = o.depth ?? 0.18;
    this.reveals(h, depth, o.reveal ?? P.reveal);
    const stone = o.stone ?? P.limestone;
    const fake = o.fake ?? 'facade';
    if (fake !== 'none') w.fakeRoom(this.g, u, y + hh / 2, -depth + 0.02, ww, hh, o, 0, fake === 'her' ? w.herWindows : w.windows);
    const sash = w.sashGeo(ww, hh, o.panes ?? 1, o.sash ?? P.sash);
    w.k.mesh(this.g, sash, w.m.paint, u, y + hh / 2, -depth + 0.05, 1, 1, 1, { shadow: false });
    if (o.inner) w.k.mesh(this.g, sash, w.m.paint, u, y + hh / 2, -depth + 0.04, 1, 1, 1, { ry: Math.PI, shadow: false });
    if (o.sill !== false) {
      // The sill (9 cm proud, 7 cm thick): its top, its front and its underside; its ends are too small to matter.
      const sw = ww + 0.16;
      w.quad(this.g, w.m.stone, stone, sw, depth + 0.09, u, y + 0.005, -depth / 2 + 0.045, 0, -Math.PI / 2, 2);
      w.quad(this.g, w.m.stone, stone, sw, 0.07, u, y - 0.03, 0.09, 0, 0, 2);
      w.quad(this.g, w.m.stone, stone, sw, 0.09, u, y - 0.065, 0.045, 0, Math.PI / 2, 2);
    }
    const lintel = o.lintel ?? 'flat';
    if (lintel !== 'none') {
      // A shallow stone (5 cm proud): its face and its soffit; the ends and the top nobody sees.
      w.quad(this.g, w.m.stone, stone, ww + 0.26, 0.22, u, y + hh + 0.11, 0.05, 0, 0, 2);
      w.quad(this.g, w.m.stone, stone, ww + 0.26, 0.05, u, y + hh, 0.025, 0, Math.PI / 2, 2);
      if (lintel === 'key') w.tbox(this.g, w.m.stone, stone, 0.18, 0.3, 0.08, 2, u, y + hh + 0.14, 0.04);
    }
    return h;
  }

  /** An opening with nothing in it but its reveals (a door's recess, a passage). */
  opening(a: number, y: number, ww: number, hh: number, depth: number, colour: number = P.reveal, bottom = true): Hole {
    const u = this.u(a);
    const h: Hole = { u0: u - ww / 2, u1: u + ww / 2, y0: y, y1: y + hh };
    this.holes.push(h);
    this.reveals(h, depth, colour, bottom);
    return h;
  }

  /** A panelled door (one leaf or two) at the back of a recess `depth` deep, with a transom light over it. */
  door(a: number, y: number, ww: number, hh: number, o: { depth?: number; colour?: number; double?: boolean; transom?: boolean; glass?: boolean; reveal?: number } = {}): Hole {
    const w = this.w;
    const depth = o.depth ?? 0.25;
    const h = this.opening(a, y, ww, hh, depth, o.reveal ?? P.reveal);
    const u = this.u(a);
    const col = o.colour ?? 0x2a1e16;
    const th = o.transom ? 0.4 : 0;
    const dh = hh - th;
    const leaves = o.double ? 2 : 1;
    const lw = ww / leaves;
    for (let i = 0; i < leaves; i++) {
      const lu = h.u0 + lw * (i + 0.5);
      w.box(this.g, col, lu, y + dh / 2, -depth + 0.03, lw - 0.02, dh - 0.02, 0.05);
      // Panels: raised fields; the upper one glazed if asked.
      const pw = lw - 0.2;
      if (o.glass) w.add(this.g, 'metal', 'box', P.glass, lu, y + dh * 0.68, -depth + 0.06, pw, dh * 0.4, 0.01);
      else w.box(this.g, col, lu, y + dh * 0.7, -depth + 0.06, pw, dh * 0.34, 0.02);
      w.box(this.g, col, lu, y + dh * 0.27, -depth + 0.06, pw, dh * 0.3, 0.02);
      // Knob.
      const ku = o.double ? (i === 0 ? h.u0 + lw - 0.08 : h.u0 + lw + 0.08) : h.u0 + lw - 0.1;
      w.add(this.g, 'metal', 'ball', 0x9a8450, ku, y + 1.0, -depth + 0.08, 0.06, 0.06, 0.06);
    }
    if (th) {
      w.box(this.g, P.sashDark, u, y + dh, -depth + 0.04, ww, 0.06, 0.06);
      w.fakeRoom(this.g, u, y + dh + th / 2, -depth + 0.02, ww - 0.08, th - 0.08, { room: 'hall', bright: 0.25 });
    }
    return h;
  }
}
