import { Aabb, Surface, Vec2 } from '../collision';
import type { IntroShot } from '../intro-camera';

/**
 * Pure map layout data (no three.js) for Delancey Street — spec 0004.
 * Coordinates are metres; origin = street centre; x runs west→east, −z is north (river side).
 * The playable area is the road plus both sidewalks: |x| ≤ END and |z| < FRONT.
 */
/** Half the street length (180 m ≈ 30 s walk at 6 m/s). */
export const HALF_LEN = 90;
/** Building fronts line: buildings start at |z| = FRONT. */
export const FRONT = 11;
/** Curb line: road is |z| < CURB; sidewalks between CURB and FRONT. */
export const CURB = 7;
/** Back wall of both rows. */
export const BACK = 25;
/** Where the end barricades stand. */
export const END = 88;
export const FLOOR_HEIGHT = 3.5;
/** Delancey Freight: the Eye's yard closes the east end of the street, behind a fence at x (spec 0011). */
export const YARD_X = 50;
/** Half the width of the yard's open gate (on the road). */
export const YARD_GATE_HALF = 4;
/** Half the width of the river gate and the river road beyond the east end (spec 0011). */
export const RIVER_ROAD_HALF = 3.6;
/**
 * The avenue across the west end of the street (spec 0018): Delancey opens onto it, and traffic runs on it, north over
 * the river on a bridge (under the elevated railway) and south into the city. x = the avenue's centre line; the road
 * is |x - AVENUE.x| < half; lanes at ±lane (northbound on the east side). Thomas can walk it between walkZ.
 */
export const AVENUE = {
  x: -107,
  half: 7,
  lane: 2.6,
  /** Sidewalk width either side. */
  walk: 4,
  /** Where the bridge starts (the river's bank) and where the traffic comes and goes, in the fog. */
  bankZ: -42,
  northZ: -165,
  southZ: 210,
  /** How far Thomas can walk it. */
  walkZ: [-44, 62] as const,
} as const;
/** Delancey Street's lanes: eastbound on the south side (+z). */
export const STREET_LANE = 2.4;
/**
 * The side street off Delancey's south side, just before the yard fence (spec 0019): cars come and go between it and
 * the avenue. Thomas can't walk into it (BOUNDARY_WALLS). Southbound lane on its west side.
 */
export const SIDE_STREET = { x: 42, half: 3.8, lane: 1.9, walk: 1.6, southZ: 210 } as const;

/**
 * Delancey Street station's entrance (spec 0021): an open stairwell in the north sidewalk, in front of the pawn shop.
 * The opening is x0..x1 × z0..z1; its east end is open and the stairs go down west from it, to a passage under the
 * sidewalk that runs on to the gate at passageX. Railings close the other three sides; Thomas can't go down.
 */
export const SUBWAY = { x0: -12.8, x1: -7.6, z0: -9.3, z1: -7.5, depth: 3.2, passageX: -17.5, steps: 16 } as const;
/** Sidewalk height (the top of the stairs). */
export const SUBWAY_TOP_Y = 0.1;
/** The stairwell, railings and all, and the open end barred to Thomas (he says why: SUBWAY_LINES in the engine). */
export const SUBWAY_BOX: Aabb = {
  minX: SUBWAY.x0 - 0.12,
  maxX: SUBWAY.x1 + 0.12,
  minZ: SUBWAY.z0 - 0.12,
  maxZ: SUBWAY.z1 + 0.12,
  minY: 0,
  maxY: 1.05,
  surface: 'metal',
};
/**
 * The Tenement's stoop (tools/blender/tenement.py: five steps, newels and railings, 1.7 m out from its front door at the
 * middle of the building): solid, as its railings are (spec 0024).
 */
export const TENEMENT_STOOP: Aabb = { minX: -21 - 1.25, maxX: -21 + 1.25, minZ: -FRONT, maxZ: -FRONT + 1.75, minY: 0, maxY: 1.1, surface: 'stone' };
/** Where a stair starts its run down from the top (the open end has a short landing at sidewalk level). */
export const SUBWAY_STAIR_TOP = SUBWAY.x1 - 0.15;
export const SUBWAY_RUN = 0.29;

/** Height of the floor at (x, z): down the stairs and in the passage under the sidewalk, else the street (0). */
export function subwayFloorY(x: number, z: number): number {
  const S = SUBWAY;
  if (z < S.z0 || z > S.z1 || x < S.passageX || x > S.x1) return 0;
  const bottom = SUBWAY_TOP_Y - S.depth;
  if (x >= SUBWAY_STAIR_TOP) return SUBWAY_TOP_Y;
  return Math.max(bottom, SUBWAY_TOP_Y - ((SUBWAY_STAIR_TOP - x) / (S.steps * SUBWAY_RUN)) * S.depth);
}

