import { BUILDINGS, collisionBoxes, isWalkable, LAMPS, PLAYER_START, PROPS, propBox, SPAWN_POINTS, HALF } from './layout';

const inside = (p: { x: number; z: number }, r = 0.6) =>
  collisionBoxes().some((b) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r);

describe('city layout', () => {
  it('has 16 corner + 8 street-end buildings', () => {
    expect(BUILDINGS).toHaveLength(24);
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
    for (const p of [...PROPS, ...LAMPS]) expect(isWalkable(p.x, p.z)).toBe(true);
  });

  it('rotates prop footprints with quarter turns', () => {
    const a = propBox({ kind: 'car', x: 0, z: 0 });
    const b = propBox({ kind: 'car', x: 0, z: 0, turn: 1 });
    expect(a && a.maxZ - a.minZ).toBeCloseTo(4.7);
    expect(b && b.maxX - b.minX).toBeCloseTo(4.7);
  });

  it('buildings never intrude into the streets', () => {
    for (const b of BUILDINGS) {
      const overlapsXStreet = b.minX < 14 && b.maxX > -14;
      const overlapsZStreet = b.minZ < 14 && b.maxZ > -14;
      if (overlapsXStreet) expect(b.minZ >= HALF || b.maxZ <= -HALF).toBe(true);
      if (overlapsZStreet) expect(b.minX >= HALF || b.maxX <= -HALF).toBe(true);
    }
  });
});
