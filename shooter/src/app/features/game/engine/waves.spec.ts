import { CONFIG } from './config';
import { composeWave, pickSpawnPoint } from './waves';

describe('waves', () => {
  it('spawns 3 + 2n enemies', () => {
    expect(composeWave(1)).toHaveLength(5);
    expect(composeWave(4)).toHaveLength(11);
  });

  it('only spawns grunts before the gunner wave', () => {
    expect(composeWave(1, () => 0)).toEqual(Array(5).fill('grunt'));
  });

  it('mixes in gunners from the gunner wave on', () => {
    expect(composeWave(CONFIG.waves.gunnerFromWave, () => 0).every((k) => k === 'gunner')).toBe(true);
    expect(composeWave(CONFIG.waves.gunnerFromWave, () => 0.99).every((k) => k === 'grunt')).toBe(true);
  });

  it('picks spawn points far enough from the player', () => {
    const points = [
      { x: 0, z: 5 },
      { x: 0, z: 30 },
      { x: 30, z: 0 },
    ];
    let seed = 1;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 50; i++) {
      const p = pickSpawnPoint({ x: 0, z: 0 }, points, rnd);
      expect(Math.hypot(p.x, p.z)).toBeGreaterThanOrEqual(CONFIG.waves.minSpawnDistance - 2);
    }
  });

  it('falls back to the farthest point when none is far enough', () => {
    const p = pickSpawnPoint({ x: 0, z: 0 }, [{ x: 1, z: 0 }, { x: 5, z: 0 }], () => 0.5);
    expect(p.x).toBeCloseTo(5);
  });
});
