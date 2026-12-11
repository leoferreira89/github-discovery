import { Aabb, Vec2 } from '../collision';

/**
 * Pure map layout data (no three.js) for the noir city intersection — spec 0003.
 * Coordinates are metres; origin = intersection centre; walkable square is ±HALF.
 */
export const HALF = 40;
/** Building fronts line: streets are |x| < FRONT or |z| < FRONT. */
export const FRONT = 14;
/** Curb line: road is |x| < CURB (or |z| < CURB); sidewalk between CURB and FRONT. */
export const CURB = 11;
export const FLOOR_HEIGHT = 3.5;

export type FacadeStyle = 'redBrick' | 'brownBrick' | 'stone' | 'darkBrick';

export interface BuildingDef {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floors: number;
  style: FacadeStyle;
  waterTower?: boolean;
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
  | 'clock';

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
  car: { hx: 0.95, hz: 2.35, h: 1.7 },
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
};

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

export function isWalkable(x: number, z: number): boolean {
  return Math.abs(x) <= HALF && Math.abs(z) <= HALF && (Math.abs(x) < FRONT || Math.abs(z) < FRONT);
}

function buildBuildings(): BuildingDef[] {
  const rnd = mulberry32(1931);
  const styles: FacadeStyle[] = ['redBrick', 'brownBrick', 'stone', 'darkBrick'];
  const out: BuildingDef[] = [];
  const spans: [number, number][] = [
    [FRONT, 27],
    [27, HALF + 6],
  ];
  // Corner blocks: 2 × 2 buildings each.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const [ax, bx] of spans) {
        for (const [az, bz] of spans) {
          const xs = [sx * ax, sx * bx];
          const zs = [sz * az, sz * bz];
          out.push({
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minZ: Math.min(...zs),
            maxZ: Math.max(...zs),
            floors: 3 + Math.floor(rnd() * 4),
            style: styles[Math.floor(rnd() * styles.length)],
            waterTower: rnd() < 0.3,
          });
        }
      }
    }
  }
  // Street-end buildings just outside the playable square.
  for (const s of [-1, 1]) {
    for (const [a, b] of [
      [-FRONT, 0],
      [0, FRONT],
    ]) {
      const floors = 4 + Math.floor(rnd() * 3);
      const style = styles[Math.floor(rnd() * styles.length)];
      const depth = [s * HALF, s * (HALF + 8)];
      out.push({ minX: a, maxX: b, minZ: Math.min(...depth), maxZ: Math.max(...depth), floors, style });
      out.push({ minX: Math.min(...depth), maxX: Math.max(...depth), minZ: a, maxZ: b, floors: floors - 1, style: styles[(styles.indexOf(style) + 1) % 4] });
    }
  }
  return out;
}

export const BUILDINGS: readonly BuildingDef[] = buildBuildings();

/** Sidewalk lamp positions (corners + mid-block on both street axes). */
export const LAMPS: readonly Vec2[] = [
  { x: 12.4, z: 12.4 },
  { x: -12.4, z: 12.4 },
  { x: 12.4, z: -12.4 },
  { x: -12.4, z: -12.4 },
  { x: 12.4, z: 27 },
  { x: -12.4, z: -27 },
  { x: -12.4, z: 31 },
  { x: 12.4, z: -31 },
  { x: 27, z: -12.4 },
  { x: -27, z: 12.4 },
  { x: 31, z: 12.4 },
  { x: -31, z: -12.4 },
];

