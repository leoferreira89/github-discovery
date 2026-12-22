import { HEALS, healWith, Inventory, lootLabel, rollLoot } from './loot';
import { Arsenal, Weapon, WEAPONS } from './weapon';

/** A fixed sequence of "random" numbers, then 0.5 forever. */
const seq =
  (...v: number[]) =>
  () =>
    v.length ? (v.shift() as number) : 0.5;

describe('loot (spec 0016)', () => {
  it('always has cash; rounds, a syringe and a medkit when the dice say so', () => {
    const items = rollLoot('tommy', { rand: seq(0, 0, 0, 0, 0) });
    expect(items.map((i) => i.kind)).toEqual(['money', 'ammo', 'syringe', 'medkit']);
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

  it('one key heals: a medkit when he needs all of it, else a syringe, never bread', () => {
    expect(healWith({ syringes: 1, medkits: 1 }, 80, 100)).toBe('syringe');
    expect(healWith({ syringes: 1, medkits: 1 }, 50, 100)).toBe('medkit');
    expect(healWith({ syringes: 0, medkits: 1 }, 90, 100)).toBe('medkit');
    expect(healWith({ syringes: 1, medkits: 0 }, 10, 100)).toBe('syringe');
    expect(healWith({ syringes: 0, medkits: 0 }, 10, 100)).toBeNull();
  });

  it('a syringe or a medkit comes out only when he has one and is hurt (spec 0046)', () => {
    const inv = new Inventory();
    expect(inv.take('medkit', 50, 100)).toBe(false);
    inv.medkits = 1;
    inv.syringes = 2;
    expect(inv.take('medkit', 100, 100)).toBe(false);
    expect(inv.take('medkit', 80, 100)).toBe(true);
    expect(inv.medkits).toBe(0);
    expect(inv.take('syringe', 80, 100)).toBe(true);
    expect(inv.syringes).toBe(1);
    expect(HEALS.syringe).toMatchObject({ seconds: 2, share: 0.2 });
    expect(HEALS.medkit.share).toBe(0.45);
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