/** The sidewalks' top: their slabs and curbs stand this far above the road. */
export const SIDEWALK_Y = 0.1;
/** Delancey's half length as built (arena STREET_LEN / 2): its sidewalks run this far either way. */
const WALK_HALF = HALF_LEN + 10;
const slab = (minX: number, maxX: number, minZ: number, maxZ: number): Aabb => ({ minX, maxX, minZ, maxZ, minY: 0, maxY: SIDEWALK_Y });
/**
 * The sidewalks as solid slabs, from each curb's road face to the building fronts, so feet stand on the paving and
 * not 10 cm inside it: Delancey's (the south one broken for the side street), the avenue's and the side street's.
 */
export const SIDEWALK_SLABS: readonly Aabb[] = (() => {
  const c = CURB - 0.05;
  const A = AVENUE;
  const S = SIDE_STREET;
  const ax0 = A.x - A.half;
  const ax1 = A.x + A.half;
  return [
    slab(-WALK_HALF, WALK_HALF, -FRONT, -c),
    slab(-WALK_HALF, S.x - S.half, c, FRONT),
    slab(S.x + S.half, WALK_HALF, c, FRONT),
    slab(ax0 - A.walk, ax0, A.bankZ, A.southZ),
    slab(ax1, ax1 + A.walk, A.bankZ, -c),
    slab(ax1, ax1 + A.walk, c, A.southZ),
    slab(S.x - S.half - S.walk, S.x - S.half, c, S.southZ),
    slab(S.x + S.half, S.x + S.half + S.walk, c, S.southZ),
  ];
})();
/** Height of the street's floor at (x, z): the subway's stairs and passage, the sidewalks, else the road (0). */
export function streetFloorY(x: number, z: number): number {
  const S = SUBWAY;
  if (z >= S.z0 && z <= S.z1 && x >= S.passageX && x <= S.x1) return subwayFloorY(x, z);
  for (const b of SIDEWALK_SLABS) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return SIDEWALK_Y;
  return 0;
}

/** The Eye's twelve crates of "machine parts", in the back of the yard (spec 0011). */
export const MACHINE_PARTS: readonly Vec2[] = [
  { x: 81, z: -6 },
  { x: 81, z: 6 },
  { x: 84.2, z: -6.4 },
];
/** Elevated railway behind the north row (spec 0004 D-5). */
export const RAILWAY = { z: -36, deckY: 15, width: 7 };

export type FacadeStyle = 'redBrick' | 'brownBrick' | 'stone' | 'darkBrick';

export interface BuildingDef {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floors: number;
  style: FacadeStyle;
  waterTower?: boolean;
  /** Shop sign text and neon colour (on the street-facing side). */
  sign?: readonly [string, string];
  /** Name of a Blender-made glTF in public/models/ that replaces the procedural building. */
  model?: string;
}

export type PropKind =
  | 'car'
  | 'trashCan'
  | 'trashBags'
  | 'dumpster'
  | 'drum'
  | 'crates'
  | 'barricade'
  | 'hydrant'
  | 'bench'
  | 'mailbox'
  | 'newsStand'
  | 'phoneBooth'
  | 'clock'
  | 'crate';

export interface PropDef {
  kind: PropKind;
  x: number;
  z: number;
  /** Rotation in quarter turns (0–3). Collision boxes rotate with it. */
  turn?: 0 | 1 | 2 | 3;
  /** Free-form variant index (car colour, etc.). */
  variant?: number;
}

/** Footprint half-extents (x, z) at turn 0, and height, for each solid prop. */
export const PROP_FOOTPRINT: Record<PropKind, { hx: number; hz: number; h: number } | null> = {
  car: { hx: 0.97, hz: 2.5, h: 1.5 },
  trashCan: { hx: 0.34, hz: 0.34, h: 0.95 },
  trashBags: null,
  dumpster: { hx: 1.05, hz: 0.6, h: 1.35 },
  drum: { hx: 0.32, hz: 0.32, h: 0.95 },
  crates: { hx: 1.1, hz: 0.6, h: 1.8 },
  barricade: { hx: 1.25, hz: 0.25, h: 1.1 },
  hydrant: { hx: 0.2, hz: 0.2, h: 0.75 },
  bench: { hx: 0.9, hz: 0.3, h: 0.9 },
  mailbox: { hx: 0.3, hz: 0.25, h: 1.25 },
  newsStand: { hx: 0.45, hz: 0.3, h: 1.1 },
  phoneBooth: { hx: 0.55, hz: 0.55, h: 2.5 },
  clock: { hx: 0.2, hz: 0.2, h: 4.2 },
  crate: { hx: 0.4, hz: 0.4, h: 0.8 },
};

