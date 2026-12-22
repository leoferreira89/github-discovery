import type { Aabb, Surface, Vec2 } from '../../collision';

/**
 * Dock Seven (spec 0043), the second map: one straight strip, 205 m west to east and 22 m wide, the harbour along its
 * south side. Pure data (no three.js): the collision, the lamps, the zones and every spot the chapter uses. The dock
 * is built far east of Delancey (DOCK_X), in the same world, so neither is ever in the other's view (the camera's far
 * plane is 250 m, and the fog shuts long before that).
 *
 *   x → east (local 0..205)                                   z: -11 (the north wall) .. +11 (the quay's edge, water)
 *
 *   0        30         65            110            150           180        205
 *   │ GATE    │ CAR      │ CONTAINER    │ CRANE         │ WAREHOUSE   │ THE      │
 *   │ ROAD    │ PARK     │ LANES        │ APRON         │ SEVEN       │ PIER     │
 *   │  hut  gate  car    │  S-shaped    │  searchlight  │  the crate  │  boat    │
 *
 * Linear by design (the user's rule for every map after Delancey): one way on, each zone shut behind him.
 */

/** World x of the dock's west end. Delancey ends at about x 270; this is far past its fog and the far plane. */
export const DOCK_X = 600;
export const DOCK_LEN = 205;
/** Half the strip's width: the north wall at -DOCK_HALF, the quay's edge at +DOCK_HALF. */
export const DOCK_HALF = 11;

/** Local x → world x. */
export const dx = (x: number): number => DOCK_X + x;
const at = (x: number, z: number): Vec2 => ({ x: dx(x), z });

/** Camera yaws (and guards' facings): forward is (-sin yaw, -cos yaw). */
export const YAW = { east: -Math.PI / 2, west: Math.PI / 2, north: 0, south: Math.PI } as const;

// ---------------------------------------------------------------- zones

export type DockZoneId = 'road' | 'park' | 'lanes' | 'apron' | 'warehouse' | 'pier';

export interface DockZone {
  id: DockZoneId;
  /** World x where it starts and ends. */
  x0: number;
  x1: number;
  /** Where he stands if he starts again here (a checkpoint), and which way he looks. */
  start: { x: number; z: number; yaw: number };
}

export const DOCK_ZONES: readonly DockZone[] = [
  { id: 'road', x0: dx(0), x1: dx(30), start: { ...at(3, 0.5), yaw: YAW.east } },
  { id: 'park', x0: dx(30), x1: dx(65), start: { ...at(32.5, 0), yaw: YAW.east } },
  { id: 'lanes', x0: dx(65), x1: dx(110), start: { ...at(67, 8), yaw: YAW.east } },
  { id: 'apron', x0: dx(110), x1: dx(150), start: { ...at(112, -8), yaw: YAW.east } },
  { id: 'warehouse', x0: dx(150), x1: dx(180), start: { ...at(152, 0), yaw: YAW.east } },
  { id: 'pier', x0: dx(180), x1: dx(DOCK_LEN), start: { ...at(182.2, 4.5), yaw: YAW.east } },
];

/**
 * The gate at the head of each zone after the first: the opening he comes through (z0..z1 at world x), which shuts
 * behind him once he is `past` it. The leaf slides along z.
 */
export interface DockGate {
  /** The zone it opens into. */
  zone: DockZoneId;
  x: number;
  z0: number;
  z1: number;
  /** World x past which it shuts behind him. */
  past: number;
  /** 'fence': a chain-link leaf on a rail; 'door': a warehouse's sliding door. */
  kind: 'fence' | 'door';
  height: number;
  /**
   * What keeps it shut until he has it (2026-12-19, the user: "a speed run takes less than a minute"): the yard key
   * (the lanes' gate is chained), the door winch out on the quay (the warehouse door), the key wired to the frost
   * crate's lid (the pier door). An open gate shuts in front of him too while the Eye's men are after him.
   */
  lock?: 'key' | 'winch' | 'crate';
}

