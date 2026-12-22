import type { Aabb, Surface, Vec2 } from '../../collision';

/**
 * The Whitlock (spec 0055), the third map: night two, Linden Avenue, a
 * street of Downtown's, quiet at that hour, and the old apartment house where Dr. Eleanor Graves lived and died. Pure data (no three.js): the collision, the
 * lamps, the zones, the climb and every spot the chapter uses. Built far east of Dock Seven (WX), in the same world:
 * the dock ends at x 805 and the camera's far plane is 250 m, so neither is in the other's view.
 *
 * Unlike Delancey and the dock this map goes up: every solid has a floor and a top (y0, y1), the fire escape's
 * landings and steps are solids he walks on, and her rooms are a real top floor inside the building.
 *
 *   x → east (local 0..90)               z: -38 (the back row) .. +18 (the far side of the avenue)
 *
 *          0          20   26 30            50 50.5      64           80     90
 *   z -38  ┌────────── back row (backdrop) ────────────────────────────────────┐
 *   z -25  │          ┌──────── the alley ─────────────┐ (wall at 66)           │
 *   z -20  │ corner   │m│  THE WHITLOCK  ║ fire escape  BLDG 2      BLDG 3      │
 *          │ house    │o│  (her rooms on the top floor, x 33..50)  (roof 15.5)  │
 *   z  -6  └──────────┘u└────────────────┴──────────────────────────────────────┘
 *   z -4..4               L I N D E N   A V E N U E          (police car, cordon)
 *   z   6  ──────────────── the far side (backdrop) ─────────────────────────────
 *
 * Linear by design (the user's rule for every map after Delancey): round the cordon, the alley, up the fire escape,
 * her rooms, out over the roofs to the far stairhead.
 */

/** World x of the map's west end. */
export const WX = 1200;
export const WHITLOCK_LEN = 90;

/** Local x → world x. */
export const wx = (x: number): number => WX + x;
const at = (x: number, z: number, y = 0): { x: number; y: number; z: number } => ({ x: wx(x), y, z });

/** Camera yaws (and guards' facings): forward is (-sin yaw, -cos yaw). North is −z (toward the Whitlock). */
export const YAW = { east: -Math.PI / 2, west: Math.PI / 2, north: 0, south: Math.PI } as const;

// ---------------------------------------------------------------- heights

/** Floor-to-floor height of the Whitlock, its four floors, and where her floor and the roof are (feet heights). */
export const FLOOR_H = 3.5;
/** The top floor's floor (her rooms) and its ceiling; the roof's top; the parapet's top. */
export const HER_FLOOR = 10.5;
export const HER_CEILING = 13.6;
export const ROOF = 14;
export const PARAPET = 0.9;
/** The pavements' height over the road. */
export const PAVE = 0.12;
/** The two roofs east of the Whitlock (their tops). */
export const ROOF2 = 12.3;
export const ROOF3 = 15.5;
/** The fire escape's three landings (feet heights): the second, third and top floor. */
export const LANDINGS = [3.5, 7, HER_FLOOR] as const;

// ---------------------------------------------------------------- zones

export type WhitlockZoneId = 'avenue' | 'alley' | 'escape' | 'rooms' | 'roofs';

export interface WhitlockZone {
  id: WhitlockZoneId;
  /** Where he stands if he starts again here (a checkpoint), and which way he looks. */
  start: { x: number; y: number; z: number; yaw: number };
}

/**
 * The zones are steps of the mission, not stretches of ground (the map folds back on itself as it climbs): the chapter
 * moves him on from one to the next as he does what each asks.
 */
export const WHITLOCK_ZONES: readonly WhitlockZone[] = [
  { id: 'avenue', start: { ...at(3, 4.9, PAVE), yaw: YAW.east } },
  { id: 'alley', start: { ...at(28, -19), yaw: YAW.north } },
  { id: 'escape', start: { ...at(36, -20.75, LANDINGS[0]), yaw: YAW.east } },
  { id: 'rooms', start: { ...at(39.4, -18.9, HER_FLOOR), yaw: YAW.south } },
  { id: 'roofs', start: { ...at(42.5, -18, ROOF), yaw: YAW.east } },
];