/** Props that are loose physics bodies (spec 0006): they get no static collision box. */
export const LOOSE_PROPS: ReadonlySet<PropKind> = new Set<PropKind>(['trashCan', 'drum', 'crate']);

export const LAMP_FOOTPRINT = { hx: 0.2, hz: 0.2, h: 4.6 };

/** Deterministic PRNG so the city looks the same every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Somewhere Thomas walks or looks at from the street (building faces here get doors and shop fronts). */
export function isWalkable(x: number, z: number): boolean {
  const onAvenue = Math.abs(x - AVENUE.x) < AVENUE.half + AVENUE.walk + 0.5 && z > AVENUE.walkZ[0] && z < AVENUE.southZ;
  return (x <= END && x >= -END - 14 && Math.abs(z) < FRONT) || onAvenue;
}

/** A row slot: a building, a closed alley, or a fenced vacant lot. */
type Slot =
  | { x0: number; x1: number; kind: 'alley' | 'lot' }
  | {
      x0: number;
      x1: number;
      kind: 'building';
      floors: number;
      style: FacadeStyle;
      sign?: readonly [string, string];
      tower?: boolean;
      model?: string;
    };

function bld(
  x0: number,
  x1: number,
  floors: number,
  style: FacadeStyle,
  sign?: readonly [string, string],
  extra: { tower?: boolean; model?: string } = {},
): Slot {
  return { x0, x1, kind: 'building', floors, style, sign, ...extra };
}

const alley = (x0: number, x1: number): Slot => ({ x0, x1, kind: 'alley' });

/** North row (river side), west → east. */
const NORTH: readonly Slot[] = [
  bld(-96, -74, 4, 'darkBrick', ['TAILOR', '#ffe08a'], { model: 'tailor' }),
  alley(-74, -71),
  bld(-71, -59, 4, 'redBrick', ['MORELLI & SONS', '#ffcf5a'], { model: 'gunsmith' }),
  alley(-59, -56),
  bld(-56, -42, 5, 'stone', ['PIERCE & HART', '#ffd36b'], { model: 'pierce_hart' }),
  { x0: -42, x1: -30, kind: 'lot' },
  bld(-30, -12, 7, 'brownBrick', ['THE TENEMENT', '#7fb7ff'], { model: 'tenement' }),
  // The pawn shop and the Riverside traded places (spec 0032): the hotel now faces the agency.
  bld(-12, 7, 6, 'darkBrick', ['THE PAWN SHOP', '#9dff7a'], { tower: true, model: 'pawnshop' }),
  alley(7, 13),
  bld(13, 30, 5, 'redBrick', ['DRUGSTORE', '#7fb7ff'], { model: 'drugstore' }),
  bld(30, 46, 6, 'darkBrick', ['BOOKS', '#d7b8ff'], { tower: true, model: 'books' }),
  alley(46, 49),
  bld(49, 70, 4, 'brownBrick', ['BARBER', '#ff6b6b'], { model: 'barber' }),
  bld(70, 96, 5, 'redBrick', ['CAFE', '#ff8a8a'], { model: 'cafe' }),
];

/** South row, west → east. Some named shops from the concept moved here so both sides are detailed. */
const SOUTH: readonly Slot[] = [
  bld(-96, -78, 5, 'redBrick', ['LAUNDRY', '#8affd2'], { model: 'laundry' }),
  bld(-78, -62, 4, 'brownBrick', ["SAL'S HOT DOGS", '#ff9a3c'], { model: 'sals' }),
  alley(-62, -59),
  // Across from Pierce & Hart (spec 0032): the revolving door at x -48, the agency's at -49. 309 is its west corner.
  bld(-59, -37, 9, 'stone', ['RIVERSIDE HOTEL', '#ff5a4f'], { tower: true, model: 'hotel' }),
  bld(-37, -17, 3, 'stone', ['DINER', '#7ff0ff'], { model: 'diner' }), // 3 m east, into the old alley (spec 0032)
  bld(-17, 5, 7, 'redBrick', ['JAZZ CLUB', '#ffcf5a'], { tower: true, model: 'jazz' }),
  bld(5, 24, 4, 'brownBrick', ['THE LAST CALL', '#ff4f6a'], { model: 'lastcall' }),
  alley(24, 27),
  // The taxi garage made way for the side street (spec 0019): a plain corner block in its place.
  bld(27, SIDE_STREET.x - SIDE_STREET.half - SIDE_STREET.walk, 5, 'stone'),
  // Inside the yard (spec 0031 #21): the Odeon and clinic models, re-signed when they load (map/resign.ts).
  bld(48, 66, 6, 'darkBrick', ['ARCTIC ICE CO.', '#bfe6ff'], { model: 'odeon' }),
  alley(66, 69),
  bld(69, 96, 4, 'redBrick', ['DELANCEY FREIGHT · OFFICE', '#ffb46b'], { model: 'clinic' }),
];