export const DOCK_GATES: readonly DockGate[] = [
  { zone: 'park', x: dx(30), z0: -2.2, z1: 2.2, past: dx(32), kind: 'fence', height: 3 },
  { zone: 'lanes', x: dx(65), z0: 5, z1: 11, past: dx(67), kind: 'fence', height: 3, lock: 'key' },
  { zone: 'apron', x: dx(110), z0: -11, z1: -5, past: dx(112), kind: 'fence', height: 3 },
  { zone: 'warehouse', x: dx(150), z0: -1.6, z1: 1.6, past: dx(152), kind: 'door', height: 4.2, lock: 'winch' },
  { zone: 'pier', x: dx(180), z0: 3, z1: 6, past: dx(182), kind: 'door', height: 3.2, lock: 'crate' },
];

// ---------------------------------------------------------------- solids

/**
 * What a solid is, for the builder to dress: the collision box is the same either way.
 * - wall: the north perimeter wall (brick, wire on top); quay: the low edge of the quay (bollards, a chain);
 * - fence: chain-link; hut: the watchman's hut; truck: a parked lorry (tag: which model); car: the black sedan;
 * - containers: a block filled with stacked shipping containers; crates: a stack of wooden crates;
 * - craneLeg: a gantry crane's leg; tower: the searchlight's mast; shed: a warehouse wall (corrugated iron);
 * - rack: warehouse shelving; pallets: a loaded pallet stack; forklift; drums; bollard: pier fittings;
 * - hull: the boat's side; edge: an invisible wall at the water (dress it as open water, nothing built).
 */
export type DockSolidKind =
  | 'wall'
  | 'quay'
  | 'fence'
  | 'hut'
  | 'truck'
  | 'car'
  | 'containers'
  | 'crates'
  | 'craneLeg'
  | 'tower'
  | 'shed'
  | 'rack'
  | 'pallets'
  | 'forklift'
  | 'drums'
  | 'hull'
  | 'edge'
  | 'bench'
  | 'spool'
  | 'tyres';

export interface DockSolid {
  kind: DockSolidKind;
  /** Local x (0..205) and z. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Height (m). */
  h: number;
  /** A name for the builder ("frostCrate"): what the chapter refers to. */
  tag?: string;
}

const H = DOCK_HALF;
const s = (kind: DockSolidKind, x0: number, x1: number, z0: number, z1: number, h: number, tag?: string): DockSolid => ({ kind, x0, x1, z0, z1, h, tag });