// ---------------------------------------------------------------- solids

/**
 * What a solid is, for the builder to dress (the collision box is the same either way).
 * - facade: a building's street front (the Whitlock's own is 'whitlock'); back: a building's back on the alley;
 *   backdrop: buildings he only sees (the far side, the back row);
 * - whitlock: the Whitlock's lower floors, solid (only her floor is built inside);
 * - wall: an interior wall of her floor; slab: a floor or a roof; parapet: a roof's low wall;
 * - kerb: a pavement's raised edge; tree: a linden's trunk; car: a parked car; policeCar: the patrol car;
 * - landing / step / rail: the fire escape; stairhead: the little house over a roof's stair; tank: a water tank's
 *   legs; chimney; skylight; vent;
 * - furniture: her things (tag says which); bins / dumpster: the alley's; fence: chain-link or boards; edge: an
 *   invisible wall (dress nothing);
 * - busStop, hydrant, bench: the avenue's.
 */
export type WhitlockSolidKind =
  | 'facade'
  | 'back'
  | 'backdrop'
  | 'whitlock'
  | 'wall'
  | 'slab'
  | 'parapet'
  | 'kerb'
  | 'tree'
  | 'car'
  | 'policeCar'
  | 'landing'
  | 'step'
  | 'rail'
  | 'stairhead'
  | 'tank'
  | 'chimney'
  | 'skylight'
  | 'vent'
  | 'furniture'
  | 'bins'
  | 'dumpster'
  | 'fence'
  | 'edge'
  | 'busStop'
  | 'hydrant'
  | 'bench';

export interface WhitlockSolid {
  kind: WhitlockSolidKind;
  /** Local x (0..90), z, and the height it stands from and to (m). */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** A name for the builder ("wardrobe", "dresser"): what the chapter refers to, or what a facade looks like. */
  tag?: string;
}

const s = (kind: WhitlockSolidKind, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, tag?: string): WhitlockSolid => ({
  kind,
  x0,
  x1,
  z0,
  z1,
  y0,
  y1,
  tag,
});

/** The Whitlock's walls on her floor, 0.3 m thick; her floor is x 30..50 × z -20..-6. */
const F = HER_FLOOR;
const C = HER_CEILING;

/** The fire escape: on the Whitlock's back wall (z -20), x 35..43; the landings 1.4 m out over the alley. */
export const ESCAPE = { x0: 35, x1: 43.4, z0: -21.4, z1: -20, stairZ0: -22.3, stairZ1: -21.4, rise: 0.25, run: 0.3 } as const;