function rowBuildings(slots: readonly Slot[], side: -1 | 1): BuildingDef[] {
  const out: BuildingDef[] = [];
  for (const s of slots) {
    if (s.kind !== 'building') continue;
    const zs = [side * FRONT, side * BACK];
    out.push({
      minX: s.x0,
      maxX: s.x1,
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
      floors: s.floors,
      style: s.style,
      waterTower: s.tower,
      sign: s.sign,
      model: s.model,
    });
  }
  return out;
}

/**
 * The avenue's blocks (spec 0018): the far (west) side from the river south, Delancey's two corner rows on the near
 * side, and blocks south of them.
 */
const AW = AVENUE.x - AVENUE.half - AVENUE.walk; // the west side's building line
const AE = AVENUE.x + AVENUE.half + AVENUE.walk; // the east side's
const AVENUE_BUILDINGS: BuildingDef[] = [
  { minX: AW - 22, maxX: AW, minZ: -30, maxZ: -14, floors: 6, style: 'stone' }, // clear of the railway
  { minX: AW - 18, maxX: AW, minZ: -14, maxZ: 4, floors: 4, style: 'redBrick' },
  { minX: AW - 20, maxX: AW, minZ: 4, maxZ: 26, floors: 7, style: 'brownBrick' },
  { minX: AW - 18, maxX: AW, minZ: 26, maxZ: 52, floors: 5, style: 'darkBrick' },
  { minX: AW - 22, maxX: AW, minZ: 52, maxZ: 84, floors: 8, style: 'stone' },
  { minX: AW - 18, maxX: AW, minZ: 84, maxZ: 120, floors: 5, style: 'redBrick' },
  { minX: AW - 20, maxX: AW, minZ: 120, maxZ: 160, floors: 6, style: 'brownBrick' },
  { minX: AW - 18, maxX: AW, minZ: 160, maxZ: 212, floors: 4, style: 'darkBrick' },
  { minX: AE, maxX: AE + 26, minZ: BACK, maxZ: 64, floors: 6, style: 'redBrick' },
  { minX: AE, maxX: AE + 22, minZ: 64, maxZ: 104, floors: 5, style: 'stone' },
  { minX: AE, maxX: AE + 24, minZ: 104, maxZ: 150, floors: 7, style: 'darkBrick' },
  { minX: AE, maxX: AE + 20, minZ: 150, maxZ: 212, floors: 4, style: 'brownBrick' },
];

/** The side street's blocks, from Delancey's south row out to the fog (spec 0019). */
const SW = SIDE_STREET.x - SIDE_STREET.half - SIDE_STREET.walk;
const SE = SIDE_STREET.x + SIDE_STREET.half + SIDE_STREET.walk;
const SIDE_BUILDINGS: BuildingDef[] = [
  { minX: SW - 18, maxX: SW, minZ: BACK, maxZ: 60, floors: 5, style: 'brownBrick' },
  { minX: SW - 20, maxX: SW, minZ: 60, maxZ: 100, floors: 7, style: 'darkBrick' },
  { minX: SW - 18, maxX: SW, minZ: 100, maxZ: 150, floors: 4, style: 'redBrick' },
  { minX: SW - 20, maxX: SW, minZ: 150, maxZ: 212, floors: 6, style: 'stone' },
  { minX: SE, maxX: SE + 20, minZ: BACK, maxZ: 70, floors: 6, style: 'redBrick' },
  { minX: SE, maxX: SE + 18, minZ: 70, maxZ: 120, floors: 4, style: 'stone' },
  { minX: SE, maxX: SE + 22, minZ: 120, maxZ: 212, floors: 7, style: 'brownBrick' },
];

