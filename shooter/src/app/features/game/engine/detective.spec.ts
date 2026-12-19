import { describe, expect, it } from 'vitest';
import { DETECTIVE, detectiveLevel, detectiveReach } from './detective';

describe('detective mode (spec 0052)', () => {
  it('is free at level 0, and the skill adds a level a rank', () => {
    expect(detectiveLevel(false, 0)).toBe(0);
    expect(detectiveLevel(true, 0)).toBe(1);
    expect(detectiveLevel(true, 2)).toBe(3);
  });

  it('reaches 12 m with no skill, 20 m with it, and a metre more a rank past the third level', () => {
    expect(detectiveReach(0)).toBe(DETECTIVE.reach);
    expect(detectiveReach(1)).toBe(20);
    expect(detectiveReach(3)).toBe(20);
    expect(detectiveReach(5)).toBe(22);
  });
});