/** The flights between the landings: 14 steps of 0.25 m, the first going west from the first landing, the second back east. */
function flights(): WhitlockSolid[] {
  const out: WhitlockSolid[] = [];
  const n = Math.round((LANDINGS[1] - LANDINGS[0]) / ESCAPE.rise);
  for (let f = 0; f < 2; f++) {
    const base = LANDINGS[f];
    for (let i = 1; i <= n; i++) {
      const top = base + i * ESCAPE.rise;
      // Flight 0 climbs west from its foot pad (x 42.6, to x 38.4); flight 1 east from its pad (x 35.8, to x 40).
      const xa = f === 0 ? 42.6 - i * ESCAPE.run : 35.8 + (i - 1) * ESCAPE.run;
      out.push(s('step', xa, xa + ESCAPE.run, ESCAPE.stairZ0, ESCAPE.stairZ1, top - 0.06, top, `flight${f}`));
      // Its rails, in short lengths that follow the steps (every third): the outer one all the way; the inner one (on the
      // landings' side, 2026-12-20: he could step off the flight onto the landing below) short of the top three steps,
      // where he steps off onto the landing above.
      const rx0 = xa - (f === 0 ? 0.6 : 0);
      const rx1 = xa + ESCAPE.run + (f === 0 ? 0 : 0.6);
      if (i % 3 === 1) out.push(s('rail', rx0, rx1, ESCAPE.stairZ0 - 0.05, ESCAPE.stairZ0, top, top + 0.95, `flightRail${f}`));
      if (i % 3 === 1 && i <= 10) out.push(s('rail', rx0, rx1, ESCAPE.stairZ1 - 0.05, ESCAPE.stairZ1 - 0.01, top, top + 0.95, `flightInner${f}`));
    }
  }
  // Each flight's foot: a pad out from its landing's end (flight 0's at the first landing's east end, flight 1's at the
  // second's west end), railed on its two open sides.
  const Z0 = ESCAPE.stairZ0;
  const Z1 = ESCAPE.stairZ1;
  const [L0, L1, L2] = LANDINGS;
  out.push(s('landing', 42.6, ESCAPE.x1, Z0, Z1, L0 - 0.08, L0, 'pad0'));
  out.push(s('rail', 42.6, ESCAPE.x1 + 0.05, Z0 - 0.05, Z0, L0, L0 + 1.0, 'padRail0'));
  out.push(s('rail', ESCAPE.x1, ESCAPE.x1 + 0.05, Z0, Z1, L0, L0 + 1.0, 'padRail0'));
  out.push(s('landing', ESCAPE.x0, 35.8, Z0, Z1, L1 - 0.08, L1, 'pad1'));
  out.push(s('rail', ESCAPE.x0 - 0.05, 35.8, Z0 - 0.05, Z0, L1, L1 + 1.0, 'padRail1'));
  out.push(s('rail', ESCAPE.x0 - 0.05, ESCAPE.x0, Z0, Z1, L1, L1 + 1.0, 'padRail1'));
  // Each flight's head: a rail across the lane past its top step (beyond it is the air over the flight below).
  out.push(s('rail', 38.35, 38.4, Z0, Z1 - 0.05, L1, L1 + 0.95, 'headRail0'));
  out.push(s('rail', 40.0, 40.05, Z0, Z1 - 0.05, L2, L2 + 1.0, 'headRail1'));
  return out;
}

