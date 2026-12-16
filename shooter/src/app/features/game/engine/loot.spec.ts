import { Inventory, lootLabel, rollLoot } from './loot';
import { Arsenal, Weapon, WEAPONS } from './weapon';

/** A fixed sequence of "random" numbers, then 0.5 forever. */
const seq =
  (...v: number[]) =>
  () =>
    v.length ? (v.shift() as number) : 0.5;

describe('loot (spec 0016)', () => {
  it('always has cash; rounds and a medkit when the dice say so', () => {
    const items = rollLoot('tommy', { rand: seq(0, 0, 0, 0) });
    expect(items.map((i) => i.kind)).toEqual(['money', 'ammo', 'medkit']);
    expect(items[0].amount).toBe(12);
    expect(items[1]).toEqual({ kind: 'ammo', amount: 20, weapon: 'thompson' });
  });

  it('Luck adds 15% cash a point', () => {
    expect(rollLoot('pistol', { luck: 2, rand: seq(0.99, 0.99, 0.99) })[0].amount).toBe(26); // 20 × 1.3
  });

  it('a takedown always leaves rounds, half again as many', () => {
    const ammo = rollLoot('knife', { takedown: true, rand: seq(0, 0, 0.99) }).find((i) => i.kind === 'ammo');
    expect(ammo).toEqual({ kind: 'ammo', amount: 5, weapon: 'shotgun' }); // 3 × 1.5, rounded
  });

  it('a clue in his pocket comes first', () => {
    const items = rollLoot('pistol', { clue: { id: 'matchbook', name: 'A MATCHBOOK' }, rand: seq(0, 0.99, 0.99) });
    expect(items[0]).toEqual({ kind: 'clue', amount: 1, id: 'matchbook', name: 'A MATCHBOOK' });
    expect(lootLabel(items[1])).toBe('$5  CASH');
  });

  it('his gun, when offered, comes with rounds for it (spec 0031)', () => {
    const items = rollLoot('tommy', { gun: 'thompson', rand: seq(0, 0, 0.99) });
    expect(items.map((i) => i.kind)).toEqual(['gun', 'money', 'ammo']);
    expect(lootLabel(items[0])).toBe('HIS GUN  ·  THOMPSON');
  });

  it('a medkit heals 40, only when he is hurt', () => {
    const inv = new Inventory();
    expect(inv.useMedkit(50, 100)).toBe(0);
    inv.medkits = 1;
    expect(inv.useMedkit(100, 100)).toBe(0);
    expect(inv.useMedkit(80, 100)).toBe(20);
    expect(inv.medkits).toBe(0);
  });

  it('a gun with spare rounds reloads from them and runs dry', () => {
    const w = new Weapon(WEAPONS.shotgun, 4);
    w.ammo = 0;
    w.reload();
    w.update(10);
    expect([w.ammo, w.reserve]).toEqual([4, 0]);
    w.ammo = 0;
    w.reload();
    expect(w.reloading).toBe(false);
    expect(w.dry).toBe(true);
  });

  it('rounds from the dead go on a gun that can run out', () => {
    const a = new Arsenal({ thompson: 10 });
    a.addRounds('thompson', 30);
    a.addRounds('pistol', 30);
    expect(a.get('thompson').reserve).toBe(40);
    expect(a.get('pistol').reserve).toBeNull();
  });
});