export const PROPS: readonly PropDef[] = [
  // Parked cars along the curbs (turn 0 = long axis along z).
  { kind: 'car', x: 9.3, z: 22, variant: 0 },
  { kind: 'car', x: -9.3, z: -20, turn: 2, variant: 1 },
  { kind: 'car', x: 22, z: -9.3, turn: 1, variant: 2 },
  { kind: 'car', x: -24, z: 9.3, turn: 3, variant: 3 },
  { kind: 'car', x: 9.3, z: -34, turn: 2, variant: 2 },
  { kind: 'car', x: 3.5, z: 28, turn: 0, variant: 1 }, // abandoned mid-road
  { kind: 'car', x: -30, z: -2, turn: 1, variant: 0 },
  // Intersection cover.
  { kind: 'barricade', x: 5.5, z: -6.5 },
  { kind: 'barricade', x: -6, z: 6.5 },
  { kind: 'barricade', x: 6.5, z: 6, turn: 1 },
  { kind: 'crates', x: -6.5, z: -6, turn: 1 },
  { kind: 'crates', x: 2, z: -18 },
  { kind: 'crates', x: -20, z: 3, turn: 1 },
  { kind: 'drum', x: 7.8, z: 7.6 },
  { kind: 'drum', x: -7.6, z: -8 },
  { kind: 'drum', x: 18, z: 2.5 },
  // Building-front clutter.
  { kind: 'dumpster', x: 13.1, z: 35, turn: 1 },
  { kind: 'dumpster', x: -35, z: -13.2 },
  { kind: 'dumpster', x: -13.1, z: 20, turn: 1 },
  { kind: 'trashCan', x: 13.3, z: 16.5 },
  { kind: 'trashCan', x: 13.3, z: 17.3 },
  { kind: 'trashBags', x: 12.8, z: 18.4 },
  { kind: 'trashCan', x: -13.3, z: -16.5 },
  { kind: 'trashBags', x: -12.7, z: -17.6 },
  { kind: 'trashCan', x: 17, z: -13.3 },
  { kind: 'trashCan', x: -18, z: 13.3 },
  { kind: 'trashBags', x: -19.2, z: 12.8 },
  { kind: 'trashCan', x: 34, z: 13.3 },
  { kind: 'hydrant', x: 11.6, z: -18 },
  { kind: 'hydrant', x: -18, z: -11.6 },
  { kind: 'bench', x: 13.2, z: -22, turn: 1 },
  { kind: 'bench', x: 22, z: 13.2, turn: 2 },
  { kind: 'mailbox', x: -11.7, z: 15.5 },
  { kind: 'newsStand', x: 15.5, z: 11.8, turn: 2 },
  { kind: 'phoneBooth', x: -13.1, z: 24, turn: 1 },
  { kind: 'clock', x: 13.2, z: -15.5 },
];

/** Enemy spawn points at the street ends (spec 0003 M-7). */
export const SPAWN_POINTS: readonly Vec2[] = [
  { x: -7, z: -37 },
  { x: 7, z: -37 },
  { x: 0, z: -38 },
  { x: -7, z: 37 },
  { x: 7, z: 37 },
  { x: 0, z: 38 },
  { x: -37, z: -7 },
  { x: -37, z: 7 },
  { x: -38, z: 0 },
  { x: 37, z: -7 },
  { x: 37, z: 7 },
  { x: 38, z: 0 },
];

export const PLAYER_START: Vec2 = { x: 0, z: 0 };

/** World-space collision box of a prop, honouring its quarter-turn rotation. */
export function propBox(p: PropDef): Aabb | null {
  const fp = PROP_FOOTPRINT[p.kind];
  if (!fp) return null;
  const swap = (p.turn ?? 0) % 2 === 1;
  const hx = swap ? fp.hz : fp.hx;
  const hz = swap ? fp.hx : fp.hz;
  return { minX: p.x - hx, maxX: p.x + hx, minZ: p.z - hz, maxZ: p.z + hz, minY: 0, maxY: fp.h };
}

export function buildingBox(b: BuildingDef): Aabb {
  return { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, minY: 0, maxY: b.floors * FLOOR_HEIGHT + 0.6 };
}

export function lampBox(l: Vec2): Aabb {
  const f = LAMP_FOOTPRINT;
  return { minX: l.x - f.hx, maxX: l.x + f.hx, minZ: l.z - f.hz, maxZ: l.z + f.hz, minY: 0, maxY: f.h };
}

/** Every collision box of the map. */
export function collisionBoxes(): Aabb[] {
  return [
    ...BUILDINGS.map(buildingBox),
    ...LAMPS.map(lampBox),
    ...PROPS.map(propBox).filter((b): b is Aabb => b !== null),
  ];
}