export const WHITLOCK_SOLIDS: readonly WhitlockSolid[] = [
  // ------------------------------------------------ the avenue's edges
  s('edge', -2, -1, -6, 18, 0, 6),
  s('edge', 89, 90, -6, 18, 0, 6),
  s('kerb', -1, 89, -6, -4, 0, PAVE, 'north'),
  s('kerb', -1, 89, 4, 6, 0, PAVE, 'south'),
  // The far side: a row of fronts, lit here and there (backdrop, solid to stop him).
  s('backdrop', -1, 22, 6, 18, 0, 13, 'farRowA'),
  s('backdrop', 22, 44, 6, 18, 0, 11, 'farRowB'),
  s('backdrop', 44, 55, 6, 18, 0, 14, 'farRowC'),
  // The Linden Diner's house (2026-12-21): he goes in, so it is solid over the diner's ceiling and behind its kitchen
  // (its own walls and furniture: whitlock-diner.ts's dinerBoxes).
  s('backdrop', 55, 66, 6, 18, 3.25, 14, 'farRowC'),
  s('backdrop', 55, 66, 14.6, 18, 0, 3.25, 'farRowC'),
  s('backdrop', 66, 89, 6, 18, 0, 12, 'farRowD'),
  // The north side: the corner house, the alley's mouth, the Whitlock, two more.
  s('facade', -1, 26, -20, -6, 0, 13, 'corner'),
  s('whitlock', 30, 50, -20, -6, 0, F),
  s('facade', 50.5, 64, -20, -6, 0, ROOF2, 'lindenArms'),
  s('facade', 64, 80, -20, -6, 0, ROOF3, 'mercantile'),
  s('facade', 80, 89, -20, -6, 0, 11, 'end'),
  // Between the Whitlock and the Linden Arms: a hand's width, boarded at the front, planked over at the roofs.
  s('fence', 50, 50.5, -20, -6, 0, 3, 'gap'),
  s('slab', 50, 50.5, -20, -6, ROOF2 - 0.2, ROOF2, 'planks'),

  // ------------------------------------------------ the avenue
  ...[8, 18, 34, 56, 72, 84].map((x) => s('tree', x - 0.2, x + 0.2, -5.2, -4.8, 0, 3.2)),
  ...[13, 28, 46, 62, 78].map((x) => s('tree', x - 0.2, x + 0.2, 4.8, 5.2, 0, 3.2)),
  // The cars are the 1940s fleet's (whitlock-cars.ts: LINDEN_SIZE), each solid its model's footprint, its height to the roof.
  s('car', 9.25, 14.45, 2.03, 3.96, 0, 1.75, 'sedan'),
  s('car', 51.8, 56.9, 2.02, 3.96, 0, 1.72, 'coupe'),
  s('car', 65.7, 71.0, -3.97, -2.0, 0, 1.91, 'van'),
  s('policeCar', 35.0, 40.2, -3.96, -1.99, 0, 1.82),
  s('busStop', 21, 23.6, 5.0, 5.6, 0, 2.6),
  s('hydrant', 31.6, 31.9, -5.3, -5.0, 0, 0.75),
  s('bench', 58.5, 60.5, 5.1, 5.6, 0, 0.9),
  // The cordon: sawhorses either side of the Whitlock's steps (the tape runs between them).
  s('fence', 33.2, 33.6, -5.9, -4.4, 0, 1.0, 'sawhorse'),
  s('fence', 46.4, 46.8, -5.9, -4.4, 0, 1.0, 'sawhorse'),
  // And across the avenue's two ends (2026-12-21): the police have closed it to traffic. They are the stop he sees where
  // the invisible walls are (the edges, just past them); the cross streets run on beyond.
  ...[-0.6, 88.2].flatMap((x) => [
    s('fence', x, x + 0.4, -5.95, -4.45, 0, 1.0, 'sawhorse'),
    s('fence', x, x + 0.4, -4.05, -1.65, 0, 1.0, 'sawhorse'),
    s('fence', x, x + 0.4, -1.2, 1.2, 0, 1.0, 'sawhorse'),
    s('fence', x, x + 0.4, 1.65, 4.05, 0, 1.0, 'sawhorse'),
    s('fence', x, x + 0.4, 4.45, 5.95, 0, 1.0, 'sawhorse'),
  ]),

  // ------------------------------------------------ the alley (z -25..-20, x 20..66)
  s('back', -1, 89, -38, -25, 0, 12, 'backRow'),
  s('fence', 19.6, 20, -25, -20, 0, 3.2, 'boards'),
  s('fence', 66, 66.4, -25, -20, 0, 3.6, 'brick'),
  s('bins', 31, 33.6, -24.9, -24.1, 0, 1.0, 'broom'),
  s('dumpster', 45, 47.2, -24.9, -23.6, 0, 1.4),
  s('dumpster', 23, 25.2, -24.9, -23.6, 0, 1.4),
  s('bins', 56, 57.6, -24.9, -24.1, 0, 1.0),
  s('bins', 26.4, 27.6, -20.9, -20.1, 0, 1.0),

  // ------------------------------------------------ the fire escape
  ...LANDINGS.map((y, i) => s('landing', ESCAPE.x0, ESCAPE.x1, ESCAPE.z0, ESCAPE.z1, y - 0.08, y, `landing${i}`)),
  ...flights(),
  // Rails: along each landing's outer edge, but open where its flights come on and go off.
  // Open where the drop ladder comes up (x 36.2).
  s('rail', ESCAPE.x0, 35.6, -21.45, -21.4, LANDINGS[0], LANDINGS[0] + 1.0),
  s('rail', 36.8, 42.4, -21.45, -21.4, LANDINGS[0], LANDINGS[0] + 1.0),
  // Each flight's head gap a metre wide from its head rail (2026-12-20: the top one was 0.5 m, under his 0.56 m).
  s('rail', 36, 38.3, -21.45, -21.4, LANDINGS[1], LANDINGS[1] + 1.0),
  s('rail', 39.4, ESCAPE.x1, -21.45, -21.4, LANDINGS[1], LANDINGS[1] + 1.0),
  s('rail', ESCAPE.x0, 39.0, -21.45, -21.4, LANDINGS[2], LANDINGS[2] + 1.0),
  s('rail', 40.2, ESCAPE.x1, -21.45, -21.4, LANDINGS[2], LANDINGS[2] + 1.0),
  ...LANDINGS.flatMap((y) => [
    s('rail', ESCAPE.x0 - 0.05, ESCAPE.x0, -21.45, -20, y, y + 1.0),
    s('rail', ESCAPE.x1, ESCAPE.x1 + 0.05, -21.45, -20, y, y + 1.0),
  ]),

  // ------------------------------------------------ her floor (x 30..50, z -20..-6, feet at HER_FLOOR)
  // Outer walls.
  s('wall', 30, 50, -6.3, -6, F, C, 'front'),
  s('wall', 30, 50, -20, -19.7, F, C, 'back'),
  s('wall', 30, 30.3, -20, -6, F, C, 'west'),
  s('wall', 49.7, 50, -20, -6, F, C, 'east'),
  // The partition between the living room (front) and the rooms behind, a door to the bedroom and one to the kitchen;
  // and the stair landing's door into the living room.
  // (Doorways 1.6 m and more: the Eye's men are broad, and walk through them.)
  s('wall', 30.3, 30.6, -14.15, -13.85, F, C),
  s('wall', 32.6, 36.7, -14.15, -13.85, F, C),
  s('wall', 38.3, 44.8, -14.15, -13.85, F, C),
  s('wall', 46.4, 49.7, -14.15, -13.85, F, C),
  // The stair landing (x 30.3..33): a wall to the bedroom.
  s('wall', 32.85, 33.15, -19.7, -14.15, F, C),
  // Bedroom | kitchen.
  s('wall', 41.85, 42.15, -19.7, -14.15, F, C),
  // The ceiling and the roof.
  s('slab', 30, 50, -20, -6, C, ROOF),
  // Her things (furniture he cannot walk through).
  s('furniture', 33.3, 34.5, -15.7, -14.2, F, F + 2.1, 'wardrobe'),
  s('furniture', 36.4, 38.8, -19.6, -17.5, F, F + 0.6, 'bed'),
  s('furniture', 40, 41.6, -19.65, -19.1, F, F + 0.85, 'dresser'),
  s('furniture', 46.2, 48.6, -7.0, -6.35, F, F + 0.8, 'desk'),
  s('furniture', 33.8, 36.6, -9.2, -8.0, F, F + 0.8, 'sofa'),
  s('furniture', 30.35, 31.4, -12, -8.5, F, F + 1.9, 'bookcase'),
  s('furniture', 42.2, 45, -19.65, -19.05, F, F + 0.9, 'counter'),
  s('furniture', 48.6, 49.65, -19.65, -18.4, F, F + 1.7, 'icebox'),
  s('furniture', 44, 45.6, -16.8, -15.8, F, F + 0.75, 'table'),

  // ------------------------------------------------ the roofs
  // The Whitlock's parapet, open on its east side where he drops to the Linden Arms.
  s('parapet', 30, 50, -6.3, -6, ROOF, ROOF + PARAPET),
  s('parapet', 30, 50, -20, -19.7, ROOF, ROOF + PARAPET),
  s('parapet', 30, 30.3, -20, -6, ROOF, ROOF + PARAPET),
  s('parapet', 49.7, 50, -20, -14.4, ROOF, ROOF + PARAPET),
  s('parapet', 49.7, 50, -11.6, -6, ROOF, ROOF + PARAPET),
  s('tank', 44.5, 47.5, -18.6, -15.6, ROOF, ROOF + 6, 'waterTower'),
  s('chimney', 31, 32.2, -8, -7, ROOF, ROOF + 2.2),
  s('chimney', 38, 39, -12.6, -11.6, ROOF, ROOF + 1.6),
  s('skylight', 34, 36.4, -12.4, -10.6, ROOF, ROOF + 0.7),
  s('stairhead', 30.3, 33.4, -19.7, -15.6, ROOF, ROOF + 2.6, 'whitlockStair'),
  // The Linden Arms (top ROOF2): its parapet, a coop, chimneys, washing lines.
  s('parapet', 50.5, 64, -6.3, -6, ROOF2, ROOF2 + PARAPET),
  s('parapet', 50.5, 64, -20, -19.7, ROOF2, ROOF2 + PARAPET),
  s('chimney', 54, 55.2, -8.4, -7.2, ROOF2, ROOF2 + 2),
  s('chimney', 60, 61.2, -17.8, -16.6, ROOF2, ROOF2 + 2),
  s('vent', 57, 58, -12.5, -11.5, ROOF2, ROOF2 + 1.1),
  s('furniture', 51.6, 54.2, -18.8, -16.6, ROOF2, ROOF2 + 1.8, 'coop'),
  // The Mercantile (top ROOF3): parapet, its stairhead (the way down and out), a tank, skylights.
  s('parapet', 64, 80, -6.3, -6, ROOF3, ROOF3 + PARAPET),
  s('parapet', 64, 80, -20, -19.7, ROOF3, ROOF3 + PARAPET),
  s('parapet', 79.7, 80, -20, -6, ROOF3, ROOF3 + PARAPET),
  s('stairhead', 72, 75.4, -12.4, -9, ROOF3, ROOF3 + 2.6, 'mercantileStair'),
  s('tank', 66, 69, -18.8, -15.8, ROOF3, ROOF3 + 5.4, 'waterTower'),
  s('skylight', 67, 69.4, -11, -9.4, ROOF3, ROOF3 + 0.7),
  s('skylight', 76, 78.4, -16.6, -15, ROOF3, ROOF3 + 0.7),
  s('vent', 70.4, 71.2, -7.8, -7, ROOF3, ROOF3 + 1.2),
  // The small things on the three roofs (2026-12-20): a hatch on each, goosenecks and soil stacks (whitlock-roofkit).
  s('vent', 38.2, 39.1, -17.0, -16.1, ROOF, ROOF + 0.38, 'hatch'),
  s('vent', 47.9, 48.5, -8.4, -7.8, ROOF, ROOF + 1.06, 'gooseneck'),
  s('vent', 59.6, 60.5, -8.9, -8.0, ROOF2, ROOF2 + 0.38, 'hatch'),
  s('vent', 63.0, 63.4, -18.7, -18.3, ROOF2, ROOF2 + 0.81, 'stack'),
  s('vent', 76.6, 77.5, -8.3, -7.4, ROOF3, ROOF3 + 0.38, 'hatch'),
  s('vent', 78.2, 78.8, -18.9, -18.3, ROOF3, ROOF3 + 1.06, 'gooseneck'),
  s('vent', 65.7, 66.1, -8.2, -7.8, ROOF3, ROOF3 + 0.81, 'stack'),
];