export const DOCK_SOLIDS: readonly DockSolid[] = [
  // ------------------------------------------------ the edges
  s('wall', -8, 150, -H - 1, -H, 5),
  s('quay', -8, 150, H, H + 0.6, 0.9),
  s('edge', -8, 150, H, H + 0.6, 3),
  // West: the road he came by, shut behind him (the outer gate).
  s('fence', -1.2, -0.8, -H, H, 3, 'outerGate'),

  // ------------------------------------------------ 1 · the gate road (0..30)
  // The lorries (2026-12-20: Hunyuan models, models/hy/dock): each box as big as its truck, where the old one stood.
  s('truck', 11, 18, -9.45, -7.05, 3.3, 'stake'),
  s('pallets', 11.5, 13.5, 5.2, 7.2, 1.5),
  s('drums', 19.5, 21.3, 2.4, 4.2, 1.0),
  s('crates', 21.5, 23.3, -3.4, -1.6, 1.2),
  s('hut', 24, 28, -8.2, -4.6, 2.8, 'hut'),
  // The inner fence, its gate open in the middle.
  s('fence', 29.8, 30.2, -H, -2.2, 3),
  s('fence', 29.8, 30.2, 2.2, H, 3),

  // ------------------------------------------------ 2 · the car park (30..65)
  s('truck', 35.75, 42.75, 4.4, 6.8, 3.3, 'tilt'),
  s('car', 41.8, 46.4, -7.6, -5.6, 1.5, 'blackCar'),
  s('bench', 47.6, 49.6, -10.8, -10.2, 0.9, 'gunBench'),
  s('truck', 50.75, 57.75, -3.2, -0.8, 3.3, 'stake'),
  s('crates', 55.5, 57.5, 7.4, 9.4, 1.4),
  s('drums', 60.5, 62.3, -9.8, -8, 1.0),

  // ------------------------------------------------ 3 · the container lanes (65..110)
  // Block A fills the north; the first lane runs along the south (z 5..11). A niche opens off it at x 73..76.
  s('containers', 65, 73, -H, 5, 5.2, 'A'),
  s('containers', 73, 76, -H, 2.4, 5.2, 'A'),
  s('containers', 76, 84, -H, 5, 7.8, 'A'),
  // Block B fills the south; the second lane runs along the north (z -11..-5). A niche opens off it at x 98..101.
  s('containers', 90, 98, -5, H, 7.8, 'B'),
  s('containers', 98, 101, -2.4, H, 5.2, 'B'),
  s('containers', 101, 109, -5, H, 5.2, 'B'),
  // Cover in the lanes.
  s('crates', 78.5, 80, 9.2, 10.7, 1.3),
  s('drums', 85.2, 86.6, 8.6, 10.4, 1.0),
  s('pallets', 88, 89.6, -3.2, -1.2, 1.4),
  s('crates', 94.5, 96, -10.7, -9.2, 1.3),
  s('drums', 103.5, 105, -6.4, -5.2, 1.0),
  // The lanes' far side: a fence he can see the apron through.
  s('fence', 109.5, 110, -5, H, 3),

  // ------------------------------------------------ 4 · the crane apron (110..150)
  s('tower', 129.2, 130.8, -10.9, -9.5, 14, 'searchlight'),
  s('craneLeg', 117.4, 118.6, -9.6, -8.4, 20),
  s('craneLeg', 117.4, 118.6, 8.4, 9.6, 20),
  s('craneLeg', 139.4, 140.6, -9.6, -8.4, 20),
  s('craneLeg', 139.4, 140.6, 8.4, 9.6, 20),
  s('crates', 114.5, 116.5, -3.6, -1.6, 1.4),
  s('pallets', 121, 123, 3.4, 5.4, 1.5),
  s('forklift', 124, 126.4, 8, 9.4, 2.1),
  s('crates', 126.4, 128.4, -5.6, -3.6, 1.4),
  s('drums', 131.5, 133, 1.2, 2.7, 1.0),
  s('crates', 136.5, 138.5, -4.4, -2.4, 1.4),
  s('pallets', 143, 145, 4, 6, 1.5),
  s('crates', 145.5, 147, -9.6, -8.1, 1.3),
  // More to hide behind (2026-12-19): a lone container in the searchlight's sweep, a cable spool and tyres by the quay.
  s('containers', 119.5, 125.5, -1.2, 1.2, 2.6),
  s('spool', 129.4, 130.6, 8.9, 10.5, 1.6),
  s('tyres', 137.2, 138.2, 9.2, 10.2, 1.1),
  s('tyres', 127.5, 128.5, 3.6, 4.6, 0.8),

  // ------------------------------------------------ 5 · Warehouse Seven (150..180), roofed
  s('shed', 150, 150.6, -H, -1.6, 8, 'westWall'),
  s('shed', 150, 150.6, 1.6, H, 8, 'westWall'),
  s('shed', 150, 180.6, -H - 0.6, -H, 8, 'northWall'),
  s('shed', 150, 180.6, H, H + 0.6, 8, 'southWall'),
  s('shed', 180, 180.6, -H, 3, 8, 'eastWall'),
  s('shed', 180, 180.6, 6, H, 8, 'eastWall'),
  s('rack', 154, 166, -4.6, -3.4, 4),
  s('rack', 154, 166, 2.4, 3.6, 4),
  s('rack', 169, 177, -7.2, -6, 4),
  // The twelve crates, being loaded: stacked in the middle, by the east door.
  s('pallets', 168.5, 175.5, -2.2, 1.6, 2.2, 'twelve'),
  // The one with air holes, apart from the rest, in the cold corner.
  s('crates', 159.2, 161.2, -9.6, -7.6, 1.5, 'frostCrate'),
  s('drums', 152, 153.6, 8.4, 10.2, 1.0),
  s('crates', 171, 173, 8.2, 10.2, 1.4),
  s('crates', 162, 164, 8, 10, 1.4),
  s('crates', 157, 158.6, 8.6, 10.2, 1.0),

  // ------------------------------------------------ 6 · the pier (180..205)
  // Open water north of it, the boat along its south side.
  s('edge', 180.6, 205.6, -5.6, -5, 3),
  s('edge', 205, 205.6, -5, 7.6, 3),
  s('hull', 184, 205, 7, 7.6, 3.2, 'boat'),
  s('edge', 180.6, 184, 7, 7.6, 3),
  s('crates', 184.4, 186, -2.8, -1.2, 1.3),
  s('drums', 188.6, 190, 3.6, 5, 1.0),
  s('pallets', 192, 193.8, -3.8, -2, 1.4),
  s('crates', 196.4, 198, 0.4, 2, 1.3),
  s('pallets', 202.6, 204.2, -3.6, -2, 1.2),
];