export const BUILDINGS: readonly BuildingDef[] = [
  ...rowBuildings(NORTH, -1),
  ...rowBuildings(SOUTH, 1),
  ...SIDE_BUILDINGS,
  ...AVENUE_BUILDINGS,
];

/** Where the river road ends, east of the street (spec 0011): the quay's edge, the river beyond it. */
export const QUAY_X = 174;

/**
 * Beyond the east barricade (spec 0011, rebuilt 2026-12-18): the river road runs on between two solid rows, as deep as
 * Delancey's own, out to the quay; the last block on the north side is a warehouse on the water. Unreachable (the
 * river gate's walls line the road), so backdrop: no collision, no shadows.
 */
const EAST_END: BuildingDef[] = (() => {
  const out: BuildingDef[] = [];
  const near = RIVER_ROAD_HALF + 0.9;
  const rows: [side: -1 | 1, blocks: [x1: number, floors: number, style: FacadeStyle, tower?: boolean][]][] = [
    [-1, [[112, 6, 'brownBrick', true], [126, 4, 'redBrick'], [141, 7, 'stone'], [154, 5, 'darkBrick', true], [QUAY_X - 2, 3, 'darkBrick']]],
    [1, [[110, 5, 'darkBrick'], [127, 6, 'stone', true], [139, 4, 'brownBrick'], [157, 6, 'redBrick'], [QUAY_X - 2, 4, 'stone']]],
  ];
  for (const [side, blocks] of rows) {
    let x0 = 96;
    for (const [x1, floors, style, tower] of blocks) {
      const zs = [side * near, side * BACK];
      out.push({ minX: x0, maxX: x1, minZ: Math.min(...zs), maxZ: Math.max(...zs), floors, style, waterTower: tower });
      x0 = x1;
    }
  }
  return out;
})();

/** How deep the back rows are: from just behind Delancey's rows to just short of the El's deck (north). */
const BACK_ROW_DEPTH = 6.6;
const BACK_STYLES: readonly FacadeStyle[] = ['brownBrick', 'darkBrick', 'redBrick', 'brownBrick', 'stone', 'darkBrick'];

/** A row of tenement backs behind one side of the street, x0 → x1: 9–17 m blocks, 3–6 floors, some water towers. */
function backRow(side: -1 | 1, x0: number, x1: number, seed: number): BuildingDef[] {
  const rnd = mulberry32(seed);
  const out: BuildingDef[] = [];
  const z0 = side * (BACK + 0.4);
  const z1 = side * (BACK + 0.4 + BACK_ROW_DEPTH);
  for (let x = x0, i = 0; x < x1 - 0.5; i++) {
    const w = Math.min(9 + Math.floor(rnd() * 9), x1 - x);
    out.push({
      minX: x,
      maxX: x + w,
      minZ: Math.min(z0, z1),
      maxZ: Math.max(z0, z1),
      floors: 3 + Math.floor(rnd() * 4),
      style: BACK_STYLES[(i + Math.floor(rnd() * 2)) % BACK_STYLES.length],
      waterTower: rnd() < 0.35,
    });
    x += w;
  }
  return out;
}

/**
 * Scenery behind Delancey's two rows (the backs of the next streets' tenements): what the lot by the agency and the
 * alleys look through to, and what shows over the low roofs, instead of the river and the sky. Never reachable (the
 * fences close every gap), so no collision; built without shadows (map/buildings.ts). North: under the El, clear of its
 * deck (RAILWAY, z -32.5 on). South: from the avenue's corner to the side street's first block.
 */
export const BACKDROP_BUILDINGS: readonly BuildingDef[] = [
  ...backRow(-1, AE, QUAY_X - 2, 1941),
  ...backRow(1, AE, SW - 18, 1946),
  // Behind the yard and the east end (2026-12-18): from past the side street's blocks out to the quay.
  ...backRow(1, SE + 22, QUAY_X - 2, 1951),
  ...EAST_END,
];

/** A chain-link fence closing an alley or the lot at the building line (spec 0004 D-2). */
export interface FenceDef {
  x0: number;
  x1: number;
  z: number;
}

export const FENCE_HEIGHT = 3;

export const FENCES: readonly FenceDef[] = [
  ...NORTH.filter((s) => s.kind !== 'building').map((s) => ({ x0: s.x0, x1: s.x1, z: -FRONT - 0.1 })),
  ...SOUTH.filter((s) => s.kind !== 'building').map((s) => ({ x0: s.x0, x1: s.x1, z: FRONT + 0.1 })),
];