/** What the solids are made of, where a bullet should show it (the rest is brick, and stone from above). */
const SURFACE: Partial<Record<WhitlockSolidKind, Surface>> = {
  wall: 'plaster', kerb: 'stone', tree: 'wood', car: 'metal', policeCar: 'metal', landing: 'metal', step: 'metal', rail: 'metal', tank: 'wood', skylight: 'glass',
  vent: 'metal', furniture: 'wood', bins: 'metal', dumpster: 'metal', fence: 'wood', busStop: 'metal', hydrant: 'metal', bench: 'wood',
};

/** The collision boxes (world coordinates), for movement, bullets and sight. */
export function whitlockBoxes(): Aabb[] {
  // The invisible walls, and the alley's two ends, go up out of his reach (2026-12-20: map-bounds.ts has the rest).
  return WHITLOCK_SOLIDS.map((b) => ({
    minX: wx(b.x0),
    maxX: wx(b.x1),
    minZ: b.z0,
    maxZ: b.z1,
    minY: b.y0,
    maxY: b.y1,
    ...(b.kind === 'edge' ? { unseen: true, sky: true } : {}),
    ...(b.kind === 'car' || b.kind === 'policeCar' ? { body: true } : {}),
    ...(SURFACE[b.kind] ? { surface: b.tag === 'icebox' ? 'metal' : b.tag === 'brick' ? 'brick' : SURFACE[b.kind] } : {}),
    ...(b.kind === 'fence' && (b.tag === 'boards' || b.tag === 'brick') ? { sky: true } : {}),
    ...(SIGHT[b.kind] && b.tag !== 'boards' && b.tag !== 'brick' ? { sight: SIGHT[b.kind] } : {}),
  }));
}
/** Where the men walk (spec 0057 N1, story/nav.ts): the avenue, the alley, her rooms, and each roof. */
export const WHITLOCK_FLOORS = [
  { minX: wx(-1), maxX: wx(89), minZ: -6, maxZ: 6, y: 0 },
  { minX: wx(-1), maxX: wx(89), minZ: -25, maxZ: -20, y: 0 },
  { minX: wx(30), maxX: wx(50), minZ: -20, maxZ: -6, y: HER_FLOOR },
  { minX: wx(30), maxX: wx(50), minZ: -20, maxZ: -6, y: ROOF },
  { minX: wx(50), maxX: wx(64), minZ: -20, maxZ: -6, y: ROOF2 },
  { minX: wx(64), maxX: wx(80), minZ: -20, maxZ: -6, y: ROOF3 },
] as const;
/** Through the gap in the Whitlock's parapet and down onto the Linden Arms: the one roof a man can follow him to. */
export const WHITLOCK_DROPS = [{ from: { x: wx(49.4), y: ROOF, z: -13 }, to: { x: wx(51.3), y: ROOF2, z: -13 } }] as const;