/** The collision boxes (world coordinates), for movement, bullets and sight. A 'quay' and its 'edge' are one wall. */
export function dockBoxes(): Aabb[] {
  return DOCK_SOLIDS.filter((b) => b.kind !== 'quay').map((b) => ({
    minX: dx(b.x0),
    maxX: dx(b.x1),
    minZ: b.z0,
    maxZ: b.z1,
    minY: 0,
    maxY: b.h,
    // The water's invisible walls; and every edge of the strip (the wall, the shut gate behind him, the zones' fences,
    // the warehouse, the boat) goes up out of reach for his capsule (2026-12-20: "jump above the invisible wall").
    ...(b.kind === 'edge' ? { unseen: true } : {}),
    surface: DOCK_SURFACE[b.kind] ?? 'metal',
    ...(SKY_KINDS.has(b.kind) ? { sky: true } : {}),
    ...(b.kind === 'car' || b.kind === 'truck' ? { body: true } : {}),
    ...(DOCK_SIGHT[b.kind] ? { sight: DOCK_SIGHT[b.kind] } : {}),
  }));
}
/** Where the men walk (spec 0057 N1, story/nav.ts): the strip from the gate road to the pier's end, one floor. */
export const DOCK_FLOOR = [{ minX: dx(-0.8), maxX: dx(205), minZ: -DOCK_HALF, maxZ: DOCK_HALF, y: 0 }] as const;
/** Inside Warehouse Seven: dark but for its two bulbs, so its men have their flashlights on. */
export const inWarehouse = (x: number): boolean => x > dx(150.3) && x < dx(180.3);

/** What the guards see through (spec 0057 P1): the wire, the searchlight's lattice mast, and between a rack's goods. */
const DOCK_SIGHT: Partial<Record<DockSolidKind, Aabb['sight']>> = { fence: 'see', tower: 'see', rack: 'part' };
/** What the solids are made of, where it isn't iron. */
const DOCK_SURFACE: Partial<Record<DockSolidKind, Surface>> = { wall: 'brick', quay: 'stone', hut: 'wood', crates: 'wood', pallets: 'wood', bench: 'wood', spool: 'wood', tyres: 'soft' };
const SKY_KINDS = new Set<DockSolidKind>(['edge', 'wall', 'fence', 'shed', 'hull']);

// ---------------------------------------------------------------- lamps

/**
 * A lamp that lights the ground round its foot: a man in its `reach` is seen from far off (and it can be shot out).
 * 'pole': a dock lamp on a tall post; 'wall': a caged lamp on a wall or a container; 'hang': a shaded bulb under the
 * warehouse's roof.
 */
export interface DockLamp {
  kind: 'pole' | 'wall' | 'hang';
  /** World x, and z. */
  x: number;
  z: number;
  /** The glass's height. */
  y: number;
  reach: number;
}

const lamp = (kind: DockLamp['kind'], x: number, z: number, y: number, reach: number): DockLamp => ({ kind, x: dx(x), z, y, reach });