/** Sidewalk lamps near the curb, staggered every 20 m on each side. */
export const LAMPS: readonly Vec2[] = [
  ...[-80, -60, -40, -20, 0, 20, 40, 60, 80].map((x) => ({ x, z: -(CURB + 0.6) })),
  ...[-70, -50, -30, -10, 10, 30, 50, 70].map((x) => ({ x, z: CURB + 0.6 })),
];

/** Barricades closing the east end (turn 1 = spans along z), but for the river gate. The west end is open (spec 0018). */
const END_BARRICADES: PropDef[] = [-9.6, -7.2, -4.8, 4.8, 7.2, 9.6].map((z) => ({
  kind: 'barricade' as const,
  x: END + 0.3,
  z,
  turn: 1 as const,
}));

/** Two lamps on the avenue's far side, at the corner (spec 0018). */
export const AVENUE_LAMPS: readonly Vec2[] = [
  { x: AVENUE.x - AVENUE.half - 0.6, z: -8 },
  { x: AVENUE.x - AVENUE.half - 0.6, z: 14 },
];

export const PROPS: readonly PropDef[] = [
  ...END_BARRICADES,
  // Parked cars along both curbs (turn 1 = long axis along x).
  { kind: 'car', x: -78, z: -5.6, turn: 1, variant: 0 },
  { kind: 'car', x: -36, z: -5.6, turn: 1, variant: 2 },
  { kind: 'car', x: 24, z: -5.6, turn: 1, variant: 3 },
  { kind: 'car', x: 66, z: -5.6, turn: 1, variant: 1 },
  { kind: 'car', x: -40, z: 5.6, turn: 3, variant: 4 }, // by the diner, clear of the hotel's door and fire escape (spec 0032)
  { kind: 'car', x: -6, z: 5.6, turn: 3, variant: 0 },
  { kind: 'car', x: 30, z: 5.6, turn: 3, variant: 2 }, // clear of the side street (spec 0019)
  { kind: 'car', x: 14, z: 0, turn: 1, variant: 5 }, // abandoned mid-road, wheels stolen (WRECK_VARIANT)
  // Road cover, down the centre line so the traffic can get by on both lanes (spec 0019).
  { kind: 'barricade', x: -46, z: 0 },
  { kind: 'barricade', x: 34, z: 0 },
  { kind: 'crates', x: 58, z: -1, turn: 1 },
  { kind: 'drum', x: 60, z: 2.5 },
  { kind: 'drum', x: 61, z: 3.3 },
  { kind: 'crate', x: 59.4, z: -1.6 },
  { kind: 'crate', x: 58, z: 0.8 },
  // Delancey Freight, the Eye's yard (spec 0011): stacked freight, drums, and the twelve "machine parts" crates.
  { kind: 'crates', x: 70, z: 3.6 },
  { kind: 'crates', x: 74.5, z: -3.4, turn: 1 },
  { kind: 'drum', x: 71.6, z: -8.3 },
  { kind: 'drum', x: 72.4, z: -8.9 },
  { kind: 'dumpster', x: 63, z: 9.9 },
  ...MACHINE_PARTS.map((p) => ({ kind: 'crates' as const, x: p.x, z: p.z, turn: 1 as const })),
  // Sidewalk clutter.
  { kind: 'hydrant', x: -44, z: -7.8 },
  { kind: 'hydrant', x: 34, z: 7.8 },
  { kind: 'trashCan', x: -41.4, z: -10.3 },
  { kind: 'trashCan', x: -40.6, z: -10.3 },
  { kind: 'trashBags', x: 10.8, z: -10.4 },
  { kind: 'dumpster', x: -64.8, z: 10.2 }, // clear of the alley door (spec 0011)
  { kind: 'trashCan', x: 23.6, z: 10.3 },
  { kind: 'trashBags', x: 27.6, z: 10.4 },
  { kind: 'bench', x: -26, z: -10.5, turn: 2 },
  { kind: 'bench', x: 56, z: 10.5 },
  { kind: 'mailbox', x: -52, z: 7.7 },
  { kind: 'newsStand', x: 8.5, z: -10.2, turn: 2 }, // at the alley mouth, out of the pawn shop's door (spec 0032)
  { kind: 'phoneBooth', x: 52, z: -10, turn: 1 },
  { kind: 'clock', x: -14, z: 7.7 },
];

/** Chain-link fences running across the street (along z), at x. */
export interface CrossFenceDef {
  x: number;
  z0: number;
  z1: number;
}

