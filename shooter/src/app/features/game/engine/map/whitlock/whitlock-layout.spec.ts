import { describe, expect, it } from 'vitest';
import { DOCK_X } from '../dock/dock-layout';
import {
  ESCAPE,
  HER_FLOOR,
  LANDINGS,
  restricted,
  WHITLOCK_LAMPS,
  WHITLOCK_ROCKS,
  WHITLOCK_SOLIDS,
  WHITLOCK_SPOTS,
  WHITLOCK_ZONES,
  whitlockBoxes,
  WX,
  wx,
} from './whitlock-layout';

/** Is a man of radius r standing with his feet at (x, y, z) inside any solid (world x)? */
function blocked(x: number, y: number, z: number, r = 0.3): string | null {
  for (const b of WHITLOCK_SOLIDS) {
    const inXZ = x + r > wx(b.x0) && x - r < wx(b.x1) && z + r > b.z0 && z - r < b.z1;
    // His body from his feet to 1.7 m up overlaps it (standing on its top is fine).
    const inY = y + 1.7 > b.y0 && y < b.y1 - 0.02;
    if (inXZ && inY) return `${b.kind}${b.tag ? `:${b.tag}` : ''} ${b.x0}..${b.x1} × ${b.z0}..${b.z1} y ${b.y0}..${b.y1}`;
  }
  return null;
}

describe('the Whitlock layout (spec 0055)', () => {
  it('is out of sight of the dock (past its end and the camera far plane)', () => {
    expect(WX).toBeGreaterThan(DOCK_X + 205 + 250);
  });

  it('has well-formed solids', () => {
    for (const b of WHITLOCK_SOLIDS) {
      expect(b.x1, `${b.kind} ${b.tag}`).toBeGreaterThan(b.x0);
      expect(b.z1, `${b.kind} ${b.tag}`).toBeGreaterThan(b.z0);
      expect(b.y1, `${b.kind} ${b.tag}`).toBeGreaterThan(b.y0);
      expect(b.x0).toBeGreaterThanOrEqual(-2);
      expect(b.x1).toBeLessThanOrEqual(90);
    }
    expect(whitlockBoxes().length).toBe(WHITLOCK_SOLIDS.length);
  });

  it('has fire-escape flights he can climb (each step within the controller autostep)', () => {
    for (const f of ['flight0', 'flight1']) {
      const steps = WHITLOCK_SOLIDS.filter((b) => b.tag === f).sort((a, b) => a.y1 - b.y1);
      expect(steps.length).toBe(14);
      const base = f === 'flight0' ? LANDINGS[0] : LANDINGS[1];
      expect(steps[0].y1 - base).toBeLessThanOrEqual(0.35);
      for (let i = 1; i < steps.length; i++) expect(steps[i].y1 - steps[i - 1].y1).toBeLessThanOrEqual(0.35);
      expect(steps[steps.length - 1].y1).toBeCloseTo(f === 'flight0' ? LANDINGS[1] : LANDINGS[2]);
      // The steps sit in the stair lane, outside the landings.
      for (const s of steps) expect(s.z0).toBeGreaterThanOrEqual(ESCAPE.stairZ0 - 0.01);
    }
  });

  it('leaves a gap in each landing rail where its flights come on and go off', () => {
    const top0 = WHITLOCK_SOLIDS.filter((b) => b.tag === 'flight0').sort((a, b) => b.y1 - a.y1)[0];
    const foot1 = WHITLOCK_SOLIDS.filter((b) => b.tag === 'flight1').sort((a, b) => a.y1 - b.y1)[0];
    const top1 = WHITLOCK_SOLIDS.filter((b) => b.tag === 'flight1').sort((a, b) => b.y1 - a.y1)[0];
    const railAt = (x: number, y: number) =>
      WHITLOCK_SOLIDS.some((b) => b.kind === 'rail' && b.z0 >= -21.46 && b.z1 <= -21.39 && x > b.x0 && x < b.x1 && Math.abs(b.y0 - y) < 0.01);
    expect(railAt((top0.x0 + top0.x1) / 2, LANDINGS[1])).toBe(false);
    expect(railAt((foot1.x0 + foot1.x1) / 2, LANDINGS[1])).toBe(false);
    expect(railAt((top1.x0 + top1.x1) / 2, LANDINGS[2])).toBe(false);
    expect(railAt(37, LANDINGS[1])).toBe(true);
  });

  it('starts every zone, and puts every spot and rock pile, where a man can stand', () => {
    for (const z of WHITLOCK_ZONES) expect(blocked(z.start.x, z.start.y, z.start.z), z.id).toBeNull();
    for (const r of WHITLOCK_ROCKS) expect(blocked(r.x, r.y, r.z, 0.15), `rock ${r.x - WX}`).toBeNull();
    const stand = ['copDoor', 'busStop', 'leaves', 'ladder', 'hideA', 'hideB', 'windowIn', 'rug', 'knife', 'folders', 'diploma', 'frame', 'wardrobe', 'crewIn', 'crewDoor', 'crewTalk', 'crewSearch', 'stairDoor'] as const;
    for (const k of stand) {
      const s = WHITLOCK_SPOTS[k];
      expect(blocked(s.x, s.y, s.z, 0.25), k).toBeNull();
    }
  });

  it('puts her rooms on the top floor, and the window by the top landing', () => {
    expect(WHITLOCK_SPOTS.windowOut.y).toBe(HER_FLOOR);
    expect(LANDINGS[2]).toBe(HER_FLOOR);
    expect(WHITLOCK_SPOTS.windowOut.z).toBeGreaterThan(ESCAPE.z0);
    expect(WHITLOCK_SPOTS.windowOut.z).toBeLessThan(ESCAPE.z1);
  });

  it('keeps the light count small (the pool shows eight at most)', () => {
    expect(WHITLOCK_LAMPS.length).toBeLessThanOrEqual(10);
    for (const l of WHITLOCK_LAMPS) expect(l.reach).toBeLessThanOrEqual(8);
  });

  it('tells where the police will not have him', () => {
    const start = WHITLOCK_ZONES[0].start;
    expect(restricted(start.x - WX, start.y, start.z)).toBe(false);
    expect(restricted(40, 0, -5)).toBe(true); // inside the tape
    expect(restricted(28, 0, -10)).toBe(true); // the alley's mouth
    expect(restricted(40, 0, -22)).toBe(true); // the alley
    expect(restricted(40, LANDINGS[0], -20.7)).toBe(true); // the fire escape
    expect(restricted(20, 0, -5)).toBe(false); // the pavement
  });
});