export const DOCK_LAMPS: readonly DockLamp[] = [
  // The gate: the watchman stands in its light.
  lamp('pole', 31, -3.4, 5.2, 7),
  // The car park: one over the black car, one by the lane's mouth.
  lamp('pole', 46, -10.4, 5.2, 6.5),
  lamp('pole', 62, 10.2, 5.2, 6.5),
  // The lanes: the crossing between them is lit, the lanes themselves are not.
  lamp('wall', 84.4, -1, 4.2, 6.5),
  lamp('wall', 108, -5.4, 4.2, 5.5),
  // The apron: only the warehouse's door (the searchlight does the rest).
  lamp('wall', 149.4, -3.2, 4.6, 6),
  // The warehouse: two shaded bulbs, the corners dark.
  lamp('hang', 160, -0.5, 5.2, 6.5),
  lamp('hang', 173, 4.5, 5.2, 6.5),
  // The pier: two posts on its north edge.
  lamp('pole', 188, -4.4, 4.6, 6),
  lamp('pole', 199, -4.4, 4.6, 6),
];

// ---------------------------------------------------------------- the searchlight

/**
 * The apron's searchlight: from the mast's head, its pool of light sweeps the open ground. Where it falls (world):
 * `searchlightAt(t)`. A man standing in it is lit, and the men near come to look.
 */
export const SEARCHLIGHT = {
  /** The lamp's head on the mast (world). */
  head: { x: dx(130), y: 14.2, z: -10.2 },
  /** Radius of its pool on the ground. */
  radius: 4.2,
  centre: at(130, 0.4),
  /** Half-extents of the sweep. */
  sweepX: 15,
  sweepZ: 6.2,
} as const;

/** Where the pool falls at `t` (s), written into `out` if given (so a per-frame caller allocates nothing). */
export function searchlightAt(t: number, out: Vec2 = { x: 0, z: 0 }): Vec2 {
  const S = SEARCHLIGHT;
  // A slow figure of eight over the apron: about 36 s for the whole pattern, never still.
  out.x = S.centre.x + S.sweepX * Math.sin(t * 0.35);
  out.z = S.centre.z + S.sweepZ * Math.sin(t * 0.7 + 0.6);
  return out;
}

// ---------------------------------------------------------------- spots

/** Loose rocks, one pile a zone, each where it's of use (the user's rule for every stealth map). */
export const DOCK_ROCKS: readonly Vec2[] = [
  at(8.5, 6.6),
  at(33.4, 8.8),
  at(69.5, 10.3),
  // At the lanes' two bends, for the men in the niches.
  at(76.6, 9.9),
  at(99.5, -9.9),
  at(112.6, -9.9),
  // On the quay by the winch: the man walking the apron's south side.
  at(120.2, 10.2),
  at(152.6, -9.4),
  at(182.4, -3.9),
];

export const DOCK_SPOTS = {
  /** The watchman's clipboard, on a nail by the hut's door. */
  log: at(28.3, -5.6),
  /** The black car's back door. */
  car: at(44.1, -5.2),
  /** In the boot: where he comes out of it (the other way in). */
  trunk: { ...at(40.9, -6.6), yaw: YAW.west },
  /** His gun and his things, on the bench by the wall. */
  bench: at(48.6, -9.8),
  /** The yard key, on the lorry's running board by the water (it opens the lanes' gate). */
  yardKey: at(44.2, 5.7),
  /** The warehouse door's winch, in its box on the quay's edge, under the searchlight's sweep. */
  winch: at(134, 10.1),
  /** The tally board at the lanes' far end. */
  chalkboard: at(107.4, -10.5),
  /** The crate with the air holes. */
  frostCrate: at(160.2, -7.2),
  /** The hatch in the boat's side, at the pier's far end, past the man at its end. */
  hatch: at(201.4, 6.5),
  /** Where the boat lies, and where it goes. */
  boat: at(194.5, 10.6),
} as const;

/** The opening shot: from over the harbour, in along the quay, down to him at the outer gate. */
export const DOCK_SHOT = {
  duration: 7,
  path: [
    [dx(46), 15, 34],
    [dx(22), 8, 16],
    [dx(1), 3.2, 4],
  ] as [number, number, number][],
  look: [
    [dx(120), 6, 0],
    [dx(60), 3, 0],
    [dx(24), 1.8, 0],
  ] as [number, number, number][],
  title: 'CHAPTER TWO',
  subtitle: 'DOCK SEVEN',
};