/** The yard's fence across the street, open in the middle where the gate stands open (spec 0011). */
export const YARD_FENCES: readonly CrossFenceDef[] = [
  { x: YARD_X, z0: -FRONT, z1: -YARD_GATE_HALF },
  { x: YARD_X, z0: YARD_GATE_HALF, z1: FRONT },
];

/**
 * The avenue's fences (spec 0018), from the bridge to the first building on each side, so Thomas can't get behind the
 * north row or into the lot under the railway.
 */
export const AVENUE_FENCES: readonly CrossFenceDef[] = [
  { x: AE - 0.1, z0: AVENUE.walkZ[0] - 1, z1: -BACK },
  { x: AW + 0.1, z0: AVENUE.walkZ[0] - 1, z1: -30 }, // the lot under the railway, on the far side
];

export function crossFenceBox(f: CrossFenceDef): Aabb {
  return { minX: f.x - 0.1, maxX: f.x + 0.1, minZ: f.z0, maxZ: f.z1, minY: 0, maxY: FENCE_HEIGHT, surface: 'metal', sight: 'see' };
}

/** Enemy spawn points just inside both end barricades (spec 0004 D-4). */
export const SPAWN_POINTS: readonly Vec2[] = [-1, 1].flatMap((s) => [-8.5, -3.5, 0, 3.5, 8.5].map((z) => ({ x: s * (END - 3), z })));

/** Player starts on the road facing north, in front of Morelli & Sons. */
export const PLAYER_START: Vec2 = { x: -65, z: 2 };

/** What the props are made of, where it isn't iron or tin. */
const PROP_SURFACE: Partial<Record<PropKind, Surface>> = { crates: 'wood', crate: 'wood', barricade: 'wood', bench: 'wood', newsStand: 'wood', trashBags: 'soft' };

/** World-space collision box of a prop, honouring its quarter-turn rotation. */
export function propBox(p: PropDef): Aabb | null {
  const fp = PROP_FOOTPRINT[p.kind];
  if (!fp) return null;
  const swap = (p.turn ?? 0) % 2 === 1;
  const hx = swap ? fp.hz : fp.hx;
  const hz = swap ? fp.hx : fp.hz;
  return { minX: p.x - hx, maxX: p.x + hx, minZ: p.z - hz, maxZ: p.z + hz, minY: 0, maxY: fp.h, surface: PROP_SURFACE[p.kind] ?? 'metal', ...(p.kind === 'car' ? { body: true } : {}) };
}

export function buildingBox(b: BuildingDef): Aabb {
  return { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, minY: 0, maxY: b.floors * FLOOR_HEIGHT + 0.6 };
}

export function lampBox(l: Vec2): Aabb {
  const f = LAMP_FOOTPRINT;
  return { minX: l.x - f.hx, maxX: l.x + f.hx, minZ: l.z - f.hz, maxZ: l.z + f.hz, minY: 0, maxY: f.h, surface: 'metal' };
}

export function fenceBox(f: FenceDef): Aabb {
  return { minX: f.x0, maxX: f.x1, minZ: f.z - 0.1, maxZ: f.z + 0.1, minY: 0, maxY: FENCE_HEIGHT, surface: 'metal', sight: 'see' };
}

/** An invisible wall at the street's edge (8 m for bullets and sight; 60 m for Thomas's capsule). */
const wall = (minX: number, maxX: number, minZ: number, maxZ: number): Aabb => ({ minX, maxX, minZ, maxZ, minY: 0, maxY: 8, unseen: true, sky: true });

/**
 * The river road's own lamps and clutter (2026-12-19; the user: "the end of the map is incomplete, very raw"): the back
 * of the docks' warehouses, between the river gate and the quay. Kept by the kerbs, clear of the middle (the black car
 * comes down it), and clear of the gate end, where the car stands and its men get out (to x 104). Apart from PROPS
 * and LAMPS, which are the street's own (|x| <= END).
 */
export const RIVER_LAMPS: readonly Vec2[] = [
  { x: 110, z: -3.1 },
  { x: 128, z: 3.1 },
  { x: 146, z: -3.1 },
  { x: 163, z: 3.1 },
  // On the quay's apron, either side of the ferry stage (beyond the road's end: nobody reaches them).
  { x: QUAY_X + 1.4, z: -5.6 },
  { x: QUAY_X + 1.4, z: 5.6 },
];

