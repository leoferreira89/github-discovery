import { describe, expect, it } from 'vitest';
import { choreograph, choreographClear, FITS_ANYWHERE, offsetFrom, TAKEDOWNS } from './takedowns';

describe('takedowns (spec 0040)', () => {
  it('pairs each of Thomas\'s takedowns with its own falls', () => {
    expect(TAKEDOWNS.map((t) => t.n)).toEqual([1, 2, 3, 4]);
    expect(TAKEDOWNS[0].falls).toEqual(['td_unconscious']);
    expect(TAKEDOWNS[1].falls).toEqual(['knocked_back', 'knocked_stomach']);
    expect(TAKEDOWNS[2].falls).toEqual(['knocked_back', 'knocked_stomach']);
    expect(TAKEDOWNS[3].falls).toEqual(['dl_victim_ground']);
    expect(choreograph(2, 0, 0, 0, -1.5, 0).fall).toBe('knocked_back');
    expect(choreograph(2, 0, 0, 0, -1.5, 0.99).fall).toBe('knocked_stomach');
  });

  it('lines Thomas up so the blow lands on the man, wherever he stands', () => {
    for (const t of TAKEDOWNS) {
      for (const [px, pz, gx, gz] of [
        [0, 0, 0, -1.4],
        [3, 2, 4.2, 1.1],
        [-5, 7, -6.5, 7.3],
      ]) {
        const c = choreograph(t.n, px, pz, gx, gz, 0.5);
        const lands = offsetFrom(c.x, c.z, c.facing, t.thug);
        expect(lands.x).toBeCloseTo(gx, 6);
        expect(lands.z).toBeCloseTo(gz, 6);
        // One waits for the other so the blow and the fall meet.
        expect(Math.min(c.thomasWait, c.thugWait)).toBe(0);
        expect(Math.max(c.thomasWait, c.thugWait)).toBeLessThan(1.5);
      }
    }
  });

  it('turns him to face Thomas only for the falls taken face to face', () => {
    // Thomas behind him (south), the man facing north (yaw 0 faces -z).
    const away = choreograph(1, 0, 0, 0, -1.4, 0);
    expect(Math.cos(away.thugFacing)).toBeCloseTo(1, 6);
    const front = choreograph(4, 0, 0, 0, -1.4, 0);
    expect(Math.cos(front.thugFacing)).toBeCloseTo(-1, 6);
    // Drop-kicked from behind, he flies on, away from Thomas.
    expect(away.body.z).toBeLessThan(-1.4);
    // The zombie punch never turns him: he keeps the way he faced.
    expect(choreograph(3, 0, 0, 0, -1.4, 0, 0.7).thugFacing).toBe(0.7);
    expect(choreograph(3, 0, 0, 0, -1.4, 0.99, 0.7).thugFacing).toBe(0.7);
    // Nor does the Martelo.
    expect(choreograph(2, 0, 0, 0, -1.4, 0, 0.7).thugFacing).toBe(0.7);
  });

  it('plays the ground and pound 1.3 times as fast, timings with it', () => {
    const c = choreograph(4, 0, 0, 0, -1.4, 0);
    expect(c.rate).toBe(1.3);
    expect(c.seconds).toBeCloseTo(7.23 / 1.3, 6);
    expect(c.impactAt).toBeCloseTo(1.0 / 1.3, 6);
    expect(choreograph(1, 0, 0, 0, -1.4, 0).rate).toBe(1);
  });

  it('picks a takedown that keeps both men clear of a wall in front of him (spec 0041 E2)', () => {
    // He faces north (yaw 0, toward -z) with a wall 1.2 m ahead of him; Thomas is behind him, to the south.
    const clear = (_ax: number, az: number, _bx: number, bz: number) => Math.min(az, bz) > -1.2;
    for (const first of [1, 2, 4]) {
      const order = [first, ...[1, 2, 3, 4].filter((n) => n !== first)];
      const c = choreographClear(order, 0, 1.4, 0, 0, 0, clear, () => 0.5);
      expect(clear(0, 0, c.body.x, c.body.z)).toBe(true);
      expect(clear(c.x, c.z, c.thomasEnd.x, c.thomasEnd.z)).toBe(true);
    }
    // The drop kick sends him 3.9 m on: never into that wall.
    expect(choreographClear([1, 2, 3, 4], 0, 1.4, 0, 0, 0, clear, () => 0.5).takedown.n).not.toBe(1);
    // In the open the first in the order is kept; boxed in, the one that fits anywhere.
    expect(choreographClear([1, 2, 3, 4], 0, 1.4, 0, 0, 0, () => true).takedown.n).toBe(1);
    expect(choreographClear([1, 2, 4], 0, 1.4, 0, 0, 0, () => false).takedown.n).toBe(FITS_ANYWHERE);
  });
});
