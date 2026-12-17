import { Arsenal, DRAW_TIME, Weapon, WEAPONS } from './weapon';

const T = WEAPONS.thompson;
const P = WEAPONS.pistol;

describe('Weapon', () => {
  it('respects fire rate', () => {
    const w = new Weapon(T);
    expect(w.tryFire()).toBe(true);
    expect(w.tryFire()).toBe(false);
    w.update(T.fireInterval);
    expect(w.tryFire()).toBe(true);
    expect(w.ammo).toBe(T.magazineSize - 2);
  });

  it('auto-reloads when empty and refills after reload time', () => {
    const w = new Weapon(T);
    for (let i = 0; i < T.magazineSize; i++) {
      expect(w.tryFire()).toBe(true);
      w.update(T.fireInterval);
    }
    expect(w.ammo).toBe(0);
    expect(w.tryFire()).toBe(false);
    expect(w.reloading).toBe(true);
    w.update(T.reloadTime / 2);
    expect(w.tryFire()).toBe(false);
    w.update(T.reloadTime / 2 + 0.01);
    expect(w.reloading).toBe(false);
    expect(w.ammo).toBe(T.magazineSize);
  });

  it('ignores reload with a full magazine', () => {
    const w = new Weapon(T);
    w.reload();
    expect(w.reloading).toBe(false);
  });

  it('keeps firing an automatic while the trigger is held', () => {
    const w = new Weapon(T);
    let shots = 0;
    for (let i = 0; i < 10; i++) {
      if (w.trigger(true)) shots++;
      w.update(T.fireInterval);
    }
    expect(shots).toBe(10);
  });

  it('fires a semi-automatic once per pull, and keeps a pull made just before it is ready', () => {
    const w = new Weapon(P);
    expect(w.trigger(true)).toBe(true);
    w.update(P.fireInterval);
    expect(w.trigger(true)).toBe(false); // still the same pull
    expect(w.trigger(false)).toBe(false);
    expect(w.trigger(true)).toBe(true); // a new pull
    w.update(P.fireInterval / 2);
    expect(w.trigger(false)).toBe(false);
    expect(w.trigger(true)).toBe(false); // pulled before the gun is ready...
    w.update(P.fireInterval / 2);
    expect(w.trigger(true)).toBe(true); // ...it fires as soon as it is
  });
});

describe('Arsenal', () => {
  it('starts with the pistol and switches with keys and the wheel, each gun keeping its magazine', () => {
    const a = new Arsenal();
    expect(a.current.spec.id).toBe('pistol');
    a.current.tryFire();
    expect(a.select('shotgun')).toBe(true);
    expect(a.select('shotgun')).toBe(false);
    a.cycle(1);
    expect(a.current.spec.id).toBe('thompson');
    a.cycle(1);
    expect(a.current.spec.id).toBe('pistol');
    expect(a.current.ammo).toBe(P.magazineSize - 1);
    a.cycle(-1);
    expect(a.current.spec.id).toBe('thompson');
  });

  it('needs the draw time before the new gun fires, and drops a reload when put away', () => {
    const a = new Arsenal();
    a.current.tryFire();
    a.current.reload();
    a.select('thompson');
    expect(a.current.tryFire()).toBe(false);
    a.update(DRAW_TIME);
    expect(a.current.tryFire()).toBe(true);
    a.select('pistol');
    expect(a.current.reloading).toBe(false);
    expect(a.current.ammo).toBe(P.magazineSize - 1);
  });

  it('reset refills every gun and hands back the pistol', () => {
    const a = new Arsenal();
    a.select('shotgun');
    a.update(DRAW_TIME);
    a.current.tryFire();
    a.reset();
    expect(a.current.spec.id).toBe('pistol');
    expect(a.get('shotgun').ammo).toBe(WEAPONS.shotgun.magazineSize);
  });

  it('only draws and cycles through the guns he owns (spec 0031)', () => {
    const a = new Arsenal({ silenced: 16, shotgun: 12 });
    a.reset(['pistol'], { silenced: 8 });
    expect(a.ownedIds()).toEqual(['pistol']);
    expect(a.get('silenced').reserve).toBe(8);
    expect(a.select('shotgun')).toBe(false);
    expect(a.cycle(1)).toBe(false);
    expect(a.grant('shotgun')).toBe(true);
    expect(a.grant('shotgun')).toBe(false);
    a.cycle(1);
    expect(a.current.spec.id).toBe('shotgun');
    a.cycle(1);
    expect(a.current.spec.id).toBe('pistol');
    a.reset();
    expect(a.ownedIds().length).toBe(4);
  });

  it('can start with no gun at all, until the drawer (spec 0037)', () => {
    const a = new Arsenal();
    a.reset([]);
    expect(a.ownedIds()).toEqual([]);
    expect(a.owns('pistol')).toBe(false);
    expect(a.select('pistol')).toBe(false);
    expect(a.cycle(1)).toBe(false);
    expect(a.grant('pistol')).toBe(true);
    expect(a.ownedIds()).toEqual(['pistol']);
  });
});