export const RIVER_PROPS: readonly PropDef[] = [
  { kind: 'dumpster', x: 107.5, z: 2.9 },
  { kind: 'trashBags', x: 109.6, z: 3.0 },
  { kind: 'crates', x: 117.5, z: -2.9 },
  { kind: 'drum', x: 119.4, z: -3.05, variant: 1 },
  { kind: 'drum', x: 120.1, z: -2.6, variant: 2 },
  { kind: 'hydrant', x: 123.5, z: 3.2 },
  { kind: 'trashCan', x: 131, z: 3.1 },
  { kind: 'crate', x: 133.2, z: -3.0 },
  { kind: 'crate', x: 134.1, z: -2.85 },
  { kind: 'car', x: 139, z: 2.5, turn: 3, variant: 1 },
  { kind: 'trashBags', x: 144, z: -3.1 },
  { kind: 'dumpster', x: 151, z: -2.9 },
  { kind: 'crates', x: 156.5, z: 2.9 },
  { kind: 'drum', x: 158.3, z: 3.0, variant: 0 },
  { kind: 'bench', x: 168, z: -3.15 },
  { kind: 'trashCan', x: 169.6, z: -3.1 },
  // On the apron.
  { kind: 'crates', x: QUAY_X + 0.9, z: -11.5, turn: 1 },
  { kind: 'bench', x: QUAY_X + 1.3, z: 12.5, turn: 1 },
  { kind: 'clock', x: QUAY_X + 0.7, z: 4.9 },
  { kind: 'phoneBooth', x: QUAY_X + 0.2, z: -5.2 },
];

/**
 * Where Thomas can't go now (spec 0019), though cars do: the open west end onto the avenue, and the side street's mouth
 * at the building line. Bumping into one, he says so.
 */
export const BOUNDARY_WALLS: readonly Aabb[] = [
  wall(-END - 1.6, -END - 0.6, -FRONT, FRONT),
  wall(SW, 48, FRONT, FRONT + 0.6), // to the Odeon's wall
];

/**
 * Invisible walls just behind the end barricades so they cannot be jumped (spec 0004 D-3). In the east they leave the
 * river gate open and line the river road out to the quay (spec 0011).
 */
export const END_WALLS: readonly Aabb[] = [
  wall(END + 0.6, END + 1.6, -FRONT, -RIVER_ROAD_HALF),
  wall(END + 0.6, END + 1.6, RIVER_ROAD_HALF, FRONT),
  wall(END + 1.6, QUAY_X, -RIVER_ROAD_HALF - 1, -RIVER_ROAD_HALF),
  wall(END + 1.6, QUAY_X, RIVER_ROAD_HALF, RIVER_ROAD_HALF + 1),
  wall(QUAY_X, QUAY_X + 1, -RIVER_ROAD_HALF - 1, RIVER_ROAD_HALF + 1), // the quay's edge
];

/** Where men walk outdoors (spec 0057 N1, story/nav.ts): Delancey and the river road, to the quay. */
export const STREET_FLOOR = { minX: -END - 2, maxX: QUAY_X, minZ: -BACK, maxZ: BACK, y: 0 } as const;

/** Every collision box of the map. */
export function collisionBoxes(): Aabb[] {
  return [
    ...BUILDINGS.map(buildingBox),
    ...FENCES.map(fenceBox),
    ...YARD_FENCES.map(crossFenceBox),
    ...AVENUE_FENCES.map(crossFenceBox),
    ...AVENUE_LAMPS.map(lampBox),
    ...END_WALLS,
    ...BOUNDARY_WALLS,
    SUBWAY_BOX,
    TENEMENT_STOOP,
    ...LAMPS.map(lampBox),
    ...RIVER_LAMPS.map(lampBox),
    ...[...PROPS, ...RIVER_PROPS].filter((p) => !LOOSE_PROPS.has(p.kind))
      .map(propBox)
      .filter((b): b is Aabb => b !== null),
  ];
}

/**
 * Opening shot (spec 0007): from high over the east end, down the length of the street through the rain, low past
 * the crates and the parked cars, to over Thomas's shoulder in front of Morelli & Sons.
 */
export const INTRO_SHOT: IntroShot = {
  duration: 9,
  path: [
    [70, 30, 16],
    [35, 17, 8],
    [0, 9, 4.5],
    [-34, 4.2, 4],
    [-56, 2.6, 7.5],
  ],
  look: [
    [20, 4, 0],
    [-10, 3, 0],
    [-40, 2, 0],
    [-60, 1.6, 1],
    [-65, 1.7, 0],
  ],
  title: 'DELANCEY STREET',
  subtitle: 'LOWER EAST SIDE  ·  11:40 PM',
};
