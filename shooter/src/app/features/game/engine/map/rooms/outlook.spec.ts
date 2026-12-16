import { BUILDINGS, FRONT } from '../layout';
import { facadesAcross, modelToWorld, OUTLOOKS, viewToWorld, worldToView } from './outlook';

const names = (row: 'north' | 'south', x0: number, x1: number) => facadesAcross(row, x0, x1).map((f) => f.sign?.[0]);

describe('window outlooks (spec 0032)', () => {
  it('puts every window inside its own building, in its own row', () => {
    for (const [room, o] of Object.entries(OUTLOOKS)) {
      const b = BUILDINGS.find((d) => d.sign?.[0] === o.building);
      expect(b, room).toBeDefined();
      expect(o.x, room).toBeGreaterThan(b!.minX);
      expect(o.x, room).toBeLessThan(b!.maxX);
      expect(o.row === 'north' ? b!.maxZ === -FRONT : b!.minZ === FRONT, room).toBe(true);
    }
  });

  it('shows 309 and the lobby the agency across the street, and the agency the Riverside', () => {
    expect(names('south', -57, -51)).toContain('PIERCE & HART');
    expect(names('south', -50, -46)).toContain('PIERCE & HART');
    expect(names('north', -55, -49)).toEqual(['RIVERSIDE HOTEL']);
  });

  it('paints a north-row view, whose ends come out east first', () => {
    const o = OUTLOOKS.office;
    const [a, b] = [viewToWorld(o, 0, -15), viewToWorld(o, 0, 15)];
    expect(a).toBeGreaterThan(b);
    expect(facadesAcross(o.row, a, b)).toEqual(facadesAcross(o.row, b, a));
    expect(facadesAcross(o.row, a, b).map((f) => f.sign?.[0])).toContain('RIVERSIDE HOTEL');
    expect(facadesAcross(OUTLOOKS.flat.row, viewToWorld(OUTLOOKS.flat, 0, -13), viewToWorld(OUTLOOKS.flat, 0, 13)).length).toBeGreaterThan(0);
  });

  it('puts the office windows where the facade has them: west shop window and smashed back window on room +x', () => {
    // The street wall is the room's n wall (view x = room x): the west shop window's centre, room x 4.05.
    expect(viewToWorld(OUTLOOKS.office, 0, 4.05)).toBeCloseTo(-53.05);
    // The back wall is its s wall (view x = -room x): the smashed window, room x 2.1, is the west one.
    expect(viewToWorld(OUTLOOKS.officeBack, 0, -2.1)).toBeCloseTo(-51.1);
  });

  it('puts both office shop windows square across from the Riverside', () => {
    const hotel = BUILDINGS.find((b) => b.model === 'hotel')!;
    for (const lx of [-4.05, 4.05]) {
      const opposite = viewToWorld(OUTLOOKS.office, 0, lx);
      expect(opposite).toBeGreaterThan(hotel.minX);
      expect(opposite).toBeLessThan(hotel.maxX);
    }
  });

  it('shows the bar the pawn shop, the alley and the drugstore', () => {
    const across = facadesAcross('south', 3, 26);
    expect(across.map((f) => f.sign?.[0])).toEqual(['THE PAWN SHOP', 'DRUGSTORE']);
    expect(across[1].x0 - across[0].x1).toBe(6); // the alley 7..13
  });

  it('lists the fronts west to east with their storeys, the hotel tallest', () => {
    const row = facadesAcross('north', -100, 100);
    for (let i = 1; i < row.length; i++) expect(row[i].x0).toBeGreaterThanOrEqual(row[i - 1].x1);
    const hotel = row.find((f) => f.model === 'hotel')!;
    expect(Math.max(...row.map((f) => f.height))).toBe(hotel.height);
    // The model's bays in world x: 309's corner bay is the hotel's west one, at -56.75.
    expect(hotel.bays?.[0]).toBeCloseTo(-56.75);
  });

  it('turns a view the right way round: a north-row window has world west on its right', () => {
    const o = { row: 'north' as const, x: -52.2 };
    expect(viewToWorld(o, 0, 2)).toBeCloseTo(-54.2);
    expect(worldToView(o, 0, viewToWorld(o, 0, 1.3))).toBeCloseTo(1.3);
    expect(viewToWorld({ row: 'south', x: -53.35 }, -7.1, -10.5)).toBeCloseTo(-56.75); // 309, from the s wall
    expect(modelToWorld({ minX: -59, maxX: -37 }, 'south', 5.25)).toBeCloseTo(-53.25); // the hotel's fire escape
  });
});
