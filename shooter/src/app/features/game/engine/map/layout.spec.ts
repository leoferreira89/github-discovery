import {
  CURB,
  SIDEWALK_Y,
  streetFloorY,
  SUBWAY,
  SUBWAY_BOX,
  subwayFloorY,
  AVENUE,
  BUILDINGS,
  collisionBoxes,
  END,
  FRONT,
  isWalkable,
  LAMPS,
  PLAYER_START,
  PROPS,
  propBox,
  QUAY_X,
  RIVER_ROAD_HALF,
  SIDE_STREET,
  SPAWN_POINTS,
  YARD_GATE_HALF,
  YARD_X,
} from './layout';

const boxes = collisionBoxes();
const inside = (p: { x: number; z: number }, r = 0.6) =>
  boxes.some((b) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r);
const tall = (p: { x: number; z: number }) =>
  boxes.some((b) => b.maxY >= 2.5 && p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ);

describe('Delancey Street layout (spec 0004)', () => {
  it('uses Blender models for every shop building on the street (D-10, D-11)', () => {
    expect(BUILDINGS.filter((b) => b.sign && !b.model)).toEqual([]);
  });

  it('gives each building named on the street map its own detailed model (D-10)', () => {
    const models = BUILDINGS.filter((b) => ['gunsmith', 'pierce_hart', 'tenement', 'hotel', 'pawnshop', 'lastcall'].includes(b.model ?? '')).map((b) => [b.sign?.[0], b.model]);
    expect(models).toEqual([
      ['MORELLI & SONS', 'gunsmith'],
      ['PIERCE & HART', 'pierce_hart'],
      ['THE TENEMENT', 'tenement'],
      ['THE PAWN SHOP', 'pawnshop'],
      ['RIVERSIDE HOTEL', 'hotel'],
      ['THE LAST CALL', 'lastcall'],
    ]);
  });

  it('makes the Riverside Hotel the tallest building', () => {
    const hotel = BUILDINGS.find((b) => b.sign?.[0] === 'RIVERSIDE HOTEL');
    expect(hotel?.floors).toBe(9);
    expect(Math.max(...BUILDINGS.map((b) => b.floors))).toBe(9);
  });

  it('keeps spawn points walkable and clear of every box', () => {
    for (const s of SPAWN_POINTS) {
      expect(isWalkable(s.x, s.z)).toBe(true);
      expect(inside(s)).toBe(false);
    }
  });

  it('keeps the player start clear', () => {
    expect(inside(PLAYER_START, 2.5)).toBe(false);
  });

  it('places props and lamps in walkable space', () => {
    for (const p of [...PROPS, ...LAMPS]) {
      expect(Math.abs(p.z)).toBeLessThan(FRONT);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(END + 1);
    }
  });

  it('rotates prop footprints with quarter turns', () => {
    const a = propBox({ kind: 'car', x: 0, z: 0 });
    const b = propBox({ kind: 'car', x: 0, z: 0, turn: 1 });
    expect(a && a.maxZ - a.minZ).toBeCloseTo(5);
    expect(b && b.maxX - b.minX).toBeCloseTo(5);
  });

  it('buildings never intrude into the street', () => {
    for (const b of BUILDINGS) {
      const overlapsStreet = b.minZ < FRONT && b.maxZ > -FRONT;
      if (overlapsStreet) expect(b.minX > END || b.maxX < -END).toBe(true);
    }
  });

  it('seals both building lines (alleys and the lot are fenced)', () => {
    for (let x = -END; x <= END; x += 0.5) {
      expect(tall({ x, z: -FRONT - 0.1 })).toBe(true);
      expect(tall({ x, z: FRONT + 0.1 })).toBe(true);
    }
  });

  it('closes the east end with walls the player cannot jump, but for the river gate (spec 0011)', () => {
    for (let z = -FRONT + 0.5; z < FRONT; z += 0.5) expect(tall({ x: END + 1, z })).toBe(Math.abs(z) >= RIVER_ROAD_HALF);
  });

  it('walls Thomas in at the open west end and the side street, but leaves their roads clear for the cars (spec 0019)', () => {
    for (let z = -FRONT + 0.5; z < FRONT; z += 0.5) {
      expect(tall({ x: -END - 1, z })).toBe(true);
      expect(inside({ x: AVENUE.x, z }, 0.3)).toBe(false);
    }
    for (let x = SIDE_STREET.x - SIDE_STREET.half - SIDE_STREET.walk + 0.1; x < 48; x += 0.25) expect(tall({ x, z: FRONT + 0.3 })).toBe(true);
    for (let z = FRONT + 2; z < 200; z += 1) {
      expect(inside({ x: SIDE_STREET.x - SIDE_STREET.lane, z }, 0.9)).toBe(false);
      expect(inside({ x: SIDE_STREET.x + SIDE_STREET.lane, z }, 0.9)).toBe(false);
    }
  });

  it('keeps both of Delancey\'s lanes clear for the traffic (spec 0019)', () => {
    for (let x = -END + 1; x < SIDE_STREET.x; x += 0.5) {
      for (const z of [-2.4, 2.4]) expect(inside({ x, z }, 1)).toBe(false);
    }
  });

  it('fences off the river bank and the strip behind the north row from the avenue (spec 0018)', () => {
    for (let z = AVENUE.walkZ[0]; z < -26; z += 0.5) expect(tall({ x: AVENUE.x + AVENUE.half + AVENUE.walk - 0.1, z })).toBe(true);
    for (let z = AVENUE.walkZ[0]; z < -30; z += 0.5) expect(tall({ x: AVENUE.x - AVENUE.half - AVENUE.walk + 0.1, z })).toBe(true);
  });

  it('walls in the river road out to the quay (spec 0011)', () => {
    for (let x = END + 2; x < QUAY_X - 1; x += 1) {
      expect(tall({ x, z: RIVER_ROAD_HALF + 0.5 })).toBe(true);
      expect(tall({ x, z: -RIVER_ROAD_HALF - 0.5 })).toBe(true);
      expect(inside({ x, z: 0 }, 0.5)).toBe(false);
    }
    expect(tall({ x: QUAY_X + 0.5, z: 0 })).toBe(true);
  });

  it('fences the yard off the street but for its open gate (spec 0011)', () => {
    for (let z = -FRONT + 0.25; z < FRONT; z += 0.5) {
      const fenced = boxes.some((b) => b.maxY >= 2 && YARD_X >= b.minX && YARD_X <= b.maxX && z >= b.minZ && z <= b.maxZ);
      expect(fenced).toBe(Math.abs(z) > YARD_GATE_HALF);
    }
  });

  it('puts the subway stairwell on the north sidewalk, clear of the curb, the lamps and the props, with room to pass', () => {
    expect(SUBWAY_BOX.maxZ).toBeLessThan(-CURB);
    expect(-FRONT - SUBWAY_BOX.minZ).toBeLessThan(-1.4);
    const overlap = (b: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
      b !== SUBWAY_BOX && b.minX < SUBWAY_BOX.maxX + 0.5 && b.maxX > SUBWAY_BOX.minX - 0.5 && b.minZ < SUBWAY_BOX.maxZ && b.maxZ > SUBWAY_BOX.minZ - 1.5;
    expect(collisionBoxes().filter(overlap)).toEqual([]);
    expect(subwayFloorY(SUBWAY.x1 - 0.05, -8.4)).toBeCloseTo(0.1);
    expect(subwayFloorY(SUBWAY.x0 + 0.1, -8.4)).toBeCloseTo(0.1 - SUBWAY.depth);
    expect(subwayFloorY(SUBWAY.x0, -10)).toBe(0);
  });

  it('stands people on the sidewalks, the road below them, and the subway stairs where they are', () => {
    expect(streetFloorY(0, -(CURB + 2))).toBe(SIDEWALK_Y);
    expect(streetFloorY(-40, FRONT - 0.5)).toBe(SIDEWALK_Y);
    expect(streetFloorY(0, 0)).toBe(0);
    expect(streetFloorY(42, CURB + 2)).toBe(0); // the side street's road
    expect(streetFloorY(AVENUE.x, 20)).toBe(0); // the avenue's road
    expect(streetFloorY(AVENUE.x - AVENUE.half - 1, 20)).toBe(SIDEWALK_Y);
    expect(streetFloorY(SUBWAY.x0 + 0.1, -8.4)).toBeCloseTo(0.1 - SUBWAY.depth);
    expect(streetFloorY(-15, -540)).toBe(0); // the rooms off the street
  });
});
