import { describe, expect, it } from 'vitest';
import { WHITLOCK_SOLIDS, WHITLOCK_SPOTS, WHITLOCK_ZONES, wx, WX } from '../map/whitlock/whitlock-layout';
import { OFFICER, WHITLOCK_CLUES, WHITLOCK_MEN } from './chapter3';
import { THOMAS, THOMAS_READS } from './thomas-lines';

/** Would a man of radius r with his feet at (x, y, z) stand inside a solid (standing on its top is fine)? */
function blocked(x: number, y: number, z: number, r = 0.45): boolean {
  return WHITLOCK_SOLIDS.some((b) => x + r > wx(b.x0) && x - r < wx(b.x1) && z + r > b.z0 && z - r < b.z1 && y + 1.7 > b.y0 && y < b.y1 - 0.02);
}
/** Is there a floor under (x, z) at feet height y (the street, or a solid's top)? */
function floorAt(x: number, y: number, z: number): boolean {
  if (y < 0.2) return true;
  return WHITLOCK_SOLIDS.some((b) => x > wx(b.x0) && x < wx(b.x1) && z > b.z0 && z < b.z1 && Math.abs(b.y1 - y) < 0.05);
}

describe('the Whitlock: its men, its things (spec 0055)', () => {
  it('has a zone list for every zone, and every man his own name', () => {
    expect(WHITLOCK_MEN.length).toBe(WHITLOCK_ZONES.length);
    const all = WHITLOCK_MEN.flat();
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    // The police carry no gun out.
    for (const m of all.filter((x) => x.id.startsWith('cop'))) expect(m.gun).toBeUndefined();
  });

  it('stands every man on a floor, clear of the scenery', () => {
    for (const m of WHITLOCK_MEN.flat()) {
      const y = m.y ?? 0;
      expect(blocked(m.x, y, m.z), `${m.id} stands in something`).toBe(false);
      expect(floorAt(m.x, y, m.z), `${m.id} has nothing under him`).toBe(true);
    }
  });

  it('walks every beat clear and on its floor', () => {
    for (const m of WHITLOCK_MEN.flat()) {
      const pts = m.patrol;
      if (!pts) continue;
      const y = m.y ?? 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
        for (let s = 0; s <= steps; s++) {
          const x = a.x + ((b.x - a.x) * s) / steps;
          const z = a.z + ((b.z - a.z) * s) / steps;
          const at = `${(x - WX).toFixed(1)}, ${z.toFixed(1)}`;
          expect(blocked(x, y, z), `${m.id}'s beat is blocked at ${at}`).toBe(false);
          expect(floorAt(x, y, z), `${m.id}'s beat has no floor at ${at}`).toBe(true);
        }
      }
    }
  });

  it("walks the crew's route through her rooms' doors", () => {
    const S = WHITLOCK_SPOTS;
    const route = [S.crewIn, S.crewDoor, S.crewHall, S.crewTalk, S.crewBedDoor, S.crewSearch, S.crewWardrobe];
    for (const p of route) expect(blocked(p.x, p.y, p.z, 0.55), `${p.x - WX}, ${p.z}`).toBe(false);
  });

  // The user, 2026-12-20: the front officer "keeps getting alarmed... just talk with Pierce"; "the alley cop doesn't look
  // like a cop".
  it('keeps the officer at the tape out of the guards, and puts every policeman in the patrolman', () => {
    expect(WHITLOCK_MEN[0]).toEqual([]);
    expect(WHITLOCK_MEN.flat().some((m) => m.id === 'copTape')).toBe(false);
    const police = WHITLOCK_MEN.flat().filter((m) => m.id.startsWith('cop'));
    expect(police.length).toBeGreaterThan(0);
    for (const m of police) expect(m.model, m.id).toBe('patrolman');
    // He stands on the pavement, clear, just in front of the tape (z -4.5).
    const at = { x: wx(OFFICER.at.x), y: OFFICER.at.y, z: OFFICER.at.z };
    expect(blocked(at.x, at.y, at.z, 0.3)).toBe(false);
    expect(at.z).toBeLessThan(-4.5);
    expect(at.z).toBeGreaterThan(-6);
  });

  it('has every line Thomas says written, and a reading for every clue', () => {
    for (const id of Object.keys(WHITLOCK_CLUES)) expect(THOMAS_READS[id], id).toBeTruthy();
    for (const k of ['wlArrive', 'wlRooms', 'wlKey', 'wlHidden', 'wlDecide', 'wlKeep', 'wlTear', 'outroWhitlock'] as const) expect(THOMAS[k]).toBeTruthy();
  });
});