/** What the guards see through (spec 0057 P1): iron railings and grating, wire, the sawhorses, a tank's legs. */
const SIGHT: Partial<Record<WhitlockSolidKind, Aabb['sight']>> = { rail: 'see', landing: 'see', step: 'see', fence: 'see', tank: 'part' };

// ---------------------------------------------------------------- lamps

/**
 * A lamp: 'pole' an avenue lamp on its post; 'wall' a caged lamp on a wall; 'hang' a shaded bulb under a ceiling;
 * 'table' her reading lamp. `y` is the glass's height; `floor` the floor it lights (for litAt indoors and on roofs).
 */
export interface WhitlockLamp {
  kind: 'pole' | 'wall' | 'hang' | 'table';
  x: number;
  z: number;
  y: number;
  reach: number;
  floor: number;
}

const lamp = (kind: WhitlockLamp['kind'], x: number, z: number, y: number, reach: number, floor = 0): WhitlockLamp => ({ kind, x: wx(x), z, y, reach, floor });

export const WHITLOCK_LAMPS: readonly WhitlockLamp[] = [
  // The avenue: posts on both pavements; the one by the Whitlock's steps lights the cordon.
  lamp('pole', 12, -5.4, 5.2, 7),
  lamp('pole', 24, 5.4, 5.2, 7),
  lamp('pole', 42, -5.4, 5.2, 7.5),
  lamp('pole', 60, 5.4, 5.2, 7),
  lamp('pole', 76, -5.4, 5.2, 7),
  // The alley: one caged lamp over the Linden Arms's back door; the Whitlock's own is broken (dark under the escape).
  lamp('wall', 53, -20.3, 3.4, 6),
  // Her living room: the reading lamp the police left on.
  lamp('table', 47.9, -6.7, F + 1.25, 4.5, F),
  // The roofs: a caged lamp on the Mercantile's stairhead.
  lamp('wall', 73.7, -8.75, ROOF3 + 2.2, 6, ROOF3),
];

