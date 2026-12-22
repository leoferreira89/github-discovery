import { DAMP, DRY_RATE, easeWetness, foamData, rippleData, swellGrid, wetTarget } from './wetness';
import { placeCard } from './light-cards';
import { detailData } from './detail-normal';

describe('wet surfaces and water (spec 0056 M5/W6/W2/W3)', () => {
  it('wets fast in rain and dries slowly to a damp floor once it stops', () => {
    expect(wetTarget(0)).toBe(DAMP);
    expect(wetTarget(1)).toBe(1);
    let w = DAMP;
    for (let i = 0; i < 40; i++) w = easeWetness(w, 0.8, 0.1);
    expect(w).toBeCloseTo(1, 5);
    const after30 = Array.from({ length: 300 }).reduce<number>((v) => easeWetness(v, 0, 0.1), w);
    expect(after30).toBeCloseTo(1 - 30 * DRY_RATE, 3);
    const later = Array.from({ length: 2000 }).reduce<number>((v) => easeWetness(v, 0, 0.1), after30);
    expect(later).toBe(DAMP);
  });

  it('makes a ripple texture with rings in it, tiling and seeded', () => {
    const a = rippleData(64, 20, 7);
    expect(a.length).toBe(64 * 64 * 4);
    expect(Array.from(a).some((v, i) => i % 4 === 0 && v > 0)).toBe(true);
    expect(rippleData(64, 20, 7)).toEqual(a);
  });

  it('draws foam lace at a pile and none in open water', () => {
    const { data, w, h } = foamData({ rect: { x0: 0, z0: 0, x1: 20, z1: 20 }, edges: [], piles: [[10, 10, 0.3]], hull: [] });
    const at = (x: number, z: number) => data[(Math.floor(z * 4) * w + Math.floor(x * 4)) * 4];
    expect(w).toBe(80);
    expect(h).toBe(80);
    expect(at(10.4, 10)).toBeGreaterThan(40);
    expect(at(3, 3)).toBe(0);
  });

  it('builds the swell water as one welded grid, fine only where asked and cut where told', () => {
    const g = swellGrid(0, 100, 0, 10, { x0: 40, x1: 60, z0: 0, z1: 10 }, 2, 10, [71.5]);
    const pos = g.getAttribute('position');
    const xs = new Set<number>();
    for (let i = 0; i < pos.count; i++) xs.add(pos.getX(i));
    expect(xs.has(71.5)).toBe(true);
    expect([...xs].filter((x) => x > 40 && x < 60).length).toBe(9);
    // Every quad shares its vertices with its neighbours: no cracks when it swells.
    expect(pos.count).toBe(xs.size * 6);
    expect(g.getIndex()?.count).toBe((xs.size - 1) * 5 * 6);
  });

  it('makes a tileable detail normal map', () => {
    const d = detailData(32, 97);
    expect(d.length).toBe(32 * 32 * 4);
    // Every texel's normal points out of the surface (z > 0 once unpacked).
    expect(Array.from(d).every((v, i) => i % 4 !== 2 || v > 128)).toBe(true);
  });
});

describe('light cards (spec 0056 L6)', () => {
  const wall = { minX: -20, maxX: 20, minZ: 11, maxZ: 30, minY: 0, maxY: 15 };

  it('puts a lamp\'s splash on the nearest wide tall wall, facing it', () => {
    const c = placeCard({ x: 0, y: 4.5, z: 7.6 }, [wall]);
    expect(c).not.toBeNull();
    expect(c!.z).toBeLessThan(11);
    expect(c!.z).toBeGreaterThan(10.8);
    expect(c!.nz).toBe(-1);
    expect(c!.d).toBeCloseTo(3.4);
    expect(c!.y).toBeCloseTo(4.2);
  });

  it('skips posts, invisible walls and walls out of reach', () => {
    const post = { minX: -0.2, maxX: 0.2, minZ: 9, maxZ: 9.4, minY: 0, maxY: 4 };
    expect(placeCard({ x: 0, y: 4.5, z: 7.6 }, [post])).toBeNull();
    expect(placeCard({ x: 0, y: 4.5, z: 7.6 }, [{ ...wall, unseen: true }])).toBeNull();
    expect(placeCard({ x: 0, y: 4.5, z: 0 }, [wall])).toBeNull();
  });
});
