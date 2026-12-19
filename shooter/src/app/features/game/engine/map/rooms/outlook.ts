import { BuildingDef, BUILDINGS, FacadeStyle, FRONT } from '../layout';

/**
 * What each street window really looks out on (spec 0032): the rooms are built far off the map, so a window is given
 * the world x it stands at on Delancey Street and the row its building is in, and the view across is read from the
 * street's own buildings (map/layout.ts). Pure data, so it is tested without a renderer.
 */
export type Row = 'north' | 'south';

/** A window (or a run of windows) on Delancey: the world x at the middle of the view, its row, its sill's floor height. */
export interface Outlook {
  /** The building it is in (its sign), for the test. */
  building: string;
  row: Row;
  x: number;
  /** How far the room's floor is above the street. */
  below: number;
  /** In the building's back wall, looking away from Delancey (a north-row back window looks north). */
  back?: boolean;
}

/**
 * The street windows (spec 0032). A north-row window looks south, so the viewer's right is world west; a south-row one
 * looks north, its right world east. `x` is the world x of the middle of the view the room builds.
 */
export const OUTLOOKS = {
  // The agency's front office, at the street: its two shop windows either side of the door at -49 (room x = -49 - world
  // x). Across: the Riverside, its marquee and 309's dark corner window.
  office: { building: 'PIERCE & HART', row: 'north', x: -49, below: 0 },
  // The office's back windows (room x ±2.1; the smashed one is the west, -51.1): the back lot, the El's piers and deck
  // 11 m off (RAILWAY, z -36), the river beyond it.
  officeBack: { building: 'PIERCE & HART', row: 'north', x: -49, below: 0, back: true },
  // The Last Call, at the street: the pawn shop, the alley and the drugstore across.
  bar: { building: 'THE LAST CALL', row: 'south', x: 14.55, below: 0 },
  // The Riverside's lobby, either side of the revolving door: the agency across, the lot and its poster.
  hotelLobby: { building: 'RIVERSIDE HOTEL', row: 'south', x: -48, below: 0 },
  // 2A's bedroom in the Tenement, a floor up: the diner and the jazz club across.
  flat: { building: 'THE TENEMENT', row: 'north', x: -24.65, below: 3.9 },
  // The Riverside's 3rd floor, 305 to 309 (the room's s wall; 309 at -56.75, 305 at -49.75): the agency across.
  hotel3: { building: 'RIVERSIDE HOTEL', row: 'south', x: -53.35, below: 8.1 },
  // Morelli & Sons' shop window, east of its door at -65 (room x 0.85..3.05, so world -65.85..-68.05): the Riverside's
  // west end and the lot across.
  gunsmith: { building: 'MORELLI & SONS', row: 'north', x: -66.95, below: 0 },
} as const satisfies Record<string, Outlook>;

/** A building on the far side, in world x, with what a painter needs. */
export interface Facade {
  x0: number;
  x1: number;
  floors: number;
  style: FacadeStyle;
  sign?: readonly [string, string];
  model?: string;
  /** Ground floor and upper floor heights, the top of the parapet (m). */
  ground: number;
  floorH: number;
  height: number;
  /** Window bays, world x, if the model's are known. */
  bays?: readonly number[];
}

/** The Blender models' storey heights and bays, local x (tools/blender/*.py); the closed stores use stores.py's. */
const MODEL_FLOORS: Readonly<Record<string, { ground: number; floorH: number; bays?: readonly number[] }>> = {
  hotel: { ground: 4.8, floorH: 3.3, bays: [-8.75, -5.25, -1.75, 1.75, 5.25, 8.75] },
  pierce_hart: { ground: 4.2, floorH: 3.5, bays: [-4.8, -1.6, 1.6, 4.8] },
  tenement: { ground: 3.9, floorH: 3.2 },
  pawnshop: { ground: 4.0, floorH: 3.3, bays: [-7.6, -3.8, 0, 3.8, 7.6] },
  lastcall: { ground: 4.2, floorH: 3.3 },
  gunsmith: { ground: 4.2, floorH: 3.3 },
};

const rowOf = (b: BuildingDef): Row | null => (b.maxZ === -FRONT ? 'north' : b.minZ === FRONT ? 'south' : null);

/**
 * A model's local x to world x. North-row models face the street unturned; south-row ones are turned π (arena.ts), so
 * their local east is world west.
 */
export function modelToWorld(b: Pick<BuildingDef, 'minX' | 'maxX'>, row: Row, local: number): number {
  const c = (b.minX + b.maxX) / 2;
  return row === 'north' ? c + local : c - local;
}

/** The fronts facing a window in `row`, across the street, that reach into world x0..x1 (either order); west to east. */
export function facadesAcross(row: Row, xa: number, xb: number): Facade[] {
  const far: Row = row === 'north' ? 'south' : 'north';
  const [x0, x1] = [Math.min(xa, xb), Math.max(xa, xb)];
  return BUILDINGS.filter((b) => rowOf(b) === far && b.maxX > x0 && b.minX < x1)
    .sort((a, b) => a.minX - b.minX)
    .map((b) => {
      const m = (b.model && MODEL_FLOORS[b.model]) || { ground: 4.1, floorH: 3.3 };
      return {
        x0: b.minX,
        x1: b.maxX,
        floors: b.floors,
        style: b.style,
        sign: b.sign,
        model: b.model,
        ground: m.ground,
        floorH: m.floorH,
        height: m.ground + (b.floors - 1) * m.floorH + 0.8,
        bays: m.bays?.map((l) => modelToWorld(b, far, l)).sort((p, q) => p - q),
      };
    });
}

/** +1 if the viewer's right is world east (looking north), -1 if it is world west (looking south). */
const rightIsEast = (o: Pick<Outlook, 'row' | 'back'>) => ((o.row === 'south') !== !!o.back ? 1 : -1);

/** The world x of a point `lx` in a view built round `cx` (its own x) for a window at world `o.x` in row `o.row`. */
export function viewToWorld(o: Pick<Outlook, 'row' | 'x' | 'back'>, cx: number, lx: number): number {
  return o.x + rightIsEast(o) * (lx - cx);
}

/** The inverse: where world x `wx` falls in the view's own x. */
export function worldToView(o: Pick<Outlook, 'row' | 'x' | 'back'>, cx: number, wx: number): number {
  return cx + rightIsEast(o) * (wx - o.x);
}