// ---------------------------------------------------------------- the policemen and the Eye's men

/** Where the police may not have him (spec 0055): past the tape, in the alley, or anywhere off the ground. */
export function restricted(lx: number, y: number, z: number): boolean {
  if (y > 1.2) return true;
  if (z < -19.6) return true; // the alley
  if (lx > 26 && lx < 30 && z < -6.4) return true; // its mouth
  return lx > 33.2 && lx < 46.8 && z < -4.5; // inside the tape
}

// ---------------------------------------------------------------- spots

/** Loose rocks (the user's rule: every stealth map; he carries five). With their heights. */
export const WHITLOCK_ROCKS: readonly { x: number; y: number; z: number }[] = [
  at(17.6, 4.7, PAVE), // a linden's planter, by the bus stop
  at(28.6, -23.6), // the alley, by its mouth
  at(41.6, -20.35, LANDINGS[1]), // a flower box on the second landing
  at(56, -9.8, ROOF2), // the Linden Arms's gravel
  at(65.5, -12, ROOF3),
];

export const WHITLOCK_SPOTS = {
  /** The policeman at the tape, and the patrol car's open window (its radio). */
  copDoor: at(40, -4.7, PAVE),
  radio: at(37.6, -1.9),
  /** The bus stop's timetable (no times on it). */
  busStop: at(22.3, 4.6, PAVE),
  /** The linden leaves on the pavement by the steps (seen in detective mode). */
  leaves: at(36.5, -5.2, PAVE),
  /** The broom in the alley's bins; the drop ladder's foot (pulled up); the cellar door, chained. */
  broom: at(32.3, -23.7),
  // The climbs (this one, the roof's, the Mercantile's): his feet 0.42 m out from the rungs, and a yaw that faces him
  // AWAY from them, which is how he faces them: the climb clip faces the other way from his other clips (map 1's
  // fire-ladder.ts). The user, 2026-12-20: "Pierce is climbing every ladder from the wrong side".
  ladder: { ...at(36.2, -22.02), yaw: YAW.north },
  cellar: at(48.6, -20.35),
  /** The hiding places in the alley: behind the two dumpsters. */
  hideA: at(46.1, -23.1),
  hideB: at(24.1, -23.1),
  /** Her window, from the top landing, and from inside. */
  windowOut: at(39.4, -20.7, HER_FLOOR),
  windowIn: at(39.4, -18.9, HER_FLOOR),
  /** The ladder from the top landing to the roof (its foot, facing the wall). */
  roofLadder: { ...at(42.9, -20.56, HER_FLOOR), yaw: YAW.north },
  /** Her things. */
  rug: at(40.5, -10.5, HER_FLOOR),
  knife: at(43.2, -18.6, HER_FLOOR),
  folders: at(47.4, -7.6, HER_FLOOR),
  diploma: at(35.5, -6.9, HER_FLOOR),
  frame: at(40.8, -18.6, HER_FLOOR),
  wardrobe: at(33.9, -16.3, HER_FLOOR),
  /** Where the clean-up crew come in (the stair landing), stand and talk, and go. */
  crewIn: at(31.6, -18.2, HER_FLOOR),
  crewDoor: at(31.7, -13.4, HER_FLOOR),
  crewTalk: at(38.4, -10.9, HER_FLOOR),
  crewHall: at(37.5, -13.1, HER_FLOOR),
  /** In front of the wardrobe, where one of them stands and thinks about opening it. */
  crewWardrobe: at(35.4, -15.1, HER_FLOOR),
  crewBedDoor: at(37.5, -15.3, HER_FLOOR),
  crewSearch: at(39.6, -16.2, HER_FLOOR),
  /** The roofs: the drop to the Linden Arms, the ladder up the Mercantile's wall, the far stairhead's door. */
  drop: at(50.4, -13, ROOF),
  mercLadder: { ...at(63.44, -13.2, ROOF2), yaw: YAW.west },
  stairDoor: at(73.7, -8.6, ROOF3),
} as const;

/** The opening shot: down Linden Avenue under the lindens, to him at the corner. */
export const WHITLOCK_SHOT = {
  duration: 7,
  path: [
    [wx(70), 14, -2],
    [wx(38), 6.5, 8],
    [wx(5), 2.6, 7.5],
  ] as [number, number, number][],
  look: [
    [wx(40), 8, -8],
    [wx(40), 3, -6],
    [wx(12), 1.6, 3],
  ] as [number, number, number][],
  title: 'CHAPTER THREE',
  subtitle: 'THE WHITLOCK',
};

/** Points (world, x/z) for tests and the builder: is (x, z) inside the map's walkable outdoors at street level? */
export const AVENUE: { x0: number; x1: number; z0: number; z1: number } = { x0: wx(0), x1: wx(88), z0: -4, z1: 4 };
export const ALLEY: { x0: number; x1: number; z0: number; z1: number } = { x0: wx(20), x1: wx(66), z0: -25, z1: -20 };
/** A spot as the chapter uses it (world x, z; feet height y). */
export type WhitlockSpot = Vec2 & { y: number };
